<script lang="ts">
	import ScoreDot from '#lib/ScoreDot.svelte';
	import Marks from '#lib/Marks.svelte';
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import Search from '@lucide/svelte/icons/search';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import SetMenu from '#lib/SetMenu.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Check from '@lucide/svelte/icons/check';
	import { openComposer } from '#lib/journal/screen.svelte.js';
	import Flag from '@lucide/svelte/icons/flag';
	import IconButton from '#lib/IconButton.svelte';
	import TrendMark from '#lib/TrendMark.svelte';
	import TrendWatchPick from '#lib/TrendWatchPick.svelte';
	import TrendingUp from '@lucide/svelte/icons/trending-up';
	import { ACT } from '#lib/actions.js';
	import { FLAGS, flagColorName, flagHex } from '#lib/flags.js';
	import StarToggle from '#lib/StarToggle.svelte';
	import { createList, deleteList, nameFlag, openListPicker, picked, renameList, setInList, setPicked, adoptPicked } from '#lib/picked.svelte.js';
	import { showToast } from '#lib/toast.svelte.js';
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
		// the page's answer is the store's too: the lists and the picked ids are the same everywhere
		if (r) adoptPicked(r);
		void scroll.restore();
	}
	onMount(load);
	// a star or a list changed anywhere (a menu, the list picker): what left goes at once, what came is read
	let seen = picked.version;
	$effect(() => {
		if (picked.version === seen) return;
		seen = picked.version;
		untrack(() => {
			if (!items) return;
			// what left goes at once; the rest is read again — a flag raised brings its day and «с флажка»
			items = items.filter((x) => picked.ids.has(x.id));
			void load();
		});
	});
	/** «1 бумага», «2 бумаги», «5 бумаг» */
	const papers = (n: number) => tx(`${n} ${n % 10 === 1 && n % 100 !== 11 ? 'бумага' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'бумаги' : 'бумаг'}`, `${n} ${n === 1 ? 'security' : 'securities'}`);

	/**
	 * Lists (owner 3.12.2026: «отмеченные можно организовывать по спискам, давать спискам имена, добавлять и убирать;
	 * из списка легче создать гипотезу; весь список — в запись дневника») and a choice of several («выбрать несколько
	 * акций и добавить их сразу все в запись дневника, в гипотезу и т. д.»).
	 */
	/**
	 * Flags (owner 4.12.2026: «флажки — это списки по цветам… так я смогу визуально видеть состояние акции — готова
	 * ли она к покупке»): the star's colour narrows the screen like a list does; a colour's meaning is named here.
	 */
	let flag = $state('');
	const flagLabel = (f: string) => picked.flagNames[f] ?? tx(`${flagColorName(f, false)} флажок`, `the ${flagColorName(f, true)} flag`);
	const flagCounts = $derived(Object.fromEntries(FLAGS.map((f) => [f, (items ?? []).filter((x) => picked.flags[x.id] === f).length])) as Record<string, number>);
	let flagNaming = $state(false);
	let flagMeaning = $state('');
	async function saveFlagName() {
		if (await nameFlag(flag, flagMeaning)) flagNaming = false;
		else showToast(tx('Не сохранилось', 'Not saved'));
	}
	let listId = $state(0);
	const curList = $derived(picked.lists.find((l) => l.id === listId) ?? null);
	let naming = $state<'new' | 'rename' | null>(null);
	let listName = $state('');
	async function saveList() {
		const name = listName.trim();
		if (!name) return;
		const e = naming === 'rename' && curList ? await renameList(curList.id, name) : await createList(name, selecting ? sel : []);
		if (e) return showToast(e);
		if (naming === 'new') ((listId = picked.lists.find((l) => l.name.toLocaleLowerCase() === name.toLocaleLowerCase())?.id ?? 0), keep(), endSelect());
		naming = null;
		listName = '';
	}
	async function dropList() {
		if (!curList || !confirm(tx(`Удалить список «${curList.name}»? Бумаги останутся в отмеченных.`, `Delete the list «${curList.name}»? Its securities stay picked.`))) return;
		const e = await deleteList(curList.id);
		if (e) return showToast(e);
		listId = 0;
		keep();
	}
	let selecting = $state(false);
	let sel = $state<number[]>([]);
	const toggleSel = (id: number) => (sel = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
	function endSelect() {
		selecting = false;
		sel = [];
	}
	function writeAbout(list: SetItem[]) {
		if (!list.length) return;
		openComposer({ links: list.map((x) => ({ type: 'security', id: String(x.id), label: x.symbol })) });
		endSelect();
	}
	/**
	 * a hypothesis is about one security, but the form is filled once: several securities go into it together and
	 * each gets its own hypothesis, all in one group named after the list (3.12.2026: «один раз и для всех»)
	 */
	function hypotheses(list: SetItem[], group = '') {
		if (!list.length) return;
		const ids = list.map((x) => x.id);
		void goto(ids.length === 1 ? `/new?security=${ids[0]}` : `/new?securities=${ids.join(',')}${group ? `&gname=${encodeURIComponent(group)}` : ''}`);
	}
	/** «Что если?» among these alone: a new working set of «Наборы и графики», on its map of ties (4.12.2026) */
	function whatIf(list: SetItem[]) {
		if (list.length < 2) return;
		void goto(`/charts/work?ids=${list.slice(0, 30).map((x) => x.id).join(',')}&view=map`);
	}
	/** the same set on its chart */
	function toChart(list: SetItem[]) {
		if (list.length) void goto(`/charts/work?ids=${list.slice(0, 30).map((x) => x.id).join(',')}&view=chart`);
	}
	async function offList(list: SetItem[]) {
		if (!curList || !list.length) return;
		const e = await setInList(curList.id, list.map((x) => x.id), false);
		if (e) return showToast(e);
		endSelect();
	}
	async function unpickMany(list: SetItem[]) {
		if (!list.length || !confirm(tx(`Снять отметки: ${papers(list.length)}? Они уйдут и из списков.`, `Unpick ${papers(list.length)}? They leave their lists too.`))) return;
		for (const x of list) await setPicked(x.id, false, '');
		endSelect();
	}
	/**
	 * Finding one's way in a long list (owner 3.12.2026: «список помеченных стал слишком большим — фильтровать по
	 * типам, по стратегиям — дерево „стратегия → акции“, по бирже — если куплены, по гипотезе; выбранные можно быстро
	 * найти»): a search by ticker or name, the kind of the security, and a grouping into a tree — by strategy, by the
	 * portfolio that holds it, by exchange, by the groups of its hypotheses. A security bought for two strategies
	 * stands under both. The comparison and the map below take the same narrowed list.
	 */
	type By = '' | 'flag' | 'list' | 'strategy' | 'portfolio' | 'exchange' | 'hyp';
	let q = $state('');
	let kind = $state('');
	let by = $state<By>('');
	let shut = $state<string[]>([]);
	onMount(() => {
		try {
			const v = JSON.parse(localStorage.getItem('shortlist-view') ?? '{}');
			if (typeof v.kind === 'string') kind = v.kind;
			if (['', 'flag', 'list', 'strategy', 'portfolio', 'exchange', 'hyp'].includes(v.by)) by = v.by;
			if (typeof v.flag === 'string') flag = v.flag;
			if (Number.isInteger(v.list)) listId = v.list;
		} catch {
			/* private mode */
		}
	});
	function keep() {
		shut = [];
		try {
			localStorage.setItem('shortlist-view', JSON.stringify({ kind, by, list: listId, flag }));
		} catch {
			/* private mode */
		}
	}
	const KIND: Record<string, [string, string]> = { stock: ['Акции', 'Stocks'], etf: ['ETF', 'ETF'], country: ['Страны и регионы', 'Countries and regions'], index: ['Индексы', 'Indices'] };
	const kinds = $derived(Object.keys(KIND).map((k) => ({ k, n: (items ?? []).filter((x) => x.facets?.kind === k).length })).filter((x) => x.n));
	const found = $derived.by(() => {
		const words = q.trim().toLowerCase();
		const k = kinds.some((x) => x.k === kind) ? kind : '';
		return (items ?? []).filter((x) => (!curList || curList.ids.includes(x.id)) && (!flag || (flag === 'none' ? !picked.flags[x.id] : picked.flags[x.id] === flag)) && (!k || x.facets?.kind === k) && (!words || x.symbol.toLowerCase().includes(words) || x.name.toLowerCase().includes(words)));
	});
	const chosen = $derived(found.filter((x) => sel.includes(x.id)));
	const allChosen = $derived(found.length > 0 && chosen.length === found.length);
	const REST: Record<string, [string, string]> = { flag: ['Без флажка', 'No flag'], list: ['Вне списков', 'On no list'], strategy: ['Без стратегии', 'No strategy'], portfolio: ['Не куплено', 'Not held'], hyp: ['Без открытых гипотез', 'No open hypotheses'] };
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
			if (by === 'flag') {
				const f = picked.flags[it.id];
				if (!f) put('~', tx(...REST.flag), it, true);
				else put(f, flagLabel(f), it);
				continue;
			}
			if (by === 'list') {
				const mine = picked.lists.filter((l) => l.ids.includes(it.id));
				if (!mine.length) put('~', tx(...REST.list), it, true);
				else for (const l of mine) put(String(l.id), l.name, it);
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
				<li data-notes-host class:picked={selecting && sel.includes(it.id)}>
					{#if selecting}<button class="cb" role="checkbox" aria-checked={sel.includes(it.id)} aria-label="{tx('Выбрать', 'Choose')} {it.symbol}" onclick={() => toggleSel(it.id)}>{#if sel.includes(it.id)}<Check size={16} />{/if}</button>{/if}
					<a class="row" href="/security/{it.id}" onclick={(e) => selecting && (e.preventDefault(), toggleSel(it.id))}>
						<span class="who"><b>{it.symbol}</b><ScoreDot id={it.id} /><Marks id={it.id} not={['flag']} /><TrendMark trend={it.trend} /> <span class="muted small">{it.name}</span><span class="muted small block">{it.sector ? sectorName(it.sector, tx) : ''}{it.origin ? ` · ${it.origin}` : ''}</span></span>
						<span class="vals"><b>{price(it)}</b><span class="small" class:up={(it.dayPct ?? 0) > 0} class:down={(it.dayPct ?? 0) < 0}>{pct(it.dayPct)}</span>{#if it.flag && it.sinceFlagPct !== null && it.sinceFlagPct !== undefined}<span class="small muted" title={tx('С того дня, как поднят флажок', 'Since the day the flag was raised')}>{tx('с флажка', 'since the flag')} {pct(it.sinceFlagPct)}</span>{/if}</span>
					</a>
					{#if !selecting}<span class="side"><SecurityMenu id={it.id} symbol={it.symbol} exchange={it.exchange} /><TvLink exchange={it.exchange} symbol={it.symbol} /><StarToggle id={it.id} symbol={it.symbol} /></span>{/if}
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
					<option value="flag">{tx('по флажкам', 'by flags')}</option>
					<option value="list">{tx('по моим спискам', 'by my lists')}</option>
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
			{#if Object.keys(picked.flags).length}
				<div class="chips flags" role="group" aria-label={tx('Флажки', 'Flags')}>
					<span class="lbl">{tx('Флажки', 'Flags')} <HelpIcon topicKey="shortlist.flags" label={tx('флажки', 'flags')} /></span>
					<button class:on={!flag} aria-pressed={!flag} onclick={() => ((flag = ''), (flagNaming = false), keep())}>{tx('Все', 'All')}</button>
					{#each FLAGS.filter((f) => flagCounts[f]) as f (f)}
						<button class:on={flag === f} aria-pressed={flag === f} title={flagLabel(f)} onclick={() => ((flag = flag === f ? '' : f), (flagNaming = false), keep())}><span style:color={flagHex(f)}><Flag size={14} fill="currentColor" /></span>{#if picked.flagNames[f]}{picked.flagNames[f]}{/if} <small>{flagCounts[f]}</small>{#if picked.trendWatch[`flag:${f}`]}<TrendingUp size={13} />{/if}</button>
					{/each}
					<button class:on={flag === 'none'} aria-pressed={flag === 'none'} onclick={() => ((flag = flag === 'none' ? '' : 'none'), keep())}>{tx('без флажка', 'no flag')}</button>
				</div>
				{#if flag && flag !== 'none'}
					{#if flagNaming}
						<form class="namer" onsubmit={(e) => (e.preventDefault(), saveFlagName())}>
							<!-- svelte-ignore a11y_autofocus -->
							<input bind:value={flagMeaning} maxlength="40" autofocus placeholder={tx('Что значит этот флажок: «ждёт SMA200»', 'What this flag means: «waits for SMA200»')} aria-label={tx('Что значит этот флажок', 'What this flag means')} />
							<button class="primary">{tx('Сохранить', 'Save')}</button>
							<button type="button" class="ghost" onclick={() => (flagNaming = false)}>{tx('Отмена', 'Cancel')}</button>
						</form>
					{:else}
						<div class="tools"><span class="muted small">{flagLabel(flag)}</span><IconButton icon={ACT.edit} label={tx('Что значит этот флажок — назвать', 'What this flag means — name it')} onclick={() => ((flagMeaning = picked.flagNames[flag] ?? ''), (flagNaming = true))} /></div>
						<TrendWatchPick target="flag:{flag}" />
					{/if}
				{/if}
			{/if}
			<div class="chips lists" role="group" aria-label={tx('Мои списки', 'My lists')}>
				<span class="lbl">{tx('Списки', 'Lists')} <HelpIcon topicKey="shortlist.lists" label={tx('списки отмеченных', 'lists of the picked')} /></span>
				{#if picked.lists.length}<button class:on={!curList} aria-pressed={!curList} onclick={() => ((listId = 0), keep())}>{tx('Все', 'All')} <small>{items.length}</small></button>{/if}
				{#each picked.lists as l (l.id)}
					<button class:on={listId === l.id} aria-pressed={listId === l.id} onclick={() => ((listId = listId === l.id ? 0 : l.id), keep())}>{l.name} <small>{l.ids.length}</small>{#if picked.trendWatch[`list:${l.id}`]}<TrendingUp size={13} />{/if}</button>
				{/each}
				<button class="dashed" onclick={() => ((naming = 'new'), (listName = ''))}><Plus size={14} /> {tx('Список', 'List')}</button>
				<button class="sel" class:on={selecting} aria-pressed={selecting} onclick={() => (selecting ? endSelect() : (selecting = true))}><ListChecks size={15} /> {selecting ? tx('Готово', 'Done') : tx('Выбрать', 'Choose')}</button>
			</div>
			{#if naming}
				<form class="namer" onsubmit={(e) => (e.preventDefault(), saveList())}>
					<!-- svelte-ignore a11y_autofocus -->
					<input bind:value={listName} maxlength="60" autofocus placeholder={naming === 'rename' ? tx('Новое название списка', 'The list\'s new name') : tx('Название списка: «Чипы для ИИ»', 'The list\'s name: «AI chips»')} aria-label={tx('Название списка', 'The list\'s name')} />
					<button class="primary" disabled={!listName.trim()}>{naming === 'rename' ? tx('Переименовать', 'Rename') : selecting && sel.length ? tx(`Создать и добавить ${sel.length}`, `Create and add ${sel.length}`) : tx('Создать', 'Create')}</button>
					<button type="button" class="ghost" onclick={() => (naming = null)}>{tx('Отмена', 'Cancel')}</button>
				</form>
			{/if}
			{#if curList && !selecting}
				<div class="tools" role="toolbar" aria-label="{tx('Список', 'List')} «{curList.name}»">
					<IconButton framed icon={ACT.write} disabled={!found.length} label={tx('Запись в дневник о списке', 'A diary entry about the list')} onclick={() => writeAbout(found)} />
					<IconButton framed icon={ACT.hypothesis} disabled={!found.length} label={tx('Гипотезы по списку — одной формой', 'Hypotheses by the list — in one form')} onclick={() => hypotheses(found, curList!.name)} />
					<IconButton framed icon={ACT.whatIf} disabled={found.length < 2} label={tx('Что если? — карта связей списка', 'What if? — the list\'s map of ties')} onclick={() => whatIf(found)} />
					<IconButton framed icon={ACT.chart} disabled={!found.length} label={tx('Список на графике', 'The list on the chart')} onclick={() => toChart(found)} />
					<span class="gap"></span>
					<IconButton framed icon={ACT.edit} label={tx('Переименовать список', 'Rename the list')} onclick={() => ((naming = 'rename'), (listName = curList!.name))} />
					<IconButton framed icon={ACT.delete} tone="danger" label={tx('Удалить список', 'Delete the list')} onclick={dropList} />
				</div>
				<TrendWatchPick target="list:{curList.id}" />
				{#if !curList.ids.length}<p class="muted none">{tx('Список пуст. Добавить бумагу: подержи палец на ★ или открой «⋯» → «В список…»; несколько сразу — кнопкой «Выбрать».', 'The list is empty. To add a security: hold a finger on ★ or open «⋯» → «To a list…»; several at once — with «Choose».')}</p>{/if}
			{/if}
			{#if selecting}
				<div class="tools bulk" role="toolbar" aria-label={tx('Действия с выбранными', 'Actions on the chosen')}>
					<p class="head"><b class="count">{tx('Выбрано', 'Chosen')}: {chosen.length}</b><button class="all" onclick={() => (sel = allChosen ? [] : found.map((x) => x.id))}>{allChosen ? tx('Снять выбор', 'Choose none') : tx('Выбрать все', 'Choose all')}</button></p>
					<IconButton framed icon={ACT.write} disabled={!chosen.length} label={tx('Запись дневника обо всех выбранных', 'A diary entry about all the chosen')} onclick={() => writeAbout(chosen)} />
					<IconButton framed icon={ACT.hypothesis} disabled={!chosen.length} label={tx('Гипотезы: одна форма — гипотеза для каждой выбранной', 'Hypotheses: one form — a hypothesis for each of the chosen')} onclick={() => hypotheses(chosen, curList?.name ?? '')} />
					<IconButton framed icon={ACT.whatIf} disabled={chosen.length < 2} label={tx('Что если? — карта связей только между выбранными', 'What if? — a map of ties among the chosen alone')} onclick={() => whatIf(chosen)} />
					<IconButton framed icon={ACT.chart} disabled={!chosen.length} label={tx('Выбранные — линиями на одном графике', 'The chosen as lines on one chart')} onclick={() => toChart(chosen)} />
					<IconButton framed icon={ACT.toList} disabled={!chosen.length} label={tx('В список…', 'To a list…')} onclick={() => openListPicker(chosen.map((x) => x.id), papers(chosen.length))} />
					{#if curList}<IconButton framed icon={ACT.offList} disabled={!chosen.length} label={tx('Убрать из этого списка', 'Take off this list')} onclick={() => offList(chosen)} />{/if}
					<span class="gap"></span>
					<IconButton framed icon={ACT.unpick} tone="danger" disabled={!chosen.length} label={tx('Снять отметки с выбранных', 'Unpick the chosen')} onclick={() => unpickMany(chosen)} />
				</div>
			{/if}
		</div>
		{#if !found.length}
			{#if !(curList && !curList.ids.length)}<p class="muted none">{tx('Ничего не нашлось.', 'Nothing found.')}</p>{/if}
		{:else if groups}
			{#each groups as g (g.key)}
				{@const open = !shut.includes(g.key)}
				<!-- owner 4.12.2026: «над группами — три точки: операции для всего содержания группы» -->
				<div class="ghrow" class:rest={g.rest}>
					<button class="gh" class:rest={g.rest} aria-expanded={open} onclick={() => toggle(g.key)}>
						<ChevronDown size={16} /><span>{g.name}</span><small>{g.items.length}</small>
					</button>
					<SetMenu label={g.name} items={g.items} unpick />
				</div>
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
	/* my lists: the chips narrow the screen to one list; «+ Список» makes a new one; «Выбрать» starts a choice of several */
	.lists {
		align-items: center;
		padding-top: var(--s2);
		border-top: 1px solid var(--line);
	}
	.lbl {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.chips button.dashed {
		border-style: dashed;
		color: var(--muted);
	}
	.chips button.sel {
		margin-inline-start: auto;
		border-color: var(--accent);
		color: var(--accent);
	}
	.chips button.sel.on {
		background: var(--accent);
		color: var(--accent-text);
	}
	.namer {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.namer input {
		flex: 1;
		min-width: 180px;
		min-height: 38px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
		font-size: 16px;
	}
	.namer button {
		min-height: 38px;
		padding: 0 14px;
		border-radius: var(--r2);
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.primary {
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 600;
	}
	.primary:disabled {
		opacity: 0.5;
	}
	.ghost {
		border: 1px solid var(--line);
		background: none;
		color: var(--text);
	}
	/* what can be done with the list shown, or with the securities chosen: one row of icon + label buttons */
	.tools {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.tools button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
		color: var(--text);
		font-size: 13px;
		cursor: pointer;
	}
	.tools button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.tools .gap {
		flex: 1;
	}
	.bulk {
		position: sticky;
		top: 6px;
		z-index: 5;
		padding: var(--s2);
		border: 1px solid var(--accent);
		border-radius: var(--r2);
		background: var(--surface);
		box-shadow: 0 4px 14px rgb(0 0 0 / 0.12);
	}
	.bulk .head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
		width: 100%;
		box-sizing: border-box;
		/* stuck to the top, this line stands beside the app's menu button (fixed in the corner); the icons go under it */
		min-height: 38px;
		padding-inline-end: 44px;
		margin: 0;
		font-size: var(--fs-s);
	}
	.bulk .all {
		min-height: 28px;
		border: none;
		background: none;
		color: var(--link);
		padding: 0 4px;
	}
	.cb {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 24px;
		height: 24px;
		padding: 0;
		border: 2px solid var(--line);
		border-radius: 6px;
		background: none;
		color: var(--accent-text);
		cursor: pointer;
	}
	.cb[aria-checked='true'] {
		border-color: var(--accent);
		background: var(--accent);
	}
	li.picked {
		background: color-mix(in srgb, var(--accent) 8%, transparent);
	}
	/* a branch of the tree: its name, how many stand under it; a tap folds it */
	.ghrow {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin-top: var(--s2);
		border-bottom: 2px solid var(--line);
	}
	.gh {
		display: flex;
		align-items: center;
		gap: 6px;
		flex: 1;
		min-width: 0;
		min-height: 38px;
		padding: 0;
		border: none;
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
		/* the owner's notes about the security unfold under the row, as wide as the row */
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		border-bottom: 1px solid var(--line);
	}
	.row {
		/* on a phone the row takes the line and its controls stand under it, at the end; on a wide screen — beside it */
		flex: 1 1 230px;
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
		margin-inline-start: auto;
		padding-bottom: 4px;
	}
	.flags {
		align-items: center;
		padding-top: var(--s2);
		border-top: 1px solid var(--line);
	}
	.flags button span {
		display: inline-grid;
	}
</style>
