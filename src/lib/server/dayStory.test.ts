import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { dayStory } from './dayStory.js';
import { addCash, addEvent, benchmarkId, createPortfolio } from './portfolio.js';

const NOW = new Date('2026-12-04T09:00:00Z');
const TODAY = '2026-12-04';

/** Two US shares and the index with closes of the last days; a dollar portfolio and a shekel one hold them. */
function setup() {
	const app = openApp(':memory:').sqlite;
	const market = openMarket(':memory:').sqlite;
	const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('NASDAQ', 'stock', ?, ?, 'USD', 'USD', ?) returning id`);
	const id = (s: string) => (sec.get(s, `${s} Corp`, s.toLowerCase()) as { id: number }).id;
	const win = id('WIN');
	const lose = id('LOSE');
	const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
	const days = ['2026-11-02', '2026-11-26', '2026-12-02', '2026-12-03'];
	const put = (sid: number, closes: number[]) => closes.forEach((c, i) => px.run(sid, days[i], c, c, c));
	put(win, [100, 100, 100, 104]); // +4% on the last day
	put(lose, [200, 200, 200, 180]); // −10%
	const spx = benchmarkId(market, 'benchmark:SPX')!;
	put(spx, [5000, 5000, 5000, 4950]); // −1%
	const fx = market.prepare(`insert into market_fx_daily (pair, date, rate, provider_code) values ('USD/ILS', ?, ?, 'test')`);
	for (const [d, r] of [['2026-11-02', 3.6], ['2026-12-02', 3.6], ['2026-12-03', 3.69]] as const) fx.run(d, r); // the dollar +2.5%
	return { app, market, win, lose };
}

describe('the day of a portfolio in facts', () => {
	it('how much, against the index, because of what, what was done, the week and the month', () => {
		const s = setup();
		const p = createPortfolio(s.app, { name: 'Долларовый', kind: 'real', currency: 'USD' });
		addCash(s.app, s.market, p.id, { kind: 'deposit', date: '2026-11-02', amount: 5000, currency: 'USD' }, NOW);
		addEvent(s.app, s.market, { portfolioId: p.id, securityId: s.win, kind: 'buy', date: '2026-11-02', qty: 10, price: 100, confirm: true }, NOW);
		const lose = addEvent(s.app, s.market, { portfolioId: p.id, securityId: s.lose, kind: 'buy', date: '2026-11-02', qty: 10, price: 200, confirm: true }, NOW);
		addEvent(s.app, s.market, { positionId: lose.positionId, kind: 'sell', date: '2026-12-03', qty: 2, price: 180, confirm: true }, NOW);
		addCash(s.app, s.market, p.id, { kind: 'dividend', date: '2026-12-03', amount: 7, currency: 'USD', positionId: lose.positionId }, NOW);
		const d = dayStory(s.app, s.market, p.id, TODAY)!;
		// 10 × (+4) and 8 × (−20) left after the sale: −120 on the day
		expect(d).toMatchObject({ date: '2026-12-03', live: false, currency: 'USD', up: 1, down: 1, stale: 0, fx: null });
		expect(d.money).toBeCloseTo(40 - 160, 6);
		expect(d.pct).toBeLessThan(0);
		expect(d.bench).toEqual({ label: 'S&P 500', pct: expect.closeTo(-1, 6) });
		// the largest by money first, either way
		expect(d.movers.map((m) => [m.symbol, Math.round(m.pct), Math.round(m.money)])).toEqual([
			['LOSE', -10, -160],
			['WIN', 4, 40]
		]);
		expect(d.movers[0].strong).toBeNull();
		expect(d.events).toEqual([
			{ kind: 'sell', symbol: 'LOSE', qty: 2, price: 180, priceUnit: 'USD', amount: null, currency: null },
			{ kind: 'dividend', symbol: 'LOSE', qty: null, price: null, priceUnit: null, amount: 7, currency: 'USD' }
		]);
		expect(d.weekPct).toBeLessThan(0);
		expect(d.monthPct).toBeLessThan(0);
		// a strong move recorded for the day comes with its split
		s.market.prepare(`insert into news_moves (security_id, date, move_pct, atr_pct, market_pct, sector_pct, own_pct, news, top_title, created_at) values (?, '2026-12-03', -10, 3, -1, -2, -7, 4, 'LOSE cuts its outlook', '2026-12-04')`).run(s.lose);
		expect(dayStory(s.app, s.market, p.id, TODAY)!.movers[0].strong).toEqual({ marketPct: -1, sectorPct: -2, ownPct: -7, news: 4, title: 'LOSE cuts its outlook' });
	});

	it('a shekel portfolio of dollar shares: the rate\'s part of the day is told apart', () => {
		const s = setup();
		const p = createPortfolio(s.app, { name: 'Шекелевый', kind: 'real', currency: 'ILS' });
		// the dollars the purchase takes are put in: no dollar cash is left, the rate moves the share alone
		addCash(s.app, s.market, p.id, { kind: 'deposit', date: '2026-11-02', amount: 1000, currency: 'USD' }, NOW);
		addEvent(s.app, s.market, { portfolioId: p.id, securityId: s.win, kind: 'buy', date: '2026-11-02', qty: 10, price: 100, confirm: true }, NOW);
		const d = dayStory(s.app, s.market, p.id, TODAY)!;
		// the share: 10 × 4 $ at 3.69 = 147.6 ₪; the dollar: 10 × 100 $ × 0.09 = 90 ₪
		expect(d.money).toBeCloseTo(10 * 104 * 3.69 - 10 * 100 * 3.6, 6);
		expect(d.fx!.money).toBeCloseTo(90, 6);
		expect(d.fx!.usdPct).toBeCloseTo(2.5, 6);
		// dollars owed (a purchase with no deposit entered) lose by the same move what the share gains by it
		const q = createPortfolio(s.app, { name: 'Без денег', kind: 'real', currency: 'ILS' });
		addEvent(s.app, s.market, { portfolioId: q.id, securityId: s.win, kind: 'buy', date: '2026-11-02', qty: 10, price: 100, confirm: true }, NOW);
		expect(dayStory(s.app, s.market, q.id, TODAY)!.fx!.money).toBeCloseTo(0, 6);
		// the shekel index did not trade that day in the base: no index to compare with
		expect(d.bench).toBeNull();
	});

	it('nothing held — nothing to tell', () => {
		const s = setup();
		const p = createPortfolio(s.app, { name: 'Пустой', kind: 'real', currency: 'USD' });
		expect(dayStory(s.app, s.market, p.id, TODAY)).toBeNull();
		expect(dayStory(s.app, s.market, 999, TODAY)).toBeNull();
	});
});
