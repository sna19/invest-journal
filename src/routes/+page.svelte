<script lang="ts">
	import ScoreDot from '#lib/ScoreDot.svelte';
	import Marks from '#lib/Marks.svelte';
	import NewsMoves from '#lib/NewsMoves.svelte';
	import SignalsBlock from '#lib/journal/SignalsBlock.svelte';
	import { loc, tl, tx } from '#lib/i18n.js';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import StickyNote from '@lucide/svelte/icons/sticky-note';
	import Flag from '@lucide/svelte/icons/flag';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Check from '@lucide/svelte/icons/check';
	import type { GroupStats, PeriodKey } from '#lib/groups.js';
	import Mark from '#lib/Mark.svelte';
	import TvLink from '#lib/TvLink.svelte';
	import SecurityMenu from '#lib/SecurityMenu.svelte';
	import { loadMarks, marks, signalMark } from '#lib/marks.svelte.js';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import TopBar from '#lib/TopBar.svelte';
	import Empty from '#lib/Empty.svelte';
	import Sheet from '#lib/Sheet.svelte';
	import HypothesisCard, { SIGNAL, shown, short, type Row } from '#lib/HypothesisCard.svelte';
	import Pct from '#lib/Pct.svelte';
	import Spark from '#lib/Spark.svelte';
	import HelpIcon from '#lib/HelpIcon.svelte';
	import { showToast } from '#lib/toast.svelte.js';
	import { nextPricesRun, noResultYet } from '#lib/hypothesis.js';

	/** Spec section 9 — the list of hypotheses with filters; gestures of section 13. */
	type Status = 'open' | 'closed' | 'all';
	type Mode = 'all' | 'sim' | 'real';
	type Market = 'all' | 'us' | 'il';
	const KEY = 'hypotheses-filter';

	let items = $state<Row[] | null>(null);
	let problem = $state<string | undefined>();
	let status = $state<Status>('open');
	let mode = $state<Mode>('all');
	let market = $state<Market>('all');
	let defaultOnly = $state(false);
	let openId = $state<number | null>(null);
	let noteFor = $state<Row | null>(null);
	let closeFor = $state<Row | null>(null);
	let noteText = $state('');
	let late = $state(false);
	let lastPricesAt = $state<string | null>(null);
	let reason = $state('');
	let closeError = $state<string | null>(null);

	// ── groups (30.11.2026): a strategy is a basket — folded and unfolded, with its common result
	interface Group extends GroupStats {
		id: number;
		name: string;
		note: string | null;
		auto: boolean;
		/** 3.12.2026: the group's period — its hypotheses enter at the start and end at the end */
		startDate: string | null;
		endDate: string | null;
		periodLocked: boolean;
	}
	interface Detail {
		asOf: string | null;
		periods: { key: PeriodKey; r: number; x: number }[];
		parts: { id: number; symbol: string; weight: number; x: number; part: number }[];
	}
	const FOLDED = 'hypothesis-groups-folded';
	const PERIOD: Record<PeriodKey, [string, string]> = { day: ['День', 'Day'], week: ['Неделя', 'Week'], month: ['Месяц', 'Month'], m3: ['3 мес.', '3 mo'], m6: ['6 мес.', '6 mo'], year: ['Год', 'Year'] };
	let groups = $state<Group[]>([]);
	let folded = $state<Record<number, boolean>>({});
	let details = $state<Record<number, Detail>>({});
	let selecting = $state(false);
	let picked = $state<Record<number, boolean>>({});
	/** the hypotheses being put into a group: the sheet with the groups is open */
	let moving = $state<number[] | null>(null);
	let newName = $state('');
	let groupError = $state<string | null>(null);
	let editing = $state<Group | null>(null);
	let editName = $state('');
	let editNote = $state('');
	// the period of a group: set when it is made, changed while it is still empty
	let newStart = $state('');
	let newEnd = $state('');
	let editStart = $state('');
	let editEnd = $state('');
	const dmy = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\s?г\.$/, '');
	const todayIso = new Date().toLocaleDateString('sv-SE');
	/** готовится — the start is ahead; идёт; закончилась */
	const phase = (g: { startDate: string | null; endDate: string | null }) => (!g.startDate || !g.endDate ? null : todayIso < g.startDate ? 'ahead' : todayIso > g.endDate ? 'over' : 'on');
	const PHASE: Record<string, [string, string]> = { ahead: ['готовится', 'in preparation'], on: ['идёт', 'running'], over: ['закончилась', 'ended'] };
	let sureDelete = $state(false);
	/** a mouse drags rows between groups; a finger has the swipes, so it moves them through «В группу…» */
	let mouse = $state(false);
	let dragIds = $state<number[] | null>(null);
	let over = $state<number | 'none' | null>(null);

	const pickedIds = $derived(Object.keys(picked).filter((k) => picked[Number(k)]).map(Number));
	const sections = $derived(
		groups
			.map((g) => ({ g, rows: (items ?? []).filter((r) => r.h.groupId === g.id) }))
			// a group shows with the members the filter leaves; an empty new one — so that it can be filled
			.filter((s) => s.rows.length > 0 || (s.g.n === 0 && status !== 'closed'))
	);
	const loose = $derived((items ?? []).filter((r) => !groups.some((g) => g.id === r.h.groupId)));

	async function loadDetail(id: number) {
		const j = await fetch(`/api/hypothesis-groups/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
		if (j) details[id] = j;
	}
	function fold(id: number) {
		folded[id] = !folded[id];
		try {
			localStorage.setItem(FOLDED, JSON.stringify(folded));
		} catch {
			/* ignore */
		}
		if (!folded[id]) loadDetail(id);
	}
	function foldAll(v: boolean) {
		for (const s of sections) folded[s.g.id] = v;
		try {
			localStorage.setItem(FOLDED, JSON.stringify(folded));
		} catch {
			/* ignore */
		}
		if (!v) for (const s of sections) loadDetail(s.g.id);
	}
	const send = (url: string, method: string, body: unknown) => fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

	async function moveTo(groupId: number | null, ids: number[]) {
		groupError = null;
		const r = await send('/api/hypothesis-groups/assign', 'POST', { groupId, hypothesisIds: ids });
		if (!r.ok) return (groupError = tl((await r.json().catch(() => ({}))).message) || tx('Не получилось', 'It did not work'));
		const g = groups.find((x) => x.id === groupId);
		showToast(g ? `${tx('В группе', 'In the group')} «${g.name}»: ${ids.length}` : tx('Убрано из группы', 'Taken out of the group'));
		doneMoving();
	}
	async function createGroup(ids: number[]) {
		groupError = null;
		const r = await send('/api/hypothesis-groups', 'POST', { name: newName, hypothesisIds: ids, startDate: newStart, endDate: newEnd });
		const j = await r.json().catch(() => ({}));
		if (!r.ok) return (groupError = tl(j.message) || tx('Не получилось', 'It did not work'));
		showToast(`${tx('Группа создана', 'Group created')}: ${newName.trim()}`);
		doneMoving();
	}
	function doneMoving() {
		moving = null;
		newName = '';
		newStart = newEnd = '';
		selecting = false;
		picked = {};
		details = {};
		load();
	}
	function edit(g: Group) {
		editing = g;
		editName = g.name;
		editNote = g.note ?? '';
		editStart = g.startDate ?? '';
		editEnd = g.endDate ?? '';
		sureDelete = false;
		groupError = null;
	}
	async function saveGroup() {
		if (!editing) return;
		const r = await send(`/api/hypothesis-groups/${editing.id}`, 'PATCH', { name: editName, note: editNote, ...(editing.periodLocked || editing.auto ? {} : { startDate: editStart, endDate: editEnd }) });
		if (!r.ok) return (groupError = tl((await r.json().catch(() => ({}))).message) || tx('Не получилось', 'It did not work'));
		editing = null;
		load();
	}
	async function removeGroup() {
		if (!editing) return;
		if (!sureDelete) return (sureDelete = true);
		await fetch(`/api/hypothesis-groups/${editing.id}`, { method: 'DELETE' });
		showToast(tx('Группа расформирована — гипотезы в общем списке', 'Group dissolved — the hypotheses are in the common list'));
		editing = null;
		load();
	}

	function dragStart(e: DragEvent, id: number) {
		// a drag is not a swipe
		start = null;
		swipe = null;
		const ids = selecting && picked[id] ? pickedIds : [id];
		e.dataTransfer?.setData('text/plain', ids.join(','));
		if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
		// after the event: Chrome drops a drag whose start changes the page (the «Без группы» zone appears)
		setTimeout(() => (dragIds = ids));
	}
	function dragOver(e: DragEvent, target: number | 'none') {
		if (!dragIds) return;
		e.preventDefault();
		over = target;
	}
	function drop(e: DragEvent, target: number | 'none') {
		e.preventDefault();
		const ids = dragIds;
		dragIds = null;
		over = null;
		if (ids?.length) moveTo(target === 'none' ? null : target, ids);
	}

	async function load() {
		const p = new URLSearchParams({ status, mode, market });
		if (defaultOnly) p.set('defaultHorizon', '1');
		try {
			const r = await fetch(`/api/hypotheses?${p}`);
			if (!r.ok) throw new Error();
			const j = await r.json();
			items = j.items;
			groups = j.groups ?? [];
			loadMarks(true);
			for (const g of groups) if (!folded[g.id] && !details[g.id]) loadDetail(g.id);
			late = j.late;
			lastPricesAt = j.lastPricesAt;
			problem = undefined;
		} catch {
			problem = tx('Нет связи с сервером.', 'No connection to the server.');
		}
	}

	function setFilter(f: () => void) {
		f();
		try {
			localStorage.setItem(KEY, JSON.stringify({ status, mode, market, defaultOnly }));
		} catch {
			/* ignore */
		}
		load();
	}

	// T-009: two weeks before a quarter — «the next quarter's candidates are ready»
	let upcoming = $state<{ key: string; days: number; ready: boolean } | null>(null);
	onMount(() => {
		fetch('/api/model/upcoming').then(async (r) => r.ok && (upcoming = await r.json())).catch(() => {});
		try {
			const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
			if (v) ({ status, mode, market, defaultOnly } = { status, mode, market, defaultOnly, ...v });
		} catch {
			/* ignore */
		}
		try {
			folded = JSON.parse(localStorage.getItem(FOLDED) ?? '{}') ?? {};
		} catch {
			/* ignore */
		}
		mouse = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
		const o = Number(page.url.searchParams.get('open'));
		if (o) {
			openId = o;
			replaceState('/', {});
		}
		load();
	});

	// a link from a source card may point to a hypothesis outside the current filter: fetch it on its own
	let single = $state<Row | null>(null);
	$effect(() => {
		const id = openId;
		if (id === null || !items || items.some((r) => r.h.id === id) || single?.h.id === id) return;
		fetch(`/api/hypotheses/${id}`)
			.then((r) => (r.ok ? r.json() : null))
			.then((j) => (single = j));
	});
	const opened = $derived(items?.find((r) => r.h.id === openId) ?? (single?.h.id === openId ? single : null));
	const filtered = $derived(status !== 'open' || mode !== 'all' || market !== 'all' || defaultOnly);

	function changed(h: Row['h']) {
		if (!items) return;
		if (h.status === 'cancelled') items = items.filter((r) => r.h.id !== h.id);
		else if (items.some((r) => r.h.id === h.id)) items = items.map((r) => (r.h.id === h.id ? { ...r, h: { ...r.h, ...h } } : r));
		else load();
	}

	async function closeEarlyNow() {
		if (!closeFor) return;
		closeError = null;
		const r = await fetch(`/api/hypotheses/${closeFor.h.id}/close`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ reason })
		});
		const j = await r.json().catch(() => ({}));
		if (!r.ok) return (closeError = tl(j.message) || tx('Не закрылась', 'Did not close'));
		showToast(`${closeFor.h.symbol} ${tx('закрыта досрочно: превышение', 'closed early: excess')} ${j.excessPct > 0 ? '+' : ''}${j.excessPct.toFixed(1)}%`);
		closeFor = null;
		reason = '';
		load();
	}

	async function saveNote() {
		if (!noteFor) return;
		const r = await fetch(`/api/hypotheses/${noteFor.h.id}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ note: noteText })
		});
		if (r.ok) changed(await r.json());
		noteFor = null;
	}

	// ── gestures (section 13): a row swiped right — a note; left — early close; the list pulled down — refresh
	let swipe = $state<{ id: number; dx: number } | null>(null);
	let start: { x: number; y: number; id: number; horizontal: boolean | null } | null = null;
	const THRESHOLD = 80;

	function down(e: PointerEvent, id: number) {
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		start = { x: e.clientX, y: e.clientY, id, horizontal: null };
	}
	function move(e: PointerEvent) {
		if (!start || selecting) return;
		const dx = e.clientX - start.x;
		const dy = e.clientY - start.y;
		if (start.horizontal === null && Math.hypot(dx, dy) > 10) start.horizontal = Math.abs(dx) > Math.abs(dy) * 1.5;
		if (start.horizontal) swipe = { id: start.id, dx: Math.max(-140, Math.min(140, dx)) };
	}
	function up() {
		const s = swipe;
		const id = start?.id;
		start = null;
		swipe = null;
		if (!s || id === undefined) return;
		const row = items?.find((r) => r.h.id === id);
		if (!row) return;
		if (s.dx > THRESHOLD) {
			noteFor = row;
			noteText = row.h.note ?? '';
		} else if (s.dx < -THRESHOLD && row.h.status === 'open') {
			closeFor = row;
			reason = '';
			closeError = null;
		}
	}
	function tap(id: number) {
		// a tap, not the end of a swipe
		if (swipe) return;
		if (selecting) picked[id] = !picked[id];
		else openId = id;
	}

	let pull = $state(0);
	let pullStart: number | null = null;
	let refreshing = $state(false);
	function touchStart(e: TouchEvent) {
		pullStart = window.scrollY <= 0 ? e.touches[0].clientY : null;
	}
	function touchMove(e: TouchEvent) {
		if (pullStart === null) return;
		pull = Math.max(0, Math.min(90, (e.touches[0].clientY - pullStart) / 2));
	}
	async function touchEnd() {
		if (pull > 60) {
			refreshing = true;
			await load();
			refreshing = false;
		}
		pull = 0;
		pullStart = null;
	}

	// T-007: the results are on a date, the next prices come on schedule
	const pricesAsOf = $derived(
		(items ?? [])
			.filter((r) => r.h.status === 'open' && r.h.lastDate)
			.map((r) => r.h.lastDate!)
			.sort()
			.at(-1) ?? null
	);
	const days = (d: string) => Math.round((Date.parse(d + 'T12:00:00') - Date.now()) / 86400000);
</script>

<svelte:head><title>{tx('Гипотезы', 'Hypotheses')} · {tx('Журнал гипотез', 'Hypothesis journal')}</title></svelte:head>
<svelte:window onpointermove={move} onpointerup={up} onpointercancel={up} />

{#snippet row(r: Row)}
	{@const h = r.h}
	{@const dx = swipe?.id === h.id ? swipe.dx : 0}
	<li class="swipe" class:picked={selecting && picked[h.id]}>
		<div class="behind left" class:armed={dx > THRESHOLD}><StickyNote size={20} /> {tx('Заметка', 'Note')}</div>
		<div class="behind right" class:armed={dx < -THRESHOLD}>{tx('Закрыть', 'Close')} <Flag size={20} /></div>
		<button
			class="row"
			style:transform={dx ? `translateX(${dx}px)` : undefined}
			onpointerdown={(e) => down(e, h.id)}
			onclick={() => tap(h.id)}
			draggable={mouse}
			ondragstart={(e) => dragStart(e, h.id)}
			ondragend={() => ((dragIds = null), (over = null))}
			aria-label="{h.symbol}: {selecting ? tx('выбрать', 'pick') : tx('открыть карточку', 'open the card')}"
			aria-pressed={selecting ? !!picked[h.id] : undefined}
		>
			<span class="top">
				{#if selecting}<span class="tick" class:on={picked[h.id]}>{#if picked[h.id]}<Check size={14} />{/if}</span>{/if}
				<b class="sym">{h.symbol}</b><ScoreDot id={h.securityId} /><Marks id={h.securityId} not={['group', 'system']} />
				<span class="dir {h.direction}">{h.direction === 'long' ? tx('▲ рост', '▲ up') : tx('▼ падение', '▼ down')}</span>
				<span class="grow"></span>
				{#if h.entryPrice === null}
					<span class="wait">{h.entryDate > todayIso ? `${tx('начнётся', 'starts')} ${dmy(h.entryDate)}` : tx('ожидает цену', 'awaits a price')}</span>
				{:else if noResultYet(h)}
					<span class="wait">{tx('результат', 'result')} {nextPricesRun().startsWith('сегодня') ? tx('сегодня', 'today') : tx('завтра', 'tomorrow')}</span>
				{:else}
					{#if !selecting}<Spark points={r.spark ?? null} />{/if}
					<b class="res"><Pct value={shown(h).x} /></b>
				{/if}
			</span>
			<span class="mid">{h.securityName}</span>
			<span class="bottom">
				<span class="src">{#if signalMark(h.signalType)}<Mark def={signalMark(h.signalType)!} size={15} />{' '}{:else}{tl(SIGNAL[h.signalType])} · {/if}{tl(r.sourceName)}{#if h.mode === 'real'}{' · '}<b>{tx('реальные', 'real')}</b>{/if}</span>
				<span class="when">
					{#if h.status === 'open'}
						{days(h.horizonDate) > 0 ? `${days(h.horizonDate)} ${tx('дн.', 'd')}` : tx('сегодня', 'today')}{#if h.horizonSource === 'default'}&nbsp;·&nbsp;{tx('по умолч.', 'default')}{/if}
					{:else}
						{h.outcome === 'hit' ? tx('сработала', 'came true') : tx('не сработала', 'failed')}{h.status === 'closed_early' ? `, ${tx('досрочно', 'early')}` : ''} · {short(h.exitDate ?? h.horizonDate)}
					{/if}
				</span>
			</span>
		</button>
		<span class="tvpos" style:transform={dx ? `translateX(${dx}px)` : undefined}>{#if !selecting}<SecurityMenu compact id={h.securityId} symbol={h.symbol} exchange={h.exchangeCode} />{/if}<TvLink exchange={h.exchangeCode} symbol={h.symbol} /></span>
	</li>
{/snippet}

<div class="pull" style:height="{refreshing ? 40 : pull}px" aria-hidden={!refreshing}>
	<span class:spin={refreshing} style:transform="rotate({pull * 4}deg)"><RefreshCw size={20} /></span>
</div>

<div ontouchstart={touchStart} ontouchmove={touchMove} ontouchend={touchEnd} role="presentation">
	<TopBar title={tx('Гипотезы', 'Hypotheses')} help="hypothesis.list" />
	<SignalsBlock />
	<NewsMoves />
	{#if upcoming?.ready}
		<a class="model-banner" href="/model">{tx(`Кандидаты квартальной модели на ${upcoming.key} готовы — до начала квартала ${upcoming.days} дн.`, `Quarterly model candidates for ${upcoming.key} are ready — ${upcoming.days} days to the quarter`)} →</a>
	{/if}

	<div class="filters">
		<div class="seg" role="radiogroup" aria-label={tx('Статус', 'Status')}>
			{#each [['open', tx('Открытые', 'Open')], ['closed', tx('Закрытые', 'Closed')], ['all', tx('Все', 'All')]] as [v, t] (v)}
				<button role="radio" aria-checked={status === v} class:on={status === v} onclick={() => setFilter(() => (status = v as Status))}>{t}</button>
			{/each}
		</div>
		<div class="chips">
			{#each [['all', tx('Любой режим', 'Any mode')], ['sim', tx('Симуляция', 'Simulation')], ['real', tx('Реальные', 'Real')]] as [v, t] (v)}
				<button aria-pressed={mode === v} class:on={mode === v} onclick={() => setFilter(() => (mode = v as Mode))}>{t}</button>
			{/each}
		</div>
		<div class="chips">
			{#each [['all', tx('Все рынки', 'All markets')], ['us', tx('США', 'US')], ['il', tx('Израиль', 'Israel')]] as [v, t] (v)}
				<button aria-pressed={market === v} class:on={market === v} onclick={() => setFilter(() => (market = v as Market))}>{t}</button>
			{/each}
			<button aria-pressed={defaultOnly} class:on={defaultOnly} onclick={() => setFilter(() => (defaultOnly = !defaultOnly))}>{tx('Срок по умолчанию', 'Default term')}</button>
		</div>
	</div>

	{#if problem}<p class="warn" role="alert">{problem}</p>{/if}
	{#if late}
		<a class="warn late" href="/settings">
			{tx('Цены не обновлялись больше двух дней', 'Prices have not updated for over two days')}{lastPricesAt ? ` (${tx('последний раз', 'last')} ${new Date(lastPricesAt).toLocaleDateString(loc())})` : ''} — {tx('результаты устарели. Подробности в «Настройках».', 'results are stale. Details in «Settings».')}
		</a>
	{/if}

	{#if items === null}
		{#each [1, 2, 3] as i (i)}<div class="skeleton"></div>{/each}
	{:else if items.length === 0 && !filtered}
		<Empty title={tx('Записывайте, что утверждает источник', 'Record what the source claims')}>
			{tx('Прочитали статью с проверяемым утверждением — «покупать», целевая цена, ясная позиция или новость — запишите его как гипотезу в тот же день. Приложение зафиксирует цену входа, сравнит бумагу с бенчмарком и закроет гипотезу в срок; по закрытым станет видно, стоит ли действовать после чтения этого источника. Уверенность ставить не обязательно.', 'Read an article with a checkable claim — «buy», a target price, a clear stance or news — record it as a hypothesis the same day. The app fixes the entry price, compares the security with the benchmark and closes the hypothesis on time; closed ones show whether acting on this source pays. Confidence is optional.')}
			{#snippet action()}<a href="/new">{tx('Новая гипотеза', 'New hypothesis')}</a>{/snippet}
		</Empty>
	{:else if items.length === 0}
		<p class="muted center">{tx('Под эти фильтры гипотез нет.', 'No hypotheses match these filters.')}</p>
	{:else}
		{#if pricesAsOf}
			<p class="muted small hint-row prices">
				<span>{tx('Цены на', 'Prices of')} {short(pricesAsOf)} · {tx('следующее обновление', 'next update')} — {tl(nextPricesRun())}</span>
				<HelpIcon topicKey="result.prices" label={tx('когда обновляются цены', 'when prices update')} />
			</p>
		{/if}
		<p class="muted small hint-row">
			<span>{tx('Справа — превышение над бенчмарком. Смахните строку вправо — заметка, влево — досрочное закрытие.', 'On the right — excess over the benchmark. Swipe a row right for a note, left to close early.')}</span>
			<HelpIcon topicKey="result.excess" label={tx('превышение', 'excess')} />
		</p>
		<div class="tools">
			{#if selecting}
				<b>{tx('Выбрано', 'Picked')}: {pickedIds.length}</b>
				<span class="grow"></span>
				<button class="tool on" disabled={!pickedIds.length} onclick={() => ((moving = pickedIds), (groupError = null))}>{tx('В группу…', 'To a group…')}</button>
				<button class="tool" onclick={() => ((selecting = false), (picked = {}))}>{tx('Отмена', 'Cancel')}</button>
			{:else}
				<button class="tool" onclick={() => (selecting = true)}>{tx('Выбрать', 'Pick')}</button>
				<button class="tool" onclick={() => ((moving = []), (groupError = null))}>{tx('+ Группа', '+ Group')}</button>
				{#if sections.length}
					<button class="tool" onclick={() => foldAll(!sections.every((s) => folded[s.g.id]))}>{sections.every((s) => folded[s.g.id]) ? tx('Развернуть', 'Unfold') : tx('Свернуть', 'Fold')}</button>
				{/if}
				<span class="grow"></span>
				<HelpIcon topicKey="hypothesis.groups" label={tx('группы гипотез', 'groups of hypotheses')} />
			{/if}
		</div>

		{#each sections as { g, rows } (g.id)}
			{@const d = details[g.id]}
			<section class="group" class:over={over === g.id} ondragover={(e) => dragOver(e, g.id)} ondragleave={() => over === g.id && (over = null)} ondrop={(e) => drop(e, g.id)} aria-label={g.name}>
				<div class="ghead">
					<button class="gfold" onclick={() => fold(g.id)} aria-expanded={!folded[g.id]}>
						{#if folded[g.id]}<ChevronRight size={18} />{:else}<ChevronDown size={18} />{/if}
						{#if marks.defs[`group:${g.id}`]}<Mark def={marks.defs[`group:${g.id}`]} size={22} quiet />{/if}
						<span class="gname">
							<b>{g.name}</b>
							{#if g.startDate && g.endDate}<span class="gperiod" class:ahead={phase(g) === 'ahead'}>{dmy(g.startDate)} – {dmy(g.endDate)} · {tx(...PHASE[phase(g) ?? 'on'])}</span>{/if}
							<span class="gsub">
								{#if g.counted}{g.ahead} {tx('из', 'of')} {g.counted} {tx('впереди бенчмарка', 'ahead of the benchmark')}{:else}{g.n ? tx('результата ещё нет', 'no result yet') : tx('пусто', 'empty')}{/if}{#if g.n}{' · '}{g.open ? `${g.open} ${tx('откр.', 'open')}` : tx('все закрыты', 'all closed')}{/if}{#if g.mixed}{' · '}<b class="mix">{tx('симуляция + реальные', 'simulation + real')}</b>{/if}
							</span>
						</span>
						<b class="gres"><Pct value={g.x} /></b>
					</button>
					<button class="gmenu" onclick={() => edit(g)} aria-label="{g.name}: {tx('название, заметка, расформировать', 'name, note, dissolve')}"><Ellipsis size={18} /></button>
				</div>
				{#if !folded[g.id]}
					{#if g.counted}
						<div class="gstats">
							<table>
								<thead>
									<tr><th></th><th>{tx('Группа', 'Group')}</th><th>{tx('Бенчмарк', 'Benchmark')}</th><th>{tx('Превышение', 'Excess')}</th></tr>
								</thead>
								<tbody>
									<tr><th>{tx('С начала', 'Since the start')}</th><td><Pct value={g.r} plain /></td><td><Pct value={g.rb} plain /></td><td><b><Pct value={g.x} /></b></td></tr>
									{#each d?.periods ?? [] as p (p.key)}
										<tr><th>{tx(...PERIOD[p.key])}</th><td><Pct value={p.r} plain /></td><td><Pct value={Math.round((p.r - p.x) * 100) / 100} plain /></td><td><Pct value={p.x} /></td></tr>
									{/each}
								</tbody>
							</table>
							<p class="gnote">
								{g.weighting === 'amount' ? tx('Веса — по суммам.', 'Weighted by the sums.') : tx('Равные доли.', 'Equal parts.')}
								{#if d?.parts?.length}
									{tx('Вклад в превышение:', 'Parts in the excess:')}
									{#each d.parts.slice(0, 4) as c, i (c.id)}{i ? ', ' : ' '}{c.symbol} {c.part > 0 ? '+' : c.part < 0 ? '−' : ''}{Math.abs(c.part).toLocaleString(loc(), { maximumFractionDigits: 1 })} {tx('п.п.', 'pp')}{/each}{d.parts.length > 4 ? '…' : ''}
								{/if}
								{#if rows.length < g.n}{' '}{tx(`Показано ${rows.length} из ${g.n} — итог по всем.`, `${rows.length} of ${g.n} shown — the total is of all.`)}{/if}
							</p>
						</div>
					{/if}
					{#if g.note}<p class="gnote text">{g.note}</p>{/if}
					{#if rows.length}
						<ul class="list">
							{#each rows as r (r.h.id)}{@render row(r)}{/each}
						</ul>
					{:else}
						<p class="gnote">{mouse ? tx('Перетащите сюда гипотезы или выберите их и нажмите «В группу…».', 'Drag hypotheses here or pick them and press «To a group…».') : tx('Нажмите «Выбрать», отметьте гипотезы и «В группу…».', 'Press «Pick», mark hypotheses and «To a group…».')}</p>
					{/if}
				{/if}
			</section>
		{/each}

		{#if sections.length && (loose.length || dragIds)}
			<h2 class="loose" class:drag={!!dragIds} class:over={over === 'none'} ondragover={(e) => dragOver(e, 'none')} ondragleave={() => over === 'none' && (over = null)} ondrop={(e) => drop(e, 'none')}>{tx('Без группы', 'Not in a group')}</h2>
		{/if}
		<ul class="list" ondragover={(e) => dragOver(e, 'none')} ondrop={(e) => drop(e, 'none')}>
			{#each loose as r (r.h.id)}{@render row(r)}{/each}
		</ul>
	{/if}
</div>

{#if opened}
	<Sheet title="{opened.h.symbol} {opened.h.direction === 'long' ? tx('▲ Рост', '▲ Up') : tx('▼ Падение', '▼ Down')}" onclose={() => (openId = null)}>
		<HypothesisCard row={opened} onchange={changed} onclose={() => (openId = null)} />
		{#if opened.h.status !== 'cancelled'}
			{@const g = groups.find((x) => x.id === opened.h.groupId)}
			<p class="ingroup">
				<span>{tx('Группа', 'Group')}: <b>{g?.name ?? tx('нет', 'none')}</b></span>
				<button class="tool" onclick={() => ((moving = [opened.h.id]), (groupError = null), (openId = null))}>{g ? tx('Сменить…', 'Change…') : tx('В группу…', 'To a group…')}</button>
			</p>
		{/if}
	</Sheet>
{/if}

{#if moving}
	{@const ids = moving}
	{@const inGroup = (items ?? []).some((r) => ids.includes(r.h.id) && r.h.groupId)}
	<Sheet title={ids.length ? `${tx('В группу', 'To a group')} · ${ids.length}` : tx('Новая группа', 'New group')} onclose={() => (moving = null)}>
		{#if ids.length && groups.length}
			<ul class="pickgroup">
				{#each groups as g (g.id)}
					<li><button onclick={() => moveTo(g.id, ids)}><b>{g.name}</b><span class="muted">{g.n}</span></button></li>
				{/each}
			</ul>
		{/if}
		<label class="lbl" for="gname">{ids.length ? tx('Или новая группа', 'Or a new group') : tx('Название', 'Name')}</label>
		<input id="gname" class="note" maxlength="80" placeholder={tx('Например: ИИ-инфраструктура, 1-й квартал', 'E.g. AI infrastructure, Q1')} bind:value={newName} />
		{#if !ids.length}
			<div class="lblrow"><span class="lbl">{tx('Срок группы', 'The group\'s period')}</span> <HelpIcon topicKey="groups.period" label={tx('группа и её срок', 'a group and its period')} /></div>
			<div class="gdates">
				<label>{tx('Начало', 'Start')}<input type="date" bind:value={newStart} /></label>
				<label>{tx('Конец', 'End')}<input type="date" min={todayIso} bind:value={newEnd} /></label>
			</div>
			<p class="gnote">{tx('Необязательно. Группа со сроком готовится заранее: каждая гипотеза, записанная в неё, входит по первой цене со дня начала и заканчивается в день конца.', 'Optional. A group with a period is prepared ahead: every hypothesis recorded into it enters at the first price from the start day and ends on the end day.')}</p>
		{/if}
		{#if groupError}<p class="err">{groupError}</p>{/if}
		<button class="primary" disabled={!newName.trim()} onclick={() => createGroup(ids)}>{ids.length ? tx('Создать и положить', 'Create and put in') : tx('Создать группу', 'Create the group')}</button>
		{#if inGroup}<button class="plain" onclick={() => moveTo(null, ids)}>{tx('Убрать из группы', 'Take out of the group')}</button>{/if}
	</Sheet>
{/if}

{#if editing}
	<Sheet title={tx('Группа', 'Group')} onclose={() => (editing = null)}>
		<label class="lbl" for="ename">{tx('Название', 'Name')}</label>
		<input id="ename" class="note" maxlength="80" bind:value={editName} />
		<label class="lbl" for="enote">{tx('Что проверяет эта группа', 'What this group tests')}</label>
		<textarea id="enote" class="note" rows="3" placeholder={tx('Одна-две фразы: какая идея объединяет эти бумаги', 'One or two sentences: the idea these securities share')} bind:value={editNote}></textarea>
		{#if !editing.auto}
			<div class="lblrow"><span class="lbl">{tx('Срок группы', 'The group\'s period')}</span> <HelpIcon topicKey="groups.period" label={tx('группа и её срок', 'a group and its period')} /></div>
			{#if editing.periodLocked}
				<p class="gnote">{editing.startDate && editing.endDate ? `${dmy(editing.startDate)} – ${dmy(editing.endDate)}. ` : tx('Срока нет. ', 'No period. ')}{tx('В группе уже есть гипотезы: их вход и срок закреплены, поэтому срок группы не меняется. Другой срок — новая группа.', 'The group already has hypotheses: their entry and term are locked, so the group\'s period does not change. Another period — a new group.')}</p>
			{:else}
				<div class="gdates">
					<label>{tx('Начало', 'Start')}<input type="date" bind:value={editStart} /></label>
					<label>{tx('Конец', 'End')}<input type="date" min={todayIso} bind:value={editEnd} /></label>
				</div>
				<p class="gnote">{tx('Пока группа пуста, срок можно менять. С первой гипотезой он закрепляется.', 'While the group is empty the period can change. The first hypothesis locks it.')}</p>
			{/if}
		{/if}
		{#if groupError}<p class="err">{groupError}</p>{/if}
		<button class="primary" disabled={!editName.trim()} onclick={saveGroup}>{tx('Сохранить', 'Save')}</button>
		<a class="plain link" href="/marks?edit=group:{editing.id}">{tx('Значок группы…', 'The group\'s mark…')}</a>
		<button class="plain danger" onclick={removeGroup}>{sureDelete ? tx('Точно расформировать? Гипотезы останутся', 'Dissolve for sure? The hypotheses stay') : tx('Расформировать группу', 'Dissolve the group')}</button>
	</Sheet>
{/if}

{#if noteFor}
	<Sheet title="{tx('Заметка', 'Note')} · {noteFor.h.symbol}" onclose={() => (noteFor = null)}>
		<!-- svelte-ignore a11y_autofocus -->
		<textarea class="note" rows="4" aria-label={tx('Заметка', 'Note')} placeholder={tx('Что заметили по ходу', 'What you noticed along the way')} bind:value={noteText} autofocus></textarea>
		<button class="primary" onclick={saveNote}>{tx('Сохранить заметку', 'Save the note')}</button>
	</Sheet>
{/if}

{#if closeFor}
	<Sheet title="{tx('Досрочно закрыть', 'Close early')} · {closeFor.h.symbol}" onclose={() => (closeFor = null)}>
		{#if closeFor.h.entryPrice === null}
			<p>{tx('Цены входа ещё нет — закрыть можно после первой цены.', 'No entry price yet — it can be closed after the first price.')}</p>
		{:else}
			<p class="muted">{tx('Результат зафиксируется на последнюю цену; в статистике досрочные закрытия идут отдельной строкой.', 'The result is fixed at the last price; early closes are a separate row in the stats.')}</p>
			<!-- svelte-ignore a11y_autofocus -->
			<input class="note" aria-label={tx('Причина', 'Reason')} placeholder={tx('Причина, например: тезис больше не актуален', 'Reason, e.g. the thesis no longer holds')} bind:value={reason} autofocus />
			{#if closeError}<p class="err">{closeError}</p>{/if}
			<button class="primary" disabled={!reason.trim()} onclick={closeEarlyNow}>{tx('Закрыть досрочно', 'Close early')}</button>
		{/if}
	</Sheet>
{/if}

<style>
	.model-banner {
		display: block;
		margin: 0 0 var(--s3);
		padding: var(--s3);
		border-radius: var(--r2);
		background: var(--warn-bg);
		color: var(--warn-text);
		font-size: var(--fs-s);
		text-decoration: none;
	}
	.pull {
		display: flex;
		align-items: flex-end;
		justify-content: center;
		overflow: hidden;
		color: var(--muted);
	}
	.spin {
		display: inline-flex;
		animation: spin 1s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.filters {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		margin-bottom: var(--s3);
	}
	.seg {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 2px;
		padding: 2px;
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.seg button {
		min-height: 40px;
		border: none;
		border-radius: 10px;
		background: none;
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		font-weight: 600;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.chips button {
		min-height: 36px;
		padding: 0 var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.chips button.on {
		background: var(--text);
		border-color: var(--text);
		color: var(--bg);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.swipe {
		position: relative;
		border-radius: var(--r2);
		overflow: hidden;
		background: var(--surface-2);
	}
	.behind {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: 0 var(--s4);
		color: var(--muted);
		font-weight: 600;
	}
	.behind.right {
		justify-content: flex-end;
	}
	.behind.armed {
		color: var(--accent);
	}
	.row {
		position: relative;
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: var(--s3) var(--s4);
		border: none;
		border-radius: var(--r2);
		background: var(--surface);
		text-align: left;
		touch-action: pan-y;
		user-select: none;
		-webkit-user-select: none;
		cursor: pointer;
		transition: transform 0.12s;
	}
	.top,
	.bottom {
		display: flex;
		align-items: baseline;
		gap: var(--s2);
	}
	.grow {
		flex: 1;
	}
	/* with marks in the row the small chart gives way, the result always shows in full */
	.top :global(svg[role='img']) {
		flex: 0 1 auto;
		min-width: 24px;
	}
	.res {
		flex: none;
	}
	.sym {
		font-size: var(--fs-l);
	}
	.dir {
		white-space: nowrap;
		font-size: var(--fs-s);
	}
	/* the source gives way; the term or the outcome always shows in full */
	.src {
		flex: 1;
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.when {
		flex: none;
		white-space: nowrap;
	}
	.dir.long {
		color: var(--up);
	}
	.dir.short {
		color: var(--down);
	}
	/* the chart on TradingView without opening the card: on the name's line, the name gives way */
	.tvpos {
		position: absolute;
		right: var(--s4);
		top: 50%;
		display: flex;
		align-items: center;
		gap: 2px;
		/* centred by a margin, not a transform: the row's swipe moves it with an inline transform */
		margin-top: -13px;
	}
	.group .tvpos {
		right: var(--s3);
	}
	.mid {
		padding-right: 72px;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.bottom {
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.res {
		font-size: var(--fs-m);
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		margin-bottom: var(--s3);
	}
	.tool {
		min-height: 36px;
		padding: 0 var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		font-size: var(--fs-s);
		white-space: nowrap;
		cursor: pointer;
	}
	.tool.on {
		background: var(--text);
		border-color: var(--text);
		color: var(--bg);
	}
	.tool:disabled {
		opacity: 0.5;
	}
	.group {
		margin-bottom: var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.group.over,
	.loose.over {
		outline: 2px dashed var(--accent);
		outline-offset: 2px;
	}
	.group > .list,
	.group > .gnote,
	.gstats {
		margin: 0 4px 4px;
	}
	.group .row {
		padding-inline: var(--s3);
	}
	.ghead {
		display: flex;
		align-items: stretch;
	}
	.gfold {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 52px;
		padding: var(--s2) 0 var(--s2) var(--s2);
		border: none;
		background: none;
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}
	.gname {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.gname > b {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.gsub {
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.gperiod {
		display: block;
		font-size: var(--fs-xs);
		font-weight: 400;
		color: var(--muted);
	}
	.gperiod.ahead {
		color: var(--link);
	}
	.lblrow {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: var(--s3);
	}
	.gdates {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--s2);
	}
	.gdates label {
		display: grid;
		gap: 4px;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.gdates input {
		min-height: 40px;
		padding: 0 var(--s2);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
	}
	.mix {
		color: var(--warn-text);
	}
	.gres {
		flex: none;
	}
	.gmenu {
		flex: none;
		width: 44px;
		border: none;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.gstats {
		padding: var(--s2) var(--s3);
		border-radius: var(--r2);
		background: var(--surface);
	}
	.gstats table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--fs-s);
	}
	.gstats th,
	.gstats td {
		padding: 2px var(--s2) 2px 0;
		text-align: right;
		white-space: nowrap;
		font-weight: 400;
	}
	.gstats thead th {
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.gstats th:first-child {
		text-align: left;
		color: var(--muted);
	}
	.gnote {
		margin-top: var(--s2);
		font-size: var(--fs-xs);
		color: var(--muted);
		line-height: 1.4;
	}
	.gstats .gnote {
		margin: var(--s2) 0 0;
	}
	.gnote.text {
		padding: 0 var(--s2);
		color: var(--text);
		white-space: pre-wrap;
	}
	.loose {
		margin: var(--s4) var(--s2) var(--s2);
		font-size: var(--fs-s);
		font-weight: 600;
		color: var(--muted);
	}
	/* while a row is dragged the way out of a group stays in sight, however long the group is */
	.loose.drag {
		position: sticky;
		bottom: calc(72px + env(safe-area-inset-bottom));
		z-index: 2;
		padding: var(--s3);
		border-radius: var(--r2);
		background: var(--surface);
		box-shadow: 0 2px 10px rgb(0 0 0 / 0.2);
	}
	.swipe.picked {
		outline: 2px solid var(--accent);
	}
	.tick {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		align-self: center;
		flex: none;
		width: 18px;
		height: 18px;
		border: 1.5px solid var(--muted);
		border-radius: 50%;
	}
	.tick.on {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--accent-text);
	}
	.ingroup {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
		margin: var(--s3) 0 0;
		padding-top: var(--s3);
		border-top: 1px solid var(--line);
	}
	.pickgroup {
		list-style: none;
		margin: 0 0 var(--s3);
		padding: 0;
		border-radius: var(--r2);
		background: var(--bg);
	}
	.pickgroup li + li {
		border-top: 1px solid var(--line);
	}
	.pickgroup button {
		width: 100%;
		display: flex;
		justify-content: space-between;
		gap: var(--s2);
		min-height: 48px;
		align-items: center;
		padding: 0 var(--s3);
		border: none;
		background: none;
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}
	.lbl {
		display: block;
		margin-bottom: var(--s1, 4px);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.plain {
		width: 100%;
		min-height: 44px;
		margin-top: var(--s2);
		border: none;
		background: none;
		color: var(--link);
		cursor: pointer;
	}
	.plain.link {
		display: flex;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
		text-decoration: none;
	}
	.plain.danger {
		color: var(--down);
	}
	.late {
		display: block;
		text-decoration: none;
		margin-bottom: var(--s3);
	}
	.hint-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
	}
	.err {
		color: var(--down);
		font-size: var(--fs-s);
	}
	.wait {
		font-size: var(--fs-s);
		font-weight: 600;
		color: var(--warn-text);
		background: var(--warn-bg);
		padding: 2px var(--s2);
		border-radius: var(--r-pill);
	}
	.muted {
		color: var(--muted);
	}
	.small {
		font-size: var(--fs-xs);
		margin: 0 0 var(--s2);
	}
	.center {
		text-align: center;
	}
	.warn {
		padding: var(--s3);
		border-radius: var(--r2);
		background: var(--warn-bg);
		color: var(--warn-text);
	}
	.skeleton {
		height: 84px;
		margin-bottom: var(--s2);
		border-radius: var(--r2);
		background: var(--surface);
	}
	.note {
		box-sizing: border-box;
		width: 100%;
		padding: var(--s2) var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		margin-bottom: var(--s3);
	}
	.primary {
		width: 100%;
		min-height: 48px;
		border: none;
		border-radius: var(--r2);
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 600;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.5;
	}
</style>
