import type Database from 'better-sqlite3';
import { israelDate, type Errors } from '../hypothesis.js';
import { TREND_RULE, trendOf, type TrendView } from '../trend.js';
import { addGuard } from './addGuard.js';
import { addEntry } from './diary.js';
import { InputError } from './journal.js';
import { readSignalSettings } from './ideas.js';
import { portfolioView } from './portfolio.js';
import { barsOf } from './protection.js';
import { realPortfolios } from './risk.js';
import { listStrategies, strategiesFor } from './strategies.js';

/**
 * «Докупка на падении» — a tactic of a strategy (owner 3.12.2026: «у меня есть долгосрочные акции и ETF, которые я
 * держу — на дипах докупать самое время; проблема, что я не слежу и пропускаю… делай исходя из опыта
 * профессионального инвестора»). What is held for a strategy with the tactic on is watched every day:
 *
 * - the fall is measured from the highest close of the last year (a trading year, 252 days) — the dip of what is
 *   held for long, whatever the owner's own purchase price is; closes, not the day's spikes;
 * - it is answered by steps (funds: −10, −15, −20, −30%; single shares: −15, −25, −35% — a share falls further and
 *   for its own reasons), each step once: a purchase made after the step was reached answers it, or the owner
 *   passes it with a reason; a new high makes the steps new;
 * - the size grows with the depth — the deeper the fall, the more is added (scaling in: the money is not spent on
 *   the first step): a fund is added by as many percent of the position as the step is deep, a share by half of
 *   that (the risk of one company);
 * - it is held back where adding would be averaging down a mistake: a «sell» signal on the position, a share whose
 *   quant score is red, a share that is already a large part of the portfolio; and it is cut to the money at hand
 *   and to the position's ceiling. A share that stands 20% and more under the owner's own price is not held back,
 *   but the signal says so: the question «would I buy it today?» comes before adding.
 *
 * - a strategy may wait for the fall to stop («ждать разворота вверх», off unless chosen): a step reached is then
 *   shown as waiting until the price has settled back over EMA50, and says «buy» — and sends its notification — then.
 *
 * The app only says «now» and «how much»; nothing is bought by itself.
 */
export interface DipSignal {
	/** «dip|<position>|<step>|<day of the peak>» */
	key: string;
	positionId: number;
	securityId: number;
	symbol: string;
	exchange: string;
	portfolioId: number;
	portfolio: string;
	strategyId: number;
	strategy: string;
	fund: boolean;
	/** the step answered now: the deepest one reached and not answered yet, % */
	step: number;
	/** the steps of this security, and how deep it is now, % below the peak */
	steps: number[];
	depthPct: number;
	/** the deepest the fall has been since the peak (the same as `depthPct` unless the strategy waits for a turn) */
	deepestPct: number;
	peak: number;
	peakDate: string;
	/** the day the step was first reached */
	since: string;
	price: number;
	priceUnit: string;
	currency: string;
	qtyHeld: number;
	avgPrice: number | null;
	/** what is advised: so many percent of the position — the quantity, its cost in the security's currency */
	addPct: number;
	qty: number;
	amount: number;
	/** the average price after it */
	newAvg: number | null;
	/** buy — go; nocash — the money in the portfolio is not enough for one share; blocked — do not add, `why` says it;
	 *  wait — the strategy buys a dip only when the fall has stopped, and it has not yet (`trend` says where it stands) */
	status: 'buy' | 'nocash' | 'blocked' | 'wait';
	/** blocked: sell | score | weight */
	why: 'sell' | 'score' | 'weight' | null;
	/** a single share deep under the owner's own price (−20% and more): «купил бы сегодня?» comes before adding */
	caution: 'loss' | null;
	/** what cut the quantity: cash | weight */
	cut: ('cash' | 'weight')[];
	/** the money of the security's currency in the portfolio, and what the full step would take */
	cash: number;
	wanted: number;
	/** where the strategy waits for a turn: the price against EMA50 — the state of the fast trend and the gap, % */
	trend: { state: TrendView['state']; gapPct: number; slow: number } | null;
}

const YEAR = 252;
const MIN_HISTORY = 120;

/** the highest close of the last trading year and its day; null without enough history */
export function peakOf(bars: { date: string; close: number }[]) {
	if (bars.length < MIN_HISTORY) return null;
	const year = bars.slice(-YEAR);
	let top = year[0];
	for (const b of year) if (b.close >= top.close) top = b;
	return { peak: top.close, peakDate: top.date, after: year.filter((b) => b.date > top.date) };
}

/** how much of the position a step adds, %: a fund — as deep as the step, a single share — half of it */
export const addPctOf = (step: number, fund: boolean) => (fund ? step : step / 2);

export function dipSignals(app: Database.Database, market: Database.Database, today = israelDate()): DipSignal[] {
	const on = new Map(listStrategies(app).filter((s) => s.dipOn).map((s) => [s.id, s]));
	if (!on.size) return [];
	const st = readSignalSettings(app);
	const skipped = new Set((app.prepare('select key from dip_skips').all() as { key: string }[]).map((x) => x.key));
	const boughtQ = app.prepare(
		`select max(date) as d from position_events where position_id = ? and kind = 'buy' and cancelled_at is null
		  and id not in (select reverses_event_id from position_events where reverses_event_id is not null)`
	);
	const secQ = market.prepare('select type, exchange_code as exchange from ref_securities where id = ?');
	const out: DipSignal[] = [];
	const guard = addGuard(app, market, st, today);
	for (const port of realPortfolios(app)) {
		const v = portfolioView(app, market, port.id, today);
		if (!v) continue;
		for (const p of v.positions) {
			if (p.stage !== 'holding' || !(p.qty > 0) || !p.lastPrice) continue;
			// the strategy with the tactic that holds most of the position's shares
			const held = strategiesFor(app, market, p.id).held.filter((h) => h.id !== null && on.has(h.id as number) && h.qty > 0).sort((a, b) => b.qty - a.qty)[0];
			if (!held) continue;
			const top = peakOf(barsOf(market, p.securityId, YEAR + 8));
			if (!top || !(top.peak > 0)) continue;
			const depthPct = (1 - p.lastPrice / top.peak) * 100;
			const sec = secQ.get(p.securityId) as { type: string; exchange: string } | undefined;
			const fund = sec?.type === 'etf';
			const steps = fund ? st.dipEtf : st.dipStock;
			// where the strategy waits for the fall to stop, the step is the deepest one the fall has reached since the
			// peak — by the time the price turns up it stands higher than its low; but a price that has come most of
			// the way back (under half of the first step) is no dip any more
			const waits = on.get(held.id as number)!.dipWait;
			const deepestPct = waits ? Math.max(depthPct, ...top.after.map((b) => (1 - b.close / top.peak) * 100)) : depthPct;
			if (waits && depthPct < steps[0] / 2) continue;
			const reached = steps.filter((x) => deepestPct >= x);
			if (!reached.length) continue;
			// the deepest step reached speaks — unless a purchase was made since it was reached, or it was passed:
			// either answers it and every shallower step; the next word comes at the next, deeper step
			const step = reached.at(-1)!;
			const since = top.after.find((b) => b.close <= top.peak * (1 - step / 100))?.date ?? today;
			const lastBuy = (boughtQ.get(p.id) as { d: string | null }).d;
			if ((lastBuy && lastBuy >= since) || skipped.has(`dip|${p.id}|${step}|${top.peakDate}`)) continue;
			const addPct = addPctOf(step, fund);
			const wantedQty = Math.max(1, Math.round((p.qty * addPct) / 100));
			const g = guard(v, p, wantedQty, fund);
			const { why, cut, cash, wanted } = g;
			let { qty, amount, status }: { qty: number; amount: number; status: DipSignal['status'] } = g;
			// 4.12.2026 (owner: the dip may wait for a turn up): where the strategy says so, a step reached is bought only
			// when the fall has stopped — the price has settled back over EMA50 (the fast lines of lib/trend.ts);
			// until then the step is shown as waiting, with the quantity it will ask for
			let trend: DipSignal['trend'] = null;
			if (waits && status !== 'blocked') {
				const t = trendOf(barsOf(market, p.securityId, TREND_RULE.swing.bars), 'swing');
				if (t) {
					trend = { state: t.state, gapPct: Math.round(t.gapPct * 10) / 10, slow: Math.round(t.slow * 100) / 100 };
					if (t.state !== 'up' && t.state !== 'early_up') {
						status = 'wait';
						qty = wantedQty;
						amount = wanted;
					}
				}
			}
			out.push({
				key: `dip|${p.id}|${step}|${top.peakDate}`,
				positionId: p.id,
				securityId: p.securityId,
				symbol: p.symbol,
				exchange: sec?.exchange ?? '',
				portfolioId: port.id,
				portfolio: port.name,
				strategyId: held.id as number,
				strategy: on.get(held.id as number)?.name ?? '',
				fund,
				step,
				steps,
				depthPct: Math.round(depthPct * 10) / 10,
				deepestPct: Math.round(deepestPct * 10) / 10,
				peak: top.peak,
				peakDate: top.peakDate,
				since,
				price: p.lastPrice,
				priceUnit: p.priceUnit,
				currency: p.currency,
				qtyHeld: p.qty,
				avgPrice: p.avgPrice,
				addPct,
				qty,
				amount,
				newAvg: p.avgPrice !== null && qty > 0 ? (p.avgPrice * p.qty + p.lastPrice * qty) / (p.qty + qty) : null,
				status,
				why,
				caution: !fund && p.avgPrice !== null && p.avgPrice > 0 && p.lastPrice / p.avgPrice - 1 <= -0.2 ? 'loss' : null,
				cut,
				cash,
				wanted,
				trend
			});
		}
	}
	const rank = { buy: 0, nocash: 1, wait: 2, blocked: 3 };
	return out.sort((a, b) => rank[a.status] - rank[b.status] || b.depthPct - a.depthPct);
}

/** «Пропускаю, потому что…»: the step is passed, the reason goes into the diary of the position */
export function skipDip(app: Database.Database, market: Database.Database, key: unknown, reason: unknown) {
	const k = String(key ?? '');
	const m = /^dip\|(\d+)\|(\d+)\|(\d{4}-\d{2}-\d{2})$/.exec(k);
	if (!m) throw new InputError({ key: 'Нет такого сигнала' } as Errors);
	const why = typeof reason === 'string' ? reason.trim().slice(0, 300) : '';
	if (!why) throw new InputError({ reason: 'Почему пропускаешь — одной строкой' } as Errors);
	const pos = app.prepare('select security_id as sid, symbol from positions where id = ?').get(Number(m[1])) as { sid: number; symbol: string } | undefined;
	if (!pos) throw new InputError({ key: 'Нет такой позиции' } as Errors);
	app.prepare('insert into dip_skips (key, reason) values (?, ?) on conflict(key) do update set reason = excluded.reason').run(k, why);
	addEntry(app, market, { kind: 'observation', body: `<p>Не докупил ${pos.symbol} на падении −${m[2]}%: ${why.replace(/</g, '&lt;')}</p>`, format: 'html', links: [{ type: 'position', id: m[1], primary: true }, { type: 'security', id: String(pos.sid) }], tags: ['докупка на падении'] }, { origin: `skip:${k}` });
}

const num = (x: number) => x.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
/** the notification of a dip: the symbol and the depth first, then what to do */
export function dipMessage(d: DipSignal) {
	const title = `${d.symbol}: −${Math.round(d.depthPct)}% от максимума года`;
	const body =
		d.status === 'buy'
			? `Ступень −${d.step}%: докупить ${num(d.qty)} шт. ≈ ${num(d.amount)} ${d.currency} (${num(d.addPct)}% позиции). Стратегия «${d.strategy}».`
			: `Ступень −${d.step}%: время докупить, но денег в портфеле ${num(d.cash)} ${d.currency} — на шаг нужно ${num(d.wanted)}. Стратегия «${d.strategy}».`;
	return { title, body: `${body} · ${d.portfolio}`, url: '/signals', tag: d.key };
}
