import type Database from 'better-sqlite3';
import { israelDate, type Errors } from '../hypothesis.js';
import { unitFactor } from '../portfolio.js';
import { freshTurn, TREND_ADD_PCT, TREND_RULE, trendOf, type TrendSpeed, type TrendTurn, type TrendView } from '../trend.js';
import { addGuard, type AddAdvice } from './addGuard.js';
import { addEntry } from './diary.js';
import { readSignalSettings } from './ideas.js';
import { InputError } from './journal.js';
import { marketView, portfolioView } from './portfolio.js';
import { flagNames, listPickLists, trendWatches } from './picklists.js';
import { barsOf } from './protection.js';
import { realPortfolios } from './risk.js';
import { listStrategies, strategiesFor, type Strategy } from './strategies.js';

/**
 * «Смена тренда» — a tactic of a strategy (owner 4.12.2026: «если это долгосрочная — я докупаю, это сигнал к
 * покупке: тренд сменился вверх; если swing — должен продать при смене тренда вниз»; «сигналы определить я должен
 * в стратегии… и тогда сигнал будет на каждую из акций»). The same event means different things, so the rule lives
 * where the meaning is — in the strategy; what is held for it is watched every day (`lib/trend.ts` says what a turn is):
 *
 * - **long** (EMA50 and EMA200). A turn **up** — add: a fifth of the position, with the brakes every addition has
 *   (a «sell» signal, a red score, the position's ceiling, the money at hand). A turn **down** is not a sale for
 *   what is held for years — it is a question: is the thesis whole? and a reason not to hurry with the dips.
 * - **swing** (EMA20 and EMA50). A turn **down** — leave: the whole position, at the early stage already (in a
 *   trade of weeks the days cost money). A turn up of what is held says nothing new — the trade is on.
 *
 * What is held for long hears only of reversals: a price that went across the slow line for a few days and came
 * back while EMA50 never crossed EMA200 has turned nothing, and adding on each such return would be buying noise.
 *
 * A turn speaks twice at most: early and confirmed. A trade made since it began answers it whole; «пропускаю /
 * держу — потому что…» answers the stage it was said at — the confirmation asks again. Nothing is traded by itself.
 */
export type TrendAdvice = 'add' | 'sell' | 'review';
export interface TrendSignal {
	/** «trend|<position>|<up|down>|<day the turn began>|<early|confirmed>» */
	key: string;
	positionId: number;
	securityId: number;
	symbol: string;
	exchange: string;
	portfolioId: number;
	portfolio: string;
	strategyId: number;
	strategy: string;
	speed: TrendSpeed;
	/** the lines the turn is judged by: [fast, slow], and the closes in a row the early stage takes */
	lines: [number, number];
	confirm: number;
	turn: TrendTurn;
	advice: TrendAdvice;
	price: number;
	priceUnit: string;
	currency: string;
	fast: number;
	slow: number;
	gapPct: number;
	qtyHeld: number;
	avgPrice: number | null;
	/** from the owner's average price, % */
	gainPct: number | null;
	/** add: so many percent of the position, with what held it back or cut it; sell: the whole position */
	addPct: number | null;
	qty: number;
	amount: number;
	add: Pick<AddAdvice, 'status' | 'why' | 'cut' | 'cash' | 'wanted'> | null;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
type Rules = Map<number, Strategy>;
const rules = (app: Database.Database): Rules => new Map(listStrategies(app).filter((s) => s.trendKind).map((s) => [s.id, s]));
/** the strategy with a trend rule that holds most of the position's shares */
function ruleOf(app: Database.Database, market: Database.Database, positionId: number, on: Rules) {
	const held = strategiesFor(app, market, positionId)
		.held.filter((h) => h.id !== null && on.has(h.id as number) && h.qty > 0)
		.sort((a, b) => b.qty - a.qty)[0];
	return held ? on.get(held.id as number)! : null;
}
/** whether a position's trend is watched by its strategy: then the bare «ушла ниже SMA200» is not said as well */
export function trendWatcher(app: Database.Database, market: Database.Database) {
	const on = rules(app);
	return (positionId: number) => !!on.size && !!ruleOf(app, market, positionId, on);
}

/** the trend of a security at both speeds — for its card */
export function securityTrend(market: Database.Database, id: number): Record<TrendSpeed, TrendView | null> {
	const bars = barsOf(market, id, TREND_RULE.long.bars);
	return { long: trendOf(bars, 'long'), swing: trendOf(bars.slice(-TREND_RULE.swing.bars), 'swing') };
}

export function trendSignals(app: Database.Database, market: Database.Database, today = israelDate()): TrendSignal[] {
	const on = rules(app);
	if (!on.size) return [];
	const st = readSignalSettings(app);
	const skipped = new Set((app.prepare(`select key from dip_skips where key like 'trend|%'`).all() as { key: string }[]).map((x) => x.key));
	const lastQ = (kind: 'buy' | 'sell') =>
		app.prepare(
			`select max(date) as d from position_events where position_id = ? and kind ${kind === 'buy' ? `in ('buy', 'opening')` : `= 'sell'`} and cancelled_at is null
			  and id not in (select reverses_event_id from position_events where reverses_event_id is not null)`
		);
	const boughtQ = lastQ('buy');
	const soldQ = lastQ('sell');
	const secQ = market.prepare('select type, exchange_code as exchange from ref_securities where id = ?');
	const guard = addGuard(app, market, st, today);
	const out: TrendSignal[] = [];
	for (const port of realPortfolios(app)) {
		const v = portfolioView(app, market, port.id, today);
		if (!v) continue;
		for (const p of v.positions) {
			if (p.stage !== 'holding' || !(p.qty > 0) || !p.lastPrice) continue;
			const s = ruleOf(app, market, p.id, on);
			if (!s) continue;
			const speed = s.trendKind!;
			const rule = TREND_RULE[speed];
			const t = trendOf(barsOf(market, p.securityId, rule.bars), speed);
			if (!freshTurn(t)) continue;
			const turn = t.turn;
			// what the turn means for what is held: a trade of weeks is left on a turn down; what is held for years is
			// added to on a turn up and asked about on a turn down
			// — but only when the trend really turned: a price that visited the other side of the line and came back
			// (the fast line never following it) has turned nothing
			const advice: TrendAdvice | null = speed === 'swing' ? (turn.dir === 'down' ? 'sell' : null) : turn.kind !== 'reversal' ? null : turn.dir === 'up' ? 'add' : 'review';
			if (!advice) continue;
			const key = `trend|${p.id}|${turn.dir}|${turn.since}|${turn.stage}`;
			if (skipped.has(key)) continue;
			const lastBuy = (boughtQ.get(p.id) as { d: string | null }).d;
			const lastSell = (soldQ.get(p.id) as { d: string | null }).d;
			// a trade since the turn began answers it; what was bought after a turn down was seen was bought knowing it
			if (advice === 'add' ? lastBuy && lastBuy >= turn.since : (lastSell && lastSell >= turn.since) || (lastBuy && lastBuy >= turn.earlyAt)) continue;
			const sec = secQ.get(p.securityId) as { type: string; exchange: string } | undefined;
			const f = unitFactor(p.priceUnit);
			let qty = p.qty;
			let amount = r2(p.qty * p.lastPrice * f);
			let add: TrendSignal['add'] = null;
			if (advice === 'add') {
				const a = guard(v, p, Math.max(1, Math.round((p.qty * TREND_ADD_PCT) / 100)), sec?.type === 'etf');
				({ qty, amount } = a);
				add = { status: a.status, why: a.why, cut: a.cut, cash: a.cash, wanted: a.wanted };
			} else if (advice === 'review') {
				qty = 0;
				amount = 0;
			}
			out.push({
				key,
				positionId: p.id,
				securityId: p.securityId,
				symbol: p.symbol,
				exchange: sec?.exchange ?? '',
				portfolioId: port.id,
				portfolio: port.name,
				strategyId: s.id,
				strategy: s.name,
				speed,
				lines: [rule.fast, rule.slow],
				confirm: rule.confirm,
				turn,
				advice,
				price: p.lastPrice,
				priceUnit: p.priceUnit,
				currency: p.currency,
				fast: r2(t.fast),
				slow: r2(t.slow),
				gapPct: Math.round(t.gapPct * 10) / 10,
				qtyHeld: p.qty,
				avgPrice: p.avgPrice,
				gainPct: p.avgPrice && p.avgPrice > 0 ? Math.round((p.lastPrice / p.avgPrice - 1) * 1000) / 10 : null,
				addPct: advice === 'add' ? TREND_ADD_PCT : null,
				qty,
				amount,
				add
			});
		}
	}
	// what asks for a trade first: leave, then add, then think; within each — the freshest turn first
	const rank = { sell: 0, add: 1, review: 2 };
	return out.sort((a, b) => rank[a.advice] - rank[b.advice] || a.turn.days - b.turn.days);
}

// ── the picked: «готова к покупке» ───────────────────────────────────────────────────────────────────────────

/**
 * A turn up of a picked security (owner 4.12.2026: «сигналы определить я должен в избранных… ожидать смены тренда
 * вверх»): what is not bought yet has one thing to say — the trend has turned up, it is ready to be bought. Watched
 * are the securities of a flag or of a list the owner chose, at the speed chosen for it; not all the picked.
 * What is held in a real portfolio is left to its strategy's rule. A swing entry hears of a return to the trend too
 * (a pullback that ended is where a trade of weeks begins); what is bought for long — only of a reversal.
 */
export interface PickTrendSignal {
	/** «trendp|<security>|<speed>|<day the turn began>|<early|confirmed>» */
	key: string;
	securityId: number;
	symbol: string;
	exchange: string;
	name: string;
	speed: TrendSpeed;
	lines: [number, number];
	confirm: number;
	turn: TrendTurn;
	price: number;
	priceUnit: string;
	currency: string;
	fast: number;
	slow: number;
	gapPct: number;
	/** by which flags and lists it is watched: { kind: 'flag', id: 'green', label: 'ждёт разворота' } */
	via: { kind: 'flag' | 'list'; id: string; label: string }[];
	/** a planned purchase («Хочу купить») that already stands for it */
	plannedPositionId: number | null;
}

export function pickTrendSignals(app: Database.Database, market: Database.Database, today = israelDate()): PickTrendSignal[] {
	const watches = trendWatches(app);
	if (!Object.keys(watches).length) return [];
	const names = flagNames(app);
	const lists = listPickLists(app);
	const flagged = app.prepare('select security_id as id, flag from shortlist where flag is not null').all() as { id: number; flag: string }[];
	// a security and a speed: by which flags and lists it is watched so
	const want = new Map<string, { id: number; speed: TrendSpeed; via: PickTrendSignal['via'] }>();
	const put = (id: number, speed: TrendSpeed, via: PickTrendSignal['via'][number]) => {
		const k = `${id}|${speed}`;
		if (!want.has(k)) want.set(k, { id, speed, via: [] });
		want.get(k)!.via.push(via);
	};
	for (const [key, speed] of Object.entries(watches)) {
		const [kind, id] = key.split(':');
		if (kind === 'flag') for (const f of flagged) if (f.flag === id) put(f.id, speed, { kind: 'flag', id, label: names[id] ?? '' });
		if (kind === 'list') {
			const l = lists.find((x) => String(x.id) === id);
			for (const s of l?.ids ?? []) put(s, speed, { kind: 'list', id, label: l!.name });
		}
	}
	if (!want.size) return [];
	const held = new Set(
		(
			app
				.prepare(`select distinct s.security_id as id from positions s join portfolios p on p.id = s.portfolio_id where p.kind = 'real' and p.archived_at is null and s.stage in ('holding', 'plan_sell')`)
				.all() as { id: number }[]
		).map((x) => x.id)
	);
	const plannedQ = app.prepare(`select s.id from positions s join portfolios p on p.id = s.portfolio_id where p.kind = 'real' and p.archived_at is null and s.security_id = ? and s.stage = 'plan_buy' limit 1`);
	const skipped = new Set((app.prepare(`select key from dip_skips where key like 'trendp|%'`).all() as { key: string }[]).map((x) => x.key));
	const secQ = market.prepare('select symbol, exchange_code as exchange, coalesce(name_en, symbol) as name, price_unit as priceUnit, currency from ref_securities where id = ?');
	const m = marketView(market);
	const out: PickTrendSignal[] = [];
	for (const w of want.values()) {
		if (held.has(w.id)) continue;
		const rule = TREND_RULE[w.speed];
		const t = trendOf(barsOf(market, w.id, rule.bars), w.speed);
		if (!freshTurn(t) || t.turn.dir !== 'up' || (w.speed === 'long' && t.turn.kind !== 'reversal')) continue;
		const key = `trendp|${w.id}|${w.speed}|${t.turn.since}|${t.turn.stage}`;
		if (skipped.has(key)) continue;
		const sec = secQ.get(w.id) as { symbol: string; exchange: string; name: string; priceUnit: string; currency: string } | undefined;
		if (!sec) continue;
		out.push({
			key,
			securityId: w.id,
			symbol: sec.symbol,
			exchange: sec.exchange,
			name: sec.name,
			speed: w.speed,
			lines: [rule.fast, rule.slow],
			confirm: rule.confirm,
			turn: t.turn,
			price: m.price(w.id, today) ?? t.close,
			priceUnit: sec.priceUnit,
			currency: sec.currency,
			fast: r2(t.fast),
			slow: r2(t.slow),
			gapPct: Math.round(t.gapPct * 10) / 10,
			via: w.via,
			plannedPositionId: (plannedQ.get(w.id) as { id: number } | undefined)?.id ?? null
		});
	}
	// a security watched at both speeds speaks once: by the freshest of its turns (the fast lines first), and says
	// by which flags and lists it is watched in all
	const rank = { swing: 0, long: 1 };
	out.sort((a, b) => a.turn.days - b.turn.days || rank[a.speed] - rank[b.speed] || a.symbol.localeCompare(b.symbol));
	const once = new Map<number, PickTrendSignal>();
	for (const x of out) {
		const first = once.get(x.securityId);
		if (!first) once.set(x.securityId, x);
		else for (const v of x.via) if (!first.via.some((y) => y.kind === v.kind && y.id === v.id)) first.via.push(v);
	}
	return [...once.values()].sort((a, b) => a.turn.days - b.turn.days || a.symbol.localeCompare(b.symbol));
}

/** «Пропускаю — потому что…» for a picked security: this stage of the turn is answered, the reason goes into its diary */
export function skipPickTrend(app: Database.Database, market: Database.Database, key: unknown, reason: unknown) {
	const k = String(key ?? '');
	const m = /^trendp\|(\d+)\|(long|swing)\|(\d{4}-\d{2}-\d{2})\|(early|confirmed)$/.exec(k);
	if (!m) throw new InputError({ key: 'Нет такого сигнала' } as Errors);
	const why = typeof reason === 'string' ? reason.trim().slice(0, 300) : '';
	if (!why) throw new InputError({ reason: 'Почему — одной строкой' } as Errors);
	const sec = market.prepare('select symbol from ref_securities where id = ?').get(Number(m[1])) as { symbol: string } | undefined;
	if (!sec) throw new InputError({ key: 'Нет такой бумаги' } as Errors);
	app.prepare('insert into dip_skips (key, reason) values (?, ?) on conflict(key) do update set reason = excluded.reason').run(k, why);
	addEntry(
		app,
		market,
		{ kind: 'observation', body: `<p>Разворот вверх ${sec.symbol} (${m[4] === 'early' ? 'ранний' : 'подтверждён'}) — не покупаю: ${why.replace(/</g, '&lt;')}</p>`, format: 'html', links: [{ type: 'security', id: m[1], primary: true }], tags: ['смена тренда'] },
		{ origin: `skip:${k}` }
	);
}

/** the notification of a picked security's turn up */
export function pickTrendMessage(t: PickTrendSignal) {
	const what = t.turn.kind === 'return' ? 'вернулась в тренд' : 'разворот вверх';
	const stage = t.turn.stage === 'early' ? 'ранний сигнал' : 'подтверждён';
	const fact = t.turn.stage === 'early' ? `Цена ${t.confirm} дня подряд закрылась выше EMA${t.lines[1]}` : `EMA${t.lines[0]} выше EMA${t.lines[1]}`;
	return { title: `${t.symbol}: ${what} — ${stage}`, body: `${fact}. Отмеченная бумага готова к покупке: перечитай, зачем отметил.`, url: '/signals', tag: t.key };
}

/** «Пропускаю / держу — потому что…»: this stage of the turn is answered, the reason goes into the diary of the position */
export function skipTrend(app: Database.Database, market: Database.Database, key: unknown, reason: unknown) {
	const k = String(key ?? '');
	const m = /^trend\|(\d+)\|(up|down)\|(\d{4}-\d{2}-\d{2})\|(early|confirmed)$/.exec(k);
	if (!m) throw new InputError({ key: 'Нет такого сигнала' } as Errors);
	const why = typeof reason === 'string' ? reason.trim().slice(0, 300) : '';
	if (!why) throw new InputError({ reason: 'Почему — одной строкой' } as Errors);
	const pos = app.prepare('select security_id as sid, symbol from positions where id = ?').get(Number(m[1])) as { sid: number; symbol: string } | undefined;
	if (!pos) throw new InputError({ key: 'Нет такой позиции' } as Errors);
	app.prepare('insert into dip_skips (key, reason) values (?, ?) on conflict(key) do update set reason = excluded.reason').run(k, why);
	const what = `${m[2] === 'up' ? 'Разворот вверх' : 'Разворот вниз'} ${pos.symbol} (${m[4] === 'early' ? 'ранний' : 'подтверждён'}) — без сделки`;
	addEntry(app, market, {
		kind: 'observation',
		body: `<p>${what}: ${why.replace(/</g, '&lt;')}</p>`,
		format: 'html',
		links: [{ type: 'position', id: m[1], primary: true }, { type: 'security', id: String(pos.sid) }],
		tags: ['смена тренда']
	}, { origin: `skip:${k}` });
}

const num = (x: number) => x.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
/** the notification: the symbol and the turn first, then what the strategy says to do */
export function trendMessage(t: TrendSignal) {
	const stage = t.turn.stage === 'early' ? 'ранний сигнал' : 'подтверждён';
	const title = `${t.symbol}: разворот ${t.turn.dir === 'up' ? 'вверх' : 'вниз'} — ${stage}`;
	const fact = t.turn.stage === 'early' ? `Цена ${t.confirm} дня подряд закрылась ${t.turn.dir === 'up' ? 'выше' : 'ниже'} EMA${t.lines[1]}` : `EMA${t.lines[0]} ${t.turn.dir === 'up' ? 'выше' : 'ниже'} EMA${t.lines[1]}`;
	const act =
		t.advice === 'sell'
			? `Выйти из сделки: ${num(t.qtyHeld)} шт.`
			: t.advice === 'review'
				? 'Не продажа: проверь тезис, с докупками не спеши.'
				: t.add?.status === 'buy'
					? `Докупить ${num(t.qty)} шт. ≈ ${num(t.amount)} ${t.currency}.`
					: t.add?.status === 'nocash'
						? `Время докупить, но денег в портфеле ${num(t.add.cash)} ${t.currency}.`
						: 'Докупку держит другое правило — посмотри в «Сигналах».';
	return { title, body: `${fact}. ${act} Стратегия «${t.strategy}» · ${t.portfolio}`, url: '/signals', tag: t.key };
}
