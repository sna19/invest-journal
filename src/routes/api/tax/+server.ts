import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { dividendTax } from '#lib/server/dividendTax.js';
import { ensureTaxReminder, taxYear } from '#lib/server/taxYear.js';

/**
 * GET — the tax year by the journal's own trades: each account's result and what to do before the year ends;
 * GET ?dividends=1 — what is held and pays a dividend: the payer's country, the tax kept, whether a loss brings it back.
 */
export function GET({ url }) {
	const app = getApp().sqlite;
	const market = getMarket().sqlite;
	if (url.searchParams.has('dividends')) return json(dividendTax(app, market));
	ensureTaxReminder(app, market);
	return json(taxYear(app, market));
}
