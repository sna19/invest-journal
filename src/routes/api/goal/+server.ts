import { error, json } from '@sveltejs/kit';
import { getApp, getMarket } from '#lib/server/db.js';
import { setYearGoal, yearGoal } from '#lib/server/goal.js';
import { InputError } from '#lib/server/journal.js';
import type { RequestHandler } from './$types';

/** «Цель года в деньгах»: the goal and what the year has earned against it */
export const GET: RequestHandler = () => json(yearGoal(getApp().sqlite, getMarket().sqlite));

/** { goal } — the sum in shekels; empty takes the goal away */
export const PUT: RequestHandler = async ({ request }) => {
	const b = await request.json().catch(() => ({}));
	try {
		setYearGoal(getApp().sqlite, b.goal);
	} catch (e) {
		if (e instanceof InputError) return json({ errors: e.errors }, { status: 400 });
		throw error(500);
	}
	return json(yearGoal(getApp().sqlite, getMarket().sqlite));
};
