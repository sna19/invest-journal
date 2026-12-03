import { describe, expect, it } from 'vitest';
import { reviewStrategy, type ReviewInput } from './strategyReview.js';

const TODAY = '2026-12-04';
const h = (symbol: string, cost: number, value: number, id = symbol.charCodeAt(0)) => ({ positionId: id, securityId: id + 100, symbol, value, cost, unrealized: value - cost, unrealizedPct: ((value - cost) / cost) * 100 });
function strat(over: Partial<ReviewInput> & { holdings: ReviewInput['holdings'] }, ret: number | null = null, bench: number | null = null): ReviewInput {
	const cost = over.holdings.reduce((n, x) => n + x.cost, 0);
	const value = over.holdings.reduce((n, x) => n + x.value, 0);
	return { id: 1, name: 'Стратегия', from: '2025-12-01', value, cost, unrealized: value - cost, realized: 0, dividends: 0, profit: value - cost, sharePct: 30, fill: null, targetPct: null, targetKind: 'target', takeKind: 'ladder', closed: 0, periods: [{ key: 'all', returnPct: ret, benchPct: bench, money: value - cost }], ...over };
}
const keys = (r: ReturnType<typeof reviewStrategy>) => r.findings.map((x) => `${x.key}:${x.tone}`);

describe('the review of a strategy', () => {
	it('nothing bought — nothing to judge; three months — too early for a verdict', () => {
		expect(reviewStrategy(strat({ holdings: [], from: null }), [], TODAY)).toMatchObject({ verdict: 'info', findings: [{ key: 'empty' }] });
		const young = reviewStrategy(strat({ from: '2026-10-20', holdings: [h('A', 1000, 800), h('B', 1000, 900)] }, -15, 2), [{ profit: -300 }], TODAY);
		// the loss is found and shown, but the verdict waits
		expect(keys(young)).toEqual(['losing:bad', 'young:info']);
		expect(young).toMatchObject({ verdict: 'info', ageDays: 45 });
	});

	it('in a loss: one security drags it, or the market fell, or the strategy itself loses', () => {
		// without the worst one the rest stands in a gain: the question is to that security
		const drag = reviewStrategy(strat({ holdings: [h('A', 1000, 1100), h('B', 1000, 1050), h('BAD', 1000, 500)] }, -11.7, 5), [{ profit: -350 }], TODAY);
		expect(keys(drag)).toEqual(['one_drag:bad']);
		expect(drag.findings[0]).toMatchObject({ symbol: 'BAD', n: { loss: -500, lossPct: -50, without: 150, losing: 1 } });
		expect(drag.verdict).toBe('bad');
		// everything is down, and so is the index
		expect(keys(reviewStrategy(strat({ holdings: [h('A', 1000, 900), h('B', 1000, 880)] }, -11, -10), [{ profit: -220 }], TODAY))).toEqual(['market:warn']);
		// everything is down while the index rose
		const lose = reviewStrategy(strat({ holdings: [h('A', 1000, 900), h('B', 1000, 880)] }, -11, 8), [{ profit: -220 }, { profit: 1000 }], TODAY);
		expect(keys(lose)).toEqual(['losing:bad']);
		expect(lose).toMatchObject({ excess: -19, profitPct: -28.2, totalProfit: 780 });
		// the only security of the strategy lost while the index rose: the question is to that security
		const alone = reviewStrategy(strat({ holdings: [h('ONLY', 1000, 700)] }, -30, 5), [{ profit: -300 }], TODAY);
		expect(keys(alone)).toEqual(['one_drag:bad']);
		expect(alone.findings[0]).toMatchObject({ symbol: 'ONLY', n: { loss: -300, alone: 1 } });
		// a loss of a few shekels is not a loss
		expect(keys(reviewStrategy(strat({ holdings: [h('A', 1000, 998), h('B', 1000, 1000)] }, -0.1, 0), [{ profit: -2 }], TODAY))).toEqual([]);
	});

	it('in a gain: one security makes all of it, one drags inside, it lags its index, it works', () => {
		const win = reviewStrategy(strat({ holdings: [h('STAR', 1000, 1900), h('B', 1000, 850), h('C', 1000, 950), h('D', 1000, 1000)] }, 17.5, 10), [{ profit: 700 }], TODAY);
		expect(keys(win)).toEqual(['one_win:warn']);
		expect(win.findings[0]).toMatchObject({ symbol: 'STAR', n: { gain: 900, without: -200 } });
		// a fifth and more under its price, and most of what is under water
		expect(keys(reviewStrategy(strat({ holdings: [h('A', 1000, 1500), h('B', 1000, 1400), h('BAD', 1000, 700)] }, 20, 15), [{ profit: 600 }], TODAY))).toEqual(['one_drag:warn']);
		// half a year old and five points behind
		const lag = reviewStrategy(strat({ holdings: [h('A', 1000, 1050), h('B', 1000, 1040)] }, 4.5, 14), [{ profit: 90 }], TODAY);
		expect(keys(lag)).toEqual(['lagging:warn']);
		expect(lag.findings[0].n).toMatchObject({ ex: -9.5 });
		// younger than half a year — not judged against the index yet
		expect(keys(reviewStrategy(strat({ from: '2026-08-01', holdings: [h('A', 1000, 1050), h('B', 1000, 1040)] }, 4.5, 14), [{ profit: 90 }], TODAY))).toEqual(['working:good']);
		const ok = reviewStrategy(strat({ holdings: [h('A', 1000, 1200), h('B', 1000, 1150)] }, 17.5, 12), [{ profit: 350 }, { profit: 350 }], TODAY);
		expect(keys(ok)).toEqual(['working:good']);
		expect(ok).toMatchObject({ verdict: 'good', excess: 5.5, moneyPct: 30, profitPct: 50 });
	});

	it('the shape of it: one security, a half in one, the budget, a gain only on paper', () => {
		expect(keys(reviewStrategy(strat({ holdings: [h('A', 1000, 1100)] }, 10, 8), [{ profit: 100 }], TODAY))).toEqual(['working:good', 'single:info']);
		const conc = reviewStrategy(strat({ holdings: [h('BIG', 3000, 3300), h('B', 1000, 1100), h('C', 1000, 1100)] }, 10, 8), [{ profit: 500 }], TODAY);
		expect(keys(conc)).toEqual(['concentrated:warn']);
		expect(conc.findings[0]).toMatchObject({ symbol: 'BIG', n: { pct: 60, count: 3 } });
		const two = [h('A', 1000, 1100), h('B', 1000, 1100)];
		// the 5/25 band of a share; a ceiling is a ceiling
		expect(keys(reviewStrategy(strat({ holdings: two, sharePct: 36, targetPct: 30, fill: 1.2 }, 10, 8), [{ profit: 200 }], TODAY))).toEqual(['over_budget:warn']);
		expect(keys(reviewStrategy(strat({ holdings: two, sharePct: 33, targetPct: 30, fill: 1.1 }, 10, 8), [{ profit: 200 }], TODAY))).toEqual(['working:good']);
		expect(keys(reviewStrategy(strat({ holdings: two, sharePct: 4, targetPct: 3, fill: 1.33, targetKind: 'max' }, 10, 8), [{ profit: 200 }], TODAY))).toEqual(['over_budget:bad']);
		expect(keys(reviewStrategy(strat({ holdings: two, sharePct: 12, targetPct: 30, fill: 0.4 }, 10, 8), [{ profit: 200 }], TODAY))).toEqual(['working:good', 'under_budget:info']);
		// +40% on paper, nothing taken, no exit tactic
		const paper = [h('A', 1000, 1400), h('B', 1000, 1400)];
		expect(keys(reviewStrategy(strat({ holdings: paper, takeKind: null }, 40, 20), [{ profit: 800 }], TODAY))).toEqual(['paper:warn']);
		expect(keys(reviewStrategy(strat({ holdings: paper, takeKind: 'ladder' }, 40, 20), [{ profit: 800 }], TODAY))).toEqual(['working:good']);
		expect(keys(reviewStrategy(strat({ holdings: paper, takeKind: null, realized: 300, profit: 1100 }, 40, 20), [{ profit: 1100 }], TODAY))).toEqual(['working:good']);
	});
});
