import type Database from 'better-sqlite3';
import { googleLines, translatorPaused, type TranslateLines } from '../translate.js';

/**
 * The news in Russian (owner 4.12.2026: «можно ли автоматом переводить английский на русский (иврит оставить)?»).
 * A title and its fragment written in Latin letters are translated once and kept beside the original; Hebrew and
 * Russian ones are left as they are. Machine translation: the original stays a tap away, and where the translator
 * refuses the original is shown.
 */

/** written in Latin letters: no Cyrillic, no Hebrew, and a word to translate */
export const needsRu = (s: string | null | undefined) => !!s && !/[Ѐ-ӿ֐-׿]/.test(s) && /[A-Za-z]{3}/.test(s);

const ROLES = ['stock', 'sector', 'market'];
/** the items of these securities (and, when asked, only what is theirs by these roles: the share's own, its sector's, its market's) */
const scopeSql = (ids: number[] | null, roles: string[] = []) =>
	ids ? `and n.id in (select news_id from news_links where security_id in (${ids.map(() => '?').join(',')})${roles.length ? ` and role in (${roles.map((r) => `'${r}'`).join(',')})` : ''})` : '';
const since = (days: number, now: Date) => new Date(now.getTime() - days * 86_400_000).toISOString();

/** how many of the recent items (of these securities, or of all) have not been looked at by the translator yet */
export function untranslated(market: Database.Database, ids: number[] | null, days = 30, now = new Date()) {
	if (ids && !ids.length) return 0;
	const list = ids?.slice(0, 400) ?? null;
	return (market.prepare(`select count(*) as n from news_items n where n.title_ru is null and n.published_at >= ? ${scopeSql(list)}`).get(since(days, now), ...(list ?? [])) as { n: number }).n;
}

/** how many titles one request to the translator carries */
const PER_REQUEST = 50;

/**
 * Translates what is not translated yet, the newest first: `maxRequests` requests to the translator at most (one by
 * default — it refuses a hurry), and not longer than `budgetMs`. Returns how many items were settled (translated, or
 * found to need no translation), how many are left, and whether the translator is resting after a refusal.
 */
export async function translateNews(
	market: Database.Database,
	opts: { ids?: number[] | null; roles?: string[]; days?: number; budgetMs?: number; maxRequests?: number; translate?: TranslateLines } = {},
	now = new Date()
) {
	// the roles asked for come first (what the screen shows now); the rest of the set is left to the next rounds
	const roles = (opts.roles ?? []).filter((r) => ROLES.includes(r));
	const ids = opts.ids ? opts.ids.slice(0, 400) : null;
	const days = opts.days ?? 30;
	if (ids && !ids.length) return { done: 0, left: 0, paused: false };
	const started = Date.now();
	const budget = opts.budgetMs ?? 8000;
	const translate = opts.translate ?? googleLines;
	const resting = () => !opts.translate && translatorPaused();
	let requests = opts.maxRequests ?? 1;
	const rows = market
		.prepare(`select n.id, n.title, n.snippet from news_items n where n.title_ru is null and n.published_at >= ? ${scopeSql(ids, roles)} order by n.published_at desc limit 300`)
		.all(since(days, now), ...(ids ?? [])) as { id: number; title: string; snippet: string | null }[];
	const put = market.prepare('update news_items set title_ru = ?, snippet_ru = ? where id = ?');
	let done = 0;
	// what needs none is settled at once: it is never asked about again
	const todo = rows.filter((r) => {
		if (needsRu(r.title)) return true;
		put.run('', '', r.id);
		done++;
		return false;
	});
	for (let i = 0; i < todo.length && Date.now() - started < budget && requests-- > 0 && !resting(); i += PER_REQUEST) {
		const part = todo.slice(i, i + PER_REQUEST);
		// a fragment that only repeats the title is not sent twice
		const withSnippet = part.map((r) => needsRu(r.snippet) && r.snippet!.trim() !== r.title.trim());
		const lines = part.flatMap((r, k) => (withSnippet[k] ? [r.title, r.snippet!] : [r.title]));
		const got = await translate(lines).catch(() => lines.map(() => null));
		let at = 0;
		let any = false;
		for (const [k, r] of part.entries()) {
			const title = got[at++] ?? null;
			const snippet = withSnippet[k] ? (got[at++] ?? null) : '';
			if (title === null) continue;
			put.run(title.slice(0, 500), (snippet ?? '').slice(0, 500), r.id);
			done++;
			any = true;
		}
		// the translator refused: no more requests this time
		if (!any) break;
	}
	return { done, left: untranslated(market, ids, days, now), paused: resting() };
}
