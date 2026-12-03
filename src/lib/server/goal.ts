import type Database from 'better-sqlite3';
import { israelDate } from '../hypothesis.js';
import { InputError } from './journal.js';
import { marketView } from './portfolio.js';
import { portfolioReport } from './report.js';
import { getSetting, realPortfolios, setSetting } from './risk.js';

/**
 * «Цель года в деньгах» (owner 3.12.2026: «я всё время забываю, что моя цель — зарабатывать деньги, а не держать
 * акции»). One number the owner sets himself, in shekels, and against it — what the real portfolios earned this
 * year, split into what is already taken (sales closed and dividends) and what is still on paper. The value of a
 * portfolio and «+N% с покупки» speak the language of holding; this line speaks the language of earning.
 *
 * Counted from the months of each portfolio's report (the change of value less the money brought in), in shekels
 * at today's rate. `pace` — the part of the year gone: where the goal would stand if earned evenly.
 */
export function yearGoal(app: Database.Database, market: Database.Database, today = israelDate()) {
	const year = today.slice(0, 4);
	const m = marketView(market);
	let earned = 0;
	let realized = 0;
	let dividends = 0;
	for (const p of realPortfolios(app)) {
		const fx = m.conv(p.currency, 'ILS', today) || 1;
		for (const row of portfolioReport(app, market, p.id, today)?.months ?? []) {
			if (!row.month.startsWith(year)) continue;
			earned += row.gain * fx;
			realized += row.realized * fx;
			dividends += row.dividends * fx;
		}
	}
	const raw = Number(getSetting(app, 'year_goal'));
	const goal = Number.isFinite(raw) && raw > 0 ? raw : null;
	const start = Date.parse(`${year}-01-01T12:00:00Z`);
	const days = (Date.parse(`${Number(year) + 1}-01-01T12:00:00Z`) - start) / 86_400_000;
	const gone = Math.min(days, (Date.parse(`${today}T12:00:00Z`) - start) / 86_400_000 + 1);
	const taken = realized + dividends;
	const r = (x: number) => Math.round(x);
	return { year: Number(year), goal, earned: r(earned), taken: r(taken), realized: r(realized), dividends: r(dividends), paper: r(earned - taken), pace: gone / days, daysLeft: Math.round(days - gone) };
}

/** the goal in shekels; empty or zero takes it away */
export function setYearGoal(app: Database.Database, value: unknown) {
	if (value === null || value === undefined || value === '' || Number(value) === 0) return setSetting(app, 'year_goal', null);
	const x = Number(String(value).replace(/[\s₪,]/g, ''));
	if (!(x > 0 && x <= 1e9)) throw new InputError({ form: 'Цель года — сумма в шекелях' });
	setSetting(app, 'year_goal', String(Math.round(x)));
}
