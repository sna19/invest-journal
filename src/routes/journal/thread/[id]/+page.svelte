<script lang="ts">
	import { page } from '$app/state';
	import TopBar from '#lib/TopBar.svelte';
	import Entry, { type EntryData } from '#lib/journal/Entry.svelte';
	import { journalVersion } from '#lib/journal/screen.svelte.js';
	import { tx } from '#lib/i18n.js';

	/**
	 * A thread at its own address (owner 4.12.2026: «я хочу, чтобы это был общий отовсюду, чтобы я мог увидеть»): the
	 * entry that began it and every answer, unfolded. Any of its entries' numbers opens it.
	 */
	let e = $state<EntryData | null>(null);
	let missing = $state(false);
	async function load() {
		const r = await fetch(`/api/journal/${page.params.id}?thread=1`).catch(() => null);
		if (r?.ok) e = await r.json();
		else missing = true;
	}
	$effect(() => {
		void page.params.id;
		void journalVersion.n;
		void load();
	});
</script>

<svelte:head><title>{tx('Тема дневника', 'A diary thread')}</title></svelte:head>
<TopBar title={tx('Тема', 'Thread')} help="journal.threads" back={{ href: '/journal', label: tx('Дневник', 'Diary') }} />

{#if missing}
	<p class="muted">{tx('Такой записи нет.', 'No such entry.')}</p>
{:else if e}
	<Entry {e} whole onchange={load} />
{:else}
	<div class="skeleton"></div>
{/if}

<style>
	.muted {
		color: var(--muted);
	}
</style>
