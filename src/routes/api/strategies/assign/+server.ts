import { json } from '@sveltejs/kit';
import { getApp } from '#lib/server/db.js';
import { assignStrategy, movePosition } from '#lib/server/strategies.js';
import { body, fail } from '#lib/server/respond.js';

/**
 * POST { eventIds: number[], strategyId: number | null } — these purchases belong to the strategy (null — to none);
 * POST { positionId, strategyId } — the whole position does.
 */
export async function POST({ request }) {
	try {
		const b = await body(request);
		if (b.positionId !== undefined) return json({ changed: movePosition(getApp().sqlite, b.positionId, b.strategyId) });
		return json({ changed: assignStrategy(getApp().sqlite, b.eventIds, b.strategyId) });
	} catch (e) {
		return fail(e);
	}
}
