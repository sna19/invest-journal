<script lang="ts">
	import Fold from '#lib/Fold.svelte';
	import HelpIcon from '../HelpIcon.svelte';
	import Mark from '../Mark.svelte';
	import { COLORS } from '../marks.js';
	import { loadMarks, marks } from '../marks.svelte.js';
	import { loc, tx } from '../i18n.js';
	import { money, qtyText } from '../portfolio.js';
	import type { strategiesView } from '../server/strategies.js';

	/**
	 * The strategies inside one portfolio (owner 1.12.2026: «информацию о разбросе стратегии в самом портфеле…
	 * отдельный блок с графическим представлением»): a ring of the portfolio's securities split by strategy, a bar
	 * for each strategy with its share here and across all portfolios, its securities by a tap — and the way to the
	 * strategies screen already narrowed to this portfolio.
	 */
	type View = ReturnType<typeof strategiesView>;
	let { portfolioId, currency, version = 0 }: { portfolioId: number; currency: string; version?: number } = $props();
	let v = $state<View | null>(null);
	let all = $state<View | null>(null);
	let open = $state<number | null>(null);

	$effect(() => {
		void version;
		const id = portfolioId;
		const cur = currency === 'USD' ? 'USD' : 'ILS';
		loadMarks();
		fetch(`/api/strategies?currency=${cur}&portfolio=${id}`)
			.then((r) => (r.ok ? r.json() : null))
			.then(async (j: View | null) => {
				if (id !== portfolioId) return;
				v = j;
				// the same strategies over all the portfolios — only when there is more than this one
				all = j && j.portfolios.length > 1 ? await fetch(`/api/strategies?currency=${cur}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
			})
			.catch(() => (v = null));
	});

	const GREY = '#8a909a';
	const hex = (c: string | null) => COLORS[c ?? '']?.hex ?? GREY;
	const pct = (x: number, d = 1) => x.toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
	const rows = $derived(v ? [...v.strategies, ...(v.none ? [{ ...v.none, name: tx('Без стратегии', 'No strategy') }] : [])].filter((r) => r.value > 0) : []);
	// the share over all portfolios says something only when another portfolio holds securities too
	const others = $derived(!!all && !!v && Math.abs(all.total - v.total) > 0.5);
	const elsewhere = (id: number) => (others ? ((id === 0 ? all?.none : all?.strategies.find((s) => s.id === id))?.sharePct ?? 0) : null);

	// the ring: one whole, a gap of the surface between the parts
	const R = 46;
	const C = 2 * Math.PI * R;
	const arcs = $derived.by(() => {
		let at = 0;
		const gap = rows.length > 1 ? 2.5 : 0;
		return rows.map((r) => {
			const len = (r.sharePct / 100) * C;
			const a = { id: r.id, color: hex(r.color), dash: Math.max(0.5, len - gap), offset: -at };
			at += len;
			return a;
		});
	});
	const sel = $derived(rows.find((r) => r.id === open) ?? null);
	const summary = $derived(rows.slice().sort((a, b) => b.sharePct - a.sharePct).slice(0, 3).map((r) => `${r.name} ${Math.round(r.sharePct)}%`).join(' · '));
</script>

{#if v && v.total > 0}
	<Fold key="portfolio-strategies" remind="portfolio.strategy_spread" title={tx('Стратегии', 'Strategies')} {summary}>
		{#snippet aside()}<HelpIcon topicKey="portfolio.strategy_spread" label={tx('стратегии в портфеле', 'strategies in the portfolio')} />{/snippet}

		<div class="wrap">
			<svg class="ring" viewBox="0 0 120 120" role="img" aria-label={rows.map((r) => `${r.name} ${pct(r.sharePct)}`).join(', ')}>
				<g transform="rotate(-90 60 60)">
					{#each arcs as a (a.id)}
						<circle
							cx="60"
							cy="60"
							r={R}
							stroke={a.color}
							stroke-dasharray="{a.dash} {C - a.dash}"
							stroke-dashoffset={a.offset}
							class:dim={open !== null && open !== a.id}
							role="presentation"
							onclick={() => (open = open === a.id ? null : a.id)}
						/>
					{/each}
				</g>
				<text x="60" y="57" class="c1">{sel ? pct(sel.sharePct) : money(v.total, v.currency)}</text>
				<text x="60" y="72" class="c2">{sel ? sel.name.slice(0, 16) : tx('в бумагах', 'in securities')}</text>
			</svg>

			<ul class="rows">
				{#each rows as r (r.id)}
					{@const def = marks.defs[`strategy:${r.id}`]}
					{@const out = elsewhere(r.id)}
					<li class:on={open === r.id} class:dim={open !== null && open !== r.id}>
						<button onclick={() => (open = open === r.id ? null : r.id)} aria-expanded={open === r.id}>
							<span class="head">
								{#if def}<Mark {def} size={18} quiet />{:else}<i style:background={hex(r.color)}></i>{/if}
								<span class="name">{r.name}</span>
								<b>{pct(r.sharePct)}</b>
								<span class="val">{money(r.value, v.currency)}</span>
							</span>
							<span class="track"><span style:width="{Math.max(1.5, r.sharePct)}%" style:background={hex(r.color)}></span></span>
							<span class="sub">
								{r.holdings.length} {tx(r.holdings.length === 1 ? 'бумага' : r.holdings.length < 5 ? 'бумаги' : 'бумаг', r.holdings.length === 1 ? 'security' : 'securities')}{#if out !== null}&nbsp;· {tx('во всех портфелях', 'in all portfolios')} {pct(out)}{/if}
							</span>
						</button>
						{#if open === r.id}
							<ul class="hold">
								{#each r.holdings as h (h.positionId)}
									<li><a href="/position/{h.positionId}"><b>{h.symbol}</b><span class="muted">{qtyText(h.qty)} {tx('шт.', 'sh.')}</span><span class="grow"></span><span class="num">{money(h.value, v.currency)}</span><span class="muted num">{pct(v.total > 0 ? (h.value / v.total) * 100 : 0)}</span></a></li>
								{/each}
							</ul>
						{/if}
					</li>
				{/each}
			</ul>
		</div>

		{#if v.none}
			<p class="warn">{tx(`Без стратегии — ${pct(v.none.sharePct)} бумаг портфеля: пока покупки не разобраны, картина неполная.`, `No strategy — ${pct(v.none.sharePct)} of the portfolio's securities: until the purchases are sorted the picture is incomplete.`)}</p>
		{/if}
		<a class="go" href="/strategies?p={portfolioId}">{tx('Стратегии этого портфеля: результат, бюджет, очередь', 'This portfolio\'s strategies: result, budget, queue')} →</a>
	</Fold>
{/if}

<style>
	.wrap {
		display: grid;
		grid-template-columns: 132px minmax(0, 1fr);
		gap: var(--s4);
		align-items: start;
	}
	.ring {
		width: 132px;
		height: 132px;
	}
	.ring circle {
		fill: none;
		stroke-width: 15;
		cursor: pointer;
		transition: opacity 0.15s;
	}
	.ring circle.dim {
		opacity: 0.3;
	}
	.c1 {
		fill: var(--text);
		font-size: 13px;
		font-weight: 700;
		text-anchor: middle;
		font-variant-numeric: tabular-nums;
	}
	.c2 {
		fill: var(--muted);
		font-size: 9px;
		text-anchor: middle;
	}
	.rows,
	.hold {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.rows {
		display: grid;
		gap: var(--s2);
	}
	.rows > li {
		transition: opacity 0.15s;
	}
	.rows > li.dim {
		opacity: 0.45;
	}
	.rows button {
		display: grid;
		gap: 3px;
		width: 100%;
		padding: 2px 0;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.head {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr) auto auto;
		align-items: center;
		gap: var(--s2);
		font-size: var(--fs-s);
	}
	.head i {
		justify-self: center;
		width: 10px;
		height: 10px;
		border-radius: 50%;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.head b,
	.val,
	.num {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.val {
		min-width: 72px;
		color: var(--muted);
		text-align: end;
	}
	/* the share as a length: the same scale for every strategy, so the rows compare */
	.track {
		height: 8px;
		border-radius: 4px;
		background: var(--surface-2);
		overflow: hidden;
	}
	.track span {
		display: block;
		height: 100%;
		border-radius: 0 4px 4px 0;
	}
	.sub {
		color: var(--muted);
		font-size: var(--fs-xs);
	}
	.hold {
		margin: var(--s1) 0 var(--s2) 26px;
		border-top: 1px solid var(--line);
	}
	.hold a {
		display: flex;
		align-items: baseline;
		gap: var(--s2);
		min-height: 36px;
		padding: 6px 0;
		border-bottom: 1px solid var(--line);
		box-sizing: border-box;
		color: var(--text);
		font-size: var(--fs-s);
		text-decoration: none;
	}
	.grow {
		flex: 1;
	}
	.muted {
		color: var(--muted);
	}
	.warn {
		margin: var(--s3) 0 0;
		padding: var(--s2) var(--s3);
		border-radius: var(--r1);
		background: var(--warn-bg);
		color: var(--warn-text);
		font-size: var(--fs-s);
	}
	.go {
		display: inline-block;
		margin-top: var(--s3);
		color: var(--link);
		font-size: var(--fs-s);
	}
	@media (max-width: 420px) {
		.wrap {
			grid-template-columns: 1fr;
			justify-items: center;
		}
		.rows {
			width: 100%;
		}
	}
</style>
