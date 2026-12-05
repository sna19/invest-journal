import { describe, expect, it } from 'vitest';
import { closeOthers, closeTab, DOCK_MAX, openTab, pinTab, readTabs, type DockTab } from './dock.js';

const ids = (t: DockTab[]) => t.map((x) => x.id);
const fill = (n: number) => Array.from({ length: n }, (_, i) => i + 1).reduce((t, id) => openTab(t, { id, symbol: `S${id}` }, id), [] as DockTab[]);

describe('the dock of securities', () => {
	it('a card opened becomes a tab; opened again it keeps its place', () => {
		let t = fill(3);
		expect(ids(t)).toEqual([1, 2, 3]);
		t = openTab(t, { id: 1, symbol: 'S1x' }, 10);
		expect(t.map((x) => [x.id, x.symbol, x.at])).toEqual([[1, 'S1x', 10], [2, 'S2', 2], [3, 'S3', 3]]);
	});

	it('the sixth takes the place of the one opened longest ago among the unpinned', () => {
		let t = fill(DOCK_MAX);
		// 1 was looked at again; 2 is pinned: the oldest free one is 3
		t = openTab(t, { id: 1, symbol: 'S1' }, 20);
		t = pinTab(t, 2);
		t = openTab(t, { id: 9, symbol: 'S9' }, 30);
		expect(ids(t)).toEqual([1, 2, 9, 4, 5]);
		expect(t.find((x) => x.id === 2)!.pinned).toBe(true);
	});

	it('pins never fill the dock: the fifth pin is refused, and a new card always finds a place', () => {
		let t = fill(DOCK_MAX);
		for (const id of [1, 2, 3, 4]) t = pinTab(t, id);
		expect(t.filter((x) => x.pinned)).toHaveLength(4);
		expect(pinTab(t, 5)).toBe(t);
		expect(ids(openTab(t, { id: 9, symbol: 'S9' }, 40))).toEqual([1, 2, 3, 4, 9]);
		// unpinned again by the same tap
		expect(pinTab(t, 1).find((x) => x.id === 1)!.pinned).toBe(false);
	});

	it('closing one, closing the others (the pinned stay)', () => {
		let t = pinTab(fill(4), 2);
		expect(ids(closeTab(t, 3))).toEqual([1, 2, 4]);
		expect(ids(closeOthers(t, 4))).toEqual([2, 4]);
	});

	it('what the device kept is read with care', () => {
		expect(readTabs(null)).toEqual([]);
		expect(readTabs('x')).toEqual([]);
		const raw = [{ id: 1, symbol: 'A', pinned: true, at: 1 }, { id: 1, symbol: 'A2' }, { id: 'x' }, ...[2, 3, 4, 5, 6].map((id) => ({ id, symbol: `S${id}`, pinned: true, at: id }))];
		const t = readTabs(raw);
		expect(ids(t)).toEqual([1, 2, 3, 4, 5]);
		expect(t.map((x) => x.pinned)).toEqual([true, true, true, true, false]);
	});
});
