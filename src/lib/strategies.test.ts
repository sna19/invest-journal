import { describe, expect, it } from 'vitest';
import { fifo, type Market, type Trade } from './portfolio.js';
import { chartDays, fillOf, heldByStrategy, NO_STRATEGY, sleeveBook, sleeveLine, sleeveResult, splitByStrategy } from './strategies.js';

const t = (id: number, kind: Trade['kind'], date: string, qty: number, price: number, fee = 0): Trade => ({ id, kind, date, qty, price, fee, fx: 1, at: `${date} 10:00:0${id}` });
const prices: Record<string, number> = { '2026-01-05': 100, '2026-02-02': 110, '2026-03-02': 120, '2026-04-01': 132 };
const market: Market = {
	price: (_id, d) => Object.entries(prices).filter(([k]) => k <= d).at(-1)?.[1] ?? null,
	conv: () => 1
};

describe('a purchase belongs to a strategy', () => {
	const list = [t(1, 'buy', '2026-01-05', 10, 100), t(2, 'buy', '2026-02-02', 10, 110), t(3, 'sell', '2026-03-02', 15, 120, 3)];
	const of = (m: Record<number, number>) => (id: number) => m[id] ?? null;

	it('a sale without a strategy takes the lots in the order they were bought and is split between their strategies', () => {
		const parts = splitByStrategy(list, of({ 1: 7, 2: 8 }));
		expect(parts.get(7)!.map((x) => [x.kind, x.qty, x.fee])).toEqual([['buy', 10, 0], ['sell', 10, 2]]);
		expect(parts.get(8)!.map((x) => [x.kind, x.qty, x.fee])).toEqual([['buy', 10, 0], ['sell', 5, 1]]);
		expect([...heldByStrategy(list, of({ 1: 7, 2: 8 }), 1)]).toEqual([[8, 5]]);
	});
	it('a sale of a strategy takes that strategy\'s lots first, and the rest in order', () => {
		const parts = splitByStrategy(list, of({ 1: 7, 2: 8, 3: 8 }));
		expect(parts.get(8)!.at(-1)).toMatchObject({ kind: 'sell', qty: 10 });
		expect(parts.get(7)!.at(-1)).toMatchObject({ kind: 'sell', qty: 5 });
		expect(fifo(parts.get(7)!, 1).qty).toBe(5);
	});
	it('purchases without a strategy stand apart; the parts add up to the position', () => {
		const parts = splitByStrategy(list, of({ 2: 8 }));
		expect([...parts.keys()].sort()).toEqual([NO_STRATEGY, 8]);
		const held = [...parts.values()].reduce((n, p) => n + fifo(p, 1).qty, 0);
		expect(held).toBe(fifo(list, 1).qty);
	});
});

describe('a strategy counted as a small portfolio', () => {
	const pos = (trades: Trade[], dividends: { date: string; amount: number }[] = []) => [{ positionId: 1, securityId: 1, f: 1, currency: 'USD', trades, dividends }];

	it('the return does not depend on money added later; the money earned does', () => {
		const one = sleeveResult(sleeveBook('USD', pos([t(1, 'buy', '2026-01-05', 10, 100)])), market, '2026-04-01');
		const two = sleeveResult(sleeveBook('USD', pos([t(1, 'buy', '2026-01-05', 10, 100), t(2, 'buy', '2026-03-02', 10, 120)])), market, '2026-04-01');
		const all = (r: typeof one) => r.periods.find((p) => p.key === 'all')!;
		expect(all(one).returnPct).toBeCloseTo(32, 6);
		expect(all(two).returnPct).toBeCloseTo(32, 6);
		expect(all(one).money).toBeCloseTo(320, 6);
		// 10 × 32 and 10 × 12
		expect(all(two).money).toBeCloseTo(440, 6);
		expect(two.value).toBeCloseTo(2640, 6);
	});
	it('a sale leaves the strategy with its money: the profit stays counted, the value goes', () => {
		const r = sleeveResult(sleeveBook('USD', pos([t(1, 'buy', '2026-01-05', 10, 100), t(2, 'sell', '2026-03-02', 10, 120)])), market, '2026-04-01');
		const all = r.periods.find((p) => p.key === 'all')!;
		expect(r.value).toBeCloseTo(0, 6);
		expect(all.money).toBeCloseTo(200, 6);
		expect(all.returnPct).toBeCloseTo(20, 6);
	});
	it('money of a sale does not pay for a purchase of the same day: one leaves, the other comes', () => {
		const book = sleeveBook('USD', [
			{ positionId: 1, securityId: 1, f: 1, currency: 'USD', trades: [t(1, 'buy', '2026-01-05', 10, 100), t(2, 'sell', '2026-03-02', 10, 120)], dividends: [] },
			{ positionId: 2, securityId: 1, f: 1, currency: 'USD', trades: [t(3, 'buy', '2026-03-02', 5, 120)], dividends: [] }
		]);
		const r = sleeveResult(book, market, '2026-04-01');
		expect(r.value).toBeCloseTo(660, 6);
		// 200 on the first lot, 5 × 12 on the second
		expect(r.periods.find((p) => p.key === 'all')!.money).toBeCloseTo(260, 6);
		expect(r.periods.find((p) => p.key === 'all')!.returnPct).toBeCloseTo(32, 6);
	});
	it('a dividend is a part of the return and of the money', () => {
		const r = sleeveResult(sleeveBook('USD', pos([t(1, 'buy', '2026-01-05', 10, 100)], [{ date: '2026-02-02', amount: 55 }])), market, '2026-04-01');
		const all = r.periods.find((p) => p.key === 'all')!;
		expect(all.money).toBeCloseTo(375, 6);
		// 1155 / 1000 to the dividend day, then 1320 / 1100
		expect(all.returnPct).toBeCloseTo((1.155 * 1.2 - 1) * 100, 6);
	});
	it('a period shows only when the strategy is older than it', () => {
		const r = sleeveResult(sleeveBook('USD', pos([t(1, 'buy', '2026-03-02', 10, 120)])), market, '2026-04-01');
		expect(r.periods.map((p) => p.key)).toEqual(['day', 'week', 'month', 'all']);
		const month = r.periods.find((p) => p.key === 'month')!;
		expect(month.returnPct).toBeCloseTo(10, 6);
		expect(month.money).toBeCloseTo(120, 6);
	});
	it('nothing bought — nothing to show', () => {
		expect(sleeveResult(sleeveBook('USD', []), market, '2026-04-01')).toMatchObject({ from: null, periods: [] });
	});
	it('the budget: the share held against the share meant', () => {
		expect(fillOf(15, 30)).toBe(0.5);
		expect(fillOf(4.5, 3)).toBe(1.5);
		expect(fillOf(10, null)).toBeNull();
	});
});

describe('strategies on one chart', () => {
	const pos = (trades: Trade[]) => [{ positionId: 1, securityId: 1, f: 1, currency: 'USD', trades, dividends: [] }];
	it('the days of the window: both ends, thinned when long', () => {
		expect(chartDays('2026-03-30', '2026-04-01')).toEqual(['2026-03-30', '2026-03-31', '2026-04-01']);
		const year = chartDays('2025-04-01', '2026-04-01');
		expect(year[0]).toBe('2025-04-01');
		expect(year.at(-1)).toBe('2026-04-01');
		expect(year.length).toBeLessThan(170);
		expect(chartDays('2026-04-01', '2026-04-01')).toEqual(['2026-04-01']);
	});
	it('an older strategy starts at zero on the window\'s first day; its end is the period\'s return', () => {
		const book = sleeveBook('USD', pos([t(1, 'buy', '2026-01-05', 10, 100)]));
		const line = sleeveLine(book, market, '2026-04-01', '2026-03-02', chartDays('2026-03-02', '2026-04-01'));
		expect(line[0]).toEqual({ date: '2026-03-02', value: 0, money: 0 });
		expect(line.at(-1)!.date).toBe('2026-04-01');
		expect(line.at(-1)!.value).toBeCloseTo(10, 6);
		// 10 shares from 120 to 132
		expect(line.at(-1)!.money).toBeCloseTo(120, 6);
		expect(line.at(-1)!.value).toBeCloseTo(sleeveResult(book, market, '2026-04-01').periods.find((p) => p.key === 'month')!.returnPct!, 6);
	});
	it('a younger one starts at zero the day before its first purchase and ends at its whole return', () => {
		const book = sleeveBook('USD', pos([t(1, 'buy', '2026-03-02', 10, 110)]));
		const line = sleeveLine(book, market, '2026-04-01', '2026-01-05', chartDays('2026-01-05', '2026-04-01'));
		expect(line[0]).toEqual({ date: '2026-03-01', value: 0, money: 0 });
		expect(line[1].money).toBeCloseTo(100, 6);
		expect(line.at(-1)!.money).toBeCloseTo(220, 6);
		// bought at 110 on a day that closed at 120, then 132
		expect(line[1].date).toBe('2026-03-02');
		expect(line[1].value).toBeCloseTo((120 / 110 - 1) * 100, 6);
		expect(line.at(-1)!.value).toBeCloseTo(20, 6);
	});
	it('sold out before the window — no line; nothing bought — no line', () => {
		const book = sleeveBook('USD', pos([t(1, 'buy', '2026-01-05', 10, 100), t(2, 'sell', '2026-02-02', 10, 110)]));
		expect(sleeveLine(book, market, '2026-04-01', '2026-03-02', chartDays('2026-03-02', '2026-04-01'))).toEqual([]);
		expect(sleeveLine(sleeveBook('USD', []), market, '2026-04-01', '2026-03-02', ['2026-03-02', '2026-04-01'])).toEqual([]);
	});
});
