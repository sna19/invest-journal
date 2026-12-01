<script lang="ts">
	import Mark from './Mark.svelte';
	import { COLORS } from './marks.js';
	import { loadMarks, marks } from './marks.svelte.js';
	import { money } from './portfolio.js';
	import { loc, tx } from './i18n.js';

	/**
	 * The strategies' shares as one whole split into parts (1.12.2026), with the legend that names each part: its
	 * sign, its share, its budget. The gap between the parts does the separating; the grey part has no strategy.
	 */
	interface Row {
		id: number;
		name: string;
		color: string | null;
		sharePct: number;
		value: number;
		targetPct: number | null;
		targetKind: 'target' | 'max';
	}
	let { rows, currency, values = false }: { rows: Row[]; currency: string; values?: boolean } = $props();
	$effect(() => {
		loadMarks();
	});
	const hex = (c: string | null) => COLORS[c ?? '']?.hex ?? '#8a909a';
	const pct = (x: number, d = 1) => x.toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
	const live = $derived(rows.filter((r) => r.value > 0));
</script>

<div class="bar" role="img" aria-label={live.map((r) => `${r.name} ${pct(r.sharePct)}`).join(', ')}>
	{#each live as r (r.id)}<span style:flex-grow={r.sharePct} style:background={hex(r.color)} title="{r.name}: {pct(r.sharePct)} · {money(r.value, currency)}"></span>{/each}
</div>
<ul class="legend">
	{#each rows as r (r.id)}
		{@const def = marks.defs[`strategy:${r.id}`]}
		<li>
			{#if def}<Mark {def} size={18} quiet />{:else}<i style:background={hex(r.color)}></i>{/if}
			<span>{r.name}</span>
			<b>{pct(r.sharePct)}</b>
			<span class="muted small">{#if values}{money(r.value, currency)}{:else if r.targetPct !== null}{r.targetKind === 'max' ? tx('потолок', 'ceiling') : tx('доля', 'share')} {pct(r.targetPct, r.targetPct % 1 ? 1 : 0)}{/if}</span>
		</li>
	{/each}
</ul>

<style>
	.bar {
		display: flex;
		gap: 2px;
		height: 14px;
		margin-bottom: var(--s3);
	}
	.bar span {
		min-width: 3px;
		flex-basis: 0;
	}
	.bar span:first-child {
		border-radius: 4px 0 0 4px;
	}
	.bar span:last-child {
		border-radius: 0 4px 4px 0;
	}
	.bar span:only-child {
		border-radius: 4px;
	}
	.legend {
		display: grid;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.legend li {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr) auto 88px;
		align-items: center;
		gap: var(--s2);
	}
	.legend b {
		font-variant-numeric: tabular-nums;
		text-align: end;
	}
	.legend .small {
		font-size: var(--fs-xs);
		text-align: end;
	}
	.muted {
		color: var(--muted);
	}
	.legend i {
		justify-self: center;
		width: 10px;
		height: 10px;
		border-radius: 50%;
	}
</style>
