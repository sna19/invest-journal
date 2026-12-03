<script lang="ts">
	/**
	 * A map of words (owner 3.12.2026: «wordmap тегов, красиво и визуализированно»): each tag is a word, the more is
	 * tied to it the larger it stands, its colour is its group's. The words are laid from the middle outwards along a
	 * spiral, the heaviest first, none over another; the same words always fall the same way. Each word is a button.
	 */
	export interface Word {
		key: string;
		text: string;
		weight: number;
		color: string;
	}
	interface Props {
		words: Word[];
		selected: string | null;
		onpick: (key: string) => void;
		label: string;
	}
	let { words, selected, onpick, label }: Props = $props();

	let box: HTMLDivElement;
	let W = $state(0);
	interface Placed extends Word {
		x: number;
		y: number;
		w: number;
		h: number;
		size: number;
	}
	let placed = $state<Placed[]>([]);
	let H = $state(0);

	function lay(list: Word[], width: number): { items: Placed[]; height: number } {
		if (!list.length || width < 80) return { items: [], height: 0 };
		const ctx = document.createElement('canvas').getContext('2d')!;
		const family = getComputedStyle(box).fontFamily;
		const sorted = [...list].sort((a, b) => b.weight - a.weight || a.text.localeCompare(b.text));
		const top = sorted[0].weight;
		const low = sorted.at(-1)!.weight;
		const MIN = 13;
		let max = width < 520 ? 34 : 46;
		// the cloud is wider than tall on a desk and taller than wide on a phone, where the width is what is short
		const stretch = Math.max(0.62, Math.min(2.1, width / 430));
		let items: Placed[] = [];
		let bounds = { x0: 0, y0: 0, x1: 0, y1: 0 };
		for (let attempt = 0; attempt < 12; attempt++) {
			items = [];
			for (const word of sorted) {
				const size = Math.round(MIN + (max - MIN) * (top === low ? 0.45 : Math.sqrt((word.weight - low) / (top - low))));
				ctx.font = `700 ${size}px ${family}`;
				const w = Math.ceil(ctx.measureText(word.text).width) + 12;
				const h = Math.ceil(size * 1.25) + 6;
				// small steps along the spiral: the words stand close, as in a printed map of words
				for (let k = 0; k < 9000; k++) {
					const a = k * 0.17;
					const r = 0.9 * a;
					const x = r * Math.cos(a) * stretch - w / 2;
					const y = r * Math.sin(a) - h / 2;
					if (!items.some((p) => x < p.x + p.w + 2 && x + w + 2 > p.x && y < p.y + p.h + 2 && y + h + 2 > p.y)) {
						items.push({ ...word, x, y, w, h, size });
						break;
					}
				}
			}
			bounds = { x0: Math.min(...items.map((p) => p.x)), y0: Math.min(...items.map((p) => p.y)), x1: Math.max(...items.map((p) => p.x + p.w)), y1: Math.max(...items.map((p) => p.y + p.h)) };
			if (bounds.x1 - bounds.x0 <= width || max <= 16) break;
			max = Math.max(16, Math.round(max * 0.88));
		}
		// still wider than the screen: the whole map is drawn smaller rather than cut
		const k = Math.min(1, width / (bounds.x1 - bounds.x0));
		const left = (width - (bounds.x1 - bounds.x0) * k) / 2;
		return {
			items: items.map((p) => ({ ...p, x: left + (p.x - bounds.x0) * k, y: (p.y - bounds.y0) * k, w: p.w * k, h: p.h * k, size: Math.max(11, p.size * k) })),
			height: Math.ceil((bounds.y1 - bounds.y0) * k)
		};
	}
	$effect(() => {
		const out = lay(words, W);
		placed = out.items;
		H = out.height;
	});
</script>

<div class="wc" bind:this={box} bind:clientWidth={W} style:height="{H}px" role="group" aria-label={label}>
	{#each placed as p (p.key)}
		<button
			class:on={selected === p.key}
			class:dim={selected !== null && selected !== p.key}
			style:left="{p.x}px"
			style:top="{p.y}px"
			style:width="{p.w}px"
			style:height="{p.h}px"
			style:font-size="{p.size}px"
			style:--c={p.color}
			aria-pressed={selected === p.key}
			aria-label="{p.text}: {p.weight}"
			title="{p.text} · {p.weight}"
			onclick={() => onpick(p.key)}>{p.text}</button
		>
	{/each}
</div>

<style>
	.wc {
		position: relative;
		width: 100%;
		min-height: 40px;
		transition: height 0.2s;
	}
	button {
		position: absolute;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0;
		border: none;
		border-radius: 10px;
		background: none;
		/* the group's colour, drawn towards the ink of the theme so that it reads on a light and on a dark screen */
		color: color-mix(in oklab, var(--c) 80%, var(--text));
		font-weight: 700;
		line-height: 1;
		white-space: nowrap;
		cursor: pointer;
		transition:
			opacity 0.2s,
			background 0.15s,
			transform 0.15s;
	}
	button:hover {
		background: color-mix(in oklab, var(--c) 12%, transparent);
	}
	button:active {
		transform: scale(0.96);
	}
	button.on {
		background: color-mix(in oklab, var(--c) 16%, transparent);
		box-shadow: inset 0 0 0 1.5px var(--c);
	}
	button.dim {
		opacity: 0.4;
	}
	button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}
</style>
