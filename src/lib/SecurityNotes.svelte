<script lang="ts">
	import { onDestroy } from 'svelte';
	import NotebookText from '@lucide/svelte/icons/notebook-text';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import PenLine from '@lucide/svelte/icons/pen-line';
	import Sheet from './Sheet.svelte';
	import Entry, { type EntryData } from './journal/Entry.svelte';
	import { journalVersion, openComposer } from './journal/screen.svelte.js';
	import { forgetNotes, notes, wantNotes } from './notes.svelte.js';
	import { tx } from './i18n.js';

	/**
	 * «Мои записи о бумаге» right in a list (owner 4.12.2026: «маленькая стрелочка… развернуть и увидеть 3–5 последних
	 * записей об этой бумаге, в конце — ссылка на дневник; это даст мне возможность работать в контексте… записи
	 * можно изменять»). A small button with the number of his threads about the security — shown only where there are
	 * any; a tap unfolds the latest of them under the row, each the same entry as in the diary (edited, continued,
	 * put away right here). A list marks the element of its row with `data-notes-host`; where a row cannot unfold (a
	 * table, a row that is swiped) the entries open as a sheet instead.
	 *
	 * One component for every list: it stands inside the security's «⋯» (SecurityMenu), so a list that has the menu
	 * has the notes.
	 */
	let { id, symbol }: { id: number; symbol: string } = $props();
	const SHOW = 4;
	$effect(() => wantNotes(id));
	const n = $derived(notes.counts[id] ?? 0);
	let open = $state(false);
	let items = $state<EntryData[] | null>(null);
	let btn = $state<HTMLElement>();
	let panel = $state<HTMLElement>();
	/** the row the panel unfolds under; none — a sheet */
	let host: HTMLElement | null = null;
	let inline = $state(true);
	async function load() {
		const r = await fetch(`/api/journal?scope=security:${id}&inherit=0&own=1&limit=${SHOW}`).catch(() => null);
		items = r?.ok ? (await r.json()).items : [];
	}
	function toggle(e: MouseEvent) {
		e.preventDefault();
		e.stopPropagation();
		open = !open;
		if (!open) return;
		// a list says where its rows can unfold: the row's element carries `data-notes-host`
		host = btn?.closest<HTMLElement>('[data-notes-host]') ?? null;
		inline = !!host;
		void load();
	}
	// the panel leaves its place beside the button and stands at the end of the row, as wide as the row
	$effect(() => {
		if (open && inline && panel && host) host.appendChild(panel);
	});
	onDestroy(() => panel?.remove());
	// an entry written, edited or put away anywhere: what is open is read again
	let seen = journalVersion.n;
	$effect(() => {
		if (journalVersion.n === seen) return;
		seen = journalVersion.n;
		forgetNotes();
		if (open) void load();
	});
	const changed = () => (forgetNotes(), void load());
	const write = () => openComposer({ links: [{ type: 'security', id: String(id), label: symbol }] });
</script>

{#snippet body()}
	{#if items === null}
		<p class="muted">…</p>
	{:else if !items.length}
		<p class="muted">{tx('Своих записей об этой бумаге нет.', 'No entries of your own about this security.')}</p>
	{:else}
		{#each items as e (e.id)}<Entry {e} onchange={changed} />{/each}
	{/if}
	<p class="foot">
		<a href="/journal?scope=security:{id}" aria-label={tx('Весь дневник бумаги', 'The security\'s whole diary')} title={tx('Весь дневник бумаги', 'The security\'s whole diary')}><BookOpen size={18} />{#if n > SHOW}<span>{tx(`все ${n}`, `all ${n}`)}</span>{/if}</a>
		<button aria-label={tx('Записать о бумаге', 'Write about the security')} title={tx('Записать о бумаге', 'Write about the security')} onclick={write}><PenLine size={18} /></button>
	</p>
{/snippet}

{#if n > 0}
	<button bind:this={btn} class="nb" class:on={open} aria-expanded={open} aria-label="{symbol}: {tx('мои записи', 'my entries')} — {n}" title={tx('Мои записи о бумаге', 'My entries about the security')} onclick={toggle}><NotebookText size={16} /><small>{n}</small></button>
	{#if open && inline}
		<div bind:this={panel} class="notes" role="region" aria-label="{tx('Мои записи', 'My entries')}: {symbol}">{@render body()}</div>
	{:else if open}
		<Sheet title="{tx('Мои записи', 'My entries')}: {symbol}" onclose={() => (open = false)}><div class="insheet">{@render body()}</div></Sheet>
	{/if}
{/if}

<style>
	.nb {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 2px;
		flex: none;
		min-width: 34px;
		height: 30px;
		padding: 0 4px;
		border: 1px solid var(--line);
		border-radius: var(--r1);
		background: var(--surface);
		color: var(--muted);
		cursor: pointer;
	}
	.nb small {
		font-size: 11px;
		font-weight: 600;
	}
	.nb.on {
		border-color: var(--accent);
		color: var(--accent);
	}
	/* under the row, whatever the row is: a flex line (takes a line of its own), a grid (spans it), a block */
	.notes {
		flex: 0 0 100%;
		grid-column: 1 / -1;
		box-sizing: border-box;
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		margin-top: var(--s2);
		padding: var(--s2);
		border-radius: var(--r2);
		background: var(--surface-2);
		text-align: start;
		cursor: auto;
	}
	.insheet {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.muted {
		margin: 0;
		color: var(--muted);
		font-size: var(--fs-s);
	}
	.foot {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--s2);
		margin: 0;
	}
	.foot a,
	.foot button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-width: 36px;
		height: 34px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--r1);
		background: var(--surface);
		color: var(--link);
		font: inherit;
		font-size: var(--fs-xs);
		text-decoration: none;
		cursor: pointer;
	}
</style>
