import cron from 'node-cron';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { israelDate } from '../hypothesis.js';
import { costRun, laggards, quarterReturn, reasonLabels, seasonalSectors, monthIndex, ownQuarter, monthReturns, smaMonths, trendTable, windowYears, type TrendStats, type Universe, DEFAULTS, dropUniverse, nextQuarter, runModel, securityResult, universe, universeIds } from './model/quarterly.js';
import { POOL_VARIANTS, poolUniverse, readParams, recordQuarter, VARIANTS } from './model/service.js';
import { checkMonthlyAgainstDaily, loadMonthly, monthlyDue, type MonthlySummary } from './market/monthly.js';
import { loadProfiles, staleProfiles, type ProfilesSummary } from './market/profiles.js';
import { eventsDue, loadEvents, type EventsSummary } from './market/events.js';
import { heldSecurities, loadQuotes, marketsOpen, readSchedule, type QuotesSummary } from './market/quotes.js';
import { begin, breathe } from './activity.js';
import { asUser, currentUserId, forEachUser, listUsers } from './auth.js';
import { notifyOnce, pushKinds, sendSignals } from './push.js';
import { translateNews } from './news/translate.js';
import { syncDecisions } from './decisions.js';
import { momentumIds, momentumSymbols, momentumView, recordMomentum } from './model/momentumService.js';
import { monthAdd as monthAddJ } from './model/momentum.js';
import { checkReminders, signalsBlock } from './reminders.js';
import { backupMedia } from './snapshots.js';
import { commoditySymbols, ensureFunds, fundIds } from './model/commodities.js';
import { dayList, findIdeas, readSignalSettings, runIdeas } from './ideas.js';
import { missingStats, recordScores, scoresOf, staleStats } from './score.js';
import { statsOf } from './market/stats.js';
import { flagEntry, flagsFor, portfolioPath, securityPath, updateFlagStates } from './path.js';
import { monthAdd as monthAddP, monthlyReturns } from '../path.js';
import { atrOf, barsOf, portfolioProtection, protectionOf, readPParams, recordProtectionDay } from './protection.js';
import { realPortfolios } from './risk.js';
import { backupDir, getApp, getMarket, rawDir } from './db.js';
import { findGaps, enqueueMissingHistory, resetRunning, runQueue, type QueueSummary } from './market/history.js';
import { makeFetcher } from './market/http.js';
import { nasdaqTrader } from './market/nasdaqtrader.js';
import { runListings, type RunSummary } from './market/pipeline.js';
import { loadSecurity, securitiesForPrices, type Ctx } from './market/prices.js';
import { ringSecurities } from './market/rings.js';
import { tase } from './market/tase.js';
import { loadFx, USD_ILS, type FxSummary } from './market/boi.js';
import { updateHypotheses, type Summary } from './results.js';
import { listPortfolios, marketView, portfolioView, syncAuto } from './portfolio.js';
import { riskView } from './risk.js';
import { atrPct, attribution, collect, triggers } from './news/service.js';

/**
 * Background jobs (spec sections 10 and 14): node-cron inside the app, Israel time, each run written to
 * ops_ingest_runs; a missed run is caught up at start.
 *   listings — weekly; prices — every morning (new days of the ring + the history queue + hypotheses);
 *   gaps — weekly; backups — app.db daily (30), market.db weekly (2), by VACUUM INTO.
 */
const TZ = 'Asia/Jerusalem';
const WEEK = 7 * 24 * 3600 * 1000;

const running = new Map<string, Promise<unknown>>();
export const jobRunning = (job: string) => running.has(job);
export const listingsRunning = () => running.has('listings');

/** One job at a time per name; a second call joins the first. */
function single<T>(job: string, f: () => Promise<T>): Promise<T> {
	const r = running.get(job) as Promise<T> | undefined;
	if (r) return r;
	const p = f().finally(() => running.delete(job));
	running.set(job, p);
	return p;
}

// ── run log ─────────────────────────────────────────────────────────────────────

function startRun(job: string, provider: string) {
	return (getMarket().sqlite.prepare(`insert into ops_ingest_runs (job, provider_code) values (?, ?) returning id`).get(job, provider) as { id: number }).id;
}

function finishRun(id: number, r: { status: string; received?: number; added?: number; updated?: number; error?: string | null }) {
	getMarket()
		.sqlite.prepare(
			`update ops_ingest_runs set finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), status = ?, rows_received = ?, rows_added = ?,
			        rows_updated = ?, error = ? where id = ?`
		)
		.run(r.status, r.received ?? 0, r.added ?? 0, r.updated ?? 0, r.error ?? null, id);
}

/** A run whose row count differs from the average of the last ten good ones more than twofold (spec section 14). */
function suspicious(job: string, received: number) {
	const rows = getMarket()
		.sqlite.prepare(`select rows_received as n from ops_ingest_runs where job = ? and status = 'ok' and rows_received > 0 order by id desc limit 10`)
		.all(job) as { n: number }[];
	if (rows.length < 3 || received === 0) return false;
	const avg = rows.reduce((a, r) => a + r.n, 0) / rows.length;
	return received > avg * 2 || received < avg / 2;
}

function ctx(runId: number): Ctx {
	const m = getMarket();
	return { db: m.db, sqlite: m.sqlite, get: makeFetcher(), rawDir, runId, day: israelDate() };
}

// ── listings ───────────────────────────────────────────────────────────────────

export function runListingsJob(): Promise<RunSummary[]> {
	return single('listings', async () => {
		const db = getMarket().db;
		const get = makeFetcher();
		const out: RunSummary[] = [];
		for (const adapter of [nasdaqTrader, tase]) {
			const s = await runListings(db, adapter, { get, rawDir });
			console.log(`listings ${s.provider}: ${s.status} received ${s.received}, +${s.added}, ~${s.updated}, -${s.deactivated}${s.error ? ' ' + s.error : ''}`);
			out.push(s);
		}
		return out;
	});
}

// ── history queue ──────────────────────────────────────────────────────────────

/** Works the queue: benchmarks first, then the rest. Written as a «history» run. */
export function runHistoryJob(): Promise<QueueSummary> {
	return single('history', async () => {
		const m = getMarket().sqlite;
		resetRunning(m);
		const pending = (m.prepare(`select count(*) as n from ops_ingest_tasks where job = 'history' and status = 'queued'`).get() as { n: number }).n;
		const empty: QueueSummary = { done: 0, failed: 0, none: 0, added: 0, updated: 0, received: 0, issues: 0, errors: [] };
		if (!pending) return empty;
		const id = startRun('history', 'yahoo');
		const act = begin('history', 'Загружаю историю цен', pending);
		const left = m.prepare(`select count(*) as n from ops_ingest_tasks where job = 'history' and status in ('queued', 'running')`);
		const timer = setInterval(() => {
			const n = (left.get() as { n: number }).n;
			act.progress(Math.max(0, pending - n), Math.max(pending, n));
		}, 1000);
		try {
			const c = ctx(id);
			const a = await runQueue(c, { benchmarksOnly: true, parallel: 2 });
			const b = await runQueue(c, { parallel: 4 });
			const s: QueueSummary = {
				done: a.done + b.done,
				failed: a.failed + b.failed,
				none: a.none + b.none,
				added: a.added + b.added,
				updated: a.updated + b.updated,
				received: a.received + b.received,
				issues: a.issues + b.issues,
				errors: [...a.errors, ...b.errors]
			};
			finishRun(id, { status: s.failed ? 'suspicious' : 'ok', ...s, error: s.errors.slice(0, 5).join('; ') || null });
			console.log(`history: ${s.done} done, ${s.none} without prices, ${s.failed} failed, +${s.added} rows`);
			return s;
		} catch (e) {
			finishRun(id, { status: 'error', error: String(e) });
			throw e;
		} finally {
			clearInterval(timer);
			act.end();
		}
	});
}

/** A new hypothesis's security joins ring 1 at once: its history is queued and loaded in the background. */
/** profiles of some securities (the funds of a card: their fees) — in the background, one load at a time */
const profileQueue = new Set<number>();
export function queueProfiles(ids: number[]) {
	for (const id of ids) profileQueue.add(id);
	void single('profiles-queue', async () => {
		while (profileQueue.size) {
			const batch = [...profileQueue];
			profileQueue.clear();
			try {
				await loadProfiles(getMarket().sqlite, batch);
			} catch (e) {
				console.error(`profiles queue: ${e}`);
				return;
			}
		}
	});
}

export function queueSecurity(securityId: number) {
	queueSecurities([securityId]);
}

/**
 * Securities without history: queued, loaded in the background, then ONE hypotheses step. Owner 27.11.2026 «всё
 * зависло»: the carry-over queued 23 securities one by one, and each call hung its own hypotheses step on the same
 * history run — 23 heavy steps back to back blocked the server for minutes. Now the calls made while a load is under
 * way share one step; securities queued during the load get a next round.
 */
let followUp: Promise<void> | null = null;
export function queueSecurities(ids: number[]) {
	const m = getMarket().sqlite;
	if (!ids.length || !enqueueMissingHistory(m, ids, israelDate())) return;
	if (followUp) return;
	followUp = (async () => {
		try {
			for (let round = 0; round < 5; round++) {
				await runHistoryJob();
				const left = (m.prepare(`select count(*) as n from ops_ingest_tasks where job = 'history' and status = 'queued'`).get() as { n: number }).n;
				if (!left) break;
			}
			await runHypothesesStepAsync();
		} catch (e) {
			console.error(`history: ${e}`);
		} finally {
			followUp = null;
		}
	})();
}

// ── daily prices ───────────────────────────────────────────────────────────────

export interface DailySummary {
	securities: number;
	received: number;
	added: number;
	updated: number;
	issues: number;
	none: number;
	errors: string[];
	splits: number;
	history?: QueueSummary;
	fx?: FxSummary;
	hypotheses?: Summary;
}

/**
 * Every morning: for each security of the ring, the days after its last loaded one (so missed days come with
 * the next run); securities without history are queued; then the queue; then the hypotheses.
 */
export function runPricesJob(): Promise<DailySummary> {
	return single('prices', async () => {
		const app = getApp().sqlite;
		const m = getMarket().sqlite;
		const day = israelDate();
		const ids = await ringOfAll(m);
		enqueueMissingHistory(m, ids, day);
		const id = startRun('prices', 'yahoo');
		const c = ctx(id);
		const s: DailySummary = { securities: 0, received: 0, added: 0, updated: 0, issues: 0, none: 0, errors: [], splits: 0 };
		try {
			const last = m.prepare('select max(date) as d from market_prices_daily where security_id = ?');
			const secs = securitiesForPrices(m, ids).sort((a, b) => Number(b.isBenchmark) - Number(a.isBenchmark));
			for (const sec of secs) {
				const d = (last.get(sec.id) as { d: string | null }).d;
				if (!d || d >= day) continue;
				const from = new Date(Date.parse(d + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
				const r = await loadSecurity(c, sec, from, day);
				s.securities++;
				s.received += r.received;
				s.added += r.added;
				s.updated += r.updated;
				s.issues += r.issues;
				if (r.status === 'none') s.none++;
				if (r.status === 'error') s.errors.push(`${sec.symbol}: ${r.error}`);
				if (r.newSplit) {
					// the provider rewrote the history in the new scale: load it all again
					s.splits++;
					m.prepare(`insert into ops_ingest_tasks (job, security_id, period_from, period_to) values ('history', ?, ?, ?)`).run(
						sec.id,
						`${Number(day.slice(0, 4)) - 10}${day.slice(4)}`,
						day
					);
				}
			}
			const status = s.errors.length ? 'suspicious' : suspicious('prices', s.received) ? 'suspicious' : 'ok';
			finishRun(id, { status, ...s, error: s.errors.slice(0, 5).join('; ') || null });
		} catch (e) {
			finishRun(id, { status: 'error', error: String(e) });
			throw e;
		}
		s.history = await runHistoryJob();
		s.fx = await runFxJob().catch((e) => (console.error(`fx: ${e}`), undefined));
		s.hypotheses = await runHypothesesStepAsync();
		console.log(`prices: ${s.securities} securities, +${s.added} rows, ${s.errors.length} errors; hypotheses ${JSON.stringify({ ...s.hypotheses, waiting: s.hypotheses.waiting.length })}`);
		return s;
	});
}

/**
 * Spec section 18 — the USD/ILS rate: ten years at the first run, then from a week before the last loaded day
 * (the bank sometimes publishes late). Written as an «fx» run.
 */
export function runFxJob(): Promise<FxSummary> {
	return single('fx', async () => {
		const m = getMarket().sqlite;
		const day = israelDate();
		const last = (m.prepare('select max(date) as d from market_fx_daily where pair = ?').get(USD_ILS) as { d: string | null }).d;
		const from = last
			? new Date(Date.parse(last + 'T12:00:00Z') - 7 * 86400000).toISOString().slice(0, 10)
			: `${Number(day.slice(0, 4)) - 10}${day.slice(4)}`;
		const id = startRun('fx', 'boi');
		try {
			const s = await loadFx(ctx(id), from, day);
			finishRun(id, { status: s.issues ? 'suspicious' : 'ok', ...s });
			console.log(`fx: ${from}…${day} received ${s.received}, +${s.added}, ~${s.updated}, issues ${s.issues}`);
			return s;
		} catch (e) {
			finishRun(id, { status: 'error', error: String(e) });
			throw e;
		}
	});
}

/** the securities to load for all users together: the union of every journal's ring (owner 19.11.2026) */
async function ringOfAll(m: import('better-sqlite3').Database): Promise<number[]> {
	return [...new Set((await forEachUser(() => ringSecurities(m, getApp().sqlite))).flat())];
}

/** Entry prices, current results, closing — for every user's journal, written as one «hypotheses» run. */
export function runHypothesesStep(): Summary {
	const id = startRun('hypotheses', 'app');
	try {
		const all: Summary[] = [];
		for (const u of listUsersSafe()) all.push(asUser(u, () => hypothesesOf()));
		const r = all.reduce((a, b) => ({ ...a, entries: a.entries + b.entries, updated: a.updated + b.updated, closed: a.closed + b.closed, waiting: [...a.waiting, ...b.waiting] }));
		finishRun(id, { status: 'ok', received: r.entries + r.updated + r.closed, added: r.closed, updated: r.entries + r.updated });
		return r;
	} catch (e) {
		finishRun(id, { status: 'error', error: String(e) });
		throw e;
	}
}

/**
 * The same step in portions (owner 27.11.2026): 40 hypotheses at a time, then the automatic portfolios one source at a
 * time, the server answering requests in between; its progress is shown in the app's bar. Calls while it runs share it.
 */
let stepRunning: Promise<Summary> | null = null;
export function runHypothesesStepAsync(): Promise<Summary> {
	if (stepRunning) return stepRunning;
	stepRunning = (async () => {
		const id = startRun('hypotheses', 'app');
		const act = begin('hypotheses', 'Пересчитываю гипотезы и автоматические портфели');
		const t0 = Date.now();
		try {
			const all: Summary[] = [];
			for (const u of listUsersSafe()) all.push(await asUser(u, () => hypothesesOfAsync(act)));
			const r = all.reduce((a, b) => ({ ...a, entries: a.entries + b.entries, updated: a.updated + b.updated, closed: a.closed + b.closed, waiting: [...a.waiting, ...b.waiting] }));
			finishRun(id, { status: 'ok', received: r.entries + r.updated + r.closed, added: r.closed, updated: r.entries + r.updated });
			console.log(`hypotheses step: ${r.updated} updated, ${r.closed} closed in ${Date.now() - t0} ms`);
			return r;
		} catch (e) {
			finishRun(id, { status: 'error', error: String(e) });
			throw e;
		} finally {
			act.end();
			stepRunning = null;
		}
	})();
	return stepRunning;
}

async function hypothesesOfAsync(act: { progress: (done: number, total?: number) => void }): Promise<Summary> {
	const app = getApp().sqlite;
	const market = getMarket().sqlite;
	const ids = (app.prepare(`select id from hypotheses where status = 'open' order by id`).all() as { id: number }[]).map((x) => x.id);
	const sources = (app.prepare(`select distinct auto_source_id as id from portfolios where auto_source_id is not null and archived_at is null`).all() as { id: number }[]).map((x) => x.id);
	const total = ids.length + sources.length;
	const out: Summary = { entries: 0, updated: 0, closed: 0, waiting: [] };
	for (let i = 0; i < ids.length; i += 40) {
		const r = updateHypotheses(app, market, new Date(), ids.slice(i, i + 40));
		out.entries += r.entries;
		out.updated += r.updated;
		out.closed += r.closed;
		out.waiting.push(...r.waiting);
		act.progress(Math.min(i + 40, ids.length), total);
		await breathe();
	}
	const auto = { bought: 0, sold: 0, dividends: 0, reversed: 0, carried: 0 };
	for (const [k, sid] of sources.entries()) {
		try {
			const a = app.transaction(() => syncAuto(app, market, new Date(), sid))();
			for (const x of Object.keys(auto) as (keyof typeof auto)[]) auto[x] += a[x];
		} catch (e) {
			console.error(`auto portfolios: source ${sid}: ${e}`);
		}
		act.progress(ids.length + k + 1, total);
		await breathe();
	}
	if (auto.bought || auto.sold || auto.dividends || auto.reversed) console.log(`auto portfolios: ${JSON.stringify(auto)}`);
	return out;
}

const listUsersSafe = () => {
	try {
		const ids = listUsers().map((u) => u.id);
		return ids.length ? ids : [1];
	} catch {
		return [1];
	}
};

/** one user's step: hypotheses, then the automatic portfolios */
function hypothesesOf(): Summary {
	{
		const r = updateHypotheses(getApp().sqlite, getMarket().sqlite);
		// section 18: automatic portfolios follow their sources' hypotheses (entries, closes, dividends)
		try {
			const a = getApp().sqlite;
			const auto = a.transaction(() => syncAuto(a, getMarket().sqlite))();
			if (auto.bought || auto.sold || auto.dividends || auto.reversed) console.log(`auto portfolios: ${JSON.stringify(auto)}`);
		} catch (e) {
			console.error(`auto portfolios: ${e}`);
		}
		return r;
	}
}

// ── gaps ───────────────────────────────────────────────────────────────────────

export function runGapsJob() {
	return single('gaps', async () => {
		const id = startRun('gaps', 'yahoo');
		const queued = findGaps(getMarket().sqlite, await ringOfAll(getMarket().sqlite));
		finishRun(id, { status: 'ok', received: queued, added: queued });
		if (queued) await runHistoryJob();
		return queued;
	});
}

// ── backups ────────────────────────────────────────────────────────────────────

/** Consistent copy while the app runs; keeps the newest `keep` files of this kind. */
export function backup(kind: 'app' | 'market', keep: number, dir = backupDir) {
	mkdirSync(dir, { recursive: true });
	const sqlite = kind === 'app' ? getApp().sqlite : getMarket().sqlite;
	// a user's journal other than the first: app-u<id>-<time>.db
	const uid = currentUserId();
	if (kind === 'app' && uid && uid !== 1) kind = `app-u${uid}` as 'app';
	const file = join(dir, `${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
	sqlite.prepare('VACUUM INTO ?').run(file);
	const old = readdirSync(dir)
		.filter((f) => new RegExp(`^${kind}-\\d{4}-.*\\.db$`).test(f))
		.sort()
		.slice(0, -keep);
	for (const f of old) rmSync(join(dir, f));
	return file;
}

export function runBackupJob(kind: 'app' | 'market') {
	return single(`backup-${kind}`, async () => {
		const id = startRun(`backup-${kind}`, 'local');
		try {
			const file = kind === 'app' ? (await forEachUser(() => backup('app', 30))).join(', ') : backup(kind, 2);
			// T-032 Д-24: the diary's photos go with the journal's copy
			if (kind === 'app') backupMedia();
			finishRun(id, { status: 'ok', received: 1, added: 1, error: null });
			console.log(`backup: ${file}`);
			return file;
		} catch (e) {
			finishRun(id, { status: 'error', error: String(e) });
			throw e;
		}
	});
}

// ── live quotes ─────────────────────────────────────────────────────────────────

/** Owner's request 19.11.2026: quotes of held securities and the dollar during the day (market/quotes.ts). */
export function runQuotesJob(): Promise<QuotesSummary> {
	return single('quotes', async () => {
		const id = startRun('quotes', 'yahoo');
		try {
			const held = new Set((await forEachUser(() => heldSecurities(getApp().sqlite))).flat());
			const s = await loadQuotes(getMarket().sqlite, [...held], makeFetcher({ retries: 1 }));
			finishRun(id, { status: s.errors.length > s.securities / 2 ? 'error' : s.errors.length ? 'suspicious' : 'ok', received: s.securities, updated: s.updated, error: s.errors.slice(0, 5).join('; ') || null });
			// a security new in a portfolio gets its profile (sector, …) right away, not at the next daily run
			if (staleProfiles(getMarket().sqlite, [...held]).length) void runProfilesJob().catch((e) => console.error(`profiles: ${e}`));
			return s;
		} catch (e) {
			finishRun(id, { status: 'error', error: String(e) });
			throw e;
		}
	});
}

// ── monthly prices (quarterly model, T-009) ─────────────────────────────────────

/** Spec section 21: monthly bars of all shares and the benchmarks, in portions at night (market/monthly.ts). */
/** `limit` — securities per run (a night hour takes 2 500; the «now» button — all that are due) */
export function runMonthlyJob(limit = 2500, sectorLimit = 1500): Promise<MonthlySummary> {
	return single('monthly', async () => {
		const id = startRun('monthly', 'yahoo');
		try {
			const m = getMarket().sqlite;
			// T-017: the country funds, SPY and BIL of every user's momentum come with the monthly bars
			const extra = momentumIds(m, [...new Set((await forEachUser(() => momentumSymbols([getApp().sqlite]))).flat())]).map((x) => x.id);
			// T-031: and the commodity funds of every user's list
			extra.push(...fundIds(m, [...new Set((await forEachUser(() => commoditySymbols(getApp().sqlite))).flat())]).map((x) => x.id));
			const due = monthlyDue(m, new Date(), limit, extra);
			const s = await loadMonthly(m, due, makeFetcher({ retries: 1 }));
			const check = s.loaded ? checkMonthlyAgainstDaily(m) : null;
			// the model reads the new prices: the report line, and its next request gets them
			if (s.loaded) logModel();
			// the model's caps need a sector and a market cap for every share of its universe; refreshed weekly
			const need = staleProfiles(m, universeIds(universe(m))).slice(0, sectorLimit);
			if (need.length) {
				const pr = await loadProfiles(m, need).catch((e) => ({ updated: 0, errors: [String(e)] }));
				console.log(`monthly: sectors of ${need.length} shares — ${pr.updated} loaded${pr.errors.length ? `, ${pr.errors.length} errors` : ''}`);
			}
			if (check) console.log(`monthly: ${s.loaded} loaded, ${s.rows} rows in ${Math.round(s.ms / 1000)} s; agrees with daily ${check.agree}/${check.checked}`);
			finishRun(id, {
				status: s.errors.length > s.securities / 2 ? 'error' : s.errors.length ? 'suspicious' : 'ok',
				received: s.securities,
				added: s.rows,
				updated: s.loaded,
				error: s.errors.slice(0, 5).join('; ') || null
			});
			return s;
		} catch (e) {
			finishRun(id, { status: 'error', error: String(e) });
			throw e;
		}
	});
}

/**
 * T-009 report: the model's universe and the next quarter's candidates with the default parameters, with the
 * time and memory it takes on the NAS — written to the log at start and after a monthly load.
 */
export function logModel() {
	const m = getMarket().sqlite;
	dropUniverse();
	const rss0 = process.memoryUsage().rss;
	const t0 = performance.now();
	const u = universe(m);
	const build = Math.round(performance.now() - t0);
	const rss = Math.round((process.memoryUsage().rss - rss0) / 1e6);
	if (u.stocks.length < 500) return console.log(`model: ${u.stocks.length} shares with monthly prices — too few yet`);
	const nq = nextQuarter();
	const out: string[] = [];
	const candidates: number[] = [];
	const capLine = (label: string, groups: string[]) => {
		const r = runModel(u, 'A', nq.quarter, { ...DEFAULTS, capGroups: groups });
		return `A Q${r.quarter} ${r.forYear} ${label}: universe ${r.universe}, passed ${r.passed}, by chance ≈ ${r.expected}, placebo ${r.placebo.mean} (${r.placebo.verdict}) — ${r.candidates.map((c) => `${c.symbol} ${c.up}/10 ${c.mean > 0 ? '+' : ''}${c.mean}% (${c.capUsd ? Math.round(c.capUsd / 1e9) + 'B$' : '?'})`).join('; ')}`;
	};
	for (const v of ['A', 'B', 'C', 'G', 'D'] as const) {
		const t = performance.now();
		const r = runModel(u, v, nq.quarter, DEFAULTS);
		if (v === 'A') out.push(`caps (liquid shares): ${JSON.stringify(r.capCounts)}`);
		candidates.push(...r.candidates.map((c) => c.id));
		out.push(
			`${v} Q${r.quarter} ${r.forYear}: universe ${r.universe} (no history ${r.noHistory}, illiquid ${r.illiquid}), passed ${r.passed}, by chance ≈ ${r.expected}, placebo ${r.placebo.mean} (≥ real in ${Math.round(r.placebo.share * 100)}%: ${r.placebo.verdict}), p ${r.p}, ${Math.round(performance.now() - t)} ms — ` +
				r.candidates.map((c) => `${c.symbol}${c.market === 'IL' ? '.TA' : ''} ${c.up}/10 ${c.mean > 0 ? '+' : ''}${c.mean}% (med ${c.median}, worst ${c.worst}, ${c.sector ?? '?'})`).join('; ') +
				` | walk ${r.walk.map((w) => `${w.year}: ${w.pickedMean}% vs ${w.allMean}%`).join(', ')}`
		);
	}
	console.log(`model: ${u.stocks.length} shares, data to ${u.lastMonth % 12 + 1}/${Math.floor(u.lastMonth / 12)}, built in ${build} ms, +${rss} MB rss (heap ${Math.round(process.memoryUsage().heapUsed / 1e6)} MB)`);
	// T-021 report: large + mega and small + micro apart
	out.push(capLine('large+mega', ['mega', 'large']), capLine('small+micro', ['small', 'micro']));
	// T-010 report: the placebo of both variants in every quarter
	for (const v of ['A', 'B', 'C'] as const)
		out.push(
			`placebo ${v}: ` +
				[1, 2, 3, 4]
					.map((q) => {
						const r = runModel(u, v, q, DEFAULTS);
						return `Q${q} real ${r.placebo.real} vs ${r.placebo.mean} (${Math.round(r.placebo.share * 100)}%, ${r.placebo.verdict})`;
					})
					.join('; ')
		);
	// T-012 report: the portfolio of each variant over the last 12 quarters before and after the costs
	for (const v of ['A', 'B', 'C'] as const) {
		const c = costRun(u, v, DEFAULTS);
		out.push(`costs ${v}: gross ${c.gross}%/y; hold ${c.hold.cagr}%/y (fees ${c.hold.fees}$, tax ${c.hold.taxes}$, turnover ${c.hold.turnover}%, kept ${c.hold.kept}); no hold ${c.noHold.cagr}%/y (fees ${c.noHold.fees}$, tax ${c.noHold.taxes}$, turnover ${c.noHold.turnover}%)`);
	}
	// T-018 report: the trend table of A and B, the laggards, the usual quarter of A's candidates, a hand check
	for (const v of ['A', 'B'] as const) {
		const t = performance.now();
		const tt = trendTable(u, v, nq.quarter, DEFAULTS);
		const f = (x: TrendStats) => `${x.excess}% med ${x.median} worst ${x.worst} dd ${x.maxDrawdown} n ${x.avgCount} <5 ${x.under5}%`;
		out.push(`trend ${v} Q${nq.quarter} (${Math.round(performance.now() - t)} ms): ` + tt.map((r) => `[${r.filter}/${r.exit}] all ${f(r.all)} | walk ${f(r.walk)} | placebo ${r.placebo.verdict} ${Math.round(r.placebo.share * 100)}%`).join(' ;; '));
	}
	const lg = laggards(u);
	out.push(`laggards: ${JSON.stringify(lg)}`);
	const a1 = runModel(u, 'A', 1, DEFAULTS);
	out.push(`own quarter, A Q1 ${a1.forYear}: ${a1.candidates.filter((c) => (c.own.mean ?? 0) > 0).length} of ${a1.candidates.length} above their usual quarter — ` + a1.candidates.map((c) => `${c.symbol} ${c.own.mean}pp ${c.own.up}/${c.own.years}`).join('; '));
	out.push(handCheck(m, u));
	// T-013: how common each reason label is among the liquid shares with a calendar, by quarter
	for (let q = 1; q <= 4; q++) {
		const yrs = windowYears(u.lastMonth, q, DEFAULTS.years);
		const rows = u.stocks
			.filter((s) => s.events)
			.map((s) => ({ s, r: yrs.map((y) => quarterReturn(s, y, q)) }))
			.filter((x) => x.r.every((v) => Number.isFinite(v)));
		const sectors = seasonalSectors(u, rows, yrs, q, DEFAULTS.k);
		const labs = rows.map((x) => reasonLabels(x.s, q, yrs, sectors));
		const pc = (n: number) => (rows.length ? Math.round((n / rows.length) * 100) : 0);
		const g = runModel(u, 'G', q, DEFAULTS);
		out.push(
			`reasons Q${q}: ${rows.length} shares with a calendar — report ${pc(labs.filter((l) => l.earnings).length)}%, dividend ${pc(labs.filter((l) => l.dividend).length)}%, seasonal sectors [${[...sectors].join(', ')}], none ${pc(labs.filter((l) => !l.earnings && !l.dividend && !l.sector).length)}% | G: passed ${g.passed}, placebo ${g.placebo.mean} (${g.placebo.verdict}) — ${g.candidates.map((c) => c.symbol).join(', ')}`
		);
	}
	for (const l of out) console.log(`model: ${l}`);
	// T-020: the candidates' cards need daily history — load it now rather than on the first open
	if (enqueueMissingHistory(m, [...new Set(candidates)], israelDate())) void runHistoryJob().catch((e) => console.error(`history: ${e}`));
}

// ── the quarterly model records its hypotheses (T-009) ──────────────────────────────

/** on the first weekday of a quarter each variant of every user records its candidates (model/service.ts) */
export function runModelJob(now = new Date()) {
	return single('model', async () => {
		const out = await forEachUser(() => [
			...VARIANTS.map((v) => recordQuarter(getApp().db, getApp().sqlite, getMarket().sqlite, v, now)),
			// T-031: the commodity funds' variants A and B
			...POOL_VARIANTS.commodities.map((v) => ({ ...recordQuarter(getApp().db, getApp().sqlite, getMarket().sqlite, v, now, false, 'commodities'), variant: `сырьё ${v}` as never }))
		]);
		// T-034: the quant score's ten best green shares, once a month
		const qs = (await forEachUser(() => recordScores(getApp().db, getApp().sqlite, getMarket().sqlite, now))).filter((r) => r.recorded);
		if (qs.length) console.log(`score: ${qs.map((r) => `${r.month} ${r.recorded}`).join(', ')}`);
		// T-017: the country momentum records its month (A and B)
		const mom = (await forEachUser(() => (['A', 'B'] as const).map((v) => recordMomentum(getApp().db, getApp().sqlite, getMarket().sqlite, v, now)))).flat().filter((r) => r.recorded);
		if (mom.length) console.log(`momentum: ${mom.map((r) => `${r.variant} ${r.month} ${r.recorded}`).join(', ')}`);
		const done = out.flat().filter((r) => r.recorded);
		if (done.length) {
			const id = startRun('model', 'model');
			finishRun(id, { status: 'ok', received: done.length, added: done.reduce((n, r) => n + r.recorded, 0) });
			console.log(`model: ${done.map((r) => `${r.variant} ${r.quarter} ${r.recorded}`).join(', ')}`);
		}
		return out.flat();
	});
}

// ── security profiles ───────────────────────────────────────────────────────────

/** Owner's request 19.11.2026: sector, industry, country, size of the held securities (market/profiles.ts). */
export function runProfilesJob(): Promise<ProfilesSummary> {
	return single('profiles', async () => {
		const id = startRun('profiles', 'yahoo');
		try {
			const heldNow = async () => [...new Set((await forEachUser(() => heldSecurities(getApp().sqlite))).flat())];
			const s = await loadProfiles(getMarket().sqlite, await heldNow());
			// securities bought while this run went on (several buys in a row): load them too
			for (let i = 0; i < 3; i++) {
				const more = staleProfiles(getMarket().sqlite, await heldNow());
				if (!more.length) break;
				const n = await loadProfiles(getMarket().sqlite, more);
				s.securities += n.securities;
				s.updated += n.updated;
				s.none += n.none;
				s.errors.push(...n.errors);
				if (!n.updated && !n.none) break;
			}
			finishRun(id, { status: s.errors.length > s.securities / 2 ? 'error' : s.errors.length ? 'suspicious' : 'ok', received: s.securities, updated: s.updated, error: s.errors.slice(0, 5).join('; ') || null });
			return s;
		} catch (e) {
			finishRun(id, { status: 'error', error: String(e) });
			throw e;
		}
	});
}

/** whether the quotes are due now by the schedule */
export function quotesDue(now = new Date()): boolean {
	const sch = readSchedule(getMarket().sqlite);
	if (!sch.quotesEvery) return false;
	if (sch.quotesMarketHours) {
		const o = marketsOpen(now);
		if (!o.tase && !o.us) return false;
	}
	const last = lastRun('quotes');
	return !last || now.getTime() - last.getTime() >= sch.quotesEvery * 60_000 - 5_000;
}

/** when the next loads happen, for the settings screen */
export function nextRuns(now = new Date()) {
	const sch = readSchedule(getMarket().sqlite);
	const [h, m] = sch.pricesAt.split(':').map(Number);
	const last = lastRun('quotes');
	const open = marketsOpen(now);
	return {
		prices: sch.pricesAt,
		quotes: !sch.quotesEvery
			? null
			: sch.quotesMarketHours && !open.tase && !open.us
				? 'market-closed'
				: new Date(Math.max(now.getTime(), (last?.getTime() ?? 0) + sch.quotesEvery * 60_000)).toISOString(),
		open,
		h,
		m
	};
}

// ── scheduler ──────────────────────────────────────────────────────────────────

/** When a job last finished with data (ok or suspicious); null — never. */
export function lastRun(job: string, provider?: string): Date | null {
	const r = getMarket()
		.sqlite.prepare(
			`select max(finished_at) as at from ops_ingest_runs where job = ? ${provider ? 'and provider_code = ?' : ''} and status in ('ok', 'suspicious')`
		)
		.get(...(provider ? [job, provider] : [job])) as { at: string | null };
	return r.at ? new Date(r.at) : null;
}

/** The oldest of the providers' last good listings runs; null — some provider never loaded. */
export function lastListings(): Date | null {
	let oldest = new Date(8.64e15);
	for (const p of ['nasdaqtrader', 'tase']) {
		const d = lastRun('listings', p);
		if (!d) return null;
		if (d < oldest) oldest = d;
	}
	return oldest;
}

/**
 * T-018 acceptance: SMA 10 and 3 months, the months of a quarter and the usual quarter of a few shares — the model's
 * functions against plain SQL over the monthly table
 */
function handCheck(m: import('better-sqlite3').Database, u: Universe) {
	const parts: string[] = [];
	const month = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
	for (const [sym, q] of [['EMBJ', 4], ['MPC', 1], ['ESLT', 1]] as const) {
		const s = u.stocks.find((x) => x.symbol === sym);
		if (!s) {
			parts.push(`${sym}: not in the universe`);
			continue;
		}
		const avg = (n: number) =>
			(m.prepare(`select avg(close) as a from (select close from market_prices_monthly where security_id = ? and month <= ? order by month desc limit ?)`).get(s.id, month(u.lastMonth), n) as { a: number }).a;
		const adj = new Map((m.prepare('select month, adj_close as a from market_prices_monthly where security_id = ?').all(s.id) as { month: string; a: number }[]).map((r) => [r.month, r.a]));
		const ret = (from: number, to: number) => adj.get(month(to))! / adj.get(month(from))! - 1;
		const years = windowYears(u.lastMonth, q, 10);
		const hand = [0, 1, 2].map((k) => years.reduce((n, y) => n + ret(y * 12 + (q - 1) * 3 + k - 1, y * 12 + (q - 1) * 3 + k), 0) / years.length);
		const model = [0, 1, 2].map((k) => years.reduce((n, y) => n + monthReturns(s, y, q)[k], 0) / years.length);
		const handOwn = years.map((y) => {
			const qs = [1, 2, 3, 4].filter((x) => y * 12 + x * 3 - 1 <= u.lastMonth).map((x) => ret(y * 12 + (x - 1) * 3 - 1, y * 12 + x * 3 - 1));
			return ret(y * 12 + (q - 1) * 3 - 1, y * 12 + q * 3 - 1) - qs.reduce((a, b) => a + b, 0) / qs.length;
		});
		const own = ownQuarter(s, years, q, u.lastMonth);
		const r2 = (x: number) => Math.round(x * 10000) / 100;
		parts.push(
			`${sym}: sma10 model ${smaMonths(s, u.lastMonth, 10).toFixed(4)} sql ${avg(10).toFixed(4)}; sma3 model ${smaMonths(s, u.lastMonth, 3).toFixed(4)} sql ${avg(3).toFixed(4)}; ` +
				`Q${q} months model ${model.map(r2).join('/')} hand ${hand.map(r2).join('/')}; own model ${own.mean}pp ${own.up}/${own.years} hand ${r2(handOwn.reduce((a, b) => a + b, 0) / handOwn.length)}pp ${handOwn.filter((x) => x > 0).length}/${handOwn.length}`
		);
	}
	void monthIndex;
	return `hand check: ${parts.join(' ;; ')}`;
}

// ── T-013: the calendar of reports and dividends ────────────────────────────────

/** the reports and dividends of the model's universe, a portion a night (three requests a share, with pauses) */
export function runEventsJob(limit = 1500): Promise<EventsSummary> {
	return single('events', async () => {
		const id = startRun('events', 'yahoo');
		try {
			const m = getMarket().sqlite;
			const due = eventsDue(m, universeIds(universe(m))).slice(0, limit);
			const s = await loadEvents(m, due);
			finishRun(id, { status: s.errors.length > s.securities / 2 ? 'error' : 'ok', received: s.securities, added: s.loaded, error: s.errors.slice(0, 5).join('; ') || null });
			if (s.loaded) {
				dropUniverse();
				// the labels changed: the report lines again
				if (s.loaded > 100) logModel();
			}
			console.log(`events: ${s.securities} shares, ${s.loaded} with a calendar, ${s.none} without, ${s.errors.length} errors`);
			return s;
		} catch (e) {
			finishRun(id, { status: 'error', error: String(e) });
			throw e;
		}
	});
}

// ── T-022: strong moves of the securities one follows ───────────────────────────

/** the securities a user follows: positions held, watched or planned, and open hypotheses */
export function watchedIds(app: import('better-sqlite3').Database): number[] {
	const ids = new Set<number>();
	for (const r of app.prepare(`select distinct security_id as id from positions where stage in ('holding', 'watch', 'plan_buy', 'plan_sell')`).all() as { id: number }[]) ids.add(r.id);
	for (const r of app.prepare(`select distinct security_id as id from hypotheses where status = 'open'`).all() as { id: number }[]) ids.add(r.id);
	return [...ids];
}

/**
 * Every quarter of an hour: a followed security that moved today by at least max(2 ATR%, 3%) gets its move split
 * (market / sector / itself) recorded once a day, and its news collected; the screens show it as a banner.
 */
export function runMovesJob(now = new Date()) {
	return single('moves', async () => {
		const m = getMarket().sqlite;
		const mv = marketView(m);
		const ids = [...new Set((await forEachUser(() => watchedIds(getApp().sqlite))).flat())];
		const has = m.prepare('select 1 from news_moves where security_id = ? and date = ?');
		const put = m.prepare(
			`insert into news_moves (security_id, date, move_pct, atr_pct, market_pct, sector_pct, own_pct, news, top_title, created_at) values (?, ?, ?, ?, ?, ?, ?, 0, null, ?)`
		);
		const found = m.prepare(
			`select count(distinct n.id) as n, (select n2.title from news_links l2 join news_items n2 on n2.id = l2.news_id where l2.security_id = ? and l2.role = 'stock' and n2.published_at >= ? order by n2.published_at desc limit 1) as top
			   from news_links l join news_items n on n.id = l.news_id where l.security_id = ? and n.published_at >= ?`
		);
		let hits = 0;
		for (const id of ids) {
			const d = mv.dayMove(id);
			if (!d || !(d.prev > 0)) continue;
			const pct = (d.now / d.prev - 1) * 100;
			const atr = atrPct(m, id, d.date);
			if (!triggers(pct, atr) || has.get(id, d.date)) continue;
			const a = attribution(m, id, (x) => mv.dayMove(x));
			put.run(id, d.date, Math.round(pct * 100) / 100, atr === null ? null : Math.round(atr * 100) / 100, a?.market ?? null, a?.sector ?? null, a?.own ?? null, now.toISOString());
			await collect(m, id, { minutes: 10 }).catch((e) => console.error(`moves: news ${id}: ${e}`));
			const since = new Date(now.getTime() - 36 * 3600_000).toISOString();
			const f = found.get(id, since, id, since) as { n: number; top: string | null };
			m.prepare('update news_moves set news = ?, top_title = ? where security_id = ? and date = ?').run(f.n, f.top, id, d.date);
			hits++;
		}
		if (hits) console.log(`moves: ${hits} strong moves of ${ids.length} followed securities`);
		return hits;
	});
}

/**
 * 4.12.2026: the news titles in Latin letters — into Russian, one request to the translator a run (it is a public
 * endpoint that refuses a hurry and is left alone for a while after a refusal). Only what the owner can meet: the
 * news of the securities he follows, of the last week — their own first, then their sector's and market's. Whatever
 * the jobs and the screens collected is translated within the hour, whether «Новости» is open or not.
 */
export function runNewsRuJob() {
	return single('news-ru', async () => {
		const m = getMarket().sqlite;
		const ids = [...new Set((await forEachUser(() => watchedIds(getApp().sqlite))).flat())];
		if (!ids.length) return 0;
		let r = await translateNews(m, { ids, roles: ['stock'], days: 7 });
		if (!r.done && !r.paused) r = await translateNews(m, { ids, days: 7 });
		if (r.done) console.log(`news-ru: ${r.done} titles settled, ${r.left} left`);
		return r.done;
	});
}

/** T-015: every 5 minutes — new signals of the trade discipline go to each journal's devices */
export function runPushJob() {
	return single('push', async () => {
		// T-032 11г: the reminders are checked with the live quotes too (and after the daily prices — the same job)
		const n = (await forEachUser(() => (checkReminders(getApp().sqlite, getMarket().sqlite), sendSignals(getApp().sqlite, getMarket().sqlite)))).reduce((a, b) => a + b, 0);
		if (n) console.log(`push: ${n} signals sent`);
		return n;
	});
}

/** T-035: each user's run of the week when its weekday and hour come; the digest «N идей · M продать · K пересмотреть» */
export function runIdeasJob(now = new Date(), force = false) {
	return single('ideas', async () => {
		const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', hour12: false }).formatToParts(now);
		const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')!.value);
		const hour = Number(parts.find((p) => p.type === 'hour')!.value);
		const out = await forEachUser(async () => {
			const app = getApp().sqlite;
			const m = getMarket().sqlite;
			const st = readSignalSettings(app);
			if (!force && (wd !== st.weekday || hour < st.hour)) return null;
			const r = runIdeas(getApp().db, app, m, now, force);
			if ('needHistory' in r && r.needHistory?.length) queueSecurities(r.needHistory);
			if (!r.recorded) return r;
			const d = dayList(app, m);
			if (pushKinds(app).includes('ideas'))
				await notifyOnce(app, `ideas|${r.run}`, { title: 'Сигналы недели', body: `${r.recorded} идей · ${d.sell.length} продать · ${d.review.length + d.soft.length} пересмотреть · ${d.protect.length} выставить у брокера`, url: '/signals' });
			return r;
		});
		const done = out.filter((r) => r && r.recorded);
		if (done.length) console.log(`ideas: ${done.map((r) => `${r!.run} ${r!.recorded} ${JSON.stringify(r!.funnel)}`).join(' | ')}`);
		return done.length;
	});
}

/** T-034: the ratios of the shares without them (or older than a week), 800 a night, 40 at a time */
export function runStatsJob(limit = 800) {
	return single('stats', async () => {
		const m = getMarket().sqlite;
		// the user's own shares first (held, watched, picked, with open hypotheses), then the universe's
		const own = (
			await forEachUser(() =>
				(getApp().sqlite.prepare(`select security_id as id from positions where stage <> 'closed' union select security_id from shortlist union select security_id from hypotheses where status = 'open'`).all() as { id: number }[]).map((r) => r.id)
			)
		).flat();
		const ids = [...new Set([...missingStats(m, own), ...staleStats(m, limit)])].slice(0, limit + 200);
		let n = 0;
		for (let i = 0; i < ids.length; i += 40) {
			const chunk = ids.slice(i, i + 40);
			const r = await statsOf(m, chunk, { loadAtMost: chunk.length });
			n += [...r.values()].filter((x) => x.stats).length;
		}
		console.log(`stats: ${ids.length} shares asked, ${n} with ratios`);
		return n;
	});
}

/** T-033: the marks of every user's held securities — a new one opens a signal and a diary entry */
export function runPathJob() {
	return single('path', async () => {
		const r = await forEachUser(() => {
			const app = getApp().sqlite;
			const m = getMarket().sqlite;
			return updateFlagStates(app, m, israelDate(), (s) => void flagEntry(app, m, s));
		});
		const added = r.reduce((n, x) => n + x.added, 0);
		const cleared = r.reduce((n, x) => n + x.cleared, 0);
		console.log(`path: ${added} marks appeared, ${cleared} went away`);
		return { added, cleared };
	});
}

/** T-021: the day's protected share of every user's real portfolios */
export function runProtectionJob() {
	return single('protection', async () => {
		const n = (await forEachUser(() => recordProtectionDay(getApp().sqlite, getMarket().sqlite))).reduce((a, b) => a + b, 0);
		console.log(`protection: ${n} portfolios recorded`);
		return n;
	});
}

function logProtection() {
	const app = getApp().sqlite;
	const m = getMarket().sqlite;
	const p = readPParams(app);
	// the securities held in the real portfolios: their whole calculation, to check by hand
	const held = new Set<number>();
	for (const port of realPortfolios(app)) for (const x of portfolioProtection(app, m, port.id)?.items ?? []) held.add(x.securityId);
	for (const id of held) {
		const sym = (m.prepare('select symbol from ref_securities where id = ?').get(id) as { symbol: string }).symbol;
		const sec = { id };
		const t0 = Date.now();
		const it = protectionOf(app, m, sec.id).items[0];
		if (!it) continue;
		const b = barsOf(m, sec.id, 220);
		const last = b.slice(-p.atrDays - 1);
		const f = it.f;
		console.log(
			`protection: ${sym} ${Date.now() - t0} ms · close ${b.at(-1)?.date} ${b.at(-1)?.close} · price ${it.price} · ATR${p.atrDays} ${f.atr.toFixed(4)} (${f.atrPct.toFixed(2)}%) from ${last.map((x) => `${x.date.slice(5)} ${x.low}/${x.high}/${x.close}`).join(', ')}`
		);
		const low = (n: number) => Math.min(...b.slice(-n).map((x) => x.low ?? x.close));
		const sma = b.length >= p.sma ? b.slice(-p.sma).reduce((a, x) => a + x.close, 0) / p.sma : null;
		console.log(
			`protection: ${sym} low${p.lowShort} ${low(p.lowShort)} · low${p.lowLong} ${low(p.lowLong)} · sma${p.sma} ${sma?.toFixed(4) ?? '—'} → level ${f.level ? `${f.level.kind} ${f.level.value}` : 'none'} · stop ${f.stop} · limit ${f.limit} · trail ${f.trailPct}% (${f.trailStop}) · ${it.size ? `size ${it.size.qty} for ${it.size.budget.toFixed(2)} risk` : `position ${it.position?.qty}`} · check ATR ${atrOf(b, p.atrDays)?.toFixed(4)}`
		);
	}
	for (const port of realPortfolios(app)) {
		const s = portfolioProtection(app, m, port.id);
		if (!s) continue;
		console.log(`protection: portfolio ${port.id} protected ${s.protectedPct.toFixed(1)}% · max loss ${s.maxLoss.toFixed(2)} ${s.currency} · unprotected ${s.unprotected}`);
		for (const it of s.items)
			console.log(
				`protection: p${port.id} ${it.symbol} price ${it.price} · ATR ${it.f.atrPct.toFixed(2)}% · ${it.f.level ? `${it.f.level.kind} ${it.f.level.value}` : 'no level'} · stop ${it.f.stop} limit ${it.f.limit} · trail ${it.f.trailPct}% · ${it.recommended} (${it.why}) · loss ${it.maxLoss?.fixed.toFixed(0)}/${it.maxLoss?.trail.toFixed(0)} ${it.maxLoss?.currency} (${it.maxLoss?.pctFixed?.toFixed(1)}%/${it.maxLoss?.pctTrail?.toFixed(1)}%) · qty ${it.position?.qty}${it.approx ? ' · approx' : ''}`
			);
	}
}

function logCommodities() {
	const app = getApp().sqlite;
	const m = getMarket().sqlite;
	const t0 = Date.now();
	const pA = readParams(app, 'A', 'commodities');
	const { u, funds } = poolUniverse(app, m, 'commodities', pA.years);
	console.log(`commodities: ${u.stocks.length} funds in the universe, market ${u.bench.US?.symbol ?? '—'} · ${(funds ?? []).map((f) => `${f.symbol} ${f.group} ${f.years ?? '—'}y${f.excluded ? ` OUT ${f.excluded}` : ''}`).join(' · ')}`);
	if (!u.stocks.length) return;
	for (const v of ['A', 'B'] as const) {
		const p = readParams(app, v, 'commodities');
		const rows: string[] = [];
		for (const q of [1, 2, 3, 4]) {
			const r = runModel(u, v, q, p);
			const walk = r.walk.filter((w) => w.pickedMean !== null && w.allMean !== null);
			rows.push(`Q${q}: passed ${r.passed}, placebo ${r.placebo.mean} (${r.placebo.verdict} ${Math.round(r.placebo.share * 100)}%), walk ${walk.map((w) => `${w.year} ${w.picked} picked ${w.pickedMean}% vs all ${w.allMean}%`).join(', ') || '—'}, candidates ${r.candidates.map((c) => `${c.symbol} ${c.up}/${r.years.length} mean ${c.mean}%`).join(', ') || '—'}`);
		}
		console.log(`commodities ${v} (years ${p.years}, K ${p.k}, count ${p.count}): ${rows.join(' | ')}`);
	}
	// by hand: Q1 of GLD and UNG each year — the March adjusted close over the December one, straight from the table
	const q = m.prepare(`select p.adj_close as a from market_prices_monthly p join ref_securities s on s.id = p.security_id where s.symbol = ? and s.exchange_code <> 'TASE' and p.month = ?`);
	for (const sym of ['GLD', 'UNG']) {
		const s = u.stocks.find((x) => x.symbol === sym);
		if (!s) continue;
		const sr = securityResult(u, s.id, 'A', 1, pA);
		const hand = (sr?.years ?? []).map((y) => {
			const a = (q.get(sym, `${y - 1}-12`) as { a: number } | undefined)?.a;
			const b = (q.get(sym, `${y}-03`) as { a: number } | undefined)?.a;
			return a && b ? Math.round((b / a - 1) * 10000) / 100 : null;
		});
		console.log(`commodities: hand check ${sym} Q1 ${sr?.years.join(',')}: model ${sr?.price.join(' / ')} · hand ${hand.join(' / ')}`);
	}
	console.log(`commodities: report in ${Date.now() - t0} ms`);
}

function logScores() {
	const app = getApp().sqlite;
	const m = getMarket().sqlite;
	const cov = m.prepare(`select count(*) as n from ref_security_stats where data <> 'null'`).get() as { n: number };
	const held = app.prepare(`select distinct s.security_id as id, s.symbol from positions s join portfolios p on p.id = s.portfolio_id where s.stage in ('holding', 'plan_sell', 'watch', 'plan_buy') and p.kind = 'real' and p.auto_source_id is null`).all() as { id: number; symbol: string }[];
	const t0 = Date.now();
	const sc = scoresOf(m, held.map((h) => h.id));
	const ms = Date.now() - t0;
	const g = (x: (typeof sc)[number], f: 'quality' | 'growth' | 'valuation' | 'momentum') => x.factors[f].grade ?? '—';
	console.log(`score: ${cov.n} shares with ratios; ${held.length} held or watched in ${ms} ms — ${sc.map((x, i) => `${held[i].symbol} ${x.color}${x.total !== null ? ` ${Math.round(x.total * 100)}` : ''} Q${g(x, 'quality')} G${g(x, 'growth')} V${g(x, 'valuation')} M${g(x, 'momentum')}${x.trend ? (x.trend.above ? ' ↑sma200' : ' ↓sma200') : ''}`).join(' · ')}`);
	// by hand: the first held share's operating margin among its sector's peers
	const one = sc.find((x) => x.factors.quality.metrics.some((mm) => mm.key === 'operatingMargin' && mm.scope === 'sector'));
	if (one) {
		const mm = one.factors.quality.metrics.find((x) => x.key === 'operatingMargin')!;
		const peers = (m.prepare(`select data from ref_security_stats where data <> 'null'`).all() as { data: string }[]).length;
		const sym = held.find((h) => h.id === one.id)!.symbol;
		console.log(`score: hand check ${sym} (${one.sector}): operating margin ${(mm.value * 100).toFixed(1)}% — percentile ${(mm.pct * 100).toFixed(1)} among ${mm.peers} peers of the sector (${peers} shares with ratios in all); quality ${one.factors.quality.metrics.map((x) => `${x.key} ${(x.pct * 100).toFixed(0)}`).join(', ')} → ${(one.factors.quality.pct! * 100).toFixed(1)} ${one.factors.quality.grade}; total ${one.total} = mean of ${['quality', 'growth', 'valuation', 'momentum'].map((f) => one.factors[f as 'quality'].pct ?? '—').join(', ')}`);
	}
}

/** the momentum's numbers in the log (the owner cannot query the NAS): the table, two rebalances' choice with the closes they came from, SPY against its adjclose */
function logMomentum() {
	const app = getApp().sqlite;
	const m = getMarket().sqlite;
	const t0 = Date.now();
	const v = momentumView(app, m);
	if (!v.ready || v.data.missing.length) return void console.log(`momentum: no data yet — missing ${v.data.missing.join(', ') || '—'}${v.data.unknown.length ? `; not in the base ${v.data.unknown.join(', ')}` : ''}`);
	const pct = (x: number | null) => (x === null ? '—' : `${x}%`);
	console.log(`momentum: window ${v.window.from}…${v.window.to}, check from ${v.window.checkFrom}, ${Date.now() - t0} ms`);
	for (const r of v.table) console.log(`momentum: ${r.name} 10y cagr ${pct(r.full.cagr)} dd ${pct(r.full.maxDrawdown)} vol ${pct(r.full.vol)} sharpe ${r.full.sharpe} | check cagr ${pct(r.check.cagr)} dd ${pct(r.check.maxDrawdown)} sharpe ${r.check.sharpe} | BIL ${pct(r.safeShare)} turnover ${pct(r.turnover)}`);
	console.log(`momentum: walk ${v.walk.map((w) => `${w.variant} L${w.lookback} N${w.top} → ${pct(w.cagr)} sharpe ${w.sharpe}`).join(' ; ')} | placebo ${v.placebo.map((p) => `${p.variant} ${p.verdict} ${p.share}%`).join(' ; ')}`);
	console.log(`momentum: now ${v.current.map((c) => `${c.variant} ${c.month}: ${c.hold.join(', ')} (+${c.in.join(',') || '—'} −${c.out.join(',') || '—'})`).join(' ; ')}`);
	// the hand check: at two rebalances, the top picks with the two closes their signal is made of
	const p = v.params;
	const q = m.prepare(`select p.adj_close as a from market_prices_monthly p join ref_securities s on s.id = p.security_id where s.symbol = ? and s.exchange_code <> 'TASE' and p.month = ?`);
	for (const month of [monthAddJ(v.lastMonth!, -11), monthAddJ(v.lastMonth!, -5)]) {
		const end = monthAddJ(month, -1 - p.skip);
		const start = monthAddJ(end, -p.lookback);
		const top = p.universe
			.map((s) => {
				const a = (q.get(s, start) as { a: number } | undefined)?.a;
				const b = (q.get(s, end) as { a: number } | undefined)?.a;
				return a && b ? { s, a, b, r: b / a - 1 } : null;
			})
			.filter((x): x is { s: string; a: number; b: number; r: number } => !!x)
			.sort((x, y) => y.r - x.r)
			.slice(0, p.top + 1);
		console.log(`momentum: hand check ${month}: ${start}→${end} ${top.map((x) => `${x.s} ${x.a.toFixed(4)}→${x.b.toFixed(4)} ${(x.r * 100).toFixed(2)}%`).join(' ; ')}`);
	}
	const spy = v.curves.SPY;
	const a0 = (q.get('SPY', monthAddJ(v.window.from!, -1)) as { a: number } | undefined)?.a;
	const a1 = (q.get('SPY', v.lastMonth) as { a: number } | undefined)?.a;
	console.log(`momentum: SPY curve ${spy.at(-1)?.value}% vs adjclose ${a0 && a1 ? ((a1 / a0 - 1) * 100).toFixed(2) : '—'}%`);
	return true;
}

let started = false;
const tasks: { stop: () => unknown }[] = [];
let pricesTask: { stop: () => unknown } | null = null;

/** the morning load of daily closes at the time from the settings; called again when the time changes */
export function reschedulePrices() {
	pricesTask?.stop();
	const [h, m] = readSchedule(getMarket().sqlite).pricesAt.split(':').map(Number);
	pricesTask = cron.schedule(`${m} ${h} * * *`, () => void runPricesJob().catch((e) => console.error(`prices: ${e}`)), { timezone: TZ, name: 'prices' });
}

/** Stops the schedule: cron timers keep the process alive, and the container must stop on SIGTERM at once. */
export function stopScheduler() {
	for (const t of tasks.splice(0)) t.stop();
	pricesTask?.stop();
	pricesTask = null;
}

export function startScheduler() {
	if (started) return;
	started = true;
	// T-017: the momentum's report at start — the table and two rebalances' choice for a hand check
	// the first user's parameters (the owner's); with no data yet the screen's load runs — the report comes again after it
	const report = (left: number) =>
		setTimeout(() => {
			try {
				if (!asUser(listUsers()[0]?.id ?? 1, () => logMomentum()) && left > 0) report(left - 1);
			} catch (e) {
				console.error(`momentum: ${e}`);
			}
		}, 20_000 + (3 - left) * 100_000);
	report(3);
	// T-033: the marks of the held securities at start (the report names them), then each morning
	setTimeout(() => {
		void runPathJob()
			.then(() =>
				asUser(listUsers()[0]?.id ?? 1, () => {
					const app = getApp().sqlite;
					const m = getMarket().sqlite;
					for (const port of realPortfolios(app)) {
						const ids = (app.prepare(`select security_id as id, symbol from positions where portfolio_id = ? and stage in ('holding', 'plan_sell')`).all(port.id) as { id: number; symbol: string }[]);
						const fl = flagsFor(app, m, ids.map((x) => x.id));
						console.log(`path: portfolio ${port.id} — ${ids.map((x) => `${x.symbol}${fl[x.id] ? ` [${fl[x.id].join(', ')}]` : ''}`).join(' · ')}`);
					}
					// the acceptance: our month returns (daily closes with dividends) against Yahoo's monthly adjclose — one US, one TASE
					for (const tase of [false, true]) {
						const r = m.prepare(`select s.id, s.symbol from ref_securities s where s.exchange_code ${tase ? "= 'TASE'" : "<> 'TASE'"} and s.type = 'stock' and exists (select 1 from market_prices_monthly x where x.security_id = s.id and x.month >= '2025-01') and (select count(*) from market_prices_daily d where d.security_id = s.id and d.date >= '2025-01-01') > 200 order by s.id limit 1`).get() as { id: number; symbol: string } | undefined;
						if (!r) continue;
						const v = securityPath(app, m, r.id)!;
						const ours = new Map(monthlyReturns(v.months).map((x) => [x.m, x.r]));
						const y = m.prepare('select month, adj_close as a, close as c from market_prices_monthly where security_id = ? order by month').all(r.id) as { month: string; a: number; c: number }[];
						const divQ = m.prepare(`select group_concat(ex_date || ' ' || amount, ', ') as d from market_corporate_actions where security_id = ? and kind = 'dividend' and substr(ex_date, 1, 7) = ?`);
						const diffs: string[] = [];
						let worst = 0;
						for (let i = 1; i < y.length; i++) {
							const o = ours.get(y[i].month);
							if (o === undefined || y[i].month < monthAddP(v.asOf.slice(0, 7), -12) || y[i].month >= v.asOf.slice(0, 7)) continue;
							const yr = y[i].a / y[i - 1].a - 1;
							worst = Math.max(worst, Math.abs(o - yr) * 100);
							const dv = (divQ.get(r.id, y[i].month) as { d: string | null }).d;
							diffs.push(`${y[i].month} ${(o * 100).toFixed(2)}/${(yr * 100).toFixed(2)}${dv ? ` (Yahoo close ${((y[i].c / y[i - 1].c - 1) * 100).toFixed(2)}, div ${dv} on close ${y[i - 1].c})` : ''}`);
						}
						console.log(`path: months of ${r.symbol} ours/Yahoo adjclose, %: ${diffs.join(' · ')} — the largest gap ${worst.toFixed(2)} pp`);
					}
				})
			)
			.catch((e) => console.error(`path: ${e}`));
	}, 60_000);
	// T-031: the commodities' report — the list with its history, the four quarters of A and B, the candidates, GLD and UNG by hand
	setTimeout(() => {
		try {
			asUser(listUsers()[0]?.id ?? 1, () => {
				const e = ensureFunds(getMarket().sqlite, commoditySymbols(getApp().sqlite));
				if (e.missing.length) console.log(`commodities: loading the monthly prices of ${e.missing.join(', ')}`);
				if (e.promise) void e.promise.then(() => asUser(listUsers()[0]?.id ?? 1, () => logCommodities()));
				else logCommodities();
			});
		} catch (e) {
			console.error(`commodities: ${e}`);
		}
	}, 90_000);
	// T-034: the ratios now (not only at night), then the scores of the held shares and one percentile by hand
	setTimeout(() => {
		void runStatsJob()
			.then(() => asUser(listUsers()[0]?.id ?? 1, () => logScores()))
			.catch((e) => console.error(`score: ${e}`));
	}, 120_000);
	// T-035: the funnel of the week's ideas as it would choose now (nothing recorded), and the day's list
	setTimeout(() => {
		try {
			asUser(listUsers()[0]?.id ?? 1, () => {
				const app = getApp().sqlite;
				const m = getMarket().sqlite;
				const t0 = Date.now();
				const r = findIdeas(app, m);
				if (r.needHistory.length) queueSecurities(r.needHistory);
				const d = dayList(app, m);
				console.log(`ideas: preview in ${Date.now() - t0} ms — funnel ${JSON.stringify(r.funnel)} · TASE ${JSON.stringify(r.il)} · ${r.ideas.map((i) => `${i.rank}. ${m.prepare('select symbol from ref_securities where id = ?').pluck().get(i.s.id)} ${Math.round(i.s.total! * 100)} stop ${i.plan?.f.stop} target ${i.plan?.f.target} (${i.plan?.f.targetR}R) ${i.plan?.recommended}`).join(' · ')} | day: sell ${d.sell.length}, review ${d.review.length} + soft ${d.soft.map((x) => `${x.symbol} ${x.kind}`).join(', ')}, protect ${d.protect.map((x) => x.symbol).join(', ')}`);
			});
		} catch (e) {
			console.error('ideas: preview', e);
		}
	}, 150_000);
	// a self-check of the portfolio screen's requests on the real data (the owner saw a 500, 26.11.2026): each one's time or its error
	setTimeout(() => {
		void forEachUser(() => {
			const app = getApp().sqlite;
			const m = getMarket().sqlite;
			for (const port of listPortfolios(app)) {
				const out: string[] = [];
				const tryIt = (name: string, f: () => unknown) => {
					const t0 = Date.now();
					try {
						const r = f();
						out.push(`${name} ${Date.now() - t0} ms${r === null ? ' (null)' : ''}`);
					} catch (e) {
						out.push(`${name} FAILED`);
						console.error(`selfcheck: portfolio ${port.id} ${name}:`, e);
					}
				};
				tryIt('view', () => portfolioView(app, m, port.id));
				tryIt('protection', () => portfolioProtection(app, m, port.id));
				tryIt('path', () => portfolioPath(app, m, port.id));
				tryIt('flags', () => flagsFor(app, m, (app.prepare('select security_id as id from positions where portfolio_id = ?').all(port.id) as { id: number }[]).map((x) => x.id)));
				console.log(`selfcheck: user ${currentUserId()} portfolio ${port.id}: ${out.join(' · ')}`);
				// owner 27.11.2026 «почему стоимость только 150к»: what the value is made of (the log stays on the NAS)
				try {
					const v = portfolioView(app, m, port.id);
					if (v && v.positions.length > 3) {
						const held = v.positions.filter((x) => x.qty > 1e-9 && x.stage !== 'closed');
						console.log(
							`selfcheck: value p${port.id} ${v.portfolio.currency}: value ${Math.round(v.summary.value)} = positions ${Math.round(held.reduce((n, x) => n + x.valuePc, 0))} + cash ${Math.round(v.summary.cash)} · ${held.length} held · ` +
								held.map((x) => `${x.symbol} ${x.stage} ${+x.qty.toFixed(4)}×${x.lastPrice ?? '—'}${x.priceUnit === 'ILA' ? 'ag' : x.priceUnit}=${Math.round(x.valuePc)}`).join(', ')
						);
					}
				} catch (e) {
					console.error(`selfcheck: value: ${e}`);
				}
			}
			const t0 = Date.now();
			try {
				signalsBlock(app, m);
				console.log(`selfcheck: user ${currentUserId()} signals ${Date.now() - t0} ms`);
			} catch (e) {
				console.error(`selfcheck: signals:`, e);
			}
		}).catch((e) => console.error(`selfcheck: ${e}`));
	}, 75_000);
	// T-021: the protective plan of every real position, with what it is computed from (the log stays on the NAS)
	setTimeout(() => {
		try {
			asUser(listUsers()[0]?.id ?? 1, () => logProtection());
		} catch (e) {
			console.error(`protection: ${e}`);
		}
	}, 40_000);
	// T-032: the notes and theses written before the diary move into it once (and stay in step after)
	void forEachUser(() => syncDecisions(getApp().sqlite, getMarket().sqlite))
		.then((n) => n.some((x) => x) && console.log(`journal: ${n.reduce((a, b) => a + b, 0)} decisions from earlier purchases`))
		.catch((e) => console.error(`journal: ${e}`));
	const at = (expr: string, name: string, f: () => unknown) =>
		tasks.push(cron.schedule(expr, () => void Promise.resolve(f()).catch((e) => console.error(`${name}: ${e}`)), { timezone: TZ, name }));
	// daily closes: both exchanges are closed by the Israeli morning (the time is in the settings)
	reschedulePrices();
	// live quotes: checked every minute, run when due by the settings
	at('* * * * *', 'quotes', () => (quotesDue() ? runQuotesJob() : undefined));
	// T-022: strong moves of the followed securities — their news and a banner
	at('*/15 * * * *', 'moves', () => runMovesJob());
	// T-015: the trade discipline's signals to the phones (Web Push)
	at('*/5 * * * *', 'push', () => runPushJob());
	// the news titles into Russian: one request every five minutes
	at('2-59/5 * * * *', 'news-ru', () => runNewsRuJob());
	at('30 6 * * 0', 'listings', runListingsJob);
	at('20 8 * * *', 'profiles', runProfilesJob);
	// monthly bars for the model: every night hour, a portion each, until all are fresh
	at('35 0-5 * * *', 'monthly', () => runMonthlyJob());
	// T-013: reports and dividends of the model's universe — after the monthly bars, a portion a night
	at('50 5 * * *', 'events', () => runEventsJob());
	// after the morning closes: the first weekday of a quarter is the model's
	at('55 9 * * 1-5', 'model', () => runModelJob());
	// T-021: the protected share of each real portfolio, once a day after the morning closes
	at('50 9 * * *', 'protection', () => runProtectionJob());
	// T-033: the marks of the return's path of the held securities
	at('52 9 * * *', 'path', () => runPathJob());
	// T-035: the week's ideas at the hour each user chose (Sunday 20:00 by default), and the digest to the phone
	at('7 * * * *', 'ideas', () => runIdeasJob());
	// T-034: the ratios of the universe's shares for the quant score, in portions at night
	at('15 1 * * *', 'stats', () => runStatsJob());
	at('0 9 * * 6', 'gaps', runGapsJob);
	at('40 3 * * *', 'backup-app', () => runBackupJob('app'));
	at('10 4 * * 0', 'backup-market', () => runBackupJob('market'));

	// catch up what was missed while the app was down
	void (async () => {
		const listings = lastListings();
		if (!listings || Date.now() - listings.getTime() > WEEK) {
			console.log(`listings: ${listings ? 'missed run since ' + listings.toISOString() : 'never loaded'} — catching up`);
			await runListingsJob();
		}
		const prices = lastRun('prices');
		if (!prices || israelDate(prices) < israelDate()) await runPricesJob();
		else await runHistoryJob();
		// the dollar rate (section 18): portfolios need it before the next morning's run
		if (!lastRun('fx')) await runFxJob().catch((e) => console.error(`fx: ${e}`));
		await runProfilesJob().catch((e) => console.error(`profiles: ${e}`));
		// T-013: the first fill of the report calendar runs in the background (about half an hour)
		void runEventsJob().catch((e) => console.error(`events: ${e}`));
		try {
			logModel();
		} catch (e) {
			console.error(`model: ${e}`);
		}
		// T-023: the risk map of each real portfolio — the clusters of tickers only, no amounts
		await forEachUser((u) => {
			for (const p of getApp().sqlite.prepare(`select id from portfolios where kind = 'real' and archived_at is null and auto_source_id is null`).all() as { id: number }[]) {
				const t = performance.now();
				const r = riskView(getApp().sqlite, getMarket().sqlite, p.id);
				if (!r || r.now.held < 2) continue;
				// clusters: the positions joined by ties above 0.7
				const parent = r.securities.map((_, i) => i);
				const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
				for (const [a, b] of r.links) parent[find(a)] = find(b);
				const groups = new Map<number, string[]>();
				r.securities.forEach((s, i) => (groups.get(find(i)) ?? groups.set(find(i), []).get(find(i))!).push(s.role === 'job' ? `[job ${s.symbol}]` : s.symbol));
				console.log(
					`risk: user ${u.id} portfolio ${p.id}: ${r.now.held} positions, ${r.now.bets.toFixed(1)} bets, vol ${(r.now.vol * 100).toFixed(0)}%, job ${r.now.job?.toFixed(2) ?? '—'}, δ ${r.delta}, ${Math.round(performance.now() - t)} ms; clusters: ` +
						[...groups.values()].filter((g) => g.length > 1).map((g) => g.join('+')).join(' | ') +
						` ; weeks: ${r.securities.map((s) => `${s.symbol} ${s.weeks}`).join(', ')} ; top ties: ` +
						r.securities
							.flatMap((a, i) => r.securities.map((b, j) => ({ i, j, c: r.corr[i][j] })).filter((x) => x.i < x.j).map((x) => ({ ...x, a: a.symbol, b: r.securities[x.j].symbol })))
							.sort((x, y) => y.c - x.c)
							.slice(0, 8)
							.map((x) => `${x.a}-${x.b} ${x.c.toFixed(2)}`)
							.join(', ') +
						' ; map neighbours: ' +
						r.securities
							.map((a) => {
								const near = r.securities
									.filter((b) => b !== a)
									.map((b) => ({ b, d: Math.hypot(a.xy[0] - b.xy[0], a.xy[1] - b.xy[1]) }))
									.sort((x, y) => x.d - y.d)
									.slice(0, 2);
								return `${a.symbol}→${near.map((x) => x.b.symbol).join('/')}`;
							})
							.join(', ')
				);
			}
		}).catch((e) => console.error(`risk: ${e}`));
		const bApp = lastRun('backup-app');
		if (!bApp || Date.now() - bApp.getTime() > 26 * 3600 * 1000) await runBackupJob('app');
		const bMarket = lastRun('backup-market');
		if (!bMarket || Date.now() - bMarket.getTime() > WEEK) await runBackupJob('market');
	})().catch((e) => console.error(`catch-up: ${e}`));
}
