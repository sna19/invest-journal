<script lang="ts">
	import Flag from '@lucide/svelte/icons/flag';
	import { flagHex } from './flags.js';
	import { picked } from './picked.svelte.js';

	/**
	 * What stands for a security's mark, the same everywhere (4.12.2026): ☆ — not picked, ★ — picked, a flag of its
	 * colour — picked with a flag. `flagOnly` — beside a security's name in a list: only the flag, the star has its
	 * own button.
	 */
	let { id, size = 18, flagOnly = false }: { id: number; size?: number; flagOnly?: boolean } = $props();
	const flag = $derived(picked.flags[id]);
	const on = $derived(picked.ids.has(id));
</script>

{#if flag}<span class="f" style:color={flagHex(flag)}><Flag {size} fill="currentColor" /></span>{:else if !flagOnly}<span class="s" class:on>{on ? '★' : '☆'}</span>{/if}

<style>
	.f {
		display: inline-grid;
		place-items: center;
		vertical-align: -3px;
	}
	.s {
		font-size: 1.15rem;
		line-height: 1;
		color: var(--muted);
	}
	.s.on {
		color: var(--warn-text, #b8860b);
	}
</style>
