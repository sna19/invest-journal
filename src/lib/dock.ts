/**
 * The dock of securities (owner 5.12.2026: «при нажатии на акцию из любого экрана — чтобы она открылась как таб; до
 * пяти табов; табы держатся независимо от путешествия в приложении; и это только акции»). The rules of what stands
 * in it, apart from the screen: a card opened becomes a tab; the sixth takes the place of the one opened longest
 * ago among those not pinned; a pinned tab stays until it is closed.
 */
export const DOCK_MAX = 5;
/** one place always stays free of pins: a card opened next has where to stand */
export const DOCK_PINS = DOCK_MAX - 1;

export interface DockTab {
	id: number;
	symbol: string;
	pinned: boolean;
	/** when it was opened last: the oldest of the unpinned goes first */
	at: number;
}

const clean = (v: unknown): DockTab[] =>
	(Array.isArray(v) ? v : [])
		.filter((x): x is DockTab => !!x && Number.isInteger(x.id) && x.id > 0 && typeof x.symbol === 'string')
		.map((x) => ({ id: x.id, symbol: x.symbol.slice(0, 20), pinned: !!x.pinned, at: Number(x.at) || 0 }));

/** what was kept on the device, whatever it holds: at most five, no id twice, pins within their limit */
export function readTabs(raw: unknown): DockTab[] {
	const seen = new Set<number>();
	let pins = 0;
	return clean(raw)
		.filter((x) => !seen.has(x.id) && seen.add(x.id))
		.slice(0, DOCK_MAX)
		.map((x) => ({ ...x, pinned: x.pinned && ++pins <= DOCK_PINS }));
}

/** A card was opened: its tab is touched, or added — in the place of the oldest unpinned one when the dock is full */
export function openTab(tabs: DockTab[], t: { id: number; symbol: string }, now: number): DockTab[] {
	const have = tabs.find((x) => x.id === t.id);
	if (have) return tabs.map((x) => (x.id === t.id ? { ...x, symbol: t.symbol, at: now } : x));
	const next = [...tabs];
	if (next.length >= DOCK_MAX) {
		const old = next.filter((x) => !x.pinned).sort((a, b) => a.at - b.at)[0];
		// the pins never fill the dock, so there is always one to give its place
		if (!old) return tabs;
		// the new tab stands where the old one stood: the others do not move under the finger
		return next.map((x) => (x.id === old.id ? { id: t.id, symbol: t.symbol, pinned: false, at: now } : x));
	}
	return [...next, { id: t.id, symbol: t.symbol, pinned: false, at: now }];
}

export const closeTab = (tabs: DockTab[], id: number) => tabs.filter((x) => x.id !== id);
export const closeOthers = (tabs: DockTab[], id: number) => tabs.filter((x) => x.id === id || x.pinned);
/** pinned or not; a pin over the limit is refused (the list comes back as it was) */
export function pinTab(tabs: DockTab[], id: number): DockTab[] {
	const t = tabs.find((x) => x.id === id);
	if (!t) return tabs;
	if (!t.pinned && tabs.filter((x) => x.pinned).length >= DOCK_PINS) return tabs;
	return tabs.map((x) => (x.id === id ? { ...x, pinned: !x.pinned } : x));
}
