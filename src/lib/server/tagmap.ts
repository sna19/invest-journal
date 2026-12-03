import type Database from 'better-sqlite3';
import { SECTORS } from '../allocation.js';
import { parseTags } from '../hypothesis.js';
import { listEntries, tagCloud, tagColor, type EntryView } from './diary.js';

/**
 * The map of tags (owner 3.12.2026: «есть понятие теги, но нет отдельного экрана, где можно представить wordmap
 * тегов, красиво и визуализированно, а при нажатии перейти ко всем артефактам, привязанным к этим тегам… как лента
 * с типом и данными»). A tag here is what the diary keeps on its entries — the system ones set by the links (a
 * share's symbol, a sector, a portfolio, a model's run) and the personal ones — joined with the tags written on
 * hypotheses: a personal tag and a hypothesis's tag of the same name are one tag.
 */
export interface TagNode {
	/** «t12» — a diary tag («t12.15» — personal tags that differ only by the case of their letters, as one); «h:имя» — a tag only hypotheses carry */
	key: string;
	name: string;
	grp: string;
	color: string;
	system: boolean;
	entries: number;
	hypotheses: number;
	/** everything tied to it */
	n: number;
}

interface Hyp {
	id: number;
	symbol: string;
	securityId: number | null;
	direction: string;
	status: string;
	entryDate: string;
	horizonDate: string | null;
	excessPct: number | null;
	exchangeCode: string | null;
	tags: string | null;
	source: string | null;
	title: string | null;
}
const HYP = `select h.id, h.symbol, h.security_id as securityId, h.direction, h.status, h.entry_date as entryDate, h.horizon_date as horizonDate,
	h.excess_pct as excessPct, h.exchange_code as exchangeCode, h.tags, s.name as source, a.title
	from hypotheses h left join articles a on a.id = h.article_id left join sources s on s.id = a.source_id`;
const norm = (s: string) => s.trim().toLowerCase();

export function tagMap(app: Database.Database, market: Database.Database): TagNode[] {
	const nodes = new Map<string, TagNode>();
	// personal tags are one tag whatever the case of their letters: «AI» and «ai» stand together
	const personal = new Map<string, { ids: number[]; name: string; top: number; entries: number }>();
	for (const t of tagCloud(app, market, null)) {
		if (t.grp !== 'personal') {
			nodes.set(`t${t.id}`, { key: `t${t.id}`, name: t.name, grp: t.grp, color: t.color ?? tagColor(t.name, t.grp), system: !!t.system, entries: t.n, hypotheses: 0, n: t.n });
			continue;
		}
		const p = personal.get(norm(t.name)) ?? { ids: [], name: t.name, top: 0, entries: 0 };
		p.ids.push(t.id);
		p.entries += t.n;
		if (t.n > p.top) ((p.top = t.n), (p.name = t.name));
		personal.set(norm(t.name), p);
	}
	const hyps = new Map<string, { name: string; n: number }>();
	for (const h of app.prepare(`select tags from hypotheses where tags is not null and tags <> ''`).all() as { tags: string }[]) {
		for (const k of new Set(parseTags(h.tags).map((x) => x.trim()).filter(Boolean))) {
			const x = hyps.get(norm(k)) ?? { name: k, n: 0 };
			x.n++;
			hyps.set(norm(k), x);
		}
	}
	for (const k of new Set([...personal.keys(), ...hyps.keys()])) {
		const p = personal.get(k);
		const h = hyps.get(k);
		const key = p ? `t${p.ids.sort((a, b) => a - b).join('.')}` : `h:${k}`;
		const name = p?.name ?? h!.name;
		nodes.set(key, { key, name, grp: 'personal', color: tagColor(k, 'personal'), system: false, entries: p?.entries ?? 0, hypotheses: h?.n ?? 0, n: (p?.entries ?? 0) + (h?.n ?? 0) });
	}
	return [...nodes.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

/** The thing a system tag stands for — a share, a sector, a portfolio, a strategy, the model — with the way to it */
export interface TagObject {
	type: 'security' | 'sector' | 'portfolio' | 'strategy' | 'model';
	label: string;
	sub: string | null;
	href: string;
	/** a security: its exchange, for the way to its chart on TradingView */
	exchange?: string | null;
}
export type FeedItem = { type: 'entry'; date: string; entry: EntryView } | { type: 'hypothesis'; date: string; h: Omit<Hyp, 'tags'> & { tags: string[] } };

export function tagFeed(app: Database.Database, market: Database.Database, key: string): { tag: TagNode; objects: TagObject[]; items: FeedItem[] } | null {
	const tag = tagMap(app, market).find((t) => t.key === key) ?? bare(app, key);
	if (!tag) return null;
	const items: FeedItem[] = [];
	const objects: TagObject[] = [];
	const seen = new Set<number>();
	for (const id of /^t[\d.]+$/.test(key) ? key.slice(1).split('.').map(Number) : []) {
		for (const e of listEntries(app, market, { tags: [id], limit: 300 }).items) {
			if (!seen.has(e.id)) items.push({ type: 'entry', date: e.createdAt.slice(0, 10), entry: e });
			seen.add(e.id);
		}
	}

	let hyps: Hyp[] = [];
	if (tag.grp === 'personal') {
		const all = app.prepare(`${HYP} where h.tags is not null and h.tags <> ''`).all() as Hyp[];
		hyps = all.filter((h) => parseTags(h.tags).some((x) => norm(x) === norm(tag.name)));
	} else if (tag.grp === 'stocks' || tag.grp === 'etf' || tag.grp === 'indices') {
		const s = market.prepare('select id, symbol, name_en as name, exchange_code as exchange from ref_securities where symbol = ? order by is_benchmark desc, id limit 1').get(tag.name) as { id: number; symbol: string; name: string | null; exchange: string | null } | undefined;
		if (s) {
			objects.push({ type: 'security', label: s.symbol, sub: s.name, href: `/security/${s.id}`, exchange: s.exchange });
			hyps = app.prepare(`${HYP} where h.security_id = ?`).all(s.id) as Hyp[];
		}
	} else if (tag.grp === 'sectors') {
		const sector = Object.entries(SECTORS).find(([k, v]) => v[0] === tag.name || k === tag.name)?.[0];
		objects.push({ type: 'sector', label: tag.name, sub: null, href: sector ? `/sector?sector=${encodeURIComponent(sector)}` : `/sector?industry=${encodeURIComponent(tag.name)}` });
	} else if (tag.grp === 'portfolios') {
		const p = app.prepare('select id from portfolios where name = ?').get(tag.name) as { id: number } | undefined;
		if (p) objects.push({ type: 'portfolio', label: tag.name, sub: null, href: `/portfolio?p=${p.id}` });
	} else if (tag.grp === 'strategies') objects.push({ type: 'strategy', label: tag.name, sub: null, href: '/strategies' });
	else if (tag.grp === 'candidates') objects.push({ type: 'model', label: tag.name, sub: null, href: '/model' });

	for (const { tags, ...h } of hyps) items.push({ type: 'hypothesis', date: h.entryDate, h: { ...h, tags: parseTags(tags) } });
	items.sort((a, b) => b.date.localeCompare(a.date));
	// the feed's own counts: the map counts an answer in a thread as an entry, the feed shows it inside its thread
	const entries = items.filter((x) => x.type === 'entry').length;
	return { tag: { ...tag, entries, hypotheses: hyps.length, n: entries + hyps.length }, objects, items };
}

/** a diary tag nothing carries now: it is still a place to come to by its address */
function bare(app: Database.Database, key: string): TagNode | null {
	if (!/^t[\d.]+$/.test(key)) return null;
	const t = app.prepare('select id, name, grp, system, color from tags where id = ?').get(Number(key.slice(1).split('.')[0])) as { id: number; name: string; grp: string; system: number; color: string | null } | undefined;
	return t ? { key, name: t.name, grp: t.grp, color: t.color ?? tagColor(t.name, t.grp), system: !!t.system, entries: 0, hypotheses: 0, n: 0 } : null;
}
