import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { importStatement } from '#lib/server/dividendImport.js';
import { body, fail } from '#lib/server/respond.js';

/** POST { text, apply } — a broker's list of dividends pasted as text: without apply, what it would record; with apply, records it (18.12.2026) */
export async function POST({ params, request }) {
	try {
		const b = await body(request);
		const text = typeof b.text === 'string' ? b.text.slice(0, 50_000) : '';
		return json(importStatement(getApp().sqlite, getMarket().sqlite, Number(params.id), text, b.apply === true));
	} catch (e) {
		return fail(e);
	}
}
