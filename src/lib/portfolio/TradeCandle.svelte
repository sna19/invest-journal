<script lang="ts">
	import Shield from '@lucide/svelte/icons/shield';
	import Target from '@lucide/svelte/icons/target';
	import { ACT } from '../actions.js';
	import { loc, tx } from '../i18n.js';
	import { priceText } from '../portfolio.js';

	/**
	 * Owner 18.12.2026: «как свеча, где есть вся информация, горизонтальная; возьми у профессионалов; минимум текста,
	 * максимум графики, иконки». The trade as one candle on a price axis, as trade journals draw it:
	 * - the body from the purchase to the sale — green in profit, red in a loss (open = buy, close = sale);
	 * - the wick — the lowest and the highest price while held (MAE / MFE: how far it went against and for you);
	 * - the red zone from the purchase to the stop — the risk taken; the green one to the target (TradingView's
	 *   long-position tool); the stop dashed with a shield, the limit dotted, the target with its mark;
	 * - icons over the marks: bought, the stop, sold. No words in the glyph: a tap on a mark tells its price.
	 */
	interface Props {
		buy: number | null;
		stop: number;
		limit?: number | null;
		target?: number | null;
		sale: number;
		low?: number | null;
		high?: number | null;
		priceUnit: string;
	}
	let { buy, stop, limit = null, target = null, sale, low = null, high = null, priceUnit }: Props = $props();

	let w = $state(320);
	const PAD = 8;
	const ICON = 14;
	const AX = 30;
	const H = 60;
	const p = (x: number | null) => priceText(x, priceUnit);
	const pc = (a: number, b: number) => {
		const x = (a / b - 1) * 100;
		return `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString(loc(), { maximumFractionDigits: 1 })}%`;
	};
	const gain = $derived(sale >= (buy ?? stop));
	const dom = $derived.by(() => {
		const xs = [buy, stop, limit, target, sale, low, high].filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
		let lo = Math.min(...xs);
		let hi = Math.max(...xs);
		if (hi - lo < hi * 0.002) (lo -= hi * 0.01), (hi += hi * 0.01);
		return { lo, hi };
	});
	const x = (v: number) => PAD + ((v - dom.lo) / (dom.hi - dom.lo)) * Math.max(10, w - 2 * PAD);

	type Mark = 'stop' | 'buy' | 'sale' | 'target';
	/** the icons go over their marks; one that would touch another drops under the axis */
	const icons = $derived.by(() => {
		const want: { k: Mark; v: number }[] = [{ k: 'stop', v: stop }];
		if (buy !== null) want.push({ k: 'buy', v: buy });
		want.push({ k: 'sale', v: sale });
		if (target !== null) want.push({ k: 'target', v: target });
		const rows: number[][] = [[], []];
		return want.map((m) => {
			const cx = Math.min(w - ICON / 2, Math.max(ICON / 2, x(m.v)));
			const row = rows.findIndex((r) => r.every((o) => Math.abs(o - cx) > ICON + 2));
			if (row >= 0) rows[row].push(cx);
			return { ...m, cx, row };
		});
	});
	const title: Record<Mark, () => string> = {
		stop: () => `${tx('Стоп', 'Stop')} ${p(stop)}${buy ? ` · ${pc(stop, buy)}` : ''}`,
		buy: () => `${tx('Покупка', 'Buy')} ${p(buy)}`,
		sale: () => `${tx('Продажа', 'Sale')} ${p(sale)}${buy ? ` · ${pc(sale, buy)}` : ''}`,
		target: () => `${tx('Цель', 'Target')} ${p(target)}${buy && target ? ` · ${pc(target, buy)}` : ''}`
	};
	const label = $derived(
		[buy !== null ? title.buy() : '', title.stop(), limit !== null ? `${tx('лимит', 'limit')} ${p(limit)}` : '', target !== null ? title.target() : '', title.sale(), low !== null && high !== null ? `${tx('за время сделки', 'while held')} ${p(low)} — ${p(high)}` : '']
			.filter(Boolean)
			.join('; ')
	);
</script>

<div class="candle" bind:clientWidth={w}>
	<svg width={w} height={H} role="img" aria-label={label}>
		<line class="axis" x1={PAD} x2={w - PAD} y1={AX} y2={AX} />
		{#if buy !== null}
			<rect class="risk" x={Math.min(x(stop), x(buy))} y={AX - 11} width={Math.abs(x(buy) - x(stop))} height="22"><title>{tx('Риск до стопа', 'The risk to the stop')}: {p(Math.abs(buy - stop))} · {pc(stop, buy)}</title></rect>
			{#if target !== null}<rect class="reward" x={Math.min(x(target), x(buy))} y={AX - 11} width={Math.abs(x(target) - x(buy))} height="22"><title>{tx('До цели', 'To the target')}: {p(Math.abs(target - buy))} · {pc(target, buy)}</title></rect>{/if}
		{/if}
		{#if low !== null && high !== null}
			<line class="wick" x1={x(low)} x2={x(high)} y1={AX} y2={AX}><title>{tx('За время сделки', 'While held')}: {tx('мин.', 'low')} {p(low)}{buy ? ` (${pc(low, buy)})` : ''} — {tx('макс.', 'high')} {p(high)}{buy ? ` (${pc(high, buy)})` : ''}</title></line>
			<line class="wick" x1={x(low)} x2={x(low)} y1={AX - 4} y2={AX + 4} />
			<line class="wick" x1={x(high)} x2={x(high)} y1={AX - 4} y2={AX + 4} />
		{/if}
		{#if buy !== null}
			<rect class="body" class:up={gain} class:down={!gain} x={Math.min(x(buy), x(sale))} y={AX - 6} width={Math.max(2, Math.abs(x(sale) - x(buy)))} height="12" rx="2"><title>{title.sale()}</title></rect>
		{:else}
			<circle class="body" class:up={gain} class:down={!gain} cx={x(sale)} cy={AX} r="5"><title>{title.sale()}</title></circle>
		{/if}
		<line class="stop" x1={x(stop)} x2={x(stop)} y1={AX - 13} y2={AX + 13}><title>{title.stop()}</title></line>
		{#if limit !== null}<line class="limit" x1={x(limit)} x2={x(limit)} y1={AX - 9} y2={AX + 9}><title>{tx('Лимит', 'Limit')} {p(limit)}</title></line>{/if}
		{#if target !== null}<line class="target" x1={x(target)} x2={x(target)} y1={AX - 13} y2={AX + 13}><title>{title.target()}</title></line>{/if}
		{#each icons.filter((i) => i.row >= 0) as i (i.k)}
			<g class="ic k-{i.k}" class:up={i.k === 'sale' && gain} class:down={i.k === 'sale' && !gain}>
				<title>{title[i.k]()}</title>
				<rect x={i.cx - ICON / 2 - 2} y={i.row === 0 ? 0 : H - ICON - 4} width={ICON + 4} height={ICON + 4} fill="transparent" />
				{#if i.k === 'stop'}<Shield x={i.cx - ICON / 2} y={i.row === 0 ? 1 : H - ICON - 3} size={ICON} />
				{:else if i.k === 'buy'}<ACT.buy x={i.cx - ICON / 2} y={i.row === 0 ? 1 : H - ICON - 3} size={ICON} />
				{:else if i.k === 'sale'}<ACT.sell x={i.cx - ICON / 2} y={i.row === 0 ? 1 : H - ICON - 3} size={ICON} />
				{:else}<Target x={i.cx - ICON / 2} y={i.row === 0 ? 1 : H - ICON - 3} size={ICON} />{/if}
			</g>
		{/each}
	</svg>
</div>

<style>
	.candle {
		width: 100%;
		margin: 4px 0 0;
	}
	svg {
		display: block;
		overflow: visible;
	}
	.axis {
		stroke: var(--line);
	}
	.risk {
		fill: var(--down);
		opacity: 0.13;
	}
	.reward {
		fill: var(--up);
		opacity: 0.13;
	}
	.wick {
		stroke: var(--muted);
		stroke-width: 1.5;
	}
	.body {
		stroke: var(--surface);
		stroke-width: 2;
	}
	.body.up {
		fill: var(--up);
	}
	.body.down {
		fill: var(--down);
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
	.target {
		stroke: var(--up);
		stroke-width: 1.5;
	}
	.ic {
		color: var(--muted);
	}
	/* not «.stop»: that class draws the stop's dashed line, and an icon group must not inherit its stroke */
	.ic.k-stop {
		color: var(--text);
	}
	.ic.up {
		color: var(--up);
	}
	.ic.down {
		color: var(--down);
	}
</style>
