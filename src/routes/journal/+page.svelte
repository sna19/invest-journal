<script lang="ts">
	import TopBar from '#lib/TopBar.svelte';
	import Feed from '#lib/journal/Feed.svelte';
	import NextSteps from '#lib/journal/NextSteps.svelte';
	import GoalStrip from '#lib/GoalStrip.svelte';
	import { page } from '$app/state';
	import { tx } from '#lib/i18n.js';

	/** T-032 Д-07: the whole diary — every entry, newest first, by days; the filters and the search in the address */
</script>

<svelte:head><title>{tx('Дневник', 'Diary')}</title></svelte:head>

<TopBar title={tx('Дневник', 'Diary')} help="journal.screen" back={{ href: '/more', label: tx('Ещё', 'More') }} />
<!-- the first screen: what the year is for, then where I stopped (owner 3.12.2026) -->
{#if !page.url.searchParams.get('scope')}<GoalStrip /><NextSteps />{/if}
<!-- ?scope=security:12 — the diary of one place: the menu on top and a security's «⋯» lead here -->
{#key page.url.searchParams.get('scope')}<Feed full scope={page.url.searchParams.get('scope')} />{/key}
