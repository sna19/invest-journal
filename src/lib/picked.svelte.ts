/**
 * Owner 27.11.2026: ☆ right in the lists (signals, …) without opening the card. The picked ids are asked once a page
 * and kept here; a tap picks or unpicks at once.
 *
 * 3.12.2026: the picked are kept in named lists too. The lists come with the picked ids; a long press on a star (or
 * «В список…» of a security's menu) opens the one list picker of the app (ListPicker in the layout).
 */
export interface PickList {
	id: number;
	name: string;
	ids: number[];
}
/** `version` grows on every change made here: a screen that shows the picked reloads on it */
export const picked = $state<{ ids: Set<number>; lists: PickList[]; flags: Record<number, string>; flagNames: Record<string, string>; trendWatch: Record<string, 'long' | 'swing'>; loaded: boolean; version: number }>({
	ids: new Set(),
	lists: [],
	// 4.12.2026: the star's colour — a flag of one of six colours, and what each colour means to the owner
	flags: {},
	flagNames: {},
	trendWatch: {},
	loaded: false,
	version: 0
});
let asking: Promise<void> | null = null;

/**
 * The answer of GET /api/shortlist becomes the store — whoever asked for it (the store itself or the «Отмеченные»
 * screen): the ids, the lists, the flags with their names, the watches. All of it or none: a store marked as loaded
 * with a part missing is not asked again, and what is missing never comes (the flags did not show on «Отмеченные»
 * opened first — 4.12.2026).
 */
export function adoptPicked(j: { items?: { id: number; flag?: string | null }[]; lists?: PickList[]; flagNames?: Record<string, string>; trendWatch?: Record<string, 'long' | 'swing'> }) {
	const items = j.items ?? [];
	picked.ids = new Set(items.map((x) => x.id));
	picked.lists = j.lists ?? [];
	picked.flags = Object.fromEntries(items.filter((x) => x.flag).map((x) => [x.id, x.flag!]));
	picked.flagNames = j.flagNames ?? {};
	picked.trendWatch = j.trendWatch ?? {};
	picked.loaded = true;
}

export function wantPicked(again = false) {
	if ((picked.loaded && !again) || asking) return;
	asking = fetch('/api/shortlist')
		.then((r) => (r.ok ? r.json() : null))
		.then((j) => j && adoptPicked(j))
		.catch(() => {})
		.finally(() => (asking = null));
}

export async function setPicked(id: number, on: boolean, origin: string) {
	const next = new Set(picked.ids);
	if (on) next.add(id);
	else next.delete(id);
	picked.ids = next;
	// an unpicked security leaves its lists, and its flag goes with the star
	if (!on) {
		picked.lists = picked.lists.map((l) => (l.ids.includes(id) ? { ...l, ids: l.ids.filter((x) => x !== id) } : l));
		if (picked.flags[id]) picked.flags = Object.fromEntries(Object.entries(picked.flags).filter(([k]) => Number(k) !== id));
	}
	await fetch('/api/shortlist', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ securityId: id, on, origin }) }).catch(() => null);
	picked.version++;
}

// ── the lists ────────────────────────────────────────────────────────────────────────────────────────────
async function call(method: string, body: Record<string, unknown> | null, query = ''): Promise<string | null> {
	const r = await fetch(`/api/shortlist/lists${query}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
	const j = await r?.json().catch(() => null);
	if (!r?.ok) return (j?.message as string) || 'Не получилось';
	picked.lists = j.lists ?? picked.lists;
	picked.version++;
	return null;
}
/** every call answers with an error text, or null when done */
export async function createList(name: string, ids: number[] = []) {
	const e = await call('POST', { name, ids });
	if (!e && ids.length) picked.ids = new Set([...picked.ids, ...ids]);
	return e;
}
export const renameList = (id: number, name: string) => call('PUT', { id, name });
export const deleteList = (id: number) => call('DELETE', null, `?id=${id}`);
export async function setInList(listId: number, ids: number[], on: boolean) {
	const e = await call('PUT', on ? { id: listId, add: ids } : { id: listId, remove: ids });
	if (!e && on) picked.ids = new Set([...picked.ids, ...ids]);
	return e;
}

/** the list picker: which securities are being put on lists now */
export const listPicker = $state<{ open: boolean; ids: number[]; label: string }>({ open: false, ids: [], label: '' });
export function openListPicker(ids: number[], label: string) {
	if (!ids.length) return;
	wantPicked();
	listPicker.ids = ids;
	listPicker.label = label;
	listPicker.open = true;
}

// ── flags ────────────────────────────────────────────────────────────────────────────────────────────────
/** a flag of that colour for each of the securities (each becomes picked); null — a plain star */
export async function setFlag(ids: number[], flag: string | null) {
	const next = { ...picked.flags };
	for (const id of ids) {
		if (flag) next[id] = flag;
		else delete next[id];
	}
	picked.flags = next;
	picked.ids = new Set([...picked.ids, ...ids]);
	for (const id of ids) await fetch('/api/shortlist', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ securityId: id, flag }) }).catch(() => null);
	picked.version++;
}
/** the trend watched for a flag («flag:green») or a list («list:3»): 'long' | 'swing' | null — not watched */
export async function setTrendWatch(key: string, trend: 'long' | 'swing' | null) {
	const r = await fetch('/api/shortlist', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ watch: key, trend }) }).catch(() => null);
	const j = await r?.json().catch(() => null);
	if (r?.ok) ((picked.trendWatch = j.trendWatch ?? {}), picked.version++);
	return r?.ok ?? false;
}
export async function nameFlag(flag: string, name: string) {
	const r = await fetch('/api/shortlist', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ flag, name }) }).catch(() => null);
	const j = await r?.json().catch(() => null);
	if (r?.ok) ((picked.flagNames = j.flagNames ?? {}), picked.version++);
	return r?.ok ?? false;
}

/**
 * A tap on a security's star, the same everywhere: an unpicked one is picked; a picked one opens the choice — a flag
 * of a colour, a list, or the mark taken off — so a single tap never throws away a flag and the lists by accident.
 */
export function tapStar(id: number, symbol: string, origin: string) {
	if (picked.ids.has(id)) openListPicker([id], symbol);
	else void setPicked(id, true, origin);
}

