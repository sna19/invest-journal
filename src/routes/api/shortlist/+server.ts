import { json } from '@sveltejs/kit';
import { israelDate } from '#lib/hypothesis.js';
import { getApp, getMarket } from '#lib/server/db.js';
import { body } from '#lib/server/respond.js';
import { queueSecurities } from '#lib/server/jobs.js';
import { setItems } from '#lib/server/setItems.js';
import { pickedFacets } from '#lib/server/pickedFacets.js';
import { flagNames, listPickLists, nameFlag, setFlag, setTrendWatch, trendWatches, unpick } from '#lib/server/picklists.js';
import { marketView } from '#lib/server/portfolio.js';
import { barsOf } from '#lib/server/protection.js';
import { TREND_RULE, trendOf, type TrendSpeed } from '#lib/trend.js';
import { fail } from '#lib/server/respond.js';

/** GET — the picked securities with what a glance needs: price, the day, 1M / 3M / 1Y, sector, market cap — and what each can be found by */
export function GET() {
	const rows = getApp().sqlite.prepare('select security_id as id, origin, added_at as addedAt, flag, flag_at as flagAt from shortlist order by added_at desc').all() as { id: number; origin: string | null; addedAt: string; flag: string | null; flagAt: string | null }[];
	const r = setItems(getMarket().sqlite, rows);
	queueSecurities(r.missing);
	const facets = pickedFacets(getApp().sqlite, getMarket().sqlite, r.items.map((x) => x.id));
	// a flag and what the price has done since it was raised: the walk-through of what is being watched
	const m = marketView(getMarket().sqlite);
	const today = israelDate();
	const by = new Map(rows.map((x) => [x.id, x]));
	const since = (id: number, price: number | null) => {
		const f = by.get(id);
		// from the next day on: on the day a flag is raised there is nothing to compare yet
		const then = f?.flag && f.flagAt && f.flagAt < today ? m.price(id, f.flagAt) : null;
		return then && price ? Math.round((price / then - 1) * 1000) / 10 : null;
	};
	// what is watched for a turn of the trend (by its flag or a list) shows where its trend stands — the fast lines
	// where both speeds are asked for
	const lists = listPickLists(getApp().sqlite);
	const watch = trendWatches(getApp().sqlite);
	const speedOf = new Map<number, TrendSpeed>();
	const want = (id: number, s: TrendSpeed) => (speedOf.get(id) === 'swing' ? null : speedOf.set(id, s));
	for (const [key, speed] of Object.entries(watch)) {
		const [kind, id] = key.split(':');
		if (kind === 'flag') for (const x of rows) if (x.flag === id) want(x.id, speed);
		if (kind === 'list') for (const s of lists.find((l) => String(l.id) === id)?.ids ?? []) want(s, speed);
	}
	const trend = (id: number) => {
		const speed = speedOf.get(id);
		const t = speed ? trendOf(barsOf(getMarket().sqlite, id, TREND_RULE[speed].bars), speed) : null;
		return t ? { speed: t.speed, state: t.state, gapPct: Math.round(t.gapPct * 10) / 10 } : null;
	};
	return json({
		items: r.items.map((x) => ({ ...x, facets: facets[x.id], flag: by.get(x.id)?.flag ?? null, flagAt: by.get(x.id)?.flagAt ?? null, sinceFlagPct: since(x.id, x.price), trend: trend(x.id) })),
		lists,
		flagNames: flagNames(getApp().sqlite),
		trendWatch: watch
	});
}

/**
 * PUT { securityId, on, origin } — pick or unpick (an unpicked security leaves its lists);
 * PUT { securityId, flag } — a flag of that colour (null — a plain star); PUT { flag, name } — what the colour means;
 * PUT { watch: 'flag:green' | 'list:3', trend: 'long' | 'swing' | null } — the trend watched for a flag or a list.
 */
export async function PUT({ request }) {
	const b = await body(request);
	try {
		if (b.watch !== undefined) return json({ trendWatch: setTrendWatch(getApp().sqlite, b.watch, b.trend ?? null) });
		if (b.name !== undefined) return nameFlag(getApp().sqlite, b.flag, b.name), json({ flagNames: flagNames(getApp().sqlite) });
		if (b.flag !== undefined) return setFlag(getApp().sqlite, Number(b.securityId), b.flag), json({ ok: true });
	} catch (e) {
		return fail(e);
	}
	const id = Number(b.securityId);
	const app = getApp().sqlite;
	if (!Number.isInteger(id) || id <= 0) return json({ ok: false }, { status: 400 });
	if (b.on === false) unpick(app, id);
	else app.prepare('insert or ignore into shortlist (security_id, origin) values (?, ?)').run(id, typeof b.origin === 'string' ? b.origin.slice(0, 60) : null);
	return json({ ok: true });
}
