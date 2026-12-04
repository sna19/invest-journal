import { json } from '@sveltejs/kit';
import { getMarket } from '#lib/server/db.js';
import { securityTrend } from '#lib/server/trends.js';

/** GET — the trend of a security at both speeds (lib/trend.ts): long — EMA50/EMA200, swing — EMA20/EMA50 */
export function GET({ params }) {
	return json(securityTrend(getMarket().sqlite, Number(params.id)));
}
