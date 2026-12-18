import type Database from 'better-sqlite3';
import { saleResult, trades, unitFactor } from '../portfolio.js';
import { eventsOf, marketView } from './portfolio.js';
import { splitScale } from './market/splits.js';
import { trailLevel } from './protection.js';

/**
 * Owner 18.12.2026: «акции были проданы, но не в рамках стопа — нужно проверить брокера, насколько он продаёт
 * правильно: показатель надёжности, статистика и разницы». Every sale of a real portfolio made while a stop stood
 * at the broker («Я выставил у брокера»), or recorded with the reason «стоп» under the trade's stop, is set against:
 * - the stop's level that day (a trailing one — the highest close since it was placed, minus its %);
 * - the stop-limit's limit: a stop-limit must never fill under it;
 * - the day's prices: the open (a gap under the stop is the market, not the broker — a fair fill is near the open),
 *   the low (a sale while the low stayed over the stop was not the stop), the days the stop was touched before.
 * The fair price is the stop, or the open when the day opened under it; the deviation is the fill against it.
 * Daily prices only: within the day the order of the moves is unknown, so a tolerance (0.5% or a tick) is allowed.
 * The broker is the portfolio (one account — one broker).
 */
export const TOLERANCE_PCT = 0.5;

export type Verdict = 'ok' | 'gap' | 'slip' | 'limit' | 'early' | 'late' | 'nodata';

export interface StopSale {
	eventId: number;
	positionId: number;
	portfolioId: number;
	portfolio: string;
	securityId: number;
	symbol: string;
	date: string;
	qty: number;
	price: number;
	priceUnit: string;
	currency: string;
	/** order — placed at the broker; plan — the trade's stop, the sale recorded with the reason «стоп» */
	source: 'order' | 'plan';
	type: 'fixed' | 'trail';
	trailPct: number | null;
	level: number;
	limit: number | null;
	open: number | null;
	low: number | null;
	high: number | null;
	/** the stop, or the open when the day opened under it */
	fair: number;
	/** the fill against the fair price, %: minus — sold cheaper */
	deviationPct: number;
	/** the fill against the stop's level, % */
	vsStopPct: number;
	/** what the deviation cost (minus) or brought, in the portfolio's currency */
	money: number;
	/** the first day after the order when the low touched the level, if before the sale day */
	touchedOn: string | null;
	verdict: Verdict;
	/** the cycle (18.12.2026, one small axis): the mean purchase price of the shares sold (FIFO), the first purchase */
	buyPrice: number | null;
	firstBuy: string | null;
	/** the sale against the purchase, % (the position's currency, fees in) and in the portfolio's money */
	pnlPct: number | null;
	pnlMoney: number | null;
	/** the trade as a candle: the lowest and the highest price from the first purchase to the sale (MAE / MFE) */
	heldLow: number | null;
	heldHigh: number | null;
	/** the target: the order's take-profit, or the trade's target */
	target: number | null;
	/** the result in risks: (sale − purchase) / (purchase − stop); null — the stop was not under the purchase */
	r: number | null;
}

export interface BrokerStats {
	portfolioId: number;
	portfolio: string;
	currency: string;
	n: number;
	/** the sales filled fairly (ok, gap) of those with the day's prices, % */
	reliability: number | null;
	ok: number;
	gap: number;
	slip: number;
	limit: number;
	early: number;
	late: number;
	nodata: number;
	avgDeviationPct: number | null;
	worstDeviationPct: number | null;
	/** the sum the deviations cost, in the portfolio's currency (negative — lost) */
	money: number;
}

const round = (x: number, k = 100) => Math.round(x * k) / k;

export function stopSales(app: Database.Database, market: Database.Database, opts: { portfolioId?: number } = {}): StopSale[] {
	const m = marketView(market);
	const sales = app
		.prepare(
			`select e.id, e.position_id as positionId, e.date, e.qty, e.price, e.created_at as createdAt,
			        s.security_id as securityId, s.symbol, s.price_unit as priceUnit, s.currency, p.id as portfolioId, p.name as portfolio, p.currency as pc,
			        (select reason from trade_reviews r where r.event_id = e.id) as reason
			   from position_events e join positions s on s.id = e.position_id join portfolios p on p.id = s.portfolio_id
			  where e.kind = 'sell' and e.cancelled_at is null and p.kind = 'real' and p.auto_source_id is null
			    and not exists (select 1 from position_events r where r.reverses_event_id = e.id and r.cancelled_at is null)
			    and (? is null or p.id = ?)
			  order by e.date desc, e.id desc`
		)
		.all(opts.portfolioId ?? null, opts.portfolioId ?? null) as {
		id: number;
		positionId: number;
		date: string;
		qty: number;
		price: number;
		createdAt: string;
		securityId: number;
		symbol: string;
		priceUnit: string;
		currency: string;
		portfolioId: number;
		portfolio: string;
		pc: string;
		reason: string | null;
	}[];
	// the order in force at the sale: placed by its day, not replaced or cancelled before the sale was recorded
	const orderQ = app.prepare(
		`select type, stop, limit_price as limitPrice, trail_pct as trailPct, take_profit as takeProfit, base_price as basePrice, set_date as setDate
		   from protection_orders where position_id = ? and set_date <= ? and (cancelled_at is null or cancelled_at >= ?)
		  order by id desc limit 1`
	);
	const planQ = app.prepare(`select stop from trade_plans where position_id = ? and created_at <= ? and stop is not null order by id desc limit 1`);
	const targetQ = app.prepare(`select target from trade_plans where position_id = ? and created_at <= ? and target is not null order by id desc limit 1`);
	const barsQ = market.prepare(`select date, open, low, high, close from market_prices_daily where security_id = ? and date >= ? and date <= ? order by date`);
	const out: StopSale[] = [];
	for (const s of sales) {
		const o = orderQ.get(s.positionId, s.date, s.createdAt) as
			| { type: 'fixed' | 'trail'; stop: number | null; limitPrice: number | null; trailPct: number | null; takeProfit: number | null; basePrice: number | null; setDate: string }
			| undefined;
		let source: StopSale['source'] = 'order';
		let type: StopSale['type'] = 'fixed';
		let setDate = s.date;
		let level: number | null = null;
		let limit: number | null = null;
		const scale = splitScale(market, s.securityId);
		const bar = (r: { date: string; open: number | null; low: number | null; high: number | null; close: number }) => {
			const k = scale(r.date);
			return { date: r.date, open: r.open === null ? null : r.open / k, low: r.low === null ? null : r.low / k, high: r.high === null ? null : r.high / k, close: r.close / k };
		};
		if (o) {
			setDate = o.setDate;
			if (o.type === 'fixed') {
				level = o.stop;
				limit = o.limitPrice;
			} else if (o.trailPct) {
				type = 'trail';
				// the closes from the day it was placed to the day before the sale: the level the order stood at that morning
				const closes = (barsQ.all(s.securityId, o.setDate, s.date) as Parameters<typeof bar>[0][]).map(bar).filter((b) => b.date < s.date).map((b) => b.close);
				level = trailLevel(o.basePrice ?? 0, closes, o.trailPct);
			}
		} else if (s.reason === 'stop') {
			source = 'plan';
			level = (planQ.get(s.positionId, s.createdAt) as { stop: number } | undefined)?.stop ?? null;
		}
		if (!level || !(level > 0)) continue;
		// a sale at the take-profit is the other leg of the order, not the stop
		if (o?.takeProfit && s.price >= o.takeProfit * (1 - TOLERANCE_PCT / 100)) continue;
		const bars = (barsQ.all(s.securityId, setDate, s.date) as Parameters<typeof bar>[0][]).map(bar);
		const day = bars.find((b) => b.date === s.date) ?? null;
		// a trailing level moves up with the closes: the touch is checked against the level of each day
		let touchedOn: string | null = null;
		if (type === 'fixed') touchedOn = bars.find((b) => b.date > setDate && b.date < s.date && b.low !== null && b.low <= level! * (1 - 1e-9))?.date ?? null;
		else if (o?.trailPct) {
			let top = o.basePrice ?? 0;
			for (const b of bars) {
				if (b.date >= s.date) break;
				if (b.date > setDate && b.low !== null && b.low <= top * (1 - o.trailPct / 100)) {
					touchedOn = b.date;
					break;
				}
				top = Math.max(top, b.close);
			}
		}
		const gapped = !!day && day.open !== null && day.open < level;
		const fair = gapped ? day!.open! : level;
		const deviationPct = (s.price / fair - 1) * 100;
		const f = unitFactor(s.priceUnit);
		const money = (s.price - fair) * s.qty * f * m.conv(s.currency, s.pc, s.date);
		const tol = Math.max(TOLERANCE_PCT, 100 * (s.priceUnit === 'ILA' ? 1 / fair : 0.01 / fair));
		let verdict: Verdict;
		if (limit !== null && s.price < limit * (1 - 1e-6)) verdict = 'limit';
		else if (!day || day.low === null) verdict = 'nodata';
		else if (day.low > level * (1 + tol / 100) && s.price > level) {
			// over the stop all day: a sale by hand with its own reason is not the stop's; without a reason — asked about
			if (s.reason && s.reason !== 'stop') continue;
			verdict = 'early';
		}
		else if (touchedOn) verdict = 'late';
		else if (deviationPct >= -tol) verdict = gapped ? 'gap' : 'ok';
		else verdict = 'slip';
		const list = trades(eventsOf(app, s.positionId), m.splits(s.securityId), f);
		const sold = list.find((t) => t.id === s.id);
		const res = sold ? saleResult(list, f, sold) : null;
		const held = res?.firstBuy ? (barsQ.all(s.securityId, res.firstBuy, s.date) as Parameters<typeof bar>[0][]).map(bar) : [];
		const lows = held.map((b) => b.low ?? b.close);
		const highs = held.map((b) => b.high ?? b.close);
		const buyPrice = res ? res.avgBuy : null;
		const target = o?.takeProfit ?? (targetQ.get(s.positionId, s.createdAt) as { target: number } | undefined)?.target ?? null;
		out.push({
			eventId: s.id,
			positionId: s.positionId,
			portfolioId: s.portfolioId,
			portfolio: s.portfolio,
			securityId: s.securityId,
			symbol: s.symbol,
			date: s.date,
			qty: s.qty,
			price: s.price,
			priceUnit: s.priceUnit,
			currency: s.currency,
			source,
			type,
			trailPct: o?.trailPct ?? null,
			level: round(level, 10000),
			limit,
			open: day?.open ?? null,
			low: day?.low ?? null,
			high: day?.high ?? null,
			fair: round(fair, 10000),
			deviationPct: round(deviationPct),
			vsStopPct: round((s.price / level - 1) * 100),
			money: round(money),
			touchedOn,
			verdict,
			buyPrice: buyPrice === null ? null : round(buyPrice, 10000),
			firstBuy: res?.firstBuy || null,
			pnlPct: res?.pct === null || res?.pct === undefined ? null : round(res.pct),
			pnlMoney: res ? round(res.profitPc) : null,
			heldLow: lows.length ? Math.min(...lows, s.price) : null,
			heldHigh: highs.length ? Math.max(...highs, s.price) : null,
			target,
			r: buyPrice !== null && buyPrice - level > 1e-9 ? round((s.price - buyPrice) / (buyPrice - level)) : null
		});
	}
	return out;
}

/** a broker's numbers: how many stop sales were filled fairly, the average and the worst deviation, what it cost */
export function brokerStats(rows: StopSale[], currencies: Map<number, string>): BrokerStats[] {
	const by = new Map<number, StopSale[]>();
	for (const r of rows) by.set(r.portfolioId, [...(by.get(r.portfolioId) ?? []), r]);
	return [...by.entries()].map(([id, xs]) => {
		const count = (v: Verdict) => xs.filter((x) => x.verdict === v).length;
		const judged = xs.filter((x) => x.verdict !== 'nodata' && x.verdict !== 'early');
		const fair = judged.filter((x) => x.verdict === 'ok' || x.verdict === 'gap').length;
		const dev = judged.map((x) => x.deviationPct);
		return {
			portfolioId: id,
			portfolio: xs[0].portfolio,
			currency: currencies.get(id) ?? 'ILS',
			n: xs.length,
			reliability: judged.length ? Math.round((fair / judged.length) * 100) : null,
			ok: count('ok'),
			gap: count('gap'),
			slip: count('slip'),
			limit: count('limit'),
			early: count('early'),
			late: count('late'),
			nodata: count('nodata'),
			avgDeviationPct: dev.length ? round(dev.reduce((a, b) => a + b, 0) / dev.length) : null,
			worstDeviationPct: dev.length ? Math.min(...dev) : null,
			money: round(xs.filter((x) => x.verdict !== 'early').reduce((n, x) => n + x.money, 0))
		};
	});
}

export function executionView(app: Database.Database, market: Database.Database, opts: { portfolioId?: number } = {}) {
	const sales = stopSales(app, market, opts);
	const currencies = new Map((app.prepare('select id, currency from portfolios').all() as { id: number; currency: string }[]).map((p) => [p.id, p.currency]));
	return { tolerancePct: TOLERANCE_PCT, brokers: brokerStats(sales, currencies), sales };
}
