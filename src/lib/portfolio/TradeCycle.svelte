<script lang="ts">
	import { loc, tx } from '../i18n.js';
	import { money, priceText } from '../portfolio.js';

	/**
	 * Owner 18.12.2026: «один цикл (покупка — стоп — продажа) как один маленький граф на оси, где есть всё, а продажа
	 * красным или зелёным сразу показывает где». One price axis: the purchase, the stop and the distance to it (the
	 * shaded risk), the limit, the sale's day (low–high, the open), and the sale — green in profit, red in a loss,
	 * joined to the purchase. Every mark has its words; the numbers are written beside, so colour is never alone.
	 */
	interface Props {
		buy: number | null;
		stop: number;
		limit?: number | null;
		sale: number;
		open?: number | null;
		low?: number | null;
		high?: number | null;
		priceUnit: string;
		pnlPct?: number | null;
		pnlMoney?: number | null;
		currency: string;
	}
	let { buy, stop, limit = null, sale, open = null, low = null, high = null, priceUnit, pnlPct = null, pnlMoney = null, currency }: Props = $props();

	let w = $state(320);
	const PAD = 10;
	const ROW = 15;
	const FONT = 11;
	const p = (x: number | null) => priceText(x, priceUnit);
	const pc = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString(loc(), { maximumFractionDigits: 1 })}%`;
	const gain = $derived(buy !== null ? sale >= buy : sale >= stop);
	const stopPct = $derived(buy ? (stop / buy - 1) * 100 : null);

	const dom = $derived.by(() => {
		const xs = [buy, stop, limit, sale, open, low, high].filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
		let lo = Math.min(...xs);
		let hi = Math.max(...xs);
		if (hi - lo < hi * 0.002) (lo -= hi * 0.01), (hi += hi * 0.01);
		return { lo, hi };
	});
	const x = (v: number) => PAD + ((v - dom.lo) / (dom.hi - dom.lo)) * Math.max(10, w - 2 * PAD);

	type Label = { x: number; text: string; side: 'top' | 'bottom'; strong?: boolean };
	/** each label goes to the first row on its side where it does not touch another; at the edges it hangs inward */
	const placed = $derived.by(() => {
		const want: Label[] = [];
		if (buy !== null) want.push({ x: x(buy), text: `${tx('Покупка', 'Buy')} ${p(buy)}`, side: 'top' });
		want.push({ x: x(stop), text: `${tx('Стоп', 'Stop')} ${p(stop)}${stopPct !== null ? ` (${pc(stopPct)})` : ''}`, side: 'top' });
		want.push({ x: x(sale), text: `${tx('Продажа', 'Sale')} ${p(sale)}${pnlPct !== null ? ` · ${pc(pnlPct)}` : ''}`, side: 'bottom', strong: true });
		if (limit !== null) want.push({ x: x(limit), text: `${tx('Лимит', 'Limit')} ${p(limit)}`, side: 'bottom' });
		const rows: Record<'top' | 'bottom', [number, number][][]> = { top: [], bottom: [] };
		return want.map((l) => {
			const width = l.text.length * FONT * 0.56;
			const anchor = l.x - width / 2 < 0 ? 'start' : l.x + width / 2 > w ? 'end' : 'middle';
			const a = anchor === 'start' ? Math.max(0, l.x - 4) : anchor === 'end' ? Math.min(w, l.x + 4) - width : l.x - width / 2;
			const span: [number, number] = [a - 6, a + width + 6];
			let r = rows[l.side].findIndex((row) => row.every(([s, e]) => span[1] < s || span[0] > e));
			if (r < 0) r = rows[l.side].push([]) - 1;
			rows[l.side][r].push(span);
			return { ...l, anchor, tx: anchor === 'start' ? Math.max(0, l.x - 4) : anchor === 'end' ? Math.min(w, l.x + 4) : l.x, row: r };
		});
	});
	const topRows = $derived(Math.max(1, ...placed.filter((l) => l.side === 'top').map((l) => l.row + 1)));
	const bottomRows = $derived(Math.max(1, ...placed.filter((l) => l.side === 'bottom').map((l) => l.row + 1)));
	const AX = $derived(topRows * ROW + 10);
	const H = $derived(AX + 10 + bottomRows * ROW + 2);
	const ly = (l: { side: 'top' | 'bottom'; row: number }) => (l.side === 'top' ? AX - 10 - l.row * ROW : AX + 10 + (l.row + 1) * ROW - 4);
	const summary = $derived(
		[
			buy !== null ? `${tx('покупка', 'buy')} ${p(buy)}` : '',
			`${tx('стоп', 'stop')} ${p(stop)}${stopPct !== null ? ` (${pc(stopPct)})` : ''}`,
			limit !== null ? `${tx('лимит', 'limit')} ${p(limit)}` : '',
			`${tx('продажа', 'sale')} ${p(sale)}${pnlPct !== null ? ` (${pc(pnlPct)})` : ''}`
		]
			.filter(Boolean)
			.join(', ')
	);
</script>

<div class="cycle" bind:clientWidth={w}>
	<svg width={w} height={H} role="img" aria-label={summary}>
		<line class="axis" x1={PAD} x2={w - PAD} y1={AX} y2={AX} />
		{#if low !== null && high !== null}
			<rect class="day" x={x(low)} y={AX + 4} width={Math.max(2, x(high) - x(low))} height="3" rx="1.5"><title>{tx('День продажи', 'The sale\'s day')}: {tx('мин.', 'low')} {p(low)} — {tx('макс.', 'high')} {p(high)}{open !== null ? `, ${tx('открытие', 'open')} ${p(open)}` : ''}</title></rect>
			{#if open !== null}<line class="open" x1={x(open)} x2={x(open)} y1={AX + 2} y2={AX + 9}><title>{tx('Открытие дня', 'The day\'s open')} {p(open)}</title></line>{/if}
		{/if}
		{#if buy !== null}
			<rect class="risk" x={Math.min(x(stop), x(buy))} y={AX - 4} width={Math.abs(x(buy) - x(stop))} height="8"><title>{tx('Риск до стопа', 'The risk to the stop')}: {p(Math.abs(buy - stop))}{stopPct !== null ? ` (${pc(stopPct)})` : ''}</title></rect>
			<line class="move" class:up={gain} class:down={!gain} x1={x(buy)} x2={x(sale)} y1={AX} y2={AX} />
		{/if}
		<line class="stop" x1={x(stop)} x2={x(stop)} y1={AX - 9} y2={AX + 9}><title>{tx('Стоп', 'Stop')} {p(stop)}</title></line>
		{#if limit !== null}<line class="limit" x1={x(limit)} x2={x(limit)} y1={AX - 6} y2={AX + 6}><title>{tx('Лимит', 'Limit')} {p(limit)}</title></line>{/if}
		{#if buy !== null}<circle class="buy" cx={x(buy)} cy={AX} r="4"><title>{tx('Покупка', 'Buy')} {p(buy)}</title></circle>{/if}
		<circle class="sale" class:up={gain} class:down={!gain} cx={x(sale)} cy={AX} r="5.5"><title>{tx('Продажа', 'Sale')} {p(sale)}{pnlPct !== null ? ` · ${pc(pnlPct)}` : ''}{pnlMoney !== null ? ` · ${money(pnlMoney, currency, true)}` : ''}</title></circle>
		{#each placed as l (l.text)}
			<text x={l.tx} y={ly(l)} text-anchor={l.anchor} class:strong={l.strong}>{l.text}</text>
		{/each}
	</svg>
</div>

<style>
	.cycle {
		width: 100%;
		margin: 6px 0 2px;
	}
	svg {
		display: block;
		overflow: visible;
	}
	text {
		font-size: 11px;
		fill: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	text.strong {
		fill: var(--text);
		font-weight: 600;
	}
	.axis {
		stroke: var(--line);
		stroke-width: 1;
	}
	.day {
		fill: var(--muted);
		opacity: 0.35;
	}
	.open {
		stroke: var(--muted);
		stroke-width: 1.5;
	}
	.risk {
		fill: var(--down);
		opacity: 0.14;
	}
	.move {
		stroke-width: 2;
		stroke-linecap: round;
	}
	.move.up {
		stroke: var(--up);
	}
	.move.down {
		stroke: var(--down);
	}
	.stop {
		stroke: var(--text);
		stroke-width: 1.5;
		stroke-dasharray: 3 2;
	}
	.limit {
		stroke: var(--muted);
		stroke-width: 1.5;
		stroke-dasharray: 1 2;
	}
	.buy {
		fill: var(--text);
		stroke: var(--surface);
		stroke-width: 2;
	}
	.sale {
		stroke: var(--surface);
		stroke-width: 2;
	}
	.sale.up {
		fill: var(--up);
	}
	.sale.down {
		fill: var(--down);
	}
</style>
