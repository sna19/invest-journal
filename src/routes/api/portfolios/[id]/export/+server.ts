import { error } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { AI_PARTS, aiExportPart, type AiPart } from '#lib/server/aiExport.js';

/**
 * GET ?part=<summary|positions|history|results|income|risk|diary> — one part of «Экспорт для AI» as Markdown; the
 * screen asks for the parts one by one to show how far it got, then puts them together on the clipboard.
 */
export function GET({ params, url }) {
	const part = url.searchParams.get('part') as AiPart;
	if (!AI_PARTS.includes(part)) error(400, 'нет такой части');
	const md = aiExportPart(getApp().sqlite, getMarket().sqlite, Number(params.id), part);
	if (md === null) error(404, 'нет такого портфеля');
	return new Response(md, { headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-store' } });
}
