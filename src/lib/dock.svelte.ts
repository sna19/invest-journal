import { closeOthers, closeTab, openTab, pinTab, readTabs, type DockTab } from './dock.js';

/**
 * The dock on this device: the tabs, kept between launches; what each shows beside its ticker (the day's change, a
 * signal waiting) comes from the server when the tabs change and now and then.
 */
const KEY = 'dock-tabs';
export const dock = $state<{ tabs: DockTab[]; loaded: boolean; info: Record<number, { dayPct: number | null; signal: boolean }> }>({ tabs: [], loaded: false, info: {} });

function keep() {
	try {
		localStorage.setItem(KEY, JSON.stringify(dock.tabs));
	} catch {
		/* private mode */
	}
}
export function loadDock() {
	if (dock.loaded || typeof localStorage === 'undefined') return;
	try {
		const raw = localStorage.getItem(KEY);
		// the first time: what the «недавние» strip remembered becomes the first tabs
		const recent = raw === null ? (JSON.parse(localStorage.getItem('recent-cards') ?? '[]') as { id: number; symbol: string }[]) : null;
		dock.tabs = recent ? readTabs(recent.slice(0, 5).map((x, i) => ({ ...x, pinned: false, at: Date.now() - i }))) : readTabs(JSON.parse(raw!));
		if (recent) keep();
	} catch {
		dock.tabs = [];
	}
	dock.loaded = true;
}
const set = (next: DockTab[]) => ((dock.tabs = next), keep());
/** a card was opened */
export const dockOpen = (t: { id: number; symbol: string }) => (loadDock(), set(openTab(dock.tabs, t, Date.now())));
export const dockClose = (id: number) => set(closeTab(dock.tabs, id));
export const dockCloseOthers = (id: number) => set(closeOthers(dock.tabs, id));
/** false — the pins are at their limit */
export function dockPin(id: number) {
	const next = pinTab(dock.tabs, id);
	if (next === dock.tabs) return false;
	set(next);
	return true;
}

let asked = 0;
/** the day's change and the signals of the tabs: asked when the tabs change, and not more often than once a minute otherwise */
export async function refreshDock(force = false) {
	const ids = dock.tabs.map((x) => x.id);
	if (!ids.length || (!force && Date.now() - asked < 60_000)) return;
	asked = Date.now();
	const r = await fetch(`/api/dock?ids=${ids.join(',')}`).catch(() => null);
	if (r?.ok) dock.info = (await r.json()).info ?? {};
}
