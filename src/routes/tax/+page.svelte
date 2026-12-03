<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import GuideChapters from '#lib/GuideChapters.svelte';
	import TopBar from '#lib/TopBar.svelte';
	import HelpIcon from '#lib/HelpIcon.svelte';
	import { dividendNet, realGain, saleEffect, TAX_DEFAULTS, type TaxRates } from '#lib/tax.js';
	import { loc, tx } from '#lib/i18n.js';

	/**
	 * «Налоги» (owner 3.12.2026): first the alphabet — what is taxed, how much, who pays, how a loss lowers the tax,
	 * what to do in December, dividends in Israel and in the US — in chapters of plain words and steps; then the
	 * calculator that follows the same rules: one more sale in the year, a gain in a foreign currency, a dividend's
	 * way. Every rate is a setting kept on the device. An estimate — the broker's form 867 is the authority.
	 */
	type View = 'guide' | 'calc' | 'year' | 'div';
	const asked = page.url.searchParams.get('v');
	// in December the year's steps come first: that is when they are due
	let view = $state<View>(asked === 'calc' || asked === 'year' || asked === 'div' ? asked : asked === 'guide' ? 'guide' : new Date().getMonth() === 11 ? 'year' : 'guide');
	type Year = ReturnType<typeof import('#lib/server/taxYear.js').taxYear>;
	let year = $state<Year | null>(null);
	let yearFailed = $state(false);
	async function loadYear() {
		const r = await fetch('/api/tax').catch(() => null);
		if (r?.ok) year = await r.json();
		else yearFailed = true;
	}
	$effect(() => {
		if (view === 'year' && !year && !yearFailed) void loadYear();
	});
	// «Дивиденды»: what is held and pays, security by security
	type Divs = ReturnType<typeof import('#lib/server/dividendTax.js').dividendTax>;
	let divs = $state<Divs | null>(null);
	let divsFailed = $state(false);
	$effect(() => {
		if (view === 'div' && !divs && !divsFailed)
			fetch('/api/tax?dividends=1')
				.then((r) => (r.ok ? r.json() : null))
				.then((j) => (j ? (divs = j) : (divsFailed = true)))
				.catch(() => (divsFailed = true));
	});
	const ADVICE: Record<Divs['rows'][number]['advice'], { tag: [string, string]; what: [string, string] }> = {
		il: {
			tag: ['израильский плательщик', 'an Israeli payer'],
			what: ['Налог удерживает брокер в Израиле. Убыток, реализованный в этом году на том же счёте, может вернуть его. Для дохода израильский плательщик налогово не хуже американского.', 'The broker keeps the tax in Israel. A loss realized this year in the same account can bring it back. For income an Israeli payer is no worse by tax than an American one.']
		},
		us_income: {
			tag: ['США · держится ради дохода', 'US · held for income'],
			what: ['Четверть каждой выплаты остаётся в США и убытками не возвращается. Если бумага нужна ради дивиденда — сравни то, что доходит до счёта, с израильским плательщиком или с накапливающим фондом. Если ради роста — дивиденд здесь побочный, и менять нечего.', 'A quarter of every payment stays in the US and no loss brings it back. If the share is held for its dividend — compare what reaches the account with an Israeli payer or an accumulating fund. If for growth — the dividend is a by-product and nothing needs changing.']
		},
		us_fund: {
			tag: ['США · фонд с выплатами', 'US · a distributing fund'],
			what: ['Фонд выплачивает дивиденды, и с каждой выплаты уходит четверть. У многих таких фондов есть накапливающий аналог (обычно ирландский UCITS): дивиденды копятся внутри, твой налог откладывается до продажи. Проверь у брокера, доступен ли аналог, и у бухгалтера — налог по нему. Менять уже купленный фонд ради этого — значит заплатить налог с прибыли сейчас; чаще разумнее направлять в аналог новые деньги.', 'The fund pays its dividends out, and a quarter of each payment goes. Many such funds have an accumulating twin (usually an Irish UCITS): the dividends stay inside and your tax waits until the sale. Check with the broker whether the twin is on offer, and with an accountant — its tax. Switching a fund already held means paying the tax of its gain now; more often it is wiser to send new money to the twin.']
		},
		us_growth: {
			tag: ['США · дивиденд побочный', 'US · the dividend is a by-product'],
			what: ['Дивиденд мал: бумага держится ради роста. Налог с выплат остаётся в США, но сумма невелика — менять из-за него нечего.', 'The dividend is small: the share is held for growth. The tax of its payments stays in the US, but the sum is small — nothing to change for its sake.']
		}
	};
	let open = $state<string | null>(page.url.searchParams.get('c'));
	let calc = $state<'sale' | 'fx' | 'div'>('sale');

	// what is typed stays on the device: the calculator is come back to
	let rates = $state<TaxRates>({ ...TAX_DEFAULTS });
	let surtax = $state(false);
	let sale = $state({ result: '', gains: '', losses: '', dividends: '', carried: '' });
	let fx = $state({ qty: '', buy: '', sell: '', fxBuy: '', fxSell: '' });
	let div = $state({ gross: '', market: 'US' as 'US' | 'IL', w8: true });
	const KEY = 'tax-calc';
	onMount(() => {
		try {
			const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
			if (v) {
				rates = { ...TAX_DEFAULTS, ...v.rates };
				surtax = !!v.surtax;
				sale = { ...sale, ...v.sale };
				fx = { ...fx, ...v.fx };
				div = { ...div, ...v.div };
				if (v.calc === 'fx' || v.calc === 'div') calc = v.calc;
			}
		} catch {
			/* private mode */
		}
	});
	$effect(() => {
		const all = JSON.stringify({ rates, surtax, sale, fx, div, calc });
		try {
			localStorage.setItem(KEY, all);
		} catch {
			/* private mode */
		}
	});
	function keep() {
		const u = new URL(page.url.href);
		const set = (k: string, v: string | null) => (v ? u.searchParams.set(k, v) : u.searchParams.delete(k));
		set('v', view);
		set('c', view === 'guide' ? open : null);
		replaceState(u, {});
	}
	const num = (s: string | number) => {
		const x = Number(String(s).replace(/\s/g, '').replace(',', '.').replace('−', '-'));
		return Number.isFinite(x) ? x : 0;
	};
	const r = $derived<TaxRates>({ ...rates, surtaxPct: surtax ? 5 : 0 });
	const il = (x: number) => `${Math.round(x).toLocaleString(loc())} ₪`;
	const il2 = (x: number) => `${x.toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₪`;

	const yearIn = $derived({ gains: num(sale.gains), losses: num(sale.losses), dividends: num(sale.dividends), carried: num(sale.carried) });
	const eff = $derived(saleEffect(yearIn, num(sale.result), r));
	const g = $derived(realGain(num(fx.qty), num(fx.buy), num(fx.sell), num(fx.fxBuy), num(fx.fxSell)));
	const fxReady = $derived(num(fx.qty) > 0 && num(fx.buy) > 0 && num(fx.sell) > 0 && num(fx.fxBuy) > 0 && num(fx.fxSell) > 0);
	const d = $derived(dividendNet(num(div.gross), div.market, div.w8, r));
	const rate = $derived(r.gainPct + r.surtaxPct);

	/** what the sale does, in a sentence */
	const verdict = $derived.by(() => {
		const x = num(sale.result);
		if (!x) return tx('Впиши прибыль или убыток этой продажи — убыток со знаком минус.', 'Type this sale\'s gain or loss — a loss with a minus.');
		if (x > 0) {
			if (eff.taxChange <= 0.005) return tx('Эта продажа не добавит налога: её прибыль закрывают убытки.', 'This sale adds no tax: losses cover its gain.');
			if (eff.taxChange < eff.alone - 0.005) return tx(`Налог с этой продажи — ${il(eff.taxChange)} вместо ${il(eff.alone)}: часть прибыли закрывают убытки.`, `The tax of this sale is ${il(eff.taxChange)} instead of ${il(eff.alone)}: losses cover a part of the gain.`);
			return tx(`Эта продажа добавит ${il(eff.taxChange)} налога (${rate}% от прибыли).`, `This sale adds ${il(eff.taxChange)} of tax (${rate}% of the gain).`);
		}
		if (eff.taxChange < -0.005) return tx(`Этот убыток вернёт ${il(-eff.taxChange)} налога за год.`, `This loss gives back ${il(-eff.taxChange)} of the year's tax.`);
		return tx('В этом году этому убытку нечего закрывать. Он перейдёт на следующие годы — только если подать годовой отчёт.', 'This year the loss has nothing to cover. It goes to later years — only with a yearly return.');
	});
</script>

<svelte:head><title>{tx('Налоги', 'Taxes')}</title></svelte:head>

<TopBar title={tx('Налоги', 'Taxes')} help="tax.screen" back={{ href: '/more', label: tx('Ещё', 'More') }} />

<div class="seg" role="radiogroup" aria-label={tx('Раздел', 'Section')}>
	<button role="radio" aria-checked={view === 'guide'} class:on={view === 'guide'} onclick={() => ((view = 'guide'), keep())}>{tx('Азбука', 'The alphabet')}</button>
	<button role="radio" aria-checked={view === 'year'} class:on={view === 'year'} onclick={() => ((view = 'year'), keep())}>{tx('Мой год', 'My year')}</button>
	<button role="radio" aria-checked={view === 'div'} class:on={view === 'div'} onclick={() => ((view = 'div'), keep())}>{tx('Дивиденды', 'Dividends')}</button>
	<button role="radio" aria-checked={view === 'calc'} class:on={view === 'calc'} onclick={() => ((view = 'calc'), keep())}>{tx('Калькулятор', 'Calculator')}</button>
</div>

{#if view === 'guide'}
	<p class="note">{tx('Израильский житель, биржи Израиля и США. Читай по порядку: каждая глава опирается на предыдущие. Это объяснение общих правил, не консультация — последняя глава говорит, что проверено и что нет.', 'An Israeli resident, the exchanges of Israel and the US. Read in order: each chapter stands on the ones before. An explanation of the general rules, not advice — the last chapter says what was checked and what was not.')}</p>
	{#if loc() !== 'ru-RU'}<p class="note">The chapters are written in Russian for now.</p>{/if}
	<GuideChapters set="tax" bind:open onchange={keep} />
{:else if view === 'div'}
	{#if divsFailed}
		<p class="muted">{tx('Не загрузилось. Открой экран ещё раз.', 'It did not load. Open the screen again.')}</p>
	{:else if !divs}
		<p class="muted">…</p>
	{:else if !divs.rows.length}
		<p class="muted">{tx('В настоящих портфелях нет бумаг, плативших дивиденды за последние 12 месяцев.', 'The real portfolios hold nothing that paid a dividend in the last 12 months.')}</p>
	{:else}
		<p class="note">{tx(`С дивиденда берут ${divs.ratePct}% сразу при выплате. Разница — где: налог, удержанный в Израиле, убыток года может вернуть; удержанный в США — нет. Ниже — каждая твоя бумага: сколько она приносит за год и что с этим делать. Оценка по выплатам последних 12 месяцев, в шекелях по сегодняшнему курсу.`, `${divs.ratePct}% of a dividend is taken at the payment. The difference is where: a tax kept in Israel can come back by a loss of the year; one kept in the US cannot. Below — each of your securities: what a year of it brings and what to do about it. An estimate from the last 12 months' payments, in shekels at today's rate.`)}</p>
		<section class="card">
			<h2>{tx('За год — всего', 'A year — in all')}</h2>
			<table class="out one">
				<tbody>
					<tr><th>{tx('Дивиденды до налога', 'Dividends before tax')}</th><td>{il(divs.total.gross)}</td></tr>
					<tr><th>{tx('Налог при выплате', 'The tax at the payment')}</th><td>{il(divs.total.tax)}</td></tr>
					<tr class="sum"><th>{tx('Дойдёт до счёта', 'Reaches the account')}</th><td>{il(divs.total.net)}</td></tr>
					{#if divs.us.n}<tr><th>{tx('из налога — в США, не возвращается убытками', 'of the tax — in the US, no loss brings it back')}</th><td>{il(divs.us.tax)}</td></tr>{/if}
					{#if divs.il.n}<tr><th>{tx('из налога — в Израиле, убыток года может вернуть', 'of the tax — in Israel, a loss of the year can bring it back')}</th><td>{il(divs.il.tax)}</td></tr>{/if}
				</tbody>
			</table>
			{#if divs.us.n}<p class="note">{tx('Проверь у брокера форму W-8BEN: с ней США удерживают 25%, без неё — 30%. Израильский брокер обычно оформляет её сам.', 'Check the W-8BEN form at the broker: with it the US keeps 25%, without it — 30%. An Israeli broker usually files it by itself.')}</p>{/if}
		</section>
		{#each divs.rows as d (d.positionId)}
			<section class="card divrow">
				<h2><a href="/security/{d.securityId}?position={d.positionId}">{d.symbol}</a> <span class="tag" class:il={d.payer === 'IL'}>{tx(...ADVICE[d.advice].tag)}</span></h2>
				<p class="who">{d.name} · {d.portfolio}{#if d.yieldPct !== null}{' · '}{tx('доходность', 'yield')} {d.yieldPct.toLocaleString(loc(), { maximumFractionDigits: 1 })}%{/if}{#if d.cut}{' · '}<b class="cut">{tx('дивиденд снижали', 'the dividend was cut')}</b>{/if}</p>
				<p class="nums"><span>{tx('за год', 'a year')} <b>{il(d.gross)}</b></span><span>{tx('налог', 'tax')} <b>{il(d.tax)}</b></span><span>{tx('на счёт', 'to the account')} <b>{il(d.net)}</b></span></p>
				<p class="what">{tx(...ADVICE[d.advice].what)}</p>
			</section>
		{/each}
		<p class="note">{tx('Это объяснение общих правил, а не консультация. Подробно — «Азбука», глава «Дивиденды: Израиль и США».', 'This is an explanation of the general rules, not advice. In detail — «The alphabet», the chapter «Dividends: Israel and the US».')} <button class="lnk" onclick={() => ((view = 'guide'), (open = 'dividends'), keep())}>{tx('Открыть главу', 'Open the chapter')} →</button></p>
	{/if}
{:else if view === 'year'}
	{#if yearFailed}
		<p class="muted">{tx('Не загрузилось. Открой экран ещё раз.', 'It did not load. Open the screen again.')}</p>
	{:else if !year}
		<p class="muted">…</p>
	{:else}
		<p class="note">
			<b>{tx(`До конца ${year.year} года — ${year.daysLeft} дн.`, `${year.daysLeft} days to the end of ${year.year}.`)}</b>
			{year.december ? tx('Шаги ниже — на этот месяц: сделай их до 24 декабря, чтобы сделки рассчитались в этом году.', 'The steps below are for this month: take them by 24 December so that the trades settle this year.') : tx('Шаги станут срочными в декабре — тогда придёт напоминание. Смотреть можно всегда: чем раньше видишь картину года, тем спокойнее декабрь.', 'The steps become urgent in December — a reminder comes then. You can look any time: the earlier the year is seen, the calmer December is.')}
		</p>
		<p class="note">{tx('Каждый портфель — счёт у своего брокера. Израильский брокер сам зачитывает убытки года против прибыли на своём счёте и 31 декабря забывает остаток. Числа — оценка по сделкам из журнала, в шекелях по сегодняшнему курсу; точные — у брокера.', 'Each portfolio is an account at its broker. An Israeli broker sets the year\'s losses off against the gains of its own account and forgets what is left on 31 December. The numbers are an estimate from the journal\'s trades, in shekels at today\'s rate; the exact ones are the broker\'s.')}</p>
		{#if !year.accounts.length}<p class="muted">{tx('Реальных портфелей нет.', 'No real portfolios.')}</p>{/if}
		{#each year.accounts as a (a.portfolioId)}
			<section class="card acct" class:todo={a.advice !== 'none'}>
				<h2>{a.portfolio}</h2>
				{#if a.advice === 'none' && a.gain < 1 && a.loss < 1}
					<p class="quiet">{tx('В этом году продаж не было — делать ничего не нужно.', 'No sales this year — nothing to do.')}</p>
				{:else}
				<table class="out one">
					<tbody>
						<tr><th>{tx('Реализованная прибыль за год', 'Gains realized this year')}</th><td>{il(a.gain)}</td></tr>
						<tr><th>{tx('Реализованные убытки за год', 'Losses realized this year')}</th><td>{il(a.loss)}</td></tr>
						<tr class="sum"><th>{tx('Налог с продаж за год, оценка', 'The tax of the year\'s sales, an estimate')}</th><td>{il(a.tax)}</td></tr>
						{#if a.result.carryNew >= 1}<tr class="sum"><th>{tx('Убыток, который сгорит 31 декабря', 'The loss that burns on 31 December')}</th><td>{il(a.result.carryNew)}</td></tr>{/if}
						{#if a.dividends >= 1}<tr><th>{tx('Дивиденды за год, как записаны', 'Dividends this year, as recorded')}</th><td>{il(a.dividends)}</td></tr>{/if}
					</tbody>
				</table>
				{#if a.dividends >= 1}<p class="note">{tx('Дивиденды в расчёт не входят: налог с них удержан при выплате. Убыток года возвращает налог с израильских дивидендов, с американских — нет (глава «Дивиденды»).', 'Dividends stay out of the count: their tax was kept at the payment. A loss of the year brings back the tax of Israeli dividends, not of American ones (the chapter «Dividends»).')}</p>{/if}
				{#if a.advice === 'harvest'}
					<p class="verdict good">{tx(`Можно вернуть до ${il(a.amount)} налога.`, `Up to ${il(a.amount)} of tax can come back.`)}</p>
					<ol class="mentor">
						<li>{tx('С прибыли года брокер уже удержал налог. У тебя есть бумаги, которые сейчас дешевле цены покупки. Продажа любой из них до конца года создаст убыток — и брокер вернёт часть налога.', 'The broker has already kept the tax of the year\'s gains. Some of your securities are cheaper now than you paid. Selling any of them before the year ends makes a loss — and the broker gives a part of the tax back.')}</li>
						<li>
							{tx('Вот они, начиная с самой убыточной:', 'Here they are, the deepest first:')}
							<ul class="pos">
								{#each a.losers as x (x.positionId)}
									<li><a href="/security/{x.securityId}?position={x.positionId}"><b>{x.symbol}</b></a> <span>{tx('убыток', 'a loss of')} {il(x.loss)}</span> <span class="up">→ {tx('вернёт', 'gives back')} {il(x.saves)}</span></li>
								{/each}
							</ul>
						</li>
						<li>{tx('По каждой ответь: держал бы я её дальше? Нет — продай и не возвращайся: двойная польза. Да — продай и вернись через несколько дней или купи похожий фонд. Продать и сразу купить ту же бумагу только ради налога — рискованно (глава «Декабрь»).', 'For each one answer: would I hold it further? No — sell and do not come back: a double gain. Yes — sell and return in a few days, or buy a similar fund. Selling and buying the same security at once for the tax alone is risky (the chapter «December»).')}</li>
						<li>{tx('Сделай это до 24 декабря: сделка должна рассчитаться в этом году. Внеси продажу в журнал — этот экран пересчитается.', 'Do it by 24 December: the trade has to settle this year. Enter the sale in the journal — this screen counts again.')}</li>
						<li>{tx('Проверь у брокера, что налог вернулся на счёт: сразу или при ближайшем перерасчёте. В январе сверь итог по форме 867.', 'Check at the broker that the tax came back to the account: at once or at the next recount. In January compare the result with form 867.')}</li>
					</ol>
				{:else if a.advice === 'shield'}
					<p class="verdict bad">{tx(`Убыток ${il(a.amount)} сгорит 31 декабря.`, `A loss of ${il(a.amount)} burns on 31 December.`)}</p>
					<ol class="mentor">
						<li>{tx('В этом году на этом счёте убытков больше, чем прибыли. Остаток брокер помнит только до 31 декабря. Ты не подаёшь годовой отчёт — значит, он пропадёт.', 'This year the account has more losses than gains. The broker remembers the rest only until 31 December. You do not file a yearly return — so it is lost.')}</li>
						<li>
							{tx('Забери прибыль, которая с ним встретится, — налога с неё не будет:', 'Take a gain that meets it — it costs no tax:')}
							<ul class="pos">
								{#each a.winners as x (x.positionId)}
									<li><a href="/security/{x.securityId}?position={x.positionId}"><b>{x.symbol}</b></a> <span>{tx('продать', 'sell')} {x.sellQty.toLocaleString(loc())} {tx('из', 'of')} {x.qty.toLocaleString(loc())} {tx('шт.', 'sh.')}</span> <span class="up">→ {tx('закроет', 'covers')} {il(x.covers)}</span></li>
								{/each}
							</ul>
						</li>
						<li>{tx('Выбирай бумагу, по которой и так хотел сократить позицию. Если она нужна дальше — можно купить обратно: цена покупки станет выше, будущий налог меньше.', 'Choose a security you meant to trim anyway. If you need it further you may buy it back: the buy price becomes higher, the tax to come — lower.')}</li>
						<li>{tx('Сделай это до 24 декабря. Внеси продажу в журнал — экран пересчитается.', 'Do it by 24 December. Enter the sale in the journal — the screen counts again.')}</li>
						<li>{tx('Другой путь — подать годовой отчёт: убыток перенесётся на следующие годы и не сгорит (глава «Годовой отчёт»). Тогда спешить с продажей не нужно.', 'The other way is a yearly return: the loss goes to later years and does not burn (the chapter «The yearly return»). Then there is no hurry to sell.')}</li>
					</ol>
				{:else}
					<p class="verdict calm">{a.tax >= 1 ? tx('Налог года есть, но бумаг в минусе нет — вернуть его нечем. Делать ничего не нужно.', 'There is a tax for the year, but nothing stands under water — nothing brings it back. Nothing to do.') : tx('Ни налога к возврату, ни убытка, который сгорит. Делать ничего не нужно.', 'No tax to bring back and no loss to burn. Nothing to do.')}</p>
				{/if}
				{/if}
			</section>
		{/each}
		{#if year.accounts.some((a) => a.advice === 'harvest') && year.accounts.some((a) => a.advice === 'shield')}
			<p class="note">{tx('У одного брокера — налог, у другого — убыток, который сгорит. Сами они не встретятся: брокеры не видят счета друг друга. Свести их может только годовой отчёт — налоговая вернёт переплату.', 'One broker holds a tax, another a loss that burns. They do not meet by themselves: brokers do not see each other\'s accounts. Only a yearly return brings them together — the tax authority gives the overpayment back.')}</p>
		{/if}
	{/if}
{:else}
	<div class="chips" role="radiogroup" aria-label={tx('Что посчитать', 'What to count')}>
		<button role="radio" aria-checked={calc === 'sale'} class:on={calc === 'sale'} onclick={() => (calc = 'sale')}>{tx('Продажа и год', 'A sale and the year')}</button>
		<button role="radio" aria-checked={calc === 'fx'} class:on={calc === 'fx'} onclick={() => (calc = 'fx')}>{tx('Валюта', 'Currency')}</button>
		<button role="radio" aria-checked={calc === 'div'} class:on={calc === 'div'} onclick={() => (calc = 'div')}>{tx('Дивиденд', 'A dividend')}</button>
	</div>

	{#if calc === 'sale'}
		<section class="card">
			<h2>{tx('Что будет, если я продам', 'What if I sell')} <HelpIcon topicKey="tax.screen" label={tx('налоги', 'taxes')} /></h2>
			<label class="big">{tx('Прибыль этой продажи, ₪ (убыток — с минусом)', 'This sale\'s gain, ₪ (a loss with a minus)')}<input inputmode="text" placeholder="0" bind:value={sale.result} /></label>
			<p class="cap">{tx('Уже за этот год', 'Already this year')}</p>
			<div class="grid">
				<label>{tx('Реализованная прибыль, ₪', 'Realized gains, ₪')}<input inputmode="decimal" placeholder="0" bind:value={sale.gains} /></label>
				<label>{tx('Реализованные убытки, ₪', 'Realized losses, ₪')}<input inputmode="decimal" placeholder="0" bind:value={sale.losses} /></label>
				<label>{tx('Дивиденды и проценты от бумаг, ₪', 'Dividends and interest from securities, ₪')}<input inputmode="decimal" placeholder="0" bind:value={sale.dividends} /></label>
				<label>{tx('Убытки прошлых лет (из годового отчёта), ₪', 'Losses of earlier years (from a yearly return), ₪')}<input inputmode="decimal" placeholder="0" bind:value={sale.carried} /></label>
			</div>
			<p class="verdict" class:good={eff.taxChange < -0.005} class:bad={eff.taxChange > 0.005}>{verdict}</p>
			<table class="out">
				<thead><tr><th></th><th>{tx('До продажи', 'Before')}</th><th>{tx('После', 'After')}</th></tr></thead>
				<tbody>
					<tr><th>{tx('Прибыль, с которой берут налог', 'Gains the tax is counted from')}</th><td>{il(eff.before.taxedGains)}</td><td>{il(eff.after.taxedGains)}</td></tr>
					<tr><th>{tx('Дивиденды, с которых берут налог', 'Dividends the tax is counted from')}</th><td>{il(eff.before.taxedDividends)}</td><td>{il(eff.after.taxedDividends)}</td></tr>
					<tr class="sum"><th>{tx('Налог за год', 'The year\'s tax')} · {rate}%</th><td>{il(eff.before.tax)}</td><td>{il(eff.after.tax)}</td></tr>
					<tr><th>{tx('Убыток, который останется на будущее', 'The loss left for later')}</th><td>{il(eff.before.carryNew + eff.before.carryOld)}</td><td>{il(eff.after.carryNew + eff.after.carryOld)}</td></tr>
				</tbody>
			</table>
			{#if eff.after.carryNew > 0.005}<p class="note">{tx(`Из остатка ${il(eff.after.carryNew)} — убыток этого года: у брокера он обнулится 31 декабря. Чтобы сохранить его, нужен годовой отчёт.`, `Of what is left, ${il(eff.after.carryNew)} is this year's loss: the broker forgets it on 31 December. A yearly return keeps it.`)}</p>{/if}
		</section>
	{:else if calc === 'fx'}
		<section class="card">
			<h2>{tx('Прибыль бумаги в валюте — в шекелях', 'A gain in a foreign currency — in shekels')}</h2>
			<div class="grid">
				<label>{tx('Количество', 'Quantity')}<input inputmode="decimal" placeholder="10" bind:value={fx.qty} /></label>
				<span></span>
				<label>{tx('Цена покупки, в валюте', 'Buy price, in the currency')}<input inputmode="decimal" placeholder="100" bind:value={fx.buy} /></label>
				<label>{tx('Курс в день покупки', 'The rate on the buy day')}<input inputmode="decimal" placeholder="3,50" bind:value={fx.fxBuy} /></label>
				<label>{tx('Цена продажи, в валюте', 'Sell price, in the currency')}<input inputmode="decimal" placeholder="120" bind:value={fx.sell} /></label>
				<label>{tx('Курс в день продажи', 'The rate on the sell day')}<input inputmode="decimal" placeholder="3,85" bind:value={fx.fxSell} /></label>
			</div>
			{#if fxReady}
				<table class="out one">
					<tbody>
						<tr><th>{tx('Купил, в шекелях', 'Bought, in shekels')}</th><td>{il2(g.cost)}</td></tr>
						<tr><th>{tx('Продал, в шекелях', 'Sold, in shekels')}</th><td>{il2(g.proceeds)}</td></tr>
						<tr><th>{tx('Прибыль в шекелях', 'The gain in shekels')}</th><td>{il2(g.nominal)}</td></tr>
						<tr><th>{tx('Из неё сделала только валюта — не облагается', 'Of it the currency alone made — not taxed')}</th><td>{il2(g.currencyPart)}</td></tr>
						<tr class="sum"><th>{g.real >= 0 ? tx('Реальная прибыль', 'The real gain') : tx('Убыток', 'The loss')}</th><td>{il2(g.real)}</td></tr>
						<tr class="sum"><th>{tx('Налог', 'The tax')} · {rate}%</th><td>{il2(Math.max(0, g.real) * (rate / 100))}</td></tr>
					</tbody>
				</table>
				<button class="link" onclick={() => ((sale.result = String(Math.round(g.real))), (calc = 'sale'))}>{tx('Подставить в «Продажа и год» →', 'Put it into «A sale and the year» →')}</button>
			{:else}
				<p class="note">{tx('Заполни пять полей — увидишь расчёт по шагам, как в главе «Прибыль считается в шекелях».', 'Fill the five fields to see the steps, as in the chapter «The gain is counted in shekels».')}</p>
			{/if}
		</section>
	{:else}
		<section class="card">
			<h2>{tx('Дивиденд: сколько дойдёт до счёта', 'A dividend: how much reaches the account')}</h2>
			<div class="grid">
				<label>{tx('Дивиденд до налога', 'The dividend before tax')}<input inputmode="decimal" placeholder="1000" bind:value={div.gross} /></label>
				<label>{tx('Чья бумага', 'Whose security')}
					<select bind:value={div.market}><option value="US">{tx('США', 'US')}</option><option value="IL">{tx('Израиль', 'Israel')}</option></select>
				</label>
			</div>
			{#if div.market === 'US'}<label class="cb"><input type="checkbox" bind:checked={div.w8} /> {tx('Форма W-8BEN у брокера есть', 'The broker has my W-8BEN form')}</label>{/if}
			<table class="out one">
				<tbody>
					{#if div.market === 'US'}<tr><th>{tx('Удержат в США', 'Kept in the US')} · {div.w8 ? r.usTreatyPct : r.usNoFormPct}%</th><td>{num(div.gross) ? `−${d.abroad.toLocaleString(loc(), { maximumFractionDigits: 2 })}` : '—'}</td></tr>{/if}
					<tr><th>{div.market === 'US' ? tx('Добавит Израиль', 'Israel adds') : tx('Удержит Израиль', 'Kept in Israel')}</th><td>{num(div.gross) ? `−${d.israel.toLocaleString(loc(), { maximumFractionDigits: 2 })}` : '—'}</td></tr>
					<tr class="sum"><th>{tx('Придёт на счёт', 'Reaches the account')} · {tx('налог', 'tax')} {d.totalPct.toLocaleString(loc(), { maximumFractionDigits: 1 })}%</th><td>{num(div.gross) ? d.net.toLocaleString(loc(), { maximumFractionDigits: 2 }) : '—'}</td></tr>
				</tbody>
			</table>
			<p class="note">{div.market === 'US' ? tx('Налог, взятый в США, израильским убытком не вернуть. Без W-8BEN теряешь лишние 5%.', 'A loss in Israel does not give back the tax kept in the US. Without W-8BEN another 5% is lost.') : tx('Убыток этого года от продаж можно зачесть против этого дивиденда — брокер вернёт налог.', 'This year\'s loss from sales can be set off against this dividend — the broker gives the tax back.')}</p>
		</section>
	{/if}

	<section class="card">
		<h2>{tx('Мои ставки', 'My rates')}</h2>
		<div class="grid">
			<label>{tx('Налог на прибыль и дивиденды, %', 'Tax on gains and dividends, %')}<input inputmode="decimal" bind:value={rates.gainPct} /></label>
			<label>{tx('США с дивиденда, с формой, %', 'US on a dividend, with the form, %')}<input inputmode="decimal" bind:value={rates.usTreatyPct} /></label>
			<label>{tx('США с дивиденда, без формы, %', 'US on a dividend, without the form, %')}<input inputmode="decimal" bind:value={rates.usNoFormPct} /></label>
		</div>
		<label class="cb"><input type="checkbox" bind:checked={surtax} /> {tx('Мой доход за год выше порога надбавки (+5% на доход от капитала)', 'My yearly income is over the surtax threshold (+5% on capital income)')}</label>
		<p class="note">{tx('Оценка по общим правилам. Точные числа — в годовом отчёте брокера (טופס 867); решение на заметную сумму покажи бухгалтеру.', 'An estimate by the general rules. The exact numbers are in the broker\'s yearly form (867); show a decision of a notable sum to an accountant.')} <button class="link" onclick={() => ((rates = { ...TAX_DEFAULTS }), (surtax = false))}>{tx('Вернуть обычные ставки', 'Back to the usual rates')}</button></p>
	</section>
{/if}

<style>
	.seg {
		display: inline-grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: 2px;
		padding: 2px;
		margin-bottom: var(--s3);
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.seg button {
		min-height: 36px;
		padding: 0 18px;
		border: none;
		border-radius: 10px;
		background: none;
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		font-weight: 700;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
	}
	/* four sections on a phone: each as wide as its word, together the width of the screen */
	@media (max-width: 480px) {
		.seg {
			display: flex;
		}
		.seg button {
			flex: 1 1 auto;
			padding: 0 8px;
			font-size: 13px;
			white-space: nowrap;
		}
	}
	.note {
		max-width: 680px;
		margin: 0 0 var(--s3);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.muted {
		color: var(--muted);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: var(--s3);
	}
	.chips button {
		min-height: 32px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--surface);
		font-size: 13px;
		cursor: pointer;
	}
	.chips button.on {
		border-color: var(--text);
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.card {
		max-width: 680px;
		box-sizing: border-box;
		margin-bottom: var(--s4);
		padding: var(--s4);
		border-radius: var(--r3);
		background: var(--surface);
	}
	h2 {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin: 0 0 var(--s3);
		font-size: var(--fs-l);
	}
	label {
		display: grid;
		gap: 4px;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	input:not([type='checkbox']),
	select {
		box-sizing: border-box;
		width: 100%;
		min-height: 42px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--r1);
		background: var(--bg);
		color: var(--text);
		font-size: 16px;
		font-variant-numeric: tabular-nums;
	}
	.big input {
		min-height: 52px;
		font-size: 22px;
		font-weight: 700;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s3);
		align-items: end;
	}
	.cap {
		margin: var(--s4) 0 var(--s2);
		font-size: var(--fs-xs);
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.cb {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 40px;
		margin-top: var(--s2);
		font-size: var(--fs-s);
		color: var(--text);
	}
	.verdict {
		margin: var(--s4) 0 var(--s3);
		padding: var(--s3);
		border-radius: var(--r2);
		background: var(--surface-2);
		font-size: var(--fs-m);
		font-weight: 600;
	}
	.quiet {
		margin: var(--s2) 0 0;
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.verdict.calm {
		font-weight: 400;
	}
	.divrow h2 {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 10px;
	}
	.divrow h2 a {
		color: var(--text);
		text-decoration: none;
	}
	.tag {
		padding: 2px 10px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		font-size: var(--fs-xs);
		font-weight: 400;
		color: var(--muted);
		white-space: nowrap;
	}
	.tag.il {
		border-color: var(--up);
		color: var(--up);
	}
	.who {
		margin: 2px 0 0;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.cut {
		color: var(--down);
	}
	.nums {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 18px;
		margin: var(--s2) 0;
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.nums b {
		color: var(--text);
	}
	.what {
		margin: 0;
		font-size: var(--fs-s);
		line-height: 1.5;
	}
	.lnk {
		padding: 0;
		border: none;
		background: none;
		color: var(--link);
		font: inherit;
		cursor: pointer;
	}
	.acct.todo {
		box-shadow: inset 3px 0 0 var(--accent);
	}
	.mentor {
		display: grid;
		gap: var(--s3);
		margin: var(--s3) 0 0;
		padding-inline-start: 22px;
		font-size: var(--fs-m);
		line-height: 1.5;
	}
	.pos {
		display: grid;
		gap: 4px;
		margin: var(--s2) 0 0;
		padding: 0;
		list-style: none;
		font-size: var(--fs-s);
	}
	.pos li {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 10px;
		padding: 6px 10px;
		border-radius: var(--r1);
		background: var(--surface-2);
	}
	.pos a {
		color: var(--link);
		text-decoration: none;
	}
	.up {
		color: var(--up);
		font-weight: 600;
	}
	.verdict.good {
		box-shadow: inset 3px 0 0 var(--up);
	}
	.verdict.bad {
		box-shadow: inset 3px 0 0 var(--down);
	}
	.out {
		width: 100%;
		margin-top: var(--s3);
		border-collapse: collapse;
		font-size: var(--fs-s);
	}
	.out th,
	.out td {
		padding: 7px 0 7px 8px;
		border-bottom: 1px solid var(--line);
		text-align: end;
		font-weight: 400;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.out thead th {
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.out tbody th {
		padding-left: 0;
		text-align: start;
		white-space: normal;
	}
	.out .sum th,
	.out .sum td {
		font-weight: 700;
	}
	.link {
		padding: 0;
		border: none;
		background: none;
		color: var(--link);
		font-size: var(--fs-s);
		text-decoration: underline;
		cursor: pointer;
	}
	.card .note {
		margin: var(--s3) 0 0;
	}
	.card > .link {
		margin-top: var(--s3);
	}
</style>
