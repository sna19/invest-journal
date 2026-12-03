import { error, json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { tagFeed, tagMap } from '#lib/server/tagmap.js';

/** GET — every tag with what is tied to it; GET ?key=t12 — the tag's feed: its entries, its hypotheses, the thing it stands for */
export function GET({ url }) {
	const app = getApp().sqlite;
	const market = getMarket().sqlite;
	const key = url.searchParams.get('key');
	if (!key) return json({ items: tagMap(app, market) });
	const feed = tagFeed(app, market, key);
	if (!feed) error(404, 'нет такого тега');
	return json(feed);
}
