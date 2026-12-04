import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { listEntries } from './diary.js';
import { dayList } from './ideas.js';
import { InputError } from './journal.js';
import { addCash, addEvent, createPortfolio } from './portfolio.js';
import { assignStrategy, listStrategies, saveStrategy } from './strategies.js';
import { createPickList, deletePickList, nameFlag, setFlag, setInPickList, setTrendWatch, trendWatches } from './picklists.js';
import { pickTrendMessage, pickTrendSignals, securityTrend, skipPickTrend, skipTrend, trendMessage, trendSignals } from './trends.js';

const NOW = new Date('2026-12-04T15:00:00Z');
const day = (i: number) => new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
const ramp = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 1)) / n);
const flat = (n: number, v: number) => Array.from({ length: n }, () => v);

/** Shares in shekels with the closes given, day after day from the 1st of January 2025; «today» is the last close. */
function setup(prices: Record<string, number[]>) {
	const app = openApp(':memory:').sqlite;
	const market = openMarket(':memory:').sqlite;
	const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('TASE', 'stock', ?, ?, 'ILS', 'ILS', ?) returning id`);
	const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
	const ids: Record<string, number> = {};
	let n = 0;
	for (const [s, closes] of Object.entries(prices)) {
		ids[s] = (sec.get(s, s, s.toLowerCase()) as { id: number }).id;
		closes.forEach((c, i) => px.run(ids[s], day(i), c, c, c));
		n = Math.max(n, closes.length);
	}
	const today = day(n - 1);
	const p = createPortfolio(app, { name: 'Основной', kind: 'real', currency: 'ILS' });
	addCash(app, market, p.id, { kind: 'deposit', date: day(1), amount: 1_000_000, currency: 'ILS' }, NOW);
	/** bought at the close of day `i` */
	const buy = (s: string, qty: number, strategy: number, i = 5) => {
		const e = addEvent(app, market, { portfolioId: p.id, securityId: ids[s], kind: 'buy', date: day(i), qty, price: prices[s][i], confirm: true }, NOW);
		assignStrategy(app, [e.eventId], strategy);
		return e;
	};
	const sell = (positionId: number, qty: number, date: string, price: number) => addEvent(app, market, { positionId, kind: 'sell', date, qty, price, confirm: true }, NOW);
	return { app, market, ids, p, today, buy, sell };
}

// a long fall, a base, then closes over the slow line: the turn up of what is held for years
const TURN_UP = [...ramp(300, 200, 100), ...flat(40, 100), 150, 151, 152];
// a rise, then two closes under EMA50: the early turn down of a swing trade
const RISE = ramp(120, 100, 160);

describe('a turn of the trend as a strategy\'s tactic', () => {
	it('the rule is a strategy\'s: long or swing, nothing else; without a rule nothing is said', () => {
		const s = setup({ UP: TURN_UP });
		const none = saveStrategy(s.app, { name: 'Без правила' });
		expect(() => saveStrategy(s.app, { name: 'Х', trendKind: 'fast' })).toThrow(InputError);
		s.buy('UP', 100, none);
		expect(trendSignals(s.app, s.market, s.today)).toEqual([]);
		saveStrategy(s.app, { id: none, trendKind: 'long' });
		expect(listStrategies(s.app).find((x) => x.id === none)!.trendKind).toBe('long');
		expect(trendSignals(s.app, s.market, s.today)).toHaveLength(1);
		saveStrategy(s.app, { id: none, trendKind: '' });
		expect(trendSignals(s.app, s.market, s.today)).toEqual([]);
	});

	it('long: a turn up says «add» — a fifth of the position; a purchase since the turn answers it', () => {
		const s = setup({ UP: TURN_UP });
		const long = saveStrategy(s.app, { name: 'Долгосрочные акции', trendKind: 'long' });
		const e = s.buy('UP', 100, long);
		const [t] = trendSignals(s.app, s.market, s.today);
		expect(t).toMatchObject({ advice: 'add', speed: 'long', lines: [50, 200], confirm: 3, addPct: 20, qty: 20, symbol: 'UP', strategy: 'Долгосрочные акции' });
		expect(t.turn).toMatchObject({ dir: 'up', stage: 'early', sincePrice: 150, days: 0 });
		expect(t.key).toBe(`trend|${e.positionId}|up|${t.turn.since}|early`);
		expect(t.add).toMatchObject({ status: 'buy', why: null });
		expect(t.amount).toBe(20 * 152);
		expect(t.gapPct).toBeGreaterThan(0);
		expect(dayList(s.app, s.market, s.today).trends.map((x) => x.key)).toEqual([t.key]);
		const m = trendMessage(t);
		expect(m.title).toBe('UP: разворот вверх — ранний сигнал');
		expect(m.body).toContain('Цена 3 дня подряд закрылась выше EMA200');
		expect(m.body).toContain('Докупить 20 шт.');
		// bought after the turn began: answered
		s.buy('UP', 20, long, TURN_UP.length - 1);
		expect(trendSignals(s.app, s.market, s.today)).toEqual([]);
	});

	it('long: a turn down is a question, not a sale; the bare «under SMA200» is silent where the strategy watches', () => {
		const s = setup({ DOWN: [...ramp(330, 100, 200), 150, 149, 148] });
		const long = saveStrategy(s.app, { name: 'Долгосрочные акции', trendKind: 'long' });
		s.buy('DOWN', 100, long);
		const [t] = trendSignals(s.app, s.market, s.today);
		expect(t).toMatchObject({ advice: 'review', qty: 0, amount: 0, add: null });
		expect(t.turn).toMatchObject({ dir: 'down', stage: 'early' });
		expect(trendMessage(t).body).toContain('Не продажа');
		expect(dayList(s.app, s.market, s.today).soft.filter((x) => x.kind === 'below_sma')).toEqual([]);
	});

	it('long: a visit under the line and back is not a reversal — nothing is added on the return', () => {
		const up = ramp(330, 100, 200);
		const s = setup({ DIP: [...up, 120, 120, 120], BACK: [...up, 120, 120, 120, 210, 210, 210] });
		const long = saveStrategy(s.app, { name: 'Долгосрочные акции', trendKind: 'long' });
		s.buy('DIP', 100, long);
		s.buy('BACK', 100, long);
		const t = securityTrend(s.market, s.ids.BACK).long!;
		expect(t.state).toBe('up');
		expect(t.turn).toMatchObject({ dir: 'up', kind: 'return', stage: 'confirmed' });
		// the visit itself was a question about the thesis; the return says nothing
		expect(trendSignals(s.app, s.market, s.today).map((x) => [x.symbol, x.advice])).toEqual([['DIP', 'review']]);
	});

	it('swing: a turn down says «leave» — the whole position, at the early stage; a turn up of what is held says nothing', () => {
		const s = setup({ FALL: [...RISE, 140, 139], RISE: [...ramp(100, 160, 100), ...flat(30, 100), 130, 131] });
		const swing = saveStrategy(s.app, { name: 'Свинг-сделки', trendKind: 'swing' });
		const e = s.buy('FALL', 50, swing);
		s.buy('RISE', 50, swing);
		const list = trendSignals(s.app, s.market, s.today);
		expect(list.map((x) => [x.symbol, x.advice])).toEqual([['FALL', 'sell']]);
		expect(list[0]).toMatchObject({ qty: 50, lines: [20, 50], confirm: 2, add: null });
		expect(list[0].gainPct).toBeGreaterThan(0);
		expect(trendMessage(list[0]).body).toContain('Выйти из сделки: 50 шт.');
		// «держу — потому что…» answers the stage it was said at and goes into the diary
		expect(() => skipTrend(s.app, s.market, list[0].key, ' ')).toThrow(InputError);
		expect(() => skipTrend(s.app, s.market, 'trend|1|side|2026-01-01|early', 'x')).toThrow(InputError);
		skipTrend(s.app, s.market, list[0].key, 'жду подтверждения');
		expect(trendSignals(s.app, s.market, s.today)).toEqual([]);
		const note = listEntries(s.app, s.market, {}).items[0];
		expect(note.html).toContain('Разворот вниз FALL (ранний) — без сделки: жду подтверждения');
		expect(note.links.map((l) => l.type).sort()).toContain('position');
		expect(listEntries(s.app, s.market, { own: true }).items).toEqual([]);
		expect(e.positionId).toBeGreaterThan(0);
	});

	it('swing: the confirmation asks again after the early stage was passed; a sale answers the turn whole', () => {
		const closes = [...RISE, 140, 139, ...ramp(20, 138, 110)];
		const s = setup({ FALL: closes });
		const swing = saveStrategy(s.app, { name: 'Свинг-сделки', trendKind: 'swing' });
		const e = s.buy('FALL', 50, swing);
		const [t] = trendSignals(s.app, s.market, s.today);
		expect(t.turn.stage).toBe('confirmed');
		// the early stage of this very turn was passed with a reason: the confirmation is a new word
		skipTrend(s.app, s.market, t.key.replace('|confirmed', '|early'), 'жду подтверждения');
		expect(trendSignals(s.app, s.market, s.today).map((x) => x.key)).toEqual([t.key]);
		expect(trendMessage(t).title).toBe('FALL: разворот вниз — подтверждён');
		expect(trendMessage(t).body).toContain('EMA20 ниже EMA50');
		s.sell(e.positionId, 25, s.today, 110);
		expect(trendSignals(s.app, s.market, s.today)).toEqual([]);
	});

	it('a turn stops being news in time; the card of a security shows its trend at both speeds', () => {
		const s = setup({ OLD: [...RISE, 140, 139, ...ramp(20, 138, 110), ...flat(60, 105)] });
		const swing = saveStrategy(s.app, { name: 'Свинг-сделки', trendKind: 'swing' });
		s.buy('OLD', 50, swing);
		expect(trendSignals(s.app, s.market, s.today)).toEqual([]);
		const t = securityTrend(s.market, s.ids.OLD);
		expect(t.swing).toMatchObject({ state: 'down', speed: 'swing' });
		expect(t.long).toBeNull(); // not enough history for the slow lines
	});
});
describe('a turn up of a picked security', () => {
	it('is watched by a flag or a list the owner chose, at its speed; what is held is left to its strategy', () => {
		const s = setup({ UP: TURN_UP, BACK: [...ramp(150, 100, 200), 170, 171, 205, 206], HELD: TURN_UP, PLAIN: TURN_UP });
		expect(pickTrendSignals(s.app, s.market, s.today)).toEqual([]);
		setFlag(s.app, s.ids.UP, 'green');
		setFlag(s.app, s.ids.HELD, 'green');
		setFlag(s.app, s.ids.PLAIN, 'red');
		const list = createPickList(s.app, 'Свинг-кандидаты', [s.ids.BACK]);
		// picked, flagged, listed — and not watched until asked
		expect(pickTrendSignals(s.app, s.market, s.today)).toEqual([]);
		expect(() => setTrendWatch(s.app, 'flag:pink', 'long')).toThrow(InputError);
		expect(() => setTrendWatch(s.app, 'list:999', 'long')).toThrow(InputError);
		expect(() => setTrendWatch(s.app, 'flag:green', 'fast')).toThrow(InputError);
		nameFlag(s.app, 'green', 'ждёт разворота');
		setTrendWatch(s.app, 'flag:green', 'long');
		setTrendWatch(s.app, `list:${list}`, 'swing');
		expect(trendWatches(s.app)).toEqual({ 'flag:green': 'long', [`list:${list}`]: 'swing' });
		const long = saveStrategy(s.app, { name: 'Долгосрочные акции', trendKind: 'long' });
		s.buy('HELD', 10, long);
		const got = pickTrendSignals(s.app, s.market, s.today);
		// UP by the flag at the long speed (a reversal); BACK by the list at the swing speed (a return to the trend);
		// HELD is its strategy's business, PLAIN's flag is not watched
		expect(got.map((x) => [x.symbol, x.speed, x.turn.kind, x.turn.stage])).toEqual([
			['BACK', 'swing', 'return', 'confirmed'],
			['UP', 'long', 'reversal', 'early']
		]);
		expect(got[1]).toMatchObject({ lines: [50, 200], via: [{ kind: 'flag', id: 'green', label: 'ждёт разворота' }], plannedPositionId: null });
		expect(got[1].key).toBe(`trendp|${s.ids.UP}|long|${got[1].turn.since}|early`);
		expect(dayList(s.app, s.market, s.today).pickTrends.map((x) => x.symbol)).toEqual(['BACK', 'UP']);
		expect(pickTrendMessage(got[1]).title).toBe('UP: разворот вверх — ранний сигнал');
		expect(pickTrendMessage(got[0]).title).toBe('BACK: вернулась в тренд — подтверждён');
		// watched at both speeds, a security still speaks once — and names both ways it is watched
		setInPickList(s.app, list, [s.ids.UP], true);
		const both = pickTrendSignals(s.app, s.market, s.today).filter((x) => x.symbol === 'UP');
		expect(both).toHaveLength(1);
		expect(both[0].via.map((v) => v.kind).sort()).toEqual(['flag', 'list']);
		setInPickList(s.app, list, [s.ids.UP], false);
		// passed with a reason: into the diary of the security
		expect(() => skipPickTrend(s.app, s.market, got[1].key, '')).toThrow(InputError);
		skipPickTrend(s.app, s.market, got[1].key, 'дорого, жду отчёта');
		expect(pickTrendSignals(s.app, s.market, s.today).map((x) => x.symbol)).toEqual(['BACK']);
		expect(listEntries(s.app, s.market, {}).items[0].html).toContain('Разворот вверх UP (ранний) — не покупаю: дорого, жду отчёта');
		// the watch is taken off; a deleted list takes its watch with it
		setTrendWatch(s.app, 'flag:green', null);
		deletePickList(s.app, list);
		expect(trendWatches(s.app)).toEqual({});
		expect(pickTrendSignals(s.app, s.market, s.today)).toEqual([]);
	});
});

