<script lang="ts">
	import { goto } from '$app/navigation';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import PenLine from '@lucide/svelte/icons/pen-line';
	import Lightbulb from '@lucide/svelte/icons/lightbulb';
	import Waypoints from '@lucide/svelte/icons/waypoints';
	import ChartSpline from '@lucide/svelte/icons/chart-spline';
	import ListPlus from '@lucide/svelte/icons/list-plus';
	import StarOff from '@lucide/svelte/icons/star-off';
	import Sheet from './Sheet.svelte';
	import { openComposer } from './journal/screen.svelte.js';
	import { openListPicker, setPicked } from './picked.svelte.js';
	import { tx } from './i18n.js';

	/**
	 * «⋯» over a group of securities (owner 4.12.2026: «хочу, чтобы и над группами избранных были три точки, а там —
	 * возможность сделать операции для всего содержания группы: взять в „Что если“, показать на графике и всё, что
	 * можно сделать ещё»): everything that can be done with one security from its menu, done with all of them at once.
	 */
	interface Props {
		/** the group's name: the sheet's title, and the name of the group of hypotheses made from it */
		label: string;
		items: { id: number; symbol: string }[];
		/** the group is a part of «Отмеченные»: «Снять отметки» is offered */
		unpick?: boolean;
	}
	let { label, items, unpick = false }: Props = $props();
	let open = $state(false);
	const ids = $derived(items.map((x) => x.id));
	const n = $derived(items.length);
	const papers = (k: number) => tx(`${k} ${k % 10 === 1 && k % 100 !== 11 ? 'бумага' : k % 10 >= 2 && k % 10 <= 4 && (k % 100 < 12 || k % 100 > 14) ? 'бумаги' : 'бумаг'}`, `${k} ${k === 1 ? 'security' : 'securities'}`);
	const go = (href: string) => ((open = false), void goto(href));
	function write() {
		open = false;
		openComposer({ links: items.map((x) => ({ type: 'security', id: String(x.id), label: x.symbol })) });
	}
	async function unpickAll() {
		if (!confirm(tx(`Снять отметки: ${papers(n)}? Они уйдут и из списков.`, `Unpick ${papers(n)}? They leave their lists too.`))) return;
		open = false;
		for (const id of ids) await setPicked(id, false, '');
	}
</script>

<button class="dots" aria-haspopup="menu" aria-label="{label}: {tx('действия со всей группой', 'actions on the whole group')}" title={tx('Действия со всей группой', 'Actions on the whole group')} onclick={(e) => (e.stopPropagation(), (open = true))}><Ellipsis size={18} /></button>
{#if open}
	<Sheet title="{label} · {papers(n)}" onclose={() => (open = false)}>
		<nav class="menu" aria-label={label}>
			<button disabled={n < 2} onclick={() => go(`/charts/work?ids=${ids.slice(0, 30).join(',')}&view=map`)}><Waypoints size={20} /><span>{tx('Что если? — карта связей между ними', 'What if? — a map of ties among them')}{#if n < 2}<small>{tx('нужно хотя бы две', 'at least two are needed')}</small>{/if}</span></button>
			<button onclick={() => go(`/charts/work?ids=${ids.slice(0, 30).join(',')}&view=chart`)}><ChartSpline size={20} /><span>{tx('Показать на графике', 'Show on the chart')}{#if n > 8}<small>{tx('линиями — первые 8, остальные в таблице', 'the first 8 as lines, the rest in the table')}</small>{/if}</span></button>
			<hr />
			<button onclick={write}><PenLine size={20} /><span>{tx('Записать в дневник — обо всех', 'Write to the diary — about all')}</span></button>
			<button onclick={() => go(n === 1 ? `/new?security=${ids[0]}` : `/new?securities=${ids.slice(0, 50).join(',')}&gname=${encodeURIComponent(label)}`)}><Lightbulb size={20} /><span>{tx('Гипотезы — одна форма для всех', 'Hypotheses — one form for all')}</span></button>
			<hr />
			<button onclick={() => ((open = false), openListPicker(ids, papers(n)))}><ListPlus size={20} /><span>{tx('В отмеченные: список…', 'To the picked: a list…')}</span></button>
			{#if unpick}<button class="danger" onclick={unpickAll}><StarOff size={20} /><span>{tx('Снять отметки со всех', 'Unpick all')}</span></button>{/if}
		</nav>
	</Sheet>
{/if}

<style>
	.dots {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 34px;
		height: 30px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: var(--r1);
		background: var(--surface);
		color: var(--muted);
		cursor: pointer;
	}
	.menu {
		display: grid;
		gap: 2px;
	}
	.menu button {
		display: flex;
		align-items: center;
		gap: var(--s3);
		min-height: 48px;
		padding: 0 var(--s3);
		border: none;
		border-radius: var(--r2);
		background: none;
		color: var(--text);
		font: inherit;
		font-size: var(--fs-m);
		text-align: start;
		cursor: pointer;
	}
	.menu button:active {
		background: var(--surface-2);
	}
	.menu button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.menu span {
		flex: 1;
		min-width: 0;
	}
	.menu small {
		display: block;
		color: var(--muted);
		font-size: var(--fs-xs);
	}
	.menu hr {
		width: 100%;
		margin: 4px 0;
		border: none;
		border-top: 1px solid var(--line);
	}
	.danger {
		color: var(--down) !important;
	}
</style>
