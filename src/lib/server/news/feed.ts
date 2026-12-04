import type Database from 'better-sqlite3';
import { flagNames, listPickLists } from '../picklists.js';
import { collect, isQuotePage, type Role } from './service.js';

/**
 * «Новости» as one place (owner 4.12.2026: «отдельная страница новостей, где я смогу увидеть новости по портфелю,
 * по акции, по всему, что я хочу узнать или должен узнать… брать в одном месте, централизованно, а не идти внутрь
 * акции и искать; новостной агрегатор я могу фильтровать как хочу»). Nothing new is fetched in a new way: these are
 * the same items the card's «Почему двигается» collects (news_items, linked to a security as the share's own news,
 * its sector's or its market's) — gathered over a set of securities instead of one.
 */
export interface NewsScope {
	/** «all», «portfolio:3», «picked», «flag:red», «list:2», «hyps» */
	key: string;
	group: 'mine' | 'portfolio' | 'picked' | 'flag' | 'list';
	label: string;
	ids: number[];
}

const ROLES: Role[] = ['stock', 'sector', 'market'];
const uniq = (a: number[]) => [...new Set(a)];

/** The sets of securities the feed can be narrowed to: everything followed, each portfolio, the picked, a flag, a list */
export function newsScopes(app: Database.Database): NewsScope[] {
	const positions = app
		.prepare(`select p.security_id as id, p.portfolio_id as pid from positions p where p.stage in ('holding', 'watch', 'plan_buy', 'plan_sell')`)
		.all() as { id: number; pid: number }[];
	const hyps = (app.prepare(`select distinct security_id as id from hypotheses where status = 'open'`).all() as { id: number }[]).map((x) => x.id);
	const picked = app.prepare('select security_id as id, flag from shortlist').all() as { id: number; flag: string | null }[];
	const ports = app.prepare(`select id, name from portfolios where archived_at is null and auto_source_id is null order by kind = 'virtual', sort_order, id`).all() as { id: number; name: string }[];
	const names = flagNames(app);
	const out: NewsScope[] = [{ key: 'all', group: 'mine', label: 'Всё, за чем слежу', ids: uniq([...positions.map((x) => x.id), ...hyps, ...picked.map((x) => x.id)]) }];
	for (const p of ports) {
		const ids = uniq(positions.filter((x) => x.pid === p.id).map((x) => x.id));
		if (ids.length) out.push({ key: `portfolio:${p.id}`, group: 'portfolio', label: p.name, ids });
	}
	if (hyps.length) out.push({ key: 'hyps', group: 'mine', label: 'Открытые гипотезы', ids: hyps });
	if (picked.length) out.push({ key: 'picked', group: 'picked', label: 'Отмеченные', ids: picked.map((x) => x.id) });
	for (const f of [...new Set(picked.map((x) => x.flag).filter((x): x is string => !!x))]) out.push({ key: `flag:${f}`, group: 'flag', label: names[f] ?? f, ids: picked.filter((x) => x.flag === f).map((x) => x.id) });
	for (const l of listPickLists(app)) if (l.ids.length) out.push({ key: `list:${l.id}`, group: 'list', label: l.name, ids: l.ids });
	return out;
}

export interface FeedItem {
	id: number;
	url: string;
	title: string;
	publisher: string | null;
	publishedAt: string;
	snippet: string | null;
	/** the title and the fragment in Russian where they were translated (null — shown as written) */
	titleRu: string | null;
	snippetRu: string | null;
	/** the securities of the asked set the item is about, the share's own news first */
	about: { id: number; symbol: string; role: Role }[];
}

/**
 * The news of a set of securities, newest first. `roles` — whose news: the share's own, its sector's, its market's;
 * `q` — words looked for in the title and the fragment; `before` — the cursor (the time of the last item shown).
 */
export function newsFeed(market: Database.Database, opts: { ids: number[]; roles?: string[]; days?: number; q?: string | null; before?: string | null; limit?: number }, now = new Date()) {
	const ids = uniq(opts.ids.filter((x) => Number.isInteger(x) && x > 0)).slice(0, 400);
	if (!ids.length) return { items: [] as FeedItem[], next: null as string | null };
	const roles = (opts.roles ?? ['stock']).filter((r): r is Role => (ROLES as string[]).includes(r));
	if (!roles.length) return { items: [], next: null };
	const days = Math.min(Math.max(opts.days ?? 7, 1), 90);
	const from = new Date(now.getTime() - days * 86_400_000).toISOString();
	const limit = Math.min(Math.max(opts.limit ?? 40, 1), 100);
	const words = (opts.q ?? '').trim().toLowerCase().match(/[\p{L}\p{N}.&'-]+/gu) ?? [];
	// more rows than a page are read: some are passed over in code — words (SQLite's lower() knows only Latin letters)
	// and pages that are not news, stored before they were recognised
	const cap = words.length ? 2000 : limit * 4;
	const read = market.prepare(
		`select n.id, n.url, n.title, n.publisher, n.published_at as publishedAt, n.snippet, nullif(n.title_ru, '') as titleRu, nullif(n.snippet_ru, '') as snippetRu,
		        group_concat(l.security_id || ':' || l.role) as links
		   from news_links l join news_items n on n.id = l.news_id
		  where l.security_id in (${ids.map(() => '?').join(',')}) and l.role in (${roles.map(() => '?').join(',')}) and n.published_at >= ? and n.published_at < ?
		  group by n.id order by n.published_at desc, n.id desc limit ?`
	);
	type Row = Omit<FeedItem, 'about'> & { links: string };
	const hit: Row[] = [];
	let before = opts.before ?? '9999';
	let exhausted = false;
	for (let round = 0; round < 6 && hit.length <= limit; round++) {
		const rows = read.all(...ids, ...roles, from, before, cap) as Row[];
		hit.push(...rows.filter((r) => !isQuotePage(r.title) && words.every((w) => `${r.title} ${r.snippet ?? ''} ${r.publisher ?? ''} ${r.titleRu ?? ''} ${r.snippetRu ?? ''}`.toLowerCase().includes(w))));
		if (rows.length < cap) {
			exhausted = true;
			break;
		}
		before = rows.at(-1)!.publishedAt;
	}
	const page = hit.slice(0, limit);
	const sym = market.prepare('select symbol from ref_securities where id = ?');
	const symbols = new Map<number, string>();
	const symbolOf = (id: number) => symbols.get(id) ?? (symbols.set(id, (sym.get(id) as { symbol: string } | undefined)?.symbol ?? `#${id}`), symbols.get(id)!);
	const rank = { stock: 0, sector: 1, market: 2 };
	const items: FeedItem[] = page.map(({ links, ...r }) => {
		const best = new Map<number, Role>();
		for (const x of links.split(',')) {
			const [id, role] = x.split(':') as [string, Role];
			const cur = best.get(Number(id));
			if (!cur || rank[role] < rank[cur]) best.set(Number(id), role);
		}
		const about = [...best].map(([id, role]) => ({ id, symbol: symbolOf(id), role })).sort((a, b) => rank[a.role] - rank[b.role] || a.symbol.localeCompare(b.symbol));
		return { ...r, about };
	});
	return { items, next: hit.length > limit ? page.at(-1)!.publishedAt : exhausted ? null : before };
}

/** when the news of these securities were last asked for (the oldest of them: the feed is as fresh as its stalest part) */
export function newsFreshness(market: Database.Database, ids: number[]) {
	if (!ids.length) return { fetchedAt: null as string | null, never: 0 };
	const q = market.prepare(`select max(fetched_at) as at from news_fetches where key like ?`);
	let oldest: string | null = null;
	let never = 0;
	for (const id of ids.slice(0, 400)) {
		const at = (q.get(`%|${id}|stock`) as { at: string | null }).at;
		if (!at) never++;
		else if (!oldest || at < oldest) oldest = at;
	}
	return { fetchedAt: oldest, never };
}

/**
 * Collects the news of several securities one after another, for as long as `budgetMs` lasts; what did not fit is
 * returned to be asked for again. Each feed keeps its own pause (30 minutes), so a second round costs nothing.
 */
export async function collectMany(market: Database.Database, ids: number[], budgetMs = 6000, run: (id: number) => Promise<{ added: number }> = (id) => collect(market, id, { minutes: 30 })) {
	const started = Date.now();
	let added = 0;
	const left = [...ids];
	while (left.length && Date.now() - started < budgetMs) {
		const id = left.shift()!;
		added += (await run(id).catch(() => ({ added: 0 }))).added;
	}
	return { added, left };
}
