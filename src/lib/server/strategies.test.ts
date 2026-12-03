import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { InputError } from './journal.js';
import { addEvent, benchmarkId, createPortfolio } from './portfolio.js';
import { limits } from './portfolioRisk.js';
import { assignStrategy, listStrategies, movePosition, saveStrategy, strategiesFor, strategiesView } from './strategies.js';

const NOW = new Date('2026-04-30T15:00:00Z');
const TODAY = '2026-04-30';

/** Two US shares and a TASE one (agorot), the index, the dollar rate; a dollar and a shekel portfolio. */
function setup() {
	const app = openApp(':memory:').sqlite;
	const market = openMarket(':memory:').sqlite;
	const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values (?, 'stock', ?, ?, ?, ?, ?) returning id`);
	const id = (ex: string, s: string, cur: string, unit: string) => (sec.get(ex, s, s, cur, unit, s.toLowerCase()) as { id: number }).id;
	const aaa = id('NASDAQ', 'AAA', 'USD', 'USD');
	const bbb = id('NASDAQ', 'BBB', 'USD', 'USD');
	const ccc = id('TASE', 'CCC', 'ILS', 'ILA');
	const spx = benchmarkId(market, 'benchmark:SPX')!;
	const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
	for (const [s, a, b, c] of [
		[aaa, 100, 110, 120],
		[bbb, 50, 50, 40],
		[ccc, 5000, 5000, 5500],
		[spx, 1000, 1050, 1100]
	] as const) {
		px.run(s, '2026-01-05', a, a, a);
		px.run(s, '2026-03-02', b, b, b);
		px.run(s, TODAY, c, c, c);
	}
	market.prepare(`insert into market_fx_daily (pair, date, rate, provider_code) values ('USD/ILS', '2026-01-05', 4, 'test')`).run();
	market.prepare(`insert into market_corporate_actions (security_id, ex_date, kind, amount, provider_code) values (?, '2026-03-02', 'dividend', 2, 'test')`).run(aaa);
	const us = createPortfolio(app, { name: 'Доллары', kind: 'real', currency: 'USD' });
	const il = createPortfolio(app, { name: 'Шекели', kind: 'real', currency: 'ILS' });
	const paper = createPortfolio(app, { name: 'Бумажный', kind: 'virtual', currency: 'USD' });
	const trade = (portfolioId: number, securityId: number, kind: string, date: string, qty: number, price: number) => addEvent(app, market, { portfolioId, securityId, kind, date, qty, price }, NOW).eventId;
	const [q, d, e, s] = listStrategies(app).map((x) => x.id);
	return { app, market, aaa, bbb, ccc, us, il, paper, trade, q, d, e, s };
}

describe('strategies: the list', () => {
	it('four to start from; the speculation one keeps the budget of rule 3 as its ceiling', () => {
		const { app } = setup();
		const list = listStrategies(app);
		expect(list.map((x) => x.name)).toEqual(['Квартальная', 'Дивидендная', 'Долгосрочные ETF', 'Свинг']);
		expect(list[3]).toMatchObject({ targetKind: 'max', targetPct: limits(app).specPct });
		saveStrategy(app, { id: list[3].id, targetPct: 5 });
		expect(limits(app).specPct).toBe(5);
		expect(listStrategies(app)[3].targetPct).toBe(5);
	});
	it('a new one, a change, an archive; a wrong budget is refused', () => {
		const { app, d } = setup();
		const id = saveStrategy(app, { name: ' Облигации ', targetPct: '12,5', color: 'green' });
		expect(listStrategies(app).at(-1)).toMatchObject({ id, name: 'Облигации', targetPct: 12.5, targetKind: 'target', color: 'green' });
		saveStrategy(app, { id: d, targetPct: 30, note: 'банки и REIT' });
		expect(listStrategies(app).find((x) => x.id === d)).toMatchObject({ name: 'Дивидендная', targetPct: 30, note: 'банки и REIT' });
		saveStrategy(app, { id, archived: true });
		expect(listStrategies(app).some((x) => x.id === id)).toBe(false);
		expect(listStrategies(app, true).find((x) => x.id === id)?.archived).toBe(true);
		expect(() => saveStrategy(app, { name: '' })).toThrow(InputError);
		expect(() => saveStrategy(app, { id: d, targetPct: 140 })).toThrow(InputError);
		expect(() => saveStrategy(app, { id: 999, name: 'x' })).toThrow(InputError);
	});
});

describe('strategies: a whole position moved', () => {
	it('every purchase and sale of the position goes to the strategy; a virtual portfolio has none', () => {
		const s = setup();
		const a = s.trade(s.us.id, s.aaa, 'buy', '2026-01-05', 10, 100);
		s.trade(s.us.id, s.aaa, 'buy', '2026-03-02', 5, 110);
		assignStrategy(s.app, [a], s.d);
		const pos = (s.app.prepare('select id from positions where portfolio_id = ? and security_id = ?').get(s.us.id, s.aaa) as { id: number }).id;
		expect(strategiesFor(s.app, s.market, pos).held).toEqual([{ id: s.d, qty: 10 }, { id: 0, qty: 5 }]);
		expect(movePosition(s.app, pos, s.e)).toBe(2);
		expect(strategiesFor(s.app, s.market, pos).held).toEqual([{ id: s.e, qty: 15 }]);
		// out of any strategy
		movePosition(s.app, pos, null);
		expect(strategiesFor(s.app, s.market, pos).held).toEqual([{ id: 0, qty: 15 }]);
		expect(() => movePosition(s.app, pos, 999)).toThrow(InputError);
		s.trade(s.paper.id, s.aaa, 'buy', '2026-01-05', 500, 100);
		const virt = (s.app.prepare('select id from positions where portfolio_id = ?').get(s.paper.id) as { id: number }).id;
		expect(() => movePosition(s.app, virt, s.e)).toThrow(InputError);
	});
});

describe('strategies: the result across the real portfolios', () => {
	it('each purchase counts in its strategy, in one currency; the shares add up to 100%', () => {
		const s = setup();
		const a = s.trade(s.us.id, s.aaa, 'buy', '2026-01-05', 10, 100);
		const b = s.trade(s.us.id, s.bbb, 'buy', '2026-01-05', 20, 50);
		const c = s.trade(s.il.id, s.ccc, 'buy', '2026-01-05', 40, 5000);
		s.trade(s.paper.id, s.aaa, 'buy', '2026-01-05', 500, 100);
		assignStrategy(s.app, [a, c], s.d);
		assignStrategy(s.app, [b], s.s);
		const v = strategiesView(s.app, s.market, { currency: 'USD' }, TODAY);
		const div = v.strategies.find((x) => x.id === s.d)!;
		const swing = v.strategies.find((x) => x.id === s.s)!;
		// 10 × 120 $ and 40 × 55 ₪ at 4 ₪ a dollar
		expect(div.value).toBeCloseTo(1200 + 550, 6);
		expect(div.cost).toBeCloseTo(1000 + 500, 6);
		expect(div.holdings.map((h) => h.symbol)).toEqual(['AAA', 'CCC']);
		// the dividend of 2 $ a share on 10 shares is a part of what it earned
		expect(div.dividends).toBeCloseTo(20, 6);
		expect(div.profit).toBeCloseTo(250 + 20, 6);
		expect(swing.value).toBeCloseTo(800, 6);
		expect(swing.profit).toBeCloseTo(-200, 6);
		expect(v.total).toBeCloseTo(2550, 6);
		expect(div.sharePct + swing.sharePct).toBeCloseTo(100, 6);
		expect(v.none).toBeNull();
		expect(v.unassigned).toEqual([]);
		// the paper portfolio's purchase is not there
		expect(v.strategies.reduce((n, x) => n + x.holdings.length, 0)).toBe(3);
		// the ceiling of the speculation: 800 of 2550 is 31% against 3%
		expect(swing.fill!).toBeGreaterThan(10);
		// against its market's index, in the same currency
		const all = div.periods.find((p) => p.key === 'all')!;
		// 1500 → 1600 and 20 of dividends, then 1600 → 1750
		expect(all.returnPct).toBeCloseTo((1.08 * 1.09375 - 1) * 100, 6);
		expect(all.benchPct).toBeCloseTo(10, 6);
		expect(div.benchmark?.key).toBe('benchmark:SPX');
		// in shekels the same shares, four times the sum
		const ils = strategiesView(s.app, s.market, { currency: 'ILS' }, TODAY);
		expect(ils.total).toBeCloseTo(2550 * 4, 6);
		// one portfolio only
		const one = strategiesView(s.app, s.market, { currency: 'USD', portfolioId: s.il.id }, TODAY);
		expect(one.total).toBeCloseTo(550, 6);
		expect(one.strategies.find((x) => x.id === s.d)!.sharePct).toBeCloseTo(100, 6);
	});
	it('the strategies compared over a period: a line each, the index, the money of the window', () => {
		const s = setup();
		const a = s.trade(s.us.id, s.aaa, 'buy', '2026-01-05', 10, 100);
		const b = s.trade(s.us.id, s.bbb, 'buy', '2026-03-02', 20, 50);
		assignStrategy(s.app, [a], s.d);
		assignStrategy(s.app, [b], s.s);
		expect(strategiesView(s.app, s.market, { currency: 'USD' }, TODAY).chart).toBeNull();
		const c = strategiesView(s.app, s.market, { currency: 'USD', chart: 'month' }, TODAY).chart!;
		expect(c).toMatchObject({ key: 'month', from: '2026-03-31', to: TODAY });
		// the dividend strategy is older than a month: from zero on the first day; AAA stood at 110 then, 120 now
		const div = c.lines.find((l) => l.id === s.d)!;
		expect(div.points[0]).toEqual({ date: '2026-03-31', value: 0, money: 0 });
		expect(div.points.at(-1)!.value).toBeCloseTo((120 / 110 - 1) * 100, 6);
		// the money line ends where the bar stands
		expect(div.points.at(-1)!.money).toBeCloseTo(100, 6);
		expect(c.bars.find((x) => x.id === s.d)).toMatchObject({ since: null });
		expect(c.bars.find((x) => x.id === s.d)!.money).toBeCloseTo(100, 6);
		// the swing was bought on 2.03 — older than a month too: 50 then, 40 now
		expect(c.bars.find((x) => x.id === s.s)!.money).toBeCloseTo(-200, 6);
		expect(c.benchmarks.map((x) => x.key)).toEqual(['benchmark:SPX']);
		expect(c.benchmarks[0].points.at(-1)!.value).toBeCloseTo((1100 / 1050 - 1) * 100, 6);
		// over all time the younger one joins on its own day and carries the date it started
		const all = strategiesView(s.app, s.market, { currency: 'USD', chart: 'all' }, TODAY).chart!;
		expect(all.from).toBe('2026-01-05');
		expect(all.lines.find((l) => l.id === s.s)!.points[0]).toEqual({ date: '2026-03-01', value: 0, money: 0 });
		expect(all.bars.every((x) => x.since === null)).toBe(true);
		// three months back: the swing was born inside the window — its whole life, with its start
		const m3 = strategiesView(s.app, s.market, { currency: 'USD', chart: 'm3' }, TODAY).chart!;
		expect(m3.bars.find((x) => x.id === s.s)).toMatchObject({ since: '2026-03-02' });
		expect(m3.bars.find((x) => x.id === s.s)!.money).toBeCloseTo(-200, 6);
	});
	it('purchases without a strategy wait in a queue and count apart', () => {
		const s = setup();
		const a = s.trade(s.us.id, s.aaa, 'buy', '2026-01-05', 10, 100);
		const b = s.trade(s.us.id, s.aaa, 'buy', '2026-03-02', 5, 110);
		assignStrategy(s.app, [a], s.q);
		const v = strategiesView(s.app, s.market, { currency: 'USD' }, TODAY);
		expect(v.unassigned.map((u) => [u.eventId, u.symbol, u.qty])).toEqual([[b, 'AAA', 5]]);
		expect(v.none?.value).toBeCloseTo(600, 6);
		expect(v.strategies.find((x) => x.id === s.q)!.value).toBeCloseTo(1200, 6);
		// a position held for two «strategies» asks which one at a sale
		expect(Object.keys(v.multi)).toHaveLength(1);
		expect(strategiesFor(s.app, s.market, Object.keys(v.multi).map(Number)[0]).held).toEqual([{ id: s.q, qty: 10 }, { id: 0, qty: 5 }]);
		assignStrategy(s.app, [b], s.q);
		const w = strategiesView(s.app, s.market, { currency: 'USD' }, TODAY);
		expect(w.unassigned).toEqual([]);
		expect(w.none).toBeNull();
		expect(w.multi).toEqual({});
	});
	it('a sale takes from its strategy; sold out, the strategy keeps what it earned', () => {
		const s = setup();
		const a = s.trade(s.us.id, s.aaa, 'buy', '2026-01-05', 10, 100);
		const b = s.trade(s.us.id, s.aaa, 'buy', '2026-01-05', 10, 100);
		assignStrategy(s.app, [a], s.q);
		assignStrategy(s.app, [b], s.e);
		const sell = s.trade(s.us.id, s.aaa, 'sell', '2026-03-02', 10, 110);
		assignStrategy(s.app, [sell], s.e);
		const v = strategiesView(s.app, s.market, { currency: 'USD' }, TODAY);
		const etf = v.strategies.find((x) => x.id === s.e)!;
		const quarter = v.strategies.find((x) => x.id === s.q)!;
		expect(etf).toMatchObject({ value: 0, closed: 1 });
		expect(etf.realized).toBeCloseTo(100, 6);
		// the ex-date is the day of the sale: both lots were still held the day before, each got its 20 $
		expect(etf.dividends).toBeCloseTo(20, 6);
		expect(quarter.dividends).toBeCloseTo(20, 6);
		expect(etf.profit).toBeCloseTo(120, 6);
		expect(quarter.value).toBeCloseTo(1200, 6);
	});
	it('only trades take a strategy; an unknown strategy is refused', () => {
		const s = setup();
		const a = s.trade(s.us.id, s.aaa, 'buy', '2026-01-05', 10, 100);
		expect(() => assignStrategy(s.app, [a], 999)).toThrow(InputError);
		expect(assignStrategy(s.app, [a], s.q)).toBe(1);
		expect(assignStrategy(s.app, [a], null)).toBe(1);
		expect(assignStrategy(s.app, 'x', s.q)).toBe(0);
	});
});
