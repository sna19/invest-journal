import type Database from 'better-sqlite3';
import { isFlag } from '../flags.js';
import { isTrendSpeed, type TrendSpeed } from '../trend.js';
import { InputError } from './journal.js';

/**
 * Lists of the picked (owner 3.12.2026): named parts of «Отмеченные». A security put on a list is picked by that;
 * an unpicked one leaves every list. A list is where a hypothesis or a diary entry about several securities starts.
 */
export interface PickList {
	id: number;
	name: string;
	/** the securities of the list, the newest first */
	ids: number[];
}

function nameOf(v: unknown): string {
	const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
	if (!s) throw new InputError({ form: 'Назови список' });
	if (s.length > 60) throw new InputError({ form: 'Название списка — до 60 знаков' });
	return s;
}
const idsOf = (v: unknown): number[] => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : []);

export function listPickLists(app: Database.Database): PickList[] {
	const rows = app.prepare('select id, name from pick_lists order by sort_order, id').all() as { id: number; name: string }[];
	const items = app.prepare('select list_id as l, security_id as s from pick_list_items order by added_at desc, security_id').all() as { l: number; s: number }[];
	return rows.map((r) => ({ ...r, ids: items.filter((x) => x.l === r.id).map((x) => x.s) }));
}

function exists(app: Database.Database, id: number) {
	if (!app.prepare('select 1 from pick_lists where id = ?').get(id)) throw new InputError({ form: 'Списка нет' });
}
function free(app: Database.Database, name: string, but = 0) {
	// compared here, not in SQL: SQLite's lower() knows only Latin letters
	const low = name.toLocaleLowerCase();
	if ((app.prepare('select name from pick_lists where id <> ?').all(but) as { name: string }[]).some((x) => x.name.toLocaleLowerCase() === low)) throw new InputError({ form: 'Список с таким именем уже есть' });
}

/** a new list, at once with securities when given */
export function createPickList(app: Database.Database, name: unknown, ids: unknown = []): number {
	const n = nameOf(name);
	free(app, n);
	const order = (app.prepare('select coalesce(max(sort_order), 0) as n from pick_lists').get() as { n: number }).n + 1;
	const id = Number(app.prepare('insert into pick_lists (name, sort_order) values (?, ?)').run(n, order).lastInsertRowid);
	setInPickList(app, id, ids, true);
	return id;
}

export function renamePickList(app: Database.Database, id: number, name: unknown) {
	exists(app, id);
	const n = nameOf(name);
	free(app, n, id);
	app.prepare('update pick_lists set name = ? where id = ?').run(n, id);
}

/** the list goes; its securities stay picked */
export function deletePickList(app: Database.Database, id: number) {
	exists(app, id);
	app.transaction(() => {
		// its watch of the trend goes with it
		if (trendWatches(app)[`list:${id}`]) setTrendWatch(app, `list:${id}`, null);
		app.prepare('delete from pick_list_items where list_id = ?').run(id);
		app.prepare('delete from pick_lists where id = ?').run(id);
	})();
}

/** securities onto a list (each becomes picked) or off it (they stay picked) */
export function setInPickList(app: Database.Database, listId: number, ids: unknown, on: boolean): number {
	exists(app, listId);
	const list = idsOf(ids);
	if (!list.length) return 0;
	return app.transaction(() => {
		let n = 0;
		if (on) {
			const pick = app.prepare(`insert or ignore into shortlist (security_id, origin) values (?, 'список')`);
			const put = app.prepare('insert or ignore into pick_list_items (list_id, security_id) values (?, ?)');
			for (const s of list) (pick.run(s), (n += put.run(listId, s).changes));
		} else {
			const del = app.prepare('delete from pick_list_items where list_id = ? and security_id = ?');
			for (const s of list) n += del.run(listId, s).changes;
		}
		return n;
	})();
}

/** unpicked: off «Отмеченные» and off every list */
export function unpick(app: Database.Database, securityId: number) {
	app.transaction(() => {
		app.prepare('delete from pick_list_items where security_id = ?').run(securityId);
		app.prepare('delete from shortlist where security_id = ?').run(securityId);
	})();
}

// ── flags: the star's colour ─────────────────────────────────────────────────────────────────────────────

/** a flag for a security (it becomes picked by that); null — back to a plain star */
export function setFlag(app: Database.Database, securityId: number, flag: unknown, today = new Date().toISOString().slice(0, 10)) {
	if (flag !== null && !isFlag(flag)) throw new InputError({ form: 'Нет такого флажка' });
	if (!Number.isInteger(securityId) || securityId <= 0) throw new InputError({ form: 'Нет такой бумаги' });
	app.transaction(() => {
		app.prepare(`insert or ignore into shortlist (security_id, origin) values (?, 'флажок')`).run(securityId);
		// the day stays while the colour stays: «с флажка» counts from the day this colour was raised
		app.prepare(`update shortlist set flag_at = case when ? is null then null when flag is ? then flag_at else ? end, flag = ? where security_id = ?`).run(flag, flag, today, flag, securityId);
	})();
}

/** what each colour means to the owner: { red: 'ждёт SMA200' } */
export function flagNames(app: Database.Database): Record<string, string> {
	try {
		const v = JSON.parse((app.prepare(`select value from user_settings where key = 'flag_names'`).get() as { value: string } | undefined)?.value ?? '{}');
		return Object.fromEntries(Object.entries(v).filter(([k, x]) => isFlag(k) && typeof x === 'string' && x)) as Record<string, string>;
	} catch {
		return {};
	}
}
export function nameFlag(app: Database.Database, flag: unknown, name: unknown) {
	if (!isFlag(flag)) throw new InputError({ form: 'Нет такого флажка' });
	const n = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
	const all = flagNames(app);
	if (n) all[flag] = n;
	else delete all[flag];
	app.prepare(`insert into user_settings (key, value, updated_at) values ('flag_names', ?, ?) on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at`).run(JSON.stringify(all), new Date().toISOString());
}

// ── the trend watched for a flag or a list ─────────────────────────────────────────────────────────────────

/**
 * Whose trend is watched among the picked (owner 4.12.2026: «сигналы определить я должен в избранных… и тогда сигнал
 * будет на каждую из акций»): a flag of a colour or a list, each with the speed its turn is judged by —
 * { 'flag:green': 'swing', 'list:3': 'long' }. Not all the picked: most of them are only looked at.
 */
export function trendWatches(app: Database.Database): Record<string, TrendSpeed> {
	try {
		const v = JSON.parse((app.prepare(`select value from user_settings where key = 'trend_watch'`).get() as { value: string } | undefined)?.value ?? '{}');
		return Object.fromEntries(Object.entries(v).filter(([k, x]) => /^(flag:[a-z]+|list:\d+)$/.test(k) && isTrendSpeed(x))) as Record<string, TrendSpeed>;
	} catch {
		return {};
	}
}
export function setTrendWatch(app: Database.Database, key: unknown, speed: unknown) {
	const k = String(key ?? '');
	const m = /^(flag|list):(.+)$/.exec(k);
	if (!m || (m[1] === 'flag' ? !isFlag(m[2]) : !app.prepare('select 1 from pick_lists where id = ?').get(Number(m[2])))) throw new InputError({ form: 'Нет такого флажка или списка' });
	if (speed !== null && speed !== '' && !isTrendSpeed(speed)) throw new InputError({ form: 'Нет такого правила тренда' });
	const all = trendWatches(app);
	if (speed) all[k] = speed as TrendSpeed;
	else delete all[k];
	app.prepare(`insert into user_settings (key, value, updated_at) values ('trend_watch', ?, ?) on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at`).run(JSON.stringify(all), new Date().toISOString());
	return all;
}
