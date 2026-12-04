<script lang="ts">
	import { onMount } from 'svelte';
	import X from '@lucide/svelte/icons/x';
	import Sheet from '../Sheet.svelte';
	import HelpIcon from '../HelpIcon.svelte';
	import TickerSearch, { type Security } from '../TickerSearch.svelte';
	import LineChart, { type Line } from './LineChart.svelte';
	import { PERIODS } from './ChartWidget.svelte';
	import { loc, tx } from '../i18n.js';

	/**
	 * The free chart (owner 4.12.2026: «независимое окно, где я могу добавлять акции и сравнивать, добавлять среднюю
	 * прибыль по портфелям, добавлять и убирать всё, что имеет цены и тренды»): any securities — shares, funds,
	 * indices — and any portfolios as lines of one scale, the percent from each one's first day in the period. A
	 * working set kept on the device under `storeKey`, built the way «Что если?» is: the plus opens the ticker search
	 * (several in a row), the portfolios' buttons add and take off their return lines, a cross takes a line off.
	 *
	 * A colour belongs to its line for as long as the line is on the chart: taking another line off repaints nothing.
	 */
	let { storeKey = 'free' }: { storeKey?: string } = $props();
	const KEY = $derived(`chart:${storeKey}`);
	const MAX = 8;
	type Port = { id: number; name: string; kind: string; auto_source_id: number | null; archived_at?: string | null };
	interface FLine {
		key: string;
		kind: 'security' | 'portfolio';
		id: number;
		label: string;
		name: string;
		type: string;
		href: string;
		points: { date: string; value: number }[];
		changePct: number | null;
		from: string | null;
	}
	let ports = $state<Port[]>([]);
	let ids = $state<number[]>([]);
	let portsOn = $state<number[]>([]);
	let period = $state('1Y');
	/** which of the eight colours each line holds */
	let slots = $state<Record<string, number>>({});
	let data = $state<{ from: string; lines: FLine[] } | null>(null);
	let loading = $state(false);
	let picking = $state(false);
	let ready = $state(false);

	onMount(() => {
		try {
			const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
			if (Array.isArray(v.ids)) ids = v.ids.filter((x: unknown) => Number.isInteger(x));
			if (Array.isArray(v.ports)) portsOn = v.ports.filter((x: unknown) => Number.isInteger(x));
			if (PERIODS.some((p) => p[0] === v.period)) period = v.period;
			if (v.slots && typeof v.slots === 'object') slots = v.slots;
		} catch {
			/* private mode */
		}
		ready = true;
		void fetch('/api/portfolios')
			.then((r) => r.json())
			.then((j) => (ports = ((j.items ?? []) as Port[]).filter((p) => !p.auto_source_id && !p.archived_at)))
			.catch(() => {});
	});
	const keys = $derived([...ids.map((x) => `s${x}`), ...portsOn.map((x) => `p${x}`)]);
	function remember() {
		// a line gone frees its colour; a new line takes the first free one
		const next: Record<string, number> = {};
		for (const k of keys) if (slots[k]) next[k] = slots[k];
		for (const k of keys) {
			if (next[k]) continue;
			const used = new Set(Object.values(next));
			const free = Array.from({ length: MAX }, (_, i) => i + 1).find((n) => !used.has(n));
			if (free) next[k] = free;
		}
		slots = next;
		try {
			localStorage.setItem(KEY, JSON.stringify({ ids, ports: portsOn, period, slots }));
		} catch {
			/* private mode */
		}
	}
	let seq = 0;
	$effect(() => {
		if (!ready) return;
		const q = `ids=${ids.join(',')}&portfolios=${portsOn.join(',')}&period=${period}`;
		if (!ids.length && !portsOn.length) return void (data = { from: '', lines: [] });
		const my = ++seq;
		loading = true;
		fetch(`/api/chart?${q}`)
			.then((r) => (r.ok ? r.json() : null))
			.then((j) => my === seq && ((data = j), (loading = false)))
			.catch(() => my === seq && (loading = false));
	});
	const addShare = (id: number) => ids.includes(id) || ((ids = [...ids, id]), remember());
	const togglePort = (id: number) => ((portsOn = portsOn.includes(id) ? portsOn.filter((x) => x !== id) : [...portsOn, id]), remember());
	const takeOff = (l: FLine) => (l.kind === 'security' ? (ids = ids.filter((x) => x !== l.id)) : (portsOn = portsOn.filter((x) => x !== l.id)), remember());
	const setPeriod = (p: string) => ((period = p), remember());
	function clearAll() {
		ids = [];
		portsOn = [];
		remember();
	}
	const css = (n: string) => (typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(n).trim());
	const colorOf = (key: string) => (slots[key] ? css(`--series-${slots[key]}`) : css('--series-muted'));
	const drawn = $derived((data?.lines ?? []).filter((l) => slots[l.key] && l.points.length > 1));
	const lines = $derived<Line[]>(drawn.map((l) => ({ key: l.key, label: l.label, points: l.points, color: colorOf(l.key), dashed: l.kind === 'portfolio', width: 2, href: l.href })));
	// the comparison in numbers: the best first
	const table = $derived([...(data?.lines ?? [])].sort((a, b) => (b.changePct ?? -1e9) - (a.changePct ?? -1e9)));
	const over = $derived(keys.length > MAX);
	const pct = (x: number | null) => (x === null ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString(loc(), { maximumFractionDigits: 1 })}%`);
	const day = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\s?г\.$/, '');
	const KIND: Record<string, [string, string]> = { stock: ['акция', 'share'], etf: ['фонд', 'fund'], index: ['индекс', 'index'], real: ['портфель', 'portfolio'], virtual: ['вирт. портфель', 'virtual portfolio'] };

	// ── full screen: the same behaviour as the security's chart ─────────────────────────────────────────────
	let full = $state(false);
	let vh = $state(typeof window === 'undefined' ? 800 : window.innerHeight);
	$effect(() => {
		if (!full) return;
		const resize = () => (vh = window.innerHeight);
		const esc = (e: KeyboardEvent) => e.key === 'Escape' && (full = false);
		resize();
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		window.addEventListener('resize', resize);
		window.addEventListener('keydown', esc);
		return () => {
			document.body.style.overflow = prev;
			window.removeEventListener('resize', resize);
			window.removeEventListener('keydown', esc);
		};
	});
	const whatIfHref = $derived(`/whatif?ids=${ids.join(',')}${portsOn.length ? `&p=${portsOn.join(',')}` : ''}`);
</script>

<div class="fc" class:full>
	{#if full}
		<div class="fullbar">
			<b>{tx('График', 'Chart')}</b>
			<button class="close" onclick={() => (full = false)} aria-label={tx('Свернуть график', 'Close the full-screen chart')}>✕ {tx('Свернуть', 'Close')}</button>
		</div>
	{/if}
	<div class="ctl" role="group" aria-label={tx('Что на графике', 'What is on the chart')}>
		{#each ports as p (p.id)}
			<button class:on={portsOn.includes(p.id)} aria-pressed={portsOn.includes(p.id)} title={tx('Доходность портфеля — линией', 'The portfolio\'s return as a line')} onclick={() => togglePort(p.id)}>{p.name}</button>
		{/each}
		<button class="add" onclick={() => (picking = true)}>+ {tx('бумага или индекс', 'a security or an index')}</button>
		{#if keys.length}<button class="clear" onclick={clearAll}>{tx('Очистить', 'Clear')}</button>{/if}
	</div>
	<div class="periods" role="radiogroup" aria-label={tx('Период', 'Period')}>
		{#each PERIODS as [k, ru, en] (k)}
			<button role="radio" aria-checked={period === k} class:on={period === k} onclick={() => setPeriod(k)}>{tx(ru, en)}</button>
		{/each}
	</div>

	{#if !ready || (loading && !data)}
		<div class="skeleton"></div>
	{:else if !keys.length}
		<p class="empty">{tx('На графике пока ничего нет. Добавь бумаги или индекс плюсом — можно несколько подряд — или включи портфель кнопкой с его именем.', 'Nothing on the chart yet. Add securities or an index with the plus — several in a row — or turn on a portfolio with the button of its name.')}</p>
	{:else}
		{#if drawn.length}
			<LineChart {lines} percent height={full ? Math.max(320, vh - 330) : 280} />
		{:else}
			<p class="empty">{tx('За этот период цен пока нет: дневная история загружается — открой чуть позже или выбери другой период.', 'No prices for this period yet: the daily history is loading — open a little later or choose another period.')}</p>
		{/if}
		{#if over}<p class="muted small">{tx(`Линий на графике — первые ${MAX}: больше цветов глаз не различит. Остальные — в таблице.`, `The chart draws the first ${MAX} lines: the eye tells no more colours apart. The rest are in the table.`)}</p>{/if}
		<table class="cmp">
			<thead>
				<tr><th>{tx('Линия', 'Line')}</th><th class="n">{tx('за период', 'the period')}</th><th></th></tr>
			</thead>
			<tbody>
				{#each table as l (l.key)}
					<tr>
						<th>
							<span class="sw" class:dash={l.kind === 'portfolio'} style:--c={slots[l.key] ? `var(--series-${slots[l.key]})` : 'var(--series-muted)'}></span>
							<a href={l.href}><b>{l.label}</b></a>
							<span class="nm">{l.kind === 'portfolio' ? tx(...KIND[l.type] ?? KIND.real) : l.name}{#if l.kind === 'security' && KIND[l.type] && l.type !== 'stock'} · {tx(...KIND[l.type])}{/if}{#if l.from && data && l.from > data.from && l.points.length > 1} · {tx('с', 'since')} {day(l.from)}{/if}</span>
						</th>
						<td class="n" class:up={(l.changePct ?? 0) > 0} class:down={(l.changePct ?? 0) < 0}>{l.points.length > 1 ? pct(l.changePct) : tx('нет цен', 'no prices')}</td>
						<td><button class="x" aria-label="{tx('Убрать с графика', 'Take off the chart')}: {l.label}" onclick={() => takeOff(l)}><X size={16} /></button></td>
					</tr>
				{/each}
			</tbody>
		</table>
		<p class="muted small">{tx('Каждая линия — изменение в процентах от своего первого дня в периоде: так на одной шкале стоят акция, индекс и портфель. Портфель — пунктиром: его доходность без учёта внесённых и снятых денег.', 'Every line is the change in percent from its own first day in the period: so a share, an index and a portfolio stand on one scale. A portfolio is dashed: its return, with the money brought in and taken out left aside.')} <HelpIcon topicKey="chart.free" label={tx('свободный график', 'the free chart')} /></p>
	{/if}
	<div class="tools">
		{#if !full && keys.length}<button onclick={() => (full = true)} aria-label={tx('График на весь экран', 'The chart on the whole screen')}>⤢ {tx('На весь экран', 'Full screen')}</button>{/if}
		{#if ids.length + portsOn.length >= 1}<a href={whatIfHref} title={tx('Те же бумаги и портфели — на карту связей', 'The same securities and portfolios — onto the map of ties')}>{tx('Взять в «Что если?»', 'Take to «What if?»')} →</a>{/if}
	</div>
</div>

{#if picking}
	<Sheet title={tx('Добавить на график', 'Add to the chart')} onclose={() => (picking = false)}>
		<div class="pick">
			<TickerSearch multi label={tx('Найти тикер или индекс — можно несколько подряд', 'Find a ticker or an index — several in a row')} onselect={(s: Security) => addShare(s.id)} />
			<p class="muted small">{tx(`На графике: ${keys.length}`, `On the chart: ${keys.length}`)}</p>
			<button class="primary" onclick={() => (picking = false)}>{tx('Готово', 'Done')}</button>
		</div>
	</Sheet>
{/if}

<style>
	.fc.full {
		position: fixed;
		inset: 0;
		z-index: 15;
		overflow-y: auto;
		padding: calc(env(safe-area-inset-top) + 8px) 12px calc(env(safe-area-inset-bottom) + 16px);
		background: var(--bg);
	}
	.fullbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: var(--s2);
		font-size: var(--fs-m);
	}
	.close {
		min-height: 36px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		color: var(--text);
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.ctl {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: var(--s2);
	}
	.ctl button {
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		color: var(--text);
		font-size: var(--fs-xs);
		cursor: pointer;
	}
	.ctl button.on {
		background: var(--text);
		border-color: var(--text);
		color: var(--bg);
	}
	.ctl .add {
		border-style: dashed;
		color: var(--link);
	}
	.ctl .clear {
		margin-inline-start: auto;
		border-style: dashed;
		color: var(--muted);
	}
	.periods {
		display: flex;
		gap: 4px;
		padding: 3px;
		margin-bottom: var(--s3);
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.periods button {
		flex: 1;
		min-height: 36px;
		border: none;
		border-radius: var(--r1);
		background: none;
		color: var(--text);
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.periods button.on {
		background: var(--surface);
		font-weight: 600;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.15);
	}
	.skeleton {
		height: 280px;
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.empty {
		margin: var(--s4) 0;
		color: var(--muted);
		font-size: var(--fs-s);
	}
	.muted {
		color: var(--muted);
	}
	.small {
		font-size: var(--fs-xs);
	}
	.cmp {
		width: 100%;
		margin: var(--s3) 0 var(--s2);
		border-collapse: collapse;
		font-size: var(--fs-s);
	}
	.cmp th,
	.cmp td {
		padding: 7px 0;
		border-bottom: 1px solid var(--line);
		text-align: start;
		font-weight: 400;
	}
	.cmp thead th {
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.cmp tbody th {
		display: flex;
		align-items: baseline;
		gap: 8px;
		min-width: 0;
	}
	.cmp a {
		color: var(--text);
		text-decoration: none;
	}
	.cmp .n {
		padding-inline: 8px;
		text-align: end;
		font-variant-numeric: tabular-nums;
		font-weight: 600;
		white-space: nowrap;
	}
	.nm {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--muted);
		font-size: var(--fs-xs);
	}
	/* a sample of the line: solid for a security, dashed for a portfolio */
	.sw {
		flex: none;
		align-self: center;
		width: 18px;
		height: 0;
		border-top: 3px solid var(--c);
	}
	.sw.dash {
		border-top-style: dashed;
	}
	.up {
		color: var(--up);
	}
	.down {
		color: var(--down);
	}
	.x {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border: none;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2) var(--s4);
		margin-top: var(--s2);
	}
	.tools button {
		min-height: 34px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		color: var(--text);
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.tools a {
		color: var(--link);
		font-size: var(--fs-s);
		text-decoration: none;
	}
	.pick {
		display: grid;
		gap: var(--s3);
	}
	.primary {
		min-height: 44px;
		border: none;
		border-radius: var(--r2);
		background: var(--accent);
		color: var(--accent-text);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
</style>
