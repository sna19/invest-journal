import { json } from '@sveltejs/kit';
import { getMarket } from '#lib/server/db.js';
import { securityTraits } from '#lib/server/marks.js';

/** GET ?ids=1,2,… — the securities among them with a high dividend yield, and the yield */
export function GET({ url }) {
	const ids = [...new Set((url.searchParams.get('ids') ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 200);
	return json({ items: securityTraits(getMarket().sqlite, ids) });
}
