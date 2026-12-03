import { describe, expect, it } from 'vitest';
import { BAR_DEFAULT, BAR_MAX, MORE_ITEMS, NAV_ITEMS, navItemOf } from './more.js';
import { cleanBar } from './navprefs.svelte.js';

describe('the bar at the bottom', () => {
	it('keeps up to four known screens in the owner\'s order; nonsense gives the usual bar', () => {
		expect(cleanBar(['/journal', '/portfolio', '/journal', '/nowhere', '/signals', '/tags', '/tax'])).toEqual(['/journal', '/portfolio', '/signals', '/tags']);
		expect(cleanBar(['/tax']).length).toBe(1);
		expect(cleanBar([])).toEqual(BAR_DEFAULT);
		expect(cleanBar('x')).toEqual(BAR_DEFAULT);
		expect(BAR_DEFAULT.length).toBe(BAR_MAX);
		expect(BAR_DEFAULT[0]).toBe('/journal');
	});
	it('every screen is in the registry once; a path finds its screen, the longest address first', () => {
		expect(new Set(NAV_ITEMS.map((x) => x.href)).size).toBe(NAV_ITEMS.length);
		expect(NAV_ITEMS.length).toBe(MORE_ITEMS.length + 4);
		expect(navItemOf('/')?.href).toBe('/');
		expect(navItemOf('/portfolio')?.href).toBe('/portfolio');
		expect(navItemOf('/model/momentum')?.href).toBe('/model/momentum');
		expect(navItemOf('/model')?.href).toBe('/model');
		expect(navItemOf('/sources/3')?.href).toBe('/sources');
		expect(navItemOf('/security/12')).toBeUndefined();
	});
});
