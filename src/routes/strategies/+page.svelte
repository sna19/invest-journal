<script lang="ts">
	import { openComposer } from '#lib/journal/screen.svelte.js';
	import Stethoscope from '@lucide/svelte/icons/stethoscope';
	import IconButton from '#lib/IconButton.svelte';
	import { ACT } from '#lib/actions.js';
	import StrategyReview from '#lib/StrategyReview.svelte';
	import { reviewStrategy } from '#lib/strategyReview.js';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import TopBar from '#lib/TopBar.svelte';
	import Sheet from '#lib/Sheet.svelte';
	import Pct from '#lib/Pct.svelte';
	import HelpIcon from '#lib/HelpIcon.svelte';
	import StrategyGauge from '#lib/StrategyGauge.svelte';
	import StrategyBar from '#lib/StrategyBar.svelte';
	import LineChart, { type Line } from '#lib/charts/LineChart.svelte';
	import Mark from '#lib/Mark.svelte';
	import { MARK_ICONS } from '#lib/markIcons.js';
	import { loadMarks, marks } from '#lib/marks.svelte.js';
	import { COLORS, STRATEGY_ICONS, firstLetter, type MarkDef } from '#lib/marks.js';
	import { money, qtyText, priceText } from '#lib/portfolio.js';
	import { budgetState, type PeriodKey } from '#lib/strategies.js';
	import { loc, tl, tx } from '#lib/i18n.js';
	import { showToast } from '#lib/toast.svelte.js';
	import type { StrategyRow, strategiesView } from '#lib/server/strategies.js';

	/**
	 * Investment strategies (1.12.2026): every purchase is made for a strategy — quarterly, dividend, long-term funds,
	 * swing — and each strategy is counted as a small portfolio of its own, across all the real portfolios: its share
	 * and budget, what it earned in money, its return by period against its market's index.
	 */
	type View = ReturnType<typeof strategiesView>;
	type Key = PeriodKey | 'all';
	let v = $state<View | null>(null);
	let failed = $state(false);
	let currency = $state<'ILS' | 'USD'>('ILS');
	let portfolio = $state(0);
	let period = $state<Key>('month');
	/** the comparison reads in percent; a tap turns it to money and back (owner 1.12.2026: «слишком много данных») */
	let unit = $state<'pct' | 'money'>('pct');

	const PERIOD: Record<Key, [string, string]> = {
		day: ['День', 'Day'],
		week: ['Неделя', 'Week'],
		month: ['Месяц', 'Month'],
		m3: ['3 мес.', '3 mo'],
		m6: ['6 мес.', '6 mo'],
		year: ['Год', 'Year'],
		all: ['Всё время', 'All time']
	};
	const KEYS = Object.keys(PERIOD) as Key[];
	const GREY = '#8a909a';
	const hex = (c: string | null) => COLORS[c ?? '']?.hex ?? GREY;
	const pct = (x: number, d = 1) => x.toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
	const day = (d: string) => d.split('-').reverse().join('.');
	const NONE = () => tx('Без стратегии', 'No strategy');

	async function load() {
		const r = await fetch(`/api/strategies?currency=${currency}${portfolio ? `&portfolio=${portfolio}` : ''}`).catch(() => null);
		if (!r?.ok) return void (failed = true);
		v = await r.json();
		failed = false;
		void loadChart();
	}
	// ── the strategies compared over the chosen period: one chart, and the money each earned ───────────────────────
	type Compare = NonNullable<View['chart']>;
	let cmp = $state<Compare | null>(null);
	let cmpKey = '';
	async function loadChart() {
		const key = `${currency}:${portfolio}:${period}`;
		cmpKey = key;
		const r = await fetch(`/api/strategies?currency=${currency}${portfolio ? `&portfolio=${portfolio}` : ''}&chart=${period}`).catch(() => null);
		const j = r?.ok ? ((await r.json()) as Compare | null) : null;
		if (cmpKey === key) ((cmp = j), (cross = null));
	}
	const flip = () => ((unit = unit === 'pct' ? 'money' : 'pct'), (cross = null), remember());
	const cmpLines = $derived<Line[]>(
		cmp
			? [
					...cmp.lines.map((l) => ({ key: `s${l.id}`, label: l.id === 0 ? NONE() : l.name, points: l.points.map((p) => ({ date: p.date, value: unit === 'money' ? p.money : p.value })), color: l.id === 0 ? '#5b6472' : hex(l.color), width: 2 as const })),
					// an index earns no money of mine: it stands only on the percent chart
					...(unit === 'pct' ? cmp.benchmarks.map((b) => ({ key: b.key, label: tl(b.label), points: b.points, color: b.key === 'benchmark:SPX' ? GREY : '#9a8a26', dashed: true })) : [])
				]
			: []
	);
	// under the finger the list shows that day's values instead of the period's end
	let cross = $state<{ date: string; values: Record<string, number> } | null>(null);
	/** one number a strategy, the best first; in percent the index stands among them */
	const cmpRows = $derived.by(() => {
		const m = unit === 'money';
		const rows = (cmp?.bars ?? []).map((b) => ({ key: `s${b.id}`, id: b.id, name: b.id === 0 ? NONE() : b.name, color: b.color, since: b.since, end: m ? b.money : (b.returnPct ?? 0), index: false }));
		if (!m) for (const b of cmp?.benchmarks ?? []) rows.push({ key: b.key, id: -1, name: tl(b.label), color: null, since: null, end: b.points.at(-1)?.value ?? 0, index: true });
		rows.sort((a, b) => b.end - a.end);
		// one scale for the whole period, so the bars do not jump while a finger moves over the chart
		const every = [...rows.map((r) => r.end), ...(period === 'day' ? [] : cmpLines.flatMap((l) => l.points.map((p) => p.value)))];
		const pos = Math.max(0, ...every);
		const neg = Math.max(0, ...every.map((x) => -x));
		const span = pos + neg || 1;
		const zero = (neg / span) * 100;
		return {
			zero,
			rows: rows.map((r) => {
				const x = cross ? (cross.values[r.key] ?? null) : r.end;
				const w = x === null ? 0 : (Math.abs(x) / span) * 100;
				return { ...r, x, left: x !== null && x < 0 ? zero - w : zero, width: x === null ? 0 : Math.max(0.8, w) };
			})
		};
	});

	/** a strategy's sign: the one the bank of marks keeps, or what it will be for a draft */
	const markOf = (id: number | null, name: string, color: string | null, glyph?: string | null): MarkDef => {
		const d = id === null ? undefined : marks.defs[`strategy:${id}`];
		return { key: `strategy:${id ?? 0}`, type: 'strategy', id: id ?? 0, name, glyph: glyph ?? d?.glyph ?? firstLetter(name || '•'), color: color ?? d?.color ?? 'slate', frame: d?.frame ?? 'diamond', fill: d?.fill ?? 'solid', label: d?.label ?? null, show: true, auto: !d };
	};
	function remember() {
		try {
			localStorage.setItem('strategies.view', JSON.stringify({ currency, period, unit }));
		} catch {
			/* a private window: the choice lives until the page is closed */
		}
	}
	onMount(() => {
		try {
			const s = JSON.parse(localStorage.getItem('strategies.view') ?? '{}');
			if (s.currency === 'USD') currency = 'USD';
			if (KEYS.includes(s.period)) period = s.period;
			if (s.unit === 'money') unit = 'money';
		} catch {
			/* nothing remembered */
		}
		// opened from a portfolio: its strategies at once (the list at the top widens it back to all)
		const p = Number(page.url.searchParams.get('p'));
		if (Number.isInteger(p) && p > 0) portfolio = p;
		void load();
		void loadMarks(true);
	});

	const rows = $derived(v ? [...v.strategies, ...(v.none ? [{ ...v.none, name: NONE() }] : [])] : []);

	/** the budget in words: the picture never says it alone */
	function budgetText(r: StrategyRow): string {
		if (r.targetPct === null) return tx('бюджет не задан', 'no budget set');
		const s = budgetState(r.fill, r.targetKind);
		const have = pct(r.sharePct);
		const want = pct(r.targetPct, r.targetPct % 1 ? 1 : 0);
		if (r.targetKind === 'max') {
			if (s === 'over') return tx(`зашкаливает: ${have} при потолке ${want}`, `off the scale: ${have} with a ceiling of ${want}`);
			if (s === 'near') return tx(`у потолка: ${have} из ${want}`, `near the ceiling: ${have} of ${want}`);
			return tx(`в бюджете: ${have} при потолке ${want}`, `within budget: ${have} with a ceiling of ${want}`);
		}
		if (s === 'over') return tx(`перелив: ${have} при доле ${want}`, `spilling: ${have} against ${want}`);
		if (s === 'ok') return tx(`полон: ${have} при доле ${want}`, `full: ${have} against ${want}`);
		return tx(`наполнен на ${Math.round((r.fill ?? 0) * 100)}%: ${have} из ${want}`, `${Math.round((r.fill ?? 0) * 100)}% full: ${have} of ${want}`);
	}
	/** how much to add or take to stand on the budget, in money */
	function gapText(r: StrategyRow): string | null {
		if (!v || r.targetPct === null || v.total <= 0) return null;
		const gap = (r.targetPct / 100) * v.total - r.value;
		const s = budgetState(r.fill, r.targetKind);
		if (r.targetKind === 'max') return s === 'over' ? tx(`лишние ${money(-gap, v.currency)}`, `${money(-gap, v.currency)} too much`) : tx(`свободно ${money(gap, v.currency)}`, `${money(gap, v.currency)} free`);
		if (s === 'ok') return null;
		return gap > 0 ? tx(`до доли не хватает ${money(gap, v.currency)}`, `${money(gap, v.currency)} short of the share`) : tx(`сверх доли ${money(-gap, v.currency)}`, `${money(-gap, v.currency)} over the share`);
	}

	// ── a purchase to a strategy ──────────────────────────────────────────────────────────────────────────
	interface Buy {
		eventId: number;
		date: string;
		qty: number;
		price: number;
		priceUnit: string;
		kind: string;
	}
	let assigning = $state<{ title: string; sub: string; buys: Buy[]; picked: number[]; from: number | null } | null>(null);
	let skipped = $state<number[]>([]);
	const queue = $derived.by(() => {
		const by = new Map<number, { positionId: number; symbol: string; name: string; portfolio: string; held: number; buys: Buy[] }>();
		for (const u of v?.unassigned ?? []) {
			const g = by.get(u.positionId) ?? { positionId: u.positionId, symbol: u.symbol, name: u.name, portfolio: u.portfolio, held: u.held, buys: [] };
			g.buys.push({ eventId: u.eventId, date: u.date, qty: u.qty, price: u.price, priceUnit: u.priceUnit, kind: u.kind });
			by.set(u.positionId, g);
		}
		return [...by.values()];
	});
	function openQueue(g: (typeof queue)[number]) {
		assigning = { title: g.symbol, sub: `${tl(g.name)} · ${g.portfolio}`, buys: g.buys, picked: g.buys.map((b) => b.eventId), from: null };
	}
	function openHolding(r: StrategyRow, h: StrategyRow['holdings'][number]) {
		assigning = { title: h.symbol, sub: `${tl(h.name)} · ${h.portfolio} · ${qtyText(h.qty)} ${tx('шт.', 'sh.')}`, buys: h.eventIds.map((eventId) => ({ eventId, date: '', qty: 0, price: 0, priceUnit: '', kind: 'buy' })), picked: h.eventIds, from: r.id };
	}
	function toggle(id: number) {
		if (!assigning) return;
		assigning.picked = assigning.picked.includes(id) ? assigning.picked.filter((x) => x !== id) : [...assigning.picked, id];
	}
	async function assign(strategyId: number | null, name: string) {
		if (!assigning || !assigning.picked.length) return;
		const wasQueue = assigning.from === null;
		const r = await fetch('/api/strategies/assign', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ eventIds: assigning.picked, strategyId }) });
		if (!r.ok) return void showToast(tl((await r.json().catch(() => ({}))).message) || tx('Не получилось', 'It did not work'));
		showToast(`${assigning.title} → ${name}`);
		assigning = null;
		await Promise.all([load(), loadMarks(true)]);
		// the queue goes on by itself: the next purchase without a strategy
		const next = wasQueue ? queue.find((g) => !skipped.includes(g.positionId)) : undefined;
		if (next) openQueue(next);
	}
	function skip() {
		if (!assigning) return;
		const cur = queue.find((g) => g.buys.some((b) => b.eventId === assigning!.buys[0].eventId));
		if (cur) skipped = [...skipped, cur.positionId];
		assigning = null;
		const next = queue.find((g) => !skipped.includes(g.positionId));
		if (next) openQueue(next);
	}

	// ── a strategy itself ─────────────────────────────────────────────────────────────────────────────────
	let editing = $state<{ id: number | null; name: string; targetPct: string; targetKind: 'target' | 'max'; color: string; note: string; spec: boolean; dip: boolean; dipWait: boolean; take: '' | 'ladder' | 'swing' | 'rebalance'; trend: '' | 'long' | 'swing'; holds: boolean; glyph: string | null; glyph0: string | null } | null>(null);
	let error = $state<string | null>(null);
	// «Разбор»: the strategy whose review is open
	let reviewing = $state<StrategyRow | null>(null);
	const todayIso = new Date().toLocaleDateString('sv-SE');
	const VERDICT: Record<string, [string, string]> = { bad: ['нужно действие', 'needs action'], warn: ['есть на что посмотреть', 'worth a look'], good: ['работает', 'it works'], info: ['вердикт рано', 'too early'] };
	// «забирать прибыль»: the way a strategy turns a paper gain into money
	// 4.12.2026: «смена тренда» — by which lines a turn is judged and what it means for what is held (lib/trend.ts)
	const TREND: Record<'long' | 'swing', { name: [string, string]; chip: [string, string]; what: [string, string] }> = {
		long: {
			name: ['Долгосрочная — EMA50 и EMA200', 'Long-term — EMA50 and EMA200'],
			chip: ['тренд: докупать на развороте вверх', 'trend: add on a turn up'],
			what: [
				'Разворот вверх (цена три дня подряд закрывается выше EMA200, затем EMA50 пересекает EMA200) — сигнал докупить пятую часть позиции. Разворот вниз — не продажа, а вопрос: цел ли тезис.',
				'A turn up (the price closes over EMA200 three days in a row, then EMA50 crosses EMA200) — a signal to add a fifth of the position. A turn down is not a sale but a question: is the thesis whole.'
			]
		},
		swing: {
			name: ['Свинг — EMA20 и EMA50', 'Swing — EMA20 and EMA50'],
			chip: ['тренд: выход на развороте вниз', 'trend: leave on a turn down'],
			what: [
				'Разворот вниз (цена два дня подряд закрывается ниже EMA50, затем EMA20 уходит под EMA50) — сигнал выйти из сделки, уже на раннем этапе. Вход ждёт разворота вверх.',
				'A turn down (the price closes under EMA50 two days in a row, then EMA20 goes under EMA50) — a signal to leave the trade, at the early stage already. An entry waits for a turn up.'
			]
		}
	};
	const TAKE: Record<'ladder' | 'swing' | 'rebalance', { name: [string, string]; chip: [string, string]; what: [string, string] }> = {
		ladder: {
			name: ['Лестница — долгосрочные акции', 'A ladder — shares held for long'],
			chip: ['прибыль: лестница', 'gains: a ladder'],
			what: ['На +50, +100 и +200% от твоей цены — сигнал продать пятую часть позиции. После трёх ступеней вложенное возвращено, две пятых растут дальше.', 'At +50, +100 and +200% from your price — a signal to sell a fifth of the position. After the three steps the money put in is back, two fifths grow on.']
		},
		swing: {
			name: ['Половина на цели — свинг', 'A half at the target — swing'],
			chip: ['прибыль: половина на цели', 'gains: a half at the target'],
			what: ['Цена дошла до цели плана (без цели — до заданной прибыли) — сигнал продать половину и перенести стоп остатка в цену покупки.', 'The price reached the plan\'s target (without one — a set gain) — a signal to sell a half and move the stop of the rest to the purchase price.']
		},
		rebalance: {
			name: ['Ребаланс к бюджету — фонды', 'A rebalance to the budget — funds'],
			chip: ['прибыль: ребаланс', 'gains: a rebalance'],
			what: ['Фонд не продаётся за то, что вырос. Сигнал приходит, когда стратегия ушла выше бюджета на 5 пунктов или на четверть бюджета: сколько продать, чтобы вернуться. Нужен бюджет «Доля».', 'A fund is not sold for having grown. The signal comes when the strategy is over its budget by 5 points or a quarter of it: how much to sell to return. It needs a budget of the kind «A share».']
		}
	};
	function edit(r: StrategyRow | null) {
		error = null;
		editing = r
			? { id: r.id, name: r.name, targetPct: r.targetPct === null ? '' : String(r.targetPct), targetKind: r.targetKind, color: r.color ?? 'slate', note: r.note ?? '', spec: r.planKind === 'spec', dip: !!r.dipOn, dipWait: !!r.dipWait, take: r.takeKind ?? '', trend: r.trendKind ?? '', holds: r.holdings.length > 0, glyph: marks.defs[`strategy:${r.id}`]?.glyph ?? null, glyph0: marks.defs[`strategy:${r.id}`]?.glyph ?? null }
			: { id: null, name: '', targetPct: '', targetKind: 'target', color: Object.keys(COLORS).find((c) => c !== 'slate' && !v?.strategies.some((s) => s.color === c)) ?? 'slate', note: '', spec: false, dip: false, dipWait: false, take: '', trend: '', holds: false, glyph: null, glyph0: null };
	}
	async function save(archived?: boolean) {
		if (!editing) return;
		const { id, name, targetPct, targetKind, color, note, dip, dipWait, take, trend } = editing;
		const r = await fetch('/api/strategies', {
			method: id === null ? 'POST' : 'PUT',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ ...(id === null ? {} : { id }), name, targetPct: targetPct.trim() === '' ? null : targetPct, targetKind, color, note, dipOn: dip, dipWait: dip && dipWait, takeKind: take || null, trendKind: trend || null, ...(archived ? { archived: true } : {}) })
		});
		if (!r.ok) return void (error = tl((await r.json().catch(() => ({}))).message) || tx('Не сохранилось', 'Not saved'));
		// the sign lives in the bank of marks, next to the portfolios' and the groups'
		const made = (await r.json().catch(() => ({}))).id as number | undefined;
		if (made && editing.glyph && editing.glyph !== editing.glyph0) await fetch('/api/marks', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'strategy', id: made, glyph: editing.glyph }) });
		editing = null;
		showToast(archived ? tx('Стратегия убрана в архив', 'Strategy archived') : tx('Стратегия сохранена', 'Strategy saved'));
		await Promise.all([load(), loadMarks(true)]);
	}
</script>

<svelte:head><title>{tx('Стратегии', 'Strategies')} · {tx('Журнал гипотез', 'Hypothesis journal')}</title></svelte:head>

<TopBar title={tx('Стратегии', 'Strategies')} help="portfolio.strategies" back={{ href: portfolio ? `/portfolio?p=${portfolio}` : '/portfolio', label: tx('Портфель', 'Portfolio') }}>
	{#snippet actions()}
		<button class="icon" onclick={() => edit(null)} aria-label={tx('Новая стратегия', 'New strategy')} title={tx('Новая стратегия', 'New strategy')}><Plus size={22} /></button>
	{/snippet}
</TopBar>

{#if failed}
	<p class="muted">{tx('Не загрузилось. Потяни страницу вниз или открой ещё раз.', 'It did not load. Open the page again.')}</p>
{:else if !v}
	<p class="muted">{tx('Считаю…', 'Counting…')}</p>
{:else}
	<div class="filters">
		<div class="seg" role="radiogroup" aria-label={tx('Валюта', 'Currency')}>
			{#each [['ILS', '₪'], ['USD', '$']] as [c, s] (c)}
				<button role="radio" aria-checked={currency === c} class:on={currency === c} onclick={() => ((currency = c as 'ILS' | 'USD'), remember(), load())}>{s}</button>
			{/each}
		</div>
		{#if v.portfolios.length > 1}
			<select bind:value={portfolio} onchange={load} aria-label={tx('Портфель', 'Portfolio')}>
				<option value={0}>{tx('Все портфели', 'All portfolios')}</option>
				{#each v.portfolios as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
			</select>
		{/if}
	</div>
	{#if portfolio && v.portfolios.some((p) => p.id === portfolio)}
		<p class="narrow muted small">{tx('Только портфель', 'Only the portfolio')} «{v.portfolios.find((p) => p.id === portfolio)?.name}»: {tx('доли и бюджет считаются от его бумаг.', 'shares and budgets are counted from its securities.')} <button onclick={() => ((portfolio = 0), load())}>{tx('Показать все портфели', 'Show all portfolios')}</button></p>
	{/if}

	<a class="guidelink" href="/strategies/guide">{tx('Азбука стратегий: как судить стратегию и что делать в каждом случае', 'The guide to strategies: how to judge one and what to do in each case')} →</a>
	<section class="card">
		<h2>{tx('Доли', 'Shares')} <HelpIcon topicKey="portfolio.strategy_shares" label={tx('доли стратегий', 'the strategies\' shares')} /></h2>
		{#if v.total > 0}
			<p class="total"><b>{money(v.total, v.currency)}</b> <span class="muted small">{tx('в бумагах на', 'in securities on')} {day(v.asOf)}</span></p>
			<StrategyBar {rows} currency={v.currency} />
		{:else}
			<p class="muted">{tx('В настоящих портфелях пока нет бумаг. Стратегия появляется вместе с первой покупкой.', 'The real portfolios hold nothing yet. A strategy starts with its first purchase.')}</p>
		{/if}
	</section>

	{#if queue.length}
		<section class="card queue">
			<h2>{tx('Без стратегии', 'No strategy')} <span class="count">{queue.length}</span> <HelpIcon topicKey="portfolio.strategy_queue" label={tx('покупки без стратегии', 'purchases without a strategy')} /></h2>
			<p class="muted small">{tx('Эти покупки ещё не отнесены ни к одной стратегии — их результат считается отдельно. Нажми бумагу и выбери стратегию; следующая откроется сама.', 'These purchases belong to no strategy yet — their result is counted apart. Tap a security and choose; the next one opens by itself.')}</p>
			<ul class="menu">
				{#each queue as g (g.positionId)}
					<li>
						<button onclick={() => openQueue(g)}>
							<span class="who"><b>{g.symbol}</b><span class="muted small">{tl(g.name)}</span></span>
							<span class="muted small right">{qtyText(g.held)} {tx('шт.', 'sh.')}{#if g.buys.length > 1} · {g.buys.length} {tx('покупки', 'purchases')}{/if}<br />{g.portfolio}</span>
							<ChevronRight size={18} />
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<div class="periods" role="radiogroup" aria-label={tx('Период', 'Period')}>
		{#each KEYS as k (k)}<button role="radio" aria-checked={period === k} class:on={period === k} onclick={() => ((period = k), remember(), loadChart())}>{tx(...PERIOD[k])}</button>{/each}
		<HelpIcon topicKey="portfolio.strategy_return" label={tx('доходность стратегии', 'a strategy\'s return')} />
	</div>

	{#if cmp && cmpRows.rows.length}
		{@const sign = v.currency === 'USD' ? '$' : '₪'}
		<section class="card compare">
			<header class="chd">
				<h2>{tx('Сравнение стратегий', 'Strategies compared')} <HelpIcon topicKey="portfolio.strategy_compare" label={tx('сравнение стратегий', 'strategies compared')} /></h2>
				<div class="seg unit" role="radiogroup" aria-label={tx('В чём показывать', 'Shown in')}>
					<button role="radio" aria-checked={unit === 'pct'} class:on={unit === 'pct'} onclick={() => unit === 'pct' || flip()}>%</button>
					<button role="radio" aria-checked={unit === 'money'} class:on={unit === 'money'} onclick={() => unit === 'money' || flip()}>{sign}</button>
				</div>
			</header>
			{#if period !== 'day' && cmpLines.length}
				{#if unit === 'pct'}
					<LineChart lines={cmpLines} percent height={200} bare oncross={(c) => (cross = c)} />
				{:else}
					<LineChart lines={cmpLines} height={200} bare oncross={(c) => (cross = c)} axisFormat={(x) => Math.round(x).toLocaleString(loc())} />
				{/if}
			{/if}
			<!-- a tap on the list turns percent to money and back -->
			<ul class="cbars">
				{#each cmpRows.rows as b (b.key)}
					<li>
						<button onclick={flip} title={unit === 'pct' ? tx(`Показать в ${sign}`, `Show in ${sign}`) : tx('Показать в %', 'Show in %')}>
							<span class="chead">
								{#if b.index}<i class="dash"></i>{:else if b.id !== 0}<Mark def={markOf(b.id, b.name, b.color)} size={18} quiet />{:else}<i style:background={GREY}></i>{/if}
								<span class="cname" class:muted={b.index}>{b.name}{#if b.since}<span class="muted small">&nbsp;· {tx('с', 'since')} {day(b.since).slice(0, 5)}</span>{/if}</span>
								{#if b.x === null}<b class="muted">—</b>{:else if unit === 'pct'}<b><Pct value={b.x} plain={b.index} /></b>{:else}<b class="num" class:up={b.x > 0} class:down={b.x < 0}>{money(b.x, v.currency, true)}</b>{/if}
							</span>
							<span class="ctrack" style:--zero="{cmpRows.zero}%">
								<span class="cbar" class:neg={b.x !== null && b.x < 0} style:left="{b.left}%" style:width="{b.width}%" style:background={b.index || b.id === 0 ? GREY : hex(b.color)}></span>
							</span>
						</button>
					</li>
				{/each}
			</ul>
			<p class="muted small foot">{#if cross}{tx('на', 'on')} {day(cross.date)}{:else}{tx(...PERIOD[period])}, {day(cmp.from).slice(0, 5)} — {day(cmp.to).slice(0, 5)}{/if} · {unit === 'pct' ? tx(`нажми — покажу в ${sign}`, `tap — in ${sign}`) : tx('нажми — покажу в %', 'tap — in %')}</p>
		</section>
	{/if}

	{#each rows as r (r.id)}
		{@const p = r.periods.find((x) => x.key === period)}
		{@const state = budgetState(r.fill, r.targetKind)}
		<section class="card strat" style:--c={hex(r.color)}>
			<header>
				<div class="name">
					<h2>{#if r.id !== 0}<Mark def={markOf(r.id, r.name, r.color)} size={22} />{:else}<i></i>{/if}{r.name}</h2>
					<p class="worth"><b>{money(r.value, v.currency)}</b> <span class="muted">· {pct(r.sharePct)}</span>{#if r.dipOn}<a class="dipchip" href="/signals" title={r.dipWait ? tx('Докупать на падениях: после разворота вверх', 'Add on dips: after a turn up') : tx('Докупать на падениях: включено', 'Add on dips: on')}>{r.dipWait ? tx('докупка на падениях · после разворота', 'adds on dips · after a turn') : tx('докупка на падениях', 'adds on dips')}</a>{/if}{#if r.takeKind}<a class="dipchip" href="/signals" title={tx(...TAKE[r.takeKind].name)}>{tx(...TAKE[r.takeKind].chip)}</a>{/if}{#if r.trendKind}<a class="dipchip" href="/signals" title={tx(...TREND[r.trendKind].name)}>{tx(...TREND[r.trendKind].chip)}</a>{/if}</p>
				</div>
				{#if r.id !== 0}
					<button class="budget" class:warn={state === 'over'} onclick={() => edit(r)} aria-label="{tx('Бюджет', 'Budget')}: {budgetText(r)}">
						<StrategyGauge fill={r.fill} kind={r.targetKind} color={hex(r.color)} label={budgetText(r)} />
					</button>
					<button class="icon" onclick={() => edit(r)} aria-label={tx('Изменить стратегию', 'Change the strategy')}><Pencil size={18} /></button>
				{/if}
			</header>
			{#if r.id !== 0}
				<p class="budgetline" class:over={state === 'over'} class:near={state === 'near'}>
					{#if state === 'over'}<span class="sign" aria-hidden="true">!</span>{/if}{budgetText(r)}{#if gapText(r)}<span class="muted">&nbsp;· {gapText(r)}</span>{/if}
				</p>
			{/if}
			{#if r.note}<p class="muted small note">{r.note}</p>{/if}

			{#if r.from}
				<div class="result">
					<div>
						<span class="muted small">{tx(...PERIOD[period])}</span>
						{#if p}
							<b class="big"><Pct value={p.returnPct} /></b>
							<span class="num" class:up={p.money > 0} class:down={p.money < 0}>{money(p.money, v.currency, true)}</span>
						{:else}
							<b class="big muted">—</b>
							<span class="muted small">{tx('стратегия моложе', 'the strategy is younger')}</span>
						{/if}
					</div>
					<div>
						<span class="muted small">{r.benchmark ? tl(r.benchmark.label) : tx('Индекс', 'Index')}</span>
						<b class="big"><Pct value={p?.benchPct ?? null} plain /></b>
						{#if p && p.returnPct !== null && p.benchPct !== null}
							{@const d = p.returnPct - p.benchPct}
							<span class="num" class:up={d > 0} class:down={d < 0}>{d > 0 ? '+' : d < 0 ? '−' : ''}{Math.abs(d).toLocaleString(loc(), { maximumFractionDigits: 1 })} {tx('п.п.', 'pp')}</span>
						{/if}
					</div>
					<div>
						<span class="muted small">{tx('Заработано всего', 'Earned in all')}</span>
						<b class="big num" class:up={r.profit > 0} class:down={r.profit < 0}>{money(r.profit, v.currency, true)}</b>
						<span class="muted small">{tx('с', 'since')} {day(r.from)}</span>
					</div>
				</div>
				<!-- owner 3.12.2026: «для каждой стратегии — кнопка с изложением»: what its numbers say and what is done about it -->
				<div class="cardacts">
					<button class="review {reviewStrategy(r, rows, todayIso).verdict}" aria-label="{tx('Разбор стратегии', 'The review of the strategy')}: {tx(...VERDICT[reviewStrategy(r, rows, todayIso).verdict])}" title={tx('Разбор: что говорят числа стратегии', 'The review: what the strategy\'s numbers say')} onclick={() => (reviewing = r)}><Stethoscope size={16} /><span class="muted small">{tx(...VERDICT[reviewStrategy(r, rows, todayIso).verdict])}</span></button>
					{#if r.id !== 0}
						<!-- owner 3.12.2026: «не могу перейти от стратегии к дневнику — сделать запись или посмотреть записи» -->
						<IconButton framed icon={ACT.write} label={tx('Записать в дневник стратегии', 'Write into the strategy\'s diary')} onclick={() => openComposer({ links: [{ type: 'strategy', id: String(r.id), label: r.name }] })} />
						<IconButton framed icon={ACT.diary} label={tx('Дневник стратегии', 'The strategy\'s diary')} href="/journal?scope=strategy:{r.id}" />
					{/if}
				</div>

				<details>
					<summary>{tx('Периоды и бумаги', 'Periods and holdings')} <span class="muted">({r.holdings.length})</span></summary>
					<table class="tbl">
						<thead><tr><th>{tx('Период', 'Period')}</th><th>%</th><th>{v.currency === 'USD' ? '$' : '₪'}</th><th>{r.benchmark ? tl(r.benchmark.label) : ''}</th></tr></thead>
						<tbody>
							{#each KEYS as k (k)}
								{@const x = r.periods.find((y) => y.key === k)}
								<tr class:on={k === period}>
									<td>{tx(...PERIOD[k])}</td>
									{#if x}
										<td><Pct value={x.returnPct} /></td>
										<td class="num" class:up={x.money > 0} class:down={x.money < 0}>{money(x.money, v.currency, true)}</td>
										<td><Pct value={x.benchPct} plain /></td>
									{:else}
										<td class="muted">—</td><td class="muted">—</td><td class="muted">—</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
					<p class="muted small parts">
						{tx('Из чего заработок', 'What the money is made of')}: {tx('на бумагах сейчас', 'on what is held')} {money(r.unrealized, v.currency, true)} · {tx('закрытые сделки', 'closed trades')} {money(r.realized, v.currency, true)} · {tx('дивиденды', 'dividends')} {money(r.dividends, v.currency, true)}
					</p>
					{#if r.holdings.length}
						<ul class="menu hold">
							{#each r.holdings as h (h.positionId)}
								<li>
									<button onclick={() => openHolding(r, h)}>
										<span class="who"><b>{h.symbol}</b><span class="muted small">{h.portfolio} · {qtyText(h.qty)} {tx('шт.', 'sh.')}</span></span>
										<span class="right"><span class="num">{money(h.value, v.currency)}</span><br /><span class="small"><Pct value={h.unrealizedPct} /></span></span>
										<ChevronRight size={18} />
									</button>
								</li>
							{/each}
						</ul>
					{/if}
					{#if r.closed}<p class="muted small">{tx(`Закрытых позиций: ${r.closed} — их результат в «закрытых сделках».`, `Closed positions: ${r.closed} — their result is in «closed trades».`)}</p>{/if}
				</details>
			{:else}
				<p class="muted small">{tx('Пока ни одной покупки. Стратегию выбирают в форме «Купил» — или относят к ней покупки из очереди «Без стратегии».', 'No purchase yet. A strategy is chosen in the «Bought» form — or purchases are given to it from the «No strategy» queue.')}</p>
			{/if}
		</section>
	{/each}

	<button class="plain add" onclick={() => edit(null)}><Plus size={18} /> {tx('Новая стратегия', 'New strategy')}</button>
{/if}

{#if assigning && v}
	{@const a = assigning}
	<Sheet title={a.title} onclose={() => (assigning = null)}>
		<p class="muted small">{a.sub}</p>
		{#if a.from === null && a.buys.length > 1}
			<p class="muted small cap">{tx('Покупки — сними галочку с тех, что куплены для другой стратегии', 'Purchases — untick those bought for another strategy')}</p>
			<ul class="buys">
				{#each a.buys as b (b.eventId)}
					<li><label class="check"><input type="checkbox" checked={a.picked.includes(b.eventId)} onchange={() => toggle(b.eventId)} /> {b.kind === 'opening' ? tx('перенос', 'carried in') : tx('покупка', 'bought')} {day(b.date)} · {qtyText(b.qty)} {tx('шт.', 'sh.')} · {priceText(b.price, b.priceUnit)}</label></li>
				{/each}
			</ul>
		{:else if a.from === null && a.buys[0]}
			<p class="muted small">{a.buys[0].kind === 'opening' ? tx('Перенос', 'Carried in') : tx('Покупка', 'Bought')} {day(a.buys[0].date)} · {qtyText(a.buys[0].qty)} {tx('шт.', 'sh.')} · {priceText(a.buys[0].price, a.buys[0].priceUnit)}</p>
		{/if}
		<p class="muted small cap">{a.from === null ? tx('Для какой стратегии куплено?', 'Which strategy was it bought for?') : tx('Перевести в стратегию', 'Move to the strategy')}</p>
		<div class="pick">
			{#each v.strategies.filter((s) => s.id !== a.from) as s (s.id)}
				<button style:--c={hex(s.color)} disabled={!a.picked.length} onclick={() => assign(s.id, s.name)}><Mark def={markOf(s.id, s.name, s.color)} size={24} quiet /><span><b>{s.name}</b>{#if s.note}<span class="muted small">{s.note}</span>{/if}</span></button>
			{/each}
			{#if a.from}<button style:--c={GREY} onclick={() => assign(null, NONE())}><i></i><span><b>{NONE()}</b></span></button>{/if}
		</div>
		{#if a.from === null && queue.length > 1}<button class="plain" onclick={skip}>{tx('Пропустить — решу позже', 'Skip — decide later')}</button>{/if}
	</Sheet>
{/if}

{#if reviewing && v}
	{@const row = reviewing}
	<StrategyReview {row} all={rows} currency={v.currency} onclose={() => (reviewing = null)} onedit={() => ((reviewing = null), row.id !== 0 && edit(row))} />
{/if}

{#if editing}
	{@const e = editing}
	<Sheet title={e.id === null ? tx('Новая стратегия', 'New strategy') : tx('Стратегия', 'Strategy')} onclose={() => (editing = null)}>
		<label class="muted small cap" for="sname">{tx('Название', 'Name')}</label>
		<input id="sname" class="in" maxlength="60" bind:value={e.name} placeholder={tx('Например: Дивидендная', 'E.g. Dividend')} />

		<p class="muted small cap">{tx('Значок — им бумага стратегии помечена во всех списках', 'The sign — it marks the strategy\'s securities in every list')}</p>
		<div class="signrow">
			<Mark def={markOf(e.id, e.name, e.color, e.glyph)} size={40} quiet />
			<div class="signs">
				{#each STRATEGY_ICONS as g (g.ru)}
					<div class="signgroup" title={tx(g.ru, g.en)}>
						<span class="muted small">{tx(g.ru, g.en)}</span>
						<div>
							{#each g.items as name (name)}
								{@const Icon = MARK_ICONS[name]}
								<button class:on={e.glyph === `i:${name}`} onclick={() => (e.glyph = `i:${name}`)} aria-label={name} aria-pressed={e.glyph === `i:${name}`}><Icon size={20} /></button>
							{/each}
						</div>
					</div>
				{/each}
			</div>
		</div>
		{#if e.id !== null}<a class="more" href="/marks?edit=strategy:{e.id}">{tx('Буквы, эмодзи, рамка и подпись…', 'Letters, emoji, frame and caption…')}</a>{/if}

		<p class="muted small cap">{tx('Бюджет', 'Budget')} <HelpIcon topicKey="portfolio.strategy_budget" label={tx('бюджет стратегии', 'a strategy\'s budget')} /></p>
		<div class="seg">
			<button class:on={e.targetKind === 'target'} aria-pressed={e.targetKind === 'target'} onclick={() => (e.targetKind = 'target')}>{tx('Доля', 'A share')}</button>
			<button class:on={e.targetKind === 'max'} aria-pressed={e.targetKind === 'max'} onclick={() => (e.targetKind = 'max')}>{tx('Потолок', 'A ceiling')}</button>
		</div>
		<div class="budgetrow">
			<StrategyGauge fill={e.targetKind === 'max' ? 0.7 : 0.6} kind={e.targetKind} color={hex(e.color)} size={44} label={tx('пример', 'a sample')} />
			<label><input class="in" inputmode="decimal" bind:value={e.targetPct} placeholder={tx('не задан', 'not set')} aria-label={tx('Бюджет, % вложенных денег', 'Budget, % of the invested money')} /> <span>%</span></label>
		</div>
		<p class="muted small">{e.targetKind === 'max' ? tx('Потолок: стратегии нельзя занимать больше этой доли вложенных денег. Выше — градусник зашкаливает.', 'A ceiling: the strategy must not take more than this share of the invested money. Over it the thermometer goes off the scale.') : tx('Доля: столько вложенных денег стратегия должна занимать. Кувшин показывает, насколько она наполнена.', 'A share: this much of the invested money the strategy is meant to hold. The jug shows how full it is.')}{e.spec ? ' ' + tx('Это то же число, что бюджет спекуляций правила 3: изменишь здесь — изменится и там.', 'It is the same number as rule 3\'s speculation budget: a change here changes it there.') : ''}</p>

		<label class="dipon"><input type="checkbox" bind:checked={e.dip} /> {tx('Докупать на падениях', 'Add on dips')} <HelpIcon topicKey="signals.dip" label={tx('докупка на падении', 'adding on dips')} /></label>
		<p class="muted small">{tx('Купленное под эту стратегию проверяется каждый день: упало от максимума года на ступень — придёт сигнал «докупить» с количеством. Для долгосрочных акций и фондов; для спекуляций не включай.', 'What is held for this strategy is checked every day: a step down from the year\'s high brings a «buy more» signal with a quantity. For long-term shares and funds; leave it off for speculation.')}</p>

		{#if e.dip}
			<!-- owner 4.12.2026: the dip may wait for the fall to stop -->
			<label class="dipon"><input type="checkbox" bind:checked={e.dipWait} /> {tx('Ждать разворота вверх', 'Wait for a turn up')} <HelpIcon topicKey="signals.dip" label={tx('докупка на падении', 'adding on dips')} /></label>
			<p class="muted small">{e.dipWait ? tx('Ступень достигнута — в «Сигналах» она стоит как «жду разворота», а сигнал докупить приходит, когда цена два дня подряд закроется выше EMA50: падение остановилось. Дороже, чем на самом дне, зато не под падающий нож.', 'A step reached stands in «Signals» as «waiting for a turn», and the signal to add comes when the price has closed over EMA50 two days in a row: the fall has stopped. Dearer than the very bottom, but not under a falling knife.') : tx('Сейчас сигнал докупить приходит сразу, как ступень достигнута, — пока цена ещё падает. Включи, чтобы ждать остановки падения.', 'Now the signal to add comes as soon as a step is reached — while the price still falls. Turn it on to wait for the fall to stop.')}</p>
		{/if}

		<label class="muted small cap" for="stake">{tx('Забирать прибыль', 'Taking gains')} <HelpIcon topicKey="signals.take" label={tx('забрать прибыль', 'taking a gain')} /></label>
		<select id="stake" class="in" bind:value={e.take}>
			<option value="">{tx('Не следить', 'Do not watch')}</option>
			{#each Object.entries(TAKE) as [k, t] (k)}<option value={k}>{tx(...t.name)}</option>{/each}
		</select>
		<p class="muted small">{e.take ? tx(...TAKE[e.take].what) : tx('Без тактики выхода прибыль остаётся на бумаге, пока не вспомнишь о ней сам. Выбери способ — и «Сигналы» скажут, когда и сколько продать.', 'Without an exit tactic a gain stays on paper until you remember it yourself. Choose a way — and «Signals» say when and how much to sell.')}{#if e.take === 'rebalance' && (e.targetKind !== 'target' || !e.targetPct.trim())}{' '}<b class="warnt">{tx('Сейчас бюджет не задан как доля — сигнала не будет.', 'The budget is not set as a share now — there will be no signal.')}</b>{/if}</p>

		<label class="muted small cap" for="strend">{tx('Смена тренда', 'A turn of the trend')} <HelpIcon topicKey="signals.trend" label={tx('смена тренда', 'a turn of the trend')} /></label>
		<select id="strend" class="in" bind:value={e.trend}>
			<option value="">{tx('Не следить', 'Do not watch')}</option>
			{#each Object.entries(TREND) as [k, t] (k)}<option value={k}>{tx(...t.name)}</option>{/each}
		</select>
		<p class="muted small">{e.trend ? tx(...TREND[e.trend].what) : tx('Разворот тренда у бумаг стратегии проходит молча. Выбери правило — и «Сигналы» скажут о развороте в тот же день после закрытия: что случилось и что с этим делать.', 'A turn of the trend of the strategy\'s holdings passes in silence. Choose a rule — and «Signals» tell of a turn the same day after the close: what happened and what to do about it.')}</p>

		<p class="muted small cap">{tx('Цвет', 'Colour')}</p>
		<div class="colors">
			{#each Object.entries(COLORS) as [k, c] (k)}
				<button class:on={e.color === k} style:--c={c.hex} onclick={() => (e.color = k)} aria-label={tx(c.ru, c.en)} aria-pressed={e.color === k} title={tx(c.ru, c.en)}></button>
			{/each}
		</div>
		<label class="muted small cap" for="snote">{tx('Что это за стратегия — своими словами', 'What the strategy is — in your words')}</label>
		<textarea id="snote" class="in" rows="2" maxlength="1000" bind:value={e.note} placeholder={tx('Что покупаю, на какой срок и когда продаю', 'What I buy, for how long, and when I sell')}></textarea>

		{#if error}<p class="err">{error}</p>{/if}
		<button class="primary" onclick={() => save()}>{tx('Сохранить', 'Save')}</button>
		{#if e.id !== null && !e.spec}
			<button class="plain" disabled={e.holds} onclick={() => save(true)}>{e.holds ? tx('В архив — когда в стратегии не останется бумаг', 'To the archive — once it holds nothing') : tx('Убрать в архив', 'Archive')}</button>
		{/if}
	</Sheet>
{/if}

<style>
	.cardacts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin-top: var(--s2);
	}
	.review {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		text-decoration: none;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: var(--fs-s);
		font-weight: 600;
		cursor: pointer;
	}
	.review span {
		font-weight: 400;
	}
	.review.bad {
		border-color: var(--down);
	}
	.review.bad span {
		color: var(--down);
	}
	.review.warn {
		border-color: var(--warn-text, #b8860b);
	}
	.guidelink {
		display: inline-block;
		margin: 0 0 var(--s3);
		color: var(--link);
		font-size: var(--fs-s);
		text-decoration: none;
	}
	.dipchip {
		margin-inline-start: var(--s2);
		padding: 1px 8px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		color: var(--muted);
		font-size: var(--fs-xs);
		text-decoration: none;
		white-space: nowrap;
	}
	.warnt {
		color: var(--down);
		font-weight: 600;
	}
	.dipon {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 40px;
		margin-top: var(--s2);
		font-weight: 600;
	}
	.card {
		margin-bottom: var(--s4);
		padding: var(--s3) var(--s4);
		border-radius: var(--r2);
		background: var(--surface);
	}
	h2 {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin: 0 0 var(--s2);
		font-size: var(--fs-m);
	}
	.small {
		font-size: var(--fs-xs);
	}
	.muted {
		color: var(--muted);
	}
	.num {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.up {
		color: var(--up);
	}
	.down {
		color: var(--down);
	}
	.cap {
		display: block;
		margin: var(--s3) 0 var(--s1);
	}
	.filters {
		display: flex;
		gap: var(--s2);
		margin-bottom: var(--s3);
	}
	.narrow {
		margin: 0 0 var(--s3);
	}
	.narrow button {
		padding: 0;
		border: none;
		background: none;
		color: var(--link);
		font: inherit;
		cursor: pointer;
	}
	.filters .seg {
		width: 96px;
		margin: 0;
	}
	.filters select {
		flex: 1;
		min-width: 0;
		min-height: 40px;
		padding: 0 var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
		color: var(--text);
	}
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: 2px;
		padding: 2px;
		margin-bottom: var(--s2);
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.seg button {
		min-height: 36px;
		border: none;
		border-radius: 10px;
		background: none;
		color: var(--text);
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		font-weight: 600;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
	}
	.total {
		margin: 0 0 var(--s2);
		font-size: var(--fs-l);
	}
	.strat h2 i,
	.pick i {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--c);
		align-self: center;
	}
	.count {
		padding: 0 var(--s2);
		border-radius: var(--r-pill);
		background: var(--warn-bg);
		color: var(--warn-text);
		font-size: var(--fs-s);
	}
	.menu {
		margin: var(--s2) calc(-1 * var(--s4)) 0;
		padding: 0;
		list-style: none;
	}
	.menu li + li {
		border-top: 1px solid var(--line);
	}
	.menu button {
		display: flex;
		align-items: center;
		gap: var(--s3);
		width: 100%;
		min-height: var(--tap);
		padding: var(--s2) var(--s4);
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.who {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}
	.who .small {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.right {
		text-align: end;
	}
	.periods {
		display: flex;
		align-items: center;
		gap: var(--s1);
		margin: 0 calc(-1 * var(--s2)) var(--s3);
		padding: 0 var(--s2);
		overflow-x: auto;
		scrollbar-width: none;
	}
	.periods button {
		flex: none;
		min-height: 34px;
		padding: 0 var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
	}
	.periods button.on {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 600;
	}
	.chd {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin-bottom: var(--s2);
	}
	.chd h2 {
		flex: 1;
		margin: 0;
	}
	.seg.unit {
		width: 84px;
		margin: 0;
	}
	.seg.unit button {
		min-height: 30px;
	}
	.cbars {
		display: grid;
		gap: 6px;
		margin: var(--s2) 0 0;
		padding: 0;
		list-style: none;
	}
	.cbars button {
		display: grid;
		gap: 3px;
		width: 100%;
		padding: 2px 0;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.chead {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--s2);
		font-size: var(--fs-s);
	}
	.chead i {
		justify-self: center;
		width: 10px;
		height: 10px;
		border-radius: 50%;
	}
	.chead i.dash {
		width: 14px;
		height: 0;
		border-top: 2px dashed var(--muted);
		border-radius: 0;
	}
	.cname {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* one zero line: gains run right of it, losses left; the same scale for every row */
	.ctrack {
		position: relative;
		height: 6px;
		background: linear-gradient(var(--line), var(--line)) var(--zero) 0 / 1px 100% no-repeat;
	}
	.cbar {
		position: absolute;
		top: 0;
		bottom: 0;
		border-radius: 0 3px 3px 0;
	}
	.cbar.neg {
		border-radius: 3px 0 0 3px;
	}
	.foot {
		margin: var(--s2) 0 0;
	}
	.strat header {
		display: flex;
		align-items: flex-start;
		gap: var(--s2);
	}
	.strat .name {
		flex: 1;
		min-width: 0;
	}
	.strat h2 {
		margin-bottom: var(--s1);
	}
	.worth {
		margin: 0;
		font-size: var(--fs-l);
	}
	.worth .muted {
		font-size: var(--fs-m);
	}
	.budget {
		padding: 0;
		border: none;
		background: none;
		cursor: pointer;
	}
	.icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 36px;
		min-height: 36px;
		border: none;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.budgetline {
		margin: var(--s1) 0 var(--s2);
		font-size: var(--fs-s);
	}
	.budgetline.over {
		padding: var(--s1) var(--s2);
		border-radius: var(--r1);
		background: var(--warn-bg);
		color: var(--warn-text);
	}
	.budgetline.over .muted {
		color: inherit;
	}
	.sign {
		display: inline-block;
		width: 16px;
		height: 16px;
		margin-inline-end: var(--s1);
		border-radius: 50%;
		background: var(--down);
		color: #fff;
		font-size: 11px;
		font-weight: 700;
		line-height: 16px;
		text-align: center;
	}
	.note {
		margin: 0 0 var(--s2);
	}
	.result {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: var(--s2);
		margin: var(--s2) 0;
		padding: var(--s2) 0;
		border-top: 1px solid var(--line);
		border-bottom: 1px solid var(--line);
	}
	.result div {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.big {
		font-size: var(--fs-m);
	}
	.result .num:not(.big) {
		font-size: var(--fs-s);
	}
	details summary {
		display: flex;
		align-items: center;
		gap: var(--s1);
		min-height: 36px;
		color: var(--link);
		font-size: var(--fs-s);
		cursor: pointer;
		list-style: none;
	}
	details summary::-webkit-details-marker {
		display: none;
	}
	details summary::before {
		content: '▸';
	}
	details[open] summary::before {
		content: '▾';
	}
	.tbl {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--fs-s);
	}
	.tbl th {
		padding: var(--s1) 0;
		color: var(--muted);
		font-weight: 400;
		text-align: end;
	}
	.tbl td {
		padding: 6px 0;
		border-top: 1px solid var(--line);
		text-align: end;
	}
	.tbl th:first-child,
	.tbl td:first-child {
		text-align: start;
	}
	.tbl tr.on td:first-child {
		font-weight: 600;
	}
	.parts {
		margin: var(--s2) 0;
	}
	.hold {
		margin-top: 0;
	}
	.add {
		width: 100%;
	}
	.plain {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--s2);
		width: 100%;
		min-height: var(--tap);
		margin-top: var(--s2);
		border: none;
		background: none;
		color: var(--link);
		font: inherit;
		cursor: pointer;
	}
	.plain:disabled {
		color: var(--muted);
		cursor: default;
	}
	.primary {
		width: 100%;
		min-height: var(--tap);
		margin-top: var(--s4);
		border: none;
		border-radius: var(--r2);
		background: var(--accent);
		color: var(--accent-text);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.in {
		box-sizing: border-box;
		width: 100%;
		min-height: 44px;
		padding: var(--s2) var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
		font: inherit;
	}
	.signrow {
		display: flex;
		align-items: flex-start;
		gap: var(--s3);
	}
	.signs {
		display: grid;
		flex: 1;
		gap: var(--s2);
		max-height: 190px;
		overflow-y: auto;
	}
	.signgroup div {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-top: 2px;
	}
	.signgroup button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 38px;
		height: 38px;
		border: 1px solid var(--line);
		border-radius: var(--r1);
		background: var(--bg);
		color: var(--text);
		cursor: pointer;
	}
	.signgroup button.on {
		border-color: var(--accent);
		box-shadow: 0 0 0 1px var(--accent);
	}
	.more {
		display: inline-block;
		margin-top: var(--s2);
		color: var(--link);
		font-size: var(--fs-s);
	}
	.budgetrow {
		display: flex;
		align-items: center;
		gap: var(--s3);
		margin: var(--s2) 0;
	}
	.budgetrow label {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--s2);
	}
	.colors {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.colors button {
		width: 32px;
		height: 32px;
		border: 2px solid var(--surface);
		border-radius: 50%;
		background: var(--c);
		cursor: pointer;
	}
	.colors button.on {
		box-shadow: 0 0 0 2px var(--text);
	}
	.pick {
		display: grid;
		gap: var(--s2);
	}
	.pick button {
		display: flex;
		align-items: center;
		gap: var(--s3);
		min-height: 52px;
		padding: var(--s2) var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.pick button:disabled {
		opacity: 0.5;
	}
	.pick button span {
		display: flex;
		flex-direction: column;
	}
	.pick i {
		width: 14px;
		height: 14px;
	}
	.buys {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.check {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 40px;
		font-size: var(--fs-s);
	}
	.err {
		color: var(--down);
	}
	@media (min-width: 720px) {
		.result {
			grid-template-columns: repeat(3, minmax(0, 220px));
		}
	}
</style>
