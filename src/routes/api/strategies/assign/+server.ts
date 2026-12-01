import { json } from '@sveltejs/kit';
import { getApp } from '#lib/server/db.js';
import { assignStrategy } from '#lib/server/strategies.js';
import { body, fail } from '#lib/server/respond.js';

/** POST { eventIds: number[], strategyId: number | null } — these purchases belong to the strategy (null — to none) */
export async function POST({ request }) {
	try {
		const b = await body(request);
		return json({ changed: assignStrategy(getApp().sqlite, b.eventIds, b.strategyId) });
	} catch (e) {
		return fail(e);
	}
}
