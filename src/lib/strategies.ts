import { cashFlow, fifo, twr, type Book, type Market, type Trade } from './portfolio.js';

/**
 * Investment strategies (1.12.2026), the arithmetic. A strategy is a small portfolio made of the purchases given to
 * it: its return is time-weighted like the whole portfolio's (so buying more does not look like profit), sales and
 * dividends leave it as money taken out, and what it earned in money is its value plus what left it less what
 * came in.
 */

/** the lots without a strategy stand under this id */
export const NO_STRATEGY = 0;

/**
 * The trades of one position, each given to a strategy. A buy goes to its own. A sale of a strategy takes that
 * strategy's lots, oldest first; a sale without one takes the position's lots in the order they were bought —
 * whatever strategy they belong to — and is split between those strategies.
 */
export function splitByStrategy(trades: Trade[], strategyOf: (eventId: number) => number | null): Map<number, Trade[]> {
	const IN = (k: Trade['kind']) => k === 'buy' || k === 'opening';
	const out = new Map<number, Trade[]>();
	const put = (s: number, t: Trade) => out.set(s, [...(out.get(s) ?? []), t]);
	const lots: { strategy: number; qty: number }[] = [];
	for (const t of [...trades].sort((a, b) => a.date.localeCompare(b.date) || (IN(a.kind) === IN(b.kind) ? a.id - b.id : IN(a.kind) ? -1 : 1))) {
		const s = strategyOf(t.id) ?? NO_STRATEGY;
		if (IN(t.kind)) {
			lots.push({ strategy: s, qty: t.qty });
			put(s, t);
			continue;
		}
		const taken = new Map<number, number>();
		let left = t.qty;
		const take = (only: number | null) => {
			for (const lot of lots) {
				if (left <= 1e-9) break;
				if (lot.qty <= 1e-9 || (only !== null && lot.strategy !== only)) continue;
				const q = Math.min(lot.qty, left);
				lot.qty -= q;
				left -= q;
				taken.set(lot.strategy, (taken.get(lot.strategy) ?? 0) + q);
			}
		};
		// its own strategy first; what it does not hold comes in the order of the purchases
		if (s !== NO_STRATEGY) take(s);
		take(null);
		for (const [strategy, q] of taken) put(strategy, { ...t, qty: q, fee: t.qty ? (t.fee * q) / t.qty : 0 });
	}
	return out;
}

/** How many shares of a position each strategy holds now */
export function heldByStrategy(trades: Trade[], strategyOf: (eventId: number) => number | null, f: number): Map<number, number> {
	const out = new Map<number, number>();
	for (const [s, list] of splitByStrategy(trades, strategyOf)) {
		const q = fifo(list, f).qty;
		if (q > 1e-9) out.set(s, q);
	}
	return out;
}

export interface SleevePosition {
	positionId: number;
	securityId: number;
	f: number;
	currency: string;
	/** the strategy's trades of the position, `fx` — into the sleeve's currency on the trade's day */
	trades: Trade[];
	/** dividends on the shares this strategy held, in the position's currency */
	dividends: { date: string; amount: number }[];
}

/**
 * A strategy as a book the portfolio's own arithmetic can read: its trades, and — as money that came and left at
 * once — the proceeds of its sales and its dividends. A sleeve keeps no cash: what is sold or paid out leaves it.
 */
export function sleeveBook(currency: string, positions: SleevePosition[]): Book {
	const cash: Book['cash'] = [];
	let id = -1;
	// the money leaves right after what brought it (the same `at`), so a later buy of the day never spends it
	const sleeve = positions.map((p) => ({ ...p, trades: p.trades.map((t) => ({ ...t, at: t.at ?? '1' })) }));
	for (const p of sleeve) {
		for (const t of p.trades) if (t.kind === 'sell') cash.push({ id: id--, date: t.date, kind: 'withdraw', amount: t.qty * t.price * p.f - t.fee, currency: p.currency, at: t.at });
		for (const d of p.dividends) {
			cash.push({ id: id--, date: d.date, kind: 'dividend', amount: d.amount, currency: p.currency, at: '0' });
			cash.push({ id: id--, date: d.date, kind: 'withdraw', amount: d.amount, currency: p.currency, at: '0' });
		}
	}
	return { currency, positions: sleeve.map((p) => ({ id: p.positionId, securityId: p.securityId, f: p.f, currency: p.currency, trades: p.trades })), cash };
}

export const PERIODS = [
	{ key: 'day', days: 1 },
	{ key: 'week', days: 7 },
	{ key: 'month', days: 30 },
	{ key: 'm3', days: 91 },
	{ key: 'm6', days: 182 },
	{ key: 'year', days: 365 }
] as const;
export type PeriodKey = (typeof PERIODS)[number]['key'];
export const dayBefore = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') - n * 86400000).toISOString().slice(0, 10);

export interface PeriodResult {
	key: PeriodKey | 'all';
	from: string;
	/** time-weighted, % */
	returnPct: number | null;
	/** what it earned in the period, in the sleeve's currency: the change of its value less the money that came, plus the money that left */
	money: number;
}

export interface SleeveResult {
	from: string | null;
	value: number;
	/** money put in less money taken out, since the start */
	net: number;
	periods: PeriodResult[];
	/** growth of 1 from the start, on every day the money moved and at the marks — for a chart */
	series: { date: string; growth: number; value: number }[];
}

/**
 * A strategy's return and money by period, up to `end`. A period shows only when the strategy is older than it:
 * a week's return of a strategy started on Tuesday would be its whole life under another name.
 */
export function sleeveResult(book: Book, m: Market, end: string): SleeveResult {
	const { flows } = cashFlow(book, m);
	if (!flows.length) return { from: null, value: 0, net: 0, periods: [], series: [] };
	const from = flows[0].date;
	const marks = PERIODS.map((p) => dayBefore(end, p.days)).filter((d) => d >= from);
	const t = twr(book, m, end, marks);
	const at = (d: string) => t.series.find((s) => s.date === d);
	const last = t.series.at(-1)!;
	const flowAfter = (d: string) => flows.filter((f) => f.date > d && f.date <= end).reduce((n, f) => n + f.value, 0);
	const periods: PeriodResult[] = [];
	for (const p of PERIODS) {
		const d = dayBefore(end, p.days);
		const s = d >= from ? at(d) : undefined;
		if (!s || s.growth <= 0) continue;
		periods.push({ key: p.key, from: d, returnPct: (last.growth / s.growth - 1) * 100, money: last.value - s.value - flowAfter(d) });
	}
	const net = flows.reduce((n, f) => n + f.value, 0);
	periods.push({ key: 'all', from, returnPct: t.twr === null ? null : t.twr * 100, money: last.value - net });
	return { from, value: last.value, net, periods, series: t.series.map((s) => ({ date: s.date, growth: s.growth, value: s.value })) };
}

/** A budget's fill: the share held against the share meant, 1 = exactly; null — no budget set */
export function fillOf(sharePct: number, targetPct: number | null): number | null {
	return targetPct && targetPct > 0 ? sharePct / targetPct : null;
}

export type BudgetState = 'none' | 'low' | 'ok' | 'near' | 'over';
/**
 * How a budget reads. A share to hold (a jug): under nine tenths — filling, about the mark — full, a tenth over —
 * spilling. A ceiling (a thermometer): cool to four fifths of it, near up to the mark, past it — off the scale.
 */
export function budgetState(fill: number | null, kind: 'target' | 'max'): BudgetState {
	if (fill === null) return 'none';
	if (kind === 'max') return fill > 1 ? 'over' : fill > 0.8 ? 'near' : 'ok';
	return fill > 1.1 ? 'over' : fill >= 0.9 ? 'ok' : 'low';
}

// ── strategies compared on one chart ────────────────────────────────────────────────────────────────────

/** The days of a chart from `from` to `end`, both included: every day, or thinned so that about `max` stand */
export function chartDays(from: string, end: string, max = 160): string[] {
	const n = Math.max(0, Math.round((Date.parse(end) - Date.parse(from)) / 86400000));
	const step = Math.max(1, Math.ceil(n / max));
	const out: string[] = [];
	for (let i = 0; i < n; i += step) out.unshift(dayBefore(end, i));
	return [from, ...out.filter((d) => d > from)];
}

/**
 * A strategy's line for the comparison: its return in % from the start of the window. A strategy older than the
 * window starts at zero on the window's first day; one born in the window — at zero the day before its first purchase, so
 * the line's end is its whole return. `money` — what it earned by that day since the same start, in the book's
 * currency. A strategy that held nothing in the window has no line.
 */
export function sleeveLine(book: Book, m: Market, end: string, from: string, days: string[]): { date: string; value: number; money: number }[] {
	const { flows } = cashFlow(book, m);
	if (!flows.length) return [];
	const start = flows[0].date;
	const t = twr(book, m, end, days);
	// what came in (less what left) after a day and up to another: the money earned is the value's change without it
	const flowed = (after: string, upTo: string) => flows.filter((f) => f.date > after && f.date <= upTo).reduce((n, f) => n + f.value, 0);
	// born in the window (or on its first day): from its money, so the first day's move from the purchase price counts
	if (start >= from) return [{ date: dayBefore(start, 1), value: 0, money: 0 }, ...t.series.map((s) => ({ date: s.date, value: (s.growth - 1) * 100, money: s.value - flowed('', s.date) }))];
	const base = t.series.find((s) => s.date === from);
	if (!base || base.growth <= 0) return [];
	if (base.value <= 1e-9 && !flows.some((f) => f.date > from)) return [];
	return t.series.filter((s) => s.date >= from).map((s) => ({ date: s.date, value: (s.growth / base.growth - 1) * 100, money: s.value - base.value - flowed(from, s.date) }));
}
