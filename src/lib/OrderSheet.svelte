<script lang="ts">
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import Sheet from './Sheet.svelte';
	import { tx } from './i18n.js';

	/**
	 * The order of a screen's blocks (owner 4.12.2026: «в акции множество данных, но последовательность нельзя
	 * менять — хочу свернуть всё и перетащить порядок: то, чем пользуюсь чаще, выше»). The blocks as a list of their
	 * names: a row is dragged by its handle, or moved a step with the arrows; the screen behind follows at once.
	 */
	interface Props {
		items: { key: string; label: string }[];
		onchange: (keys: string[]) => void;
		onreset: () => void;
		onclose: () => void;
	}
	let { items, onchange, onreset, onclose }: Props = $props();

	const H = 52; // a row's height: the drag counts rows by it
	let drag = $state<{ key: string; from: number; dy: number } | null>(null);
	let startY = 0;
	function move(from: number, to: number) {
		if (to < 0 || to >= items.length || to === from) return;
		const keys = items.map((x) => x.key);
		keys.splice(to, 0, keys.splice(from, 1)[0]);
		onchange(keys);
	}
	function down(e: PointerEvent, i: number) {
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		startY = e.clientY;
		drag = { key: items[i].key, from: i, dy: 0 };
	}
	function pmove(e: PointerEvent) {
		if (!drag) return;
		const i = items.findIndex((x) => x.key === drag!.key);
		let dy = e.clientY - startY;
		// passed half a row: the row changes places with its neighbour, and the count starts from the new place
		const steps = Math.trunc(dy / (H / 2));
		const to = Math.max(0, Math.min(items.length - 1, i + (steps > 0 ? Math.ceil(steps / 2) : Math.floor(steps / 2))));
		if (to !== i && Math.abs(dy) > H / 2) {
			move(i, to);
			startY += (to - i) * H;
			dy = e.clientY - startY;
		}
		drag = { ...drag, dy };
	}
	const up = () => (drag = null);
</script>

<Sheet title={tx('Порядок разделов', 'The order of the sections')} onclose={onclose}>
	<p class="note">{tx('Потяни за ручку слева или двигай стрелками. Порядок запоминается на этом устройстве для карточек всех бумаг.', 'Drag by the handle on the left or move with the arrows. The order is kept on this device for the cards of all securities.')}</p>
	<ol>
		{#each items as it, i (it.key)}
			<li class:drag={drag?.key === it.key} style:transform={drag?.key === it.key ? `translateY(${drag.dy}px)` : undefined}>
				<button class="grip" aria-label="{tx('Перетащить', 'Drag')}: {it.label}" onpointerdown={(e) => down(e, i)} onpointermove={pmove} onpointerup={up} onpointercancel={up}><GripVertical size={20} /></button>
				<span class="n">{i + 1}</span>
				<span class="name">{it.label}</span>
				<button class="arrow" disabled={i === 0} aria-label="{tx('Выше', 'Up')}: {it.label}" onclick={() => move(i, i - 1)}><ArrowUp size={18} /></button>
				<button class="arrow" disabled={i === items.length - 1} aria-label="{tx('Ниже', 'Down')}: {it.label}" onclick={() => move(i, i + 1)}><ArrowDown size={18} /></button>
			</li>
		{/each}
	</ol>
	<div class="foot">
		<button class="ghost" onclick={onreset}>{tx('Как было изначально', 'As it was at first')}</button>
		<button class="primary" onclick={onclose}>{tx('Готово', 'Done')}</button>
	</div>
</Sheet>

<style>
	.note {
		margin: 0 0 var(--s2);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	ol {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		grid-template-columns: 40px 22px minmax(0, 1fr) 40px 40px;
		align-items: center;
		height: 52px;
		box-sizing: border-box;
		border-bottom: 1px solid var(--line);
		background: var(--surface);
	}
	li.drag {
		position: relative;
		z-index: 2;
		border-radius: var(--r2);
		border-bottom-color: transparent;
		box-shadow: var(--shadow);
	}
	.grip {
		display: grid;
		place-items: center;
		height: 100%;
		border: none;
		background: none;
		color: var(--muted);
		cursor: grab;
		touch-action: none;
	}
	.n {
		font-size: var(--fs-xs);
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}
	.arrow {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: none;
		color: var(--text);
		cursor: pointer;
	}
	.arrow:disabled {
		opacity: 0.3;
		cursor: default;
	}
	.foot {
		display: flex;
		justify-content: space-between;
		gap: var(--s2);
		margin-top: var(--s3);
	}
	.foot button {
		min-height: 42px;
		padding: 0 var(--s4);
		border-radius: var(--r2);
		font: inherit;
		cursor: pointer;
	}
	.primary {
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 600;
	}
	.ghost {
		border: 1px solid var(--line);
		background: none;
		color: var(--text);
	}
</style>
