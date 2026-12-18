import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { addEvent, createPortfolio } from './portfolio.js';
import { dividendView } from './dividends.js';
import { importStatement, readLine } from './dividendImport.js';

// fictional tickers and numbers only
describe('owner 18.12.2026: dividends from a pasted broker statement', () => {
	it('reads a line in any order, with signs, currency marks and words around', () => {
		expect(readLine('DVD 17.11.2026 4.20')).toEqual({ symbol: 'DVD', date: '2026-11-17', amount: 4.2, currency: 'USD' });
		expect(readLine('Дивиденд  +$31.40  DVD  14 2026-11-14')).toEqual({ symbol: 'DVD', date: '2026-11-14', amount: 31.4, currency: 'USD' });
		expect(readLine('2025-12-31 ABC −$12.30')).toEqual({ symbol: 'ABC', date: '2025-12-31', amount: -12.3, currency: 'USD' });
		expect(readLine('BNK.TA 5/3/2026 ₪1,250.5')).toEqual({ symbol: 'BNK.TA', date: '2026-03-05', amount: 1250.5, currency: 'ILS' });
		expect(readLine('just words 12.50')).toBeNull();
		expect(readLine('DVD 31.02.2026 3')).toBeNull();
	});

	it('checks first, records on apply; adds up corrections, ties to positions, skips what is recorded', () => {
		const app = openApp(':memory:').sqlite;
		const market = openMarket(':memory:').sqlite;
		const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('NYSE', 'stock', ?, ?, 'USD', 'USD', ?) returning id`);
		const dvd = (sec.get('DVD', 'Divco', 'dvd') as { id: number }).id;
		const old = (sec.get('OLD', 'Oldco', 'old') as { id: number }).id;
		const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
		for (const s of [dvd, old]) for (const d of ['2025-01-02', '2025-06-02', '2026-01-02']) px.run(s, d, 10, 10, 10);
		const p = createPortfolio(app, { name: 'D', currency: 'USD' });
		const held = addEvent(app, market, { portfolioId: p.id, securityId: dvd, kind: 'buy', date: '2026-01-02', qty: 10, price: 10, fee: 0, confirm: true });
		// sold last year: its late payment still goes to it, and the position shows in this year's block
		addEvent(app, market, { portfolioId: p.id, securityId: old, kind: 'buy', date: '2025-01-02', qty: 10, price: 10, fee: 0, confirm: true });
		const sold = addEvent(app, market, { portfolioId: p.id, securityId: old, kind: 'sell', date: '2025-06-02', qty: 10, price: 10, fee: 0, confirm: true });
		const text = ['DVD 15.05.2026 −2.00', 'DVD 15.05.2026 +3.40', 'DVD 15.05.2026 +2.00', 'OLD 2026-02-10 4.00', 'NEW 2026-03-01 0.90', 'ZZZ 2026-03-02 −3', 'DVD 2026-12-30 1', 'a heading line', ''].join('\n');
		const check = importStatement(app, market, p.id, text, false, new Date('2026-12-18T10:00:00Z'));
		expect(check.added).toBe(0);
		expect(check.unread).toEqual([{ line: 8, text: 'a heading line' }]);
		const by = Object.fromEntries(check.items.map((i) => [`${i.symbol} ${i.date}`, i]));
		expect(by['DVD 2026-05-15']).toMatchObject({ amount: 3.4, status: 'new', positionId: held.positionId, lines: [1, 2, 3] });
		expect(by['OLD 2026-02-10']).toMatchObject({ status: 'new', positionId: sold.positionId });
		expect(by['NEW 2026-03-01']).toMatchObject({ status: 'new', positionId: null });
		expect(by['ZZZ 2026-03-02'].status).toBe('skip');
		expect(by['DVD 2026-12-30'].status).toBe('skip');
		expect((app.prepare(`select count(*) as n from cash_events`).get() as { n: number }).n).toBe(0);

		expect(importStatement(app, market, p.id, text, true, new Date('2026-12-18T10:00:00Z')).added).toBe(3);
		const v = dividendView(app, market, p.id, '2026-12-18')!;
		// every recorded payment counts, the one without a position too
		expect(v.recorded).toBeCloseTo(8.3, 6);
		expect(v.rows.find((r) => r.symbol === 'OLD')?.recorded).toBeCloseTo(4, 6);
		expect(v.rows.find((r) => r.symbol === 'DVD')?.recorded).toBeCloseTo(3.4, 6);
		// pasted again: nothing new
		const again = importStatement(app, market, p.id, text, true, new Date('2026-12-18T10:00:00Z'));
		expect(again.added).toBe(0);
		expect(again.items.filter((i) => i.status === 'dup').length).toBe(3);
	});
});
