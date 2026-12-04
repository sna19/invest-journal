import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { dayList, findIdeas, keepPosition, lastIdeas, markIdea, readSignalSettings, runIdeas, SDEFAULTS, writeSignalSettings } from '#lib/server/ideas.js';
import { body, fail } from '#lib/server/respond.js';
import { skipDip } from '#lib/server/dips.js';
import { skipTake } from '#lib/server/takes.js';
import { skipPickTrend, skipTrend } from '#lib/server/trends.js';
import { queueSecurities } from '#lib/server/jobs.js';

/** T-035 «Сигналы»: GET — the week's ideas and the day's list (sell, review, place at the broker) with the settings */
export function GET({ url }) {
	const app = getApp().sqlite;
	const m = getMarket().sqlite;
	// ?preview=1 — the funnel as it would choose now (the settings' screen shows its counts)
	if (url.searchParams.get('preview') === '1') {
		const r = findIdeas(app, m);
		if (r.needHistory.length) queueSecurities(r.needHistory);
		return json({ funnel: r.funnel, ideas: r.ideas.map((i) => ({ id: i.s.id, rank: i.rank, total: i.s.total, reasons: i.reasons })) });
	}
	return json({ ...lastIdeas(app), day: dayList(app, m), settings: readSignalSettings(app), defaults: SDEFAULTS });
}

/**
 * POST { action: 'mark', id, status: bought | wanted | skipped, reason } — what was done with an idea;
 * { action: 'keep', key, reason } — «Держу — потому что…»; { action: 'skipDip', key, reason } — a dip passed; { action: 'skipTake', key, reason } — a gain held through; { action: 'settings', … }; { action: 'run' } — the week's
 * run now (once a week; the earlier run stays).
 */
export async function POST({ request }) {
	try {
		const b = await body(request);
		const app = getApp().sqlite;
		const m = getMarket().sqlite;
		if (b.action === 'mark') return json({ status: markIdea(app, m, Number(b.id), b.status, b.reason) });
		if (b.action === 'keep') return json({ until: keepPosition(app, m, b.key, b.reason) });
		if (b.action === 'skipDip') return skipDip(app, m, b.key, b.reason), json({ ok: true });
		if (b.action === 'skipTake') return skipTake(app, m, b.key, b.reason), json({ ok: true });
		// a stage of a trend's turn answered without a trade, with the reason
		if (b.action === 'skipTrend') return (String(b.key).startsWith('trendp|') ? skipPickTrend : skipTrend)(app, m, b.key, b.reason), json({ ok: true });
		if (b.action === 'settings') return json({ settings: writeSignalSettings(app, b) });
		if (b.action === 'run') {
			const r = runIdeas(getApp().db, app, m);
			if ('needHistory' in r && r.needHistory?.length) queueSecurities(r.needHistory);
			return json(r);
		}
		return json({ error: 'action' }, { status: 400 });
	} catch (e) {
		return fail(e);
	}
}
