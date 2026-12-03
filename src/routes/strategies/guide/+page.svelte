<script lang="ts">
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import TopBar from '#lib/TopBar.svelte';
	import GuideChapters from '#lib/GuideChapters.svelte';
	import { loc, tx } from '#lib/i18n.js';

	/**
	 * «Азбука стратегий» (owner 3.12.2026: «мне нужна энциклопедия и анализ выводов по стратегии… что делать в каждом
	 * случае, какие рекомендации следующего шага»): how a strategy is judged and what is done in each case the
	 * «Разбор» of a strategy names. The chapters are files of guides/strategy; ?c=<key> opens one.
	 */
	let open = $state<string | null>(page.url.searchParams.get('c'));
	function keep() {
		const u = new URL(page.url.href);
		if (open) u.searchParams.set('c', open);
		else u.searchParams.delete('c');
		replaceState(u, {});
	}
</script>

<svelte:head><title>{tx('Азбука стратегий', 'The guide to strategies')}</title></svelte:head>
<TopBar title={tx('Азбука стратегий', 'The guide to strategies')} help="portfolio.strategy_review" back={{ href: '/strategies', label: tx('Стратегии', 'Strategies') }} />

<p class="note">{tx('Как судить стратегию и что делают в каждом случае: убыток, одна бумага тянет назад, отставание от индекса, прибыль только на бумаге. У каждой стратегии на экране «Стратегии» есть кнопка «Разбор» — она называет случай и ведёт в его главу. Это объяснение общих правил, а не совет по твоим бумагам.', 'How a strategy is judged and what is done in each case: a loss, one security dragging it back, lagging the index, a gain only on paper. Every strategy on «Strategies» has a «Review» button — it names the case and leads to its chapter. This explains general rules; it is not advice on your securities.')}</p>
{#if loc() !== 'ru-RU'}<p class="note">The chapters are written in Russian for now.</p>{/if}
<GuideChapters set="strategy" bind:open onchange={keep} />

<style>
	.note {
		max-width: 680px;
		margin: 0 0 var(--s3);
		font-size: var(--fs-s);
		color: var(--muted);
	}
</style>
