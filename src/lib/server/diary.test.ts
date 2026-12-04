import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { addEvent, createPortfolio } from './portfolio.js';
import { addEntry, deleteEntry, editEntry, getThread, labelOf, listEntries, noteCounts, openSteps, render, revisions, setArchived, setStep, syncJournal, tagCloud } from './diary.js';
import { assignStrategy, listStrategies } from './strategies.js';

const NOW = new Date('2026-05-04T09:00:00Z');

/** two US shares in technology (one held in a portfolio), one in energy, an ETF of the sector, the S&P 500 */
function setup() {
	const app = openApp(':memory:').sqlite;
	const market = openMarket(':memory:').sqlite;
	const sec = market.prepare(
		`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search, is_benchmark) values (?, ?, ?, ?, 'USD', 'USD', ?, ?) returning id`
	);
	const id = (x: unknown) => (x as { id: number }).id;
	const aapl = id(sec.get('NASDAQ', 'stock', 'AAPL', 'Apple', 'aapl', 0));
	const msft = id(sec.get('NASDAQ', 'stock', 'MSFT', 'Microsoft', 'msft', 0));
	const xom = id(sec.get('NYSE', 'stock', 'XOM', 'Exxon', 'xom', 0));
	const xlk = id(sec.get('NYSE_ARCA', 'etf', 'XLK', 'Tech SPDR', 'xlk', 0));
	const prof = market.prepare(`insert into ref_security_profiles (security_id, kind, sector, industry, fetched_at) values (?, 'stock', ?, ?, '2026-05-01')`);
	prof.run(aapl, 'technology', 'Consumer Electronics');
	prof.run(msft, 'technology', 'Software - Infrastructure');
	prof.run(xom, 'energy', 'Oil & Gas Integrated');
	const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
	for (const [s, a, b] of [
		[aapl, 100, 110],
		[msft, 300, 330],
		[xom, 90, 95],
		[xlk, 200, 210]
	] as const) {
		px.run(s, '2026-04-01', a - 1, a + 1, a);
		px.run(s, '2026-04-30', b - 1, b + 1, b);
		px.run(s, '2026-05-01', b - 1, b + 1, b);
	}
	const p = createPortfolio(app, { name: 'Мой', kind: 'real', currency: 'USD' });
	const pos = addEvent(app, market, { portfolioId: p.id, securityId: aapl, kind: 'buy', date: '2026-04-01', qty: 10, price: 100 }, NOW).positionId;
	return { app, market, aapl, msft, xom, xlk, p, pos };
}

describe('T-032 11а: the diary core', () => {
	it('an entry on a share with a personal tag: in the feed, its sector and its portfolio «через AAPL», with the moment', () => {
		const s = setup();
		const id = addEntry(s.app, s.market, { kind: 'observation', body: 'Отчёт сильный, **маржа** растёт', links: [{ type: 'security', id: s.aapl, primary: true }], tags: ['отчёты'] })!;
		const all = listEntries(s.app, s.market, {});
		expect(all.items.map((e) => e.id)).toEqual([id]);
		const e = all.items[0];
		expect(e.html).toContain('<strong>маржа</strong>');
		expect(e.tags.map((t) => (t as { name: string }).name).sort()).toEqual(['AAPL', 'отчёты']);
		const then = e.context.find((c) => c.type === 'security')!.then as { price: number; monthPct: number; restored?: boolean };
		expect(then.price).toBe(110);
		expect(then.monthPct).toBe(10);
		expect(e.context[0].restored).toBe(false);
		// upwards: the sector and the portfolio, marked
		const tech = listEntries(s.app, s.market, { scope: { type: 'sector', id: 'technology' } });
		expect(tech.items.map((x) => [x.id, x.via])).toEqual([[id, 'AAPL']]);
		expect(listEntries(s.app, s.market, { scope: { type: 'portfolio', id: String(s.p.id) } }).items.map((x) => x.via)).toEqual(['AAPL']);
		// the sector's ETF sees it too (it is the share's reference)
		expect(listEntries(s.app, s.market, { scope: { type: 'security', id: String(s.xlk) } }).items).toHaveLength(1);
		// not elsewhere, not downwards, and off with «включая записи бумаг» off
		expect(listEntries(s.app, s.market, { scope: { type: 'sector', id: 'energy' } }).items).toHaveLength(0);
		expect(listEntries(s.app, s.market, { scope: { type: 'security', id: String(s.msft) } }).items).toHaveLength(0);
		expect(listEntries(s.app, s.market, { scope: { type: 'sector', id: 'technology' }, inherit: false }).items).toHaveLength(0);
	});

	it('search (Russian, English, Hebrew), tags (several = AND), kind, period; the filter «personal»', () => {
		const s = setup();
		const a = addEntry(s.app, s.market, { body: 'Apple: тезис про сервисы', links: [{ type: 'security', id: s.aapl }], tags: ['идея', 'долго'] })!;
		const b = addEntry(s.app, s.market, { kind: 'decision', body: 'Продаю XOM — מחיר נפט', links: [{ type: 'security', id: s.xom }], tags: ['идея'] })!;
		const ids = (f: Parameters<typeof listEntries>[2]) => listEntries(s.app, s.market, f).items.map((e) => e.id);
		expect(ids({ q: 'серв' })).toEqual([a]);
		expect(ids({ q: 'apple' })).toEqual([a]);
		expect(ids({ q: 'נפט' })).toEqual([b]);
		const tag = (n: string) => (s.app.prepare('select id from tags where name = ?').get(n) as { id: number }).id;
		expect(ids({ tags: [tag('идея')] })).toEqual([b, a]);
		expect(ids({ tags: [tag('идея'), tag('долго')] })).toEqual([a]);
		expect(ids({ kind: 'decision' })).toEqual([b]);
		expect(ids({ only: 'personal' })).toEqual([a]);
		expect(ids({ from: '2000-01-01', to: '2000-12-31' })).toEqual([]);
		expect(tagCloud(s.app, s.market, null).find((t) => t.name === 'идея')!.n).toBe(2);
	});

	it('an edit is a revision; an answer folds under its entry; the archive and deleting for good', () => {
		const s = setup();
		const id = addEntry(s.app, s.market, { body: 'первый текст' })!;
		editEntry(s.app, id, { body: 'второй текст' });
		expect(revisions(s.app, id).map((r) => r.body)).toEqual(['первый текст', 'второй текст']);
		const kid = addEntry(s.app, s.market, { body: 'ответ', parentId: id })!;
		const feed = listEntries(s.app, s.market, {}).items;
		expect(feed.map((e) => e.id)).toEqual([id]);
		expect(feed[0].answers.map((e) => e.id)).toEqual([kid]);
		expect(feed[0].revisions).toBe(2);
		// «показать архив»: an archived answer and an archived entry stand in the feed among the rest, marked as such
		const live = addEntry(s.app, s.market, { body: 'другая запись' })!;
		setArchived(s.app, kid, true);
		expect(listEntries(s.app, s.market, {}).items.find((e) => e.id === id)!.answers).toHaveLength(0);
		expect(listEntries(s.app, s.market, { archived: true }).items.find((e) => e.id === id)!.answers.map((e) => [e.id, e.status])).toEqual([[kid, 'archived']]);
		setArchived(s.app, kid, false);
		setArchived(s.app, id, true);
		expect(listEntries(s.app, s.market, {}).items.map((e) => e.id)).toEqual([live]);
		expect(listEntries(s.app, s.market, { archived: true }).items.map((e) => [e.id, e.status]).sort()).toEqual([[id, 'archived'], [live, 'active']].sort());
		setArchived(s.app, id, false);
		expect(listEntries(s.app, s.market, {}).items).toHaveLength(2);
		setArchived(s.app, id, true);
		deleteEntry(s.app, live, 'удалить');
		expect(() => deleteEntry(s.app, id, 'да')).toThrow(/УДАЛИТЬ/);
		deleteEntry(s.app, id, 'удалить');
		expect(s.app.prepare('select count(*) as n from journal_entries').get()).toEqual({ n: 1 });
	});

	it('the old notes and theses move in once, with their own dates and a restored moment', () => {
		const s = setup();
		addEvent(s.app, s.market, { positionId: s.pos, kind: 'note', date: '2026-04-30', note: 'держу до отчёта' }, NOW);
		addEvent(s.app, s.market, { positionId: s.pos, kind: 'buy', date: '2026-04-30', qty: 1, price: 110, discipline: true, plan: { thesis: 'сервисы растут', stop: 90 } }, NOW);
		expect(syncJournal(s.app, s.market)).toBe(2);
		expect(syncJournal(s.app, s.market)).toBe(0);
		const feed = listEntries(s.app, s.market, { scope: { type: 'security', id: String(s.aapl) } }).items;
		const note = feed.find((e) => e.body === 'держу до отчёта')!;
		expect(note.createdAt.slice(0, 10)).toBe('2026-04-30');
		expect(note.context.find((c) => c.type === 'security')).toMatchObject({ restored: true, then: { price: 110 } });
		expect(feed.some((e) => e.body.startsWith('Тезис: сервисы растут'))).toBe(true);
	});

	it('the owner\'s markdown is shown without HTML of its own and without script links', () => {
		expect(render('<img src=x onerror=alert(1)> [x](javascript:alert(1)) [y](https://a.b)')).not.toMatch(/<img|href="javascript/);
		expect(render('[y](https://a.b)')).toContain('href="https://a.b"');
	});
});

describe('next steps', () => {
	it('an entry ticked as a step stays first until it is done; any entry can become one', () => {
		const s = setup();
		const a = addEntry(s.app, s.market, { kind: 'note', body: 'завтра: проверить отчёт', links: [{ type: 'security', id: String(s.aapl) }], step: true }, { at: '2026-05-02T08:00:00Z' })!;
		const b = addEntry(s.app, s.market, { kind: 'note', body: 'просто мысль' }, { at: '2026-05-03T08:00:00Z' })!;
		expect(openSteps(s.app, s.market).map((e) => [e.id, e.links[0]?.label])).toEqual([[a, 'AAPL']]);
		setStep(s.app, b, 'open');
		expect(openSteps(s.app, s.market).map((e) => e.id)).toEqual([b, a]);
		setStep(s.app, a, 'done');
		expect(openSteps(s.app, s.market).map((e) => e.id)).toEqual([b]);
		// done, it stays in the diary and says so
		expect(listEntries(s.app, s.market, {}).items.find((e) => e.id === a)).toMatchObject({ step: 1 });
		expect(listEntries(s.app, s.market, {}).items.find((e) => e.id === a)!.stepDoneAt).toBeTruthy();
		setStep(s.app, b, 'none');
		expect(openSteps(s.app, s.market)).toEqual([]);
		// an archived step is not a step to do
		setStep(s.app, a, 'open');
		setArchived(s.app, a, true);
		expect(openSteps(s.app, s.market)).toEqual([]);
		expect(() => setStep(s.app, 999, 'done')).toThrow();
	});
});

describe('a strategy is a place of the diary (4.12.2026)', () => {
	it('an entry about a strategy stands in its diary, with the entries of what is held for it', () => {
		const s = setup();
		const long = listStrategies(s.app).find((x) => x.name === 'Долгосрочные ETF')!;
		const buy = (s.app.prepare(`select id from position_events where position_id = ? and kind = 'buy'`).get(s.pos) as { id: number }).id;
		assignStrategy(s.app, [buy], long.id);
		const about = addEntry(s.app, s.market, { kind: 'conclusion', body: 'Разбор: отстаёт от индекса, даю ещё квартал', links: [{ type: 'strategy', id: String(long.id), primary: true }] }, { at: '2026-05-02T08:00:00Z' })!;
		const share = addEntry(s.app, s.market, { kind: 'note', body: 'AAPL: отчёт в четверг', links: [{ type: 'security', id: String(s.aapl) }] }, { at: '2026-05-03T08:00:00Z' })!;
		addEntry(s.app, s.market, { kind: 'note', body: 'MSFT не куплена под стратегию', links: [{ type: 'security', id: String(s.msft) }] }, { at: '2026-05-03T09:00:00Z' });
		expect(labelOf(s.app, s.market, 'strategy', String(long.id))).toBe('Долгосрочные ETF');
		const own = listEntries(s.app, s.market, { scope: { type: 'strategy', id: String(long.id) } });
		expect(own.items.map((e) => [e.id, e.via ?? null])).toEqual([
			[share, 'AAPL'],
			[about, null]
		]);
		expect(own.items[1].links.map((l) => [l.type, l.label])).toEqual([['strategy', 'Долгосрочные ETF']]);
		// its own entries only
		expect(listEntries(s.app, s.market, { scope: { type: 'strategy', id: String(long.id) }, inherit: false }).items.map((e) => e.id)).toEqual([about]);
		// the strategy's name is a system tag of the group «стратегии»
		expect(tagCloud(s.app, s.market, null).filter((t) => t.grp === 'strategies').map((t) => t.name.toLowerCase())).toContain('долгосрочные etf');
	});
});

describe('threads and the owner\'s own entries (4.12.2026)', () => {
	it('a thread stands where its last word is; it opens whole from any of its entries', () => {
		const s = setup();
		const sec = [{ type: 'security', id: String(s.aapl) }];
		const old = addEntry(s.app, s.market, { kind: 'note', body: 'тема: маржа', links: sec }, { at: '2026-05-01T08:00:00Z' })!;
		const mid = addEntry(s.app, s.market, { kind: 'note', body: 'другая мысль', links: sec }, { at: '2026-05-02T08:00:00Z' })!;
		expect(listEntries(s.app, s.market, {}).items.map((e) => e.id)).toEqual([mid, old]);
		// the old thread is continued: it comes first, with its last word's time
		const reply = addEntry(s.app, s.market, { kind: 'observation', body: 'маржа выросла ещё', parentId: old, links: sec }, { at: '2026-05-03T09:00:00Z' })!;
		const feed = listEntries(s.app, s.market, {}).items;
		expect(feed.map((e) => [e.id, e.lastAt?.slice(0, 10), e.answers.length])).toEqual([
			[old, '2026-05-03', 1],
			[mid, '2026-05-02', 0]
		]);
		// the cursor goes by the last word too
		const first = listEntries(s.app, s.market, { limit: 1 });
		expect(first.items.map((e) => e.id)).toEqual([old]);
		expect(listEntries(s.app, s.market, { limit: 1, before: first.next }).items.map((e) => e.id)).toEqual([mid]);
		// the whole thread, asked by the answer or by the first entry
		expect(getThread(s.app, s.market, reply)).toMatchObject({ id: old, answers: [{ id: reply }] });
		expect(getThread(s.app, s.market, old)?.answers.map((a) => a.id)).toEqual([reply]);
		expect(getThread(s.app, s.market, 99999)).toBeNull();
		// an answer put away no longer holds the thread on top
		setArchived(s.app, reply, true);
		expect(listEntries(s.app, s.market, {}).items.map((e) => e.id)).toEqual([mid, old]);
	});

	it('his own threads about a security are counted; what the app wrote for him is not his', () => {
		const s = setup();
		const about = (id: number) => [{ type: 'security', id: String(id) }];
		const mine = addEntry(s.app, s.market, { kind: 'note', body: 'моя заметка', links: about(s.aapl) })!;
		addEntry(s.app, s.market, { kind: 'observation', body: 'ответ в той же теме', parentId: mine, links: about(s.aapl) });
		addEntry(s.app, s.market, { kind: 'note', body: 'перенесённая заметка к сделке', links: about(s.aapl) }, { origin: 'event:1' });
		addEntry(s.app, s.market, { kind: 'observation', body: 'Держу AAPL (глубокая просадка): жду отчёта', links: about(s.aapl) }, { origin: 'keep:deep_loss|1|0:2026-05-04' });
		addEntry(s.app, s.market, { kind: 'observation', body: 'Не докупил AAPL на падении −15%: нет денег', links: about(s.aapl) }, { origin: 'skip:dip|1|15|2026-01-01' });
		addEntry(s.app, s.market, { kind: 'note', body: 'про другую', links: about(s.msft) });
		// two threads of his own about AAPL (a thread counts once, however many answers), one about MSFT, none about XOM
		expect(noteCounts(s.app, [s.aapl, s.msft, s.xom, 'x'])).toEqual({ [s.aapl]: 2, [s.msft]: 1 });
		expect(noteCounts(s.app, [])).toEqual({});
		const scope = { type: 'security' as const, id: String(s.aapl) };
		expect(listEntries(s.app, s.market, { scope, inherit: false }).items).toHaveLength(4);
		expect(listEntries(s.app, s.market, { scope, inherit: false, own: true }).items.map((e) => e.body).sort()).toEqual(['моя заметка', 'перенесённая заметка к сделке']);
		expect(listEntries(s.app, s.market, { scope, inherit: false, own: true }).items).toHaveLength(2);
	});
});

