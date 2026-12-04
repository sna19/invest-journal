import type Database from 'better-sqlite3';
import { unitFactor } from '../portfolio.js';
import { signals } from './discipline.js';
import type { SignalSettings } from './ideas.js';
import { scoresOf } from './score.js';

/**
 * Adding to what is held — the same brakes whatever the reason to add is (a dip, a turn of the trend): it is held
 * back where it would be adding to a mistake — a «sell» signal on the position, a share whose quant score is red, a
 * share that is already a large part of the portfolio — and it is cut to the money at hand and to the position's ceiling.
 */
export interface AddAdvice {
	qty: number;
	amount: number;
	/** buy — go; nocash — the money in the portfolio is not enough for one share; blocked — do not add, `why` says it */
	status: 'buy' | 'nocash' | 'blocked';
	why: 'sell' | 'score' | 'weight' | null;
	/** what cut the quantity */
	cut: ('cash' | 'weight')[];
	/** the money of the security's currency in the portfolio, and what the full step would take */
	cash: number;
	wanted: number;
}
interface Pos {
	id: number;
	securityId: number;
	qty: number;
	lastPrice: number | null;
	priceUnit: string;
	currency: string;
	weight: number;
	valuePc: number;
}
interface View {
	summary: { balances: { currency: string; amount: number }[] };
}

/** one per pass over the portfolios: the positions with a hard «sell» are found once */
export function addGuard(app: Database.Database, market: Database.Database, st: SignalSettings, today: string) {
	let hard: Set<number> | null = null;
	return (v: View, p: Pos, wantedQty: number, fund: boolean): AddAdvice => {
		const unit = (p.lastPrice ?? 0) * unitFactor(p.priceUnit); // a share's price in the currency
		const cash = v.summary.balances.find((b) => b.currency === p.currency)?.amount ?? 0;
		let qty = wantedQty;
		const cut: AddAdvice['cut'] = [];
		let status: AddAdvice['status'] = 'buy';
		let why: AddAdvice['why'] = null;
		// a single share must not grow over its ceiling in the portfolio; a broad fund may be the portfolio's core
		if (!fund && p.weight > 0 && p.valuePc > 0) {
			const room = (st.maxWeightPct / p.weight - 1) * p.qty; // shares to the ceiling at today's price
			if (room < 1) ((status = 'blocked'), (why = 'weight'));
			else if (qty > room) ((qty = Math.floor(room)), cut.push('weight'));
		}
		if (status === 'buy') {
			hard ??= new Set(signals(app, market, today).filter((s) => s.kind === 'stop' || s.kind === 'model_end').map((s) => s.positionId));
			if (hard.has(p.id)) ((status = 'blocked'), (why = 'sell'));
			else if (!fund && scoresOf(market, [p.securityId])[0]?.color === 'red') ((status = 'blocked'), (why = 'score'));
		}
		if (status === 'buy' && qty * unit > cash) {
			qty = Math.floor(cash / unit);
			cut.push('cash');
			if (qty < 1) status = 'nocash';
		}
		if (status !== 'buy') qty = status === 'nocash' ? 0 : wantedQty;
		return { qty, amount: Math.round(qty * unit * 100) / 100, status, why, cut, cash: Math.round(cash * 100) / 100, wanted: Math.round(wantedQty * unit * 100) / 100 };
	};
}
