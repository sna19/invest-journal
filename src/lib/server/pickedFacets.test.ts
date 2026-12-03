import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openApp, openMarket } from './db.js';
import { createGroup } from './groups.js';
import { createHypothesis } from './journal.js';
import { saveMark } from './marks.js';
import { pickedFacets } from './pickedFacets.js';
import { createPortfolio } from './portfolio.js';
import { sources } from './schema/app.js';
import { securities } from './schema/market.js';

describe('what a picked security is found by', () => {
	it('its kind, the portfolios that hold it and the groups of its open hypotheses — whatever marks are hidden', () => {
		const app = openApp(':memory:');
		const market = openMarket(':memory:');
		const add = (symbol: string, type: string, exchangeCode = 'NASDAQ') => market.db.insert(securities).values({ symbol, exchangeCode, nameEn: symbol, type, currency: 'USD', priceUnit: 'USD', search: symbol.toLowerCase() }).returning().get().id;
		const amat = add('AMAT', 'stock');
		const nvda = add('NVDA', 'stock');
		const qqq = add('QQQ', 'etf');
		const ewj = add('EWJ', 'etf', 'NYSE_ARCA');
		const sourceId = app.db.select().from(sources).where(eq(sources.name, "Barron's")).get()!.id;
		const hyp = (securityId: number) => createHypothesis(app.db, market.sqlite, { sourceId, securityId, signalType: 'recommendation', direction: 'long', thesis: 'A thesis long enough', invalidation: 'It falls', horizon: 'none' }, new Date('2026-11-02T09:00:00Z'));
		const hold = (portfolioId: number, sec: number, symbol: string, stage: string) =>
			app.sqlite.prepare(`insert into positions (portfolio_id, security_id, symbol, security_name, exchange_code, currency, price_unit, stage, opened_at) values (?, ?, ?, ?, 'NASDAQ', 'USD', 'USD', ?, '2026-11-02')`).run(portfolioId, sec, symbol, symbol, stage);
		const main = createPortfolio(app.sqlite, { name: 'Основной', kind: 'real', currency: 'USD' });
		hold(main.id, amat, 'AMAT', 'holding');
		hold(main.id, nvda, 'NVDA', 'plan_buy');
		const h1 = hyp(amat);
		hyp(nvda);
		const g = createGroup(app.sqlite, { name: 'ИИ', hypothesisIds: [h1.id] });
		// the portfolio's mark is switched off: the list still knows where the share is held
		saveMark(app.sqlite, { type: 'portfolio', id: main.id, show: false });

		const f = pickedFacets(app.sqlite, market.sqlite, [amat, nvda, qqq, ewj]);
		expect(f[amat]).toMatchObject({ kind: 'stock', portfolios: [{ id: main.id, name: 'Основной' }], hypotheses: [{ id: g, name: 'ИИ' }], strategies: [] });
		// only planned to buy — not held; its hypothesis stands outside the groups
		expect(f[nvda]).toMatchObject({ kind: 'stock', portfolios: [], hypotheses: [{ id: 0, name: '' }] });
		expect(f[qqq]).toMatchObject({ kind: 'etf', country: null, portfolios: [], hypotheses: [] });
		expect(f[ewj].kind).toBe('country');
		expect(f[ewj].country).toBeTruthy();
	});
});
