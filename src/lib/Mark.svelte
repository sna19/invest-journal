<script lang="ts">
	import { COLORS, isIcon, isText, markText, type MarkDef, type SecurityMark } from './marks.js';
	import { MARK_ICONS } from './markIcons.js';
	import { lang } from './i18n.js';
	import { showToast } from './toast.svelte.js';

	/**
	 * One mark (30.11.2026). In a list it is small and answers a tap or the mouse with its meaning: the hint on a
	 * computer, a line at the bottom on the phone — the quick reference the owner asked for.
	 */
	let { def, state = null, size = 18, quiet = false, say }: { def: MarkDef; state?: SecurityMark | null; size?: number; quiet?: boolean; say?: string } = $props();
	const text = $derived(say ?? markText(def, state, lang() === 'en'));
	const hex = $derived(COLORS[def.color]?.hex ?? COLORS.slate.hex);
	const Icon = $derived(isIcon(def.glyph) ? MARK_ICONS[def.glyph.slice(2)] : null);
	const letters = $derived(isText(def.glyph));
	// planned, not held: the same sign as a dashed outline
	const planned = $derived(state?.s === 'plan_buy');
	const solid = $derived(def.frame !== 'none' && def.fill === 'solid' && !planned && (letters || !!Icon));
	const n = $derived([...def.glyph].length);
	// a diamond leaves less room inside than a circle or a square
	const k = $derived(def.frame === 'diamond' ? 0.84 : 1);

	function tell(e: MouseEvent) {
		if (quiet) return;
		e.stopPropagation();
		e.preventDefault();
		showToast(text);
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<span
	class="mark {def.frame}"
	class:solid
	class:planned
	class:sell={state?.s === 'plan_sell'}
	class:pic={!letters && !Icon}
	style:--c={hex}
	style:--z="{size}px"
	style:font-size="{letters ? Math.round(size * k * (n <= 1 ? 0.62 : n === 2 ? 0.5 : 0.4)) : Math.round(size * k * (def.frame === 'none' ? 0.9 : 0.66))}px"
	title={text}
	role="img"
	aria-label={text}
	onclick={tell}
>
	{#if Icon}<Icon size={Math.round(size * k * (def.frame === 'none' ? 0.92 : 0.66))} strokeWidth={2.25} />{:else}{def.glyph}{/if}
</span>

<style>
	.mark {
		position: relative;
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
		width: var(--z);
		height: var(--z);
		border: 1.5px solid var(--c);
		color: var(--c);
		font-weight: 700;
		font-style: normal;
		line-height: 1;
		letter-spacing: -0.03em;
		white-space: nowrap;
		vertical-align: middle;
		cursor: default;
		user-select: none;
		-webkit-user-select: none;
	}
	.circle {
		border-radius: 50%;
	}
	.square {
		border-radius: 4px;
	}
	.none {
		border-color: transparent;
	}
	/* a strategy: a square stood on its corner, drawn behind the glyph so that the glyph stays upright */
	.diamond {
		isolation: isolate;
		border-color: transparent;
	}
	.diamond::before {
		content: '';
		position: absolute;
		inset: 7%;
		z-index: -1;
		box-sizing: border-box;
		border: 1.5px solid var(--c);
		border-radius: 3px;
		transform: rotate(45deg);
	}
	.diamond.solid {
		background: none;
	}
	.diamond.solid::before {
		background: var(--c);
	}
	.solid {
		background: var(--c);
		color: #fff;
	}
	.planned {
		border-style: dashed;
		border-color: var(--c);
	}
	.pic {
		font-weight: 400;
		letter-spacing: 0;
	}
	/* held and to be sold: a small red corner */
	.sell::after {
		content: '';
		position: absolute;
		top: -2px;
		right: -2px;
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--down);
		box-shadow: 0 0 0 1px var(--surface);
	}
</style>
