<script lang="ts">
	import Fold from '../Fold.svelte';
	import { loc, tx } from '../i18n.js';
	import { CASH_LABEL, EVENT_LABEL, money, priceText, qtyText } from '../portfolio.js';
	import { ACT } from '../actions.js';
	import Coins from '@lucide/svelte/icons/coins';
	import ArrowRightLeft from '@lucide/svelte/icons/arrow-right-left';
	import type { LedgerRow } from '../server/ledger.js';

	/**
	 * Owner 21.12.2026: «Элементарная история транзакций» — every buy, sale, carry-over and dividend, newest first,
	 * grouped by year: how many, at what price, when; a sale with its result by FIFO. One component for the portfolio
	 * (each row names its security) and for a security (each row names its portfolio, closed positions too).
	 */
	let { portfolioId, securityId, version = 0, bare = false }: { portfolioId?: number; securityId?: number; version?: number; bare?: boolean } = $props();
	type Filter = 'all' | 'buy' | 'sell' | 'dividend';
	let rows = $state<LedgerRow[] | null>(null);
	let filter = $state<Filter>('all');
	let limit = $state(30);
	$effect(() => {
		void version;
		const url = portfolioId ? `/api/portfolios/${portfolioId}/trades` : `/api/securities/${securityId}/trades`;
		fetch(url)
			.then((r) => (r.ok ? r.json() : null))
			.then((j) => (rows = j?.items ?? null))
			.catch(() => (rows = null));
	});
	const bySecurity = $derived(!portfolioId);
	const shown = $derived((rows ?? []).filter((r) => filter === 'all' || r.kind === filter || (filter === 'buy' && r.kind === 'opening')));
	const count = (k: Filter) => (rows ?? []).filter((r) => r.kind === k || (k === 'buy' && r.kind === 'opening')).length;
	/** sums per currency: a portfolio may hold shares in dollars and in shekels */
	const totals = $derived.by(() => {
		const m = new Map<string, { bought: number; sold: number; divs: number; profit: number; sales: number }>();
		for (const r of shown) {
			const t = m.get(r.currency) ?? { bought: 0, sold: 0, divs: 0, profit: 0, sales: 0 };
			if (r.kind === 'buy') t.bought -= r.cash;
			else if (r.kind === 'sell') ((t.sold += r.cash), (t.profit += r.profit ?? 0), (t.sales += r.profit === null ? 0 : 1));
			else if (r.kind === 'dividend') t.divs += r.cash;
			m.set(r.currency, t);
		}
		return [...m.entries()];
	});
	const years = $derived.by(() => {
		const out: { year: string; rows: LedgerRow[] }[] = [];
		for (const r of shown.slice(0, limit)) {
			const y = r.date.slice(0, 4);
			if (out.at(-1)?.year !== y) out.push({ year: y, rows: [] });
			out.at(-1)!.rows.push(r);
		}
		return out;
	});
	const d = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
	const p = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString(loc(), { maximumFractionDigits: 1 })}%`;
	const label = (r: LedgerRow) => (r.kind === 'dividend' ? CASH_LABEL.dividend : EVENT_LABEL[r.kind]);
	const chips: [Filter, string, string][] = [
		['all', 'Все', 'All'],
		['buy', 'Покупки', 'Buys'],
		['sell', 'Продажи', 'Sales'],
		['dividend', 'Дивиденды', 'Dividends']
	];
	const summary = $derived(rows ? tx(`${count('buy')} покуп. · ${count('sell')} прод. · ${count('dividend')} див.`, `${count('buy')} buys · ${count('sell')} sales · ${count('dividend')} div.`) : '');
</script>

{#if rows && rows.length}
	<Fold key={bySecurity ? 'security-trades' : 'portfolio-trades'} remind="portfolio.trades" title={`${tx('Сделки', 'Trades')} · ${rows.length}`} {summary} open={bySecurity} {bare}>
		<div class="chips" role="radiogroup" aria-label={tx('Какие сделки', 'Which trades')}>
			{#each chips as [k, ru, en] (k)}
				{#if k === 'all' || count(k)}
					<button type="button" role="radio" aria-checked={filter === k} class:on={filter === k} onclick={() => ((filter = k), (limit = 30))}>{tx(ru, en)}{#if k !== 'all'}<small>{count(k)}</small>{/if}</button>
				{/if}
			{/each}
		</div>
		{#each totals as [cur, t] (cur)}
			<dl class="sum">
				{#if t.bought}<div><dt>{tx('Куплено', 'Bought')}</dt><dd>{money(t.bought, cur)}</dd></div>{/if}
				{#if t.sold}<div><dt>{tx('Продано', 'Sold')}</dt><dd>{money(t.sold, cur)}</dd></div>{/if}
				{#if t.sales}<div><dt>{tx('Итог продаж', 'Sales result')}</dt><dd class:up={t.profit > 0} class:down={t.profit < 0}>{money(t.profit, cur, true)}</dd></div>{/if}
				{#if t.divs}<div><dt>{tx('Дивиденды', 'Dividends')}</dt><dd>{money(t.divs, cur)}</dd></div>{/if}
			</dl>
		{/each}
		{#each years as y (y.year)}
			<h4>{y.year}</h4>
			<ol>
				{#each y.rows as r (r.key)}
					<li>
						<span class="ic {r.kind}" aria-hidden="true">
							{#if r.kind === 'buy'}<ACT.buy size={18} />{:else if r.kind === 'sell'}<ACT.sell size={18} />{:else if r.kind === 'dividend'}<Coins size={18} />{:else}<ArrowRightLeft size={18} />{/if}
						</span>
						<span class="what">
							<span class="top">
								<b>{label(r)}</b>
								{#if bySecurity}<span class="who">{r.portfolio}</span>{:else}<a class="who sym" href="/security/{r.securityId}">{r.symbol}</a>{/if}
							</span>
							<span class="sub">
								<span class="when">{d(r.date)}</span>{#if r.qty !== null}{' · '}{qtyText(r.qty)} × {priceText(r.price, r.priceUnit)}{#if r.fee}{' · '}{tx('комиссия', 'fee')} {money(r.fee, r.currency)}{/if}{/if}
								{#if r.funding === 'dividends'}<span class="tag"><ACT.reinvest size={12} />{tx('на дивиденды', 'with dividends')}</span>{/if}
								{#if r.note}<span class="note">{r.note}</span>{/if}
							</span>
						</span>
						<span class="num">
							{#if r.cash}<span class="cash" class:in={r.cash > 0}>{money(r.cash, r.currency, true)}</span>{/if}
							{#if r.profit !== null}<span class="res" class:up={r.profit > 0} class:down={r.profit < 0}>{money(r.profit, r.currency, true)}{#if r.pct !== null}{' · '}{p(r.pct)}{/if}</span>{/if}
						</span>
					</li>
				{/each}
			</ol>
		{/each}
		{#if shown.length > limit}
			<button type="button" class="more" onclick={() => (limit = Infinity)}>{tx(`Показать все · ${shown.length}`, `Show all · ${shown.length}`)}</button>
		{/if}
	</Fold>
{/if}

<style>
	.chips {
		display: flex;
		gap: var(--s2);
		overflow-x: auto;
		scrollbar-width: none;
		margin-bottom: var(--s3);
	}
	.chips button {
		flex: 0 0 auto;
		min-height: 36px;
		padding: 0 var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.chips button.on {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--accent-text);
	}
	.chips small {
		opacity: 0.75;
		font-variant-numeric: tabular-nums;
	}
	.sum {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2) var(--s4);
		margin: 0 0 var(--s2);
	}
	.sum div {
		display: flex;
		flex-direction: column;
	}
	.sum dt {
		font-size: 12px;
		color: var(--muted);
	}
	.sum dd {
		margin: 0;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	h4 {
		margin: var(--s3) 0 var(--s1);
		font-size: 13px;
		color: var(--muted);
		font-weight: 600;
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: flex-start;
		gap: var(--s2);
		padding: var(--s2) 0;
		border-top: 1px solid var(--line);
	}
	.ic {
		flex: 0 0 auto;
		display: inline-flex;
		margin-top: 1px;
		color: var(--muted);
	}
	.ic.buy {
		color: var(--accent);
	}
	.ic.dividend {
		color: var(--up, var(--accent));
	}
	.what {
		flex: 1 1 auto;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.top {
		display: flex;
		align-items: baseline;
		gap: var(--s2);
		flex-wrap: wrap;
	}
	.who {
		color: var(--muted);
	}
	.sym {
		color: var(--accent);
		font-weight: 600;
		text-decoration: none;
	}
	.when {
		color: var(--text);
	}
	.sub {
		font-size: 13px;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.note {
		display: block;
		font-style: italic;
		overflow-wrap: anywhere;
	}
	.tag {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		margin-left: var(--s2);
		font-size: 12px;
	}
	.num {
		flex: 0 0 auto;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 2px;
		font-variant-numeric: tabular-nums;
		text-align: right;
	}
	.cash {
		font-weight: 600;
	}
	.res {
		font-size: 13px;
	}
	.up {
		color: var(--up);
	}
	.down {
		color: var(--down);
	}
	.more {
		margin-top: var(--s2);
		width: 100%;
		min-height: 40px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		color: var(--text);
		font: inherit;
	}
</style>
