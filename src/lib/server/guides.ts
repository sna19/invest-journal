import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { marked } from 'marked';

/**
 * Guides: long explanations kept in the repository as chapters — guides/<set>/<NN>-<key>.md, the first line is the
 * chapter's title (owner 3.12.2026: «мне нужна энциклопедия и полное разъяснение… как младенцу»). They are read
 * when asked for, so a text changes without a change of code. The text is the app's own: it is shown as written.
 */
export const guidesDir = resolve(process.env.GUIDES_DIR ?? 'guides');

export interface Chapter {
	key: string;
	n: number;
	title: string;
	html: string;
}

export function readGuide(set: string, dir = guidesDir): Chapter[] {
	if (!/^[a-z]+$/.test(set)) return [];
	const folder = join(dir, set);
	if (!existsSync(folder)) return [];
	return readdirSync(folder)
		.filter((f) => /^\d+-[a-z-]+\.md$/.test(f))
		.sort()
		.map((f) => {
			const [first, ...rest] = readFileSync(join(folder, f), 'utf8').replace(/\r\n/g, '\n').split('\n');
			const html = marked.parse(rest.join('\n').trim(), { async: false }) as string;
			// a source opens beside the app, not instead of it
			return { key: f.replace(/^\d+-/, '').slice(0, -3), n: Number(f.split('-')[0]), title: first.replace(/^#+\s*/, '').trim(), html: html.replace(/<a href="http/g, '<a target="_blank" rel="noopener noreferrer" href="http') };
		});
}
