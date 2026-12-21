import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { ledger } from '#lib/server/ledger.js';

/** GET — every buy, sale, carry-over and dividend of the portfolio, newest first (owner 21.12.2026) */
export function GET({ params }) {
	return json({ items: ledger(getApp().sqlite, getMarket().sqlite, { portfolioId: Number(params.id) }) });
}
