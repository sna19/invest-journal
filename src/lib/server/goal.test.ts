import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { setYearGoal, yearGoal } from './goal.js';
import { InputError } from './journal.js';
import { addCash, addEvent, createPortfolio } from './portfolio.js';

const NOW = new Date('2026-07-01T10:00:00Z');
const TODAY = '2026-07-01';

describe('the goal of the year in money', () => {
	it('what the year earned against the goal: taken and still on paper apart', () => {
		const app = openApp(':memory:').sqlite;
		const market = openMarket(':memory:').sqlite;
		const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('TASE', 'stock', ?, ?, 'ILS', 'ILS', ?) returning id`);
		const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
		const id = (s: string, prices: [string, number][]) => {
			const x = (sec.get(s, s, s.toLowerCase()) as { id: number }).id;
			for (const [d, c] of prices) px.run(x, d, c, c, c);
			return x;
		};
		const sold = id('SOLD', [['2026-01-05', 100], ['2026-03-02', 130], [TODAY, 130]]);
		const held = id('HELD', [['2026-01-05', 100], ['2026-03-02', 100], [TODAY, 120]]);
		const p = createPortfolio(app, { name: 'Основной', kind: 'real', currency: 'ILS' });
		addCash(app, market, p.id, { kind: 'deposit', date: '2026-01-02', amount: 50_000, currency: 'ILS' }, NOW);
		const a = addEvent(app, market, { portfolioId: p.id, securityId: sold, kind: 'buy', date: '2026-01-05', qty: 100, price: 100, confirm: true }, NOW);
		const b = addEvent(app, market, { portfolioId: p.id, securityId: held, kind: 'buy', date: '2026-01-05', qty: 100, price: 100, confirm: true }, NOW);
		addEvent(app, market, { positionId: a.positionId, kind: 'sell', date: '2026-03-02', qty: 100, price: 130, confirm: true }, NOW);
		addCash(app, market, p.id, { kind: 'dividend', date: '2026-03-10', amount: 200, currency: 'ILS', positionId: b.positionId }, NOW);
		// a virtual portfolio does not earn money
		const paper = createPortfolio(app, { name: 'Проба', kind: 'virtual', currency: 'ILS' });
		addEvent(app, market, { portfolioId: paper.id, securityId: held, kind: 'buy', date: '2026-01-05', qty: 1000, price: 100, confirm: true }, NOW);

		const g = yearGoal(app, market, TODAY);
		// sold: +3 000 taken; a dividend of 200 taken; held: +2 000 on paper
		expect(g).toMatchObject({ year: 2026, goal: null, earned: 5200, taken: 3200, realized: 3000, dividends: 200, paper: 2000, daysLeft: 183 });
		expect(g.pace).toBeCloseTo(182 / 365, 6);
		setYearGoal(app, '40 000 ₪');
		expect(yearGoal(app, market, TODAY).goal).toBe(40000);
		expect(() => setYearGoal(app, 'много')).toThrow(InputError);
		expect(() => setYearGoal(app, -5)).toThrow(InputError);
		setYearGoal(app, '');
		expect(yearGoal(app, market, TODAY).goal).toBeNull();
		// the next year starts from nothing
		expect(yearGoal(app, market, '2027-01-02')).toMatchObject({ year: 2027, earned: 0, taken: 0 });
	});
});
