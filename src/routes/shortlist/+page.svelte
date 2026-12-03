<script lang="ts">
	import ScoreDot from '#lib/ScoreDot.svelte';
	import Marks from '#lib/Marks.svelte';
	import { onMount } from 'svelte';
	import Search from '@lucide/svelte/icons/search';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import TopBar from '#lib/TopBar.svelte';
	import Fold from '#lib/Fold.svelte';
	import HelpIcon from '#lib/HelpIcon.svelte';
	import ScreenSwitch from '#lib/ScreenSwitch.svelte';
	import RecentCards from '#lib/RecentCards.svelte';
	import TvLink from '#lib/TvLink.svelte';
	import SecurityMenu from '#lib/SecurityMenu.svelte';
	import { sectorName } from '#lib/allocation.js';
	import SetCompare from '#lib/sets/SetCompare.svelte';
	import SetMap from '#lib/sets/SetMap.svelte';
	import type { SetItem } from '#lib/sets/types.js';
	import { loc, tx } from '#lib/i18n.js';
	import { keepScroll } from '#lib/scroll.js';

	/**
	 * «Отмеченные» (owner's request 26.11.2026): the securities picked — a model's candidates opened from the model,
	 * any card with ☆ — at one glance: the numbers, a comparison table and their map of ties.
	 */
	let items = $state<SetItem[] | null>(null);
	const scroll = keepScroll(() => 'shortlist');

	async function load() {
		const r = await fetch('/api/shortlist').then((x) => x.json()).catch(() => null);
		items = r?.items ?? [];
		void scroll.restore();
	}
	onMount(load);
	async function unpick(id: number) {
		await fetch('/api/shortlist', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ securityId: id, on: false }) });
		items = items?.filter((x) => x.id !== id) ?? null;
	}
	/**
	 * Finding one's way in a long list (owner 3.12.2026: «список помеченных стал слишком большим — фильтровать по
	 * типам, по стратегиям — дерево „стратегия → акции“, по бирже — если куплены, по гипотезе; выбранные можно быстро
	 * найти»): a search by ticker or name, the kind of the security, and a grouping into a tree — by strategy, by the
	 * portfolio that holds it, by exchange, by the groups of its hypotheses. A security bought for two strategies
	 * stands under both. The comparison and the map below take the same narrowed list.
	 */
	type By = '' | 'strategy' | 'portfolio' | 'exchange' | 'hyp';
	let q = $state('');
	let kind = $state('');
	let by = $state<By>('');
	let shut = $state<string[]>([]);
	onMount(() => {
		try {
			const v = JSON.parse(localStorage.getItem('shortlist-view') ?? '{}');
			if (typeof v.kind === 'string') kind = v.kind;
			if (['', 'strategy', 'portfolio', 'exchange', 'hyp'].includes(v.by)) by = v.by;
		} catch {
			/* private mode */
		}
	});
	function keep() {
		shut = [];
		try {
			localStorage.setItem('shortlist-view', JSON.stringify({ kind, by }));
		} catch {
			/* private mode */
		}
	}
	const KIND: Record<string, [string, string]> = { stock: ['Акции', 'Stocks'], etf: ['ETF', 'ETF'], country: ['Страны и регионы', 'Countries and regions'], index: ['Индексы', 'Indices'] };
	const kinds = $derived(Object.keys(KIND).map((k) => ({ k, n: (items ?? []).filter((x) => x.facets?.kind === k).length })).filter((x) => x.n));
	const found = $derived.by(() => {
		const words = q.trim().toLowerCase();
		const k = kinds.some((x) => x.k === kind) ? kind : '';
		return (items ?? []).filter((x) => (!k || x.facets?.kind === k) && (!words || x.symbol.toLowerCase().includes(words) || x.name.toLowerCase().includes(words)));
	});
	const REST: Record<string, [string, string]> = { strategy: ['Без стратегии', 'No strategy'], portfolio: ['Не куплено', 'Not held'], hyp: ['Без открытых гипотез', 'No open hypotheses'] };
	const groups = $derived.by(() => {
		if (!by) return null;
		const map = new Map<string, { key: string; name: string; rest: boolean; items: SetItem[] }>();
		const put = (key: string, name: string, it: SetItem, rest = false) => {
			const g = map.get(key) ?? { key, name, rest, items: [] };
			g.items.push(it);
			map.set(key, g);
		};
		for (const it of found) {
			if (by === 'exchange') {
				put(it.exchange, it.exchange.replace(/_/g, ' '), it);
				continue;
			}
			const list = by === 'strategy' ? it.facets?.strategies : by === 'portfolio' ? it.facets?.portfolios : it.facets?.hypotheses;
			if (!list?.length) put('~', tx(...REST[by]), it, true);
			else for (const x of list) put(String(x.id), x.name || tx('Гипотезы вне групп', 'Hypotheses outside groups'), it);
		}
		return [...map.values()].sort((a, b) => Number(a.rest) - Number(b.rest) || b.items.length - a.items.length || a.name.localeCompare(b.name));
	});
	const toggle = (key: string) => (shut = shut.includes(key) ? shut.filter((x) => x !== key) : [...shut, key]);
	const pct = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d).replace('.', tx(',', '.'))}%`);
	const price = (it: SetItem) => (it.price === null ? '—' : it.unit === 'ILA' ? `${(it.price / 100).toLocaleString(loc(), { maximumFractionDigits: 2 })} ₪` : `${it.price.toLocaleString(loc(), { maximumFractionDigits: 2 })} ${it.unit === 'ILS' ? '₪' : '$'}`);
</script>

<svelte:head><title>{tx('Отмеченные', 'Picked')} · {tx('Журнал гипотез', 'Hypothesis journal')}</title></svelte:head>

<TopBar title={tx('Отмеченные', 'Picked')} help="shortlist.screen" back={{ href: '/more', label: tx('Ещё', 'More') }} />
<ScreenSwitch />
<RecentCards />

{#if items === null}
	<div class="skeleton"></div>
{:else if !items.length}
	<p class="muted">{tx('Пока ничего не отмечено. Кандидат модели, открытый из модели, отмечается сам; любую бумагу можно отметить ☆ в её карточке.', 'Nothing picked yet. A model\'s candidate opened from the model is picked by that; any security — with ☆ on its card.')}</p>
{:else}
	<a class="asset" href="/charts/picked">{tx('Открыть как набор: график · карта связей · сравнение →', 'Open as a set: chart · map of ties · comparison →')}</a>
		{#snippet rowOf(it: SetItem)}
				<li>
					<a class="row" href="/security/{it.id}">
						<span class="who"><b>{it.symbol}</b><ScoreDot id={it.id} /><Marks id={it.id} /> <span class="muted small">{it.name}</span><span class="muted small block">{it.sector ? sectorName(it.sector, tx) : ''}{it.origin ? ` · ${it.origin}` : ''}</span></span>
						<span class="vals"><b>{price(it)}</b><span class="small" class:up={(it.dayPct ?? 0) > 0} class:down={(it.dayPct ?? 0) < 0}>{pct(it.dayPct)}</span></span>
					</a>
					<span class="side"><SecurityMenu id={it.id} symbol={it.symbol} exchange={it.exchange} /><TvLink exchange={it.exchange} symbol={it.symbol} /><button class="unpick" aria-label={tx('Снять отметку', 'Unpick')} onclick={() => unpick(it.id)}>★</button></span>
				</li>
		{/snippet}
	<Fold key="short-list" remind="shortlist.screen" title={found.length === items.length ? tx(`Отмеченные · ${items.length}`, `Picked · ${items.length}`) : tx(`Отмеченные · ${found.length} из ${items.length}`, `Picked · ${found.length} of ${items.length}`)} summary={found.map((x) => x.symbol).join(' · ')}>
		{#snippet aside()}<HelpIcon topicKey="shortlist.screen" label={tx('отмеченные', 'picked')} />{/snippet}
		<div class="find">
			<label class="search"><Search size={16} /><input type="search" autocomplete="off" placeholder={tx('Найти: тикер или название', 'Find: a ticker or a name')} aria-label={tx('Найти в отмеченных', 'Find among the picked')} bind:value={q} /></label>
			<label class="by">
				<span>{tx('Разложить', 'Group')}</span>
				<select bind:value={by} onchange={keep}>
					<option value="">{tx('одним списком', 'one list')}</option>
					<option value="strategy">{tx('по стратегиям', 'by strategy')}</option>
					<option value="portfolio">{tx('по портфелям (куплено)', 'by portfolio (held)')}</option>
					<option value="exchange">{tx('по биржам', 'by exchange')}</option>
					<option value="hyp">{tx('по гипотезам', 'by hypotheses')}</option>
				</select>
			</label>
			{#if kinds.length > 1}
				<div class="chips" role="group" aria-label={tx('Вид бумаги', 'Kind of security')}>
					<button class:on={!kinds.some((x) => x.k === kind)} aria-pressed={!kinds.some((x) => x.k === kind)} onclick={() => ((kind = ''), keep())}>{tx('Все', 'All')} <small>{items.length}</small></button>
					{#each kinds as x (x.k)}
						<button class:on={kind === x.k} aria-pressed={kind === x.k} onclick={() => ((kind = kind === x.k ? '' : x.k), keep())}>{tx(...KIND[x.k])} <small>{x.n}</small></button>
					{/each}
				</div>
			{/if}
		</div>
		{#if !found.length}
			<p class="muted none">{tx('Ничего не нашлось.', 'Nothing found.')}</p>
		{:else if groups}
			{#each groups as g (g.key)}
				{@const open = !shut.includes(g.key)}
				<button class="gh" class:rest={g.rest} aria-expanded={open} onclick={() => toggle(g.key)}>
					<ChevronDown size={16} /><span>{g.name}</span><small>{g.items.length}</small>
				</button>
				{#if open}
					<ul class="list tree">
						{#each g.items as it (it.id)}{@render rowOf(it)}{/each}
					</ul>
				{/if}
			{/each}
		{:else}
			<ul class="list">
				{#each found as it (it.id)}{@render rowOf(it)}{/each}
			</ul>
		{/if}
	</Fold>

	<Fold key="short-compare" title={tx('Сравнение', 'Comparison')} summary={tx('доходность, оценка, риск, качество', 'return, valuation, risk, quality')} remind="security.stats">
		{#snippet aside()}<HelpIcon topicKey="security.stats" label={tx('показатели', 'ratios')} />{/snippet}
		<SetCompare items={found} />
	</Fold>

	{#if found.length}
		<Fold key="short-map" title={tx('Карта связей', 'Map of ties')} remind="portfolio.risk_map">
			{#snippet aside()}<HelpIcon topicKey="portfolio.risk_map" label={tx('карта связей', 'map of ties')} />{/snippet}
			<SetMap items={found} storeKey="picked" />
		</Fold>
	{/if}
{/if}

<style>
	.asset {
		display: block;
		margin: var(--s2) 0 var(--s3);
		padding: var(--s2) var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		color: var(--link);
		text-decoration: none;
		font-size: var(--fs-s);
	}
	.muted {
		color: var(--muted);
	}
	/* what is looked for and how the list is laid out: one bar right above the list */
	.find {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--s2);
		margin-bottom: var(--s2);
	}
	/* on a phone the search keeps a line of its own: it is typed into, it must not be squeezed by the menu beside it */
	@media (min-width: 620px) {
		.find {
			grid-template-columns: minmax(0, 1fr) auto;
		}
	}
	.search {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 38px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--muted);
	}
	.search input {
		flex: 1;
		min-width: 0;
		border: none;
		background: none;
		color: var(--text);
		font-size: 16px;
		outline: none;
	}
	.search:focus-within {
		border-color: var(--text);
	}
	.by {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.by select {
		flex: 1;
		min-width: 0;
		min-height: 38px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
		font-size: 14px;
	}
	.chips {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.chips button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 30px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: none;
		font-size: 13px;
		cursor: pointer;
	}
	.chips button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.chips small,
	.gh small {
		opacity: 0.65;
	}
	/* a branch of the tree: its name, how many stand under it; a tap folds it */
	.gh {
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		min-height: 38px;
		margin-top: var(--s2);
		padding: 0;
		border: none;
		border-bottom: 2px solid var(--line);
		background: none;
		color: var(--text);
		font-size: var(--fs-s);
		font-weight: 700;
		text-align: start;
		cursor: pointer;
	}
	.gh span {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.gh.rest {
		color: var(--muted);
		font-weight: 600;
	}
	.gh :global(svg) {
		flex: none;
		transition: transform 0.15s;
	}
	.gh[aria-expanded='false'] :global(svg) {
		transform: rotate(-90deg);
	}
	.list.tree {
		padding-inline-start: 22px;
	}
	.none {
		margin: var(--s3) 0;
	}
	.small {
		font-size: var(--fs-xs);
	}
	.block {
		display: block;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.list li {
		display: flex;
		align-items: center;
		gap: var(--s2);
		border-bottom: 1px solid var(--line);
	}
	.row {
		flex: 1;
		display: flex;
		justify-content: space-between;
		gap: var(--s2);
		padding: var(--s2) 0;
		color: var(--text);
		text-decoration: none;
		min-width: 0;
	}
	.who {
		min-width: 0;
	}
	.vals {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.up {
		color: var(--up);
	}
	.down {
		color: var(--down);
	}
	.side {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.unpick {
		border: none;
		background: none;
		font-size: 1.2rem;
		color: var(--warn-text, #b8860b);
		cursor: pointer;
	}
</style>
