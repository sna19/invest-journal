import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { ledger } from '#lib/server/ledger.js';

/** GET — every buy, sale, carry-over and dividend of the security in all portfolios, closed positions too (owner 21.12.2026) */
export function GET({ params }) {
	return json({ items: ledger(getApp().sqlite, getMarket().sqlite, { securityId: Number(params.id) }) });
}
