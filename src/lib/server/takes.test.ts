import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { listEntries } from './diary.js';
import { savePlan } from './discipline.js';
import { cleanSignalSettings, dayList } from './ideas.js';
import { InputError } from './journal.js';
import { addCash, addEvent, createPortfolio } from './portfolio.js';
import { assignStrategy, listStrategies, saveStrategy } from './strategies.js';
import { ladderPart, skipTake, takeMessage, takeSignals } from './takes.js';

const NOW = new Date('2026-09-28T15:00:00Z');
const day = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
const LAST = 270;
const TODAY = day(LAST);

/** Shares in shekels bought on day 10 at 100; each one's price rises in a line to its `now` on the last day. */
function setup(prices: Record<string, number>) {
	const app = openApp(':memory:').sqlite;
	const market = openMarket(':memory:').sqlite;
	const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('TASE', 'stock', ?, ?, 'ILS', 'ILS', ?) returning id`);
	const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
	const ids: Record<string, number> = {};
	for (const [s, now] of Object.entries(prices)) {
		ids[s] = (sec.get(s, s, s.toLowerCase()) as { id: number }).id;
		for (let i = 0; i <= LAST; i++) {
			const c = i <= 10 ? 100 : 100 + ((now - 100) * (i - 10)) / (LAST - 10);
			px.run(ids[s], day(i), c, c, c);
		}
	}
	const p = createPortfolio(app, { name: 'Основной', kind: 'real', currency: 'ILS' });
	addCash(app, market, p.id, { kind: 'deposit', date: day(1), amount: 1_000_000, currency: 'ILS' }, NOW);
	const buy = (s: string, qty: number, strategy: number, date = day(10), price = 100) => {
		const e = addEvent(app, market, { portfolioId: p.id, securityId: ids[s], kind: 'buy', date, qty, price, confirm: true }, NOW);
		assignStrategy(app, [e.eventId], strategy);
		return e;
	};
	const sell = (positionId: number, qty: number, date: string, price: number) => addEvent(app, market, { positionId, kind: 'sell', date, qty, price, confirm: true }, NOW);
	const strategy = (name: string, more: Record<string, unknown>) => saveStrategy(app, { name, ...more });
	return { app, market, ids, p, buy, sell, strategy };
}

describe('taking a gain', () => {
	it('a ladder sells equal fifths of the position: a fifth, a quarter of the rest, a third of the rest', () => {
		expect([0, 1, 2, 3].map(ladderPart)).toEqual([1 / 5, 1 / 4, 1 / 3, 1 / 3]);
		expect(cleanSignalSettings({ takeSteps: '100, 50, x, 50, 5', takeSwingPct: 30 })).toMatchObject({ takeSteps: [50, 100], takeSwingPct: 30 });
		// the seeded strategies: a speculation takes a half at the target, the long-term funds are rebalanced
		const app = openApp(':memory:').sqlite;
		expect(listStrategies(app).map((s) => [s.name, s.takeKind])).toEqual([
			['Квартальная', null],
			['Дивидендная', null],
			['Долгосрочные ETF', 'rebalance'],
			['Свинг', 'swing']
		]);
		expect(() => saveStrategy(app, { name: 'Х', takeKind: 'all' })).toThrow(InputError);
	});

	it('a ladder: silent without the tactic; the highest step reached speaks; a sale or a reason answers it', () => {
		const s = setup({ UP: 230, MID: 140, LOW: 110 });
		const long = s.strategy('Долгосрочные акции', {});
		const up = s.buy('UP', 100, long);
		s.buy('MID', 100, long);
		s.buy('LOW', 3, long);
		expect(takeSignals(s.app, s.market, TODAY)).toEqual([]);
		// without a tactic a large gain still asks the question: were it money, would it be bought today?
		expect(dayList(s.app, s.market, TODAY).soft.filter((x) => x.kind === 'big_gain').map((x) => x.symbol)).toEqual(['UP']);
		saveStrategy(s.app, { id: long, takeKind: 'ladder' });
		const list = takeSignals(s.app, s.market, TODAY);
		// +130%: the +100% step — a quarter; +40% and +10% have not reached the first step
		expect(list.map((t) => [t.symbol, t.kind, t.gainPct, t.step, t.sellPct, t.qty, t.left, t.amount])).toEqual([['UP', 'ladder', 130, 100, 25, 25, 75, 25 * 230]]);
		const t = list[0];
		// the price passed 200 on the day 10 + 260 × 100/130 = 210
		expect(t).toMatchObject({ key: `take|${up.positionId}|100|${day(10)}`, since: day(210), steps: [50, 100, 200], whole: false, strategy: 'Долгосрочные акции' });
		// the year of the account is empty: the whole gain of the sale is taxed
		expect(t).toMatchObject({ gainIls: 25 * 130, taxIls: 812.5, shieldIls: 0 });
		expect(takeMessage(t)).toMatchObject({ title: 'UP: +130% от твоей цены', url: '/signals', tag: t.key });
		expect(takeMessage(t).body).toContain('Ступень +100%: продать 25 шт.');
		// the tactic watches it: the bare question is silent
		const d = dayList(s.app, s.market, TODAY);
		expect(d.takes).toHaveLength(1);
		expect(d.soft.filter((x) => x.kind === 'big_gain')).toEqual([]);
		// held through with a reason: silent, the reason is in the diary; the lower step is answered with it
		expect(() => skipTake(s.app, s.market, t.key, ' ')).toThrow(InputError);
		expect(() => skipTake(s.app, s.market, 'take|x', 'почему')).toThrow(InputError);
		skipTake(s.app, s.market, t.key, 'жду отчёта');
		expect(takeSignals(s.app, s.market, TODAY)).toEqual([]);
		expect(s.app.prepare(`select key from dip_skips order by key`).all()).toEqual([{ key: `take|${up.positionId}|100|${day(10)}` }, { key: `take|${up.positionId}|50|${day(10)}` }]);
		expect(listEntries(s.app, s.market, {}).items[0].body).toContain('Не забрал прибыль UP на +100%: жду отчёта');
	});

	it('a sale made after the step was reached answers it; the losses of the year meet the gain first', () => {
		const s = setup({ UP: 230, BAD: 100 });
		const long = s.strategy('Долгосрочные акции', { takeKind: 'ladder' });
		const up = s.buy('UP', 100, long);
		// a loss of 2 000 realized this year
		const bad = s.buy('BAD', 100, long);
		s.sell(bad.positionId, 100, day(100), 80);
		const t = takeSignals(s.app, s.market, TODAY)[0];
		expect(t).toMatchObject({ qty: 25, gainIls: 3250, shieldIls: 2000, taxIls: 312.5 });
		expect(takeMessage(t).body).toContain('Налог ≈ 313 ₪');
		// a sale before the step was reached does not answer it; one after it does
		s.sell(up.positionId, 10, day(150), 150);
		expect(takeSignals(s.app, s.market, TODAY).map((x) => [x.step, x.qtyHeld])).toEqual([[100, 90]]);
		s.sell(up.positionId, 20, day(220), 205);
		expect(takeSignals(s.app, s.market, TODAY)).toEqual([]);
	});

	it('a swing trade: a half at the plan\'s target, or at the set gain without one; a single share is not split', () => {
		const s = setup({ FAST: 125, ONE: 125, SLOW: 112 });
		const swing = listStrategies(s.app).find((x) => x.name === 'Свинг')!.id;
		const fast = s.buy('FAST', 41, swing);
		const one = s.buy('ONE', 1, swing);
		s.buy('SLOW', 40, swing);
		// no target in a plan: +20% stands in for it; +12% is not there yet
		const list = takeSignals(s.app, s.market, TODAY);
		expect(list.map((t) => [t.symbol, t.kind, t.target, t.sellPct, t.qty, t.left, t.whole])).toEqual([
			['FAST', 'swing', null, 50, 21, 20, false],
			['ONE', 'swing', null, 50, 1, 0, true]
		]);
		expect(list[0].key).toBe(`take|${fast.positionId}|t|${day(10)}`);
		expect(takeMessage(list[0]).title).toBe('FAST: цель достигнута, +25%');
		expect(takeMessage(list[1]).body).toContain('позиция мала для части');
		// a target in the plan above the price: it waits for the target
		savePlan(s.app, fast.positionId, { target: 140 }, NOW);
		expect(takeSignals(s.app, s.market, TODAY).map((t) => t.symbol)).toEqual(['ONE']);
		savePlan(s.app, fast.positionId, { target: 120, reason: 'цель ближе' }, NOW);
		expect(takeSignals(s.app, s.market, TODAY).find((t) => t.symbol === 'FAST')).toMatchObject({ target: 120, qty: 21 });
		skipTake(s.app, s.market, `take|${one.positionId}|t|${day(10)}`, 'держу до отчёта');
		expect(takeSignals(s.app, s.market, TODAY).map((t) => t.symbol)).toEqual(['FAST']);
	});

	it('the core is rebalanced: over the budget by 5 points or a quarter of it — the largest holding is trimmed back', () => {
		const s = setup({ CORE: 150, SMALL: 150, REST: 100 });
		const core = s.strategy('Ядро', { takeKind: 'rebalance', targetPct: 50 });
		const rest = s.strategy('Остальное', {});
		s.buy('CORE', 100, core);
		s.buy('SMALL', 10, core);
		s.buy('REST', 110, rest);
		// 16 500 of 27 500 — 60% at a budget of 50%: 2 750 over → 18 shares of the largest holding at 150
		const list = takeSignals(s.app, s.market, TODAY);
		expect(list.map((t) => [t.kind, t.symbol, t.sharePct, t.targetPct, t.overIls, t.qty, t.left])).toEqual([['rebalance', 'CORE', 60, 50, 2750, 18, 82]]);
		expect(list[0]).toMatchObject({ key: `take|r${core}|2026-Q3`, gainIls: 900, taxIls: 225, strategy: 'Ядро' });
		expect(takeMessage(list[0]).title).toBe('«Ядро»: 60% при бюджете 50%');
		// inside the band — silent
		saveStrategy(s.app, { id: core, targetPct: 56 });
		expect(takeSignals(s.app, s.market, TODAY)).toEqual([]);
		saveStrategy(s.app, { id: core, targetPct: 50 });
		// passed for the quarter with a reason; the next quarter asks again
		skipTake(s.app, s.market, list[0].key, 'жду новых денег в январе');
		expect(takeSignals(s.app, s.market, TODAY)).toEqual([]);
		expect(listEntries(s.app, s.market, {}).items[0].body).toContain('Не привёл стратегию «Ядро» к бюджету');
	});
});
