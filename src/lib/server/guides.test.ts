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

describe('the guide to strategies', () => {
	const chapters = readGuide('strategy', dir);
	it('is a row of numbered chapters; every case the review of a strategy names has its chapter, and so has the dividends link of the taxes screen', () => {
		expect(chapters.map((c) => c.n)).toEqual(chapters.map((_, i) => i + 1));
		for (const c of chapters) {
			expect(c.title.length, c.key).toBeGreaterThan(3);
			expect(c.html.length, c.key).toBeGreaterThan(400);
		}
		// the keys StrategyReview.svelte and its sheet lead to (?c=<key>)
		const keys = chapters.map((c) => c.key);
		for (const k of ['judge', 'early', 'losing', 'drag', 'star', 'lagging', 'concentrated', 'budget', 'paper', 'total', 'quarter']) expect(keys, k).toContain(k);
		expect(readGuide('tax', dir).map((c) => c.key)).toContain('dividends');
	});
});
