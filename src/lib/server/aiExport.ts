import type Database from 'better-sqlite3';
import { israelDate } from '../hypothesis.js';
import { dividendView } from './dividends.js';
import { listEntries, type EntryView } from './diary.js';
import { planOf } from './discipline.js';
import { eventsOf, cashOf, portfolioView } from './portfolio.js';
import { liveSignals } from './reminders.js';
import { portfolioReport } from './report.js';
import { plainText } from './richtext.js';
import { riskView } from './risk.js';

/**
 * «Экспорт для AI» (owner 8.12.2026: «чтобы анализировать свой портфель, его изменения и события в нем, я хочу одним
 * нажатием портировать всю информацию необходимую для AI»): the portfolio as one Markdown text for a chat with a
 * model — compact tables rather than JSON, in English (a model reads it the same in any language, the owner asks in
 * his). Built in parts, so the screen can show how far it got; each part is built on request and never stored.
 * Cancelled and reversed records are left out: only what counts.
 */
export const AI_PARTS = ['summary', 'positions', 'history', 'results', 'income', 'risk', 'diary'] as const;
export type AiPart = (typeof AI_PARTS)[number];

type View = NonNullable<ReturnType<typeof portfolioView>>;

/** 1234.5 → «1234.5»: plain numbers a model parses without guessing the separators */
const num = (x: number | null | undefined, d = 2) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : String(Math.round(x * 10 ** d) / 10 ** d));
const pct = (x: number | null | undefined, d = 2) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : `${x > 0 ? '+' : ''}${num(x, d)}%`);
/** a fraction as a percent: 0.183 → «18.3%» */
const frac = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? '—' : `${num(x * 100, d)}%`);
const cell = (x: unknown) => (x === null || x === undefined || x === '' ? '—' : String(x).replace(/\|/g, '/').replace(/\s*\n\s*/g, ' / '));
function table(head: string[], rows: unknown[][]): string {
	if (!rows.length) return '_none_\n';
	return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n') + '\n';
}
const unitOf = (p: { priceUnit: string; currency: string }) => (p.priceUnit === 'ILA' ? 'ILA' : p.currency);

/** what is counted: neither cancelled nor a reversal nor reversed */
function counted<T extends { id: number; kind: string; cancelledAt: string | null; reversesEventId: number | null }>(list: T[]): T[] {
	const reversed = new Set(list.filter((e) => e.kind === 'reverse' && !e.cancelledAt).map((e) => e.reversesEventId!));
	return list.filter((e) => !e.cancelledAt && e.kind !== 'reverse' && !reversed.has(e.id));
}

function summary(v: View, today: string): string {
	const s = v.summary;
	const pc = s.currency;
	const open = v.positions.filter((p) => p.stage !== 'closed' && p.qty > 0);
	const lines = [
		`# Portfolio «${v.portfolio.name}» — data for analysis`,
		'',
		`Exported ${today} from the owner's investment journal. Portfolio currency: ${pc}. Kind: ${v.portfolio.kind}${v.portfolio.sourceName ? ` (kept automatically for the source «${v.portfolio.sourceName}»)` : ''}.`,
		'',
		'How to read it:',
		`- Money is in ${pc} unless a column names another currency. Prices are in the security's own unit: TASE shares in ILA (agorot, 1/100 ILS), others in their currency.`,
		'- Cancelled and reversed records are left out. «opening» = shares transferred in from another broker, «basis» = their purchase price added later.',
		'- Sections: summary and allocation; open positions with their plans; the full history of trades and money; month-by-month results against the benchmark and closed trades; dividends; risk and active signals; the owner\'s diary and decisions.',
		'',
		'## Summary',
		`- Value: ${num(s.value)} ${pc} — in securities ${num(s.held)}, cash ${num(s.cash)}${s.balances.length > 1 ? ` (${s.balances.map((b) => `${num(b.amount)} ${b.currency}`).join(', ')})` : ''}`,
		`- Time-weighted return since ${s.from ?? '—'}: ${pct(s.twrPct)}; benchmark ${s.benchmark.label} over the same period: ${pct(s.benchmark.returnPct)}`,
		`- Realized profit: ${num(s.realizedPc)} ${pc}; unrealized: ${num(s.unrealizedPc)} ${pc}`,
		`- Money put in (deposits less withdrawals; a purchase beyond the cash counts as a deposit): ${num(s.invested)} ${pc}`,
		s.taxAccrued !== null && s.taxAccrued !== undefined ? `- Tax accrued on realized gains: ${num(s.taxAccrued as number)} ${pc}` : '',
		s.day ? `- Today: ${pct(s.day.pct)} (${num(s.day.money)} ${pc})` : '',
		`- USD/ILS: ${num(s.fxUsd, 4)}; prices as of ${s.pricesAsOf ?? '—'}${s.quotesAt ? `, intraday quotes at ${s.quotesAt}` : ''}`,
		`- Open positions: ${open.length}; closed: ${v.positions.filter((p) => p.stage === 'closed').length}; watched or planned: ${v.positions.filter((p) => p.stage !== 'closed' && !(p.qty > 0)).length}`
	].filter((x) => x !== '');
	// the allocation of what is held: by sector (a fund by its own sector weights when known), country, currency
	const by = (key: (p: (typeof open)[number]) => [string, number][]) => {
		const m = new Map<string, number>();
		for (const p of open) for (const [k, w] of key(p)) m.set(k, (m.get(k) ?? 0) + w);
		return [...m].sort((a, b) => b[1] - a[1]).map(([k, w]) => `${k} ${num(w, 1)}%`).join(', ');
	};
	const sw = (p: (typeof open)[number]): [string, number][] => {
		const f = p.profile?.sectorWeights;
		if (f && Object.keys(f).length) {
			const total = Object.values(f).reduce((a, b) => a + b, 0) || 1;
			return Object.entries(f).map(([k, w]) => [k, (p.weight * w) / total]);
		}
		return [[p.profile?.sector ?? (p.profile?.kind === 'etf' ? 'fund (sectors unknown)' : 'unknown'), p.weight]];
	};
	lines.push(
		'',
		'## Allocation (share of the whole value, cash included)',
		`- By sector: ${by(sw) || '—'}`,
		`- By country: ${by((p) => [[p.profile?.country ?? 'unknown', p.weight]]) || '—'}`,
		`- By currency: ${by((p) => [[p.currency, p.weight]]) || '—'}; cash ${num(s.value > 0 ? (s.cash / s.value) * 100 : 0, 1)}%`
	);
	return lines.join('\n') + '\n';
}

function positions(app: Database.Database, v: View): string {
	const pc = v.summary.currency;
	const open = v.positions.filter((p) => p.stage !== 'closed' && p.qty > 0).sort((a, b) => b.valuePc - a.valuePc);
	const watched = v.positions.filter((p) => p.stage !== 'closed' && !(p.qty > 0));
	const hyp = app.prepare(
		`select id, direction, signal_type as signalType, thesis, invalidation, entry_date as entryDate, entry_price as entryPrice, horizon_date as horizonDate,
		        status, return_pct as returnPct, benchmark_return_pct as benchPct, excess_pct as excessPct from hypotheses where id = ?`
	);
	const out = [
		'## Open positions',
		table(
			['Symbol', 'Name', 'Exchange', 'Unit', 'Qty', 'Avg price', 'Last price', 'Price date', `Value ${pc}`, 'Weight %', `Unrealized ${pc}`, 'Unrealized %', `Realized ${pc}`, 'Day %', 'Sector', 'Country', 'Opened'],
			open.map((p) => [
				p.symbol,
				p.name,
				p.exchange,
				unitOf(p),
				num(p.qty, 4),
				num(p.avgPrice, 4),
				num(p.lastPrice, 4),
				p.lastDate,
				num(p.valuePc),
				num(p.weight),
				num(p.unrealizedPc),
				pct(p.unrealizedPct),
				num(p.realizedPc),
				pct(p.dayPct),
				p.profile?.sector ?? (p.profile?.kind === 'etf' ? 'fund' : null),
				p.profile?.country,
				p.openedAt
			])
		)
	];
	const notes: string[] = [];
	for (const p of [...open, ...watched]) {
		const plan = planOf(app, p.id);
		const hs = p.hypotheses.map((h) => hyp.get(h) as Record<string, unknown> | undefined).filter(Boolean) as Record<string, unknown>[];
		const parts: string[] = [];
		if (plan) {
			const conds = [
				plan.thesis ? `thesis: ${plan.thesis}` : '',
				plan.wrongIf ? `wrong if: ${plan.wrongIf}` : '',
				plan.stop !== null ? `stop ${num(plan.stop, 4)}` : plan.noStopReason ? `no stop: ${plan.noStopReason}` : '',
				plan.target !== null ? `target ${num(plan.target, 4)}` : '',
				plan.reviewDate ? `review on ${plan.reviewDate}` : ''
			].filter(Boolean);
			if (conds.length) parts.push(`- Conditions (${plan.kind}, set ${plan.createdAt.slice(0, 10)}): ${conds.join('; ')}`);
		}
		if (p.plan) parts.push(`- Pending: ${p.plan.kind}${p.plan.price ? ` at ${num(p.plan.price, 4)}` : ''}${p.plan.amount ? `, amount ${num(p.plan.amount)}` : ''}${p.plan.date ? ` (${p.plan.date})` : ''}${p.plan.note ? ` — ${p.plan.note}` : ''}`);
		for (const h of hs)
			parts.push(
				`- Hypothesis #${h.id} (${h.direction}, ${h.signalType}, ${h.status}): ${h.thesis ?? ''}${h.invalidation ? `; invalid if: ${h.invalidation}` : ''}; entry ${h.entryDate} at ${num(h.entryPrice as number, 4)}, horizon ${h.horizonDate}; return ${pct(h.returnPct as number)} vs benchmark ${pct(h.benchPct as number)}`
			);
		if (parts.length) notes.push(`### ${p.symbol} — ${p.name} (${p.stage})`, ...parts, '');
	}
	if (notes.length) out.push('', '## Plans, theses and hypotheses by position', '', ...notes);
	if (watched.length)
		out.push(
			'',
			'## Watched and planned (not held)',
			table(
				['Symbol', 'Name', 'Stage', 'Unit', 'Last price', 'Price date', 'Since'],
				watched.map((p) => [p.symbol, p.name, p.stage, unitOf(p), num(p.lastPrice, 4), p.lastDate, p.openedAt])
			)
		);
	return out.join('\n') + '\n';
}

function history(app: Database.Database, v: View, id: number): string {
	const pc = v.summary.currency;
	type Row = { date: string; id: number; kind: string; symbol: string; qty?: number | null; price?: number | null; fee?: number | null; amount?: string; cost?: number | null; note?: string | null };
	const rows: Row[] = [];
	for (const p of v.positions)
		for (const e of counted(eventsOf(app, p.id)))
			rows.push({ date: e.date, id: e.id, kind: e.funding === 'dividends' ? `${e.kind} (with dividends)` : e.kind, symbol: p.symbol, qty: e.qty, price: e.price, fee: e.fee || null, amount: e.amount === null ? undefined : `${num(e.amount)} ${e.currency}`, cost: e.costTotal, note: e.note });
	const bySym = new Map(v.positions.map((p) => [p.id, p.symbol]));
	for (const c of counted(cashOf(app, id)))
		rows.push({
			date: c.date,
			id: 1e9 + c.id,
			kind: `cash: ${c.kind}`,
			symbol: c.positionId ? (bySym.get(c.positionId) ?? '') : '',
			amount: `${num(c.amount)} ${c.currency}${c.toAmount !== null ? ` → ${num(c.toAmount)} ${c.toCurrency}` : ''}`,
			note: c.note
		});
	rows.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
	return [
		'## History: every trade, plan, note and money movement, oldest first',
		'Kinds: watch, plan_buy, buy, plan_sell, sell, drop (stopped watching), note, opening, basis; cash: deposit, withdraw, convert, dividend, fee, tax. «buy (with dividends)» — a purchase paid with the dividends received (reinvested).',
		'',
		table(
			['Date', 'Kind', 'Symbol', 'Qty', 'Price', 'Fee', 'Amount', `Purchase cost ${pc}`, 'Note'],
			rows.map((r) => [r.date, r.kind, r.symbol, num(r.qty, 4), num(r.price, 4), num(r.fee), r.amount, num(r.cost), r.note])
		)
	].join('\n');
}

function results(app: Database.Database, market: Database.Database, v: View, id: number, today: string): string {
	const pc = v.summary.currency;
	const r = portfolioReport(app, market, id, today);
	const closed = v.positions.filter((p) => p.stage === 'closed');
	const out = ['## Results by month (time-weighted, against the benchmark)'];
	if (r) {
		out.push(
			`Benchmark: ${r.benchLabel}. Since ${r.from ?? '—'}: portfolio ${pct(r.total.pct)}, benchmark ${pct(r.total.benchPct)}.`,
			'',
			table(
				['Month', 'Return %', 'Benchmark %', `Start ${pc}`, `End ${pc}`, `Flows ${pc}`, `Gain ${pc}`, 'Realized', 'Dividends', 'Costs', 'Unrealized'],
				r.months.map((m) => [m.month, pct(m.pct), pct(m.benchPct), num(m.valueStart), num(m.valueEnd), num(m.flows), num(m.gain), num(m.realized), num(m.dividends), num(m.costs), num(m.unrealized)])
			),
			'## Closed trades (each sale matched to its purchases)',
			`Trades: ${r.summary.n}; profit ${num(r.summary.profitPc)} ${pc}; winners ${r.summary.wins}; beat the benchmark ${r.summary.beat} of ${r.summary.withBench}; average win ${pct(r.summary.avgWinPct)} in ${num(r.summary.avgDaysWin, 0)} days, average loss ${pct(r.summary.avgLossPct)} in ${num(r.summary.avgDaysLoss, 0)} days; sold early (the price rose 10%+ after the sale): ${r.summary.soldEarly}.`,
			'',
			table(
				['Symbol', 'Bought', 'Sold', 'Days', 'Qty', 'Return %', `Profit ${pc}`, 'Benchmark %', 'Excess %', 'Price since sale %', 'Basis'],
				r.trades.map((t) => [t.symbol, t.buyDate, t.sellDate, t.days, num(t.qty, 4), pct(t.returnPct), num(t.profitPc), pct(t.benchPct), pct(t.excess), pct(t.afterPct), t.kind + (t.fromTransfer ? ' (from transfer)' : '')])
			)
		);
	}
	out.push(
		'## Closed positions',
		table(
			['Symbol', 'Name', 'Opened', 'Closed', `Realized ${pc}`, 'Realized %'],
			closed.map((p) => [p.symbol, p.name, p.openedAt, p.closedAt, num(p.realizedPc), pct(p.realizedPct)])
		)
	);
	return out.join('\n');
}

function income(app: Database.Database, market: Database.Database, id: number, today: string): string {
	const d = dividendView(app, market, id, today);
	if (!d) return '## Dividends\n_none_\n';
	return [
		`## Dividends (${d.year})`,
		`Received this year: ${num(d.received)} ${d.currency}; expected over a year at the current holdings: ${num(d.income)} ${d.currency}; yield of the held positions: ${pct(d.portfolioYield)}.`,
		...(d.reinvest
			? [
					`Reinvested (purchases marked as paid with dividends, ${d.reinvest.count}: ${d.reinvest.symbols.join(', ')}): ${num(d.reinvest.total)} ${d.currency} in all, ${num(d.reinvest.year)} ${d.currency} in ${d.year}; the shares of them still held cost ${num(d.reinvest.heldCost)} and are worth ${num(d.reinvest.heldValue)} ${d.currency} now (${pct(d.reinvest.gainPct)}).`
				]
			: []),
		'',
		table(
			['Symbol', 'Qty', `Received ${d.year} ${d.currency}`, 'Per share, last 12 months', 'Payments (12 m)', 'Yield now %', 'Yield on cost %', `Annual income ${d.currency}`, 'Years of growth', 'Cut', 'Next ex-date', 'Total return since purchase %'],
			d.rows.map((x) => [x.symbol, num(x.qty, 4), num(x.received), num(x.ttm, 4), x.payments12, pct(x.yieldNow), pct(x.yieldOnCost), num(x.annualIncome), x.growthYears, x.cut ? 'yes' : '', x.next ? `${x.next}${x.nextGuessed ? ' (estimated)' : ''}` : '', pct(x.totalReturn, 1)])
		)
	].join('\n');
}

function risk(app: Database.Database, market: Database.Database, id: number, today: string): string {
	const out = ['## Risk (weekly returns, 2 years)'];
	const r = riskView(app, market, id, { today });
	const measured = r ? r.securities.filter((x) => x.role === 'held' && !r.loading.includes(x.id)).length : 0;
	if (r && measured) {
		const sym = new Map(r.securities.map((s) => [s.id, s.symbol]));
		out.push(
			`- Expected yearly swing of the portfolio (volatility): ±${frac(r.now.vol)}; independent bets: ${num(r.now.bets, 1)} of ${r.now.held} positions${r.now.job !== null ? `; tie to the owner's employer share: ${num(r.now.job, 2)}` : ''}.`,
			`- Lowest-risk mix of the same positions: ±${frac(r.details.minRisk.vol)}, ${num(r.details.minRisk.bets, 1)} bets; equal risk mix: ±${frac(r.details.parity.vol)}, ${num(r.details.parity.bets, 1)} bets.`,
			'',
			'Share of the money and of the risk, by position:',
			table(
				['Symbol', 'Money %', 'Risk %'],
				r.rows.map((x) => [sym.get(x.id), frac(x.money), frac(x.risk)])
			),
			'Pairs moving together (correlation above 0.7):',
			r.links.length ? r.links.map(([a, b, c]) => `- ${r.securities[a].symbol} — ${r.securities[b].symbol}: ${num(c, 2)}`).join('\n') + '\n' : '_none_\n'
		);
		if (r.loading.length) out.push(`(Price history still loading for ${r.loading.length} securities — they are left out.)`);
	} else out.push('_not enough price history yet_');
	const sig = liveSignals(app, market, today).filter((s) => s.portfolioId === id);
	out.push(
		'',
		'## Active signals (the owner\'s own conditions that fired)',
		table(
			['Signal', 'Symbol', 'Price', 'Price date', 'Stop', 'Target', 'Review date'],
			sig.map((s) => [s.kind + (s.flag ? ` (${s.flag})` : ''), s.symbol, num(s.price, 4), s.priceDate, num(s.stop, 4), num(s.target, 4), s.reviewDate])
		)
	);
	return out.join('\n');
}

const textOf = (e: Pick<EntryView, 'body' | 'format'>) => (e.format === 'html' ? plainText(e.body) : e.body).trim();

function diary(app: Database.Database, market: Database.Database, id: number): string {
	// the decisions with what was expected and how it came out
	const dec = app
		.prepare(
			`select d.created_at as at, d.type, d.basis, d.expectation, d.review_date as review, d.outcome, d.outcome_at as outcomeAt, p.symbol, t.body_text as thesis, c.body_text as conclusion
			   from decisions d
			   left join positions p on p.id = d.position_id
			   left join journal_entries t on t.id = d.thesis_entry_id
			   left join journal_entries c on c.id = d.conclusion_entry_id
			  where d.cancelled_at is null and (d.portfolio_id = ? or p.portfolio_id = ?)
			  order by d.created_at`
		)
		.all(id, id) as { at: string; type: string; basis: string; expectation: string | null; review: string | null; outcome: string | null; outcomeAt: string | null; symbol: string | null; thesis: string | null; conclusion: string | null }[];
	const out = [
		'## Decisions (why each trade was made, what was expected, how it came out)',
		table(
			['Date', 'Decision', 'Symbol', 'Basis', 'Why', 'Expected', 'Review', 'Came true?', 'Conclusion'],
			dec.map((d) => [d.at.slice(0, 10), d.type, d.symbol, d.basis, d.thesis, d.expectation, d.review, d.outcome ? `${d.outcome} (${d.outcomeAt?.slice(0, 10) ?? ''})` : '', d.conclusion])
		),
		"## Diary: the owner's notes about this portfolio and its securities, newest first"
	];
	const all: EntryView[] = [];
	let before: number | null = null;
	for (let i = 0; i < 5; i++) {
		const page = listEntries(app, market, { scope: { type: 'portfolio', id: String(id) }, inherit: true, limit: 100, before });
		all.push(...page.items);
		if (!page.next) break;
		before = page.next;
	}
	if (!all.length) out.push('_none_');
	for (const e of all) {
		const about = e.links.map((l) => l.label).filter(Boolean);
		out.push('', `### ${e.createdAt.slice(0, 10)} · ${e.kind}${about.length ? ` · about ${[...new Set(about)].join(', ')}` : ''}`, textOf(e));
		if (e.assessment) out.push(`Assessment: ${e.assessment}`);
		for (const a of e.answers) out.push(`> ${a.createdAt.slice(0, 10)} (${a.kind}): ${textOf(a).replace(/\n+/g, ' ')}`);
	}
	if (all.length === 500) out.push('', '(Only the 500 latest entries.)');
	return out.join('\n') + '\n';
}

/** One part of the export as Markdown; null when there is no such portfolio. */
export function aiExportPart(app: Database.Database, market: Database.Database, id: number, part: AiPart, today = israelDate()): string | null {
	const v = portfolioView(app, market, id, today);
	if (!v) return null;
	switch (part) {
		case 'summary':
			return summary(v, today);
		case 'positions':
			return positions(app, v);
		case 'history':
			return history(app, v, id);
		case 'results':
			return results(app, market, v, id, today);
		case 'income':
			return income(app, market, id, today);
		case 'risk':
			return risk(app, market, id, today);
		case 'diary':
			return diary(app, market, id);
	}
}

/** the whole text, the parts in order (tests; the screen asks for them one by one) */
export function aiExport(app: Database.Database, market: Database.Database, id: number, today = israelDate()): string | null {
	const parts = AI_PARTS.map((p) => aiExportPart(app, market, id, p, today));
	return parts[0] === null ? null : parts.join('\n');
}
