import type Database from 'better-sqlite3';
import { israelDate, type Errors } from '../hypothesis.js';
import { addCash } from './portfolio.js';
import { InputError } from './journal.js';

const bad = (errors: Record<string, string>) => new InputError(errors as Errors);

/**
 * Owner 18.12.2026: «вот эти дивиденды были за 2026 год — введи их мне в портфель». A broker's list of payments,
 * pasted as text, becomes the portfolio's «Дивиденд» records — one line a payment: the ticker, the date and the
 * amount, in any order and with any words around them («ABC 15.03.2026 +$12.40», «2026-03-15 ABC 12.40»).
 * - The payments of one ticker on one day are added up: a broker's correction (−2.00 after +2.00) cancels out;
 *   a day whose sum is not above zero is left out with its reason.
 * - Each is tied to the portfolio's position of the ticker (an open one first), so it shows in «Дивиденды» next to
 *   the estimate; a ticker without a position goes into the money with the ticker as its note.
 * - A payment already recorded (the same position or note, day and sum) is skipped, so pasting twice adds nothing.
 * - The amounts are what the broker shows (usually after the tax withheld); the currency — ₪ / ILS in the line,
 *   otherwise dollars.
 * Nothing is written until the person has seen the list and confirmed it.
 */
export interface StatementLine {
	symbol: string;
	date: string;
	amount: number;
	currency: 'USD' | 'ILS';
	positionId: number | null;
	/** new — to be recorded; dup — already recorded; skip — left out (reason) */
	status: 'new' | 'dup' | 'skip';
	reason?: string;
	/** the source lines it came from, 1-based */
	lines: number[];
}

export interface StatementResult {
	items: StatementLine[];
	/** lines with no ticker, date or amount — shown back as they were */
	unread: { line: number; text: string }[];
	added: number;
}

const DATE = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b|\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/;
const AMOUNT = /([+\-−–]?)\s*(?:\$|₪|USD|ILS)?\s*([+\-−–]?)\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/g;
const TICKER = /\b[A-Z][A-Z0-9]{0,5}(?:[.-][A-Z0-9]{1,3})?\b/;

/** one line → ticker, date, signed amount, currency; null — not a payment line */
export function readLine(text: string): { symbol: string; date: string; amount: number; currency: 'USD' | 'ILS' } | null {
	const dm = DATE.exec(text);
	if (!dm) return null;
	const date = dm[1] ? `${dm[1]}-${dm[2].padStart(2, '0')}-${dm[3].padStart(2, '0')}` : `${dm[6]}-${dm[5].padStart(2, '0')}-${dm[4].padStart(2, '0')}`;
	if (Number.isNaN(Date.parse(date + 'T12:00:00Z')) || new Date(date + 'T12:00:00Z').toISOString().slice(0, 10) !== date) return null;
	const rest = text.slice(0, dm.index) + ' ' + text.slice(dm.index + dm[0].length);
	const currency = /₪|\bILS\b|ש"ח|ש״ח/.test(rest) ? 'ILS' : 'USD';
	const noCur = rest.replace(/\b(?:USD|ILS)\b/g, ' ');
	const tm = TICKER.exec(noCur);
	if (!tm) return null;
	const afterTicker = noCur.slice(0, tm.index) + ' ' + noCur.slice(tm.index + tm[0].length);
	// the sum is the last number marked as money (a sign, a currency, cents); a bare whole number only when none is
	let amount: number | null = null;
	let marked = false;
	for (const m of afterTicker.matchAll(AMOUNT)) {
		const sign = m[1] || m[2];
		const x = Number(m[3].replace(/,/g, ''));
		if (!(x > 0)) continue;
		const isMarked = !!sign || /[$₪]|USD|ILS/.test(m[0]) || m[3].includes('.');
		if (marked && !isMarked) continue;
		marked ||= isMarked;
		amount = sign && sign !== '+' ? -x : x;
	}
	if (amount === null) return null;
	return { symbol: tm[0], date, amount: Math.round(amount * 100) / 100, currency };
}

export function importStatement(app: Database.Database, market: Database.Database, portfolioId: number, text: string, apply: boolean, now = new Date()): StatementResult {
	const port = app.prepare('select id, auto_source_id as auto from portfolios where id = ?').get(portfolioId) as { id: number; auto: number | null } | undefined;
	if (!port) throw bad({ portfolioId: 'Портфеля нет' });
	if (port.auto !== null) throw bad({ portfolioId: 'Это автоматический портфель источника' });
	const today = israelDate(now);
	const unread: StatementResult['unread'] = [];
	const sums = new Map<string, StatementLine>();
	text.split(/\r?\n/).forEach((raw, i) => {
		const t = raw.trim();
		if (!t) return;
		const r = readLine(t);
		if (!r) {
			unread.push({ line: i + 1, text: t.slice(0, 120) });
			return;
		}
		const key = `${r.symbol}|${r.date}|${r.currency}`;
		const s = sums.get(key);
		if (s) {
			s.amount = Math.round((s.amount + r.amount) * 100) / 100;
			s.lines.push(i + 1);
		} else sums.set(key, { ...r, positionId: null, status: 'new', lines: [i + 1] });
	});
	if (sums.size > 500) throw bad({ text: 'Не больше 500 выплат за раз' });

	const positionQ = app.prepare(
		`select id from positions where portfolio_id = ? and upper(symbol) = ? order by (stage = 'closed'), coalesce(closed_at, '9999') desc, id desc limit 1`
	);
	const dupQ = app.prepare(
		`select 1 from cash_events where portfolio_id = ? and kind = 'dividend' and cancelled_at is null and date = ? and currency = ?
		    and abs(amount - ?) < 0.005 and (position_id = ? or (position_id is null and upper(note) = ?)) limit 1`
	);
	const items = [...sums.values()].sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol));
	for (const it of items) {
		it.positionId = (positionQ.get(portfolioId, it.symbol) as { id: number } | undefined)?.id ?? null;
		if (it.amount <= 0) {
			it.status = 'skip';
			it.reason = it.lines.length > 1 ? 'исправления брокера сводятся к нулю' : 'сумма не больше нуля';
		} else if (it.date > today) {
			it.status = 'skip';
			it.reason = 'дата позже сегодняшней';
		} else if (dupQ.get(portfolioId, it.date, it.currency, it.amount, it.positionId ?? -1, it.symbol)) it.status = 'dup';
	}
	let added = 0;
	if (apply) {
		app.transaction(() => {
			for (const it of items) {
				if (it.status !== 'new') continue;
				addCash(app, market, portfolioId, { kind: 'dividend', date: it.date, amount: it.amount, currency: it.currency, positionId: it.positionId, note: it.positionId ? null : it.symbol }, now);
				added++;
			}
		})();
	}
	return { items, unread, added };
}
