import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { contributions, groupStats, valueAt, type Member } from '../groups.js';
import { openApp, openMarket } from './db.js';
import { assign, autoGroup, autoName, createGroup, deleteGroup, groupDetail, listGroups, updateGroup } from './groups.js';
import { createHypothesis, InputError, listHypotheses } from './journal.js';
import { sources } from './schema/app.js';
import { securities } from './schema/market.js';

const m = (id: number, x: number | null, over: Partial<Member> = {}): Member => ({
	id,
	symbol: `S${id}`,
	status: 'open',
	mode: 'sim',
	currency: 'USD',
	amount: null,
	r: x === null ? null : x + 2,
	rb: x === null ? null : 2,
	x,
	...over
});

describe('the result of a group', () => {
	it('equal parts when the sums are not all there; a member without a price is not counted', () => {
		const s = groupStats([m(1, 10), m(2, -4), m(3, null)]);
		expect(s).toMatchObject({ n: 3, open: 3, counted: 2, ahead: 1, x: 3, r: 5, rb: 2, weighting: 'equal', mixed: false });
	});
	it('by the sums when every counted member has one in one currency', () => {
		const s = groupStats([m(1, 10, { amount: 3000 }), m(2, -4, { amount: 1000 })]);
		expect(s).toMatchObject({ weighting: 'amount', x: 6.5 });
		expect(groupStats([m(1, 10, { amount: 3000 }), m(2, -4, { amount: 1000, currency: 'ILS' })]).weighting).toBe('equal');
	});
	it('simulation with real money is marked; an empty group has no numbers', () => {
		expect(groupStats([m(1, 1), m(2, 1, { mode: 'real' })]).mixed).toBe(true);
		expect(groupStats([])).toMatchObject({ n: 0, x: null, r: null });
	});
	it('parts in the excess, the largest first', () => {
		expect(contributions([m(1, 2), m(2, -10)]).map((p) => [p.symbol, p.part])).toEqual([['S2', -5], ['S1', 1]]);
	});
	it('a value on an earlier day: a rise is a gain, for a short — a loss', () => {
		expect(valueAt('long', 10, 1 / 1.1)).toBeCloseTo(1);
		expect(valueAt('short', -10, 1 / 1.1)).toBeCloseTo(1);
	});
});

function setup() {
	const app = openApp(':memory:');
	const market = openMarket(':memory:');
	const add = (symbol: string) =>
		market.db.insert(securities).values({ symbol, exchangeCode: 'NASDAQ', nameEn: symbol, type: 'stock', currency: 'USD', priceUnit: 'USD', search: symbol.toLowerCase() }).returning().get().id;
	const sourceId = app.db.select().from(sources).where(eq(sources.name, "Barron's")).get()!.id;
	const hyp = (securityId: number) =>
		createHypothesis(app.db, market.sqlite, { sourceId, securityId, signalType: 'recommendation', direction: 'long', thesis: 'A thesis long enough', invalidation: 'It falls', horizon: 'none' }, new Date('2026-11-02T09:00:00Z'));
	return { app, market, add, hyp };
}

describe('groups in the journal', () => {
	it('made with the picked hypotheses, renamed, emptied and removed — the hypotheses stay', () => {
		const s = setup();
		const [a, b] = [s.hyp(s.add('AAA')), s.hyp(s.add('BBB'))];
		expect(() => createGroup(s.app.sqlite, { name: '  ' })).toThrow(InputError);
		const g = createGroup(s.app.sqlite, { name: 'AI basket', hypothesisIds: [a.id, b.id, 999] });
		expect(listGroups(s.app.sqlite)).toMatchObject([{ id: g, name: 'AI basket', n: 2, auto: false }]);
		expect(listHypotheses(s.app.db).map((r) => r.h.groupId)).toEqual([g, g]);
		expect(updateGroup(s.app.sqlite, g, { name: 'AI', note: 'why' })).toBe(true);
		expect(assign(s.app.sqlite, null, [a.id])).toBe(1);
		expect(listGroups(s.app.sqlite)[0]).toMatchObject({ name: 'AI', note: 'why', n: 1 });
		expect(() => assign(s.app.sqlite, 777, [a.id])).toThrow(InputError);
		expect(deleteGroup(s.app.sqlite, g)).toBe(true);
		expect(listGroups(s.app.sqlite)).toEqual([]);
		expect(listHypotheses(s.app.db).map((r) => r.h.groupId)).toEqual([null, null]);
	});

	it('a model finds the group of its period by the tags it writes', () => {
		const s = setup();
		const g = autoGroup(s.app.sqlite, 'модель A, 2027-Q1');
		expect(autoGroup(s.app.sqlite, 'модель a, 2027-q1')).toBe(g);
		expect(listGroups(s.app.sqlite)[0]).toMatchObject({ name: 'Модель A · 2027-Q1', auto: true });
		expect(autoName('страновой моментум b, 2026-11')).toBe('Страновой моментум B · 2026-11');
		expect(autoName('модель сырьё c, 2026-q4')).toBe('Модель сырьё C · 2026-Q4');
	});

	it('periods: only as long as the group has lived; a member bought later stands as its money', () => {
		const s = setup();
		const [ida, idb] = [s.add('AAA'), s.add('BBB')];
		const [a, b] = [s.hyp(ida), s.hyp(idb)];
		const price = s.market.sqlite.prepare(`insert into market_prices_daily (security_id, date, close, provider_code) values (?, ?, ?, 'test')`);
		// AAA: 100 on the 2nd → 110 on the 20th → 121 on the 27th; BBB bought on the 25th at 50, 55 on the 27th; the index flat
		for (const [id, d, p] of [[ida, '2026-11-02', 100], [ida, '2026-11-20', 110], [ida, '2026-11-26', 110], [ida, '2026-11-27', 121], [idb, '2026-11-25', 50], [idb, '2026-11-26', 50], [idb, '2026-11-27', 55]] as const) price.run(id, d, p);
		for (const d of ['2026-11-02', '2026-11-20', '2026-11-25', '2026-11-26', '2026-11-27']) price.run(a.benchmarkId, d, 1000);
		const set = s.app.sqlite.prepare(`update hypotheses set entry_price = ?, entry_price_date = ?, benchmark_entry = 1000, last_date = '2026-11-27', last_price = ?,
			current_return_pct = ?, current_benchmark_return_pct = 0, current_excess_pct = ? where id = ?`);
		set.run(100, '2026-11-02', 121, 21, 21, a.id);
		set.run(50, '2026-11-25', 55, 10, 10, b.id);
		const g = createGroup(s.app.sqlite, { name: 'Pair', hypothesisIds: [a.id, b.id] });
		const d = groupDetail(s.app.sqlite, s.market.sqlite, g)!;
		expect(d).toMatchObject({ x: 15.5, counted: 2, ahead: 2, asOf: '2026-11-27' });
		// now 0.5·1.21 + 0.5·1.10 = 1.155; the day before 0.5·1.10 + 0.5·1.00 = 1.05; a week before 0.5·1.10 + 0.5 = 1.05
		expect(d.periods).toEqual([{ key: 'day', r: 10, x: 10 }, { key: 'week', r: 10, x: 10 }]);
		expect(d.parts.map((p) => p.symbol)).toEqual(['AAA', 'BBB']);
		expect(groupDetail(s.app.sqlite, s.market.sqlite, 999)).toBeNull();
	});
});
