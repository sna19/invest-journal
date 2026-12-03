import type Database from 'better-sqlite3';
import { countryFundIds } from './countries.js';
import { HYP, listMarks, securityMarks } from './marks.js';

/**
 * What a picked security can be found by (owner 3.12.2026: «список помеченных стал слишком большим — фильтровать
 * по типам (ETF, акции, региональные стран), по стратегиям — дерево „стратегия → акции“, по бирже — если акции
 * куплены, по гипотезе»): its kind, the portfolios it is held in, the strategies it was bought for and the groups
 * of its open hypotheses. The same things the marks next to a security say — here whatever marks are switched off.
 */
export interface Named {
	id: number;
	name: string;
}
export interface Facets {
	/** a share, a fund, a fund of a country or a region, an index */
	kind: 'stock' | 'etf' | 'country' | 'index';
	country: string | null;
	region: string | null;
	/** held now */
	portfolios: Named[];
	strategies: Named[];
	/** the groups of its open hypotheses; id 0 — a hypothesis outside the groups */
	hypotheses: Named[];
}

export function pickedFacets(app: Database.Database, market: Database.Database, ids: number[]): Record<number, Facets> {
	const defs = listMarks(app).map((d) => ({ ...d, show: true }));
	const name = new Map(defs.map((d) => [d.key, d.name]));
	const by = securityMarks(app, defs, market);
	const funds = new Map(countryFundIds(market).map((f) => [f.id, f]));
	const typeQ = market.prepare('select type from ref_securities where id = ?');
	const out: Record<number, Facets> = {};
	for (const id of ids) {
		const type = (typeQ.get(id) as { type: string } | undefined)?.type ?? 'stock';
		const fund = funds.get(id);
		const f: Facets = { kind: fund ? 'country' : type === 'etf' ? 'etf' : type === 'index' ? 'index' : 'stock', country: fund?.country ?? null, region: fund?.region ?? null, portfolios: [], strategies: [], hypotheses: [] };
		for (const m of by[id] ?? []) {
			const [type, n] = m.k.split(':');
			const named = { id: Number(n), name: name.get(m.k) ?? m.k };
			if (type === 'portfolio' && (m.s === 'hold' || m.s === 'plan_sell')) f.portfolios.push(named);
			else if (type === 'strategy') f.strategies.push(named);
			else if (type === 'group') f.hypotheses.push(named);
			else if (m.k === HYP && !f.hypotheses.some((x) => x.id === 0)) f.hypotheses.push({ id: 0, name: '' });
		}
		out[id] = f;
	}
	return out;
}
