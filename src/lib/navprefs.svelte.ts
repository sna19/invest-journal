import { BAR_DEFAULT, BAR_MAX, NAV_ITEMS } from './more.js';

/**
 * The bar at the bottom is the owner's own (3.12.2026: «сделаем нижнюю панель кастомизируемой в настройках — что
 * показывать и в каком порядке… если я могу этим управлять, то найду для себя золотую середину»): up to four
 * screens in his order, «Ещё» always last. Kept on the device — a phone and a desk may want different bars.
 */
export const nav = $state<{ bar: string[] }>({ bar: [...BAR_DEFAULT] });
const KEY = 'nav-bar';

export const cleanBar = (list: unknown): string[] => {
	const known = new Set(NAV_ITEMS.map((x) => x.href));
	const out = [...new Set((Array.isArray(list) ? list : []).filter((x): x is string => typeof x === 'string' && known.has(x)))].slice(0, BAR_MAX);
	return out.length ? out : [...BAR_DEFAULT];
};
export function loadNav() {
	try {
		const raw = localStorage.getItem(KEY);
		if (raw) nav.bar = cleanBar(JSON.parse(raw));
	} catch {
		/* private mode: the usual bar */
	}
}
export function setBar(list: string[]) {
	nav.bar = cleanBar(list);
	try {
		localStorage.setItem(KEY, JSON.stringify(nav.bar));
	} catch {
		/* private mode */
	}
}
