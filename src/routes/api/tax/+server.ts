import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { ensureTaxReminder, taxYear } from '#lib/server/taxYear.js';

/** GET — the tax year by the journal's own trades: each account's result and what to do before the year ends */
export function GET() {
	const app = getApp().sqlite;
	const market = getMarket().sqlite;
	ensureTaxReminder(app, market);
	return json(taxYear(app, market));
}
