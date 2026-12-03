import { json } from '@sveltejs/kit';
import { getApp } from '#lib/server/db.js';
import { createPickList, deletePickList, listPickLists, renamePickList, setInPickList } from '#lib/server/picklists.js';
import { body, fail } from '#lib/server/respond.js';

/** GET — the lists of the picked, each with its securities */
export function GET() {
	return json({ lists: listPickLists(getApp().sqlite) });
}

/** POST { name, ids? } — a new list, at once with securities */
export async function POST({ request }) {
	try {
		const b = await body(request);
		const app = getApp().sqlite;
		return json({ id: createPickList(app, b.name, b.ids), lists: listPickLists(app) }, { status: 201 });
	} catch (e) {
		return fail(e);
	}
}

/** PUT { id, name? , add?: number[], remove?: number[] } — a new name, securities onto the list or off it */
export async function PUT({ request }) {
	try {
		const b = await body(request);
		const app = getApp().sqlite;
		const id = Number(b.id);
		if (b.name !== undefined) renamePickList(app, id, b.name);
		if (b.add !== undefined) setInPickList(app, id, b.add, true);
		if (b.remove !== undefined) setInPickList(app, id, b.remove, false);
		return json({ lists: listPickLists(app) });
	} catch (e) {
		return fail(e);
	}
}

/** DELETE ?id= — the list goes, its securities stay picked */
export function DELETE({ url }) {
	try {
		const app = getApp().sqlite;
		deletePickList(app, Number(url.searchParams.get('id')));
		return json({ lists: listPickLists(app) });
	} catch (e) {
		return fail(e);
	}
}
