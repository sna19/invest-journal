<script lang="ts">
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import PenLine from '@lucide/svelte/icons/pen-line';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import FileText from '@lucide/svelte/icons/file-text';
	import ChartCandlestick from '@lucide/svelte/icons/chart-candlestick';
	import Star from '@lucide/svelte/icons/star';
	import Tags from '@lucide/svelte/icons/tags';
	import Sheet from './Sheet.svelte';
	import { openComposer } from './journal/screen.svelte.js';
	import { picked, setPicked, wantPicked } from './picked.svelte.js';
	import { tradingViewUrl } from './tradingview.js';
	import { tx } from './i18n.js';

	/**
	 * «⋯» by a security in a list (owner 3.12.2026: «акции можно было бы открывать через три точки и в меню быстро
	 * переходить к их дневникам и всем релевантным местам»): its card, a diary entry about it, its diary, its chart
	 * on TradingView, the star — without opening the card first.
	 */
	interface Props {
		id: number;
		symbol: string;
		exchange?: string | null;
		/** the owner's position in it, when the row is one */
		positionId?: number | null;
	}
	let { id, symbol, exchange = null, positionId = null }: Props = $props();
	let open = $state(false);
	const card = $derived(positionId ? `/security/${id}?position=${positionId}` : `/security/${id}`);
	const on = $derived(picked.ids.has(id));
	function show(e: MouseEvent) {
		e.preventDefault();
		e.stopPropagation();
		wantPicked();
		open = true;
	}
	function write() {
		open = false;
		openComposer({ links: [{ type: 'security', id: String(id), label: symbol }, ...(positionId ? [{ type: 'position', id: String(positionId), label: tx('позиция', 'position') }] : [])] });
	}
</script>

<button class="dots" aria-haspopup="menu" aria-label="{symbol}: {tx('куда перейти', 'where to go')}" title={tx('Куда перейти', 'Where to go')} onclick={show}><Ellipsis size={18} /></button>
{#if open}
	<Sheet title={symbol} onclose={() => (open = false)}>
		<nav class="menu" aria-label={symbol}>
			<a href={card} onclick={() => (open = false)}><FileText size={20} /><span>{positionId ? tx('Карточка и позиция', 'The card and the position') : tx('Карточка бумаги', 'The security\'s card')}</span></a>
			<button onclick={write}><PenLine size={20} /><span>{tx('Записать в дневник', 'Write to the diary')}</span></button>
			<a href="/journal?scope=security:{id}" onclick={() => (open = false)}><BookOpen size={20} /><span>{tx('Дневник бумаги', 'The security\'s diary')}</span></a>
			<a href="/tags?g=stocks&v=list" onclick={() => (open = false)}><Tags size={20} /><span>{tx('Теги бумаг', 'Tags of securities')}</span></a>
			<a href={tradingViewUrl(exchange, symbol)} target="_blank" rel="noopener noreferrer" onclick={() => (open = false)}><ChartCandlestick size={20} /><span>{tx('График на TradingView', 'The chart on TradingView')}</span></a>
			<button onclick={() => setPicked(id, !on, 'меню')}><Star size={20} fill={on ? 'currentColor' : 'none'} /><span>{on ? tx('Снять отметку', 'Unpick') : tx('Отметить', 'Pick')}</span></button>
		</nav>
	</Sheet>
{/if}

<style>
	.dots {
		display: inline-grid;
		place-items: center;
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
	.menu a,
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
		text-decoration: none;
		cursor: pointer;
	}
	.menu a:active,
	.menu button:active {
		background: var(--surface-2);
	}
</style>
