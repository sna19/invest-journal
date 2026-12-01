import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { archiveStrategy, saveStrategy, strategiesFor, strategiesView } from '#lib/server/strategies.js';
import { body, fail } from '#lib/server/respond.js';
import { PERIODS, type PeriodKey } from '#lib/strategies.js';

/**
 * GET ?currency=ILS|USD&portfolio=<id> — the strategies of the real portfolios with their results;
 * GET ?chart=day|week|month|m3|m6|year|all (with the same currency and portfolio) — the strategies compared;
 * GET ?form=1&position=<id> — for the purchase form: the list, and which strategies hold the position's shares.
 */
export function GET({ url }) {
	const app = getApp().sqlite;
	const market = getMarket().sqlite;
	if (url.searchParams.has('form')) return json(strategiesFor(app, market, Number(url.searchParams.get('position')) || null));
	const opts = { currency: url.searchParams.get('currency') === 'USD' ? ('USD' as const) : ('ILS' as const), portfolioId: Number(url.searchParams.get('portfolio')) || null };
	// ?chart=<period> — only the comparison of the strategies over the period
	const chart = url.searchParams.get('chart');
	if (chart) return json(strategiesView(app, market, { ...opts, chart: ([...PERIODS.map((p) => p.key), 'all'] as string[]).includes(chart) ? (chart as PeriodKey | 'all') : 'month' }).chart);
	return json(strategiesView(app, market, opts));
}

/** POST { name, targetPct?, targetKind?, color?, note? } — a new strategy; PUT { id, … , archived? } — a change */
export async function POST({ request }) {
	try {
		const { id: _, ...b } = await body(request);
		return json({ id: saveStrategy(getApp().sqlite, b) }, { status: 201 });
	} catch (e) {
		return fail(e);
	}
}

export async function PUT({ request }) {
	try {
		const b = await body(request);
		if (!Number.isInteger(b.id)) return json({ message: 'Стратегии нет' }, { status: 400 });
		const { archived, ...rest } = b;
		const id = saveStrategy(getApp().sqlite, rest);
		if (archived !== undefined) archiveStrategy(getApp().sqlite, getMarket().sqlite, id, archived === true);
		return json({ id });
	} catch (e) {
		return fail(e);
	}
}
