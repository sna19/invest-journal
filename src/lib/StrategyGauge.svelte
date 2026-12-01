<script lang="ts">
	import { budgetState } from './strategies.js';

	/**
	 * A strategy's budget as a thing (owner 1.12.2026: «в виде наполненного кувшина или зашкаливающего градусника»).
	 * A share to hold is a jug: it fills to the brim and spills when there is more than meant. A ceiling (a speculation
	 * budget) is a thermometer: the mercury climbs to the mark, and past it — off the scale. The words next to it say
	 * the same; the picture alone never carries the state.
	 */
	let { fill, kind, color = '#1f5fd1', size = 52, label }: { fill: number | null; kind: 'target' | 'max'; color?: string; size?: number; label: string } = $props();
	const f = $derived(Math.max(0, fill ?? 0));
	const state = $derived(budgetState(fill, kind));
	// the jug: the bottom of the belly at 46, the brim at 8
	const jugY = $derived(46 - Math.min(f, 1) * 38);
	// the thermometer: zero at 35, the ceiling's mark at 15, the top of the tube at 5 (one and a half ceilings)
	const hotY = $derived(35 - Math.min(f, 1.5) * 20);
	const uid = `g${Math.random().toString(36).slice(2)}`;
</script>

<svg class="gauge {kind} {state}" viewBox="0 0 44 52" width={(size * 44) / 52} height={size} role="img" aria-label={label} style:--c={color}>
	<title>{label}</title>
	{#if kind === 'target'}
		<defs>
			<clipPath id={uid}><path d="M15 6H29L28 13C36 18 37 26 36 36C35.5 43 32 47 22 47C12 47 8.5 43 8 36C7 26 8 18 16 13Z" /></clipPath>
		</defs>
		<path class="track" d="M15 6H29L28 13C36 18 37 26 36 36C35.5 43 32 47 22 47C12 47 8.5 43 8 36C7 26 8 18 16 13Z" />
		<g clip-path="url(#{uid})">
			<rect class="liquid" x="0" y={jugY} width="44" height={52 - jugY} />
			{#if f > 0.02 && f < 1}<path class="shine" d="M0 {jugY}H44" />{/if}
		</g>
		{#if state === 'over'}
			<!-- more than meant: it runs over the brim -->
			<path class="spill" d="M15.5 6.5C11 6.5 9.5 10 9 14" />
			<circle class="drop" cx="7.6" cy="19.5" r="1.7" />
			<circle class="drop" cx="5.2" cy="25.5" r="1.3" />
		{/if}
		<path class="glass" d="M15 6H29L28 13C36 18 37 26 36 36C35.5 43 32 47 22 47C12 47 8.5 43 8 36C7 26 8 18 16 13Z" />
		<path class="glass" d="M13 6H31" />
		<path class="glass handle" d="M30.5 15.5C40 13.5 42.5 27 35.8 31.5" />
	{:else}
		<path class="track" d="M18 9a4 4 0 0 1 8 0V34.2a8.5 8.5 0 1 1-8 0Z" />
		<circle class="mercury" cx="22" cy="41.5" r="5.6" />
		<rect class="mercury col" x="20" y={hotY} width="4" height={38 - hotY} rx="2" />
		<path class="glass" d="M18 9a4 4 0 0 1 8 0V34.2a8.5 8.5 0 1 1-8 0Z" />
		<!-- the ceiling -->
		<path class="mark" d="M27.5 15H34M10 15H16.5" />
		<path class="tick" d="M27.5 25H31M27.5 35H31" />
		{#if f >= 1.5}
			<!-- off the scale -->
			<path class="burst" d="M22 2.6V0.4M15.6 4.4L13.8 2.8M28.4 4.4L30.2 2.8" />
		{/if}
	{/if}
</svg>

<style>
	.gauge {
		flex: none;
		overflow: visible;
	}
	.track {
		fill: var(--surface-2);
	}
	.glass {
		fill: none;
		stroke: var(--muted);
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.liquid {
		fill: var(--c);
		transition: y 0.4s, height 0.4s;
	}
	.shine {
		stroke: var(--surface);
		stroke-width: 1;
		opacity: 0.55;
	}
	.spill {
		fill: none;
		stroke: var(--c);
		stroke-width: 2.4;
		stroke-linecap: round;
	}
	.drop {
		fill: var(--c);
	}
	/* a ceiling's state is a status, not the strategy's colour: calm, near, over */
	.mercury {
		fill: var(--up);
		transition: y 0.4s, height 0.4s;
	}
	.near .mercury {
		fill: #c98500;
	}
	.over .mercury {
		fill: var(--down);
	}
	.mark {
		stroke: var(--text);
		stroke-width: 1.6;
		stroke-linecap: round;
	}
	.tick {
		stroke: var(--muted);
		stroke-width: 1;
		stroke-linecap: round;
	}
	.burst {
		stroke: var(--down);
		stroke-width: 1.6;
		stroke-linecap: round;
	}
	@media (prefers-reduced-motion: reduce) {
		.liquid,
		.mercury {
			transition: none;
		}
	}
</style>
