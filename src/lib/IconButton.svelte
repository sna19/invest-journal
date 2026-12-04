<script lang="ts">
	import type { Component } from 'svelte';

	/**
	 * The one icon button of the app (owner 4.12.2026: «кнопки управления — графические иконки: это сэкономит место и
	 * уменьшит информационную нагрузку»; and the rule of one common widget). A control that acts on an item — edit,
	 * reply, archive, add, clear, open — is this: an icon with its name for the screen reader and for a held finger
	 * or a pointing mouse. Which icon stands for which action is in `actions.ts` — the same one everywhere.
	 * Decisions («Продал», «Держу — потому что…») and a screen's main action keep their words.
	 */
	interface Props {
		icon: Component<{ size?: number | string }>;
		/** the action's name: read aloud, and shown as the hint unless `hint` says more */
		label: string;
		hint?: string;
		/** a link instead of a button */
		href?: string;
		onclick?: (e: MouseEvent) => void;
		disabled?: boolean;
		tone?: 'danger' | 'accent';
		/** with a border and a surface: on a toolbar that lies on the page itself */
		framed?: boolean;
		/** a switch: on or off */
		pressed?: boolean;
		/** a number beside the icon (how many it concerns) */
		count?: number | null;
		spin?: boolean;
		size?: number;
	}
	let { icon: Icon, label, hint, href, onclick, disabled = false, tone, framed = false, pressed, count = null, spin = false, size = 18 }: Props = $props();
</script>

{#if href && !disabled}
	<a class="ib {tone ?? ''}" class:framed class:spin class:wide={count !== null} {href} aria-label={label} title={hint ?? label} {onclick}><Icon {size} />{#if count !== null}<small>{count}</small>{/if}</a>
{:else}
	<button type="button" class="ib {tone ?? ''}" class:framed class:spin class:on={pressed} class:wide={count !== null} {disabled} aria-label={label} aria-pressed={pressed} title={hint ?? label} {onclick}><Icon {size} />{#if count !== null}<small>{count}</small>{/if}</button>
{/if}

<style>
	.ib {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 3px;
		flex: none;
		box-sizing: border-box;
		min-width: 36px;
		height: 34px;
		padding: 0;
		border: none;
		border-radius: var(--r1);
		background: none;
		color: var(--muted);
		font: inherit;
		text-decoration: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}
	.ib.wide {
		padding: 0 8px;
	}
	.ib small {
		font-size: var(--fs-xs);
		font-weight: 600;
	}
	.ib:hover,
	.ib:active {
		background: var(--surface-2);
		color: var(--text);
	}
	.ib:focus-visible {
		outline: 2px solid var(--link);
		outline-offset: 1px;
	}
	.ib.framed {
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
	}
	.ib.on {
		background: var(--text);
		color: var(--bg);
	}
	.ib.danger {
		color: var(--down);
	}
	.ib.accent {
		color: var(--link);
	}
	.ib:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.ib:disabled:hover {
		background: none;
		color: var(--muted);
	}
	.ib.framed:disabled:hover {
		background: var(--surface);
	}
	.ib.spin :global(svg) {
		animation: ib-turn 1s linear infinite;
	}
	@keyframes ib-turn {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.ib.spin :global(svg) {
			animation-duration: 3s;
		}
	}
</style>
