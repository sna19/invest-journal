import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openApp, openMarket } from './db.js';
import { sources } from './schema/app.js';
import { securities } from './schema/market.js';
import { addEntry, setArchived } from './diary.js';
import { createHypothesis } from './journal.js';
import { tagFeed, tagMap } from './tagmap.js';

const NOW = new Date('2026-11-15T09:00:00Z');

function setup() {
	const app = openApp(':memory:');
	const market = openMarket(':memory:');
	const add = (symbol: string, nameEn: string) => market.db.insert(securities).values({ symbol, exchangeCode: 'NASDAQ', nameEn, type: 'stock', currency: 'USD', priceUnit: 'USD', search: symbol.toLowerCase() }).returning().get().id;
	const amat = add('AMAT', 'Applied Materials, Inc.');
	const nvda = add('NVDA', 'NVIDIA Corporation');
	const src = app.db.select().from(sources).where(eq(sources.name, "Barron's")).get()!.id;
	const hyp = (securityId: number, tags: string) =>
		createHypothesis(app.db, market.sqlite, { url: `https://www.barrons.com/articles/${securityId}-${tags.length}`, sourceId: src, author: 'A', securityId, signalType: 'recommendation', direction: 'long', thesis: 'x', invalidation: 'y', horizon: 'none', tags }, NOW);
	return { app, market, amat, nvda, hyp };
}

describe('the map of tags', () => {
	it('joins the diary\'s tags with the hypotheses\' ones: a personal tag and a hypothesis\'s tag of one name are one', () => {
		const s = setup();
		const a = s.app.sqlite;
		const m = s.market.sqlite;
		addEntry(a, m, { kind: 'note', body: 'первая', links: [{ type: 'security', id: String(s.amat) }], tags: ['AI'] }, { at: '2026-11-10T08:00:00Z' });
		addEntry(a, m, { kind: 'observation', body: 'вторая', links: [{ type: 'security', id: String(s.amat) }], tags: ['ai', 'ошибки входа'] }, { at: '2026-11-12T08:00:00Z' });
		const h1 = s.hyp(s.amat, 'AI, полупроводники');
		s.hyp(s.nvda, 'полупроводники');
		const map = tagMap(a, m);
		const of = (name: string) => map.find((t) => t.name.toLowerCase() === name.toLowerCase());
		expect(of('AI')).toMatchObject({ grp: 'personal', entries: 2, hypotheses: 1, n: 3, system: false });
		expect(of('полупроводники')).toMatchObject({ key: 'h:полупроводники', entries: 0, hypotheses: 2, n: 2 });
		expect(of('AMAT')).toMatchObject({ grp: 'stocks', system: true, entries: 2 });
		expect(map[0].n).toBeGreaterThanOrEqual(map.at(-1)!.n);

		// a personal tag: its entries and its hypotheses in one feed, the newest first
		const feed = tagFeed(a, m, of('AI')!.key)!;
		expect(feed.items.map((x) => [x.type, x.date])).toEqual([['hypothesis', '2026-11-15'], ['entry', '2026-11-12'], ['entry', '2026-11-10']]);
		expect(feed.items[0]).toMatchObject({ h: { id: h1.id, symbol: 'AMAT', tags: ['ai', 'полупроводники'] } });
		expect(feed.objects).toEqual([]);
		// a share's tag: the share itself, its entries, and the hypotheses about it
		const share = tagFeed(a, m, of('AMAT')!.key)!;
		expect(share.objects).toEqual([{ type: 'security', label: 'AMAT', sub: 'Applied Materials, Inc.', href: `/security/${s.amat}`, exchange: 'NASDAQ' }]);
		// an entry's linked share and a hypothesis carry the exchange: the feed gives a way to the chart on TradingView
		expect(share.items.map((x) => (x.type === 'entry' ? x.entry.links.find((l) => l.type === 'security')?.exchange : x.h.exchangeCode))).toEqual(['NASDAQ', 'NASDAQ', 'NASDAQ']);
		expect(share.items.map((x) => x.type)).toEqual(['hypothesis', 'entry', 'entry']);
		expect(share.tag).toMatchObject({ entries: 2, hypotheses: 1, n: 3 });
		// a tag only hypotheses carry
		expect(tagFeed(a, m, 'h:полупроводники')!.items.map((x) => x.type)).toEqual(['hypothesis', 'hypothesis']);
		expect(tagFeed(a, m, 'h:нет такого')).toBeNull();
		expect(tagFeed(a, m, 't999')).toBeNull();
		// an archived entry leaves the map; its tag stays a place while a hypothesis carries the name
		const second = feed.items.find((x) => x.type === 'entry' && x.date === '2026-11-12') as { entry: { id: number } };
		setArchived(a, second.entry.id, true);
		expect(of('AI')!.key).toMatch(/^t\d+\.\d+$/);
		expect(tagMap(a, m).find((t) => t.name === 'ошибки входа')).toBeUndefined();
		expect(tagMap(a, m).find((t) => t.name.toLowerCase() === 'ai')).toMatchObject({ entries: 1, hypotheses: 1 });
	});
});
