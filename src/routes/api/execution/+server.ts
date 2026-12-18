import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { executionView } from '#lib/server/execution.js';

/** GET ?portfolio=<id> — how the broker filled the stops: every stop sale against its level and the day's prices (18.12.2026) */
export function GET({ url }) {
	const pid = Number(url.searchParams.get('portfolio'));
	return json(executionView(getApp().sqlite, getMarket().sqlite, pid > 0 ? { portfolioId: pid } : {}));
}
