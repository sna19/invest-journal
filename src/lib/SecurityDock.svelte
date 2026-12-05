<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Pin from '@lucide/svelte/icons/pin';
	import PinOff from '@lucide/svelte/icons/pin-off';
	import X from '@lucide/svelte/icons/x';
	import HelpIcon from './HelpIcon.svelte';
	import { DOCK_PINS } from './dock.js';
	import { dock, dockClose, dockCloseOthers, dockOriginRestore, dockPin, dockSeen, loadDock, refreshDock } from './dock.svelte.js';
	import { loc, tx } from './i18n.js';
	import { longpress } from './longpress.js';
	import { showToast } from './toast.svelte.js';
	import { ACT } from './actions.js';
	import { readWork, toggleWork, workLabel } from './sets/work.svelte.js';

	/**
	 * The dock: the securities open as tabs, on every screen, right over the bottom bar (owner 5.12.2026: «при нажатии
	 * на акцию из любого экрана — чтобы она открылась как таб; до пяти; табы держатся независимо от путешествия в
	 * приложении»). A tap opens the card where it was left; a tap on the tab of the card that is open, or a long
	 * press on any, shows what can be done with it — pin, close, close the others. Each tab carries the day's change
	 * and a dot when a signal waits on the security. Nothing open — no dock.
	 */
	const current = $derived(page.url.pathname.startsWith('/security/') ? Number(page.params.id) : null);
	let menu = $state<number | null>(null);
	onMount(() => {
		loadDock();
		dockOriginRestore();
		void refreshDock(true);
	});
	// every screen that is not a card is remembered as the place to come back to (its title is on the page by now)
	afterNavigate((n) => {
		const u = n.to?.url;
		if (u) setTimeout(() => dockSeen(u.pathname, u.search, document.title), 0);
	});
	const back = $derived(current !== null ? dock.origin : null);
	// the tabs changed — their numbers are asked for; another screen — a look whether they have grown old
	let seen = '';
	$effect(() => {
		const ids = dock.tabs.map((x) => x.id).join(',');
		void page.url.pathname;
		if (!dock.loaded) return;
		void refreshDock(ids !== seen);
		seen = ids;
	});
	// what stands over the bottom bar (the «+», a toast, a form's «Сохранить») moves up by the dock's height
	$effect(() => {
		document.documentElement.style.setProperty('--dock-h', dock.tabs.length ? '44px' : '0px');
	});
	const pct = (x: number | null | undefined) => (x === null || x === undefined ? '' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString(loc(), { maximumFractionDigits: 1 })}%`);
	function tap(e: MouseEvent, id: number) {
		// the tab of the card that is open: what can be done with it
		if (id === current) (e.preventDefault(), (menu = menu === id ? null : id));
		else menu = null;
	}
	function pin(id: number) {
		if (!dockPin(id)) showToast(tx(`Закрепить можно ${DOCK_PINS}: одно место остаётся для новой бумаги`, `${DOCK_PINS} can be pinned: one place stays for a new security`));
		menu = null;
	}
	const of = $derived(dock.tabs.find((x) => x.id === menu) ?? null);
	$effect(() => {
		if (menu !== null) readWork();
	});
</script>

{#if dock.tabs.length}
	{#if of}
		<button class="veil" aria-label={tx('Закрыть меню', 'Close the menu')} onclick={() => (menu = null)}></button>
		<div class="pop" role="menu" aria-label={of.symbol}>
			<b>{of.symbol}</b>
			<button role="menuitem" onclick={() => pin(of.id)}>{#if of.pinned}<PinOff size={16} /> {tx('Открепить', 'Unpin')}{:else}<Pin size={16} /> {tx('Закрепить', 'Pin')}{/if}</button>
			<button role="menuitem" onclick={() => (toggleWork(of.id, of.symbol), (menu = null))}><ACT.chart size={16} /> {workLabel(of.id)}</button>
			<button role="menuitem" onclick={() => (dockClose(of.id), (menu = null))}><X size={16} /> {tx('Закрыть', 'Close')}</button>
			{#if dock.tabs.length > 1}<button role="menuitem" onclick={() => (dockCloseOthers(of.id), (menu = null))}>{tx('Закрыть остальные', 'Close the others')}</button>{/if}
			<HelpIcon topicKey="app.dock" label={tx('открытые бумаги', 'open securities')} />
		</div>
	{/if}
	<nav class="dock" aria-label={tx('Открытые бумаги', 'Open securities')} style:grid-template-columns="{back ? 'auto ' : ''}repeat({dock.tabs.length}, minmax(0, 1fr))">
		<!-- on a card: the way back to the screen the cards were entered from -->
		{#if back}<a class="back" class:short={dock.tabs.length > 3} href={back.href} aria-label="{tx('Назад', 'Back')}: {back.title}" title="{tx('Назад', 'Back')}: {back.title}"><ArrowLeft size={16} /><span>{back.title}</span></a>{/if}
		{#each dock.tabs as t (t.id)}
			{@const i = dock.info[t.id]}
			<a
				href="/security/{t.id}"
				class:on={t.id === current}
				class:up={(i?.dayPct ?? 0) > 0}
				class:down={(i?.dayPct ?? 0) < 0}
				aria-current={t.id === current ? 'page' : undefined}
				aria-label="{t.symbol}{i?.dayPct !== null && i?.dayPct !== undefined ? `, ${tx('за день', 'today')} ${pct(i.dayPct)}` : ''}{i?.signal ? `, ${tx('есть сигнал', 'a signal waits')}` : ''}{t.pinned ? `, ${tx('закреплена', 'pinned')}` : ''}"
				onclick={(e) => tap(e, t.id)}
				use:longpress={() => (menu = t.id)}
				oncontextmenu={(e) => e.preventDefault()}
			>
				{#if t.pinned}<span class="pin"><Pin size={10} /></span>{/if}
				<b>{t.symbol}</b>
				{#if i && i.dayPct !== null}<span class="d">{pct(i.dayPct)}</span>{/if}
				{#if i?.signal}<i class="sig" title={tx('есть сигнал', 'a signal waits')}></i>{/if}
			</a>
		{/each}
	</nav>
{/if}

<style>
	.dock {
		position: fixed;
		left: 0;
		right: 0;
		bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom));
		z-index: 9;
		display: grid;
		gap: 4px;
		box-sizing: border-box;
		height: 44px;
		padding: 4px max(var(--s2), env(safe-area-inset-left)) 4px max(var(--s2), env(safe-area-inset-right));
		background: color-mix(in oklab, var(--surface) 92%, transparent);
		-webkit-backdrop-filter: blur(14px);
		backdrop-filter: blur(14px);
		border-top: 1px solid var(--line);
	}
	@media (min-width: 720px) {
		.dock {
			grid-template-columns: repeat(6, minmax(0, 150px)) !important;
			justify-content: center;
		}
	}
	/* a tab: the ticker whole on top, the day's change under it — five of them fit a phone without cutting a ticker
	   (seen cut to «IS…», «D…» on a phone, 5.12.2026) */
	a {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0;
		line-height: 1.15;
		min-width: 0;
		padding: 0 4px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
		font-size: var(--fs-xs);
		text-decoration: none;
		white-space: nowrap;
		-webkit-touch-callout: none;
		user-select: none;
	}
	/* the way back: not a tab — no frame of its own kind, the app's link colour */
	a.back {
		border-color: transparent;
		background: none;
		color: var(--link);
		font-weight: 600;
		max-width: 110px;
	}
	a.back span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* many tabs on a phone: the arrow alone */
	a.back.short span {
		display: none;
	}
	@media (min-width: 720px) {
		a.back.short span {
			display: inline;
		}
	}
	a.on {
		border-color: var(--text);
		background: var(--surface);
		box-shadow: inset 0 -2px 0 var(--text);
	}
	a b {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.d {
		flex: none;
		font-size: 10px;
		font-variant-numeric: tabular-nums;
		color: var(--muted);
	}
	/* the way back keeps to one line */
	a.back {
		flex-direction: row;
		gap: 4px;
	}
	.up .d {
		color: var(--up);
	}
	.down .d {
		color: var(--down);
	}
	.pin {
		position: absolute;
		top: 2px;
		inset-inline-start: 3px;
		display: inline-grid;
		color: var(--muted);
	}
	.sig {
		position: absolute;
		top: 3px;
		inset-inline-end: 4px;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--warn-text, #b8860b);
	}
	.veil {
		position: fixed;
		inset: 0;
		z-index: 11;
		border: none;
		background: none;
	}
	.pop {
		position: fixed;
		/* as wide as its buttons, centred over the dock */
		left: 12px;
		right: 12px;
		bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 50px);
		z-index: 12;
		width: fit-content;
		margin: 0 auto;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		box-sizing: border-box;
		padding: 8px 10px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
		box-shadow: 0 6px 20px rgb(0 0 0 / 0.18);
		font-size: var(--fs-s);
	}
	.pop button {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 34px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--bg);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}
</style>
