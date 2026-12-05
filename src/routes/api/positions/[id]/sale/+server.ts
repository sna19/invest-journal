import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { saleOf } from '#lib/server/portfolio.js';

/**
 * GET ?event=<id> — what a sale entered has realized and what the price has done since;
 * GET ?date=&qty=&price=&fee= — the same for a sale being typed into the form (no «since»). null — nothing to say
 * (no such sale, more than is held, a field not filled yet).
 */
export function GET({ params, url }) {
	const p = url.searchParams;
	const num = (k: string) => Number(String(p.get(k) ?? '').replace(',', '.'));
	const what = p.get('event') ? { eventId: Number(p.get('event')) } : { draft: { date: p.get('date') ?? '', qty: num('qty'), price: num('price'), fee: num('fee') || 0 } };
	return json(saleOf(getApp().sqlite, getMarket().sqlite, Number(params.id), what));
}
