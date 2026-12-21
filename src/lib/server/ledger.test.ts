import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { addCash, addEvent, createPortfolio, reverseCash, reverseEvent } from './portfolio.js';
import { ledger } from './ledger.js';

const NOW = new Date('2026-06-01T09:00:00Z');

function setup() {
	const app = openApp(':memory:').sqlite;
	const market = openMarket(':memory:').sqlite;
	const sec = (sym: string) =>
		(
			market
				.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('NASDAQ', 'stock', ?, ?, 'USD', 'USD', ?) returning id`)
				.get(sym, `${sym} Corp`, sym.toLowerCase()) as { id: number }
		).id;
	const aaa = sec('AAA');
	const bbb = sec('BBB');
	const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
	for (const d of ['2025-03-03', '2026-01-05', '2026-02-02', '2026-03-02', '2026-04-01', '2026-05-01']) {
		px.run(aaa, d, 9, 11, 10);
		px.run(bbb, d, 19, 21, 20);
	}
	market.prepare(`insert into market_fx_daily (pair, date, rate, provider_code) values ('USD/ILS', '2025-01-01', 3.5, 'test')`).run();
	return { app, market, aaa, bbb };
}

describe('ledger — the history of trades (owner 21.12.2026)', () => {
	it('a portfolio: buys, sales with their FIFO result and dividends, newest first; reversed records left out', () => {
		const t = setup();
		const p = createPortfolio(t.app, { name: 'Тест', currency: 'USD' });
		const ev = (securityId: number, kind: string, date: string, qty: number, price: number, fee?: number) =>
			addEvent(t.app, t.market, { portfolioId: p.id, securityId, kind, date, qty, price, fee, confirm: true }, NOW);
		const a = ev(t.aaa, 'buy', '2025-03-03', 10, 10, 1);
		ev(t.aaa, 'buy', '2026-01-05', 10, 20);
		ev(t.aaa, 'sell', '2026-03-02', 5, 30, 1);
		ev(t.bbb, 'buy', '2026-02-02', 4, 25);
		const wrong = ev(t.bbb, 'buy', '2026-04-01', 1, 21);
		const wrongId = (t.app.prepare(`select max(id) as id from position_events where position_id = ?`).get(wrong.positionId) as { id: number }).id;
		reverseEvent(t.app, t.market, wrongId, null, NOW);
		addCash(t.app, t.market, p.id, { kind: 'dividend', date: '2026-04-01', amount: 3, currency: 'USD', positionId: a.positionId }, NOW);
		const bad = addCash(t.app, t.market, p.id, { kind: 'dividend', date: '2026-05-01', amount: 99, currency: 'USD', positionId: a.positionId }, NOW);
		reverseCash(t.app, bad.id, NOW);

		const rows = ledger(t.app, t.market, { portfolioId: p.id });
		expect(rows.map((r) => [r.kind, r.symbol, r.date])).toEqual([
			['dividend', 'AAA', '2026-04-01'],
			['sell', 'AAA', '2026-03-02'],
			['buy', 'BBB', '2026-02-02'],
			['buy', 'AAA', '2026-01-05'],
			['buy', 'AAA', '2025-03-03']
		]);
		const sale = rows[1];
		expect(sale.qty).toBe(5);
		expect(sale.price).toBe(30);
		expect(sale.cash).toBeCloseTo(149, 6); // 5 × 30 − 1
		// FIFO: the 5 shares sold are the oldest, bought at 10 with a fee of 1 for 10 → cost 50.5
		expect(sale.profit).toBeCloseTo(149 - 50.5, 1);
		expect(sale.pct).toBeGreaterThan(190);
		expect(rows[4].cash).toBeCloseTo(-101, 6); // 10 × 10 + 1
		expect(rows[0].cash).toBe(3);
		expect(rows.every((r) => r.portfolio === 'Тест')).toBe(true);
	});

	it('a security: across portfolios, a closed position too', () => {
		const t = setup();
		const p1 = createPortfolio(t.app, { name: 'Первый', currency: 'USD' });
		const p2 = createPortfolio(t.app, { name: 'Второй', currency: 'USD' });
		addEvent(t.app, t.market, { portfolioId: p1.id, securityId: t.aaa, kind: 'buy', date: '2026-01-05', qty: 2, price: 10, confirm: true }, NOW);
		addEvent(t.app, t.market, { portfolioId: p1.id, securityId: t.aaa, kind: 'sell', date: '2026-02-02', qty: 2, price: 12, confirm: true }, NOW);
		addEvent(t.app, t.market, { portfolioId: p2.id, securityId: t.aaa, kind: 'buy', date: '2026-03-02', qty: 1, price: 11, confirm: true }, NOW);
		addEvent(t.app, t.market, { portfolioId: p2.id, securityId: t.bbb, kind: 'buy', date: '2026-03-02', qty: 1, price: 20, confirm: true }, NOW);

		const rows = ledger(t.app, t.market, { securityId: t.aaa });
		expect(rows.map((r) => [r.kind, r.portfolio, r.date])).toEqual([
			['buy', 'Второй', '2026-03-02'],
			['sell', 'Первый', '2026-02-02'],
			['buy', 'Первый', '2026-01-05']
		]);
		expect(rows[1].profit).toBeCloseTo(4, 6);
		expect(ledger(t.app, t.market, { securityId: 999 })).toEqual([]);
	});
});
