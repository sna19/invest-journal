import { describe, expect, it } from 'vitest';
import { openApp } from './db.js';
import { InputError } from './journal.js';
import { createPickList, deletePickList, listPickLists, renamePickList, setInPickList, unpick } from './picklists.js';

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
