import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { readGuide } from './guides.js';

const dir = join(process.cwd(), 'guides');

describe('the tax guide', () => {
	const chapters = readGuide('tax', dir);
	it('is a row of numbered chapters, each with a title and a text', () => {
		expect(chapters.length).toBeGreaterThanOrEqual(12);
		expect(chapters.map((c) => c.n)).toEqual(chapters.map((_, i) => i + 1));
		for (const c of chapters) {
			expect(c.title.length, c.key).toBeGreaterThan(3);
			expect(c.html.length, c.key).toBeGreaterThan(200);
			expect(/[а-яё]/i.test(c.html), c.key).toBe(true);
		}
	});
	it('says what it is and where it comes from; the links open beside the app', () => {
		const last = chapters.at(-1)!;
		expect(last.key).toBe('sources');
		expect(last.html).toContain('target="_blank"');
		expect(last.html).toContain('не консультация');
	});
	it('an unknown set is empty, a strange name is not read at all', () => {
		expect(readGuide('nothing', dir)).toEqual([]);
		expect(readGuide('../help', dir)).toEqual([]);
	});
});
