import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { freeChart } from '#lib/server/freeChart.js';
import { queueSecurities } from '#lib/server/jobs.js';

const list = (s: string | null) => (s ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0);

/**
 * GET ?ids=1,2&portfolios=3&period=1Y — the lines of the free chart: each security and each portfolio as a percent
 * from its first day in the period. A security without daily prices is queued to be loaded.
 */
export function GET({ url }) {
	const r = freeChart(getApp().sqlite, getMarket().sqlite, { ids: list(url.searchParams.get('ids')), portfolios: list(url.searchParams.get('portfolios')), period: url.searchParams.get('period') });
	queueSecurities(r.lines.filter((l) => l.kind === 'security' && l.points.length < 2).map((l) => l.id));
	return json(r);
}
