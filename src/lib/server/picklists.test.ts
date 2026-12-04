import { describe, expect, it } from 'vitest';
import { openApp } from './db.js';
import { InputError } from './journal.js';
import { createPickList, deletePickList, flagNames, listPickLists, nameFlag, renamePickList, setFlag, setInPickList, unpick } from './picklists.js';

describe('lists of the picked', () => {
	it('a list has a name of its own; a security put on it is picked; an unpicked one leaves every list', () => {
		const app = openApp(':memory:').sqlite;
		const picked = () => (app.prepare('select security_id as id from shortlist order by security_id').all() as { id: number }[]).map((x) => x.id);
		app.prepare(`insert into shortlist (security_id, origin) values (5, 'карточка')`).run();
		const ai = createPickList(app, '  Чипы   для ИИ ', [5, 7, 7, 'x', -1]);
		const il = createPickList(app, 'Израиль');
		expect(listPickLists(app).map((l) => [l.name, [...l.ids].sort()])).toEqual([
			['Чипы для ИИ', [5, 7]],
			['Израиль', []]
		]);
		// put on a list — picked by that, and its origin says so
		expect(picked()).toEqual([5, 7]);
		expect(app.prepare('select origin from shortlist where security_id = 7').get()).toEqual({ origin: 'список' });
		expect(() => createPickList(app, 'чипы для ии')).toThrow(InputError);
		expect(() => createPickList(app, ' ')).toThrow(InputError);
		expect(() => createPickList(app, 'я'.repeat(61))).toThrow(InputError);
		expect(() => setInPickList(app, 99, [5], true)).toThrow(InputError);
		// one security on two lists; adding again changes nothing
		expect(setInPickList(app, il, [7, 9], true)).toBe(2);
		expect(setInPickList(app, il, [7], true)).toBe(0);
		// off a list — still picked
		expect(setInPickList(app, ai, [5], false)).toBe(1);
		expect(picked()).toEqual([5, 7, 9]);
		// unpicked — off every list
		unpick(app, 7);
		expect(picked()).toEqual([5, 9]);
		expect(listPickLists(app).map((l) => l.ids)).toEqual([[], [9]]);
		renamePickList(app, il, 'ТА-35');
		expect(() => renamePickList(app, il, 'Чипы для ИИ')).toThrow(InputError);
		renamePickList(app, il, 'та-35');
		// a list deleted: its securities stay picked
		deletePickList(app, il);
		expect(listPickLists(app).map((l) => l.name)).toEqual(['Чипы для ИИ']);
		expect(picked()).toEqual([5, 9]);
		expect(() => deletePickList(app, il)).toThrow(InputError);
	});
});

describe('flags of the picked (4.12.2026)', () => {
	it('a flag is the star\'s colour: it picks, it keeps the day it was raised, it means what the owner says', () => {
		const app = openApp(':memory:').sqlite;
		const row = (id: number) => app.prepare('select flag, flag_at as at, origin from shortlist where security_id = ?').get(id);
		setFlag(app, 7, 'red', '2026-12-01');
		expect(row(7)).toEqual({ flag: 'red', at: '2026-12-01', origin: 'флажок' });
		// the same colour again keeps its day; another colour starts its own
		setFlag(app, 7, 'red', '2026-12-03');
		expect(row(7)).toMatchObject({ flag: 'red', at: '2026-12-01' });
		setFlag(app, 7, 'green', '2026-12-04');
		expect(row(7)).toMatchObject({ flag: 'green', at: '2026-12-04' });
		// back to a plain star: still picked
		setFlag(app, 7, null);
		expect(row(7)).toMatchObject({ flag: null, at: null });
		// a security picked before keeps where it came from
		app.prepare(`insert into shortlist (security_id, origin) values (9, 'карточка')`).run();
		setFlag(app, 9, 'blue', '2026-12-04');
		expect(row(9)).toEqual({ flag: 'blue', at: '2026-12-04', origin: 'карточка' });
		expect(() => setFlag(app, 9, 'pink')).toThrow(InputError);
		expect(() => setFlag(app, 0, 'red')).toThrow(InputError);
		// unpicked — the flag goes with the star
		unpick(app, 9);
		expect(row(9)).toBeUndefined();
		// what a colour means
		expect(flagNames(app)).toEqual({});
		nameFlag(app, 'red', '  ждёт   SMA200 ');
		nameFlag(app, 'green', 'готова к покупке');
		expect(flagNames(app)).toEqual({ red: 'ждёт SMA200', green: 'готова к покупке' });
		nameFlag(app, 'red', '');
		expect(flagNames(app)).toEqual({ green: 'готова к покупке' });
		expect(() => nameFlag(app, 'pink', 'x')).toThrow(InputError);
	});
});

