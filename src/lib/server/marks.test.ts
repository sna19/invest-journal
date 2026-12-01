import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { autoMark, cleanGlyph, firstLetter, isText, markText } from '../marks.js';
import { openApp, openMarket } from './db.js';
import { createGroup } from './groups.js';
import { createHypothesis, InputError } from './journal.js';
import { HYP, listMarks, saveMark, securityMarks, securityTraits } from './marks.js';
import { createPortfolio } from './portfolio.js';
import { sources } from './schema/app.js';
import { securities } from './schema/market.js';

describe('a mark as a sign', () => {
	it('the first letter of the name; a circle for a portfolio, a square for a group', () => {
		expect(firstLetter('  «Основной»')).toBe('О');
		expect(firstLetter('2027-Q1')).toBe('2');
		expect(autoMark('portfolio', 1, 'Main')).toMatchObject({ glyph: 'M', frame: 'circle', fill: 'solid' });
		expect(autoMark('group', 1, 'ИИ').frame).toBe('square');
	});
	it('a typed glyph: three signs at most, an emoji flag is one; a bank icon by its name', () => {
		expect(cleanGlyph(' Q1x7 ')).toBe('Q1x');
		expect(cleanGlyph('🇮🇱🇺🇸')).toBe('🇮🇱🇺🇸');
		expect(cleanGlyph('i:rocket')).toBe('i:rocket');
		expect(cleanGlyph('i:Bad Name')).toBeNull();
		expect(cleanGlyph('  ')).toBeNull();
		expect(isText('Q1')).toBe(true);
		expect(isText('🚀')).toBe(false);
	});
});

function setup() {
	const app = openApp(':memory:');
	const market = openMarket(':memory:');
	const add = (symbol: string) =>
		market.db.insert(securities).values({ symbol, exchangeCode: 'NASDAQ', nameEn: symbol, type: 'stock', currency: 'USD', priceUnit: 'USD', search: symbol.toLowerCase() }).returning().get().id;
	const sourceId = app.db.select().from(sources).where(eq(sources.name, "Barron's")).get()!.id;
	const hyp = (securityId: number) =>
		createHypothesis(app.db, market.sqlite, { sourceId, securityId, signalType: 'recommendation', direction: 'long', thesis: 'A thesis long enough', invalidation: 'It falls', horizon: 'none' }, new Date('2026-11-02T09:00:00Z'));
	const hold = (portfolioId: number, sec: number, symbol: string, stage: string) =>
		app.sqlite.prepare(`insert into positions (portfolio_id, security_id, symbol, security_name, exchange_code, currency, price_unit, stage, opened_at) values (?, ?, ?, ?, 'NASDAQ', 'USD', 'USD', ?, '2026-11-02')`).run(portfolioId, sec, symbol, symbol, stage);
	return { app, market, add, hyp, hold };
}

describe('marks in the journal', () => {
	it('every portfolio and group has one; the choice of the owner is kept, reset returns the automatic one', () => {
		const s = setup();
		const p = createPortfolio(s.app.sqlite, { name: 'Основной', kind: 'real', currency: 'ILS' });
		const g = createGroup(s.app.sqlite, { name: 'ИИ-корзина' });
		const defs = listMarks(s.app.sqlite);
		expect(defs.find((d) => d.key === `portfolio:${p.id}`)).toMatchObject({ glyph: 'О', frame: 'circle', show: true, auto: true });
		expect(defs.find((d) => d.key === `group:${g}`)).toMatchObject({ glyph: 'И', frame: 'square', show: true });
		expect(defs.filter((d) => d.type === 'system').map((d) => d.name)).toEqual(['Открытая гипотеза', 'Рекомендация', 'Целевая цена', 'Мнение', 'Новость', 'Высокие дивиденды']);
		const saved = saveMark(s.app.sqlite, { type: 'portfolio', id: p.id, glyph: '🇮🇱', color: 'teal', frame: 'none', label: ' долгосрок ' });
		expect(saved).toMatchObject({ glyph: '🇮🇱', color: 'teal', frame: 'none', label: 'долгосрок', auto: false, show: true });
		expect(() => saveMark(s.app.sqlite, { type: 'portfolio', id: p.id, color: 'neon' })).toThrow(InputError);
		expect(() => saveMark(s.app.sqlite, { type: 'portfolio', id: 999, glyph: 'A' })).toThrow(InputError);
		expect(saveMark(s.app.sqlite, { type: 'portfolio', id: p.id, reset: true })).toMatchObject({ glyph: 'О', color: defs[0].color, label: null, auto: true });
	});

	it('next to a security: the portfolios that hold or plan it and its open hypotheses; hidden marks stay out', () => {
		const s = setup();
		const [a, b] = [s.add('AAA'), s.add('BBB')];
		const p = createPortfolio(s.app.sqlite, { name: 'Основной', kind: 'real', currency: 'ILS' });
		const v = createPortfolio(s.app.sqlite, { name: 'Проба', kind: 'virtual', currency: 'USD' });
		s.hold(p.id, a, 'AAA', 'holding');
		s.hold(v.id, a, 'AAA', 'plan_buy');
		s.hold(p.id, b, 'BBB', 'closed');
		const [h1, h2] = [s.hyp(a), s.hyp(a)];
		s.hyp(b);
		const g = createGroup(s.app.sqlite, { name: 'ИИ', hypothesisIds: [h1.id, h2.id] });
		expect(securityMarks(s.app.sqlite)).toEqual({
			[a]: [{ k: `portfolio:${p.id}`, s: 'hold' }, { k: `portfolio:${v.id}`, s: 'plan_buy' }, { k: `group:${g}`, s: 'open', n: 2 }],
			[b]: [{ k: HYP, s: 'open' }]
		});
		saveMark(s.app.sqlite, { type: 'group', id: g, show: false });
		saveMark(s.app.sqlite, { type: 'portfolio', id: v.id, show: false });
		expect(securityMarks(s.app.sqlite)[a]).toEqual([{ k: `portfolio:${p.id}`, s: 'hold' }]);
		const defs = listMarks(s.app.sqlite);
		const d = defs.find((x) => x.key === `portfolio:${p.id}`)!;
		expect(markText(d, { k: d.key, s: 'hold' })).toBe('Основной: в портфеле');
		expect(markText({ ...d, label: 'долгосрок' }, { k: d.key, s: 'plan_sell' }, true)).toBe('Основной: held · want to sell — долгосрок');
		expect(markText(defs.find((x) => x.key === HYP)!, { k: HYP, s: 'open', n: 2 })).toBe('Открытая гипотеза ×2');
		expect(markText(defs.find((x) => x.key === 'system:4')!, null)).toBe('Мнение');
	});

	it('a high dividend yield: the payments of a year over the last close, from 4%', () => {
		const s = setup();
		const [a, b, c] = [s.add('AAA'), s.add('BBB'), s.add('CCC')];
		const m = s.market.sqlite;
		const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
		for (const id of [a, b, c]) for (const [d, p] of [[day(400), 100], [day(1), 100]] as const) m.prepare(`insert into market_prices_daily (security_id, date, close, provider_code) values (?, ?, ?, 'test')`).run(id, d, p);
		const cols = (m.prepare(`pragma table_info(market_corporate_actions)`).all() as { name: string; notnull: number; dflt_value: unknown; pk: number }[]).filter((x) => x.notnull && x.dflt_value === null && !x.pk).map((x) => x.name);
		const pay = (id: number, d: string, amount: number) => {
			const v: Record<string, unknown> = { security_id: id, kind: 'dividend', ex_date: d, amount, provider_code: 'test' };
			const names = [...new Set([...Object.keys(v), ...cols])];
			m.prepare(`insert into market_corporate_actions (${names.join(',')}) values (${names.map(() => '?').join(',')})`).run(...names.map((n) => v[n] ?? 'test'));
		};
		pay(a, day(200), 3);
		pay(a, day(20), 2.5);
		pay(b, day(100), 2);
		pay(c, day(380), 9);
		expect(securityTraits(m, [a, b, c])).toEqual({ [a]: { dy: 5.5 } });
		expect(securityTraits(m, [])).toEqual({});
	});
});

describe('a strategy has its own sign', () => {
	it('a diamond in the strategy\'s colour; the shares bought for it are marked wherever the security stands', () => {
		const { app, market, add } = setup();
		const sec = add('SSS');
		const other = add('OOO');
		const p = createPortfolio(app.sqlite, { name: 'Основной', kind: 'real', currency: 'USD' });
		const paper = createPortfolio(app.sqlite, { name: 'Бумажный', kind: 'virtual', currency: 'USD' });
		const [quarter, dividend] = app.sqlite.prepare('select id from strategies order by sort_order').all().map((x) => (x as { id: number }).id);
		const pos = (portfolioId: number, security: number, symbol: string) =>
			Number(app.sqlite.prepare(`insert into positions (portfolio_id, security_id, symbol, security_name, exchange_code, currency, price_unit, stage, opened_at) values (?, ?, ?, ?, 'NASDAQ', 'USD', 'USD', 'holding', '2026-11-02')`).run(portfolioId, security, symbol, symbol).lastInsertRowid);
		const ev = app.sqlite.prepare(`insert into position_events (position_id, kind, date, qty, price, currency, strategy_id) values (?, ?, ?, ?, 100, 'USD', ?)`);
		const a = pos(p.id, sec, 'SSS');
		ev.run(a, 'buy', '2026-11-02', 10, quarter);
		ev.run(a, 'buy', '2026-11-03', 5, dividend);
		// the quarterly lot is sold out: its sign goes, the dividend one stays
		ev.run(a, 'sell', '2026-11-10', 10, quarter);
		const b = pos(paper.id, other, 'OOO');
		ev.run(b, 'buy', '2026-11-02', 10, quarter);

		const defs = listMarks(app.sqlite);
		const d = defs.find((x) => x.key === `strategy:${dividend}`)!;
		expect(d).toMatchObject({ type: 'strategy', name: 'Дивидендная', frame: 'diamond', glyph: 'i:hand-coins', color: 'teal', show: true });
		const by = securityMarks(app.sqlite, defs, market.sqlite);
		expect(by[sec].map((m) => m.k)).toEqual([`portfolio:${p.id}`, `strategy:${dividend}`]);
		// a paper portfolio's purchase is not a strategy's
		expect(by[other].map((m) => m.k)).toEqual([`portfolio:${paper.id}`]);
		expect(markText(d, by[sec][1])).toBe('Стратегия: Дивидендная');
	});
	it('its colour is the strategy\'s own; its icons are not given to a portfolio', () => {
		const { app } = setup();
		const p = createPortfolio(app.sqlite, { name: 'Основной', kind: 'real', currency: 'USD' });
		const id = (app.sqlite.prepare(`select id from strategies where name = 'Свинг'`).get() as { id: number }).id;
		expect(saveMark(app.sqlite, { type: 'strategy', id, glyph: 'i:dices', color: 'red' })).toMatchObject({ glyph: 'i:dices', color: 'red', frame: 'diamond' });
		expect((app.sqlite.prepare('select color from strategies where id = ?').get(id) as { color: string }).color).toBe('red');
		expect(() => saveMark(app.sqlite, { type: 'portfolio', id: p.id, glyph: 'i:dices' })).toThrow(InputError);
		expect(saveMark(app.sqlite, { type: 'portfolio', id: p.id, glyph: 'i:rocket' }).glyph).toBe('i:rocket');
	});
});
