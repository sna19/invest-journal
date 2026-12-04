import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from '../db.js';
import { addEvent, createPortfolio } from '../portfolio.js';
import { createPickList, nameFlag, setFlag } from '../picklists.js';
import { collectMany, newsFeed, newsFreshness, newsScopes } from './feed.js';
import { isQuotePage, listNews, storeItems } from './service.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const at = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

function setup() {
	const app = openApp(':memory:').sqlite;
	const market = openMarket(':memory:').sqlite;
	const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('NASDAQ', 'stock', ?, ?, 'USD', 'USD', ?) returning id`);
	const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, '2026-12-01', 100, 100, 100, 'test')`);
	const id = (s: string) => {
		const x = (sec.get(s, `${s} Corp`, s.toLowerCase()) as { id: number }).id;
		px.run(x);
		return x;
	};
	const [aaa, bbb, ccc, ddd] = ['AAA', 'BBB', 'CCC', 'DDD'].map(id);
	const news = (securityId: number, role: 'stock' | 'sector' | 'market', title: string, hours: number, publisher = 'Reuters') =>
		storeItems(market, [{ url: `https://example.test/${encodeURIComponent(title)}`, title, publisher, publishedAt: at(hours), snippet: `${title} — fragment` }], 'google', securityId, role, NOW);
	return { app, market, aaa, bbb, ccc, ddd, news };
}

describe('the news feed over a set of securities', () => {
	it('the sets it can be narrowed to: everything followed, a portfolio, the picked, a flag, a list, the hypotheses', () => {
		const s = setup();
		const p = createPortfolio(s.app, { name: 'Основной', kind: 'real', currency: 'USD' });
		addEvent(s.app, s.market, { portfolioId: p.id, securityId: s.aaa, kind: 'buy', date: '2026-12-01', qty: 1, price: 100, confirm: true }, NOW);
		setFlag(s.app, s.bbb, 'red');
		nameFlag(s.app, 'red', 'ждёт SMA200');
		createPickList(s.app, 'Чипы', [s.ccc]);
		const scopes = newsScopes(s.app);
		expect(scopes.map((x) => [x.key, x.label, [...x.ids].sort()])).toEqual([
			['all', 'Всё, за чем слежу', [s.aaa, s.bbb, s.ccc]],
			[`portfolio:${p.id}`, 'Основной', [s.aaa]],
			['picked', 'Отмеченные', [s.bbb, s.ccc]],
			['flag:red', 'ждёт SMA200', [s.bbb]],
			['list:1', 'Чипы', [s.ccc]]
		]);
	});

	it('newest first; an item about several securities stands once; roles, the period, words and the cursor narrow it', () => {
		const s = setup();
		s.news(s.aaa, 'stock', 'AAA beats on revenue', 2);
		s.news(s.bbb, 'stock', 'BBB cuts guidance', 5, 'Bloomberg');
		// the same story under two securities: one item, about both — the share's own news before the sector's
		s.news(s.aaa, 'sector', 'Chip makers rally', 1);
		s.news(s.bbb, 'stock', 'Chip makers rally', 1);
		s.news(s.aaa, 'market', 'Wall Street closes higher', 3);
		s.news(s.aaa, 'stock', 'AAA old story', 24 * 10);
		s.news(s.ddd, 'stock', 'DDD is not followed', 1);
		const ids = [s.aaa, s.bbb];
		const own = newsFeed(s.market, { ids }, NOW);
		expect(own.items.map((x) => x.title)).toEqual(['Chip makers rally', 'AAA beats on revenue', 'BBB cuts guidance']);
		expect(own.items[0].about).toEqual([{ id: s.bbb, symbol: 'BBB', role: 'stock' }]);
		const all = newsFeed(s.market, { ids, roles: ['stock', 'sector', 'market'] }, NOW);
		expect(all.items.map((x) => x.title)).toEqual(['Chip makers rally', 'AAA beats on revenue', 'Wall Street closes higher', 'BBB cuts guidance']);
		expect(all.items[0].about).toEqual([
			{ id: s.bbb, symbol: 'BBB', role: 'stock' },
			{ id: s.aaa, symbol: 'AAA', role: 'sector' }
		]);
		// a longer period brings the old one; words are looked for in the title, the fragment and the publisher
		expect(newsFeed(s.market, { ids, days: 30 }, NOW).items.map((x) => x.title)).toContain('AAA old story');
		expect(newsFeed(s.market, { ids, q: 'guidance' }, NOW).items.map((x) => x.title)).toEqual(['BBB cuts guidance']);
		expect(newsFeed(s.market, { ids, q: 'bloomberg bbb' }, NOW).items).toHaveLength(1);
		expect(newsFeed(s.market, { ids, q: 'nothing' }, NOW).items).toEqual([]);
		// one security; the cursor
		expect(newsFeed(s.market, { ids: [s.aaa] }, NOW).items.map((x) => x.title)).toEqual(['AAA beats on revenue']);
		const first = newsFeed(s.market, { ids, limit: 2 }, NOW);
		expect(first.next).toBe(first.items[1].publishedAt);
		expect(newsFeed(s.market, { ids, limit: 2, before: first.next }, NOW).items.map((x) => x.title)).toEqual(['BBB cuts guidance']);
		expect(newsFeed(s.market, { ids: [] }, NOW)).toEqual({ items: [], next: null });
		expect(newsFeed(s.market, { ids, roles: ['x'] }, NOW).items).toEqual([]);
	});

	it('a quote page or an option contract is not news: not stored, and passed over where it was stored before', () => {
		const s = setup();
		s.news(s.aaa, 'stock', 'AAA beats the forecast for the quarter', 2);
		for (const t of ['AAA Jan 2027 470.000 call (AAA270115C00470000) interactive stock chart', 'AAA Corp (AAA) Stock Price, News, Quote & History', 'AAA Stock Quote Price and Forecast', 'AAA261231C00435000 Interactive Stock Chart | AAA Dec 2026 435.000 call Stock']) {
			expect(isQuotePage(t)).toBe(true);
			expect(s.news(s.aaa, 'stock', t, 1)).toBe(0);
		}
		expect(isQuotePage('AAA calls for a 470 price target after the put of new chips')).toBe(false);
		// stored before the rule
		const id = (s.market.prepare(`insert into news_items (url, title, title_key, publisher, provider, published_at, fetched_at) values ('https://example.test/old', 'AAA Dec 2026 265.000 put (AAA261224P00265000) stock price, news, quote and history', 'old', 'Yahoo', 'google', ?, ?) returning id`).get(at(1), at(1)) as { id: number }).id;
		s.market.prepare(`insert into news_links (news_id, security_id, role) values (?, ?, 'stock')`).run(id, s.aaa);
		expect(newsFeed(s.market, { ids: [s.aaa] }, NOW).items.map((x) => x.title)).toEqual(['AAA beats the forecast for the quarter']);
		expect(listNews(s.market, s.aaa, 30, NOW).map((x) => x.title)).toEqual(['AAA beats the forecast for the quarter']);
	});

	it('the feeds are asked security by security while the time lasts; what did not fit is returned', async () => {
		const s = setup();
		const asked: number[] = [];
		const slow = async (id: number) => (asked.push(id), await new Promise((r) => setTimeout(r, 30)), { added: 1 });
		const r = await collectMany(s.market, [s.aaa, s.bbb, s.ccc, s.ddd], 45, slow);
		expect(asked).toEqual([s.aaa, s.bbb]);
		expect(r).toEqual({ added: 2, left: [s.ccc, s.ddd] });
		expect(await collectMany(s.market, r.left, 1000, slow)).toEqual({ added: 2, left: [] });
		// nothing asked yet: every security is «never»
		expect(newsFreshness(s.market, [s.aaa, s.bbb])).toEqual({ fetchedAt: null, never: 2 });
	});
});
