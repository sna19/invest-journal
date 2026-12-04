import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { addPctOf, dipMessage, dipSignals, peakOf, skipDip } from './dips.js';
import { cleanSignalSettings, writeSignalSettings } from './ideas.js';
import { InputError } from './journal.js';
import { addCash, addEvent, createPortfolio } from './portfolio.js';
import { assignStrategy, listStrategies, saveStrategy } from './strategies.js';

const NOW = new Date('2026-06-29T15:00:00Z');
const day = (i: number) => new Date(Date.UTC(2025, 10, 1) + i * 86_400_000).toISOString().slice(0, 10);
const LAST = 240;
const TODAY = day(LAST);

/** A fund and a share that rose to 100 on day 180 and fell since: the fund to `fundNow`, the share to `shareNow`. */
function setup(fundNow: number, shareNow: number, cash = 100_000) {
	const app = openApp(':memory:').sqlite;
	const market = openMarket(':memory:').sqlite;
	const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('NYSE_ARCA', ?, ?, ?, 'USD', 'USD', ?) returning id`);
	const id = (type: string, s: string) => (sec.get(type, s, s, s.toLowerCase()) as { id: number }).id;
	const fund = id('etf', 'VTI');
	const share = id('stock', 'AAA');
	const px = market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
	const path = (now: number) => (i: number) => (i <= 180 ? 70 + (30 * i) / 180 : 100 - ((100 - now) * (i - 180)) / (LAST - 180));
	for (const [s, f] of [[fund, path(fundNow)], [share, path(shareNow)]] as const) for (let i = 0; i <= LAST; i++) px.run(s, day(i), f(i), f(i), f(i));
	const p = createPortfolio(app, { name: 'Основной', kind: 'real', currency: 'USD' });
	addCash(app, market, p.id, { kind: 'deposit', date: day(1), amount: cash + 20_000, currency: 'USD' }, NOW);
	const buy = (securityId: number, date: string, qty: number, price: number) => addEvent(app, market, { portfolioId: p.id, securityId, kind: 'buy', date, qty, price }, NOW);
	const long = listStrategies(app).find((x) => x.name === 'Долгосрочные ETF')!.id;
	const f0 = buy(fund, day(10), 100, 72);
	const s0 = buy(share, day(10), 100, 72);
	assignStrategy(app, [f0.eventId, s0.eventId], long);
	return { app, market, fund, share, p, buy, long, f0, s0 };
}

describe('adding on a dip', () => {
	it('the year\'s highest close is the peak; a fund adds as deep as the step, a share half of it', () => {
		const bars = Array.from({ length: 200 }, (_, i) => ({ date: day(i), close: i === 150 ? 100 : 80 }));
		expect(peakOf(bars)).toMatchObject({ peak: 100, peakDate: day(150) });
		expect(peakOf(bars.slice(0, 50))).toBeNull();
		expect([addPctOf(20, true), addPctOf(25, false)]).toEqual([20, 12.5]);
		expect(cleanSignalSettings({ dipEtf: '20, 10, x, 10, 95', dipStock: [35, 15] })).toMatchObject({ dipEtf: [10, 20], dipStock: [15, 35] });
	});

	it('is silent until the tactic is on; then the deepest step reached speaks once', () => {
		const s = setup(84, 84);
		expect(dipSignals(s.app, s.market, TODAY)).toEqual([]);
		saveStrategy(s.app, { id: s.long, dipOn: true });
		const list = dipSignals(s.app, s.market, TODAY);
		// −16%: the fund is past its −15% step; the share has just passed its first one, −15%
		expect(list.map((d) => [d.symbol, d.step, d.depthPct, d.status, d.addPct, d.qty])).toEqual([
			['VTI', 15, 16, 'buy', 15, 15],
			['AAA', 15, 16, 'buy', 7.5, 8]
		]);
		const vti = list[0];
		// bought at 72, now 84: nobody is under water — no caution
		expect(list.map((d) => d.caution)).toEqual([null, null]);
		expect(vti).toMatchObject({ key: `dip|${s.f0.positionId}|15|${day(180)}`, peak: 100, peakDate: day(180), fund: true, strategy: 'Долгосрочные ETF', amount: 15 * 84, cut: [] });
		expect(vti.newAvg).toBeCloseTo((72 * 100 + 84 * 15) / 115, 6);
		expect(dipMessage(vti)).toMatchObject({ title: 'VTI: −16% от максимума года', url: '/signals', tag: vti.key });
		// passed with a reason: the step is silent, the reason is in the diary
		expect(() => skipDip(s.app, s.market, vti.key, ' ')).toThrow(InputError);
		expect(() => skipDip(s.app, s.market, 'dip|x', 'жду')).toThrow(InputError);
		skipDip(s.app, s.market, vti.key, 'жду −20%');
		// a step passed answers the shallower ones too: the fund is silent until it falls to the next step
		expect(dipSignals(s.app, s.market, TODAY).map((d) => [d.symbol, d.step])).toEqual([['AAA', 15]]);
		expect((s.app.prepare(`select count(*) as n from journal_entries where body like '%VTI%'`).get() as { n: number }).n).toBe(1);
		// a purchase made after the step was reached answers it and every shallower one
		s.buy(s.share, TODAY, 8, 84);
		expect(dipSignals(s.app, s.market, TODAY)).toEqual([]);
	});

	it('is cut to the money at hand, and says so when there is not enough for one share', () => {
		const s = setup(79, 100, 500);
		saveStrategy(s.app, { id: s.long, dipOn: true });
		writeSignalSettings(s.app, { dipEtf: '10, 20' });
		// −21%: the step −20% wants 20 shares of 79 = 1580; the portfolio holds 20 000 + 500 − 14 400 = 6 100
		const [d] = dipSignals(s.app, s.market, TODAY);
		expect(d).toMatchObject({ symbol: 'VTI', step: 20, status: 'buy', qty: 20, cut: [] });
		addCash(s.app, s.market, s.p.id, { kind: 'withdraw', date: day(200), amount: 6000, currency: 'USD' }, NOW);
		expect(dipSignals(s.app, s.market, TODAY)[0]).toMatchObject({ status: 'buy', qty: 1, cut: ['cash'], cash: 100, wanted: 1580 });
		addCash(s.app, s.market, s.p.id, { kind: 'withdraw', date: day(201), amount: 60, currency: 'USD' }, NOW);
		const no = dipSignals(s.app, s.market, TODAY)[0];
		expect(no).toMatchObject({ status: 'nocash', qty: 0, cash: 40 });
		expect(dipMessage(no).body).toContain('денег в портфеле');
	});

	it('holds a single share back at its ceiling in the portfolio; a fund may be the core', () => {
		// the share is nearly the whole portfolio: no money beside it
		const s = setup(100, 70, -5500);
		saveStrategy(s.app, { id: s.long, dipOn: true });
		const list = dipSignals(s.app, s.market, TODAY);
		expect(list.map((d) => [d.symbol, d.step, d.status, d.why])).toEqual([['AAA', 25, 'blocked', 'weight']]);
		// a share far under the owner's own price is said so; a fund is not
		const deep = setup(55, 55);
		saveStrategy(deep.app, { id: deep.long, dipOn: true });
		expect(dipSignals(deep.app, deep.market, TODAY).map((d) => [d.symbol, d.caution])).toEqual([['VTI', null], ['AAA', 'loss']]);
	});
	it('a strategy may wait for the fall to stop: the step is shown as waiting, and says «buy» once the price is back over EMA50', () => {
		const s = setup(84, 84);
		saveStrategy(s.app, { id: s.long, dipOn: true });
		// without the wait nothing changes: the step speaks while the price is under it
		expect(dipSignals(s.app, s.market, TODAY).find((x) => x.securityId === s.fund)).toMatchObject({ status: 'buy', trend: null, deepestPct: 16 });
		saveStrategy(s.app, { id: s.long, dipWait: true });
		expect(listStrategies(s.app).find((x) => x.id === s.long)!.dipWait).toBe(true);
		// still falling: under EMA50 — the step waits, with the quantity it will ask for
		const falling = dipSignals(s.app, s.market, TODAY).find((x) => x.securityId === s.fund)!;
		expect(falling).toMatchObject({ status: 'wait', step: 15, qty: 15 });
		expect(falling.trend!.state).toBe('down');
		expect(falling.trend!.gapPct).toBeLessThan(0);
		// the price turns: a few closes back over EMA50. It stands higher than its low — the step reached in the fall still speaks
		const px = s.market.prepare(`insert into market_prices_daily (security_id, date, low, high, close, provider_code) values (?, ?, ?, ?, ?, 'test')`);
		for (let i = 1; i <= 3; i++) px.run(s.fund, day(LAST + i), 93, 93, 93);
		const turned = dipSignals(s.app, s.market, day(LAST + 3)).find((x) => x.securityId === s.fund)!;
		expect(turned).toMatchObject({ status: 'buy', step: 15, depthPct: 7, deepestPct: 16 });
		expect(turned.trend!.state).toBe('early_up');
		// most of the way back to the peak: no dip any more
		for (let i = 4; i <= 6; i++) px.run(s.fund, day(LAST + i), 97, 97, 97);
		expect(dipSignals(s.app, s.market, day(LAST + 6)).find((x) => x.securityId === s.fund)).toBeUndefined();
	});
});
