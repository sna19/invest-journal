import type Database from 'better-sqlite3';
import { israelDate } from '../hypothesis.js';
import { PERIODS, periodStart, portfolioSeries, type Period } from './charts.js';
import { adjustRows } from './market/splits.js';

/**
 * «График» as a screen of its own (owner 4.12.2026: «график — это виджет на экране тикера, но также и независимое
 * окно, где я могу добавлять акции и сравнивать, добавлять среднюю прибыль по портфелям, добавлять и убирать всё,
 * что имеет цены и тренды»). Things of different kinds stand on one scale only as a change: every line is the
 * percent from its own first day inside the period — a security's close (in the scale of its last split), a
 * portfolio's time-weighted return (the money brought in and taken out does not move it).
 */
export interface FreeLine {
	/** «s12» — a security, «p3» — a portfolio */
	key: string;
	kind: 'security' | 'portfolio';
	id: number;
	label: string;
	name: string;
	/** stock | etf | index for a security; real | virtual for a portfolio */
	type: string;
	href: string;
	points: { date: string; value: number }[];
	/** the change over the period, %; null — no prices in it */
	changePct: number | null;
	/** the line starts inside the period: the first day it has */
	from: string | null;
}

const idsOf = (v: unknown, max: number) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, max);
/** a long history thinned to about 500 points: the shape stays, the page stays light; the last point is kept */
const thin = <T>(p: T[]) => (p.length > 600 ? p.filter((_, i) => i % Math.ceil(p.length / 500) === 0 || i === p.length - 1) : p);
const r2 = (x: number) => Math.round(x * 100) / 100;

export function freeChart(app: Database.Database, market: Database.Database, opts: { ids?: unknown; portfolios?: unknown; period?: unknown }, today = israelDate()) {
	const period = (Object.keys(PERIODS) as Period[]).includes(opts.period as Period) ? (opts.period as Period) : '1Y';
	const from = periodStart(period, today);
	const lines: FreeLine[] = [];
	const sec = market.prepare('select id, symbol, name_en as name, type from ref_securities where id = ?');
	const closes = market.prepare('select date, close from market_prices_daily where security_id = ? and date >= ? and date <= ? order by date');
	for (const id of idsOf(opts.ids, 12)) {
		const s = sec.get(id) as { id: number; symbol: string; name: string; type: string } | undefined;
		if (!s) continue;
		const rows = adjustRows(market, id, closes.all(id, from, today) as { date: string; close: number }[]).filter((r) => r.close > 0);
		const base = rows[0]?.close ?? 0;
		const points = thin(rows).map((r) => ({ date: r.date, value: r2((r.close / base - 1) * 100) }));
		lines.push({ key: `s${id}`, kind: 'security', id, label: s.symbol, name: s.name, type: s.type, href: `/security/${id}`, points, changePct: points.length > 1 ? points.at(-1)!.value : null, from: rows[0]?.date ?? null });
	}
	const port = app.prepare('select id, name, kind from portfolios where id = ?');
	for (const id of idsOf(opts.portfolios, 6)) {
		const p = port.get(id) as { id: number; name: string; kind: string } | undefined;
		if (!p) continue;
		// the portfolio's growth since its first money, cut to the period and counted again from the cut
		const all = portfolioSeries(app, market, id, today).points.filter((x) => x.date >= from);
		const base = all.length ? 1 + all[0].value / 100 : 1;
		const points = thin(all).map((x) => ({ date: x.date, value: r2(((1 + x.value / 100) / base - 1) * 100) }));
		lines.push({ key: `p${id}`, kind: 'portfolio', id, label: p.name, name: p.kind === 'real' ? 'портфель' : 'виртуальный портфель', type: p.kind, href: `/portfolio?p=${id}`, points, changePct: points.length > 1 ? points.at(-1)!.value : null, from: all[0]?.date ?? null });
	}
	return { period, from, to: today, lines };
}
