<script lang="ts">
	import TopBar from '#lib/TopBar.svelte';
	import Empty from '#lib/Empty.svelte';
	import TradeCycle from '#lib/portfolio/TradeCycle.svelte';
	import { loc, tx } from '#lib/i18n.js';
	import { money, priceText } from '#lib/portfolio.js';

	/**
	 * «Исполнение стопов» (owner 18.12.2026: «акции продали не в рамках стопа — проверить брокера: показатель
	 * надёжности, статистика и разницы»). By broker (the portfolio): the share of stop sales filled fairly, the average
	 * and the worst deviation, what the deviations cost; then each sale against its stop and the day's prices.
	 * Server: lib/server/execution.ts.
	 */
	type View = ReturnType<typeof import('#lib/server/execution.js').executionView>;
	type Sale = View['sales'][number];
	let v = $state<View | null>(null);
	let failed = $state(false);
	let only = $state<number | null>(null);
	$effect(() => {
		fetch('/api/execution')
			.then((r) => (r.ok ? r.json() : Promise.reject()))
			.then((j) => (v = j))
			.catch(() => (failed = true));
	});
	const sales = $derived(v ? v.sales.filter((s) => only === null || s.portfolioId === only) : []);
	const brokers = $derived(v ? v.brokers.filter((b) => only === null || b.portfolioId === only) : []);
	const d = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' });
	const pct = (x: number | null, sign = true) => (x === null ? '—' : `${sign && x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString(loc(), { maximumFractionDigits: 2 })}%`);
	const LABEL: Record<Sale['verdict'], [string, string]> = {
		ok: ['по стопу', 'at the stop'],
		gap: ['гэп', 'gap'],
		slip: ['проскальзывание', 'slippage'],
		limit: ['ниже лимита', 'under the limit'],
		early: ['выше стопа', 'over the stop'],
		late: ['с опозданием', 'late'],
		nodata: ['нет цен дня', 'no day prices']
	};
	const cur = (s: Sale) => v?.brokers.find((b) => b.portfolioId === s.portfolioId)?.currency ?? 'ILS';
	const tone = (x: Sale['verdict']) => (x === 'ok' || x === 'gap' ? 'good' : x === 'early' || x === 'nodata' ? 'warn' : 'bad');
	function explain(s: Sale) {
		const p = (x: number | null) => priceText(x, s.priceUnit);
		switch (s.verdict) {
			case 'ok':
				return tx(`Продано по ${p(s.price)} при стопе ${p(s.level)} — в пределах допуска.`, `Sold at ${p(s.price)} with the stop at ${p(s.level)} — within the tolerance.`);
			case 'gap':
				return tx(`День открылся ниже стопа (${p(s.open)}): честная цена — открытие, не стоп. Это рынок, а не брокер.`, `The day opened under the stop (${p(s.open)}): the fair price is the open, not the stop. That is the market, not the broker.`);
			case 'slip':
				return tx(`Продано на ${pct(s.deviationPct)} ниже ${s.fair === s.level ? 'стопа' : 'открытия'} (${p(s.fair)}), хотя минимум дня — ${p(s.low)}. Спроси брокера, почему так.`, `Sold ${pct(s.deviationPct)} under the ${s.fair === s.level ? 'stop' : 'open'} (${p(s.fair)}), while the day's low was ${p(s.low)}. Ask the broker why.`);
			case 'limit':
				return tx(`Стоп-лимит исполнен по ${p(s.price)} — ниже лимита ${p(s.limit)}. Так быть не должно: это нарушение приказа.`, `The stop-limit filled at ${p(s.price)} — under its limit ${p(s.limit)}. It must not: the order was broken.`);
			case 'early':
				return tx(`Минимум дня ${p(s.low)} не дошёл до стопа ${p(s.level)}. Если продавал не сам — брокер исполнил стоп раньше времени.`, `The day's low ${p(s.low)} did not reach the stop ${p(s.level)}. If you did not sell by hand, the broker filled the stop too early.`);
			case 'late':
				return tx(`Цена дошла до стопа ещё ${d(s.touchedOn!)}, а продано только ${d(s.date)}. Стоп не сработал вовремя.`, `The price reached the stop on ${d(s.touchedOn!)}, but it was sold only on ${d(s.date)}. The stop did not fire in time.`);
			default:
				return tx('Цен этого дня в базе нет — сверить нельзя.', 'No prices of that day — nothing to check against.');
		}
	}
</script>

<TopBar title={tx('Исполнение стопов', 'Stop fills')} help="trade.execution" back={{ href: '/more', label: tx('Ещё', 'More') }} />

{#if failed}
	<p class="muted">{tx('Не загрузилось: нет связи с сервером', 'Not loaded: no connection to the server')}</p>
{:else if !v}
	<p class="muted">…</p>
{:else if !v.sales.length}
	<Empty title={tx('Продаж по стопу ещё нет', 'No stop sales yet')}>
		<p>{tx('Сюда попадает продажа, сделанная, пока у брокера стоял стоп («Защитный план» → «Я выставил у брокера» в карточке позиции), или записанная с причиной выхода «Стоп». Её цена сверяется с уровнем стопа и ценами того дня.', 'Here comes a sale made while a stop stood at the broker («Protection plan» → «I placed it at the broker» on the position card), or recorded with the exit reason «Stop». Its price is checked against the stop\'s level and that day\'s prices.')}</p>
	</Empty>
{:else}
	{#if v.brokers.length > 1}
		<div class="chips" role="group" aria-label={tx('Брокер', 'Broker')}>
			<button class:on={only === null} aria-pressed={only === null} onclick={() => (only = null)}>{tx('Все', 'All')}</button>
			{#each v.brokers as b (b.portfolioId)}<button class:on={only === b.portfolioId} aria-pressed={only === b.portfolioId} onclick={() => (only = b.portfolioId)}>{b.portfolio}</button>{/each}
		</div>
	{/if}
	{#each brokers as b (b.portfolioId)}
		<section class="card">
			<h2>{b.portfolio}</h2>
			<div class="sum">
				<div>
					<span class="k">{tx('Надёжность', 'Reliability')}</span>
					<b class:good={(b.reliability ?? 0) >= 90} class:bad={b.reliability !== null && b.reliability < 70}>{b.reliability === null ? '—' : `${b.reliability}%`}</b>
					<span class="k">{tx(`честно исполнено ${b.ok + b.gap} из ${b.n - b.early - b.nodata}`, `filled fairly ${b.ok + b.gap} of ${b.n - b.early - b.nodata}`)}</span>
				</div>
				<div>
					<span class="k">{tx('Отклонение в среднем', 'Average deviation')}</span>
					<b>{pct(b.avgDeviationPct)}</b>
					<span class="k">{tx('худшее', 'worst')} {pct(b.worstDeviationPct)}</span>
				</div>
				<div>
					<span class="k">{tx('Стоило', 'Cost')}</span>
					<b class:bad={b.money < 0} class:good={b.money > 0}>{money(b.money, b.currency, true)}</b>
					<span class="k">{tx('против честной цены', 'against the fair price')}</span>
				</div>
			</div>
			<p class="counts">
				{#each (['ok', 'gap', 'slip', 'limit', 'late', 'early', 'nodata'] as const).filter((k) => b[k] > 0) as k (k)}
					<span class="tag {tone(k)}">{tx(...LABEL[k])}: {b[k]}</span>
				{/each}
			</p>
		</section>
	{/each}

	<h2 class="sub">{tx('Продажи', 'Sales')}</h2>
	<ul class="list">
		{#each sales as s (s.eventId)}
			<li>
				<div class="row">
					<a class="sym" href="/position/{s.positionId}">{s.symbol}</a>
					<span class="dt">{d(s.date)}{#if v.brokers.length > 1 && only === null} · {s.portfolio}{/if}</span>
					<span class="tag {tone(s.verdict)}">{tx(...LABEL[s.verdict])}</span>
				</div>
				<TradeCycle buy={s.buyPrice} stop={s.level} limit={s.limit} sale={s.price} open={s.open} low={s.low} high={s.high} priceUnit={s.priceUnit} pnlPct={s.pnlPct} pnlMoney={s.pnlMoney} currency={cur(s)} />
				<div class="nums">
					{#if s.buyPrice !== null}<span><span class="k">{tx('стоп от покупки', 'stop from the buy')}</span> {s.level < s.buyPrice ? '−' : '+'}{priceText(Math.abs(s.level - s.buyPrice), s.priceUnit)}{' · '}{pct((s.level / s.buyPrice - 1) * 100)}</span>{/if}
					{#if s.pnlPct !== null}<span class:bad={s.pnlPct < 0} class:good={s.pnlPct > 0}><span class="k">{tx('итог сделки', 'the trade')}</span> {pct(s.pnlPct)}{#if s.pnlMoney !== null}{' · '}{money(s.pnlMoney, cur(s), true)}{/if}</span>{/if}
					<span class:bad={s.deviationPct < 0 && s.verdict !== 'early'} class:good={s.deviationPct > 0}><span class="k">{tx('против стопа', 'vs the stop')}</span> {pct(s.deviationPct)}{#if s.verdict !== 'early'}{' · '}{money(s.money, cur(s), true)}{/if}</span>
					<span class="k">{s.type === 'trail' ? tx(`трейлинг ${s.trailPct}%`, `trailing ${s.trailPct}%`) : s.limit !== null ? tx('стоп-лимит', 'stop-limit') : s.source === 'plan' ? tx('стоп сделки', 'trade stop') : tx('стоп', 'stop')}</span>
				</div>
				<p class="why">{explain(s)}</p>
			</li>
		{/each}
	</ul>
	<p class="muted small">{tx(`По дневным ценам: порядок движений внутри дня неизвестен, поэтому допуск — ${v.tolerancePct}% или шаг цены. Честная цена — стоп, а если день открылся ниже — открытие. Трейлинг считается от закрытий, брокер может вести его от максимумов дня.`, `By daily prices: the order of moves within the day is unknown, so the tolerance is ${v.tolerancePct}% or a price tick. The fair price is the stop, or the open when the day opened under it. A trailing stop is counted from the closes; a broker may follow the day's highs.`)}</p>
{/if}

<style>
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s1);
		margin-bottom: var(--s3);
	}
	.chips button {
		min-height: 36px;
		padding: 0 var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.chips button.on {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--accent-text);
	}
	.card {
		margin-bottom: var(--s3);
		padding: var(--s3);
		border-radius: var(--r3);
		background: var(--surface);
	}
	h2 {
		margin: 0 0 var(--s2);
		font-size: var(--fs-m);
	}
	h2.sub {
		margin-top: var(--s4);
	}
	.sum {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s3) var(--s5);
	}
	.sum > div {
		display: flex;
		flex-direction: column;
	}
	.sum b {
		font-size: var(--fs-l);
		font-variant-numeric: tabular-nums;
	}
	.k {
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.counts {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin: var(--s2) 0 0;
	}
	.tag {
		padding: 2px 8px;
		border-radius: var(--r-pill);
		font-size: var(--fs-xs);
		white-space: nowrap;
		background: var(--surface-2);
	}
	.tag.good {
		color: var(--up);
	}
	.tag.bad {
		color: var(--down);
		font-weight: 600;
	}
	.tag.warn {
		color: var(--warn-text);
		background: var(--warn-bg);
	}
	.good {
		color: var(--up);
	}
	.bad {
		color: var(--down);
	}
	.list {
		list-style: none;
		margin: 0 0 var(--s3);
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.list li {
		padding: var(--s2) var(--s3);
		border-radius: var(--r2);
		background: var(--surface);
	}
	.row {
		display: flex;
		align-items: baseline;
		gap: var(--s2);
	}
	.sym {
		font-weight: 700;
		color: var(--text);
		text-decoration: none;
	}
	.dt {
		flex: 1;
		color: var(--muted);
		font-size: var(--fs-s);
	}
	.nums {
		display: flex;
		flex-wrap: wrap;
		gap: 2px var(--s3);
		margin-top: 4px;
		font-size: var(--fs-s);
		font-variant-numeric: tabular-nums;
	}
	.why {
		margin: 4px 0 0;
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.muted {
		color: var(--muted);
	}
	.small {
		font-size: var(--fs-xs);
	}
</style>
