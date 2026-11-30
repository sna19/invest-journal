import { json } from '@sveltejs/kit';
import { getApp } from '#lib/server/db.js';
import { assign } from '#lib/server/groups.js';
import { body, fail } from '#lib/server/respond.js';

/** POST { groupId | null, hypothesisIds } — into a group or out of any */
export async function POST({ request }) {
	try {
		const b = await body(request);
		const g = b.groupId === null || b.groupId === undefined ? null : Number(b.groupId);
		return json({ moved: assign(getApp().sqlite, g, b.hypothesisIds) });
	} catch (e) {
		return fail(e);
	}
}
