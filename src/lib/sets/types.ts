/** a security of a set at a glance (the picked ones, a saved set) */
export interface SetItem {
	id: number;
	symbol: string;
	name: string;
	exchange: string;
	unit: string;
	origin: string | null;
	addedAt: string | null;
	price: number | null;
	dayPct: number | null;
	m1: number | null;
	m3: number | null;
	y1: number | null;
	sector: string | null;
	capUsd: number | null;
	/** the picked list: the flag's colour, the day it was raised and what the price has done since, % */
	flag?: string | null;
	flagAt?: string | null;
	sinceFlagPct?: number | null;
	/** the picked list: where the trend stands for what is watched by its flag or list (lib/trend.ts) */
	trend?: { speed: import('../trend.js').TrendSpeed; state: import('../trend.js').TrendView['state']; gapPct: number } | null;
	/** the picked list: what the security can be found by (lib/server/pickedFacets.ts) */
	facets?: import('../server/pickedFacets.js').Facets;
}
