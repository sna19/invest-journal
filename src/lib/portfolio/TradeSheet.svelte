<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Sheet from '../Sheet.svelte';
	import EventForm from './EventForm.svelte';
	import { trade } from '../trade.svelte.js';
	import { showToast } from '../toast.svelte.js';
	import { tx } from '../i18n.js';

	/**
	 * The trade asked from a security's «⋯» (lib/trade.svelte.ts): the same form as on the position's card, in a sheet
	 * over the current screen. A position's trade loads the position (its fee, plan and the purchase a sale answers);
	 * a purchase without one asks which portfolio first — skipped when only one can take it.
	 */
	interface PositionView {
		position: { id: number; securityId: number; symbol: string; name: string; currency: string; priceUnit: string; qty: number };
		portfolio: { id: number; name: string; currency: string; auto_source_id: number | null };
		lastFee: Record<string, number>;
		portfolioValue: number;
		plan: { kind: 'model' | 'hypothesis' | 'own' | 'spec'; thesis: string | null; wrongIf: string | null; stop: number | null; target: number | null; reviewDate: string | null; noStopReason: string | null } | null;
		buyForSale: { id: number; type: string; basis: string; expectation: string | null; createdAt: string; html: string } | null;
	}
	interface Portfolio {
		id: number;
		name: string;
		kind: string;
		currency: string;
		auto_source_id: number | null;
	}
	let pos = $state<PositionView | null>(null);
	let portfolios = $state<Portfolio[] | null>(null);
	let chosen = $state<Portfolio | null>(null);
	let failed = $state(false);

	$effect(() => {
		const a = trade.ask;
		pos = null;
		portfolios = null;
		chosen = null;
		failed = false;
		if (!a) return;
		if (a.positionId)
			fetch(`/api/positions/${a.positionId}`)
				.then((r) => (r.ok ? r.json() : null))
				.then((j) => (j ? (pos = j) : (failed = true)))
				.catch(() => (failed = true));
		else
			fetch('/api/portfolios')
				.then((r) => (r.ok ? r.json() : null))
				.then((j) => {
					// a source's automatic portfolio keeps itself
					const list = ((j?.items ?? []) as Portfolio[]).filter((p) => p.auto_source_id === null);
					portfolios = list;
					if (list.length === 1) chosen = list[0];
				})
				.catch(() => (failed = true));
	});

	const close = () => (trade.ask = null);
	function saved() {
		const a = trade.ask;
		if (!a) return;
		showToast(`${a.symbol}: ${a.kind === 'buy' ? tx('покупка записана', 'purchase saved') : tx('продажа записана', 'sale saved')}`);
		trade.ask = null;
		a.onsaved?.();
	}
	const title = $derived(trade.ask ? `${trade.ask.symbol}: ${trade.ask.kind === 'buy' ? tx('Купил', 'Bought') : tx('Продал', 'Sold')}` : '');
</script>

{#if trade.ask}
	{@const a = trade.ask}
	<Sheet {title} onclose={close}>
		{#if failed}
			<p class="muted">{tx('Не загрузилось: нет связи с сервером', 'Not loaded: no connection to the server')}</p>
		{:else if a.positionId}
			{#if !pos}
				<p class="muted">…</p>
			{:else if pos.portfolio.auto_source_id !== null}
				<p class="muted">{tx('Это автоматический портфель источника: сделки в нём записывает приложение.', 'This is a source\'s automatic portfolio: the app writes its trades.')}</p>
			{:else if a.kind === 'sell' && pos.position.qty <= 0}
				<p class="muted">{tx('Продавать нечего: бумаги в позиции нет.', 'Nothing to sell: the position holds none.')}</p>
			{:else}
				{@const p = pos.position}
				<p class="where muted">{pos.portfolio.name}{#if p.qty > 0}{' · '}{tx('в позиции', 'held')} {p.qty.toLocaleString('ru-RU', { maximumFractionDigits: 4 })}{/if}</p>
				<EventForm
					portfolioId={pos.portfolio.id}
					kind={a.kind}
					position={{ id: p.id, securityId: p.securityId, symbol: p.symbol, name: p.name, currency: p.currency, priceUnit: p.priceUnit, qty: p.qty }}
					lastFee={pos.lastFee}
					portfolioCurrency={pos.portfolio.currency}
					portfolioValue={pos.portfolioValue}
					existingPlan={a.kind === 'buy' ? pos.plan : null}
					buyForSale={a.kind === 'sell' ? pos.buyForSale : null}
					onsaved={saved}
					oncancel={close}
				/>
			{/if}
		{:else if !chosen}
			{#if portfolios === null}
				<p class="muted">…</p>
			{:else if !portfolios.length}
				<p class="muted">{tx('Портфелей ещё нет — создайте его на экране «Портфель».', 'No portfolios yet — create one on the «Portfolio» screen.')}</p>
			{:else}
				<p class="note">{tx('В какой портфель?', 'Into which portfolio?')}</p>
				<nav class="menu">
					{#each portfolios as pf (pf.id)}
						<button onclick={() => (chosen = pf)}>
							<span class="name">{pf.name}<small>{pf.currency === 'USD' ? tx('долларовый', 'dollar') : tx('шекелевый', 'shekel')}{pf.kind === 'virtual' ? ` · ${tx('виртуальный', 'virtual')}` : ''}</small></span>
							<ChevronRight size={18} />
						</button>
					{/each}
				</nav>
			{/if}
		{:else}
			<p class="where muted">{chosen.name}{#if portfolios && portfolios.length > 1}{' · '}<button class="link" onclick={() => (chosen = null)}>{tx('другой портфель', 'another portfolio')}</button>{/if}</p>
			<EventForm portfolioId={chosen.id} kind="buy" securityId={a.securityId} portfolioCurrency={chosen.currency} onsaved={saved} oncancel={close} />
		{/if}
	</Sheet>
{/if}

<style>
	.muted {
		color: var(--muted);
	}
	.where {
		margin: 0 0 var(--s2);
		font-size: var(--fs-s);
	}
	.note {
		margin: 0 0 var(--s2);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.link {
		padding: 0;
		border: none;
		background: none;
		color: var(--link);
		font: inherit;
		cursor: pointer;
	}
	.menu {
		display: grid;
		gap: 2px;
	}
	.menu button {
		display: flex;
		align-items: center;
		gap: var(--s3);
		min-height: 52px;
		padding: 6px var(--s3);
		border: none;
		border-radius: var(--r2);
		background: none;
		color: var(--text);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.menu button:active {
		background: var(--surface-2);
	}
	.menu :global(svg) {
		flex: none;
		color: var(--muted);
	}
	.name {
		flex: 1;
		min-width: 0;
	}
	.name small {
		display: block;
		color: var(--muted);
		font-size: var(--fs-xs);
	}
</style>
