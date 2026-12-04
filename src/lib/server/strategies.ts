import type Database from 'better-sqlite3';
import { israelDate } from '../hypothesis.js';
import { effective, fifo, trades, unitFactor } from '../portfolio.js';
import { NO_STRATEGY, PERIODS, chartDays, dayBefore, fillOf, heldByStrategy, sleeveBook, sleeveLine, sleeveResult, splitByStrategy, type PeriodKey, type SleevePosition } from '../strategies.js';
import { isTrendSpeed, type TrendSpeed } from '../trend.js';
import { InputError } from './journal.js';
import { benchmarkId, listPortfolios, marketView } from './portfolio.js';
import { limits, setLimits } from './portfolioRisk.js';

export const TAKE_KINDS = ['ladder', 'swing', 'rebalance'] as const;
export type TakeKind = (typeof TAKE_KINDS)[number];

/** Investment strategies (1.12.2026) on the server: the list, which purchase belongs where, and each one's result. */

export interface Strategy {
	id: number;
	name: string;
	planKind: string | null;
	targetPct: number | null;
	targetKind: 'target' | 'max';
	color: string | null;
	note: string | null;
	/** the tactic «докупать на падениях» is on */
	dipOn: boolean;
	/** a dip is bought only when the fall has stopped: the price settled back over EMA50 */
	dipWait: boolean;
	/** the tactic «забирать прибыль»: a ladder of gains, a half at the target, or a rebalance to the budget */
	takeKind: TakeKind | null;
	/** the tactic «смена тренда»: by which lines the turn is judged and what it means for what is held */
	trendKind: TrendSpeed | null;
	archived: boolean;
}

const COLS = `id, name, plan_kind as planKind, target_pct as targetPct, target_kind as targetKind, color, note, dip_on as dipOn, dip_wait as dipWait, take_kind as takeKind, trend_kind as trendKind, archived_at as archivedAt`;

/** The speculation strategy's ceiling is the speculation budget the app already keeps (rule 3): one number, one place */
export function listStrategies(app: Database.Database, withArchived = false): Strategy[] {
	const rows = app.prepare(`select ${COLS} from strategies ${withArchived ? '' : 'where archived_at is null'} order by sort_order, id`).all() as (Omit<Strategy, 'archived'> & { archivedAt: string | null })[];
	const spec = limits(app).specPct;
	return rows.map(({ archivedAt, ...r }) => ({ ...r, dipOn: !!r.dipOn, dipWait: !!r.dipWait, targetPct: r.planKind === 'spec' ? spec : r.targetPct, archived: archivedAt !== null }));
}

export function saveStrategy(app: Database.Database, b: Record<string, unknown>): number {
	const cur = b.id === undefined ? null : (app.prepare(`select ${COLS} from strategies where id = ?`).get(b.id) as (Strategy & { archivedAt: string | null }) | undefined);
	if (b.id !== undefined && !cur) throw new InputError({ form: 'Стратегии нет' });
	const set: Record<string, unknown> = {};
	if (!cur || b.name !== undefined) {
		const name = String(b.name ?? '').trim();
		if (!name || name.length > 60) throw new InputError({ form: 'Название стратегии — до 60 знаков' });
		set.name = name;
	}
	if (b.dipOn !== undefined) set.dip_on = b.dipOn ? 1 : 0;
	if (b.dipWait !== undefined) set.dip_wait = b.dipWait ? 1 : 0;
	if (b.takeKind !== undefined) {
		if (b.takeKind !== null && b.takeKind !== '' && !(TAKE_KINDS as readonly unknown[]).includes(b.takeKind)) throw new InputError({ form: 'Нет такой тактики выхода' });
		set.take_kind = b.takeKind || null;
	}
	if (b.trendKind !== undefined) {
		if (b.trendKind !== null && b.trendKind !== '' && !isTrendSpeed(b.trendKind)) throw new InputError({ form: 'Нет такого правила тренда' });
		set.trend_kind = b.trendKind || null;
	}
	if (b.targetKind !== undefined) {
		if (b.targetKind !== 'target' && b.targetKind !== 'max') throw new InputError({ form: 'Бюджет — доля или потолок' });
		set.target_kind = b.targetKind;
	}
	if (b.targetPct !== undefined) {
		const v = b.targetPct === null || b.targetPct === '' ? null : Number(String(b.targetPct).replace(',', '.'));
		if (v !== null && !(v > 0 && v <= 100)) throw new InputError({ form: 'Бюджет — процент от 0 до 100' });
		// the speculation budget lives in the limits: the strategy shows and changes the same number
		if (cur?.planKind === 'spec' && v !== null) setLimits(app, { specPct: v });
		else set.target_pct = v;
	}
	if (b.color !== undefined) set.color = typeof b.color === 'string' && b.color ? b.color.slice(0, 20) : null;
	if (b.note !== undefined) set.note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 1000) : null;
	if (b.archived !== undefined) set.archived_at = b.archived ? new Date().toISOString() : null;
	if (!cur) {
		const n = (app.prepare('select coalesce(max(sort_order), 0) as n from strategies').get() as { n: number }).n;
		const cols = { ...set, sort_order: n + 1 } as Record<string, unknown>;
		const keys = Object.keys(cols);
		return Number(app.prepare(`insert into strategies (${keys.join(', ')}) values (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => cols[k])).lastInsertRowid);
	}
	const keys = Object.keys(set);
	if (keys.length) app.prepare(`update strategies set ${keys.map((k) => `${k} = ?`).join(', ')} where id = ?`).run(...keys.map((k) => set[k]), cur.id);
	return cur.id;
}

/**
 * Purchases (and openings, and sales) given to a strategy, or taken out of any. Only trades of real portfolios'
 * positions: a strategy is about the money actually invested.
 */
export function assignStrategy(app: Database.Database, eventIds: unknown, strategyId: unknown): number {
	const ids = Array.isArray(eventIds) ? [...new Set(eventIds.filter((x) => Number.isInteger(x)))] : [];
	const sid = strategyId === null || strategyId === undefined || strategyId === NO_STRATEGY ? null : Number(strategyId);
	if (sid !== null && !app.prepare('select 1 from strategies where id = ?').get(sid)) throw new InputError({ form: 'Стратегии нет' });
	if (!ids.length) return 0;
	return app.prepare(`update position_events set strategy_id = ? where kind in ('buy', 'opening', 'sell') and id in (${ids.map(() => '?').join(',')})`).run(sid, ...ids).changes;
}

/**
 * The whole position to one strategy (owner 3.12.2026: «быстро изменить стратегию акции — в портфеле, из меню трёх
 * точек»): every purchase and sale of it. Only a real portfolio's position.
 */
export function movePosition(app: Database.Database, positionId: unknown, strategyId: unknown): number {
	const pos = app.prepare(`select p.id from positions p join portfolios f on f.id = p.portfolio_id where p.id = ? and f.kind = 'real'`).get(Number(positionId));
	if (!pos) throw new InputError({ form: 'Стратегия есть только у позиций настоящих портфелей' });
	const ids = (app.prepare(`select id from position_events where position_id = ? and kind in ('buy', 'opening', 'sell') and cancelled_at is null`).all(Number(positionId)) as { id: number }[]).map((x) => x.id);
	return assignStrategy(app, ids, strategyId);
}

interface PosRow {
	id: number;
	portfolio_id: number;
	security_id: number;
	symbol: string;
	security_name: string;
	exchange_code: string;
	currency: string;
	price_unit: string;
}
interface Ev {
	id: number;
	kind: string;
	date: string;
	qty: number | null;
	price: number | null;
	fee: number | null;
	fxRate: number | null;
	costTotal: number | null;
	reversesEventId: number | null;
	cancelledAt: string | null;
	createdAt: string;
	strategyId: number | null;
}
const EVS = `select id, kind, date, qty, price, fee, fx_rate as fxRate, cost_total as costTotal, reverses_event_id as reversesEventId,
	cancelled_at as cancelledAt, created_at as createdAt, strategy_id as strategyId from position_events where position_id = ? order by date, id`;

export interface StrategyRow {
	id: number;
	name: string;
	/** the tactic «докупать на падениях» is on (absent on the row of purchases without a strategy) */
	dipOn?: boolean;
	dipWait?: boolean;
	takeKind?: TakeKind | null;
	trendKind?: TrendSpeed | null;
	color: string | null;
	planKind: string | null;
	targetPct: number | null;
	targetKind: 'target' | 'max';
	note: string | null;
	from: string | null;
	/** in the view's currency */
	value: number;
	/** what the shares held cost (with buy fees) */
	cost: number;
	unrealized: number;
	realized: number;
	dividends: number;
	/** value now plus everything it paid out, less everything put in */
	profit: number;
	sharePct: number;
	/** the share against the budget: 1 — exactly; null — no budget */
	fill: number | null;
	benchmark: { label: string; key: string } | null;
	periods: { key: PeriodKey | 'all'; from: string; returnPct: number | null; money: number; benchPct: number | null }[];
	/** `eventIds` — the purchases behind the holding: moved together to another strategy */
	holdings: { positionId: number; securityId: number; symbol: string; name: string; exchange: string; portfolio: string; qty: number; value: number; cost: number; unrealized: number; unrealizedPct: number | null; eventIds: number[] }[];
	closed: number;
}

/**
 * The strategies of the real portfolios (all, or one), in one currency: each one's value, share, budget, profit and
 * return by period against its market's index; then the purchases that have no strategy yet.
 */
export function strategiesView(app: Database.Database, market: Database.Database, opts: { currency?: 'ILS' | 'USD'; portfolioId?: number | null; chart?: PeriodKey | 'all' | null } = {}, today = israelDate()) {
	const C = opts.currency === 'USD' ? 'USD' : 'ILS';
	const m = marketView(market);
	const ports = listPortfolios(app).filter((p) => p.kind === 'real');
	const shown = ports.filter((p) => !opts.portfolioId || p.id === opts.portfolioId);
	const list = listStrategies(app);
	const sleeves = new Map<number, SleevePosition[]>();
	const info = new Map<number, { pos: PosRow; portfolio: string }>();
	const unassigned: { eventId: number; positionId: number; securityId: number; symbol: string; name: string; portfolio: string; kind: string; date: string; qty: number; price: number; priceUnit: string; currency: string; held: number }[] = [];
	const multi: Record<number, number[]> = {};
	let end = '';
	for (const port of shown) {
		const rows = app.prepare('select id, portfolio_id, security_id, symbol, security_name, exchange_code, currency, price_unit from positions where portfolio_id = ? order by id').all(port.id) as PosRow[];
		for (const pos of rows) {
			const evs = app.prepare(EVS).all(pos.id) as Ev[];
			const f = unitFactor(pos.price_unit);
			const tr = trades(evs, m.splits(pos.security_id), f);
			if (!tr.length) continue;
			info.set(pos.id, { pos, portfolio: port.name });
			const strat = new Map(evs.map((e) => [e.id, e.strategyId]));
			const of = (id: number) => strat.get(id) ?? null;
			const parts = splitByStrategy(tr, of);
			const first = tr[0].date;
			const last = m.last(pos.security_id)?.date;
			if (last && last > end && fifo(tr, f).qty > 1e-9) end = last;
			for (const [sid, own] of parts) {
				// every trade into the view's currency at its own day's rate
				const inC = own.map((t) => ({ ...t, fx: m.conv(pos.currency, C, t.date) }));
				// dividends on the shares this strategy held before each ex-date
				const dividends = m
					.dividends(pos.security_id, first, today)
					.map((d) => ({ date: d.date, amount: fifo(inC.filter((t) => t.date < d.date), f).qty * d.amount * f }))
					.filter((d) => d.amount > 1e-9);
				sleeves.set(sid, [...(sleeves.get(sid) ?? []), { positionId: pos.id, securityId: pos.security_id, f, currency: pos.currency, trades: inC, dividends }]);
			}
			// the purchases still without a strategy, with what is left of each lot
			const held = heldByStrategy(tr, of, f);
			if (held.size > 1) multi[pos.id] = [...held.keys()];
			const none = fifo(parts.get(NO_STRATEGY) ?? [], f);
			if (none.qty > 1e-9) {
				for (const e of effective(evs).filter((x) => (x.kind === 'buy' || x.kind === 'opening') && x.strategyId === null)) {
					const t = tr.find((x) => x.id === e.id)!;
					unassigned.push({ eventId: e.id, positionId: pos.id, securityId: pos.security_id, symbol: pos.symbol, name: pos.security_name, portfolio: port.name, kind: e.kind, date: e.date, qty: t.qty, price: t.price, priceUnit: pos.price_unit, currency: pos.currency, held: none.qty });
				}
			}
		}
	}
	if (!end || end > today) end = today;
	const bench = (key: 'benchmark:SPX' | 'benchmark:TA125', d: string) => {
		const id = benchmarkId(market, key);
		const p = id ? m.price(id, d) : null;
		return p === null ? null : p * m.conv(key === 'benchmark:SPX' ? 'USD' : 'ILS', C, d);
	};
	const rowOf = (id: number, s: Pick<StrategyRow, 'name' | 'color' | 'planKind' | 'targetPct' | 'targetKind' | 'note'>): StrategyRow => {
		const sl = sleeves.get(id) ?? [];
		const res = sleeveResult(sleeveBook(C, sl), m, end);
		let cost = 0;
		let realized = 0;
		let dividends = 0;
		let closed = 0;
		let us = 0;
		let il = 0;
		const holdings: StrategyRow['holdings'] = [];
		for (const p of sl) {
			const fi = fifo(p.trades, p.f);
			const { pos, portfolio } = info.get(p.positionId)!;
			realized += fi.realizedPc;
			dividends += p.dividends.reduce((n, d) => n + d.amount * m.conv(p.currency, C, d.date), 0);
			if (fi.qty <= 1e-9) {
				closed++;
				continue;
			}
			const price = m.price(p.securityId, end) ?? p.trades.at(-1)?.price ?? 0;
			const value = fi.qty * price * p.f * m.conv(p.currency, C, end);
			cost += fi.costPc;
			if (pos.exchange_code === 'TASE') il += value;
			else us += value;
			holdings.push({ positionId: p.positionId, securityId: p.securityId, symbol: pos.symbol, name: pos.security_name, exchange: pos.exchange_code, portfolio, qty: fi.qty, value, cost: fi.costPc, unrealized: value - fi.costPc, unrealizedPct: fi.costPc > 1e-9 ? (value / fi.costPc - 1) * 100 : null, eventIds: p.trades.filter((t) => t.kind !== 'sell').map((t) => t.id) });
		}
		holdings.sort((a, b) => b.value - a.value);
		const value = holdings.reduce((n, h) => n + h.value, 0);
		// its market's index, in the view's currency: where most of its money is
		const key = sl.length ? (il > us ? 'benchmark:TA125' : 'benchmark:SPX') : null;
		const b1 = key ? bench(key, end) : null;
		const periods = res.periods.map((p) => {
			const b0 = key ? bench(key, p.from) : null;
			return { ...p, benchPct: b0 && b1 ? (b1 / b0 - 1) * 100 : null };
		});
		return { id, ...s, from: res.from, value, cost, unrealized: value - cost, realized, dividends, profit: res.value - res.net, sharePct: 0, fill: null, benchmark: key ? { key, label: key === 'benchmark:SPX' ? 'S&P 500' : 'ТА-125' } : null, periods, holdings, closed };
	};
	const rows = list.map((s) => rowOf(s.id, s));
	const none = sleeves.has(NO_STRATEGY) ? rowOf(NO_STRATEGY, { name: '', color: null, planKind: null, targetPct: null, targetKind: 'target', note: null }) : null;
	const total = [...rows, ...(none ? [none] : [])].reduce((n, r) => n + r.value, 0);
	for (const r of [...rows, ...(none ? [none] : [])]) {
		r.sharePct = total > 1e-9 ? (r.value / total) * 100 : 0;
		r.fill = fillOf(r.sharePct, r.targetPct);
	}
	// 1.12.2026: the strategies on one chart over a period — each one's return from the window's start, the indices
	// beside them, and the money each earned in the window
	const chartOf = (key: PeriodKey | 'all') => {
		const live = [...rows, ...(none ? [{ ...none, name: '' }] : [])].filter((r) => r.from);
		if (!live.length) return null;
		const first = live.map((r) => r.from!).sort()[0];
		const want = key === 'all' ? first : dayBefore(end, PERIODS.find((p) => p.key === key)!.days);
		const from = want > first ? want : first;
		const days = chartDays(from, end);
		const lines = live
			.map((r) => ({ id: r.id, name: r.name, color: r.color, points: sleeveLine(sleeveBook(C, sleeves.get(r.id) ?? []), m, end, from, days) }))
			.filter((l) => l.points.length > 1);
		const keys = [...new Set(live.map((r) => r.benchmark?.key).filter((k): k is string => !!k))] as ('benchmark:SPX' | 'benchmark:TA125')[];
		const benchmarks = keys
			.map((k) => {
				const b0 = bench(k, from);
				const points = b0 ? days.map((d) => ({ date: d, value: bench(k, d) })).filter((p): p is { date: string; value: number } => p.value !== null).map((p) => ({ date: p.date, value: (p.value / b0 - 1) * 100 })) : [];
				return { key: k, label: k === 'benchmark:SPX' ? 'S&P 500' : 'ТА-125', points };
			})
			.filter((b) => b.points.length > 1);
		// the money of the window: the period's own figure, or — for a strategy born inside it — its whole life
		const bars = live
			.map((r) => {
				const p = r.periods.find((x) => x.key === key);
				const all = r.periods.find((x) => x.key === 'all')!;
				const x = p ?? all;
				return { id: r.id, name: r.name, color: r.color, money: x.money, returnPct: x.returnPct, since: p || key === 'all' ? null : r.from };
			})
			.filter((b) => lines.some((l) => l.id === b.id) || Math.abs(b.money) > 0.005);
		return { key, from, to: end, lines, benchmarks, bars };
	};
	return {
		currency: C,
		asOf: end,
		chart: opts.chart ? chartOf(opts.chart) : null,
		total,
		portfolios: ports.map((p) => ({ id: p.id, name: p.name })),
		strategies: rows,
		none,
		unassigned: unassigned.sort((a, b) => b.date.localeCompare(a.date)),
		/** positions held for more than one strategy: a sale of them asks which one */
		multi,
		periodKeys: [...PERIODS.map((p) => p.key), 'all'] as const,
		weekAgo: dayBefore(end, 7)
	};
}

/** A strategy that still holds shares is not put away: its money would vanish from the picture */
export function archiveStrategy(app: Database.Database, market: Database.Database, id: number, on: boolean) {
	if (on && strategiesView(app, market).strategies.find((s) => s.id === id)?.holdings.length) throw new InputError({ form: 'В стратегии есть бумаги: сначала переведи их в другую' });
	return saveStrategy(app, { id, archived: on });
}

/** What the purchase form needs: the strategies, and for a position — which strategies hold its shares */
export function strategiesFor(app: Database.Database, market: Database.Database, positionId?: number | null) {
	const list = listStrategies(app);
	if (!positionId) return { strategies: list, held: [] as { id: number; qty: number }[] };
	const pos = app.prepare('select security_id, price_unit from positions where id = ?').get(positionId) as { security_id: number; price_unit: string } | undefined;
	if (!pos) return { strategies: list, held: [] };
	const evs = app.prepare(EVS).all(positionId) as Ev[];
	const f = unitFactor(pos.price_unit);
	const strat = new Map(evs.map((e) => [e.id, e.strategyId]));
	const held = heldByStrategy(trades(evs, marketView(market).splits(pos.security_id), f), (id) => strat.get(id) ?? null, f);
	return { strategies: list, held: [...held].map(([id, qty]) => ({ id, qty })) };
}
