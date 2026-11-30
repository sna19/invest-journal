import type Database from 'better-sqlite3';
import { contributions, groupStats, PERIODS, valueAt, weights, type GroupStats, type Member, type PeriodKey } from '../groups.js';
import { parseTags } from '../hypothesis.js';
import { InputError } from './journal.js';

/** Groups of hypotheses (30.11.2026): folders with a common result. The arithmetic is in lib/groups.ts. */
export interface Group extends GroupStats {
	id: number;
	name: string;
	note: string | null;
	auto: boolean;
}

interface MemberRow extends Member {
	groupId: number;
	direction: string;
	securityId: number;
	benchmarkId: number;
	entryPriceDate: string | null;
	/** the day the result is counted at: the last price of an open one, the exit of a closed one */
	end: string | null;
}

const MEMBERS = `select id, group_id as groupId, symbol, status, mode, currency, amount, direction, security_id as securityId,
	benchmark_id as benchmarkId, entry_price_date as entryPriceDate,
	case when status = 'open' then last_date else exit_date end as end,
	case when status = 'open' then current_return_pct else return_pct end as r,
	case when status = 'open' then current_benchmark_return_pct else benchmark_return_pct end as rb,
	case when status = 'open' then current_excess_pct else excess_pct end as x
	from hypotheses where group_id is not null and status <> 'cancelled'`;

/** Every group with its result over all its members, whatever the list's filter shows; the newest first */
export function listGroups(app: Database.Database): Group[] {
	const members = app.prepare(MEMBERS).all() as MemberRow[];
	const by = new Map<number, MemberRow[]>();
	for (const m of members) by.set(m.groupId, [...(by.get(m.groupId) ?? []), m]);
	const rows = app.prepare('select id, name, note, auto_key as autoKey from hypothesis_groups order by sort_order, id desc').all() as { id: number; name: string; note: string | null; autoKey: string | null }[];
	return rows.map((g) => ({ id: g.id, name: g.name, note: g.note, auto: g.autoKey !== null, ...groupStats(by.get(g.id) ?? []) }));
}

function nameOf(v: unknown): string {
	const s = typeof v === 'string' ? v.trim() : '';
	if (!s) throw new InputError({ form: 'Назовите группу' });
	if (s.length > 80) throw new InputError({ form: 'Название не длиннее 80 знаков' });
	return s;
}

function idsOf(v: unknown): number[] {
	if (!Array.isArray(v)) return [];
	return [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}

/** null — out of any group. Cancelled hypotheses are not moved: they are input errors, not members. */
export function assign(app: Database.Database, groupId: number | null, hypothesisIds: unknown): number {
	const ids = idsOf(hypothesisIds);
	if (groupId !== null && !app.prepare('select 1 from hypothesis_groups where id = ?').get(groupId)) throw new InputError({ form: 'Такой группы нет' });
	if (!ids.length) return 0;
	return app.prepare(`update hypotheses set group_id = ? where status <> 'cancelled' and id in (${ids.map(() => '?').join(',')})`).run(groupId, ...ids).changes;
}

export function createGroup(app: Database.Database, input: { name?: unknown; hypothesisIds?: unknown }): number {
	const name = nameOf(input.name);
	return app.transaction(() => {
		const id = Number(app.prepare('insert into hypothesis_groups (name) values (?)').run(name).lastInsertRowid);
		assign(app, id, input.hypothesisIds);
		return id;
	})();
}

export function updateGroup(app: Database.Database, id: number, patch: { name?: unknown; note?: unknown }): boolean {
	if (!app.prepare('select 1 from hypothesis_groups where id = ?').get(id)) return false;
	if (patch.name !== undefined) app.prepare('update hypothesis_groups set name = ? where id = ?').run(nameOf(patch.name), id);
	if (patch.note !== undefined) {
		const note = typeof patch.note === 'string' ? patch.note.trim().slice(0, 2000) : '';
		app.prepare('update hypothesis_groups set note = ? where id = ?').run(note || null, id);
	}
	return true;
}

/** The group goes, its hypotheses stay — back in the common list */
export function deleteGroup(app: Database.Database, id: number): boolean {
	return app.transaction(() => {
		app.prepare('update hypotheses set group_id = null where group_id = ?').run(id);
		return app.prepare('delete from hypothesis_groups where id = ?').run(id).changes > 0;
	})();
}

/** A model's group for its period: found by the key or made (the key is the tags the model gives its hypotheses) */
export function autoGroup(app: Database.Database, tags: string): number {
	const key = parseTags(tags).join(', ');
	const have = app.prepare('select id from hypothesis_groups where auto_key = ?').get(key) as { id: number } | undefined;
	if (have) return have.id;
	return Number(app.prepare('insert into hypothesis_groups (name, auto_key) values (?, ?)').run(autoName(key), key).lastInsertRowid);
}

/** «модель a, 2027-q1» → «Модель A · 2027-Q1» */
export function autoName(key: string): string {
	const s = key
		.replace(/^(модель(?: сырьё)?|страновой моментум) ([a-z])\b/, (_, what, v) => `${what} ${v.toUpperCase()}`)
		.replace(/(\d{4})-q(\d)/, '$1-Q$2')
		.replace(', ', ' · ');
	return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The groups the migration made of the models' earlier hypotheses carry their key as a name: name them */
export function nameAutoGroups(app: Database.Database): void {
	const rows = app.prepare('select id, auto_key as k from hypothesis_groups where auto_key is not null and name = auto_key').all() as { id: number; k: string }[];
	for (const r of rows) app.prepare('update hypothesis_groups set name = ? where id = ?').run(autoName(r.k), r.id);
}

export interface PeriodResult {
	key: PeriodKey;
	r: number;
	x: number;
}

const round = (v: number) => Math.round(v * 100) / 100;
const dayBefore = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') - n * 86400000).toISOString().slice(0, 10);

/**
 * The group over the last day, week, month…: the weighted value of the members now against the same value on the
 * earlier day. A member bought after that day stands there as its money (1), one closed before it — as its final
 * result. A period shows only when the group has lived that long, and only while something in it is open.
 */
export function groupPeriods(market: Database.Database, members: MemberRow[]): { asOf: string | null; periods: PeriodResult[] } {
	const { w } = weights(members);
	const c = members.filter((m) => w.has(m.id) && m.entryPriceDate && m.end);
	const open = c.filter((m) => m.status === 'open');
	if (!open.length) return { asOf: null, periods: [] };
	const asOf = open.map((m) => m.end!).sort().at(-1)!;
	const first = c.map((m) => m.entryPriceDate!).sort()[0];
	const price = market.prepare('select adj_close as p from market_prices_adjusted where security_id = ? and date <= ? order by date desc limit 1');
	const at = (sec: number, d: string) => (price.get(sec, d) as { p: number } | undefined)?.p ?? null;
	const secs = [...new Set(open.map((m) => m.securityId))];
	const prev = (market.prepare(`select max(date) as d from market_prices_daily where date < ? and security_id in (${secs.map(() => '?').join(',')})`).get(asOf, ...secs) as { d: string | null }).d;
	const now = { v: c.reduce((s, m) => s + w.get(m.id)! * (1 + m.r! / 100), 0), b: c.reduce((s, m) => s + w.get(m.id)! * (1 + m.rb! / 100), 0) };
	const periods: PeriodResult[] = [];
	for (const p of PERIODS) {
		const t0 = p.key === 'day' ? prev : dayBefore(asOf, p.days);
		if (!t0 || t0 < first) continue;
		let v = 0;
		let b = 0;
		let ok = true;
		for (const m of c) {
			const wi = w.get(m.id)!;
			if (m.entryPriceDate! > t0) {
				v += wi;
				b += wi;
			} else if (m.end! <= t0) {
				v += wi * (1 + m.r! / 100);
				b += wi * (1 + m.rb! / 100);
			} else {
				const [s0, s1, b0, b1] = [at(m.securityId, t0), at(m.securityId, m.end!), at(m.benchmarkId, t0), at(m.benchmarkId, m.end!)];
				if (!s0 || !s1 || !b0 || !b1) {
					ok = false;
					break;
				}
				v += wi * valueAt(m.direction, m.r!, s0 / s1);
				b += wi * valueAt(m.direction, m.rb!, b0 / b1);
			}
		}
		if (!ok || v <= 0 || b <= 0) continue;
		const r = (now.v / v - 1) * 100;
		periods.push({ key: p.key, r: round(r), x: round(r - (now.b / b - 1) * 100) });
	}
	return { asOf, periods };
}

/** One group opened: the periods and who made the result */
export function groupDetail(app: Database.Database, market: Database.Database, id: number) {
	const g = listGroups(app).find((x) => x.id === id);
	if (!g) return null;
	const members = app.prepare(`${MEMBERS} and group_id = ?`).all(id) as MemberRow[];
	return { ...g, ...groupPeriods(market, members), parts: contributions(members) };
}
