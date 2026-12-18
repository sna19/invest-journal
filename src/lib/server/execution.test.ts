import { describe, expect, it } from 'vitest';
import { openApp, openMarket } from './db.js';
import { addEvent, createPortfolio } from './portfolio.js';
import { placeOrder } from './protection.js';
import { executionView } from './execution.js';

// fictional shares and numbers only
describe('owner 18.12.2026: how the broker filled the stops', () => {
	it('each stop sale against its level, its limit and the day: fair, gap, slippage, under the limit, late, over the stop', () => {
		const app = openApp(':memory:').sqlite;
		const market = openMarket(':memory:').sqlite;
		const p = createPortfolio(app, { name: 'Broker A', currency: 'USD' });
		const sec = market.prepare(`insert into ref_securities (exchange_code, type, symbol, name_en, currency, price_unit, search) values ('NYSE', 'stock', ?, ?, 'USD', 'USD', ?) returning id`);
		const bar = market.prepare(`insert into market_prices_daily (security_id, date, open, low, high, close, provider_code) values (?, ?, ?, ?, ?, ?, 'test')`);
		/** a share bought at 100 on 1 June, a stop placed that day, the sale's day bar [open, low, high, close] */
		function stock(sym: string, order: Record<string, unknown>, days: [string, number, number, number, number][], sale: { date: string; price: number; reason?: string }) {
			const id = (sec.get(sym, sym, sym.toLowerCase()) as { id: number }).id;
			bar.run(id, '2026-06-01', 100, 100, 100, 100);
			for (const [d, o, l, h, c] of days) bar.run(id, d, o, l, h, c);
			const buy = addEvent(app, market, { portfolioId: p.id, securityId: id, kind: 'buy', date: '2026-06-01', qty: 10, price: 100, fee: 0, confirm: true });
			placeOrder(app, { positionId: buy.positionId, price: 100, ...order }, '2026-06-01');
			addEvent(app, market, { portfolioId: p.id, positionId: buy.positionId, kind: 'sell', date: sale.date, qty: 10, price: sale.price, fee: 0, confirm: true, review: sale.reason ? { reason: sale.reason, followed: true } : undefined });
		}
		stock('OKK', { type: 'fixed', stop: 90 }, [['2026-06-03', 95, 89, 96, 90]], { date: '2026-06-03', price: 89.8 });
		stock('GAP', { type: 'fixed', stop: 90 }, [['2026-06-03', 80, 79, 82, 81]], { date: '2026-06-03', price: 79.9 });
		stock('SLP', { type: 'fixed', stop: 90 }, [['2026-06-03', 95, 85, 96, 87]], { date: '2026-06-03', price: 86 });
		stock('LIM', { type: 'fixed', stop: 90, limit: 88 }, [['2026-06-03', 95, 85, 96, 87]], { date: '2026-06-03', price: 86.5 });
		stock('LAT', { type: 'fixed', stop: 90 }, [['2026-06-02', 95, 89, 96, 91], ['2026-06-03', 91, 88, 92, 88]], { date: '2026-06-03', price: 88.5 });
		stock('EAR', { type: 'fixed', stop: 90 }, [['2026-06-03', 95, 92, 96, 93]], { date: '2026-06-03', price: 93 });
		// over the stop all day and sold with its own reason — not a stop sale, not counted
		stock('MAN', { type: 'fixed', stop: 90 }, [['2026-06-03', 95, 92, 96, 93]], { date: '2026-06-03', price: 93, reason: 'changed_mind' });
		// a trailing 10% from 100, the close went to 110: the level 99; sold at 98.9 the next day
		stock('TRL', { type: 'trail', trailPct: 10 }, [['2026-06-02', 105, 104, 111, 110], ['2026-06-03', 105, 98, 106, 99]], { date: '2026-06-03', price: 98.9 });
		// a take-profit fill is the other leg, not the stop
		stock('TPF', { type: 'fixed', stop: 90, takeProfit: 120 }, [['2026-06-03', 115, 114, 121, 120]], { date: '2026-06-03', price: 120 });

		const v = executionView(app, market);
		const by = Object.fromEntries(v.sales.map((s) => [s.symbol, s]));
		expect(Object.keys(by).sort()).toEqual(['EAR', 'GAP', 'LAT', 'LIM', 'OKK', 'SLP', 'TRL']);
		expect(by.OKK).toMatchObject({ verdict: 'ok', level: 90, fair: 90, deviationPct: -0.22 });
		expect(by.GAP).toMatchObject({ verdict: 'gap', fair: 80, deviationPct: -0.12, vsStopPct: -11.22 });
		expect(by.SLP).toMatchObject({ verdict: 'slip', deviationPct: -4.44, money: -40 });
		// the cycle: bought at 100, the stop 10% under, sold at 86 — −14%, −140
		expect(by.SLP).toMatchObject({ buyPrice: 100, firstBuy: '2026-06-01', pnlPct: -14, pnlMoney: -140 });
		// the candle: the wick from the lowest to the highest while held; the result in risks (−14 / 10)
		expect(by.SLP).toMatchObject({ heldLow: 85, heldHigh: 100, r: -1.4, target: null });
		// the trailing level 99 is still under the purchase at 100: −1.1 / 1
		expect(by.TRL.r).toBeCloseTo(-1.1, 6);
		expect(by.LIM).toMatchObject({ verdict: 'limit', limit: 88 });
		expect(by.LAT).toMatchObject({ verdict: 'late', touchedOn: '2026-06-02' });
		expect(by.EAR.verdict).toBe('early');
		expect(by.TRL).toMatchObject({ verdict: 'ok', type: 'trail', level: 99 });

		const [b] = v.brokers;
		expect(b).toMatchObject({ portfolio: 'Broker A', n: 7, ok: 2, gap: 1, slip: 1, limit: 1, late: 1, early: 1 });
		// fair: OKK, TRL, GAP of the 6 judged (the one over the stop is asked about, not judged)
		expect(b.reliability).toBe(50);
		expect(b.worstDeviationPct).toBeCloseTo(-4.44, 2);
		// by portfolio
		expect(executionView(app, market, { portfolioId: p.id + 1 }).sales).toEqual([]);
	});
});
