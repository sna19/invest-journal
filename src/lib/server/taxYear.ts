import type Database from 'better-sqlite3';
import { israelDate } from '../hypothesis.js';
import { TAX_DEFAULTS, yearTax, type TaxResult } from '../tax.js';
import { addEntry } from './diary.js';
import { listPortfolios, marketView, portfolioView } from './portfolio.js';
import { addReminder } from './reminders.js';
import { portfolioReport } from './report.js';

/**
 * «Мой налоговый год» — the mentor for December (owner 3.12.2026: «все брокеры израильские; подать убытки могу, но
 * не делаю; мне нужен пошаговый наставник и напоминание в последний месяц»). Each real portfolio is a broker's
 * account: an Israeli broker sets a year's losses off against its gains by itself, and forgets what is left on
 * 31 December. So, account by account:
 *
 * - the year ends in a gain and securities stand under water → selling them before the year ends brings a part of
 *   the tax back («harvest»);
 * - the year ends in a loss nothing uses → without a yearly return it burns; a gain taken before the year ends
 *   meets it and costs no tax («shield»).
 *
 * An estimate in shekels at today's rate from the journal's own trades — the broker's numbers are the authority.
 * Sales only: dividends are shown as recorded and do not enter the count.
 */
export interface TaxAccount {
	portfolioId: number;
	portfolio: string;
	currency: string;
	/** of the year, in shekels */
	gain: number;
	loss: number;
	dividends: number;
	result: TaxResult;
	tax: number;
	advice: 'harvest' | 'shield' | 'none';
	/** harvest — the tax that can come back; shield — the loss that burns */
	amount: number;
	/** held under water: what selling each brings back, the largest first */
	losers: { positionId: number; securityId: number; symbol: string; loss: number; saves: number }[];
	/** held in a gain: how many shares meet the loss that burns */
	winners: { positionId: number; securityId: number; symbol: string; gain: number; qty: number; sellQty: number; covers: number }[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function taxYear(app: Database.Database, market: Database.Database, today = israelDate()) {
	const year = today.slice(0, 4);
	const m = marketView(market);
	const rate = TAX_DEFAULTS.gainPct / 100;
	const accounts: TaxAccount[] = [];
	for (const p of listPortfolios(app).filter((x) => x.kind === 'real' && !x.auto_source_id)) {
		const fx = m.conv(p.currency, 'ILS', today) || 1;
		const rep = portfolioReport(app, market, p.id, today);
		const sales = (rep?.trades ?? []).filter((t) => t.sellDate.startsWith(year));
		const gain = sales.filter((t) => t.profitPc > 0).reduce((n, t) => n + t.profitPc, 0) * fx;
		const loss = sales.filter((t) => t.profitPc < 0).reduce((n, t) => n - t.profitPc, 0) * fx;
		const dividends = ((app.prepare(`select coalesce(sum(amount), 0) as s from cash_events where portfolio_id = ? and kind = 'dividend' and cancelled_at is null and substr(date, 1, 4) = ?`).get(p.id, year) as { s: number }).s ?? 0) * fx;
		// dividends stay out of the count: the journal holds what reached the account, the tax was kept at the payment,
		// and a loss brings back only an Israeli payer's part of it — the screen says so and shows them as they are
		const result = yearTax({ gains: gain, losses: loss, dividends: 0, carried: 0 });
		const held = (portfolioView(app, market, p.id, today)?.positions ?? []).filter((x) => x.qty > 0 && (x.stage === 'holding' || x.stage === 'plan_sell'));
		// only the tax of the year's sales comes back by a loss
		let taxable = result.taxedGains;
		const losers = held
			.filter((x) => x.unrealizedPc < 0)
			.sort((a, b) => a.unrealizedPc - b.unrealizedPc)
			.map((x) => {
				const l = -x.unrealizedPc * fx;
				const used = Math.min(l, taxable);
				taxable -= used;
				return { positionId: x.id, securityId: x.securityId, symbol: x.symbol, loss: r2(l), saves: r2(used * rate) };
			});
		let burns = result.carryNew;
		const winners = held
			.filter((x) => x.unrealizedPc > 0)
			.sort((a, b) => b.unrealizedPc - a.unrealizedPc)
			.map((x) => {
				const g = x.unrealizedPc * fx;
				const per = g / x.qty;
				const sellQty = burns > 0 ? Math.min(x.qty, Math.max(1, Math.floor(burns / per))) : 0;
				const covers = Math.min(burns, sellQty * per);
				burns -= covers;
				return { positionId: x.id, securityId: x.securityId, symbol: x.symbol, gain: r2(g), qty: x.qty, sellQty, covers: r2(covers) };
			});
		const back = losers.reduce((n, x) => n + x.saves, 0);
		const advice: TaxAccount['advice'] = back >= 1 ? 'harvest' : result.carryNew >= 1 && winners.some((w) => w.sellQty > 0) ? 'shield' : 'none';
		accounts.push({
			portfolioId: p.id,
			portfolio: p.name,
			currency: p.currency,
			gain: r2(gain),
			loss: r2(loss),
			dividends: r2(dividends),
			result,
			tax: r2(result.tax),
			advice,
			amount: r2(advice === 'harvest' ? back : advice === 'shield' ? result.carryNew : 0),
			losers: advice === 'harvest' ? losers.filter((x) => x.saves > 0) : [],
			winners: advice === 'shield' ? winners.filter((x) => x.sellQty > 0) : []
		});
	}
	const end = Date.parse(`${year}-12-31T12:00:00Z`);
	return { year: Number(year), today, daysLeft: Math.max(0, Math.round((end - Date.parse(`${today}T12:00:00Z`)) / 86_400_000)), safeBy: `${year}-12-24`, december: today.slice(5, 7) === '12', accounts };
}

/** What December has to say, in a line; null — nothing to do, or it is not December */
export function decemberTax(app: Database.Database, market: Database.Database, today = israelDate()) {
	if (today.slice(5, 7) !== '12') return null;
	const t = taxYear(app, market, today);
	const todo = t.accounts.filter((a) => a.advice !== 'none');
	if (!todo.length) return null;
	const back = todo.filter((a) => a.advice === 'harvest').reduce((n, a) => n + a.amount, 0);
	const burns = todo.filter((a) => a.advice === 'shield').reduce((n, a) => n + a.amount, 0);
	const parts = [back >= 1 ? `можно вернуть до ${Math.round(back).toLocaleString('ru-RU')} ₪ налога` : '', burns >= 1 ? `убыток ${Math.round(burns).toLocaleString('ru-RU')} ₪ сгорит 31 декабря` : ''].filter(Boolean);
	return { year: t.year, daysLeft: t.daysLeft, accounts: todo.length, back: r2(back), burns: r2(burns), text: `Налоги ${t.year}: ${parts.join('; ')}. Шаги — «Налоги → Мой год».` };
}

/** In December, once: a next step in the diary and a reminder among the signals — when there is something to do */
export function ensureTaxReminder(app: Database.Database, market: Database.Database, today = israelDate()) {
	const d = decemberTax(app, market, today);
	if (!d) return;
	if (app.prepare('select 1 from journal_entries where origin = ?').get(`tax:${d.year}`)) return;
	const id = addEntry(app, market, { kind: 'note', body: `<p>${d.text} Сделать до 24 декабря: сделка должна рассчитаться в этом году.</p>`, format: 'html', step: true, tags: ['налоги'] }, { origin: `tax:${d.year}` });
	if (id) addReminder(app, { entryId: id, condition: 'date', date: today, title: `Налоги ${d.year}: шаги декабря` });
}
