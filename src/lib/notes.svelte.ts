/**
 * The owner's own notes about securities, where he looks at lists of them (4.12.2026: «находясь в списках бумаг —
 * любых — я хочу быстро увидеть то, что я о ней писал в своём дневнике»). How many threads he has about each
 * security is asked for in batches, the way the quant dots are: a row asks for its id, the ids of a tick go out in
 * one request.
 */
export const notes = $state<{ counts: Record<number, number> }>({ counts: {} });
const asked = new Set<number>();
let queue: number[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

async function flush() {
	const ids = queue;
	queue = [];
	const r = await fetch(`/api/journal?counts=${ids.join(',')}`).catch(() => null);
	const j = r?.ok ? await r.json() : null;
	const next = { ...notes.counts };
	for (const id of ids) next[id] = j?.counts?.[id] ?? 0;
	notes.counts = next;
}

export function wantNotes(id: number) {
	if (asked.has(id)) return;
	asked.add(id);
	queue.push(id);
	clearTimeout(timer);
	timer = setTimeout(flush, 60);
}

/** an entry was written or put away: the counts are read again when next asked for */
export function forgetNotes() {
	const ids = [...asked];
	asked.clear();
	for (const id of ids) wantNotes(id);
}
