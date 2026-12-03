import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { dividendTax } from './dividendTax.js';
import { addCash, addEvent, createPortfolio } from './portfolio.js';

const NOW = new Date('2026-12-03T10:00:00Z');
const TODAY = '2026-12-03';

describe('dividends and their tax, security by security', () => {
	it('an Israeli payer\'s tax can come back by a loss, an American one\'s cannot; a fund, an income share and a growth share are told apart', () => {
		const app = openApp(':memory:').sqlite;
		const market = openMarket(':memory:').sqlite;
		const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values (?, ?, ?, ?, ?, ?, ?) returning id`);
		const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
		const div = market.prepare(`insert into market_corporate_actions (security_id, ex_date, kind, amount, provider_code) values (?, ?, 'dividend', ?, 'test')`);
		// price 100 everywhere; the dividends of the last twelve months a share: 6, 4, 1, 2 — and one that pays nothing
		const add = (ex: string, type: string, s: string, cur: string, perShare: number) => {
			const id = (sec.get(ex, type, s, s, cur, cur, s.toLowerCase()) as { id: number }).id;
			for (const d of ['2025-06-01', '2026-01-05', TODAY]) px.run(id, d, 100, 100, 100);
			if (perShare) for (const d of ['2026-03-10', '2026-09-10']) div.run(id, d, perShare / 2);
			return id;
		};
		const bank = add('TASE', 'stock', 'BANK', 'ILS', 6);
		const income = add('NYSE', 'stock', 'INCM', 'USD', 4);
		const growth = add('NASDAQ', 'stock', 'GRW', 'USD', 1);
		const fund = add('NYSE_ARCA', 'etf', 'FND', 'USD', 2);
		const none = add('NASDAQ', 'stock', 'NONE', 'USD', 0);
		market.prepare(`insert into market_fx_daily (pair, date, rate, provider_code) values ('USD/ILS', '2026-01-05', 4, 'test')`).run();
		const il = createPortfolio(app, { name: 'Шекелевый', kind: 'real', currency: 'ILS' });
		const us = createPortfolio(app, { name: 'Долларовый', kind: 'real', currency: 'USD' });
		addCash(app, market, il.id, { kind: 'deposit', date: '2026-01-02', amount: 100_000, currency: 'ILS' }, NOW);
		addCash(app, market, us.id, { kind: 'deposit', date: '2026-01-02', amount: 100_000, currency: 'USD' }, NOW);
		const buy = (portfolioId: number, securityId: number, qty: number) => addEvent(app, market, { portfolioId, securityId, kind: 'buy', date: '2026-01-05', qty, price: 100, confirm: true }, NOW);
		buy(il.id, bank, 100);
		buy(us.id, income, 100);
		buy(us.id, growth, 100);
		buy(us.id, fund, 100);
		buy(us.id, none, 100);
		// a virtual portfolio pays no tax
		const paper = createPortfolio(app, { name: 'Проба', kind: 'virtual', currency: 'USD' });
		buy(paper.id, income, 1000);

		const t = dividendTax(app, market, TODAY);
		// shekels at 4 for a dollar: 400 $ → 1 600 ₪, 200 $ → 800 ₪, 100 $ → 400 ₪; the bank — 600 ₪
		expect(t.rows.map((r) => [r.symbol, r.payer, r.yieldPct, r.gross, r.tax, r.net, r.offsets, r.advice])).toEqual([
			['INCM', 'US', 4, 1600, 400, 1200, false, 'us_income'],
			['FND', 'US', 2, 800, 200, 600, false, 'us_fund'],
			['BANK', 'IL', 6, 600, 150, 450, true, 'il'],
			['GRW', 'US', 1, 400, 100, 300, false, 'us_growth']
		]);
		expect(t).toMatchObject({ ratePct: 25, total: { gross: 3400, tax: 850, net: 2550 }, us: { n: 3, gross: 2800, tax: 700 }, il: { n: 1, gross: 600, tax: 150 } });
	});
});
