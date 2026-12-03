/**
 * Tax arithmetic for an Israeli resident who trades in Israel and in the US (owner 3.12.2026: «я не умею
 * рассчитывать… нужен калькулятор или симулятор, с максимальным выбором и кастомизацией»). An estimate by the
 * general rules — the broker's yearly form (טופס 867) and an accountant are the authority; every rate is a setting.
 *
 * The rules it follows (guides/tax explains each one in plain words):
 * - a gain is taxed when a security is sold; a loss of the year is set off against the year's gains from any
 *   securities, then against the year's dividends and interest from securities; what is left goes to later years;
 * - losses brought from earlier years are set off against gains only, not against dividends;
 * - the tax is a flat rate (25%), plus a surtax for a high income (5% on capital income over the yearly threshold).
 */
export interface TaxRates {
	/** on a real gain and on dividends, % */
	gainPct: number;
	/** the surtax on capital income over the threshold, % — 0 while the income is under it */
	surtaxPct: number;
	/** what the US keeps of a dividend with the form W-8BEN, and without it, % */
	usTreatyPct: number;
	usNoFormPct: number;
}
export const TAX_DEFAULTS: TaxRates = { gainPct: 25, surtaxPct: 0, usTreatyPct: 25, usNoFormPct: 30 };

export interface TaxYear {
	/** realized this year, each as a positive sum */
	gains: number;
	losses: number;
	/** dividends and interest from securities received this year */
	dividends: number;
	/** losses of earlier years reported in a yearly return */
	carried: number;
}
export interface TaxResult {
	/** what the tax is counted from */
	taxedGains: number;
	taxedDividends: number;
	tax: number;
	/** how the losses were used */
	lossOnGains: number;
	lossOnDividends: number;
	carriedUsed: number;
	/** left for later years: of this year (needs a yearly return to be kept), and of the earlier ones */
	carryNew: number;
	carryOld: number;
}

const pos = (x: number) => (Number.isFinite(x) && x > 0 ? x : 0);

export function yearTax(y: TaxYear, r: TaxRates = TAX_DEFAULTS): TaxResult {
	const gains = pos(y.gains);
	const losses = pos(y.losses);
	const dividends = pos(y.dividends);
	const carried = pos(y.carried);
	const lossOnGains = Math.min(losses, gains);
	const afterYear = gains - lossOnGains;
	const carriedUsed = Math.min(carried, afterYear);
	const lossOnDividends = Math.min(losses - lossOnGains, dividends);
	const taxedGains = afterYear - carriedUsed;
	const taxedDividends = dividends - lossOnDividends;
	const rate = (pos(r.gainPct) + pos(r.surtaxPct)) / 100;
	return {
		taxedGains,
		taxedDividends,
		tax: (taxedGains + taxedDividends) * rate,
		lossOnGains,
		lossOnDividends,
		carriedUsed,
		carryNew: losses - lossOnGains - lossOnDividends,
		carryOld: carried - carriedUsed
	};
}

/** What one more sale does to the year: `result` — its gain (a loss is negative) */
export function saleEffect(y: TaxYear, result: number, r: TaxRates = TAX_DEFAULTS) {
	const before = yearTax(y, r);
	const after = yearTax(result >= 0 ? { ...y, gains: pos(y.gains) + result } : { ...y, losses: pos(y.losses) - result }, r);
	return { before, after, taxChange: after.tax - before.tax, alone: Math.max(0, result) * ((pos(r.gainPct) + pos(r.surtaxPct)) / 100) };
}

/**
 * The gain of a sale of a security priced in a foreign currency, in shekels. The nominal gain is the proceeds less
 * the cost, each at its day's rate. The part of it that only the currency made («инфляционная») is not taxed: the
 * rate's rise stands in for the price index. It never turns a gain into a loss, and it does not grow a loss.
 */
export function realGain(qty: number, buy: number, sell: number, fxBuy: number, fxSell: number) {
	const cost = qty * buy * fxBuy;
	const proceeds = qty * sell * fxSell;
	const nominal = proceeds - cost;
	const currencyPart = Math.max(0, cost * (fxSell / fxBuy - 1));
	const real = nominal > 0 ? Math.max(0, nominal - currencyPart) : nominal;
	return { cost, proceeds, nominal, currencyPart: nominal > 0 ? Math.min(currencyPart, nominal) : 0, real };
}

/** A dividend's way to the account: what is kept abroad, what Israel adds, what arrives */
export function dividendNet(gross: number, market: 'US' | 'IL', w8: boolean, r: TaxRates = TAX_DEFAULTS) {
	const g = pos(gross);
	const israel = (g * (pos(r.gainPct) + pos(r.surtaxPct))) / 100;
	if (market === 'IL') return { abroad: 0, israel, net: g - israel, totalPct: g ? (israel / g) * 100 : 0 };
	const abroad = (g * (w8 ? pos(r.usTreatyPct) : pos(r.usNoFormPct))) / 100;
	// what the US kept is credited against the Israeli tax on the same dividend — up to that tax, never beyond it
	const extra = Math.max(0, israel - abroad);
	return { abroad, israel: extra, net: g - abroad - extra, totalPct: g ? ((abroad + extra) / g) * 100 : 0 };
}
