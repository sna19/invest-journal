import { describe, expect, it } from 'vitest';
import { emaSeries, freshTurn, trendOf, TREND_FRESH } from './trend.js';

/** closes of trading days: a line of prices from the 1st of January 2025 on */
function bars(closes: number[]) {
	const out: { date: string; close: number }[] = [];
	const d = new Date('2025-01-01T12:00:00Z');
	for (const c of closes) {
		out.push({ date: d.toISOString().slice(0, 10), close: c });
		d.setUTCDate(d.getUTCDate() + 1);
	}
	return out;
}
const flat = (n: number, v: number) => Array.from({ length: n }, () => v);
const ramp = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 1)) / n);

describe('the exponential average', () => {
	it('starts from the simple average of its first n closes and then leans to the last ones', () => {
		const e = emaSeries([1, 2, 3, 4, 5, 6], 3);
		expect(e.slice(0, 2)).toEqual([null, null]);
		expect(e[2]).toBeCloseTo(2);
		expect(e[3]).toBeCloseTo(3); // 4 × ½ + 2 × ½
		expect(e[5]).toBeCloseTo(5);
	});
});

describe('the turn of a trend', () => {
	it('is not known without enough history, and is «unclear» the day the price has just crossed the line', () => {
		expect(trendOf(bars(flat(60, 100)), 'swing')).toBeNull();
		const t = trendOf(bars([...ramp(120, 100, 160), 120]), 'swing')!;
		expect(t.state).toBe('unclear');
		expect(t.run).toBe(1);
		expect(t.turn).toBeNull();
	});

	it('swing, down: early after two closes under EMA50, confirmed when EMA20 goes under EMA50', () => {
		const up = ramp(120, 100, 160);
		const early = trendOf(bars([...up, 140, 139]), 'swing')!;
		expect(early.state).toBe('early_down');
		expect(early.turn).toMatchObject({ dir: 'down', stage: 'early', kind: 'reversal', sincePrice: 140, confirmedAt: null, days: 0 });
		expect(early.turn!.earlyAt).toBe(early.date);
		expect(early.gapPct).toBeLessThan(0);
		// the fall goes on: the fast line crosses the slow one
		const later = trendOf(bars([...up, 140, 139, ...ramp(20, 138, 110)]), 'swing')!;
		expect(later.state).toBe('down');
		expect(later.turn).toMatchObject({ dir: 'down', stage: 'confirmed', since: early.turn!.since });
		expect(later.turn!.confirmedAt! > early.turn!.earlyAt).toBe(true);
		expect(later.fast).toBeLessThan(later.slow);
	});

	it('long, up: three closes over EMA200 make the early stage, EMA50 over EMA200 confirms it', () => {
		const down = ramp(300, 200, 100);
		const base = [...down, ...flat(40, 100)];
		const two = trendOf(bars([...base, 150, 151]), 'long')!;
		expect(two.state).toBe('unclear');
		const three = trendOf(bars([...base, 150, 151, 152]), 'long')!;
		expect(three.state).toBe('early_up');
		expect(three.turn).toMatchObject({ dir: 'up', stage: 'early', kind: 'reversal', sincePrice: 150 });
		const grown = trendOf(bars([...base, 150, 151, 152, ...ramp(120, 153, 220)]), 'long')!;
		expect(grown.state).toBe('up');
		expect(grown.turn!.stage).toBe('confirmed');
		expect(grown.fast).toBeGreaterThan(grown.slow);
	});

	it('a turn is news for a limited time; a run older than the history has no turn', () => {
		const up = ramp(120, 100, 160);
		const fresh = trendOf(bars([...up, 140, 139, ...ramp(20, 138, 110)]), 'swing')!;
		expect(freshTurn(fresh)).toBe(true);
		const old = trendOf(bars([...up, 140, 139, ...ramp(20, 138, 110), ...flat(TREND_FRESH + 30, 105)]), 'swing')!;
		expect(old.state).toBe('down');
		expect(freshTurn(old)).toBe(false);
		// always above its line: the state is known, the day it began is not
		const ever = trendOf(bars(ramp(200, 100, 300)), 'swing')!;
		expect(ever.state).toBe('up');
		expect(ever.turn).toBeNull();
	});

	it('a dip under the line and back, with the fast line never crossing, is a return and not a reversal', () => {
		const up = ramp(150, 100, 200);
		const t = trendOf(bars([...up, 170, 171, 205, 206, 207]), 'swing')!;
		expect(t.state).toBe('up');
		expect(t.turn).toMatchObject({ dir: 'up', stage: 'confirmed', kind: 'return', sincePrice: 205 });
		// one close across the line breaks nothing: the run goes on as if it were not there
		const poke = trendOf(bars([...up, 170, 205, 206]), 'swing')!;
		expect(poke.state).toBe('up');
		expect(poke.turn).toBeNull();
	});
});
