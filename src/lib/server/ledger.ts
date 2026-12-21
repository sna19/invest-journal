import type Database from 'better-sqlite3';
import { effective, saleResult, trades, unitFactor } from '../portfolio.js';
import { eventsOf, marketView } from './portfolio.js';

/**
 * 21.12.2026 (owner): «В инвестициях я не вижу истории всех транзакций для портфеля. В акции я не вижу истории
 * транзакций. Сколько. Когда куплено и продано. Элементарная история транзакций». The ledger: every buy, sale,
 * carry-over and dividend that counts (a cancelled or reversed record does not), newest first — of a portfolio, or
 * of a security across the portfolios, closed positions too. Numbers as entered (before later splits); the cash of
 * a row in the position's currency, signed: a buy takes money (−), a sale and a dividend bring it (+). A sale also
 * carries its result by FIFO, as everywhere in the app.
 */
export type LedgerKind = 'buy' | 'sell' | 'opening' | 'dividend';

export interface LedgerRow {
	/** `e12` — an event, `c7` — a cash record */
	key: string;
	kind: LedgerKind;
	date: string;
	positionId: number;
	securityId: number;
	symbol: string;
	name: string;
	portfolioId: number;
	portfolio: string;
	currency: string;
	priceUnit: string;
	qty: number | null;
	price: number | null;
	fee: number;
	/** signed cash of the row in the position's currency */
	cash: number;
	/** a sale: its result by FIFO in the position's currency and its percent of the cost */
	profit: number | null;
	pct: number | null;
	/** a buy paid with the dividends received */
	funding: string | null;
	note: string | null;
}

interface PosRow {
	id: number;
	portfolio_id: number;
	security_id: number;
	symbol: string;
	security_name: string;
	currency: string;
	price_unit: string;
	portfolio: string;
}

export function ledger(app: Database.Database, market: Database.Database, scope: { portfolioId: number } | { securityId: number }): LedgerRow[] {
	const where = 'portfolioId' in scope ? 'p.portfolio_id = ?' : 'p.security_id = ?';
	const arg = 'portfolioId' in scope ? scope.portfolioId : scope.securityId;
	const positions = app
		.prepare(
			`select p.id, p.portfolio_id, p.security_id, p.symbol, p.security_name, p.currency, p.price_unit, f.name as portfolio
			 from positions p join portfolios f on f.id = p.portfolio_id where ${where}`
		)
		.all(arg) as PosRow[];
	if (!positions.length) return [];
	const m = marketView(market);
	const rows: LedgerRow[] = [];
	const base = (p: PosRow) => ({
		positionId: p.id,
		securityId: p.security_id,
		symbol: p.symbol,
		name: p.security_name,
		portfolioId: p.portfolio_id,
		portfolio: p.portfolio,
		currency: p.currency,
		priceUnit: p.price_unit
	});
	for (const p of positions) {
		const f = unitFactor(p.price_unit);
		const evs = eventsOf(app, p.id);
		const live = effective(evs).filter((e) => e.kind === 'buy' || e.kind === 'sell' || e.kind === 'opening');
		const list = trades(evs, m.splits(p.security_id), f);
		for (const e of live) {
			const qty = e.qty ?? 0;
			const price = e.price ?? 0;
			const fee = e.fee ?? 0;
			const gross = qty * price * f;
			let profit: number | null = null;
			let pct: number | null = null;
			if (e.kind === 'sell') {
				const t = list.find((x) => x.id === e.id);
				const r = t ? saleResult(list, f, t) : null;
				if (r) ({ profit, pct } = r);
			}
			rows.push({
				key: `e${e.id}`,
				kind: e.kind as LedgerKind,
				date: e.date,
				...base(p),
				qty,
				price,
				fee,
				cash: e.kind === 'sell' ? gross - fee : e.kind === 'buy' ? -(gross + fee) : 0,
				profit,
				pct,
				funding: e.funding ?? null,
				note: e.note
			});
		}
	}
	// dividends: cash records tied to the positions; a reversed or cancelled one does not count
	const ids = positions.map((p) => p.id);
	const byId = new Map(positions.map((p) => [p.id, p]));
	const cash = app
		.prepare(
			`select id, position_id as positionId, date, amount, currency, note from cash_events c
			 where kind = 'dividend' and cancelled_at is null and position_id in (${ids.map(() => '?').join(',')})
			   and not exists (select 1 from cash_events r where r.reverses_event_id = c.id and r.cancelled_at is null)`
		)
		.all(...ids) as { id: number; positionId: number; date: string; amount: number; currency: string; note: string | null }[];
	for (const c of cash) {
		const p = byId.get(c.positionId)!;
		rows.push({ key: `c${c.id}`, kind: 'dividend', date: c.date, ...base(p), currency: c.currency, qty: null, price: null, fee: 0, cash: c.amount, profit: null, pct: null, funding: null, note: c.note });
	}
	const n = (r: LedgerRow) => Number(r.key.slice(1));
	return rows.sort((a, b) => b.date.localeCompare(a.date) || n(b) - n(a));
}
