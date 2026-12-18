import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { addEvent, createPortfolio, editEvent, positionView } from './portfolio.js';
import { dividendHistory, dividendView, reinvestOf } from './dividends.js';

// fictional shares and numbers only
describe('owner 28.11.2026: the dividends of a portfolio', () => {
	it('received this year by the shares held before each ex-date; yields, growth years, total return', () => {
		const app = openApp(':memory:').sqlite;
		const market = openMarket(':memory:').sqlite;
		const id = (market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('NYSE', 'stock', 'DVD', 'Divco', 'USD', 'USD', 'dvd') returning id`).get() as { id: number }).id;
		const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
		for (const [d, c] of [['2026-01-09', 10], ['2026-03-31', 10], ['2026-11-27', 9]] as const) px.run(id, d, c, c, c);
		const dv = market.prepare(`insert into market_corporate_actions (security_id, ex_date, kind, amount, provider_code) values (?, ?, 'dividend', ?, 'test')`);
		// 2023 1.0, 2024 1.2, 2025 1.4 a year (growing 2 years); 2026: 0.5 + 0.5
		for (const [d, a] of [['2023-06-01', 1], ['2024-06-01', 1.2], ['2025-06-01', 1.4], ['2026-03-01', 0.5], ['2026-06-01', 0.5]] as const) dv.run(id, d, a);
		const p = createPortfolio(app, { name: 'D', currency: 'USD' });
		addEvent(app, market, { portfolioId: p.id, securityId: id, kind: 'buy', date: '2026-01-09', qty: 100, price: 10, fee: 0, confirm: true });
		addEvent(app, market, { portfolioId: p.id, securityId: id, kind: 'sell', date: '2026-03-31', qty: 50, price: 10, fee: 0, confirm: true });
		const v = dividendView(app, market, p.id, '2026-11-28')!;
		const r = v.rows[0];
		// 100 × 0.5 in March, 50 × 0.5 in June
		expect(r.received).toBeCloseTo(75, 6);
		expect(r.payments.map((x) => x.shares)).toEqual([100, 50]);
		expect(r.ttm).toBeCloseTo(1, 6);
		expect(r.yieldNow).toBeCloseTo((1 / 9) * 100, 1);
		expect(r.yieldOnCost).toBeCloseTo(10, 1);
		expect(r.growthYears).toBe(2);
		expect(r.cut).toBe(false);
		// the price −10%, the dividends since the purchase on the 50 held: 75 / 500 = +15% — together +5%
		expect(r.priceReturn).toBeCloseTo(-10, 1);
		expect(r.totalReturn).toBeCloseTo(5, 1);
		expect(v.income).toBeCloseTo(50, 6);
	});

	it('the history by year: the change against the year before, growth years, a cut, the current year not complete', () => {
		const market = openMarket(':memory:').sqlite;
		const id = (market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('TASE', 'stock', 'BNK', 'Bank', 'ILS', 'ILA', 'bnk') returning id`).get() as { id: number }).id;
		const dv = market.prepare(`insert into market_corporate_actions (security_id, ex_date, kind, amount, provider_code) values (?, ?, 'dividend', ?, 'test')`);
		for (const [d, a] of [['2021-05-01', 100], ['2022-05-01', 80], ['2023-05-01', 90], ['2024-05-01', 120], ['2025-05-01', 60], ['2025-11-01', 70], ['2026-05-01', 70]] as const) dv.run(id, d, a);
		const h = dividendHistory(market, id, '2026-11-28');
		expect(h.years.map((y) => [y.year, y.total, y.change, y.partial])).toEqual([
			['2021', 100, null, false],
			['2022', 80, -20, false],
			['2023', 90, 12.5, false],
			['2024', 120, 33.3, false],
			['2025', 130, 8.3, false],
			['2026', 70, -46.2, true]
		]);
		expect(h.growthYears).toBe(3);
		expect(h.cuts).toEqual(['2022']);
	});

	it('18.12.2026: purchases made with dividends — what went back in and what the shares still held are worth', () => {
		const app = openApp(':memory:').sqlite;
		const market = openMarket(':memory:').sqlite;
		const id = (market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('NYSE', 'stock', 'DVD', 'Divco', 'USD', 'USD', 'dvd') returning id`).get() as { id: number }).id;
		const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
		for (const [d, c] of [['2025-06-02', 10], ['2026-02-02', 10], ['2026-07-01', 12], ['2026-09-01', 12], ['2026-11-27', 15]] as const) px.run(id, d, c, c, c);
		const dv = market.prepare(`insert into market_corporate_actions (security_id, ex_date, kind, amount, provider_code) values (?, ?, 'dividend', ?, 'test')`);
		dv.run(id, '2026-06-01', 1);
		const p = createPortfolio(app, { name: 'R', currency: 'USD' });
		const first = addEvent(app, market, { portfolioId: p.id, securityId: id, kind: 'buy', date: '2025-06-02', qty: 100, price: 10, fee: 0, confirm: true });
		// last year: bought with dividends, 10 at 10 (+1 fee); this year: 5 at 12, marked later by «Изменить»
		addEvent(app, market, { portfolioId: p.id, positionId: first.positionId, kind: 'buy', date: '2026-02-02', qty: 10, price: 10, fee: 1, funding: 'dividends', confirm: true });
		const late = addEvent(app, market, { portfolioId: p.id, positionId: first.positionId, kind: 'buy', date: '2026-07-01', qty: 5, price: 12, fee: 0, confirm: true });
		// a funding mark on a sale means nothing
		addEvent(app, market, { portfolioId: p.id, positionId: first.positionId, kind: 'sell', date: '2026-09-01', qty: 100, price: 12, fee: 0, funding: 'dividends', confirm: true });
		expect(reinvestOf(app, market, p.id, 'USD', '2026', '2026-11-28')).toMatchObject({ count: 1, total: 101, year: 101 });
		editEvent(app, market, late.eventId, { funding: 'dividends' });
		const events = positionView(app, market, first.positionId, '2026-11-28')!.events;
		expect(events.filter((e) => e.funding === 'dividends').map((e) => e.date)).toEqual(['2026-02-02', '2026-07-01']);
		const r = reinvestOf(app, market, p.id, 'USD', '2026', '2026-11-28')!;
		expect(r.count).toBe(2);
		expect(r.total).toBeCloseTo(161, 6);
		// the sale took the oldest 100 shares: both reinvested purchases are still held — 15 shares at 15
		expect(r.heldCost).toBeCloseTo(161, 6);
		expect(r.heldValue).toBeCloseTo(225, 6);
		expect(r.gainPct).toBeCloseTo(39.8, 1);
		expect(r.symbols).toEqual(['DVD']);
		// in the portfolio's dividends block, beside what was received
		expect(dividendView(app, market, p.id, '2026-11-28')!.reinvest?.count).toBe(2);
		// unmarked again by «Изменить»
		editEvent(app, market, late.eventId, { funding: null });
		expect(reinvestOf(app, market, p.id, 'USD', '2026', '2026-11-28')!.count).toBe(1);
		// a portfolio without such purchases has none
		const q = createPortfolio(app, { name: 'Q', currency: 'USD' });
		expect(reinvestOf(app, market, q.id, 'USD', '2026', '2026-11-28')).toBeNull();
	});
});
