/**
 * «Разбор стратегии» (owner 3.12.2026: «мне нужна энциклопедия и анализ выводов по стратегии: когда стратегия
 * убыточная, когда всего одна акция тянет всю стратегию назад — что делать в каждом случае, какой следующий шаг;
 * для каждой стратегии — кнопка с изложением»). A diagnosis by rules from the numbers the «Стратегии» screen
 * already has; each finding names a case of the guide (guides/strategy) — the words are there and in the sheet,
 * the rules are here.
 *
 * What a professional looks at, in this order: is it too early to judge; does it lose money — and is that the
 * market, one security or the strategy itself; does it earn less than its index; does one security make or hold
 * all of it; is it inside its budget; is the gain still only on paper.
 */
export type FindingKey = 'empty' | 'young' | 'market' | 'losing' | 'one_drag' | 'one_win' | 'lagging' | 'concentrated' | 'single' | 'over_budget' | 'under_budget' | 'paper' | 'working';
export type Tone = 'bad' | 'warn' | 'good' | 'info';

export interface ReviewInput {
	id: number;
	name: string;
	from: string | null;
	value: number;
	cost: number;
	unrealized: number;
	realized: number;
	dividends: number;
	profit: number;
	sharePct: number;
	fill: number | null;
	targetPct: number | null;
	targetKind: 'target' | 'max';
	takeKind?: string | null;
	closed: number;
	periods: { key: string; returnPct: number | null; benchPct: number | null; money: number }[];
	holdings: { positionId: number; securityId: number; symbol: string; value: number; cost: number; unrealized: number; unrealizedPct: number | null }[];
}

export interface Finding {
	key: FindingKey;
	tone: Tone;
	/** the security the finding is about */
	symbol?: string;
	securityId?: number;
	positionId?: number;
	/** the numbers its text needs */
	n: Record<string, number>;
}

export interface Review {
	verdict: Tone;
	findings: Finding[];
	/** since the strategy's first purchase: its return, its index's, the difference in points; null — not known */
	returnPct: number | null;
	benchPct: number | null;
	excess: number | null;
	ageDays: number | null;
	/** its part of the money of all strategies and of their result, % (the result's part — null when nothing is earned or lost) */
	moneyPct: number;
	profitPct: number | null;
	totalProfit: number;
}

const RANK: Record<Tone, number> = { bad: 0, warn: 1, good: 2, info: 3 };
const r1 = (x: number) => Math.round(x * 10) / 10;

export function reviewStrategy(r: ReviewInput, all: Pick<ReviewInput, 'profit'>[], today: string): Review {
	const whole = r.periods.find((p) => p.key === 'all');
	const ret = whole?.returnPct ?? null;
	const bench = whole?.benchPct ?? null;
	const ex = ret !== null && bench !== null ? r1(ret - bench) : null;
	const age = r.from ? Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(r.from + 'T12:00:00Z')) / 86_400_000) : null;
	const totalProfit = all.reduce((n, x) => n + x.profit, 0);
	const base = { returnPct: ret, benchPct: bench, excess: ex, ageDays: age, moneyPct: r1(r.sharePct), profitPct: Math.abs(totalProfit) > 0.005 ? r1((r.profit / totalProfit) * 100) : null, totalProfit };
	const held = r.holdings;
	if (!r.from || (!held.length && !r.closed)) return { ...base, verdict: 'info', findings: [{ key: 'empty', tone: 'info', n: {} }] };

	const f: Finding[] = [];
	const of = (h: ReviewInput['holdings'][number]) => ({ symbol: h.symbol, securityId: h.securityId, positionId: h.positionId });
	const young = age !== null && age < 90;
	if (young) f.push({ key: 'young', tone: 'info', n: { days: age! } });
	const worst = [...held].sort((a, b) => a.unrealized - b.unrealized)[0];
	const best = [...held].sort((a, b) => b.unrealized - a.unrealized)[0];
	// a loss that counts: over a hundredth of the money in it
	const losing = r.profit < 0 && Math.abs(r.profit) >= Math.max(1, r.cost * 0.01);
	const dragOf = worst && worst.unrealized < 0 && held.length >= 2 ? { ...of(worst), n: { loss: worst.unrealized, lossPct: worst.unrealizedPct ?? 0, without: r.unrealized - worst.unrealized, losing: losing ? 1 : 0 } } : null;
	if (losing) {
		// without its worst security what is held stands in a gain: the question is to the security, not to the strategy
		if (dragOf && dragOf.n.without >= 0) f.push({ key: 'one_drag', tone: 'bad', ...dragOf });
		// the index fell as much: the market's loss, not the strategy's
		else if (ex !== null && ex >= -3) f.push({ key: 'market', tone: 'warn', n: { ret: ret!, bench: bench! } });
		// the only security of the strategy: its loss is the strategy's loss, and the question is again to the security
		else if (held.length === 1 && worst.unrealized < 0) f.push({ key: 'one_drag', tone: 'bad', ...of(worst), n: { loss: worst.unrealized, lossPct: worst.unrealizedPct ?? 0, without: 0, losing: 1, alone: 1 } });
		else f.push({ key: 'losing', tone: 'bad', n: { ret: ret ?? 0, bench: bench ?? 0, money: r.profit, known: ex === null ? 0 : 1 } });
	} else {
		// in a gain, but one security is a fifth and more under its price and is the larger part of all that is under water
		const under = held.filter((h) => h.unrealized < 0).reduce((n, h) => n - h.unrealized, 0);
		if (dragOf && (worst.unrealizedPct ?? 0) <= -20 && -worst.unrealized >= under * 0.5) f.push({ key: 'one_drag', tone: 'warn', ...dragOf });
		if (r.profit > 0 && held.length >= 2 && best.unrealized > 0 && r.unrealized - best.unrealized <= 0) f.push({ key: 'one_win', tone: 'warn', ...of(best), n: { gain: best.unrealized, gainPct: best.unrealizedPct ?? 0, without: r.unrealized - best.unrealized } });
		// half a year and more, and five points behind its index: the risk taken is not paid for
		if (ex !== null && ex <= -5 && age !== null && age >= 180) f.push({ key: 'lagging', tone: 'warn', n: { ret: ret!, bench: bench!, ex } });
	}
	const top = [...held].sort((a, b) => b.value - a.value)[0];
	if (held.length === 1) {
		// said once: a lone security already named as the one that drags needs no second line
		if (!f.some((x) => x.n.alone)) f.push({ key: 'single', tone: 'info', ...of(top), n: {} });
	}
	// a half and more in one of three or more securities; of two — seven tenths (two equal parts are a half each)
	else if (top && r.value > 0 && top.value / r.value >= (held.length === 2 ? 0.7 : 0.5)) f.push({ key: 'concentrated', tone: 'warn', ...of(top), n: { pct: r1((top.value / r.value) * 100), count: held.length } });
	if (r.fill !== null && r.targetPct !== null) {
		if (r.targetKind === 'max' ? r.fill > 1 : r.sharePct - r.targetPct >= Math.min(5, r.targetPct * 0.25)) f.push({ key: 'over_budget', tone: r.targetKind === 'max' ? 'bad' : 'warn', n: { share: r1(r.sharePct), budget: r.targetPct } });
		else if (r.targetKind === 'target' && r.fill <= 0.6) f.push({ key: 'under_budget', tone: 'info', n: { share: r1(r.sharePct), budget: r.targetPct } });
	}
	// a third and more of a gain on what is held, almost nothing taken, and no exit tactic chosen
	if (!r.takeKind && r.cost > 0 && r.unrealized / r.cost >= 0.3 && r.realized + r.dividends < r.unrealized * 0.1) f.push({ key: 'paper', tone: 'warn', n: { paper: r.unrealized, paperPct: r1((r.unrealized / r.cost) * 100), taken: r.realized + r.dividends } });
	if (!f.some((x) => x.tone === 'bad' || x.tone === 'warn') && r.profit > 0 && !young) f.push({ key: 'working', tone: 'good', n: { ret: ret ?? 0, bench: bench ?? 0, known: ex === null ? 0 : 1 } });
	f.sort((a, b) => RANK[a.tone] - RANK[b.tone]);
	// too early to judge: what is found is shown, the verdict waits
	const verdict = young ? 'info' : (f[0]?.tone ?? 'info');
	return { ...base, verdict, findings: f };
}
