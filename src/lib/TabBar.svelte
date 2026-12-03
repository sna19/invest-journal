<script lang="ts">
	import { page } from '$app/state';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { MORE_ITEMS, moreItemOf } from './more.js';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import Newspaper from '@lucide/svelte/icons/newspaper';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Plus from '@lucide/svelte/icons/plus';
	import { t, tx } from './i18n.js';
	import { openComposer, screen, type ScreenLink } from './journal/screen.svelte.js';
	import { SECTORS } from './allocation.js';

	/**
	 * Spec sections 13 and 18 — five tabs at the bottom («Портфель» first) and «+» above them. T-032 Д-11: «+» writes a
	 * diary entry linked to the open screen (a new hypothesis is one tap further, in the same sheet).
	 */
	const tabs = [
		{ href: '/portfolio', label: 'tab.portfolio' as const, icon: Briefcase, match: (p: string) => p.startsWith('/portfolio') },
		{ href: '/', label: 'tab.hypotheses' as const, icon: NotebookPen, match: (p: string) => p === '/' || p.startsWith('/hypotheses') },
		{ href: '/sources', label: 'tab.sources' as const, icon: Newspaper, match: (p: string) => p.startsWith('/sources') },
		{ href: '/stats', label: 'tab.stats' as const, icon: ChartColumn, match: (p: string) => p.startsWith('/stats') },
		{ href: '/more', label: 'tab.more' as const, icon: Ellipsis, match: (p: string) => inMore(p) }
	];
	const path = $derived(page.url.pathname);

	/** what the open screen is about: set by the screen, or read from its address */
	function screenLinks(): ScreenLink[] {
		if (screen.links.length) return screen.links;
		const sec = path.match(/^\/security\/(\d+)/);
		if (sec) {
			const pos = page.url.searchParams.get('position');
			const sym = document.querySelector('header h1')?.textContent?.trim() ?? '';
			return [{ type: 'security', id: sec[1], label: sym || `#${sec[1]}` }, ...(pos ? [{ type: 'position', id: pos, label: tx('позиция', 'position') }] : [])];
		}
		if (path === '/sector') {
			const s = page.url.searchParams.get('sector');
			const i = page.url.searchParams.get('industry');
			if (i) return [{ type: 'industry', id: i, label: i }];
			if (s) return [{ type: 'sector', id: s, label: SECTORS[s]?.[0] ?? s }];
		}
		const src = path.match(/^\/sources\/(\d+)/);
		if (src) return [{ type: 'source', id: src[1], label: document.querySelector('header h1')?.textContent?.trim() ?? tx('источник', 'source') }];
		return [];
	}

	/**
	 * «Ещё» is a menu that rises over the tab bar (owner 3.12.2026: «сейчас открывает новый лист с меню — превратим его
	 * в подкидывающееся меню и быстрый переход на нужную страницу; если недостаточно места — внизу будет „ещё“ и уже
	 * тогда переход»): a tap opens it, a tap on a tile goes to the screen — one tap instead of a page and a tap. The
	 * tiles that fit the screen's height are shown; the last line leads to the full page «Ещё». The screen last open
	 * behind «Ещё» is marked, so coming back to it stays one tap (the wish of 20.11.2026).
	 */
	const MORE = ['/more', ...MORE_ITEMS.map((x) => x.href)];
	const inMore = (p: string) => MORE.some((x) => p === x || p.startsWith(x + '/'));
	let menu = $state(false);
	let last = $state<string | null>(null);
	let fit = $state(MORE_ITEMS.length);
	let pop = $state<HTMLElement | null>(null);
	const COLS = 4;
	$effect(() => {
		try {
			if (inMore(path) && path !== '/more') localStorage.setItem('more-last', path);
			last = localStorage.getItem('more-last');
		} catch {
			/* private mode */
		}
	});
	const here = $derived(moreItemOf(path)?.href ?? null);
	const recent = $derived(last ? (moreItemOf(last)?.href ?? null) : null);
	const tiles = $derived(MORE_ITEMS.slice(0, fit));
	function toggleMenu(e: MouseEvent) {
		menu = !menu;
		if (!menu) return;
		// as many rows of tiles as the screen's height leaves above the tab bar
		const rows = Math.max(1, Math.floor((window.innerHeight - 200) / 80));
		fit = Math.min(MORE_ITEMS.length, rows * COLS);
		// opened from the keyboard: the first tile takes the focus
		if (e.detail === 0) queueMicrotask(() => pop?.querySelector<HTMLElement>('a')?.focus());
	}
	// the menu goes when another screen opens — not when a screen only rewrites its own address
	let shownPath = '';
	$effect(() => {
		if (path !== shownPath) ((shownPath = path), (menu = false));
	});

	// «+» hides while the page scrolls down and comes back on the way up or at the end: it never covers data for long
	let hidden = $state(false);
	let lastY = 0;
	function onScroll() {
		const y = window.scrollY;
		const atEnd = window.innerHeight + y >= document.documentElement.scrollHeight - 8;
		if (Math.abs(y - lastY) > 6) hidden = y > lastY && y > 40 && !atEnd;
		lastY = y;
	}
</script>

{#if !path.startsWith('/new')}
	<button class="plus" class:hidden={hidden || menu} onclick={() => openComposer({ links: screenLinks() })} aria-label={tx('Запись в дневник', 'Diary entry')} title={tx('Запись в дневник', 'Diary entry')}><Plus size={26} strokeWidth={2.4} /></button>
{/if}
<svelte:window onscroll={onScroll} onkeydown={(e) => menu && e.key === 'Escape' && (menu = false)} />

{#if menu}
	<div class="veil" role="presentation" onclick={() => (menu = false)}></div>
	<div class="pop" id="more-menu" role="menu" aria-label={t('tab.more')} bind:this={pop}>
		<div class="tiles">
			{#each tiles as m (m.href)}
				<a role="menuitem" href={m.href} class:on={here === m.href} class:recent={recent === m.href && here !== m.href} aria-current={here === m.href ? 'page' : undefined} onclick={() => (menu = false)}>
					<span class="ic"><m.icon size={22} strokeWidth={1.9} /></span>
					<span class="lb">{m.label()}</span>
				</a>
			{/each}
		</div>
		<a class="all" role="menuitem" href="/more" onclick={() => (menu = false)}>
			{#if fit < MORE_ITEMS.length}{t('tab.more')} · {MORE_ITEMS.length - fit}{:else}{tx('Все разделы списком', 'All sections as a list')}{/if}
			<ChevronRight size={16} />
		</a>
	</div>
{/if}
<nav class="tabbar" aria-label={t('tab.sections')}>
	{#each tabs as tab (tab.href)}
		{@const on = tab.match(path)}
		{#if tab.href === '/more'}
			<button class="tab" class:on={on || menu} aria-haspopup="menu" aria-expanded={menu} aria-controls="more-menu" onclick={toggleMenu}>
				<tab.icon size={24} strokeWidth={on || menu ? 2.3 : 1.8} />
				<span>{t(tab.label)}</span>
			</button>
		{:else}
			<a class="tab" href={tab.href} class:on aria-current={on ? 'page' : undefined}>
				<tab.icon size={24} strokeWidth={on ? 2.3 : 1.8} />
				<span>{t(tab.label)}</span>
			</a>
		{/if}
	{/each}
</nav>

<style>
	.tabbar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 10;
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		padding: var(--s1) var(--s2) env(safe-area-inset-bottom);
		background: color-mix(in oklab, var(--surface) 88%, transparent);
		-webkit-backdrop-filter: blur(14px);
		backdrop-filter: blur(14px);
		border-top: 1px solid var(--line);
	}
	.tab {
		min-height: 50px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		padding: 0;
		border: none;
		background: none;
		color: var(--muted);
		font: inherit;
		font-size: 11px;
		text-decoration: none;
		cursor: pointer;
	}
	.tab.on {
		color: var(--text);
		font-weight: 600;
	}
	/* the menu of «Ещё»: it rises from its tab, over the page, and goes at a tap anywhere else */
	.veil {
		position: fixed;
		inset: 0;
		z-index: 12;
		background: rgb(0 0 0 / 0.18);
		animation: veil 0.16s ease-out;
	}
	.pop {
		position: fixed;
		right: max(var(--s2), env(safe-area-inset-right));
		bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + var(--s2));
		z-index: 13;
		box-sizing: border-box;
		width: min(400px, calc(100vw - 2 * var(--s2)));
		padding: var(--s2);
		border: 1px solid var(--line);
		border-radius: 22px;
		background: var(--surface);
		box-shadow: var(--shadow);
		transform-origin: 88% 100%;
		animation: rise 0.18s cubic-bezier(0.2, 0.9, 0.3, 1.1);
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 2px;
	}
	.tiles a {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		min-height: 76px;
		padding: 8px 2px 6px;
		border-radius: 14px;
		color: var(--text);
		font-size: 11.5px;
		line-height: 1.15;
		text-align: center;
		text-decoration: none;
	}
	.tiles a:active {
		background: var(--surface-2);
	}
	.ic {
		display: grid;
		place-items: center;
		width: 42px;
		height: 42px;
		border-radius: 13px;
		background: var(--surface-2);
	}
	.tiles a.on .ic {
		background: var(--text);
		color: var(--bg);
	}
	.tiles a.on {
		font-weight: 700;
	}
	/* the screen last open behind «Ещё»: one tap back to it */
	.tiles a.recent .ic {
		box-shadow: inset 0 0 0 2px var(--accent);
		color: var(--accent);
	}
	.lb {
		overflow-wrap: anywhere;
	}
	.all {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-height: 40px;
		margin-top: var(--s1);
		border-top: 1px solid var(--line);
		color: var(--muted);
		font-size: 13px;
		text-decoration: none;
	}
	.tiles a:focus-visible,
	.all:focus-visible,
	.tab:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(14px) scale(0.94);
		}
	}
	@keyframes veil {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pop,
		.veil {
			animation: none;
		}
	}
	.plus {
		position: fixed;
		right: var(--s4);
		bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + var(--s3));
		z-index: 11;
		width: 56px;
		height: 56px;
		border-radius: var(--r-pill);
		background: var(--accent);
		color: var(--accent-text);
		box-shadow: var(--shadow);
		flex-direction: row;
		display: flex;
		align-items: center;
		justify-content: center;
		border: none;
		cursor: pointer;
		transition: transform 0.2s, opacity 0.2s;
	}
	.plus.hidden {
		transform: translateY(24px) scale(0.6);
		opacity: 0;
		pointer-events: none;
	}
</style>
