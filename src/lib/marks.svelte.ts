import type { MarkDef, SecurityMark } from './marks.js';

/**
 * Marks on the client: one request gives every mark and the securities they stand next to; kept for the page's
 * life and asked again when older than half a minute (a purchase or a new hypothesis changes them).
 */
export const marks = $state<{ defs: Record<string, MarkDef>; list: MarkDef[]; bySecurity: Record<number, SecurityMark[]>; ready: boolean }>({ defs: {}, list: [], bySecurity: {}, ready: false });
let at = 0;
let loading: Promise<void> | null = null;

export function loadMarks(force = false): Promise<void> {
	if (!force && Date.now() - at < 30_000) return Promise.resolve();
	if (loading) return loading;
	loading = fetch('/api/marks')
		.then((r) => (r.ok ? r.json() : null))
		.then((j) => {
			if (!j) return;
			marks.list = j.defs;
			marks.defs = Object.fromEntries((j.defs as MarkDef[]).map((d) => [d.key, d]));
			marks.bySecurity = j.bySecurity;
			marks.ready = true;
			at = Date.now();
		})
		.catch(() => {})
		.finally(() => (loading = null));
	return loading;
}

/** The sign of a signal's kind: «recommendation» → its system mark */
const SIGNAL: Record<string, string> = { recommendation: 'system:2', target: 'system:3', opinion: 'system:4', news: 'system:5' };
export const signalMark = (signalType: string): MarkDef | undefined => marks.defs[SIGNAL[signalType]];

// ── what a security is by itself (a high dividend yield): asked for the ids of a screen in one request
export const traits = $state<Record<number, { dy: number }>>({});
let queue = new Set<number>();
let timer: ReturnType<typeof setTimeout> | null = null;
const asked = new Set<number>();

export function wantTraits(id: number) {
	if (asked.has(id)) return;
	asked.add(id);
	queue.add(id);
	if (timer) return;
	timer = setTimeout(async () => {
		const ids = [...queue];
		queue = new Set();
		timer = null;
		for (let i = 0; i < ids.length; i += 200) {
			const j = await fetch(`/api/marks/traits?ids=${ids.slice(i, i + 200).join(',')}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
			if (j) Object.assign(traits, j.items);
		}
	}, 40);
}
export const DIVIDEND = 'system:6';
