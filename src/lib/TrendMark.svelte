<script lang="ts">
	import TrendingUp from '@lucide/svelte/icons/trending-up';
	import TrendingDown from '@lucide/svelte/icons/trending-down';
	import Minus from '@lucide/svelte/icons/minus';
	import { loc, tx } from './i18n.js';
	import { TREND_RULE, type TrendSpeed, type TrendView } from './trend.js';

	/**
	 * Where a security's trend stands, as a small mark beside its name (4.12.2026): an arrow up or down — full when the
	 * fast line agrees with the price, pale while only the price has turned. The same states the trend line of the
	 * card names in words.
	 */
	let { trend, size = 15 }: { trend: { speed: TrendSpeed; state: TrendView['state']; gapPct: number } | null | undefined; size?: number } = $props();
	const STATE: Record<TrendView['state'], [string, string]> = {
		up: ['вверх', 'up'],
		down: ['вниз', 'down'],
		early_up: ['ранний разворот вверх', 'an early turn up'],
		early_down: ['ранний разворот вниз', 'an early turn down'],
		unclear: ['цена только что пересекла линию', 'the price has just crossed the line']
	};
	const title = $derived(
		trend ? `${tx('Тренд', 'Trend')} EMA${TREND_RULE[trend.speed].fast}/${TREND_RULE[trend.speed].slow}: ${tx(...STATE[trend.state])} (${trend.gapPct > 0 ? '+' : ''}${trend.gapPct.toLocaleString(loc())}% ${tx('к', 'to')} EMA${TREND_RULE[trend.speed].slow})` : ''
	);
</script>

{#if trend}
	<span class="tm {trend.state}" role="img" aria-label={title} {title}>
		{#if trend.state === 'unclear'}<Minus {size} />{:else if trend.state === 'up' || trend.state === 'early_up'}<TrendingUp {size} />{:else}<TrendingDown {size} />{/if}
	</span>
{/if}

<style>
	.tm {
		display: inline-grid;
		place-items: center;
		vertical-align: -3px;
		color: var(--muted);
	}
	.up,
	.early_up {
		color: var(--up);
	}
	.down,
	.early_down {
		color: var(--down);
	}
	.early_up,
	.early_down {
		opacity: 0.55;
	}
</style>
