import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { listEntries } from './diary.js';
import { addCash, addEvent, createPortfolio } from './portfolio.js';
import { decemberTax, ensureTaxReminder, taxYear } from './taxYear.js';

const NOW = new Date('2026-12-03T10:00:00Z');
const TODAY = '2026-12-03';

/** Two accounts in shekels with three shares each; prices of today: UP 150, DOWN 60, FLAT 100. */
function setup() {
	const app = openApp(':memory:').sqlite;
	const market = openMarket(':memory:').sqlite;
	const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('TASE', 'stock', ?, ?, 'ILS', 'ILS', ?) returning id`);
	const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
	const id = (s: string, close: number) => {
		const x = (sec.get(s, s, s.toLowerCase()) as { id: number }).id;
		for (const d of ['2026-01-05', '2026-06-01', TODAY]) px.run(x, d, close, close, close);
		return x;
	};
	const up = id('UP', 150);
	const down = id('DOWN', 60);
	const flat = id('FLAT', 100);
	const account = (name: string) => {
		const p = createPortfolio(app, { name, kind: 'real', currency: 'ILS' });
		addCash(app, market, p.id, { kind: 'deposit', date: '2026-01-02', amount: 200_000, currency: 'ILS' }, NOW);
		const buy = (securityId: number, qty: number, price: number) => addEvent(app, market, { portfolioId: p.id, securityId, kind: 'buy', date: '2026-01-05', qty, price, confirm: true }, NOW);
		const sell = (positionId: number, qty: number, price: number) => addEvent(app, market, { positionId, kind: 'sell', date: '2026-06-01', qty, price, confirm: true }, NOW);
		return { p, buy, sell };
	};
	return { app, market, up, down, flat, account };
}

describe('the tax year by accounts', () => {
	it('a year in a gain with shares under water: selling them brings the tax back, the deepest first', () => {
		const s = setup();
		const a = s.account('Первый');
		// +3 000 realized; DOWN bought at 100 stands 2 000 under water, the smaller one 400
		a.sell(a.buy(s.flat, 100, 100).positionId, 100, 130);
		a.buy(s.down, 50, 100);
		const small = a.buy(s.up, 10, 190);
		const t = taxYear(s.app, s.market, TODAY);
		expect(t).toMatchObject({ year: 2026, daysLeft: 28, safeBy: '2026-12-24', december: true });
		const x = t.accounts[0];
		expect(x).toMatchObject({ portfolio: 'Первый', gain: 3000, loss: 0, tax: 750, advice: 'harvest', amount: 600, winners: [] });
		expect(x.losers.map((l) => [l.symbol, l.loss, l.saves])).toEqual([
			['DOWN', 2000, 500],
			['UP', 400, 100]
		]);
		expect(x.losers[1].positionId).toBe(small.positionId);
		expect(decemberTax(s.app, s.market, TODAY)).toMatchObject({ accounts: 1, back: 600, burns: 0 });
		// more under water than the year's gain: what comes back stops at the tax paid
		a.buy(s.down, 100, 100);
		const y = taxYear(s.app, s.market, TODAY).accounts[0];
		expect(y.amount).toBe(750);
		expect(y.losers.reduce((n, l) => n + l.saves, 0)).toBe(750);
	});

	it('a year in a loss that nothing uses: so many shares of a winner meet it; each account by itself', () => {
		const s = setup();
		const a = s.account('Первый');
		const b = s.account('Второй');
		// the first: −2 000 realized, UP bought at 100 holds +50 a share → 40 shares meet the loss
		a.sell(a.buy(s.flat, 100, 100).positionId, 100, 80);
		a.buy(s.up, 100, 100);
		// the second: a gain and nothing under water — the other account's loss does not reach it
		b.sell(b.buy(s.flat, 10, 100).positionId, 10, 150);
		const t = taxYear(s.app, s.market, TODAY);
		const [x, y] = t.accounts;
		expect(x).toMatchObject({ gain: 0, loss: 2000, tax: 0, advice: 'shield', amount: 2000, losers: [] });
		expect(x.winners).toMatchObject([{ symbol: 'UP', qty: 100, sellQty: 40, covers: 2000 }]);
		expect(y).toMatchObject({ gain: 500, tax: 125, advice: 'none', amount: 0 });
		expect(decemberTax(s.app, s.market, TODAY)).toMatchObject({ accounts: 1, back: 0, burns: 2000 });
		// last year's sales are not of this year
		expect(taxYear(s.app, s.market, '2027-01-10').accounts.map((q) => [q.gain, q.loss, q.advice])).toEqual([
			[0, 0, 'none'],
			[0, 0, 'none']
		]);
	});

	it('speaks in December only, once a year: a next step in the diary and a reminder', () => {
		const s = setup();
		const a = s.account('Первый');
		a.sell(a.buy(s.flat, 100, 100).positionId, 100, 130);
		a.buy(s.down, 50, 100);
		expect(decemberTax(s.app, s.market, '2026-11-30')).toBeNull();
		ensureTaxReminder(s.app, s.market, '2026-11-30');
		const steps = () => listEntries(s.app, s.market, {}).items.filter((e) => e.step);
		expect(steps()).toHaveLength(0);
		ensureTaxReminder(s.app, s.market, TODAY);
		ensureTaxReminder(s.app, s.market, '2026-12-10');
		expect(steps()).toHaveLength(1);
		expect(steps()[0].body).toContain('можно вернуть до 500 ₪ налога');
		expect(s.app.prepare(`select count(*) as n from reminders`).get()).toEqual({ n: 1 });
	});
});
