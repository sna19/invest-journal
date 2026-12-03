import { describe, expect, it } from 'vitest';
import { dividendNet, realGain, saleEffect, yearTax } from './tax.js';

describe('the tax of a year', () => {
	it('a flat quarter of the gains; a loss of the year is set off against gains, then against dividends', () => {
		expect(yearTax({ gains: 10000, losses: 0, dividends: 0, carried: 0 })).toMatchObject({ tax: 2500, taxedGains: 10000 });
		const r = yearTax({ gains: 10000, losses: 13000, dividends: 2000, carried: 0 });
		expect(r).toMatchObject({ lossOnGains: 10000, lossOnDividends: 2000, taxedGains: 0, taxedDividends: 0, tax: 0, carryNew: 1000 });
	});
	it('losses of earlier years go against gains only, never against dividends', () => {
		const r = yearTax({ gains: 4000, losses: 0, dividends: 2000, carried: 9000 });
		expect(r).toMatchObject({ carriedUsed: 4000, taxedGains: 0, taxedDividends: 2000, tax: 500, carryOld: 5000 });
	});
	it('the surtax is added to the rate; nonsense counts as nothing', () => {
		expect(yearTax({ gains: 1000, losses: 0, dividends: 0, carried: 0 }, { gainPct: 25, surtaxPct: 5, usTreatyPct: 25, usNoFormPct: 30 }).tax).toBe(300);
		expect(yearTax({ gains: -5, losses: NaN, dividends: 0, carried: 0 }).tax).toBe(0);
	});
	it('one more sale: a loss gives back the tax of the year\'s gains; a gain against losses costs nothing', () => {
		const y = { gains: 8000, losses: 0, dividends: 0, carried: 0 };
		expect(saleEffect(y, -3000)).toMatchObject({ taxChange: -750, alone: 0 });
		expect(saleEffect({ gains: 0, losses: 5000, dividends: 0, carried: 0 }, 4000)).toMatchObject({ taxChange: 0, alone: 1000 });
		expect(saleEffect(y, 2000).taxChange).toBe(500);
	});
});

describe('a gain in a foreign currency', () => {
	it('what only the currency made is not taxed; it does not turn a gain into a loss', () => {
		// 10 shares: 100 → 120 dollars, the dollar 3.50 → 3.85
		const g = realGain(10, 100, 120, 3.5, 3.85);
		expect(g.nominal).toBeCloseTo(1120, 6);
		expect(g.currencyPart).toBeCloseTo(350, 6);
		expect(g.real).toBeCloseTo(770, 6);
		// the price stood, only the dollar rose: a shekel gain on paper, nothing to tax
		expect(realGain(10, 100, 100, 3.5, 3.85)).toMatchObject({ real: 0 });
		// the dollar fell: the shekel gain is what it is
		expect(realGain(10, 100, 120, 3.85, 3.5).real).toBeCloseTo(350, 6);
		// a loss stays a loss, the currency does not deepen it
		expect(realGain(10, 100, 90, 3.5, 3.85).real).toBeCloseTo(-35, 6);
	});
});

describe('a dividend', () => {
	it('Israel keeps a quarter; the US keeps a quarter with the form — and Israel adds nothing; 30% without it', () => {
		expect(dividendNet(1000, 'IL', true)).toMatchObject({ abroad: 0, israel: 250, net: 750 });
		expect(dividendNet(1000, 'US', true)).toMatchObject({ abroad: 250, israel: 0, net: 750, totalPct: 25 });
		expect(dividendNet(1000, 'US', false)).toMatchObject({ abroad: 300, israel: 0, net: 700, totalPct: 30 });
		// with the surtax Israel adds the difference
		expect(dividendNet(1000, 'US', true, { gainPct: 25, surtaxPct: 5, usTreatyPct: 25, usNoFormPct: 30 })).toMatchObject({ abroad: 250, israel: 50, net: 700 });
	});
});
