import type Database from 'better-sqlite3';
import { israelDate } from '../hypothesis.js';
import { twr } from '../portfolio.js';
import { benchmarkId, book, marketView, portfolioView } from './portfolio.js';

/**
 * «Что произошло» — the day of a portfolio in words (owner 5.12.2026: «мой портфель имеет огромные заголовки, алерты…
 * но он не рассказывает сверху главное: что произошло вчера, что с портфелем, bottom line. Цифры, цифры, цифры. Мне
 * важно открыть портфель и увидеть — что произошло сегодня (вчера)»). The facts a sentence can be made of, in the
 * order one asks them: how much, against the market, because of what, what was done, how it stands in a longer view.
 * Nothing new is measured — the same day's change the summary shows, taken apart.
 */
export interface DayMover {
	positionId: number;
	securityId: number;
	symbol: string;
	name: string;
	/** the price's change, % — and its money in the portfolio's currency (the rate's part included) */
	pct: number;
	money: number;
	weight: number;
	/** a strong move of the day (max(2 ATR, 3%)): how it splits and what the news said */
	strong: { marketPct: number | null; sectorPct: number | null; ownPct: number | null; news: number; title: string | null } | null;
}
export interface DayStory {
	/** the day the numbers are of; `live` — today's session, the quotes still moving */
	date: string;
	live: boolean;
	currency: string;
	value: number;
	money: number;
	pct: number | null;
	/** the portfolio's index over the same day (null — it did not trade that day) */
	bench: { label: string; pct: number } | null;
	/** the part of the day's money that is the rate's doing (securities and cash in another currency), and the dollar's move against the shekel, % */
	fx: { money: number; usdPct: number } | null;
	up: number;
	down: number;
	/** positions whose latest price is of an earlier day (another exchange was closed): they are not in the day */
	stale: number;
	/** the largest by money, either way */
	movers: DayMover[];
	/** what the owner did that day */
	events: { kind: 'buy' | 'sell' | 'dividend' | 'deposit' | 'withdraw'; symbol: string | null; qty: number | null; price: number | null; priceUnit: string | null; amount: number | null; currency: string | null }[];
	/** the return of the last week and month, % (time-weighted, deposits do not count); null — the portfolio is younger */
	weekPct: number | null;
	monthPct: number | null;
}

const BENCH: Record<string, { key: 'benchmark:SPX' | 'benchmark:TA125'; label: string }> = { USD: { key: 'benchmark:SPX', label: 'S&P 500' }, ILS: { key: 'benchmark:TA125', label: 'ТА-125' } };
const ago = (date: string, days: number) => new Date(Date.parse(date + 'T12:00:00Z') - days * 86_400_000).toISOString().slice(0, 10);

export function dayStory(app: Database.Database, market: Database.Database, id: number, today = israelDate()): DayStory | null {
	const v = portfolioView(app, market, id, today);
	const day = v?.summary.day;
	if (!v || !day) return null;
	const pc = v.summary.currency;
	const m = marketView(market);
	const live = day.date >= today;
	const held = v.positions.filter((p) => p.qty > 0 && p.dayPc !== null && p.dayPct !== null);
	const inDay = held.filter((p) => p.dayDate === day.date);
	// the rate's part: what the positions and the cash in another currency gained or lost by the dollar's move alone
	const fxm = m.fxMove(day.date, live);
	const ratio = (cur: string) => (cur === pc ? 1 : pc === 'ILS' ? fxm.now / fxm.prev : fxm.prev / fxm.now);
	let fxMoney = 0;
	let foreign = false;
	for (const p of inDay) {
		if (p.currency === pc) continue;
		foreign = true;
		fxMoney += (p.dayBase ?? 0) * (ratio(p.currency) - 1);
	}
	for (const b of v.summary.balances) {
		if (b.currency === pc || !b.amount) continue;
		foreign = true;
		const at = (rate: number) => (pc === 'ILS' ? b.amount * rate : b.amount / rate);
		fxMoney += at(fxm.now) - at(fxm.prev);
	}
	// the index of the portfolio's currency, if it has the same day
	const b = BENCH[pc];
	const bid = b ? benchmarkId(market, b.key) : undefined;
	const bm = bid ? m.dayMove(bid) : null;
	// …and the same day's length: an index whose close before stands days earlier than the securities' (a hole in its
	// history) would be a week's move called a day's
	const prevQ = market.prepare('select max(date) as d from market_prices_daily where security_id = ? and date < ?');
	const prevOf = (sid: number) => (prevQ.get(sid, day.date) as { d: string | null }).d;
	const sameDay = live || !bid || !inDay.length || inDay.some((p) => prevOf(p.securityId) === prevOf(bid));
	const strongQ = market.prepare('select market_pct as marketPct, sector_pct as sectorPct, own_pct as ownPct, news, top_title as title from news_moves where security_id = ? and date = ?');
	const movers: DayMover[] = [...inDay]
		.sort((a, b) => Math.abs(b.dayPc!) - Math.abs(a.dayPc!))
		.slice(0, 5)
		.map((p) => ({
			positionId: p.id,
			securityId: p.securityId,
			symbol: p.symbol,
			name: p.name,
			pct: p.dayPct!,
			money: p.dayPc!,
			weight: p.weight,
			strong: (strongQ.get(p.securityId, day.date) as DayMover['strong'] | undefined) ?? null
		}));
	// what was done that day: trades, dividends, money in and out
	const trades = app
		.prepare(
			`select e.kind, e.qty, e.price, s.symbol, s.price_unit as priceUnit from position_events e join positions s on s.id = e.position_id
			  where s.portfolio_id = ? and e.date = ? and e.kind in ('buy', 'sell') and e.cancelled_at is null
			    and e.id not in (select reverses_event_id from position_events where reverses_event_id is not null) order by e.id`
		)
		.all(id, day.date) as { kind: 'buy' | 'sell'; qty: number; price: number; symbol: string; priceUnit: string }[];
	const cash = app
		.prepare(
			`select c.kind, c.amount, c.currency, s.symbol from cash_events c left join positions s on s.id = c.position_id
			  where c.portfolio_id = ? and c.date = ? and c.kind in ('dividend', 'deposit', 'withdraw') and c.cancelled_at is null
			    and c.id not in (select reverses_event_id from cash_events where reverses_event_id is not null) order by c.id`
		)
		.all(id, day.date) as { kind: 'dividend' | 'deposit' | 'withdraw'; amount: number; currency: string; symbol: string | null }[];
	// a week and a month back, by the same chain-linked return the summary shows
	const marks = [ago(day.date, 7), ago(day.date, 30)];
	const t = twr(book(app, m, id).book, m, today, marks);
	const now = t.series.at(-1)?.growth ?? null;
	const since = (d: string) => {
		const at = t.series.find((x) => x.date === d)?.growth;
		return now !== null && at && t.from && d >= t.from ? (now / at - 1) * 100 : null;
	};
	return {
		date: day.date,
		live,
		currency: pc,
		value: v.summary.value,
		money: day.money,
		pct: day.pct,
		bench: b && bm && bm.date === day.date && sameDay ? { label: b.label, pct: (bm.now / bm.prev - 1) * 100 } : null,
		fx: foreign ? { money: fxMoney, usdPct: (fxm.now / fxm.prev - 1) * 100 } : null,
		up: inDay.filter((p) => p.dayPct! > 0).length,
		down: inDay.filter((p) => p.dayPct! < 0).length,
		stale: held.length - inDay.length,
		movers,
		events: [
			...trades.map((e) => ({ kind: e.kind, symbol: e.symbol, qty: e.qty, price: e.price, priceUnit: e.priceUnit, amount: null, currency: null })),
			...cash.map((c) => ({ kind: c.kind, symbol: c.symbol, qty: null, price: null, priceUnit: null, amount: c.amount, currency: c.currency }))
		],
		weekPct: since(marks[0]),
		monthPct: since(marks[1])
	};
}
