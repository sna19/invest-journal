import type Database from 'better-sqlite3';
import { israelDate, type Errors } from '../hypothesis.js';
import { unitFactor } from '../portfolio.js';
import { saleEffect } from '../tax.js';
import { addEntry } from './diary.js';
import { planOf } from './discipline.js';
import { readSignalSettings } from './ideas.js';
import { InputError } from './journal.js';
import { marketView, portfolioView } from './portfolio.js';
import { barsOf } from './protection.js';
import { realPortfolios } from './risk.js';
import { listStrategies, strategiesFor, strategiesView, type Strategy, type TakeKind } from './strategies.js';
import { taxYear } from './taxYear.js';

/**
 * «Забрать прибыль» — a tactic of a strategy (owner 3.12.2026: «стратегия выхода из сделки, чтобы забрать прибыль —
 * это то, что я не делаю… мне нужны профессиональные решения по продаже: сигналы, сколько продать и по какой
 * стратегии; есть стратегии продать часть, есть — всё»; «я всё время забываю, что моя цель — зарабатывать деньги,
 * а не держать акции»). A paper gain is not money; each kind of a strategy has its own way of turning one into the other:
 *
 * - **ladder** — shares held for long. The gain is measured from the owner's own average price and answered by
 *   steps (+50, +100, +200%), each once: a fifth of the position as it stood at the first step. After the three
 *   the money put in is back with a surplus and two fifths ride on at no risk — a winner is trimmed, not cut.
 *   No trailing exit here: for what is held for long a fall is the dip tactic's business, not a reason to sell.
 * - **swing** — a trade with a target. At the plan's target (without one — at a set gain) a half is sold and the
 *   stop of the rest goes to the purchase price: the trade can no longer lose. The rest is led by a trailing stop,
 *   which the app already keeps («Выставь у брокера»).
 * - **rebalance** — the core of funds. A fund is not sold for having grown; the strategy is brought back to its
 *   budget when it has left it by 5 points or by a quarter of the budget, whichever is less (the «5/25» rule) —
 *   first by sending new money elsewhere, by a sale only when there is none.
 *
 * Each signal says how many shares, what is left, and the tax of this sale in the year of its account (the year's
 * losses already realized meet the gain first). A step is answered by a sale made after it was reached, or held
 * through with a reason — that goes into the diary. Nothing is sold by itself.
 */
export interface TakeSignal {
	/** «take|<position>|<step or t>|<day of the last purchase>»; a rebalance — «take|r<strategy>|<year>-Q<quarter>» */
	key: string;
	kind: TakeKind;
	positionId: number;
	securityId: number;
	symbol: string;
	exchange: string;
	portfolioId: number;
	portfolio: string;
	strategyId: number;
	strategy: string;
	price: number;
	priceUnit: string;
	currency: string;
	qtyHeld: number;
	avgPrice: number | null;
	/** from the owner's average price, % */
	gainPct: number | null;
	/** ladder: the step answered now and all the steps, % */
	step: number | null;
	steps: number[];
	/** the day the step or the target was first reached */
	since: string | null;
	/** swing: the plan's target (null — the set gain stands in for it) */
	target: number | null;
	/** rebalance: the strategy's share of the invested money against its budget, %; what is over, in shekels */
	sharePct: number | null;
	targetPct: number | null;
	overIls: number | null;
	/** what is advised: the part of the position, the quantity, the proceeds in the security's currency, what is left */
	sellPct: number;
	qty: number;
	amount: number;
	left: number;
	/** whole — the position is too small to sell a part: the question is about all of it */
	whole: boolean;
	/** the sale in the year of its account, in shekels — an estimate: its gain, the year's losses that meet it, the tax */
	gainIls: number;
	shieldIls: number;
	taxIls: number;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
/** a part of a position in whole shares: at least one; a position of a few shares is not split */
function partOf(qty: number, frac: number) {
	if (qty < 2) return { qty, whole: true };
	const n = Math.max(1, Math.round(qty * frac));
	return { qty: Math.min(n, Math.floor(qty)), whole: false };
}
/** the part of the position a ladder's step sells: equal fifths of what stood at the first step — 1/5, then 1/4, then 1/3 */
export const ladderPart = (index: number) => 1 / (5 - Math.min(Math.max(index, 0), 2));

type Tactics = Map<number, Strategy>;
const tactics = (app: Database.Database): Tactics => new Map(listStrategies(app).filter((s) => s.takeKind).map((s) => [s.id, s]));
/** the strategy with an exit tactic that holds most of the position's shares */
function tacticOf(app: Database.Database, market: Database.Database, positionId: number, on: Tactics) {
	const held = strategiesFor(app, market, positionId)
		.held.filter((h) => h.id !== null && on.has(h.id as number) && h.qty > 0)
		.sort((a, b) => b.qty - a.qty)[0];
	return held ? on.get(held.id as number)! : null;
}
/** whether a position's gain is watched by a ladder or a swing tactic: then the bare «большая прибыль» is not asked */
export function takeWatcher(app: Database.Database, market: Database.Database) {
	const on = tactics(app);
	return (positionId: number) => {
		const k = on.size ? tacticOf(app, market, positionId, on)?.takeKind : null;
		return k === 'ladder' || k === 'swing';
	};
}

export function takeSignals(app: Database.Database, market: Database.Database, today = israelDate()): TakeSignal[] {
	const on = tactics(app);
	if (!on.size) return [];
	const st = readSignalSettings(app);
	const m = marketView(market);
	const skipped = new Set((app.prepare(`select key from dip_skips where key like 'take|%'`).all() as { key: string }[]).map((x) => x.key));
	const lastQ = (kind: 'buy' | 'sell') =>
		app.prepare(
			`select max(date) as d from position_events where position_id = ? and kind ${kind === 'buy' ? `in ('buy', 'opening')` : `= 'sell'`} and cancelled_at is null
			  and id not in (select reverses_event_id from position_events where reverses_event_id is not null)`
		);
	const boughtQ = lastQ('buy');
	const soldQ = lastQ('sell');
	const secQ = market.prepare('select exchange_code as exchange from ref_securities where id = ?');
	// the year of each account so far: what a sale's gain meets first
	let years: Map<number, { gains: number; losses: number }> | null = null;
	const taxOf = (portfolioId: number, gainIls: number) => {
		years ??= new Map(taxYear(app, market, today).accounts.map((a) => [a.portfolioId, { gains: a.gain, losses: a.loss }]));
		const y = years.get(portfolioId) ?? { gains: 0, losses: 0 };
		const e = saleEffect({ gains: y.gains, losses: y.losses, dividends: 0, carried: 0 }, gainIls);
		const tax = Math.max(0, e.taxChange);
		return { gainIls: r2(gainIls), taxIls: r2(tax), shieldIls: r2(gainIls > 0 && e.alone > 0 ? Math.max(0, gainIls * (1 - tax / e.alone)) : 0) };
	};
	const out: TakeSignal[] = [];
	const ports = realPortfolios(app);
	for (const port of ports) {
		const v = portfolioView(app, market, port.id, today);
		if (!v) continue;
		for (const p of v.positions) {
			if (p.stage !== 'holding' || !(p.qty > 0) || !p.lastPrice || !(p.avgPrice && p.avgPrice > 0)) continue;
			const s = tacticOf(app, market, p.id, on);
			if (!s || s.takeKind === 'rebalance') continue;
			const gainPct = (p.lastPrice / p.avgPrice - 1) * 100;
			const lastBuy = (boughtQ.get(p.id) as { d: string | null }).d ?? '';
			const lastSell = (soldQ.get(p.id) as { d: string | null }).d;
			const after = barsOf(market, p.securityId, 780).filter((b) => b.date >= lastBuy);
			const sinceOf = (level: number) => after.find((b) => b.close >= level)?.date ?? today;
			let key: string;
			let step: number | null = null;
			let since: string;
			let frac: number;
			let target: number | null = null;
			if (s.takeKind === 'ladder') {
				const reached = st.takeSteps.filter((x) => gainPct >= x);
				if (!reached.length) continue;
				step = reached.at(-1)!;
				since = sinceOf(p.avgPrice * (1 + step / 100));
				key = `take|${p.id}|${step}|${lastBuy}`;
				frac = ladderPart(st.takeSteps.indexOf(step));
			} else {
				target = planOf(app, p.id)?.target ?? null;
				const level = target ?? p.avgPrice * (1 + st.takeSwingPct / 100);
				if (p.lastPrice < level) continue;
				since = sinceOf(level);
				key = `take|${p.id}|t|${lastBuy}`;
				frac = 0.5;
			}
			// a sale made since the step was reached answers it; so does «держу — потому что…»
			if ((lastSell && lastSell >= since) || skipped.has(key)) continue;
			const part = partOf(p.qty, frac);
			const f = unitFactor(p.priceUnit);
			const fx = m.conv(p.currency, 'ILS', today) || 1;
			out.push({
				key,
				kind: s.takeKind!,
				positionId: p.id,
				securityId: p.securityId,
				symbol: p.symbol,
				exchange: (secQ.get(p.securityId) as { exchange: string } | undefined)?.exchange ?? '',
				portfolioId: port.id,
				portfolio: port.name,
				strategyId: s.id,
				strategy: s.name,
				price: p.lastPrice,
				priceUnit: p.priceUnit,
				currency: p.currency,
				qtyHeld: p.qty,
				avgPrice: p.avgPrice,
				gainPct: Math.round(gainPct * 10) / 10,
				step,
				steps: s.takeKind === 'ladder' ? st.takeSteps : [],
				since,
				target,
				sharePct: null,
				targetPct: null,
				overIls: null,
				sellPct: Math.round(frac * 100),
				qty: part.qty,
				amount: r2(part.qty * p.lastPrice * f),
				left: r2(p.qty - part.qty),
				whole: part.whole,
				...taxOf(port.id, part.qty * (p.lastPrice - p.avgPrice) * f * fx)
			});
		}
	}
	// the core: a strategy over its budget — its largest holding is where the trim starts
	const rebalance = [...on.values()].filter((s) => s.takeKind === 'rebalance' && s.targetKind === 'target' && (s.targetPct ?? 0) > 0);
	if (rebalance.length) {
		const view = strategiesView(app, market, { currency: 'ILS' }, today);
		const quarter = `${today.slice(0, 4)}-Q${Math.ceil(Number(today.slice(5, 7)) / 3)}`;
		const posQ = app.prepare('select portfolio_id as portfolioId, price_unit as priceUnit, currency from positions where id = ?');
		for (const s of rebalance) {
			const row = view.strategies.find((x) => x.id === s.id);
			const budget = s.targetPct!;
			if (!row || !row.holdings.length || row.sharePct - budget < Math.min(5, budget * 0.25)) continue;
			const key = `take|r${s.id}|${quarter}`;
			if (skipped.has(key)) continue;
			const overIls = ((row.sharePct - budget) / 100) * view.total;
			const h = row.holdings[0];
			const pos = posQ.get(h.positionId) as { portfolioId: number; priceUnit: string; currency: string } | undefined;
			const port = ports.find((x) => x.id === pos?.portfolioId);
			if (!pos || !port || !(h.qty > 0) || !(h.value > 0)) continue;
			const perIls = h.value / h.qty;
			const qty = Math.min(Math.floor(h.qty), Math.max(1, Math.round(overIls / perIls)));
			const price = m.price(h.securityId, today) ?? 0;
			const f = unitFactor(pos.priceUnit);
			out.push({
				key,
				kind: 'rebalance',
				positionId: h.positionId,
				securityId: h.securityId,
				symbol: h.symbol,
				exchange: h.exchange,
				portfolioId: port.id,
				portfolio: port.name,
				strategyId: s.id,
				strategy: s.name,
				price,
				priceUnit: pos.priceUnit,
				currency: pos.currency,
				qtyHeld: h.qty,
				avgPrice: null,
				gainPct: h.unrealizedPct === null ? null : Math.round(h.unrealizedPct * 10) / 10,
				step: null,
				steps: [],
				since: null,
				target: null,
				sharePct: Math.round(row.sharePct * 10) / 10,
				targetPct: budget,
				overIls: r2(overIls),
				sellPct: Math.round((qty / h.qty) * 100),
				qty,
				amount: r2(qty * price * f),
				left: r2(h.qty - qty),
				whole: false,
				...taxOf(port.id, (qty * (h.value - h.cost)) / h.qty)
			});
		}
	}
	const rank = { swing: 0, ladder: 1, rebalance: 2 };
	return out.sort((a, b) => rank[a.kind] - rank[b.kind] || (b.gainPct ?? 0) - (a.gainPct ?? 0));
}

/** «Держу всё — потому что…»: the step is held through, the reason goes into the diary of the position */
export function skipTake(app: Database.Database, market: Database.Database, key: unknown, reason: unknown) {
	const k = String(key ?? '');
	const m = /^take\|(?:(\d+)\|(\d+|t)\|(\d{4}-\d{2}-\d{2})|r(\d+)\|(\d{4}-Q[1-4]))$/.exec(k);
	if (!m) throw new InputError({ key: 'Нет такого сигнала' } as Errors);
	const why = typeof reason === 'string' ? reason.trim().slice(0, 300) : '';
	if (!why) throw new InputError({ reason: 'Почему держишь — одной строкой' } as Errors);
	const put = app.prepare('insert into dip_skips (key, reason) values (?, ?) on conflict(key) do update set reason = excluded.reason');
	const esc = why.replace(/</g, '&lt;');
	if (m[4]) {
		const s = app.prepare('select name from strategies where id = ?').get(Number(m[4])) as { name: string } | undefined;
		if (!s) throw new InputError({ key: 'Стратегии нет' } as Errors);
		put.run(k, why);
		addEntry(app, market, { kind: 'observation', body: `<p>Не привёл стратегию «${s.name.replace(/</g, '&lt;')}» к бюджету в этом квартале: ${esc}</p>`, format: 'html', tags: ['забрать прибыль'] }, { origin: `skip:${k}` });
		return;
	}
	const pos = app.prepare('select security_id as sid, symbol from positions where id = ?').get(Number(m[1])) as { sid: number; symbol: string } | undefined;
	if (!pos) throw new InputError({ key: 'Нет такой позиции' } as Errors);
	// a step held through answers the lower ones too: the price coming back to them is not a new word
	const steps = m[2] === 't' ? [] : readSignalSettings(app).takeSteps.filter((x) => x < Number(m[2]));
	for (const x of [k, ...steps.map((x) => `take|${m[1]}|${x}|${m[3]}`)]) put.run(x, why);
	const what = m[2] === 't' ? 'на цели' : `на +${m[2]}%`;
	addEntry(app, market, { kind: 'observation', body: `<p>Не забрал прибыль ${pos.symbol} ${what}: ${esc}</p>`, format: 'html', links: [{ type: 'position', id: m[1], primary: true }, { type: 'security', id: String(pos.sid) }], tags: ['забрать прибыль'] }, { origin: `skip:${k}` });
}

const num = (x: number) => x.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
/** the notification: the symbol and the gain first, then how much to sell */
export function takeMessage(t: TakeSignal) {
	const sell = t.whole ? `позиция мала для части — реши о всей (${num(t.qtyHeld)} шт.)` : `продать ${num(t.qty)} шт. ≈ ${num(t.amount)} ${t.currency}`;
	const tax = t.taxIls >= 1 ? ` Налог ≈ ${num(Math.round(t.taxIls))} ₪.` : t.gainIls > 0 ? ' Налога нет: убытки года закрывают прибыль.' : '';
	if (t.kind === 'rebalance') return { title: `«${t.strategy}»: ${num(t.sharePct ?? 0)}% при бюджете ${num(t.targetPct ?? 0)}%`, body: `Вернуть к бюджету: новые деньги — в другие стратегии; без них — ${sell} (${t.symbol}).${tax}`, url: '/signals', tag: t.key };
	const title = t.kind === 'swing' ? `${t.symbol}: цель достигнута, +${Math.round(t.gainPct ?? 0)}%` : `${t.symbol}: +${Math.round(t.gainPct ?? 0)}% от твоей цены`;
	const rule = t.kind === 'swing' ? 'Половину — в деньги, стоп остатка — в цену покупки' : `Ступень +${t.step}%`;
	return { title, body: `${rule}: ${sell}.${tax} Стратегия «${t.strategy}» · ${t.portfolio}`, url: '/signals', tag: t.key };
}
