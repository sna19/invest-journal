<script lang="ts">
	import TopBar from '#lib/TopBar.svelte';
	import Feed from '#lib/journal/Feed.svelte';
	import NextSteps from '#lib/journal/NextSteps.svelte';
	import GoalStrip from '#lib/GoalStrip.svelte';
	import { page } from '$app/state';
	import { tx } from '#lib/i18n.js';

	import { hrefOf } from '#lib/journal/screen.svelte.js';

	/** T-032 Д-07: the whole diary — every entry, newest first, by days; the filters and the search in the address */
	const scope = $derived(page.url.searchParams.get('scope'));
	// whose diary it is, when the address narrows it to a place: the feed's answer brings the name
	let place = $state<{ type: string; id: string; label: string } | null>(null);
	$effect(() => {
		if (!scope) place = null;
	});
</script>

<svelte:head><title>{tx('Дневник', 'Diary')}</title></svelte:head>

<TopBar title={tx('Дневник', 'Diary')} help="journal.screen" back={{ href: '/more', label: tx('Ещё', 'More') }} />
<!-- the first screen: what the year is for, then where I stopped (owner 3.12.2026) -->
{#if !scope}<GoalStrip /><NextSteps />{/if}
<!-- ?scope=security:12 — the diary of one place: the menu on top and a security's «⋯» lead here -->
{#if scope && place}
	<p class="place">
		<span>{tx('Дневник', 'The diary of')}: <b>{place.label}</b></span>
		{#if hrefOf(place.type, place.id)}<a href={hrefOf(place.type, place.id)}>{tx('Открыть', 'Open')} →</a>{/if}
		<a class="all" href="/journal">{tx('Весь дневник', 'The whole diary')}</a>
	</p>
{/if}
{#key scope}<Feed full {scope} links={place ? [place] : []} onplace={(p) => (place = p)} />{/key}

<style>
	.place {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 14px;
		max-width: 720px;
		box-sizing: border-box;
		margin: 0 0 var(--s3);
		padding: var(--s2) var(--s3);
		border-radius: var(--r2);
		background: var(--surface);
		font-size: var(--fs-s);
	}
	.place span {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.place a {
		color: var(--link);
		text-decoration: none;
		white-space: nowrap;
	}
</style>
