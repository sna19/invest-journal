<script lang="ts">
	import TrendingUp from '@lucide/svelte/icons/trending-up';
	import TrendingDown from '@lucide/svelte/icons/trending-down';
	import Minus from '@lucide/svelte/icons/minus';
	import HelpIcon from '../HelpIcon.svelte';
	import { loc, tx } from '../i18n.js';
	import { israelDate } from '../hypothesis.js';
	import { money, priceText, qtyText } from '../portfolio.js';
	import type { DayStory } from '../server/dayStory.js';

	/**
	 * «Что произошло» — the first thing on the portfolio's screen (owner 5.12.2026: «он не рассказывает сверху главное:
	 * что произошло вчера, что с портфелем, bottom line. Цифры, цифры, цифры. Мне важно открыть портфель и увидеть —
	 * что произошло сегодня (вчера)»). The day in a few sentences, in the order one asks: how much — against the
	 * market — because of what — what I did — how it stands in a longer view — what waits for a decision. The facts
	 * come from the server (lib/server/dayStory.ts); the words are made here.
	 */
	let { portfolioId, name, version = 0, real = true }: { portfolioId: number; name: string; version?: number; real?: boolean } = $props();
	let d = $state<DayStory | null>(null);
	let loaded = $state(false);
	/** what waits for a decision in this portfolio, by kind (the «Сигналы» screen's own lists, counted) */
	let wait = $state<{ k: string; n: number }[]>([]);
	$effect(() => {
		const id = portfolioId;
		void version;
		fetch(`/api/portfolios/${id}/day`)
			.then((r) => (r.ok ? r.json() : null))
			.then((j) => id === portfolioId && ((d = j), (loaded = true)))
			.catch(() => (loaded = true));
	});
	$effect(() => {
		const mine = name;
		void version;
		if (!real) return void (wait = []);
		fetch('/api/ideas')
			.then((r) => (r.ok ? r.json() : null))
			.then((j) => {
				if (!j?.day || mine !== name) return;
				const of = (xs: { portfolio?: string }[] | undefined) => (xs ?? []).filter((x) => x.portfolio === mine).length;
				const dips = ((j.day.dips ?? []) as { portfolio?: string; status?: string }[]).filter((x) => x.portfolio === mine && x.status === 'buy').length;
				wait = [
					{ k: 'sell', n: of(j.day.sell) },
					{ k: 'take', n: of(j.day.takes) },
					{ k: 'trend', n: of(j.day.trends) },
					{ k: 'dip', n: dips },
					{ k: 'review', n: of(j.day.review) + of(j.day.soft) },
					// a planned purchase whose price came, fell under its stop, or waits too long
					{ k: 'want', n: ((j.day.want ?? []) as { portfolio?: string; status?: string }[]).filter((x) => x.portfolio === mine && x.status !== 'wait').length }
				].filter((x) => x.n > 0);
			})
			.catch(() => {});
	});
	const WAIT: Record<string, [string, string]> = { sell: ['продать', 'sell'], take: ['забрать прибыль', 'take a gain'], trend: ['смена тренда', 'a turn of the trend'], dip: ['докупить', 'add'], review: ['пересмотреть', 'review'], want: ['«хочу купить»', '«want to buy»'] };

	const sg = (x: number, digits = 1) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString(loc(), { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
	const when = $derived.by(() => {
		if (!d) return '';
		const day = new Date(d.date + 'T12:00:00').toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short' });
		const today = israelDate();
		const yesterday = new Date(Date.parse(today + 'T12:00:00Z') - 86_400_000).toISOString().slice(0, 10);
		return d.live ? `${tx('Сегодня', 'Today')}, ${day}` : d.date === yesterday ? `${tx('Вчера', 'Yesterday')}, ${day}` : day.charAt(0).toUpperCase() + day.slice(1);
	});
	/** the day in a word: by how far the portfolio moved */
	const mood = $derived.by((): [string, string] => {
		const p = d?.pct ?? 0;
		return p >= 2 ? ['сильный рост', 'a strong rise'] : p >= 0.3 ? ['день в плюс', 'a day up'] : p > -0.3 ? ['спокойный день', 'a quiet day'] : p > -2 ? ['день в минус', 'a day down'] : ['сильное падение', 'a strong fall'];
	});
	const versus = $derived.by(() => {
		if (!d?.bench || d.pct === null) return null;
		const diff = d.pct - d.bench.pct;
		const idx = `${d.bench.label} ${sg(d.bench.pct)}%`;
		return Math.abs(diff) < 0.2
			? { tone: '', text: tx(`Вместе с рынком: ${idx}.`, `With the market: ${idx}.`) }
			: diff > 0
				? { tone: 'up', text: tx(`Лучше рынка на ${sg(diff).slice(1)} п.п.: ${idx}.`, `Ahead of the market by ${sg(diff).slice(1)} pts: ${idx}.`) }
				: { tone: 'down', text: tx(`Хуже рынка на ${sg(diff).slice(1)} п.п.: ${idx}.`, `Behind the market by ${sg(diff).slice(1)} pts: ${idx}.`) };
	});
	/** the mover that is more than half of the day by itself */
	const half = $derived(d && d.movers[0] && Math.abs(d.pct ?? 0) >= 0.3 && Math.sign(d.movers[0].money) === Math.sign(d.money) && Math.abs(d.movers[0].money) >= Math.abs(d.money) * 0.5 && d.movers.length > 1 ? d.movers[0].positionId : null);
	const fxShown = $derived(!!d?.fx && Math.abs(d.fx.money) >= Math.max(Math.abs(d.money) * 0.05, d.value * 0.0005));
	let all = $state(false);
	const EVENT: Record<string, [string, string]> = { buy: ['купил', 'bought'], sell: ['продал', 'sold'], dividend: ['дивиденд', 'a dividend'], deposit: ['внёс', 'put in'], withdraw: ['вывел', 'took out'] };
</script>

{#if d}
	{@const cur = d.currency}
	<section class="story" class:up={(d.pct ?? 0) >= 0.3} class:down={(d.pct ?? 0) <= -0.3} aria-label={tx('Что произошло', 'What happened')}>
		<header>
			<h2>{when}{#if d.live}<small> · {tx('сессия идёт', 'the session is on')}</small>{/if} — {tx(...mood)}</h2>
			<HelpIcon topicKey="portfolio.day" label={tx('что произошло', 'what happened')} />
		</header>
		<p class="line">
			<b class="big">{money(d.money, cur, true)}</b>
			{#if d.pct !== null}<b class="pct">{sg(d.pct)}%</b>{/if}
			<span class="muted">{tx('портфель стоит', 'the portfolio is worth')} {money(d.value, cur)}</span>
		</p>
		<p class="say">
			{#if versus}<span class={versus.tone}>{versus.text}</span>{' '}{/if}
			{#if d.up + d.down > 1}{tx(`Выросли ${d.up} из ${d.up + d.down} бумаг, упали ${d.down}.`, `${d.up} of ${d.up + d.down} securities rose, ${d.down} fell.`)}{/if}
			{#if fxShown && d.fx}{' '}{tx(`Из результата дня ${money(d.fx.money, cur, true)} — курс: доллар ${sg(d.fx.usdPct)}% к шекелю.`, `Of the day's result ${money(d.fx.money, cur, true)} is the rate: the dollar ${sg(d.fx.usdPct)}% against the shekel.`)}{/if}
		</p>
		{#if d.movers.length}
			<ul class="movers" aria-label={tx('Что двигало портфель', 'What moved the portfolio')}>
				{#each all ? d.movers : d.movers.slice(0, 3) as m (m.positionId)}
					<li>
						<a href="/security/{m.securityId}?position={m.positionId}{m.strong ? '#news' : ''}">
							<span class="ic" class:up={m.pct > 0} class:down={m.pct < 0}>{#if m.pct > 0}<TrendingUp size={15} />{:else if m.pct < 0}<TrendingDown size={15} />{:else}<Minus size={15} />{/if}</span>
							<b>{m.symbol}</b>
							<span class:up={m.pct > 0} class:down={m.pct < 0}>{sg(m.pct)}%</span>
							<span class="mm">{money(m.money, cur, true)}</span>
							{#if half === m.positionId}<span class="tag">{tx('больше половины дня', 'over half of the day')}</span>{/if}
							{#if m.strong}<span class="why">{tx('сильное движение', 'a strong move')}{#if m.strong.ownPct !== null}: {tx('рынок', 'market')} {sg(m.strong.marketPct ?? 0)} · {tx('сектор', 'sector')} {m.strong.sectorPct === null ? '—' : sg(m.strong.sectorPct)} · {tx('сама', 'itself')} {sg(m.strong.ownPct)}{/if}{#if m.strong.news} · {tx(`новостей: ${m.strong.news}`, `${m.strong.news} news`)}{/if} →</span>{/if}
						</a>
					</li>
				{/each}
			</ul>
			{#if d.movers.length > 3 && !all}<button class="lnk" onclick={() => (all = true)}>{tx('ещё', 'more')} {d.movers.length - 3}</button>{/if}
		{/if}
		{#if d.weekPct !== null || d.monthPct !== null || d.events.length || d.stale}
		<p class="foot">
			{#if d.weekPct !== null || d.monthPct !== null}<span>{#if d.weekPct !== null}{tx('за неделю', 'the week')} <b class:up={d.weekPct > 0} class:down={d.weekPct < 0}>{sg(d.weekPct)}%</b>{/if}{#if d.weekPct !== null && d.monthPct !== null}{' · '}{/if}{#if d.monthPct !== null}{tx('за месяц', 'the month')} <b class:up={d.monthPct > 0} class:down={d.monthPct < 0}>{sg(d.monthPct)}%</b>{/if}</span>{/if}
			{#if d.events.length}<span>{tx('Сделал', 'Done')}: {#each d.events as e, i (i)}{i ? ' · ' : ''}{tx(...EVENT[e.kind])}{#if e.symbol}{' '}{e.symbol}{/if}{#if e.qty !== null}{' '}{qtyText(e.qty)} {tx('шт.', 'sh.')}{#if e.price !== null && e.priceUnit}{' '}{tx('по', 'at')} {priceText(e.price, e.priceUnit)}{/if}{:else if e.amount !== null && e.currency}{' '}{money(e.amount, e.currency)}{/if}{/each}</span>{/if}
			{#if d.stale}<span>{tx(`Без цены за этот день: ${d.stale} (их биржа не торговала)`, `${d.stale} without a price of this day (their exchange was closed)`)}</span>{/if}
		</p>
		{/if}
		{#if wait.length}
			<a class="wait" href="/signals">{tx('Ждут решения', 'Waiting for a decision')}: {#each wait as w, i (w.k)}{i ? ' · ' : ''}{tx(...WAIT[w.k])} <b>{w.n}</b>{/each} →</a>
		{/if}
	</section>
{:else if loaded}
	<!-- nothing held, or no prices of two days yet: nothing to tell -->
{:else}
	<div class="skeleton" aria-hidden="true"></div>
{/if}

<style>
	.story {
		max-width: 720px;
		box-sizing: border-box;
		margin: 0 0 var(--s3);
		padding: var(--s3) var(--s4);
		border-radius: var(--r3);
		border-inline-start: 4px solid var(--line);
		background: var(--surface);
	}
	.story.up {
		border-inline-start-color: var(--up);
	}
	.story.down {
		border-inline-start-color: var(--down);
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
	}
	h2 {
		margin: 0;
		font-size: var(--fs-m, 1rem);
		font-weight: 600;
	}
	h2 small {
		font-weight: 400;
		color: var(--muted);
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 10px;
		margin: 4px 0 6px;
		font-variant-numeric: tabular-nums;
	}
	.big {
		font-size: 1.6rem;
		font-weight: 800;
		letter-spacing: -0.01em;
	}
	.pct {
		font-size: var(--fs-l, 1.15rem);
	}
	.story.up .big,
	.story.up .pct,
	.up {
		color: var(--up);
	}
	.story.down .big,
	.story.down .pct,
	.down {
		color: var(--down);
	}
	.muted {
		color: var(--muted);
		font-size: var(--fs-s);
	}
	.say {
		margin: 0 0 var(--s2);
		line-height: 1.4;
	}
	.movers {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.movers a {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 8px;
		padding: 6px 0;
		border-top: 1px solid var(--line);
		color: var(--text);
		text-decoration: none;
		font-variant-numeric: tabular-nums;
	}
	.ic {
		align-self: center;
		display: inline-grid;
		color: var(--muted);
	}
	.mm {
		margin-inline-start: auto;
		font-weight: 600;
	}
	.tag,
	.why {
		flex-basis: 100%;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.why {
		color: var(--link);
	}
	.lnk {
		padding: 4px 0;
		border: none;
		background: none;
		color: var(--link);
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.foot {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin: var(--s2) 0 0;
		padding-top: var(--s2);
		border-top: 1px solid var(--line);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.foot b {
		font-weight: 600;
	}
	.wait {
		display: block;
		margin: var(--s2) calc(-1 * var(--s2)) 0;
		padding: var(--s2);
		border-radius: var(--r2);
		background: var(--warn-bg);
		color: var(--warn-text);
		font-size: var(--fs-s);
		text-decoration: none;
	}
	.skeleton {
		height: 120px;
		margin-bottom: var(--s3);
		border-radius: var(--r3);
		background: var(--surface);
	}
</style>
