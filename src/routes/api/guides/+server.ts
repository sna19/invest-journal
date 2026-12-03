import { json } from '@sveltejs/kit';
import { readGuide } from '#lib/server/guides.js';

/** GET ?set=tax — the chapters of a guide */
export function GET({ url }) {
	return json({ chapters: readGuide(url.searchParams.get('set') ?? '') });
}
