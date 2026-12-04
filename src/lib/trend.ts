/**
 * «Смена тренда» (owner 4.12.2026: «это важное событие, покупаю я или продаю: если долгосрочная — докупаю, тренд
 * сменился вверх; если swing — должен продать при смене тренда вниз или ожидать смены вверх»; «более моментальная
 * и точная смена должна быть от EMA»). One definition for the whole app, by the exponential averages of the daily
 * closes — they weigh the last days more, so a turn shows on them earlier than on the simple ones:
 *
 * - two speeds: **long** — EMA50 and EMA200 (what is held for years), **swing** — EMA20 and EMA50 (a trade of weeks);
 * - a turn has two stages. **Early**: the price has closed on the other side of the slow line for a few days in a
 *   row (3 for long, 2 for swing — one close across a line is a poke, not a turn). **Confirmed**: the fast line has
 *   crossed the slow one to the same side;
 * - a turn is a **reversal** when the trend left behind was a real one (the fast line had stood on its side), and a
 *   **return** when the price only visited the other side and came back: the old trend goes on, nothing has turned;
 * - a turn is news for a limited time (`TREND_FRESH` trading days after its stage was reached); later it is a state.
 *
 * Closes only: the signal comes after the day has closed, not within it. An average lags by its nature and in a
 * sideways market its crossings are often false — the rule buys discipline, not foresight.
 */
export const TREND_SPEEDS = ['long', 'swing'] as const;
export type TrendSpeed = (typeof TREND_SPEEDS)[number];
export const isTrendSpeed = (v: unknown): v is TrendSpeed => (TREND_SPEEDS as readonly unknown[]).includes(v);

export const TREND_RULE: Record<TrendSpeed, { fast: number; slow: number; confirm: number; bars: number }> = {
	long: { fast: 50, slow: 200, confirm: 3, bars: 520 },
	swing: { fast: 20, slow: 50, confirm: 2, bars: 220 }
};
/** trading days a turn stays a signal after its stage was reached */
export const TREND_FRESH = 15;
/** adding on a turn up: a part of the position, % — smaller than what is held (a pyramid stands on its wide side) */
export const TREND_ADD_PCT = 20;

export type TrendDir = 'up' | 'down';
export interface TrendTurn {
	dir: TrendDir;
	stage: 'early' | 'confirmed';
	/** reversal — the trend the price has left was a real one (the fast line had stood on its side); return — the
	 *  price was across the line for a while and came back, the fast line never following it: the old trend goes on */
	kind: 'reversal' | 'return';
	/** the first close on this side of the slow line, and that close */
	since: string;
	sincePrice: number;
	/** the day the early stage was reached (the last of the closes in a row that make it) */
	earlyAt: string;
	/** the day the fast line stood on the same side (null — not yet) */
	confirmedAt: string | null;
	/** trading days since the present stage was reached: 0 — today's close made it */
	days: number;
}
export interface TrendView {
	speed: TrendSpeed;
	/** up, down — the price and the fast line on one side of the slow one; early_* — the price alone, for enough days;
	 *  unclear — the price is across the line for fewer days than a turn takes */
	state: 'up' | 'down' | 'early_up' | 'early_down' | 'unclear';
	date: string;
	close: number;
	fast: number;
	slow: number;
	/** the close against the slow line, % */
	gapPct: number;
	/** closes since the price settled on the present side of the slow line (unclear — the closes across it so far) */
	run: number;
	/** the turn that began the present run; null — the run is too short yet, or it began before the history we have */
	turn: TrendTurn | null;
}

/** the exponential average of n closes, started from the simple average of the first n; null before it */
export function emaSeries(closes: number[], n: number): (number | null)[] {
	const out: (number | null)[] = [];
	const k = 2 / (n + 1);
	let e = 0;
	for (let i = 0; i < closes.length; i++) {
		if (i < n) e += closes[i] / n;
		else e = closes[i] * k + e * (1 - k);
		out.push(i >= n - 1 ? e : null);
	}
	return out;
}

/** The trend of a security by its daily closes (oldest first); null without enough history */
export function trendOf(bars: { date: string; close: number }[], speed: TrendSpeed): TrendView | null {
	const rule = TREND_RULE[speed];
	// the slow line needs its n closes to start and as many again to forget how it was started
	if (bars.length < rule.slow + Math.max(20, rule.confirm + 5)) return null;
	const closes = bars.map((b) => b.close);
	const fast = emaSeries(closes, rule.fast);
	const slow = emaSeries(closes, rule.slow);
	const first = rule.slow - 1;
	const last = bars.length - 1;
	// which side of the slow line a close is on; a close exactly on it keeps the side of the day before
	const side: number[] = [];
	for (let i = first; i <= last; i++) {
		const d = closes[i] - slow[i]!;
		side[i] = d > 0 ? 1 : d < 0 ? -1 : (side[i - 1] ?? 1);
	}
	const fastSide = (i: number) => Math.sign(fast[i]! - slow[i]!);
	// the side the price has settled on: it changes only when `confirm` closes in a row stand across the line —
	// a shorter visit is a poke and breaks nothing
	let settled = side[first];
	let across = 0;
	const flips: { start: number; at: number }[] = [];
	for (let i = first + 1; i <= last; i++) {
		across = side[i] !== settled ? across + 1 : 0;
		if (across >= rule.confirm) {
			settled = side[i];
			flips.push({ start: i - rule.confirm + 1, at: i });
			across = 0;
		}
	}
	const s = settled;
	const flip = flips.at(-1) ?? null;
	const dir: TrendDir = s > 0 ? 'up' : 'down';
	const confirmed = fastSide(last) === s;
	const out: TrendView = {
		speed,
		state: across > 0 ? 'unclear' : confirmed ? dir : `early_${dir}`,
		date: bars[last].date,
		close: closes[last],
		fast: fast[last]!,
		slow: slow[last]!,
		gapPct: (closes[last] / slow[last]! - 1) * 100,
		run: across > 0 ? across : last - (flip?.start ?? first) + 1,
		turn: null
	};
	// the price is across the line again, not for long enough to say anything; or the run began before the history
	if (across > 0 || !flip) return out;
	// confirmed since the day the fast line has stood on the price's side of the slow one without leaving it
	// (not earlier than the early stage: until then there was no turn to confirm)
	let confIdx: number | null = null;
	if (confirmed) for (let i = last; i >= flip.at && fastSide(i) === s; i--) confIdx = i;
	// a reversal: the trend the price left had been a real one — the fast line stood on its side during it
	const prevStart = flips.at(-2)?.start ?? first;
	let reversal = false;
	for (let i = prevStart; i < flip.start && !reversal; i++) reversal = fastSide(i) === -s;
	out.turn = {
		dir,
		stage: confirmed ? 'confirmed' : 'early',
		kind: reversal ? 'reversal' : 'return',
		since: bars[flip.start].date,
		sincePrice: closes[flip.start],
		earlyAt: bars[flip.at].date,
		confirmedAt: confIdx === null ? null : bars[confIdx].date,
		days: last - (confIdx ?? flip.at)
	};
	return out;
}

/** whether a turn is still news */
export const freshTurn = (t: TrendView | null): t is TrendView & { turn: TrendTurn } => !!t?.turn && t.turn.days <= TREND_FRESH;
