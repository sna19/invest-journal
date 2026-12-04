import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { freeChart } from './freeChart.js';
import { addCash, addEvent, createPortfolio } from './portfolio.js';

const NOW = new Date('2026-06-30T10:00:00Z');
const TODAY = '2026-06-30';

describe('the free chart: anything with prices on one scale', () => {
	it('a security is a percent from its first day in the period; a portfolio — its return, whatever money came in', () => {
		const app = openApp(':memory:').sqlite;
		const market = openMarket(':memory:').sqlite;
		const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('NASDAQ', ?, ?, ?, 'USD', 'USD', ?) returning id`);
		const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
		const add = (type: string, s: string, prices: [string, number][]) => {
			const id = (sec.get(type, s, `${s} Corp`, s.toLowerCase()) as { id: number }).id;
			for (const [d, c] of prices) px.run(id, d, c, c, c);
			return id;
		};
		const days: string[] = ['2026-01-05', '2026-03-02', '2026-06-01', TODAY];
		const up = add('stock', 'UP', days.map((d, i) => [d, [100, 110, 120, 150][i]]));
		const fund = add('etf', 'FND', days.map((d, i) => [d, [50, 50, 45, 40][i]]));
		// bought in March only: its line starts there
		const late = add('stock', 'LATE', days.slice(1).map((d, i) => [d, [10, 11, 12][i]]));
		const none = add('stock', 'NONE', []);
		const p = createPortfolio(app, { name: 'Основной', kind: 'real', currency: 'USD' });
		addCash(app, market, p.id, { kind: 'deposit', date: '2026-01-02', amount: 10_000, currency: 'USD' }, NOW);
		addEvent(app, market, { portfolioId: p.id, securityId: up, kind: 'buy', date: '2026-01-05', qty: 100, price: 100, confirm: true }, NOW);
		// more money in June changes the value, not the return
		addCash(app, market, p.id, { kind: 'deposit', date: '2026-06-01', amount: 50_000, currency: 'USD' }, NOW);

		const c = freeChart(app, market, { ids: [up, fund, late, none, up, 999999], portfolios: [p.id, 777], period: '1Y' }, TODAY);
		expect(c).toMatchObject({ period: '1Y', from: '2025-06-30', to: TODAY });
		expect(c.lines.map((l) => [l.key, l.kind, l.label, l.type, l.changePct, l.from])).toEqual([
			[`s${up}`, 'security', 'UP', 'stock', 50, '2026-01-05'],
			[`s${fund}`, 'security', 'FND', 'etf', -20, '2026-01-05'],
			[`s${late}`, 'security', 'LATE', 'stock', 20, '2026-03-02'],
			[`s${none}`, 'security', 'NONE', 'stock', null, null],
			[`p${p.id}`, 'portfolio', 'Основной', 'real', expect.any(Number), '2026-01-02']
		]);
		expect(c.lines[0].points).toEqual([
			{ date: '2026-01-05', value: 0 },
			{ date: '2026-03-02', value: 10 },
			{ date: '2026-06-01', value: 20 },
			{ date: TODAY, value: 50 }
		]);
		// the portfolio: 10 000 with 100 shares 100 → 150 is +50% on the invested 10 000, and the 50 000 that came in June at 120
		// earned nothing: (10 000 + 2 000) → +20% by June, then 62 000 → 65 000
		const port = c.lines.at(-1)!;
		expect(port.points[0].value).toBe(0);
		expect(port.changePct).toBeCloseTo(((12_000 / 10_000) * (65_000 / 62_000) - 1) * 100, 1);
		// a shorter period counts from its own first day
		const m = freeChart(app, market, { ids: [up], portfolios: [p.id], period: '1M' }, TODAY);
		expect(m.lines[0]).toMatchObject({ from: '2026-06-01', changePct: 25 });
		expect(m.lines[1].points[0]).toMatchObject({ value: 0 });
		expect(m.lines[1].changePct).toBeCloseTo((65_000 / 62_000 - 1) * 100, 1);
		// a strange period falls back to a year; nothing asked — nothing drawn
		expect(freeChart(app, market, { ids: [], portfolios: [], period: 'forever' }, TODAY)).toMatchObject({ period: '1Y', lines: [] });
	});
});
