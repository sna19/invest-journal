import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { signals } from '#lib/server/discipline.js';
import { marketView } from '#lib/server/portfolio.js';

/**
 * GET ?ids=1,2,3 — what the dock's tabs show beside their tickers: the day's change of each security, %, and whether
 * a signal of the trade discipline waits on a position of it (a stop broken, a target reached, a review due…).
 */
export function GET({ url }) {
	const ids = [...new Set((url.searchParams.get('ids') ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 10);
	const m = marketView(getMarket().sqlite);
	const waiting = new Set(ids.length ? signals(getApp().sqlite, getMarket().sqlite).map((s) => s.securityId) : []);
	const info: Record<number, { dayPct: number | null; signal: boolean }> = {};
	for (const id of ids) {
		const mv = m.dayMove(id);
		info[id] = { dayPct: mv && mv.prev > 0 ? Math.round((mv.now / mv.prev - 1) * 1000) / 10 : null, signal: waiting.has(id) };
	}
	return json({ info });
}
