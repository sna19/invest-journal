import { json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { dayStory } from '#lib/server/dayStory.js';

/** GET — the day of the portfolio as facts for a few sentences: how much, against the market, because of what, what was done */
export function GET({ params }) {
	return json(dayStory(getApp().sqlite, getMarket().sqlite, Number(params.id)));
}
