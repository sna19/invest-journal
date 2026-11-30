/**
 * Groups of hypotheses (30.11.2026) — the arithmetic, apart from the database. A group's result is the weighted
 * sum of its members' results: by the sums put in when every member has one in one currency, equally otherwise.
 * The main number is the excess over the benchmark, as everywhere in the journal.
 */
export interface Member {
	id: number;
	symbol: string;
	status: string;
	mode: string;
	currency: string;
	amount: number | null;
	/** the result to show: final when closed, current when open; null — no price yet */
	r: number | null;
	rb: number | null;
	x: number | null;
}

export interface GroupStats {
	/** members that are not cancelled */
	n: number;
	open: number;
	/** members with a result — the ones the numbers are made of */
	counted: number;
	/** of the counted, ahead of their benchmark */
	ahead: number;
	r: number | null;
	rb: number | null;
	x: number | null;
	weighting: 'amount' | 'equal';
	/** simulation and real money in one group: the total mixes them */
	mixed: boolean;
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Weights of the counted members, summing to 1 */
export function weights(members: Member[]): { weighting: 'amount' | 'equal'; w: Map<number, number> } {
	const c = members.filter((m) => m.x !== null && m.r !== null && m.rb !== null);
	const byAmount = c.length > 0 && c.every((m) => (m.amount ?? 0) > 0) && new Set(c.map((m) => m.currency)).size === 1;
	const total = byAmount ? c.reduce((s, m) => s + m.amount!, 0) : c.length;
	return { weighting: byAmount ? 'amount' : 'equal', w: new Map(c.map((m) => [m.id, (byAmount ? m.amount! : 1) / total])) };
}

export function groupStats(members: Member[]): GroupStats {
	const { weighting, w } = weights(members);
	const c = members.filter((m) => w.has(m.id));
	const sum = (f: (m: Member) => number) => (c.length ? round(c.reduce((s, m) => s + w.get(m.id)! * f(m), 0)) : null);
	return {
		n: members.length,
		open: members.filter((m) => m.status === 'open').length,
		counted: c.length,
		ahead: c.filter((m) => m.x! > 0).length,
		r: sum((m) => m.r!),
		rb: sum((m) => m.rb!),
		x: sum((m) => m.x!),
		weighting,
		mixed: new Set(members.map((m) => m.mode)).size > 1
	};
}

/** Each counted member's part in the group's excess, in percentage points, the largest first by size */
export function contributions(members: Member[]): { id: number; symbol: string; weight: number; x: number; part: number }[] {
	const { w } = weights(members);
	return members
		.filter((m) => w.has(m.id))
		.map((m) => ({ id: m.id, symbol: m.symbol, weight: round(w.get(m.id)! * 100), x: m.x!, part: round(w.get(m.id)! * m.x!) }))
		.sort((a, b) => Math.abs(b.part) - Math.abs(a.part));
}

/**
 * A member's value at an earlier day, its entry being 1: `ratio` — the price of that day over the price its
 * result is counted at. Before the entry the money is not in yet (1); a short gains what the price loses.
 */
export function valueAt(direction: string, rNow: number, ratio: number): number {
	return direction === 'short' ? 2 - (1 - rNow / 100) * ratio : (1 + rNow / 100) * ratio;
}

export const PERIODS = [
	{ key: 'day', days: 1 },
	{ key: 'week', days: 7 },
	{ key: 'month', days: 30 },
	{ key: 'm3', days: 91 },
	{ key: 'm6', days: 182 },
	{ key: 'year', days: 365 }
] as const;
export type PeriodKey = (typeof PERIODS)[number]['key'];
