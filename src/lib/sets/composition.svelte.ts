/**
 * What a set shows (4.12.2026, after the owner's «стоп, мы облажались: у нас уже есть „Наборы и графики“ — там
 * целый мир функций»): one composition for every view of a set. A set is its own securities (`base` — the picked,
 * a saved set's; none for the working set), the securities added to it here (`extra`), the ones taken off
 * (`hidden`) and the portfolios joined to it (`portsOn`). The map of ties, the chart and the other views of the same
 * set read and write the same record on the device, so what is added in one is there in the others.
 *
 * `storeKey` null — nothing is kept (a set shown once).
 */
export interface Composition {
	portsOn: number[];
	extra: number[];
	hidden: number[];
}

const KEY = (k: string) => `setmap:${k}`;
const nums = (v: unknown): number[] => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : []);

export function readComposition(storeKey: string | null): Composition {
	const empty = { portsOn: [], extra: [], hidden: [] };
	if (!storeKey || typeof localStorage === 'undefined') return empty;
	try {
		const v = JSON.parse(localStorage.getItem(KEY(storeKey)) ?? '{}');
		return { portsOn: nums(v.portsOn), extra: nums(v.extra), hidden: nums(v.hidden) };
	} catch {
		return empty;
	}
}

export function writeComposition(storeKey: string | null, c: Composition) {
	if (!storeKey) return;
	try {
		localStorage.setItem(KEY(storeKey), JSON.stringify({ portsOn: c.portsOn, extra: c.extra, hidden: c.hidden }));
	} catch {
		/* private mode */
	}
}

/** The composition of one set as a view keeps it: read at once, written with every change */
export function createComposition(storeKey: () => string | null, base: () => number[]) {
	const c = $state<Composition>({ portsOn: [], extra: [], hidden: [] });
	const save = () => writeComposition(storeKey(), c);
	return {
		get portsOn() {
			return c.portsOn;
		},
		get extra() {
			return c.extra;
		},
		get hidden() {
			return c.hidden;
		},
		/** the set's securities now: its own and the added, without the ones taken off */
		get ids() {
			return [...new Set([...base(), ...c.extra])].filter((x) => !c.hidden.includes(x));
		},
		load() {
			Object.assign(c, readComposition(storeKey()));
		},
		togglePort(id: number) {
			c.portsOn = c.portsOn.includes(id) ? c.portsOn.filter((x) => x !== id) : [...c.portsOn, id];
			save();
		},
		add(id: number) {
			c.hidden = c.hidden.filter((x) => x !== id);
			if (!base().includes(id) && !c.extra.includes(id)) c.extra = [...c.extra, id];
			save();
		},
		/** an added security goes; one of the set's own is only hidden — it can come back */
		take(id: number) {
			if (c.extra.includes(id)) c.extra = c.extra.filter((x) => x !== id);
			else c.hidden = [...c.hidden, id];
			save();
		},
		restore() {
			c.hidden = [];
			save();
		},
		clear() {
			c.portsOn = [];
			c.extra = [];
			c.hidden = base();
			save();
		}
	};
}

// ── the working set: the one a security is sent to from any list ─────────────────────────────────────────────
export const WORK = 'work';

/** One more security into the working set as it stands */
export function addToWork(id: number) {
	const c = readComposition(WORK);
	writeComposition(WORK, { ...c, extra: c.extra.includes(id) ? c.extra : [...c.extra, id], hidden: c.hidden.filter((x) => x !== id) });
}
/** A new working set of exactly these */
export function setWork(ids: number[], ports: number[] = []) {
	writeComposition(WORK, { extra: [...new Set(ids)], portsOn: [...new Set(ports)], hidden: [] });
}
/**
 * What was built on the two screens of 4.12.2026 that this set replaces («Что если?» and «График») comes along once:
 * nothing the owner collected there is lost.
 */
export function adoptOldWork() {
	try {
		if (localStorage.getItem(KEY(WORK))) return;
		const map = readComposition('whatif');
		const chart = JSON.parse(localStorage.getItem('chart:free') ?? '{}');
		const extra = [...new Set([...map.extra, ...nums(chart.ids)])];
		const portsOn = [...new Set([...map.portsOn, ...nums(chart.ports)])];
		if (extra.length || portsOn.length) writeComposition(WORK, { extra, portsOn, hidden: [] });
		localStorage.removeItem(KEY('whatif'));
		localStorage.removeItem('chart:free');
	} catch {
		/* private mode */
	}
}
