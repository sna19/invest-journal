import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { collectMany, newsFeed, newsFreshness, newsScopes } from '#lib/server/news/feed.js';
import { body } from '#lib/server/respond.js';

/** the securities a request is about: a scope of the user's own, or one security */
function idsOf(app: ReturnType<typeof getApp>['sqlite'], scope: string | null, security: number) {
	const scopes = newsScopes(app);
	if (security > 0) return { scopes, ids: [security] };
	return { scopes, ids: (scopes.find((s) => s.key === scope) ?? scopes[0]).ids };
}

/**
 * GET ?scope=all|portfolio:3|picked|flag:red|list:2|hyps[&security=12]&roles=stock,sector,market&days=7&q=&before=
 * — the news of a set of securities, newest first, and the sets the feed can be narrowed to.
 */
export function GET({ url }) {
	const p = url.searchParams;
	const { scopes, ids } = idsOf(getApp().sqlite, p.get('scope'), Number(p.get('security')) || 0);
	const market = getMarket().sqlite;
	const feed = newsFeed(market, { ids, roles: (p.get('roles') ?? 'stock').split(','), days: Number(p.get('days')) || 7, q: p.get('q'), before: p.get('before') });
	return json({ ...feed, scopes: scopes.map((s) => ({ key: s.key, group: s.group, label: s.label, n: s.ids.length })), securities: ids.length, ...newsFreshness(market, ids) });
}

/**
 * POST { scope?, security?, left? } — ask the feeds for the news of the set now. It works for a few seconds and
 * answers with what is left: the screen asks again with `left` until nothing is.
 */
export async function POST({ request }) {
	const b = await body(request);
	const ids = Array.isArray(b.left) ? b.left.map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 400) : idsOf(getApp().sqlite, typeof b.scope === 'string' ? b.scope : null, Number(b.security) || 0).ids;
	const r = await collectMany(getMarket().sqlite, ids);
	return json({ added: r.added, left: r.left, total: ids.length });
}
