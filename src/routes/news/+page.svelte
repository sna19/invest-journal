<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import TopBar from '#lib/TopBar.svelte';
	import HelpIcon from '#lib/HelpIcon.svelte';
	import IconButton from '#lib/IconButton.svelte';
	import { ACT } from '#lib/actions.js';
	import PickGlyph from '#lib/PickGlyph.svelte';
	import { openComposer } from '#lib/journal/screen.svelte.js';
	import { wantPicked } from '#lib/picked.svelte.js';
	import { flagColorName } from '#lib/flags.js';
	import { lang, loc, tx } from '#lib/i18n.js';

	/**
	 * «Новости» (owner 4.12.2026: «отдельная страница новостей: по портфелю, по акции, по всему, что я хочу или должен
	 * узнать — в одном месте, централизованно, а не идти внутрь акции и искать; агрегатор я могу фильтровать как хочу»).
	 * The same items the card's «Почему двигается» keeps, over a set of securities: everything followed, a portfolio,
	 * the picked, a flag, a list, one security; narrowed by whose news it is (the share's own, its sector's, the
	 * market's), by the period and by words.
	 */
	type Role = 'stock' | 'sector' | 'market';
	interface Item {
		id: number;
		url: string;
		title: string;
		publisher: string | null;
		publishedAt: string;
		snippet: string | null;
		titleRu: string | null;
		snippetRu: string | null;
		about: { id: number; symbol: string; role: Role }[];
	}
	interface Scope {
		key: string;
		group: 'mine' | 'portfolio' | 'picked' | 'flag' | 'list';
		label: string;
		n: number;
	}
	let scopes = $state<Scope[]>([]);
	let scope = $state('all');
	let roles = $state<Role[]>(['stock']);
	let days = $state(7);
	let q = $state('');
	/** one security alone (a link from its card): ?security=12 */
	let security = $state(Number(page.url.searchParams.get('security')) || 0);
	let securityName = $state('');
	let items = $state<Item[] | null>(null);
	let next = $state<string | null>(null);
	let info = $state<{ securities: number; fetchedAt: string | null; never: number; untranslated: number }>({ securities: 0, fetchedAt: null, never: 0, untranslated: 0 });
	// owner 4.12.2026: «автоматом переводить английский на русский (иврит оставить)» — the Russian text where there is
	// one; a tap on the item's «оригинал» shows it as written. With the app in English nothing is translated.
	const ru = $derived(lang() !== 'en');
	let asWritten = $state<number[]>([]);
	const translated = (it: Item) => ru && !!it.titleRu && !asWritten.includes(it.id);
	const flip = (id: number) => (asWritten = asWritten.includes(id) ? asWritten.filter((x) => x !== id) : [...asWritten, id]);
	let loading = $state(false);
	const KEY = 'news-view';

	const query = (before: string | null = null) => {
		const s = new URLSearchParams({ scope, roles: roles.join(','), days: String(days) });
		if (security) s.set('security', String(security));
		if (q.trim()) s.set('q', q.trim());
		if (before) s.set('before', before);
		return s;
	};
	let seq = 0;
	async function load(more = false) {
		const my = ++seq;
		loading = true;
		const r = await fetch(`/api/news?${query(more ? next : null)}`).catch(() => null);
		const j = r?.ok ? await r.json() : null;
		if (my !== seq) return;
		loading = false;
		if (!j) return void (items ??= []);
		items = more ? [...(items ?? []), ...j.items] : j.items;
		next = j.next;
		scopes = j.scopes;
		info = { securities: j.securities, fetchedAt: j.fetchedAt, never: j.never, untranslated: j.untranslated ?? 0 };
		if (!scopes.some((s) => s.key === scope)) scope = 'all';
	}
	function remember() {
		try {
			localStorage.setItem(KEY, JSON.stringify({ scope, roles, days }));
		} catch {
			/* private mode */
		}
	}
	// another set, circle or period shows other titles: those not in Russian yet are asked for once
	const changed = () => (remember(), void load().then(() => translateShown(true)));
	let typing: ReturnType<typeof setTimeout> | undefined;
	const onSearch = () => (clearTimeout(typing), (typing = setTimeout(() => void load(), 300)));
	function toggleRole(r: Role) {
		const nextRoles = roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r];
		// at least one stays: a feed of nobody's news is an empty screen
		if (nextRoles.length) ((roles = nextRoles), changed());
	}
	function dropSecurity() {
		security = 0;
		replaceState('/news', {});
		void load();
	}

	// ── asking the feeds: a few seconds at a time, until every security of the set has been asked ──────────────
	let progress = $state<{ done: number; total: number; added: number } | null>(null);
	let alive = true;
	onDestroy(() => ((alive = false), clearTimeout(typing)));
	/** shown, written in Latin letters and not translated yet */
	const missingCount = () => (ru ? (items ?? []).filter((it) => !it.titleRu && !/[\u0400-\u04FF\u0590-\u05FF]/.test(it.title) && /[A-Za-z]{3}/.test(it.title)).length : 0);
	const whose = (): Record<string, unknown> => ({ ...(security ? { security } : { scope }), roles: roles.join(',') });
	const post = async (body: Record<string, unknown>): Promise<{ total: number; left: number[]; added: number; untranslated?: number; translated?: number; paused?: boolean } | null> => {
		const r = await fetch('/api/news', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
		return r?.ok ? await r.json() : null;
	};
	/** the feeds: asked by the button, and by the screen itself when they are stale */
	async function refresh() {
		if (progress) return;
		progress = { done: 0, total: info.securities, added: 0 };
		let left: number[] | null = null;
		for (let i = 0; i < 80 && alive; i++) {
			const j = await post(left ? { ...whose(), left } : whose());
			if (!j) break;
			const total: number = i === 0 ? j.total : progress.total;
			progress = { total, done: total - j.left.length, added: progress.added + j.added };
			left = j.left;
			if (!j.left.length) break;
		}
		progress = null;
		if (alive) await load();
		if (alive) void translateShown();
	}
	/**
	 * The titles on the screen that are not in Russian yet: one request for them, a second if the first did not cover
	 * all — and no more. A translation is made once and kept: what was translated is never asked for again. What the
	 * translator did not take (it rests after a refusal) the server translates in the background; the screen does
	 * not try again for a few minutes, so that coming back to it is quiet.
	 */
	let translating = $state(false);
	let waiting = $state(0);
	const WAIT = 'news-ru-tried';
	async function translateShown(force = false) {
		waiting = missingCount();
		if (!waiting || translating || progress) return;
		let last = 0;
		try {
			last = Number(sessionStorage.getItem(WAIT)) || 0;
		} catch {
			/* private mode */
		}
		if (!force && Date.now() - last < 5 * 60_000) return;
		translating = true;
		for (let i = 0; i < 2 && alive && missingCount(); i++) {
			const j = await post({ ...whose(), translateOnly: true });
			if (!j || !(j.translated ?? 0)) break;
			await load();
			if (j.paused) break;
		}
		translating = false;
		waiting = missingCount();
		try {
			if (waiting) sessionStorage.setItem(WAIT, String(Date.now()));
			else sessionStorage.removeItem(WAIT);
		} catch {
			/* private mode */
		}
	}
	onMount(async () => {
		wantPicked();
		try {
			const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
			if (typeof v.scope === 'string') scope = v.scope;
			if (Array.isArray(v.roles) && v.roles.length) roles = v.roles.filter((x: string) => ['stock', 'sector', 'market'].includes(x));
			if ([1, 3, 7, 30].includes(v.days)) days = v.days;
		} catch {
			/* private mode */
		}
		if (security) {
			const hit = await fetch(`/api/securities?id=${security}`).then((r) => r.json()).catch(() => null);
			securityName = hit?.items?.[0]?.symbol ?? `#${security}`;
		}
		await load();
		// stale or never asked: ask the feeds without being told to — the stored items are on the screen meanwhile
		const stale = !info.fetchedAt || Date.now() - Date.parse(info.fetchedAt) > 6 * 3600_000 || info.never > 0;
		if (info.securities && stale) void refresh();
		else void translateShown();
	});

	const dayOf = (s: string) => new Date(s).toLocaleDateString('sv-SE');
	const dayLabel = (d: string) => {
		const today = new Date().toLocaleDateString('sv-SE');
		const y = new Date(Date.now() - 86_400_000).toLocaleDateString('sv-SE');
		return d === today ? tx('Сегодня', 'Today') : d === y ? tx('Вчера', 'Yesterday') : new Date(d + 'T12:00:00').toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'long' });
	};
	const byDay = $derived.by(() => {
		const out: { day: string; items: Item[] }[] = [];
		for (const it of items ?? []) {
			const d = dayOf(it.publishedAt);
			if (out.at(-1)?.day === d) out.at(-1)!.items.push(it);
			else out.push({ day: d, items: [it] });
		}
		return out;
	});
	const time = (s: string) => new Date(s).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
	const ago = (s: string) => {
		const h = Math.round((Date.now() - Date.parse(s)) / 3600_000);
		return h < 1 ? tx('меньше часа назад', 'under an hour ago') : h < 24 ? tx(`${h} ч назад`, `${h} h ago`) : tx(`${Math.round(h / 24)} дн. назад`, `${Math.round(h / 24)} d ago`);
	};
	const GROUP: Record<Scope['group'], [string, string]> = { mine: ['Моё', 'Mine'], portfolio: ['Портфели', 'Portfolios'], picked: ['Отмеченные', 'Picked'], flag: ['Флажки', 'Flags'], list: ['Списки', 'Lists'] };
	const ROLE: Record<Role, [string, string]> = { stock: ['О бумаге', 'The security'], sector: ['Сектор', 'Sector'], market: ['Рынок', 'Market'] };
	const ROLE_TAG: Record<Role, [string, string]> = { stock: ['', ''], sector: ['сектор', 'sector'], market: ['рынок', 'market'] };
	// a flag the owner has not named yet answers by its colour — as it does in «Отмеченные»
	const scopeLabel = (s: Scope) =>
		s.key === 'all'
			? tx('Всё, за чем слежу', 'Everything I follow')
			: s.key === 'hyps'
				? tx('Открытые гипотезы', 'Open hypotheses')
				: s.key === 'picked'
					? tx('Все отмеченные', 'All the picked')
					: s.group === 'flag' && s.label === s.key.slice(5)
						? tx(`${flagColorName(s.label, false)} флажок`, `the ${flagColorName(s.label, true)} flag`)
						: s.label;
	const groups = $derived((['mine', 'portfolio', 'picked', 'flag', 'list'] as const).map((g) => ({ g, items: scopes.filter((s) => s.group === g) })).filter((x) => x.items.length));
	const write = (it: Item) => openComposer({ links: it.about.filter((a) => a.role === 'stock').concat(it.about.filter((a) => a.role !== 'stock')).slice(0, 4).map((a) => ({ type: 'security', id: String(a.id), label: a.symbol })) });
</script>

<svelte:head><title>{tx('Новости', 'News')}</title></svelte:head>
<TopBar title={tx('Новости', 'News')} help="news.screen" back={{ href: '/more', label: tx('Ещё', 'More') }} />

<!-- one bar for everything that narrows the feed: whose securities, whose news, how far back, which words -->
<div class="bar">
	<div class="line">
		{#if security}
			<span class="one">{tx('Только', 'Only')} <b>{securityName}</b><button aria-label={tx('Показать все бумаги', 'Show all the securities')} onclick={dropSecurity}><X size={14} /></button></span>
		{:else}
			<select bind:value={scope} onchange={changed} aria-label={tx('Чьи новости', 'Whose news')}>
				{#each groups as gr (gr.g)}
					<optgroup label={tx(...GROUP[gr.g])}>
						{#each gr.items as s (s.key)}<option value={s.key}>{scopeLabel(s)} · {s.n}</option>{/each}
					</optgroup>
				{/each}
			</select>
		{/if}
		<select bind:value={days} onchange={changed} aria-label={tx('Период', 'Period')}>
			<option value={1}>{tx('сутки', 'a day')}</option>
			<option value={3}>{tx('3 дня', '3 days')}</option>
			<option value={7}>{tx('неделя', 'a week')}</option>
			<option value={30}>{tx('месяц', 'a month')}</option>
		</select>
		<IconButton icon={ACT.refresh} framed spin={!!progress} disabled={!!progress || !info.securities} label={tx('Спросить источники сейчас', 'Ask the feeds now')} onclick={refresh} />
	</div>
	<div class="line">
		<div class="chips" role="group" aria-label={tx('Чьи это новости', 'Whose news it is')}>
			{#each ['stock', 'sector', 'market'] as const as r (r)}
				<button class:on={roles.includes(r)} aria-pressed={roles.includes(r)} onclick={() => toggleRole(r)}>{tx(...ROLE[r])}</button>
			{/each}
		</div>
		<label class="search"><Search size={16} /><input type="search" bind:value={q} oninput={onSearch} placeholder={tx('поиск', 'search')} aria-label={tx('Искать в новостях', 'Search the news')} /></label>
	</div>
</div>
<p class="status">
	{#if progress}
		{tx(`Спрашиваю источники: ${progress.done} из ${progress.total} бумаг${progress.added ? `, новых — ${progress.added}` : ''}…`, `Asking the feeds: ${progress.done} of ${progress.total} securities${progress.added ? `, ${progress.added} new` : ''}…`)}
	{:else if info.securities}
		{tx(`Бумаг: ${info.securities}`, `${info.securities} securities`)}{#if info.fetchedAt}{' · '}{tx('источники спрошены', 'the feeds asked')} {ago(info.fetchedAt)}{/if}{#if info.never}{' · '}{tx(`ещё не спрошены: ${info.never}`, `${info.never} not asked yet`)}{/if}{#if translating}{' · '}{tx('перевожу заголовки…', 'translating the titles…')}{:else if waiting}{' · '}{tx(`ждут перевода: ${waiting} — переведутся в фоне`, `${waiting} wait for translation — it is made in the background`)}{/if}
	{:else}
		{tx('В этом наборе нет бумаг.', 'This set holds no securities.')}
	{/if}
	<HelpIcon topicKey="news.screen" label={tx('новости', 'news')} />
</p>

{#if items === null}
	<div class="skeleton"></div>
{:else if !items.length}
	<p class="muted">{q.trim() ? tx('По этим словам ничего нет.', 'Nothing for these words.') : progress ? tx('Новости собираются…', 'The news are being collected…') : tx('За этот период новостей нет. Расширь период, добавь «Сектор» и «Рынок» или спроси источники ещё раз.', 'No news for this period. Widen the period, add «Sector» and «Market», or ask the feeds again.')}</p>
{:else}
	{#each byDay as d (d.day)}
		<h2 class="day">{dayLabel(d.day)}</h2>
		{#each d.items as it (it.id)}
			<article class="item">
				<a class="title" href={it.url} target="_blank" rel="noopener noreferrer" title={translated(it) ? it.title : undefined}>{translated(it) ? it.titleRu : it.title}</a>
				{#if it.snippet && it.snippet !== it.title}<p class="snip">{translated(it) && it.snippetRu ? it.snippetRu : it.snippet}</p>{/if}
				<div class="foot">
				<p class="meta">
					<span>{it.publisher ?? tx('источник не назван', 'publisher unnamed')} · {time(it.publishedAt)}</span>
					{#each it.about.slice(0, 5) as a (a.id)}
						<a class="sec" class:own={a.role === 'stock'} href="/security/{a.id}"><PickGlyph id={a.id} size={12} flagOnly /><b>{a.symbol}</b>{#if a.role !== 'stock'}<small>{tx(...ROLE_TAG[a.role])}</small>{/if}</a>
					{/each}
					{#if it.about.length > 5}<span class="muted">+{it.about.length - 5}</span>{/if}
				</p>
				<footer>
					{#if ru && it.titleRu}<IconButton icon={ACT.original} pressed={asWritten.includes(it.id)} label={asWritten.includes(it.id) ? tx('Показать перевод', 'Show the translation') : tx('Показать оригинал', 'Show the original')} onclick={() => flip(it.id)} />{/if}
					<IconButton icon={ACT.write} label={tx('Записать в дневник об этих бумагах', 'Write to the diary about these securities')} hint={tx('Записать в дневник', 'Write to the diary')} onclick={() => write(it)} />
					<IconButton icon={ACT.hypothesis} label={tx('Гипотеза из этой новости', 'A hypothesis from this news')} hint={tx('Гипотеза из новости', 'A hypothesis from the news')} href="/new?security={it.about[0].id}&signal=news&url={encodeURIComponent(it.url)}" />
				</footer>
				</div>
			</article>
		{/each}
	{/each}
	{#if next}<button class="more" disabled={loading} onclick={() => load(true).then(() => translateShown(true))}>{loading ? '…' : tx('Показать ещё', 'Show more')}</button>{/if}
{/if}

<style>
	.bar {
		position: sticky;
		top: 0;
		z-index: 11;
		display: grid;
		gap: 6px;
		/* the app's menu button is fixed in the top right corner */
		margin: 0 calc(-1 * var(--s4)) var(--s2);
		padding: var(--s2) var(--s4);
		background: var(--bg);
		border-bottom: 1px solid var(--line);
	}
	.line {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	/* stuck to the top, the first line stands beside the app's menu button (fixed in the corner) */
	.line:first-child {
		padding-inline-end: 38px;
	}
	@media (min-width: 900px) {
		.line:first-child {
			padding-inline-end: 0;
		}
	}
	select {
		min-width: 0;
		min-height: 36px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
		color: var(--text);
		font-size: 14px;
	}
	.line select:first-child {
		flex: 1;
	}
	.one {
		flex: 1;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		font-size: var(--fs-s);
	}
	.one button {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border: 1px solid var(--line);
		border-radius: 50%;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.chips {
		display: flex;
		gap: 4px;
		flex: none;
	}
	.chips button {
		min-height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		color: var(--text);
		font-size: 13px;
		cursor: pointer;
		white-space: nowrap;
	}
	.chips button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.search {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		min-height: 34px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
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
	.status {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 var(--s2);
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.muted {
		color: var(--muted);
	}
	.day {
		margin: var(--s3) 0 var(--s2);
		font-size: var(--fs-s);
		font-weight: 600;
		color: var(--muted);
	}
	.day::first-letter {
		text-transform: uppercase;
	}
	.item {
		max-width: 720px;
		box-sizing: border-box;
		margin-bottom: var(--s2);
		padding: var(--s3);
		border-radius: var(--r2);
		background: var(--surface);
	}
	.title {
		color: var(--text);
		font-weight: 600;
		line-height: 1.35;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.foot {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: var(--s2);
		margin-top: 6px;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		min-width: 0;
		margin: 0 0 4px;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.sec {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		padding: 1px 8px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		color: var(--muted);
		text-decoration: none;
	}
	.sec.own {
		border-color: var(--link);
		color: var(--link);
	}
	.sec small {
		font-size: 10px;
	}
	.snip {
		margin: 6px 0 0;
		font-size: var(--fs-s);
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	footer {
		display: flex;
		flex: none;
		gap: 2px;
		margin: 0 -8px -6px 0;
	}
	.more {
		display: block;
		width: 100%;
		max-width: 720px;
		min-height: 42px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
		color: var(--link);
		font: inherit;
		cursor: pointer;
	}
</style>
