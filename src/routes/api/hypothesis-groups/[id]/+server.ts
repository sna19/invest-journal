import { error, json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { deleteGroup, groupDetail, updateGroup } from '#lib/server/groups.js';
import { body, fail } from '#lib/server/respond.js';

const id = (s: string) => {
	const n = Number(s);
	if (!Number.isInteger(n) || n <= 0) error(404, 'нет такой группы');
	return n;
};

/** GET — the group with its periods (day, week, month… as long as it has lived) and each member's part */
export function GET({ params }) {
	const g = groupDetail(getApp().sqlite, getMarket().sqlite, id(params.id));
	if (!g) error(404, 'нет такой группы');
	return json(g);
}

/** PATCH { name?, note? } */
export async function PATCH({ params, request }) {
	try {
		if (!updateGroup(getApp().sqlite, id(params.id), await body(request))) error(404, 'нет такой группы');
		return json({ ok: true });
	} catch (e) {
		return fail(e);
	}
}

/** DELETE — the group goes, its hypotheses return to the common list */
export function DELETE({ params }) {
	if (!deleteGroup(getApp().sqlite, id(params.id))) error(404, 'нет такой группы');
	return json({ ok: true });
}
