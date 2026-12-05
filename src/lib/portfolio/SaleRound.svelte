<script lang="ts">
	import { loc, tx } from '../i18n.js';
	import { money, priceText, qtyText } from '../portfolio.js';
	import type { SaleView } from '../server/portfolio.js';

	/**
	 * What a sale made (owner 5.12.2026: «при продаже я хочу уже видеть сумму заработка»; «в заметке о проданном не
	 * хватает, сколько сделал этот круг — куплено, продано, прибыль… и как изменилась цена с продажи до сих пор: это
	 * даст индикацию о правильности стоп-лосса»). One block for both places: under the sale's entry in the diary
	 * (with what the price has done since), and in the sale form while it is being typed (`draft`).
	 */
	let { sale, draft = false }: { sale: SaleView; draft?: boolean } = $props();
	const sg = (x: number | null, digits = 1) => (x === null ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString(loc(), { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`);
	const d = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: s.slice(0, 4) === new Date().getFullYear().toString() ? undefined : 'numeric' }).replace(/\s?г\.$/, '');
	const other = $derived(sale.portfolioCurrency !== sale.currency);
	/** what the price after the sale says about it — a look back, by plain thresholds */
	const reading = $derived.by((): [string, string] | null => {
		const s = sale.since;
		if (!s || s.days < 1) return null;
		const far = Math.abs(s.pct) >= 5;
		if (sale.profit < 0)
			return !far
				? ['Цена около уровня продажи.', 'The price is about where it was sold.']
				: s.pct > 0
					? ['После продажи с убытком цена пошла вверх: если это был стоп — проверь, не стоял ли он слишком близко.', 'After a sale at a loss the price went up: if it was a stop — check whether it stood too close.']
					: ['После продажи цена упала ещё: выход уберёг от этой части падения.', 'After the sale the price fell further: the exit saved this part of the fall.'];
		return !far
			? ['Цена около уровня продажи.', 'The price is about where it was sold.']
			: s.pct > 0
				? ['После продажи цена выросла ещё: эта часть роста осталась не взятой.', 'After the sale the price rose further: this part of the rise was left untaken.']
				: ['После продажи цена упала: прибыль забрана вовремя.', 'After the sale the price fell: the gain was taken in time.'];
	});
</script>

<div class="round" class:draft class:up={sale.profit > 0} class:down={sale.profit < 0}>
	<p class="res">
		<span class="k">{draft ? tx('Эта продажа', 'This sale') : tx('Круг', 'The round')}</span>
		<b class="pct">{sg(sale.pct)}</b>
		<b class="m">{money(sale.profit, sale.currency, true)}</b>
		{#if other}<span class="muted">{tx('в валюте портфеля', 'in the portfolio\'s currency')} {money(sale.profitPc, sale.portfolioCurrency, true)} ({sg(sale.pctPc)})</span>{/if}
	</p>
	<p class="how">
		{tx('куплено', 'bought')} {qtyText(sale.qty)} {tx('шт.', 'sh.')} {tx('по', 'at')} {priceText(sale.avgBuy, sale.priceUnit)} ({d(sale.firstBuy)}{sale.lastBuy !== sale.firstBuy ? ` – ${d(sale.lastBuy)}` : ''}){sale.fromTransfer ? tx(' — с даты переноса', ' — from the transfer day') : ''}
		→ {draft ? tx('продаю', 'selling') : tx('продано', 'sold')} {tx('по', 'at')} {priceText(sale.price, sale.priceUnit)}{draft ? '' : ` (${d(sale.date)})`} · {tx(`держал ${sale.days} дн.`, `held ${sale.days} d`)}
	</p>
	{#if sale.since}
		{@const s = sale.since}
		<p class="since">
			<span class="k">{tx('С продажи', 'Since the sale')}{s.days ? tx(`, ${s.days} дн.`, `, ${s.days} d`) : ''}</span>
			{tx('сейчас', 'now')} {priceText(s.price, sale.priceUnit)} <b class:up={s.pct > 0} class:down={s.pct < 0}>{sg(s.pct)}</b>
			<span class="muted">· {tx('максимум', 'the high')} {sg(s.maxPct)} · {tx('минимум', 'the low')} {sg(s.minPct)} · {s.aboveBuy ? tx('выше цены покупки', 'over the purchase price') : tx('ниже цены покупки', 'under the purchase price')}</span>
		</p>
		{#if reading}<p class="read">{tx(...reading)} <span class="muted">{tx('Это взгляд назад: решение принималось без этого знания.', 'This is hindsight: the decision was made without knowing it.')}</span></p>{/if}
	{/if}
</div>

<style>
	.round {
		padding: var(--s2) var(--s3);
		border-radius: var(--r2);
		border-inline-start: 3px solid var(--line);
		background: var(--surface-2);
		font-size: var(--fs-s);
	}
	.round.up {
		border-inline-start-color: var(--up);
	}
	.round.down {
		border-inline-start-color: var(--down);
	}
	p {
		margin: 0;
	}
	p + p {
		margin-top: 4px;
	}
	.res {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 10px;
		font-variant-numeric: tabular-nums;
	}
	.k {
		color: var(--muted);
	}
	.pct {
		font-size: 1.35rem;
		font-weight: 800;
		letter-spacing: -0.01em;
	}
	.m {
		font-size: var(--fs-m, 1rem);
	}
	.round.up .pct,
	.round.up .m,
	.up {
		color: var(--up);
	}
	.round.down .pct,
	.round.down .m,
	.down {
		color: var(--down);
	}
	.how,
	.muted {
		color: var(--muted);
	}
	.since {
		padding-top: 6px;
		border-top: 1px solid var(--line);
		font-variant-numeric: tabular-nums;
	}
	.read {
		color: var(--text);
	}
	.read .muted {
		font-size: var(--fs-xs);
	}
</style>
