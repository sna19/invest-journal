import type Database from 'better-sqlite3';
import { israelDate } from '../hypothesis.js';
import { TAX_DEFAULTS } from '../tax.js';
import { dividendView } from './dividends.js';
import { marketView } from './portfolio.js';
import { realPortfolios } from './risk.js';

/**
 * «Дивиденды и налог — по каждой бумаге» (owner 3.12.2026: «стратегия налогообложения должна включить рекомендации,
 * что делать с дивидендами на американском или израильском рынке, по каждому»). What is held in the real
 * portfolios and pays a dividend: where the payer is, what a year brings before tax, what the tax keeps and
 * whether a loss of the year can bring that tax back — and which of the guide's cases the security is.
 *
 * The rules are the guide's (guides/tax, «Дивиденды: Израиль и США»), for an Israeli resident at an Israeli broker:
 * 25% is kept at the payment either way; kept in Israel, a loss of the year brings it back; kept in the US, it does
 * not come back. An estimate from the last twelve months' payments, in shekels at today's rate — not a calculation.
 */
export type DivAdvice = 'il' | 'us_income' | 'us_fund' | 'us_growth';
export interface DivTaxRow {
	positionId: number;
	securityId: number;
	symbol: string;
	name: string;
	portfolio: string;
	payer: 'IL' | 'US';
	fund: boolean;
	/** the last twelve months' dividends over today's price, % */
	yieldPct: number | null;
	/** a year of dividends on what is held: before tax, the tax kept, what arrives — in shekels */
	gross: number;
	tax: number;
	net: number;
	/** a loss of the year brings the tax back (an Israeli payer) */
	offsets: boolean;
	advice: DivAdvice;
	cut: boolean;
}

const r0 = (x: number) => Math.round(x);
/** a yield from which a share is held for its income rather than its growth, % */
const INCOME_YIELD = 3;

export function dividendTax(app: Database.Database, market: Database.Database, today = israelDate()) {
	const m = marketView(market);
	const rate = TAX_DEFAULTS.gainPct / 100;
	const secQ = market.prepare(`select s.type, e.country from ref_securities s join ref_exchanges e on e.code = s.exchange_code where s.id = ?`);
	const rows: DivTaxRow[] = [];
	for (const p of realPortfolios(app)) {
		const v = dividendView(app, market, p.id, today);
		if (!v) continue;
		const fx = m.conv(v.currency, 'ILS', today) || 1;
		for (const r of v.rows) {
			if (!(r.qty > 0) || !(r.annualIncome > 0)) continue;
			const sec = secQ.get(r.securityId) as { type: string; country: string } | undefined;
			const payer = sec?.country === 'IL' ? 'IL' : 'US';
			const fund = sec?.type === 'etf';
			const gross = r.annualIncome * fx;
			const advice: DivAdvice = payer === 'IL' ? 'il' : fund ? 'us_fund' : (r.yieldNow ?? 0) >= INCOME_YIELD ? 'us_income' : 'us_growth';
			rows.push({ positionId: r.positionId, securityId: r.securityId, symbol: r.symbol, name: r.name, portfolio: p.name, payer, fund, yieldPct: r.yieldNow, gross: r0(gross), tax: r0(gross * rate), net: r0(gross * (1 - rate)), offsets: payer === 'IL', advice, cut: r.cut });
		}
	}
	rows.sort((a, b) => b.gross - a.gross);
	const sum = (list: DivTaxRow[], k: 'gross' | 'tax' | 'net') => list.reduce((n, x) => n + x[k], 0);
	const us = rows.filter((x) => x.payer === 'US');
	const il = rows.filter((x) => x.payer === 'IL');
	return {
		ratePct: TAX_DEFAULTS.gainPct,
		rows,
		total: { gross: sum(rows, 'gross'), tax: sum(rows, 'tax'), net: sum(rows, 'net') },
		/** kept in the US: no loss brings it back; kept in Israel: a loss of the year can */
		us: { n: us.length, gross: sum(us, 'gross'), tax: sum(us, 'tax') },
		il: { n: il.length, gross: sum(il, 'gross'), tax: sum(il, 'tax') }
	};
}
