import { json } from '@sveltejs/kit';
import { getApp } from '#lib/server/db.js';
import { createGroup, listGroups } from '#lib/server/groups.js';
import { body, fail } from '#lib/server/respond.js';

/** GET — the groups of hypotheses with their results */
export function GET() {
	return json({ items: listGroups(getApp().sqlite) });
}

/** POST { name, hypothesisIds? } — a new group, with the picked hypotheses put into it */
export async function POST({ request }) {
	try {
		return json({ id: createGroup(getApp().sqlite, await body(request)) }, { status: 201 });
	} catch (e) {
		return fail(e);
	}
}
