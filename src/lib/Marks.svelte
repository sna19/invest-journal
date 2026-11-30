<script lang="ts">
	import Mark from './Mark.svelte';
	import { loadMarks, marks } from './marks.svelte.js';
	import { showToast } from './toast.svelte.js';
	import { markText } from './marks.js';
	import { lang } from './i18n.js';

	/**
	 * The marks of a security, wherever it is listed: the portfolios that hold or plan it, the hypotheses it is in.
	 * `not` — what the screen itself already says: a mark's key («portfolio:3») or a kind («group», «system»).
	 */
	let { id, not = [], max = 3 }: { id: number; not?: string[]; max?: number } = $props();
	$effect(() => {
		loadMarks();
	});
	const list = $derived((marks.bySecurity[id] ?? []).filter((m) => marks.defs[m.k] && !not.some((x) => m.k === x || m.k.startsWith(x + ':'))));
	const more = $derived(list.slice(max));

	function rest(e: MouseEvent) {
		e.stopPropagation();
		e.preventDefault();
		showToast(more.map((m) => markText(marks.defs[m.k], m, lang() === 'en')).join(' · '));
	}
</script>

{#if list.length}
	<span class="marks">
		{#each list.slice(0, max) as m (m.k + m.s)}<Mark def={marks.defs[m.k]} state={m} />{/each}
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		{#if more.length}<span class="more" title={more.map((m) => markText(marks.defs[m.k], m, lang() === 'en')).join('\n')} onclick={rest}>+{more.length}</span>{/if}
	</span>
{/if}

<style>
	.marks {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 3px;
		margin: 0 4px;
		vertical-align: middle;
	}
	.more {
		font-size: 11px;
		font-weight: 600;
		color: var(--muted);
	}
</style>
