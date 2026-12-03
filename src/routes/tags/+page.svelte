<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import X from '@lucide/svelte/icons/x';
	import TopBar from '#lib/TopBar.svelte';
	import TvLink from '#lib/TvLink.svelte';
	import WordCloud from '#lib/journal/WordCloud.svelte';
	import Entry, { type EntryData } from '#lib/journal/Entry.svelte';
	import { GROUP_LABEL, journalVersion } from '#lib/journal/screen.svelte.js';
	import { loc, tx } from '#lib/i18n.js';
	import type { FeedItem, TagNode, TagObject } from '#lib/server/tagmap.js';

	/**
	 * The map of tags (owner 3.12.2026): every tag as a word — the more is tied to it, the larger — in the colour of
	 * its group; a tap on a word brings everything tied to the tag as one feed by days, each thing under its kind: a
	 * diary's entry, a hypothesis, and first of all the thing a system tag stands for (a share, a sector, a portfolio).
	 */
	let all = $state<TagNode[] | null>(null);
	let failed = $state(false);
	let grp = $state(page.url.searchParams.get('g') ?? '');
	let view = $state<'cloud' | 'list'>(page.url.searchParams.get('v') === 'list' ? 'list' : 'cloud');
	let sel = $state<string | null>(page.url.searchParams.get('t'));
	let feed = $state<{ tag: TagNode; objects: TagObject[]; items: FeedItem[] } | null>(null);
	let kind = $state<'' | 'entry' | 'hypothesis'>('');
	let whole = $state(false);
	let panel = $state<HTMLElement | null>(null);
	/** the map shows the heaviest words: a hundred small ones would be dust; the list has them all */
	const CAP = 60;

	async function load() {
		try {
			const r = await fetch('/api/tags');
			if (!r.ok) throw new Error();
			all = (await r.json()).items;
			failed = false;
		} catch {
			failed = true;
		}
	}
	async function loadFeed() {
		if (!sel) return (feed = null);
		try {
			const r = await fetch(`/api/tags?key=${encodeURIComponent(sel)}`);
			feed = r.ok ? await r.json() : null;
			if (!r.ok) sel = null;
		} catch {
			feed = null;
		}
	}
	function keep() {
		const u = new URL(page.url.href);
		const set = (k: string, v: string | null) => (v ? u.searchParams.set(k, v) : u.searchParams.delete(k));
		set('t', sel);
		set('g', grp);
		set('v', view === 'list' ? 'list' : '');
		replaceState(u, {});
	}
	async function pick(key: string | null, scroll = true) {
		sel = sel === key ? null : key;
		kind = '';
		keep();
		await loadFeed();
		if (sel && scroll) {
			await tick();
			panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}
	}
	onMount(() => {
		load();
		loadFeed();
	});
	// an entry written or changed anywhere: the map and the open feed are read again
	let seen = journalVersion.n;
	$effect(() => {
		if (journalVersion.n !== seen) ((seen = journalVersion.n), load(), loadFeed());
	});

	const groups = $derived(
		Object.keys(GROUP_LABEL)
			.map((g) => ({ g, n: (all ?? []).filter((t) => t.grp === g).length, color: (all ?? []).find((t) => t.grp === g && t.system)?.color ?? null }))
			.filter((x) => x.n)
	);
	const shown = $derived((all ?? []).filter((t) => !grp || t.grp === grp));
	const words = $derived((whole ? shown : shown.slice(0, CAP)).map((t) => ({ key: t.key, text: t.name, weight: t.n, color: t.color })));
	const top = $derived(Math.max(1, ...shown.map((t) => t.n)));
	const label = (g: string) => tx(...(GROUP_LABEL[g] ?? [g, g]));

	const items = $derived((feed?.items ?? []).filter((x) => !kind || x.type === kind));
	const count = (k: string) => (feed?.items ?? []).filter((x) => x.type === k).length;
	const days = $derived.by(() => {
		const out: { day: string; items: FeedItem[] }[] = [];
		for (const x of items) {
			if (out.at(-1)?.day !== x.date) out.push({ day: x.date, items: [] });
			out.at(-1)!.items.push(x);
		}
		return out;
	});
	const dayLabel = (d: string) => new Intl.DateTimeFormat(loc(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
	const OBJECT: Record<string, [string, string]> = { security: ['Бумага', 'Security'], sector: ['Сектор', 'Sector'], portfolio: ['Портфель', 'Portfolio'], strategy: ['Стратегия', 'Strategy'], model: ['Квартальная модель', 'Quarterly model'] };
	const STATUS: Record<string, [string, string]> = { open: ['открыта', 'open'], closed: ['закрыта', 'closed'], cancelled: ['отменена', 'cancelled'] };
</script>

<svelte:head><title>{tx('Теги', 'Tags')}</title></svelte:head>

<TopBar title={tx('Теги', 'Tags')} help="tags.screen" back={{ href: '/more', label: tx('Ещё', 'More') }} />

{#if failed}
	<p class="muted">{tx('Не загрузилось. Открой экран ещё раз.', 'It did not load. Open the screen again.')}</p>
{:else if !all}
	<p class="muted">…</p>
{:else if !all.length}
	<p class="muted empty">{tx('Тегов пока нет. Они появляются сами, когда запись дневника связана с бумагой или портфелем, и когда ты ставишь свой тег в записи или гипотезе.', 'No tags yet. They appear when a diary entry is linked to a security or a portfolio, and when you put a tag of your own on an entry or a hypothesis.')} <a href="/journal">{tx('Дневник', 'Diary')}</a></p>
{:else}
	<div class="tools">
		<div class="chips" role="group" aria-label={tx('Группа тегов', 'Group of tags')}>
			<button class:on={!grp} aria-pressed={!grp} onclick={() => ((grp = ''), (whole = false), keep())}>{tx('Все', 'All')} <small>{all.length}</small></button>
			{#each groups as x (x.g)}
				<button class:on={grp === x.g} aria-pressed={grp === x.g} onclick={() => ((grp = grp === x.g ? '' : x.g), (whole = false), keep())}>
					{#if x.color}<i style:background={x.color}></i>{:else}<i class="mix"></i>{/if}{label(x.g)} <small>{x.n}</small>
				</button>
			{/each}
		</div>
		<div class="seg" role="radiogroup" aria-label={tx('Вид', 'View')}>
			<button role="radio" aria-checked={view === 'cloud'} class:on={view === 'cloud'} onclick={() => ((view = 'cloud'), keep())}>{tx('Карта', 'Map')}</button>
			<button role="radio" aria-checked={view === 'list'} class:on={view === 'list'} onclick={() => ((view = 'list'), keep())}>{tx('Список', 'List')}</button>
		</div>
	</div>

	<section class="card map">
		{#if view === 'cloud'}
			<WordCloud {words} selected={sel} onpick={(k) => pick(k)} label={tx('Карта тегов', 'Map of tags')} />
			{#if shown.length > CAP}
				<button class="more" onclick={() => (whole = !whole)}>{whole ? tx('Только частые', 'Frequent only') : `${tx('Показать все', 'Show all')} · ${shown.length}`}</button>
			{/if}
		{:else}
			<ul class="list">
				{#each shown as t (t.key)}
					<li>
						<button class:on={sel === t.key} aria-pressed={sel === t.key} onclick={() => pick(t.key)}>
							<i style:background={t.color}></i>
							<span class="nm">{t.name}</span>
							<span class="bar" aria-hidden="true"><b style:width="{(t.n / top) * 100}%" style:background={t.color}></b></span>
							<span class="num">{t.n}</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if sel && feed}
		<section class="feed" bind:this={panel}>
			<header>
				<h2><span class="tag" style:--c={feed.tag.color}>{feed.tag.name}</span></h2>
				<p class="muted">{label(feed.tag.grp)}{#if feed.tag.entries}{' · '}{tx('записей', 'entries')} {feed.tag.entries}{/if}{#if feed.tag.hypotheses}{' · '}{tx('гипотез', 'hypotheses')} {feed.tag.hypotheses}{/if}</p>
				<button class="icon" aria-label={tx('Закрыть', 'Close')} onclick={() => pick(null, false)}><X size={18} /></button>
			</header>

			{#each feed.objects as o (o.href)}
				<div class="obj">
					<a class="go" href={o.href}>
						<span class="type">{tx(...OBJECT[o.type])}</span>
						<b>{o.label}</b>
						{#if o.sub}<span class="sub">{o.sub}</span>{/if}
					</a>
					{#if o.type === 'security'}<TvLink exchange={o.exchange} symbol={o.label} />{/if}
					<a class="arrow" href={o.href} tabindex="-1" aria-hidden="true"><ChevronRight size={18} /></a>
				</div>
			{/each}

			{#if count('entry') && count('hypothesis')}
				<div class="seg kinds" role="radiogroup" aria-label={tx('Что показать', 'What to show')}>
					<button role="radio" aria-checked={kind === ''} class:on={kind === ''} onclick={() => (kind = '')}>{tx('Всё', 'All')} · {feed.items.length}</button>
					<button role="radio" aria-checked={kind === 'entry'} class:on={kind === 'entry'} onclick={() => (kind = 'entry')}>{tx('Записи', 'Entries')} · {count('entry')}</button>
					<button role="radio" aria-checked={kind === 'hypothesis'} class:on={kind === 'hypothesis'} onclick={() => (kind = 'hypothesis')}>{tx('Гипотезы', 'Hypotheses')} · {count('hypothesis')}</button>
				</div>
			{/if}

			{#if !feed.items.length}
				<p class="muted">{tx('К этому тегу сейчас ничего не привязано.', 'Nothing is tied to this tag now.')}</p>
			{/if}
			{#each days as d (d.day)}
				<h3 class="day">{dayLabel(d.day)}</h3>
				{#each d.items as x (x.type === 'entry' ? `e${x.entry.id}` : `h${x.h.id}`)}
					{#if x.type === 'entry'}
						<div class="item">
							<span class="type">{tx('Запись дневника', 'Diary entry')}</span>
							<Entry e={x.entry as unknown as EntryData} onchange={() => (load(), loadFeed())} />
						</div>
					{:else}
						<div class="item hyp">
							<span class="type">{tx('Гипотеза', 'Hypothesis')} · {tx(...(STATUS[x.h.status] ?? [x.h.status, x.h.status]))}</span>
							<span class="line">
								<a class="go" href="/?open={x.h.id}">
									<b>{x.h.symbol}</b>
									<span class={x.h.direction === 'long' ? 'up' : 'down'}>{x.h.direction === 'long' ? tx('▲ рост', '▲ up') : tx('▼ падение', '▼ down')}</span>
									{#if x.h.excessPct !== null}<span class="ex {x.h.excessPct >= 0 ? 'up' : 'down'}">{x.h.excessPct >= 0 ? '+' : '−'}{Math.abs(x.h.excessPct).toFixed(1)}% {tx('к индексу', 'vs the index')}</span>{/if}
								</a>
								<TvLink exchange={x.h.exchangeCode} symbol={x.h.symbol} />
								<a class="arrow" href="/?open={x.h.id}" tabindex="-1" aria-hidden="true"><ChevronRight size={18} /></a>
							</span>
							{#if x.h.title || x.h.source}<span class="sub">{[x.h.source, x.h.title].filter(Boolean).join(' · ')}</span>{/if}
							{#if x.h.horizonDate}<span class="sub">{tx('срок до', 'until')} {dayLabel(x.h.horizonDate)}</span>{/if}
						</div>
					{/if}
				{/each}
			{/each}
		</section>
	{/if}
{/if}

<style>
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
		margin-bottom: var(--s3);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		min-width: 0;
	}
	.chips button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		font-size: 13px;
		cursor: pointer;
	}
	.chips button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.chips i,
	.list i {
		flex: none;
		width: 9px;
		height: 9px;
		border-radius: 50%;
	}
	/* «мои теги» have a colour each: the dot shows a few of them */
	.chips i.mix {
		background: conic-gradient(#9333ea, #db2777, #ea580c, #65a30d, #0891b2, #9333ea);
	}
	.chips small {
		opacity: 0.65;
	}
	.seg {
		display: inline-grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: 2px;
		padding: 2px;
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.seg button {
		min-height: 32px;
		padding: 0 14px;
		border: none;
		border-radius: 10px;
		background: none;
		font-size: 13px;
		white-space: nowrap;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		font-weight: 700;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
	}
	.card {
		margin-bottom: var(--s4);
		padding: var(--s4);
		border-radius: var(--r3);
		background: var(--surface);
	}
	.map {
		max-width: 860px;
	}
	.more {
		display: block;
		margin: var(--s3) auto 0;
		padding: 0 12px;
		min-height: 32px;
		border: none;
		background: none;
		color: var(--muted);
		font-size: 13px;
		text-decoration: underline;
		cursor: pointer;
	}
	.list {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.list button {
		display: grid;
		grid-template-columns: 9px minmax(0, 1.1fr) minmax(40px, 1fr) auto;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 38px;
		padding: 0 8px;
		border: none;
		border-radius: var(--r1);
		background: none;
		text-align: start;
		cursor: pointer;
	}
	.list button.on {
		background: var(--surface-2);
		font-weight: 700;
	}
	.nm {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.bar {
		height: 6px;
		border-radius: 3px;
		background: var(--surface-2);
	}
	.bar b {
		display: block;
		height: 100%;
		min-width: 3px;
		border-radius: 3px;
	}
	.num {
		font-variant-numeric: tabular-nums;
		color: var(--muted);
	}
	.feed {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		max-width: 720px;
		scroll-margin-top: 64px;
	}
	.feed > header {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 2px var(--s2);
	}
	.feed h2 {
		margin: 0;
		font-size: var(--fs-l);
	}
	.feed > header p {
		grid-column: 1;
		margin: 0;
		font-size: 13px;
	}
	.feed > header .icon {
		grid-column: 2;
		grid-row: 1 / 3;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		border: none;
		border-radius: 50%;
		background: var(--surface-2);
		cursor: pointer;
	}
	.tag {
		display: inline-block;
		padding: 2px 12px;
		border-radius: var(--r-pill);
		background: color-mix(in oklab, var(--c) 16%, transparent);
		box-shadow: inset 0 0 0 1.5px var(--c);
		color: color-mix(in oklab, var(--c) 80%, var(--text));
	}
	.type {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.obj,
	.hyp {
		border-radius: var(--r2);
		background: var(--surface);
	}
	.go {
		color: inherit;
		text-decoration: none;
	}
	.arrow {
		display: inline-flex;
		color: var(--muted);
	}
	.obj {
		display: flex;
		align-items: center;
		gap: var(--s3);
		padding: var(--s3) var(--s4);
		box-shadow: inset 3px 0 0 var(--accent);
	}
	.obj .go {
		flex: 1;
		display: grid;
		min-width: 0;
	}
	.obj b {
		font-size: var(--fs-m);
	}
	.sub {
		font-size: 13px;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.kinds {
		align-self: start;
	}
	.day {
		margin: var(--s3) 0 0;
		font-size: 13px;
		font-weight: 600;
		color: var(--muted);
	}
	.item {
		display: grid;
		gap: 4px;
		min-width: 0;
	}
	.hyp {
		padding: var(--s3) var(--s4);
	}
	.hyp .line {
		display: flex;
		align-items: center;
		gap: var(--s3);
	}
	.hyp .go {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 10px;
		min-width: 0;
	}
	.hyp .go b {
		font-size: var(--fs-m);
	}
	.ex {
		font-size: 13px;
	}
	.up {
		color: var(--up);
	}
	.down {
		color: var(--down);
	}
	.empty a {
		color: inherit;
	}
</style>
