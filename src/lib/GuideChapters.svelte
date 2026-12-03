<script lang="ts">
	import { onMount, tick } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

	/**
	 * The chapters of a guide (guides/<set>): a numbered list, one open at a time, read as a page of a book. Used by
	 * «Налоги → Азбука» and «Стратегии → Азбука»; the open chapter is the page's to keep in its address.
	 */
	interface Chapter {
		key: string;
		n: number;
		title: string;
		html: string;
	}
	let { set, open = $bindable(null), onchange }: { set: string; open?: string | null; onchange?: () => void } = $props();
	let chapters = $state<Chapter[] | null>(null);
	onMount(async () => {
		chapters = await fetch(`/api/guides?set=${set}`)
			.then((r) => (r.ok ? r.json() : null))
			.then((j) => j?.chapters ?? [])
			.catch(() => []);
		// a chapter asked for in the address: brought into view
		if (open) {
			await tick();
			document.getElementById(`ch-${open}`)?.scrollIntoView({ block: 'start' });
		}
	});
	function toggle(key: string) {
		open = open === key ? null : key;
		onchange?.();
	}
</script>

{#if chapters === null}
	<p class="muted">…</p>
{:else}
	<ol class="chapters">
		{#each chapters as c (c.key)}
			<li id="ch-{c.key}" class:open={open === c.key}>
				<button aria-expanded={open === c.key} onclick={() => toggle(c.key)}>
					<i>{c.n}</i><span>{c.title}</span><ChevronDown size={18} />
				</button>
				{#if open === c.key}<div class="text">{@html c.html}</div>{/if}
			</li>
		{/each}
	</ol>
{/if}

<style>
	.muted {
		color: var(--muted);
	}
	.chapters {
		display: grid;
		gap: var(--s2);
		max-width: 680px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.chapters li {
		border-radius: var(--r2);
		background: var(--surface);
		scroll-margin-top: 12px;
	}
	.chapters button {
		display: grid;
		grid-template-columns: 28px minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--s2);
		width: 100%;
		min-height: 52px;
		padding: var(--s2) var(--s4);
		border: none;
		background: none;
		color: var(--text);
		font-size: var(--fs-m);
		font-weight: 600;
		text-align: start;
		cursor: pointer;
	}
	.chapters i {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--surface-2);
		font-size: var(--fs-xs);
		font-style: normal;
		font-weight: 700;
	}
	.chapters li.open i {
		background: var(--text);
		color: var(--bg);
	}
	.chapters button :global(svg) {
		color: var(--muted);
		transition: transform 0.15s;
	}
	.chapters li:not(.open) button :global(svg) {
		transform: rotate(-90deg);
	}
	.text {
		padding: 0 var(--s4) var(--s4);
		font-size: var(--fs-m);
		line-height: 1.55;
		overflow-wrap: anywhere;
	}
	.text :global(p) {
		margin: 0 0 var(--s3);
	}
	.text :global(ol),
	.text :global(ul) {
		margin: 0 0 var(--s3);
		padding-inline-start: 22px;
	}
	.text :global(li) {
		margin-bottom: 4px;
		background: none;
	}
	.text :global(table) {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--fs-s);
	}
	.text :global(th),
	.text :global(td) {
		padding: 6px 8px 6px 0;
		border-bottom: 1px solid var(--line);
		text-align: start;
		vertical-align: top;
	}
	.text :global(a) {
		color: var(--link);
	}
</style>
