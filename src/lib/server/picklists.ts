import type Database from 'better-sqlite3';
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
