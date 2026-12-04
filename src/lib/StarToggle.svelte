<script lang="ts">
	import { tx } from './i18n.js';
	import { longpress } from './longpress.js';
	import PickGlyph from './PickGlyph.svelte';
	import { openListPicker, picked, tapStar, wantPicked } from './picked.svelte.js';

	/**
	 * ☆ / ★ / a flag — a security's mark right in a list (owner 27.11.2026). A tap picks an unpicked security; on a
	 * picked one it opens the choice: a flag of a colour, a list, or the mark taken off (4.12.2026 — flags, and no
	 * unpicking by a stray tap). A long press (or the right button) opens the same choice at once.
	 */
	let { id, origin = 'список', symbol = '' }: { id: number; origin?: string; symbol?: string } = $props();
	$effect(() => wantPicked());
	const on = $derived(picked.ids.has(id));
	const name = $derived(symbol || tx('бумага', 'security'));
</script>

<button
	type="button"
	class="star"
	aria-pressed={on}
	title={on ? tx('Флажок, список или снять отметку', 'A flag, a list, or unpick') : tx('Нажми — отметить; подержи — флажок и список', 'Tap to pick; hold for a flag and a list')}
	use:longpress={() => openListPicker([id], name)}
	aria-label={on ? tx(`${symbol}: отмечена — флажок, список, снять`, `${symbol}: picked — a flag, a list, unpick`) : tx(`Отметить ${symbol}`, `Pick ${symbol}`)}
	onclick={(e) => (e.preventDefault(), e.stopPropagation(), tapStar(id, name, origin))}><PickGlyph {id} /></button
>

<style>
	.star {
		display: inline-grid;
		place-items: center;
		flex: none;
		min-width: 32px;
		min-height: 32px;
		padding: 0;
		border: none;
		background: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}
</style>
