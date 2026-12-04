<script lang="ts">
	import TrendingUp from '@lucide/svelte/icons/trending-up';
	import TrendingDown from '@lucide/svelte/icons/trending-down';
	import Minus from '@lucide/svelte/icons/minus';
	import HelpIcon from './HelpIcon.svelte';
	import { loc, tx } from './i18n.js';
	import { TREND_RULE, TREND_SPEEDS, type TrendSpeed, type TrendView } from './trend.js';

	/**
	 * The trend of a security at both speeds, in one line each (owner 4.12.2026: «сигнал смены тренда — важное
	 * событие»): where the price stands against the lines the trend rules judge by, and since when. The same
	 * definition the signals use (lib/trend.ts) — shown where the chart is, whether a strategy watches it or not.
	 */
	let { securityId }: { securityId: number } = $props();
	let t = $state<Record<TrendSpeed, TrendView | null> | null>(null);
	$effect(() => {
		const id = securityId;
		t = null;
		fetch(`/api/securities/${id}/trend`)
			.then((r) => (r.ok ? r.json() : null))
			.then((j) => id === securityId && (t = j))
			.catch(() => {});
	});
	const NAME: Record<TrendSpeed, [string, string]> = { long: ['Долгий', 'Long'], swing: ['Быстрый', 'Fast'] };
	const STATE: Record<TrendView['state'], [string, string]> = {
		up: ['вверх', 'up'],
		down: ['вниз', 'down'],
		early_up: ['ранний разворот вверх', 'an early turn up'],
		early_down: ['ранний разворот вниз', 'an early turn down'],
		unclear: ['цена только что пересекла линию — рано судить', 'the price has just crossed the line — too early to tell']
	};
	const d = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
</script>

{#if t && (t.long || t.swing)}
	<dl class="trend" aria-label={tx('Тренд', 'Trend')}>
		{#each TREND_SPEEDS as sp (sp)}
			{@const v = t[sp]}
			{#if v}
				{@const up = v.state === 'up' || v.state === 'early_up'}
				<div class:up class:down={v.state === 'down' || v.state === 'early_down'}>
					<dt>{tx(...NAME[sp])} <small>EMA{TREND_RULE[sp].fast}/{TREND_RULE[sp].slow}</small></dt>
					<dd>
						<span class="st">{#if v.state === 'unclear'}<Minus size={15} />{:else if up}<TrendingUp size={15} />{:else}<TrendingDown size={15} />{/if} {tx(...STATE[v.state])}</span>
						<span class="muted">{v.gapPct > 0 ? '+' : ''}{v.gapPct.toLocaleString(loc(), { maximumFractionDigits: 1 })}% {tx('к', 'to')} EMA{TREND_RULE[sp].slow}{#if v.turn}{' · '}{tx('с', 'since')} {d(v.turn.since)}{/if}</span>
					</dd>
				</div>
			{/if}
		{/each}
		<HelpIcon topicKey="signals.trend" label={tx('смена тренда', 'a turn of the trend')} />
	</dl>
{/if}

<style>
	.trend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 16px;
		margin: 0 0 var(--s2);
		font-size: var(--fs-s);
	}
	.trend div {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 8px;
	}
	dt {
		color: var(--muted);
	}
	dt small {
		font-size: var(--fs-xs);
	}
	dd {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 8px;
		margin: 0;
	}
	.st {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-weight: 600;
	}
	.st :global(svg) {
		align-self: center;
	}
	.up .st {
		color: var(--up);
	}
	.down .st {
		color: var(--down);
	}
	.muted {
		color: var(--muted);
		font-size: var(--fs-xs);
	}
</style>
