import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { listMarks, saveMark, securityMarks } from '#lib/server/marks.js';
import { body, fail } from '#lib/server/respond.js';

/** GET — every mark and which of them stand next to which security */
export function GET() {
	const app = getApp().sqlite;
	const defs = listMarks(app);
	return json({ defs, bySecurity: securityMarks(app, defs, getMarket().sqlite) });
}

/** PUT { type, id, glyph?, color?, frame?, fill?, label?, show?, reset? } */
export async function PUT({ request }) {
	try {
		return json(saveMark(getApp().sqlite, await body(request)));
	} catch (e) {
		return fail(e);
	}
}
