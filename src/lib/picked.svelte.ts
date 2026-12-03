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
export const picked = $state<{ ids: Set<number>; lists: PickList[]; loaded: boolean; version: number }>({ ids: new Set(), lists: [], loaded: false, version: 0 });
let asking: Promise<void> | null = null;

export function wantPicked(again = false) {
	if ((picked.loaded && !again) || asking) return;
	asking = fetch('/api/shortlist')
		.then((r) => (r.ok ? r.json() : null))
		.then((j) => {
			if (!j) return;
			picked.ids = new Set(((j.items ?? []) as { id: number }[]).map((x) => x.id));
			picked.lists = j.lists ?? [];
			picked.loaded = true;
		})
		.catch(() => {})
		.finally(() => (asking = null));
}

export async function setPicked(id: number, on: boolean, origin: string) {
	const next = new Set(picked.ids);
	if (on) next.add(id);
	else next.delete(id);
	picked.ids = next;
	// an unpicked security leaves its lists
	if (!on) picked.lists = picked.lists.map((l) => (l.ids.includes(id) ? { ...l, ids: l.ids.filter((x) => x !== id) } : l));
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
