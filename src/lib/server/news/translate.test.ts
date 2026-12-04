import { describe, expect, it } from 'vitest';
import { openMarket } from '../db.js';
import { newsFeed } from './feed.js';
import { listNews, storeItems } from './service.js';
import { needsRu, translateNews, untranslated } from './translate.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const at = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

function setup() {
	const market = openMarket(':memory:').sqlite;
	const id = (market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('NASDAQ', 'stock', 'AAA', 'AAA Corp', 'USD', 'USD', 'aaa') returning id`).get() as { id: number }).id;
	const news = (title: string, hours: number, snippet: string | null = null) => storeItems(market, [{ url: `https://example.test/${encodeURIComponent(title)}`, title, publisher: 'Reuters', publishedAt: at(hours), snippet }], 'google', id, 'stock', NOW);
	return { market, id, news };
}
/** a translator that marks what it was given, and remembers the requests */
const fake = (log: string[][] = []) => async (lines: string[]) => (log.push(lines), lines.map((l) => `RU: ${l}`));

describe('the news in Russian', () => {
	it('what is written in Latin letters needs a translation; Russian and Hebrew do not', () => {
		expect(needsRu('AAA beats the forecast')).toBe(true);
		expect(needsRu('Акции AAA выросли')).toBe(false);
		expect(needsRu('מניית AAA עלתה')).toBe(false);
		expect(needsRu('AAA +5%')).toBe(true);
		expect(needsRu('5,3%')).toBe(false);
		expect(needsRu(null)).toBe(false);
	});

	it('translates the title and a fragment that says more than the title, once; leaves Hebrew and Russian as written', async () => {
		const s = setup();
		s.news('AAA beats the forecast', 1, 'The company raised its outlook for the year');
		s.news('AAA opens a plant', 2, 'AAA opens a plant');
		s.news('מניית AAA עלתה', 3, 'פירוט');
		s.news('Акции AAA выросли', 4);
		expect(untranslated(s.market, [s.id], 30, NOW)).toBe(4);
		const log: string[][] = [];
		const r = await translateNews(s.market, { ids: [s.id], translate: fake(log) }, NOW);
		expect(r).toEqual({ done: 4, left: 0, paused: false });
		// one request: two titles and the one fragment that is not its title again
		expect(log).toEqual([['AAA beats the forecast', 'The company raised its outlook for the year', 'AAA opens a plant']]);
		const feed = newsFeed(s.market, { ids: [s.id] }, NOW).items;
		expect(feed.map((x) => [x.title, x.titleRu, x.snippetRu])).toEqual([
			['AAA beats the forecast', 'RU: AAA beats the forecast', 'RU: The company raised its outlook for the year'],
			['AAA opens a plant', 'RU: AAA opens a plant', null],
			['מניית AAA עלתה', null, null],
			['Акции AAA выросли', null, null]
		]);
		expect(listNews(s.market, s.id, 30, NOW)[0]).toMatchObject({ titleRu: 'RU: AAA beats the forecast' });
		// the words of the translation find the item too
		expect(newsFeed(s.market, { ids: [s.id], q: 'ru: aaa opens' }, NOW).items.map((x) => x.title)).toEqual(['AAA opens a plant']);
		// nothing is asked twice
		await translateNews(s.market, { ids: [s.id], translate: fake(log) }, NOW);
		expect(log).toHaveLength(1);
	});

	it('a refusal of the translator leaves the original and is tried again later; a line count that does not match is not trusted', async () => {
		const s = setup();
		s.news('AAA beats the forecast', 1);
		s.news('AAA opens a plant', 2);
		const refused = await translateNews(s.market, { ids: [s.id], translate: async (l) => l.map(() => null) }, NOW);
		expect(refused).toEqual({ done: 0, left: 2, paused: false });
		expect(newsFeed(s.market, { ids: [s.id] }, NOW).items.map((x) => x.titleRu)).toEqual([null, null]);
		const thrown = await translateNews(s.market, { ids: [s.id], translate: async () => Promise.reject(new Error('429')) }, NOW);
		expect(thrown.left).toBe(2);
		expect((await translateNews(s.market, { ids: [s.id], translate: fake() }, NOW)).left).toBe(0);
		// asked for the share's own news only, the sector's are left for later
		storeItems(s.market, [{ url: 'https://example.test/sector', title: 'Chip makers rally', publisher: 'Reuters', publishedAt: at(1), snippet: null }], 'google', s.id, 'sector', NOW);
		expect(await translateNews(s.market, { ids: [s.id], roles: ['stock'], translate: fake() }, NOW)).toEqual({ done: 0, left: 1, paused: false });
		expect(await translateNews(s.market, { ids: [s.id], roles: ['sector', 'x'], translate: fake() }, NOW)).toEqual({ done: 1, left: 0, paused: false });
		// one request a call unless more are allowed: sixty titles take two calls
		for (let i = 0; i < 60; i++) s.news(`AAA story number ${i} of the day`, 1);
		const log: string[][] = [];
		expect(await translateNews(s.market, { ids: [s.id], translate: fake(log) }, NOW)).toMatchObject({ done: 50, left: 10 });
		expect(await translateNews(s.market, { ids: [s.id], maxRequests: 3, translate: fake(log) }, NOW)).toMatchObject({ done: 10, left: 0 });
		expect(log.map((l) => l.length)).toEqual([50, 10]);
		// other securities' news are not touched by a scope
		expect(untranslated(s.market, [s.id + 1], 30, NOW)).toBe(0);
		expect(untranslated(s.market, [], 30, NOW)).toBe(0);
	});
});
