<script lang="ts">
	import Mark from './Mark.svelte';
	import { DIVIDEND, loadMarks, marks, traits, wantTraits } from './marks.svelte.js';
	import { showToast } from './toast.svelte.js';
	import { markText } from './marks.js';
	import { lang, loc, tx } from './i18n.js';
	import PickGlyph from './PickGlyph.svelte';
	import { picked, wantPicked } from './picked.svelte.js';

	/**
	 * The marks of a security, wherever it is listed: the portfolios that hold or plan it, the hypotheses it is in.
	 * `not` — what the screen itself already says: a mark's key («portfolio:3») or a kind («group», «system»).
	 */
	let { id, not = [], max = 3 }: { id: number; not?: string[]; max?: number } = $props();
	$effect(() => {
		loadMarks();
		wantTraits(id);
		// 4.12.2026: the owner's flag stands beside the name wherever the security is listed
		wantPicked();
	});
	// a high dividend yield: the security's own mark, with the figure in its hint
	const dy = $derived(marks.defs[DIVIDEND]?.show && !not.includes('dividend') ? traits[id]?.dy : undefined);
	const dyText = $derived(
		dy === undefined
			? ''
			: `${tx('Высокие дивиденды', 'High dividends')}: ${dy.toLocaleString(loc(), { maximumFractionDigits: 1 })}% ${tx('за 12 мес.', 'over 12 months')}${dy >= 10 ? tx(' — очень много: проверь, не разовая ли выплата и выдержит ли её прибыль', ' — very high: check for a one-off payment and whether the profit covers it') : ''}`
	);
	const list = $derived((marks.bySecurity[id] ?? []).filter((m) => marks.defs[m.k] && !not.some((x) => m.k === x || m.k.startsWith(x + ':'))));
	const more = $derived(list.slice(max));

	function rest(e: MouseEvent) {
		e.stopPropagation();
		e.preventDefault();
		showToast(more.map((m) => markText(marks.defs[m.k], m, lang() === 'en')).join(' · '));
	}
</script>

{#if picked.flags[id] && !not.includes('flag')}<span class="pf" title={picked.flagNames[picked.flags[id]] ?? tx('Флажок', 'A flag')}><PickGlyph {id} size={15} flagOnly /></span>{/if}
{#if list.length || dy !== undefined}
	<span class="marks">
		{#if dy !== undefined}<Mark def={marks.defs[DIVIDEND]} say={dyText} />{/if}
		{#each list.slice(0, max) as m (m.k + m.s)}<Mark def={marks.defs[m.k]} state={m} />{/each}
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		{#if more.length}<span class="more" title={more.map((m) => markText(marks.defs[m.k], m, lang() === 'en')).join('\n')} onclick={rest}>+{more.length}</span>{/if}
	</span>
{/if}

<style>
	.pf {
		display: inline-flex;
		margin-inline: 2px;
		vertical-align: -2px;
	}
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
