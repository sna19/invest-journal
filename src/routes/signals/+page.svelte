<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import TopBar from '#lib/TopBar.svelte';
	import Fold from '#lib/Fold.svelte';
	import HelpIcon from '#lib/HelpIcon.svelte';
	import ScoreDot from '#lib/ScoreDot.svelte';
	import Marks from '#lib/Marks.svelte';
	import StarToggle from '#lib/StarToggle.svelte';
	import SecurityMenu from '#lib/SecurityMenu.svelte';
	import ProtectionItem from '#lib/portfolio/ProtectionItem.svelte';
	import type { PItem } from '#lib/portfolio/protection.js';
	import type { DipSignal } from '#lib/server/dips.js';
	import type { TakeSignal } from '#lib/server/takes.js';
	import type { PickTrendSignal, TrendSignal } from '#lib/server/trends.js';
	import PickGlyph from '#lib/PickGlyph.svelte';
	import { flagColorName } from '#lib/flags.js';
	import TrendingUp from '@lucide/svelte/icons/trending-up';
	import TrendingDown from '@lucide/svelte/icons/trending-down';
	import TvLink from '#lib/TvLink.svelte';
	import { showToast } from '#lib/toast.svelte.js';
	import { loc, tx } from '#lib/i18n.js';
	import { money, priceText } from '#lib/portfolio.js';

	/**
	 * T-035 «Сигналы»: what to sell (the hard rules), what to review (the soft ones), what to place at the broker, and
	 * the week's ideas to buy with their plans. Each idea is a hypothesis of the source «Сигналы» — «Источники» measure it.
	 */
	type Trade = { key: string; kind: string; positionId: number; securityId: number; symbol: string; portfolio: string; price: number | null; stop: number | null; target: number | null; priceUnit: string; reviewDate: string | null; flag?: string; order?: boolean };
	type Soft = { kind: 'score_red' | 'below_sma' | 'overweight' | 'deep_loss' | 'big_gain'; key: string; positionId: number; securityId: number; symbol: string; portfolio: string; detail: string };
	type Idea = {
		id: number;
		securityId: number;
		rank: number;
		status: 'new' | 'bought' | 'wanted' | 'skipped';
		reason: string | null;
		hypothesisId: number | null;
		/** «Хочу купить» / «Купил» pressed, the form not saved */
		unsaved?: boolean;
		data: { symbol: string; name: string; market: 'US' | 'IL'; reasons: string[]; total: number; plan: { price: number; priceUnit: string; recommended: 'fixed' | 'trail'; stop: number; limit: number; trailPct: number; target: number; targetR: number; qty: number | null; amount: number | null; portfolio: string | null; maxLoss: number | null; maxLossPct: number | null; currency: string | null } };
	};
	type Want = { positionId: number; securityId: number; symbol: string; name: string; priceUnit: string; portfolio: string; price: number | null; want: number | null; toWant: number | null; stop: number | null; target: number | null; reviewDate: string | null; thesis: string | null; note: string | null; days: number | null; status: 'buy' | 'broken' | 'decide' | 'no_plan' | 'wait' };
	const WANT_STATUS: Record<Want['status'], [string, string]> = {
		buy: ['Цена дошла до желаемой. Перечитай тезис: если жив — покупай по плану (стоп и цель уже в нём) и выставь стоп у брокера.', 'The wanted price came. Re-read the thesis: if it holds, buy by the plan (the stop and the target are in it) and place the stop at the broker.'],
		broken: ['Цена ушла ниже стопа плана ещё до покупки — по твоему же плану идея неверна. «Передумал» — или новый план с новым уровнем.', 'The price went under the plan\'s stop before the purchase — by your own plan the idea is wrong. «Changed my mind» — or a new plan at a new level.'],
		decide: ['Ждёт давно или пришла дата пересмотра. Реши: купить сейчас, передумать или новый план с новой датой. Вечный «Хочу купить» — это не решение.', 'It waits long, or its review date came. Decide: buy now, drop it, or a new plan with a new date. A forever «Want to buy» is no decision.'],
		no_plan: ['Нет стопа в плане: открой бумагу → «Новый план», стоп и цель заполнятся из защитного плана.', 'No stop in the plan: open it → «New plan», the stop and the target fill in from the protective plan.'],
		wait: ['Жди желаемой цены. Сигнал придёт сам (и пуш, если включён «Хочу купить» в уведомлениях).', 'Wait for the wanted price. The signal comes by itself (and a push, if «Want to buy» is on in the notifications).']
	};
	type Settings = { weekday: number; hour: number; maxIdeas: number; markets: ('US' | 'IL')[]; minTurnoverUsd: number; minPriceUsd: number; reportDays: number; maxWeightPct: number; dipEtf: number[]; dipStock: number[]; takeSteps: number[]; takeSwingPct: number; horizonMonths: number; minR: number };
	let v = $state<{ run: string | null; ideas: Idea[]; day: { sell: Trade[]; review: Trade[]; soft: Soft[]; protect: PItem[]; takes: TakeSignal[]; trends: TrendSignal[]; pickTrends: PickTrendSignal[]; dips: DipSignal[]; want: Want[] }; settings: Settings } | null>(null);
	let keepFor = $state<string | null>(null);
	let keepWhy = $state('');
	let skipFor = $state<number | null>(null);
	let skipWhy = $state('');
	let funnel = $state<Record<string, number> | null>(null);
	let busy = $state(false);

	async function load() {
		const r = await fetch('/api/ideas').catch(() => null);
		if (r?.ok) v = await r.json();
	}
	onMount(load);
	async function post(b: object) {
		const r = await fetch('/api/ideas', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).catch(() => null);
		const j = await r?.json().catch(() => null);
		if (!r?.ok) {
			showToast(Object.values(j?.errors ?? {}).join(', ') || tx('Не получилось', 'It did not work'));
			return null;
		}
		return j;
	}
	const pt = (x: number | null | undefined, u: string) => priceText(x ?? null, u);
	const d = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
	const FLAG: Record<string, string> = { fading: 'выдыхается', stuck: 'застряла', spike: 'всплеск', bounce: 'отскок' };
	function tradeText(s: Trade) {
		if (s.kind === 'stop') return `${s.order ? tx('стоп у брокера должен был сработать', 'the stop at the broker should have worked') : tx('стоп пробит', 'stop broken')}: ${pt(s.price, s.priceUnit)} ≤ ${pt(s.stop, s.priceUnit)}`;
		if (s.kind === 'model_end') return tx('период модели закончился — продать по правилу 2', 'the model\'s period is over — sell by rule 2');
		if (s.kind === 'target') return `${tx('цель достигнута', 'target reached')}: ${pt(s.price, s.priceUnit)} ≥ ${pt(s.target, s.priceUnit)} — ${tx('зафиксируй или переведи в трейлинг', 'take it or switch to a trailing stop')}`;
		if (s.kind === 'path') return tx(`метка «${FLAG[s.flag ?? ''] ?? s.flag}» — характер движения изменился`, `the mark «${s.flag}» — the movement changed`);
		if (s.kind === 'no_stop') return tx('куплено без стопа', 'bought without a stop');
		return `${tx('пора пересмотреть', 'time to review')}${s.reviewDate ? ` (${d(s.reviewDate)})` : ''}`;
	}
	const SOFT: Record<Soft['kind'], [string, string]> = { score_red: ['квант-оценка красная', 'the quant score is red'], below_sma: ['цена ниже SMA200', 'the price is under its SMA200'], overweight: ['позиция слишком большая', 'the position is too big'], big_gain: ['большая прибыль', 'a large gain'], deep_loss: ['глубокая просадка', 'a deep loss'] };
	// «докупить на падении»: pass a step with a reason; the steps themselves are set below, in the settings
	let passFor = $state<string | null>(null);
	let passWhy = $state('');
	async function pass(key: string) {
		if (await post({ action: 'skipDip', key, reason: passWhy })) {
			passFor = null;
			passWhy = '';
			showToast(tx('Записано в дневник', 'Written to the diary'));
			await load();
		}
	}
	// «забрать прибыль»: hold through a step with a reason
	let holdFor = $state<string | null>(null);
	let holdWhy = $state('');
	async function hold(key: string) {
		if (await post({ action: 'skipTake', key, reason: holdWhy })) {
			holdFor = null;
			holdWhy = '';
			showToast(tx('Записано в дневник', 'Written to the diary'));
			await load();
		}
	}
	// «смена тренда»: a stage of a turn answered without a trade, with a reason
	let turnFor = $state<string | null>(null);
	let turnWhy = $state('');
	async function passTurn(key: string) {
		if (await post({ action: 'skipTrend', key, reason: turnWhy })) {
			turnFor = null;
			turnWhy = '';
			showToast(tx('Записано в дневник', 'Written to the diary'));
			await load();
		}
	}
	const pickHead = (x: PickTrendSignal) => `${x.turn.kind === 'return' ? tx('вернулась в тренд', 'back in the trend') : tx('разворот вверх', 'a turn up')} · ${x.turn.stage === 'early' ? tx('ранний сигнал', 'early') : tx('подтверждён', 'confirmed')}`;
	const viaText = (x: PickTrendSignal) => x.via.map((v) => (v.kind === 'list' ? `«${v.label}»` : v.label ? `«${v.label}»` : tx(`${flagColorName(v.id, false)} флажок`, `the ${flagColorName(v.id, true)} flag`))).join(', ');
	const turnHead = (x: TrendSignal) => `${x.turn.dir === 'up' ? tx('разворот вверх', 'a turn up') : tx('разворот вниз', 'a turn down')} · ${x.turn.stage === 'early' ? tx('ранний сигнал', 'early') : tx('подтверждён', 'confirmed')}`;
	const turnNote = (x: TrendSignal) => `Смена тренда: разворот ${x.turn.dir === 'up' ? 'вверх' : 'вниз'} по EMA${x.lines[0]}/EMA${x.lines[1]} (${x.turn.stage === 'early' ? 'ранний сигнал' : 'подтверждён'})`;
	const TURN_SCORE: [string, string] = ['квант-оценка бумаги красная: разворот цены не чинит слабый бизнес', 'the quant score is red: a turn of the price does not mend a weak business'];
	const TURN_ASK: Record<TrendSignal['advice'], [string, string]> = { sell: ['Держу — потому что…', 'Keep — because…'], add: ['Пропустить — потому что…', 'Pass — because…'], review: ['Тезис в силе — потому что…', 'The thesis holds — because…'] };
	/** the note a sale made from a signal starts with: which rule spoke */
	const takeNote = (x: TakeSignal) => (x.kind === 'ladder' ? `Забрать прибыль: ступень +${x.step}%` : x.kind === 'swing' ? 'Забрать прибыль: половина на цели' : `Ребаланс к бюджету ${x.targetPct}%`);
	const PART: Record<number, [string, string]> = { 20: ['пятая часть позиции', 'a fifth of the position'], 25: ['четверть позиции', 'a quarter of the position'], 33: ['треть позиции', 'a third of the position'], 50: ['половина позиции', 'a half of the position'] };
	const partText = (x: number) => (PART[x] ? tx(...PART[x]) : `${x}% ${tx('позиции', 'of the position')}`);
	const ils = (x: number) => money(Math.round(x), 'ILS');
	const WHY: Record<string, [string, string]> = {
		sell: ['по позиции горит сигнал «продать» — сначала реши с ним', 'the position has a «sell» signal — settle that first'],
		score: ['квант-оценка бумаги красная: падение может быть по делу, а не по рынку', 'the quant score is red: the fall may have a reason of its own'],
		weight: ['бумага уже занимает свою предельную долю портфеля', 'the security is already at its ceiling in the portfolio']
	};
	const steps = (x: number[]) => x.join(', ');
	async function saveSteps(k: 'dipEtf' | 'dipStock' | 'takeSteps', text: string) {
		if (!v) return;
		const j = await post({ action: 'settings', ...v.settings, [k]: text });
		if (j) ((v.settings = j.settings), showToast(tx('Сохранено', 'Saved')), await load());
	}
	async function keep(key: string) {
		if (await post({ action: 'keep', key, reason: keepWhy })) {
			keepFor = null;
			keepWhy = '';
			showToast(key.startsWith('big_gain') ? tx('Записано в дневник; спрошу снова через квартал', 'In the diary; I ask again in a quarter') : tx('Записано в дневник; напомню через 30 дней', 'In the diary; a reminder in 30 days'));
			await load();
		}
	}
	async function mark(i: Idea, status: 'bought' | 'wanted' | 'skipped') {
		if (!(await post({ action: 'mark', id: i.id, status, reason: status === 'skipped' ? skipWhy : '' }))) return;
		if (status === 'skipped') {
			skipFor = null;
			skipWhy = '';
			showToast(tx('Пропущено — в дневнике; идея всё равно измеряется', 'Skipped — in the diary; the idea is still measured'));
			return load();
		}
		const note = encodeURIComponent(`Идея недели: ${i.data.reasons[0]}`);
		goto(`/portfolio?add=${i.securityId}&kind=${status === 'bought' ? 'buy' : 'plan_buy'}${i.hypothesisId ? `&hyp=${i.hypothesisId}` : ''}&note=${note}`);
	}
	async function runNow() {
		busy = true;
		const j = await post({ action: 'run' });
		busy = false;
		if (j) showToast(j.recorded ? tx(`Идей: ${j.recorded}`, `Ideas: ${j.recorded}`) : j.skipped === 'already this week' ? tx('На этой неделе идеи уже есть', 'This week\'s ideas are already there') : tx('Ни одна бумага не прошла фильтры', 'No share passed the filters'));
		await load();
	}
	async function saveSettings() {
		if (!v) return;
		const j = await post({ action: 'settings', ...v.settings });
		if (j) ((v.settings = j.settings), showToast(tx('Сохранено', 'Saved')));
	}
	async function preview() {
		const r = await fetch('/api/ideas?preview=1').then((x) => x.json()).catch(() => null);
		funnel = r?.funnel ?? null;
	}
	const DAYS = $derived(Array.from({ length: 7 }, (_, i) => new Date(2026, 10, 1 + i).toLocaleDateString(loc(), { weekday: 'long' })));
	const FUNNEL: Record<string, [string, string]> = { liquid: ['ликвидных акций', 'liquid shares'], green: ['зелёная квант-оценка', 'green quant score'], noMarks: ['без «выдыхается / застряла»', 'no «fading / stuck»'], noReport: ['без отчёта в ближайшие дни', 'no report soon'], room: ['цель не ближе 1,5 риска', 'the target at least 1.5 risks'], limits: ['в пределах лимитов', 'within the limits'], notDuplicate: ['не дублируют портфель', 'not duplicating the portfolio'] };
</script>

<svelte:head><title>{tx('Сигналы', 'Signals')}</title></svelte:head>
<TopBar title={tx('Сигналы', 'Signals')} help="signals.screen" back={{ href: '/more', label: tx('Ещё', 'More') }} />

{#if !v}
	<p class="muted">{tx('Загружаю…', 'Loading…')}</p>
{:else}
	<p class="sim">{tx('Пока система проверяется — сигналы ведутся в симуляции (источник «Сигналы» в «Источниках»). Решение о сделке — твоё.', 'While the system is being tested, the signals are kept in simulation (the source «Signals» in «Sources»). The decision is yours.')}</p>

	<Fold key="sig-sell" remind="signals.screen" title={`${tx('Продать', 'Sell')} · ${v.day.sell.length}`} open={v.day.sell.length > 0}>
		{#if !v.day.sell.length}<p class="muted small">{tx('Жёстких сигналов нет: стопы не пробиты, периоды моделей не кончились.', 'No hard signals: no stop broken, no model period over.')}</p>{/if}
		{#each v.day.sell as s (s.key)}
			<div class="srow"><StarToggle id={s.securityId} symbol={s.symbol} origin="сигнал" /><a class="row hot" href="/position/{s.positionId}"><b>{s.symbol}</b> {tradeText(s)} <span class="muted">· {s.portfolio} · {tx('Продал? Внеси продажу', 'Sold? Enter the sale')} →</span></a><SecurityMenu compact id={s.securityId} symbol={s.symbol} positionId={s.positionId} /></div>
		{/each}
	</Fold>

	<Fold key="sig-take" remind="signals.take" title={`${tx('Забрать прибыль', 'Take a gain')} · ${v.day.takes.length}`} open={v.day.takes.length > 0}>
		{#snippet aside()}<HelpIcon topicKey="signals.take" label={tx('забрать прибыль', 'taking a gain')} />{/snippet}
		{#if !v.day.takes.length}<p class="muted small">{tx('Сейчас забирать нечего. Следятся бумаги стратегий, где выбрано «Забирать прибыль» («Стратегии» → правка стратегии): лестница, половина на цели или ребаланс.', 'Nothing to take now. The securities of the strategies with «Take gains» chosen are watched («Strategies» → edit a strategy): a ladder, a half at the target, or a rebalance.')}</p>{/if}
		{#each v.day.takes as x (x.key)}
			<div class="row take">
				<span class="srow">
					<StarToggle id={x.securityId} symbol={x.symbol} origin="сигнал" />
					<a href="/security/{x.securityId}?position={x.positionId}"
						><b>{x.symbol}</b>
						{#if x.kind === 'rebalance'}<b class="gain">{x.sharePct?.toLocaleString(loc())}%</b> {tx('при бюджете', 'at a budget of')} {x.targetPct?.toLocaleString(loc())}%{:else}<b class="gain">+{x.gainPct?.toLocaleString(loc(), { maximumFractionDigits: 1 })}%</b> {tx('от твоей цены', 'from your price')}{/if}
						<span class="muted">· {x.portfolio} · {x.strategy} →</span></a
					>
					<SecurityMenu compact id={x.securityId} symbol={x.symbol} exchange={x.exchange} positionId={x.positionId} />
					<TvLink exchange={x.exchange} symbol={x.symbol} />
				</span>
				{#if x.kind === 'ladder'}
					<p class="ladder up" aria-label={tx('Ступени прибыли', 'Steps of the gain')}>
						{#each x.steps as st (st)}<i class:hit={(x.gainPct ?? 0) >= st} class:now={st === x.step}>+{st}%</i>{/each}
					</p>
				{/if}
				<p class="facts">
					{#if x.kind === 'rebalance'}
						{tx('стратегия', 'the strategy')} «{x.strategy}» {tx('выше бюджета на', 'is over its budget by')} {ils(x.overIls ?? 0)} · {x.symbol} — {tx('её самая большая позиция', 'its largest holding')}{#if x.gainPct !== null}, {x.gainPct > 0 ? '+' : ''}{x.gainPct.toLocaleString(loc())}%{/if}
					{:else}
						{tx('твоя средняя', 'your average')} {priceText(x.avgPrice, x.priceUnit)} · {tx('сейчас', 'now')} {priceText(x.price, x.priceUnit)}{#if x.target !== null}{' · '}{tx('цель плана', 'the plan\'s target')} {priceText(x.target, x.priceUnit)}{/if}{#if x.since}{' · '}{x.kind === 'ladder' ? tx('ступень с', 'the step since') : tx('с', 'since')} {d(x.since)}{/if}
					{/if}
				</p>
				{#if x.whole}
					<p class="do"><b>{tx('Позиция мала, чтобы продать часть', 'The position is too small to sell a part')}</b> — {x.qtyHeld.toLocaleString(loc())} {tx('шт.: реши о всей.', 'sh.: decide about all of it.')}</p>
				{:else}
					<p class="do"><b>{tx('Продать', 'Sell')} {x.qty.toLocaleString(loc())} {tx('шт.', 'sh.')} ≈ {money(x.amount, x.currency)}</b> — {partText(x.sellPct)}; {tx('останется', 'left')} {x.left.toLocaleString(loc())} {tx('шт.', 'sh.')}</p>
				{/if}
				<p class="facts">
					{#if x.gainIls <= 0}
						{tx('Продажа без прибыли — налога нет.', 'A sale without a gain — no tax.')}
					{:else if x.taxIls < 1}
						{tx('Прибыль продажи', 'The sale\'s gain')} ≈ {ils(x.gainIls)}; {tx('налога нет — её закрывают убытки этого года на счёте.', 'no tax — this year\'s losses of the account cover it.')}
					{:else}
						{tx('Прибыль продажи', 'The sale\'s gain')} ≈ {ils(x.gainIls)} · {tx('налог', 'tax')} ≈ {ils(x.taxIls)}{#if x.shieldIls >= 1}{' '}({tx('убытки года закрывают', 'the year\'s losses cover')} {ils(x.shieldIls)}){/if} · {tx('на руки', 'in hand')} ≈ {ils(x.gainIls - x.taxIls)}
					{/if}
				</p>
				{#if x.kind === 'swing'}
					<p class="do">{tx('После продажи: стоп остатка — в цену покупки', 'After the sale: the stop of the rest — to the purchase price')} ({priceText(x.avgPrice, x.priceUnit)}) {tx('или трейлинг-стоп. Сделка больше не может стать убыточной.', 'or a trailing stop. The trade can no longer turn into a loss.')}</p>
				{:else if x.kind === 'rebalance'}
					<p class="do">{tx('Сначала — без продажи: новые деньги направь в стратегии ниже бюджета. Продавай, только если новых денег в этом квартале не будет.', 'First — without a sale: send new money to the strategies under their budget. Sell only if no new money comes this quarter.')}</p>
				{:else}
					<p class="do ask">{tx('Будь это деньги, а не бумага — купил бы ты её сегодня на всю сумму? Если не на всю — продай разницу.', 'Were it money and not the share — would you buy it today for the whole sum? If not for the whole — sell the difference.')}</p>
				{/if}
				{#if holdFor === x.key}
					<input bind:value={holdWhy} placeholder={x.kind === 'rebalance' ? tx('Не привожу к бюджету, потому что…', 'I do not rebalance because…') : tx('Держу всё, потому что…', 'I hold all of it because…')} />
					<div class="btns"><button class="primary" onclick={() => hold(x.key)}>{tx('Записать', 'Save')}</button><button class="ghost" onclick={() => (holdFor = null)}>{tx('Отмена', 'Cancel')}</button></div>
				{:else}
					<div class="btns"><a class="primary" href="/security/{x.securityId}?position={x.positionId}&do=sell{x.whole ? '' : `&qty=${x.qty}`}&note={encodeURIComponent(takeNote(x))}">{tx('К продаже', 'To the sale')}{#if !x.whole}{' · '}{x.qty.toLocaleString(loc())} {tx('шт.', 'sh.')}{/if}</a><button class="ghost" onclick={() => ((holdFor = x.key), (holdWhy = ''))}>{x.kind === 'rebalance' ? tx('Не сейчас — потому что…', 'Not now — because…') : tx('Держу всё — потому что…', 'I hold all — because…')}</button></div>
				{/if}
			</div>
		{/each}
	</Fold>

	<!-- owner 4.12.2026: «сигнал смены тренда — важное событие, покупаю я или продаю… сигнал будет на каждую из акций» -->
	<Fold key="sig-trend" remind="signals.trend" title={`${tx('Смена тренда', 'A turn of the trend')} · ${v.day.trends.length + v.day.pickTrends.length}`} open={v.day.trends.length + v.day.pickTrends.length > 0}>
		{#snippet aside()}<HelpIcon topicKey="signals.trend" label={tx('смена тренда', 'a turn of the trend')} />{/snippet}
		{#if !v.day.trends.length && !v.day.pickTrends.length}<p class="muted small">{tx('Свежих разворотов нет. Следятся купленные бумаги стратегий, где выбрано правило «Смена тренда» («Стратегии» → правка стратегии), и отмеченные — по флажку или списку, где включён «Сигнал разворота вверх» («Отмеченные»).', 'No fresh turns. Watched are the holdings of the strategies with a «Turn of the trend» rule («Strategies» → edit a strategy) and the picked — by a flag or a list with «A turn-up signal» on («Picked»).')}</p>{/if}
		{#each v.day.trends as x (x.key)}
			<div class="row turn" class:up={x.turn.dir === 'up'} class:off={x.add?.status === 'blocked'}>
				<span class="srow">
					<StarToggle id={x.securityId} symbol={x.symbol} origin="сигнал" />
					<a href="/security/{x.securityId}?position={x.positionId}"
						><b>{x.symbol}</b> <b class="dir">{#if x.turn.dir === 'up'}<TrendingUp size={16} />{:else}<TrendingDown size={16} />{/if} {turnHead(x)}</b> <span class="muted">· {x.portfolio} · {x.strategy} →</span></a
					>
					<SecurityMenu compact id={x.securityId} symbol={x.symbol} exchange={x.exchange} positionId={x.positionId} />
					<TvLink exchange={x.exchange} symbol={x.symbol} />
				</span>
				<p class="stages" aria-label={tx('Этапы разворота', 'The stages of the turn')}>
					<i class="hit" class:now={x.turn.stage === 'early'}>{tx('ранний', 'early')} · {d(x.turn.earlyAt)}</i>
					<i class:hit={x.turn.stage === 'confirmed'} class:now={x.turn.stage === 'confirmed'}>{tx('подтверждён', 'confirmed')}{#if x.turn.confirmedAt}{' · '}{d(x.turn.confirmedAt)}{/if}</i>
				</p>
				<p class="facts">
					{tx(`Цена закрывается ${x.turn.dir === 'up' ? 'выше' : 'ниже'} EMA${x.lines[1]} с`, `The price closes ${x.turn.dir === 'up' ? 'over' : 'under'} EMA${x.lines[1]} since`)} {d(x.turn.since)} ({priceText(x.turn.sincePrice, x.priceUnit)}){#if x.turn.stage === 'confirmed'}; EMA{x.lines[0]} {x.turn.dir === 'up' ? tx('выше', 'is over') : tx('ниже', 'is under')} EMA{x.lines[1]}{:else}; EMA{x.lines[0]} {tx('ещё не пересекла EMA', 'has not crossed EMA')}{x.lines[1]}{/if}.
					{tx('Сейчас', 'Now')} {priceText(x.price, x.priceUnit)} · EMA{x.lines[0]} {priceText(x.fast, x.priceUnit)} · EMA{x.lines[1]} {priceText(x.slow, x.priceUnit)} ({x.gapPct > 0 ? '+' : ''}{x.gapPct.toLocaleString(loc())}% {tx('к линии', 'to the line')}){#if x.gainPct !== null}{' · '}{tx('от твоей цены', 'from your price')} {x.gainPct > 0 ? '+' : ''}{x.gainPct.toLocaleString(loc())}%{/if}
				</p>
				{#if x.advice === 'sell'}
					<p class="do"><b>{tx('Выйти из сделки', 'Leave the trade')}: {x.qtyHeld.toLocaleString(loc())} {tx('шт.', 'sh.')} ≈ {money(x.amount, x.currency)}</b> — {tx('свинг держат, пока тренд за него. Ждать подтверждения можно, но каждый день ожидания здесь стоит денег.', 'a swing trade is held while the trend is with it. One may wait for the confirmation, but every day of waiting costs money here.')}</p>
				{:else if x.advice === 'review'}
					<p class="do ask">{tx('Это не сигнал продать: долгосрочную позицию по одному развороту не продают. Перечитай тезис — цел ли он? С докупками на падении не спеши, пока тренд вниз.', 'This is not a signal to sell: what is held for years is not sold on one turn. Reread the thesis — is it whole? Do not hurry with adding on dips while the trend is down.')}</p>
				{:else if x.add?.status === 'buy'}
					<p class="do"><b>{tx('Докупить', 'Add')} {x.qty.toLocaleString(loc())} {tx('шт.', 'sh.')} ≈ {money(x.amount, x.currency)}</b> — {x.addPct}% {tx('позиции', 'of the position')}.{#if x.add.cut.includes('cash')} {tx('Урезано до денег в портфеле', 'Cut to the money in the portfolio')} ({money(x.add.cash, x.currency)}).{/if}{#if x.add.cut.includes('weight')} {tx('Урезано до потолка позиции', 'Cut to the position\'s ceiling')} ({v.settings.maxWeightPct}%).{/if}</p>
				{:else if x.add?.status === 'nocash'}
					<p class="do warn">{tx('Время докупить, но в портфеле', 'Time to add, but the portfolio holds')} {money(x.add.cash, x.currency)} — {tx('на шаг нужно', 'the step takes')} {money(x.add.wanted, x.currency)}.</p>
				{:else}
					<p class="do muted">{tx('Не докупать', 'Do not add')}: {tx(...(x.add?.why === 'score' ? TURN_SCORE : WHY[x.add?.why ?? 'sell']))}.</p>
				{/if}
				{#if turnFor === x.key}
					<input bind:value={turnWhy} placeholder={tx(...TURN_ASK[x.advice])} />
					<div class="btns"><button class="primary" onclick={() => passTurn(x.key)}>{tx('Записать', 'Save')}</button><button class="ghost" onclick={() => (turnFor = null)}>{tx('Отмена', 'Cancel')}</button></div>
				{:else}
					<div class="btns">
						{#if x.advice === 'sell'}
							<a class="primary" href="/security/{x.securityId}?position={x.positionId}&do=sell&note={encodeURIComponent(turnNote(x))}">{tx('К продаже', 'To the sale')} · {x.qtyHeld.toLocaleString(loc())} {tx('шт.', 'sh.')}</a>
						{:else if x.advice === 'add' && x.add?.status !== 'blocked'}
							<a class="primary" href="/security/{x.securityId}?position={x.positionId}&do=buy{x.qty > 0 ? `&qty=${x.qty}` : ''}&note={encodeURIComponent(turnNote(x))}">{tx('К покупке', 'To the purchase')}{#if x.qty > 0}{' · '}{x.qty.toLocaleString(loc())} {tx('шт.', 'sh.')}{/if}</a>
						{/if}
						<button class="ghost" onclick={() => ((turnFor = x.key), (turnWhy = ''))}>{tx(...TURN_ASK[x.advice])}</button>
					</div>
				{/if}
			</div>
		{/each}
		<!-- the picked watched by a flag or a list: not bought yet — a turn up says «ready to be bought» -->
		{#if v.day.pickTrends.length}<h3 class="sub">{tx('Отмеченные — готовы к покупке', 'The picked — ready to be bought')}</h3>{/if}
		{#each v.day.pickTrends as x (x.key)}
			<div class="row turn up">
				<span class="srow">
					<StarToggle id={x.securityId} symbol={x.symbol} origin="сигнал" />
					<a href="/security/{x.securityId}"
						><b>{x.symbol}</b> <b class="dir"><TrendingUp size={16} /> {pickHead(x)}</b> <span class="muted">· <PickGlyph id={x.securityId} size={12} flagOnly /> {viaText(x)} →</span></a
					>
					<SecurityMenu compact id={x.securityId} symbol={x.symbol} exchange={x.exchange} />
					<TvLink exchange={x.exchange} symbol={x.symbol} />
				</span>
				<p class="stages" aria-label={tx('Этапы разворота', 'The stages of the turn')}>
					<i class="hit" class:now={x.turn.stage === 'early'}>{tx('ранний', 'early')} · {d(x.turn.earlyAt)}</i>
					<i class:hit={x.turn.stage === 'confirmed'} class:now={x.turn.stage === 'confirmed'}>{tx('подтверждён', 'confirmed')}{#if x.turn.confirmedAt}{' · '}{d(x.turn.confirmedAt)}{/if}</i>
				</p>
				<p class="facts">
					{x.name} · {tx(`цена закрывается выше EMA${x.lines[1]} с`, `the price closes over EMA${x.lines[1]} since`)} {d(x.turn.since)} ({priceText(x.turn.sincePrice, x.priceUnit)}){#if x.turn.stage === 'confirmed'}; EMA{x.lines[0]} {tx('выше', 'is over')} EMA{x.lines[1]}{:else}; EMA{x.lines[0]} {tx('ещё не пересекла EMA', 'has not crossed EMA')}{x.lines[1]}{/if}.
					{tx('Сейчас', 'Now')} {priceText(x.price, x.priceUnit)} · EMA{x.lines[0]} {priceText(x.fast, x.priceUnit)} · EMA{x.lines[1]} {priceText(x.slow, x.priceUnit)} ({x.gapPct > 0 ? '+' : ''}{x.gapPct.toLocaleString(loc())}% {tx('к линии', 'to the line')})
				</p>
				<p class="do ask">{x.turn.kind === 'return' ? tx('Откат внутри растущего тренда закончился — так начинается свинг-сделка. Перечитай, зачем отметил, и реши: стоп — за недавним минимумом.', 'A pullback within a rising trend is over — that is where a swing trade begins. Reread why you picked it and decide: the stop goes beyond the recent low.') : tx('Тренд развернулся вверх. Перечитай, зачем отметил: если причина жива — покупай по плану со стопом, а не «по рынку на радостях».', 'The trend has turned up. Reread why you picked it: if the reason is alive — buy by a plan with a stop, not «at the market for joy».')}</p>
				{#if turnFor === x.key}
					<input bind:value={turnWhy} placeholder={tx('Не покупаю, потому что…', 'I do not buy because…')} />
					<div class="btns"><button class="primary" onclick={() => passTurn(x.key)}>{tx('Записать', 'Save')}</button><button class="ghost" onclick={() => (turnFor = null)}>{tx('Отмена', 'Cancel')}</button></div>
				{:else}
					<div class="btns">
						{#if x.plannedPositionId}
							<a class="primary" href="/position/{x.plannedPositionId}">{tx('К плану покупки', 'To the purchase plan')}</a>
						{:else}
							<a class="primary" href="/portfolio?add={x.securityId}&kind=plan_buy">{tx('Хочу купить — план', 'Want to buy — a plan')}</a>
							<a class="ghost" href="/portfolio?add={x.securityId}&kind=buy">{tx('Купил', 'Bought')}</a>
						{/if}
						<button class="ghost" onclick={() => ((turnFor = x.key), (turnWhy = ''))}>{tx('Не покупаю — потому что…', 'Not buying — because…')}</button>
					</div>
				{/if}
			</div>
		{/each}
	</Fold>

	<Fold key="sig-review" remind="signals.screen" title={`${tx('Пересмотреть', 'Review')} · ${v.day.review.length + v.day.soft.length}`} open={v.day.review.length + v.day.soft.length > 0}>
		{#if !v.day.review.length && !v.day.soft.length}<p class="muted small">{tx('Всё спокойно.', 'All calm.')}</p>{/if}
		{#each v.day.review as s (s.key)}
			<div class="srow"><StarToggle id={s.securityId} symbol={s.symbol} origin="сигнал" /><a class="row" href="/security/{s.securityId}?position={s.positionId}"><b>{s.symbol}</b> {tradeText(s)} <span class="muted">· {s.portfolio} →</span></a><SecurityMenu compact id={s.securityId} symbol={s.symbol} positionId={s.positionId} /></div>
		{/each}
		{#each v.day.soft as s (s.key)}
			<div class="row">
				<span class="srow"><StarToggle id={s.securityId} symbol={s.symbol} origin="сигнал" /><a href="/security/{s.securityId}?position={s.positionId}"><b>{s.symbol}</b> {tx(...SOFT[s.kind])}: {s.detail} <span class="muted">· {s.portfolio} →</span></a><SecurityMenu compact id={s.securityId} symbol={s.symbol} positionId={s.positionId} /></span>
				{#if keepFor === s.key}
					<input bind:value={keepWhy} placeholder={tx('Держу, потому что…', 'I keep it because…')} />
					<div class="btns"><button class="primary" onclick={() => keep(s.key)}>{tx('Записать', 'Save')}</button><button class="ghost" onclick={() => (keepFor = null)}>{tx('Отмена', 'Cancel')}</button></div>
				{:else}
					<div class="btns"><a class="ghost" href="/security/{s.securityId}?position={s.positionId}">{tx('Продал', 'Sold')}</a><button class="ghost" onclick={() => ((keepFor = s.key), (keepWhy = ''))}>{tx('Держу — потому что…', 'Keep — because…')}</button></div>
				{/if}
			</div>
		{/each}
	</Fold>

	<Fold key="sig-dip" remind="signals.dip" title={`${tx('Докупить на падении', 'Add on a dip')} · ${v.day.dips.filter((x) => x.status !== 'blocked' && x.status !== 'wait').length}`} open={v.day.dips.length > 0}>
		{#snippet aside()}<HelpIcon topicKey="signals.dip" label={tx('докупка на падении', 'adding on a dip')} />{/snippet}
		{#if !v.day.dips.length}<p class="muted small">{tx('Ни одна бумага не упала на ступень. Следятся только бумаги стратегий, где включено «Докупать на падениях» («Стратегии» → правка стратегии).', 'No security is a step down. Only the securities of the strategies with «Add on dips» on are watched («Strategies» → edit a strategy).')}</p>{/if}
		{#each v.day.dips as x (x.key)}
			<div class="row dip" class:off={x.status === 'blocked' || x.status === 'wait'}>
				<span class="srow">
					<StarToggle id={x.securityId} symbol={x.symbol} origin="сигнал" />
					<a href="/security/{x.securityId}?position={x.positionId}"><b>{x.symbol}</b> <b class="depth">−{x.depthPct.toLocaleString(loc(), { maximumFractionDigits: 1 })}%</b> {tx('от максимума года', 'from the year\'s high')} <span class="muted">· {x.portfolio} · {x.strategy} →</span></a>
					<SecurityMenu compact id={x.securityId} symbol={x.symbol} exchange={x.exchange} positionId={x.positionId} />
					<TvLink exchange={x.exchange} symbol={x.symbol} />
				</span>
				<p class="ladder" aria-label={tx('Ступени падения', 'Steps of the fall')}>
					{#each x.steps as st (st)}<i class:hit={x.deepestPct >= st} class:now={st === x.step}>−{st}%</i>{/each}
				</p>
				<p class="facts">{tx('максимум', 'the high')} {priceText(x.peak, x.priceUnit)} ({d(x.peakDate)}) · {tx('сейчас', 'now')} {priceText(x.price, x.priceUnit)}{#if x.avgPrice !== null}{' · '}{tx('твоя средняя', 'your average')} {priceText(x.avgPrice, x.priceUnit)}{/if} · {tx('ступень с', 'the step since')} {d(x.since)}</p>
				{#if x.status === 'buy'}
					<p class="do"><b>{tx('Докупить', 'Add')} {x.qty.toLocaleString(loc())} {tx('шт.', 'sh.')} ≈ {money(x.amount, x.currency)}</b> — {x.addPct.toLocaleString(loc())}% {tx('позиции', 'of the position')}{#if x.newAvg !== null}; {tx('средняя станет', 'the average becomes')} {priceText(x.newAvg, x.priceUnit)}{/if}.{#if x.cut.includes('cash')}{' '}{tx('Меньше полного шага: в портфеле', 'Less than the full step: the portfolio holds')} {money(x.cash, x.currency)}, {tx('шаг —', 'the step is')} {money(x.wanted, x.currency)}.{/if}{#if x.cut.includes('weight')}{' '}{tx('Меньше полного шага: больше не даёт предельная доля бумаги в портфеле.', 'Less than the full step: the security\'s ceiling in the portfolio allows no more.')}{/if}</p>
					{#if x.caution === 'loss' && x.avgPrice}<p class="do warn">{tx('Позиция', 'The position is')} {Math.round((x.price / x.avgPrice - 1) * 100)}% {tx('от твоей цены. Сначала ответь себе: купил бы ты её сегодня? Если нет — это не докупка, а усреднение ошибки.', 'from your price. Answer first: would you buy it today? If not, this is not adding — it is averaging down a mistake.')}</p>{/if}
				{:else if x.status === 'nocash'}
					<p class="do warn">{tx('Время докупить, но в портфеле', 'Time to add, but the portfolio holds')} {money(x.cash, x.currency)} — {tx('на шаг нужно', 'the step takes')} {money(x.wanted, x.currency)}.</p>
				{:else if x.status === 'wait'}
					<p class="do muted"><b>{tx('Жду разворота вверх', 'Waiting for a turn up')}</b> — {tx('ступень достигнута, но падение не остановилось: цена', 'the step is reached, but the fall has not stopped: the price is')} {x.trend ? `${x.trend.gapPct > 0 ? '+' : ''}${x.trend.gapPct.toLocaleString(loc())}%` : ''} {tx('к EMA50', 'to EMA50')}{#if x.trend}{' '}({priceText(x.trend.slow, x.priceUnit)}){/if}. {tx('Когда цена два дня закроется выше — придёт сигнал докупить', 'When the price closes over it for two days — the signal to add comes:')} {x.qty.toLocaleString(loc())} {tx('шт.', 'sh.')} ≈ {money(x.amount, x.currency)}.</p>
				{:else}
					<p class="do muted">{tx('Не докупать', 'Do not add')}: {tx(...WHY[x.why ?? 'sell'])}.</p>
				{/if}
				{#if passFor === x.key}
					<input bind:value={passWhy} placeholder={tx('Пропускаю, потому что…', 'I pass because…')} />
					<div class="btns"><button class="primary" onclick={() => pass(x.key)}>{tx('Записать', 'Save')}</button><button class="ghost" onclick={() => (passFor = null)}>{tx('Отмена', 'Cancel')}</button></div>
				{:else}
					<div class="btns">{#if x.status !== 'blocked' && x.status !== 'wait'}<a class="primary" href="/security/{x.securityId}?position={x.positionId}&do=buy{x.qty > 0 ? `&qty=${x.qty}` : ''}&note={encodeURIComponent(`Докупка на падении: ступень −${x.step}%`)}">{tx('К покупке', 'To the purchase')}{#if x.qty > 0}{' · '}{x.qty.toLocaleString(loc())} {tx('шт.', 'sh.')}{/if}</a>{/if}<button class="ghost" onclick={() => ((passFor = x.key), (passWhy = ''))}>{tx('Пропускаю — потому что…', 'I pass — because…')}</button></div>
				{/if}
			</div>
		{/each}
	</Fold>

	<Fold key="sig-protect" remind="trade.orders" title={`${tx('Выставь у брокера', 'Place at the broker')} · ${v.day.protect.length}`} open={v.day.protect.length > 0}>
		{#snippet aside()}<HelpIcon topicKey="trade.orders" label={tx('виды заявок', 'order types')} />{/snippet}
		{#if !v.day.protect.length}<p class="muted small">{tx('Все позиции со стопом, а где нужна — и с целью.', 'Every position has a stop, and a target where one is advised.')}</p>{/if}
		{#each v.day.protect as it (it.position?.id)}
			<section class="item">
				<h3><a href="/security/{it.securityId}?position={it.position?.id}">{it.symbol}</a> <span class="muted">· {it.position?.portfolio}</span></h3>
				<ProtectionItem item={it} onsaved={load} />
			</section>
		{/each}
	</Fold>

	<Fold key="sig-want" remind="portfolio.want" title={`${tx('Хочу купить', 'Want to buy')} · ${v.day.want.length}`} open={v.day.want.some((w) => w.status !== 'wait')}>
		{#snippet aside()}<HelpIcon topicKey="portfolio.want" label={tx('как работать с «Хочу купить»', 'how to work with «Want to buy»')} />{/snippet}
		{#if !v.day.want.length}<p class="muted small">{tx('Запланированных покупок нет. «Хочу купить» — в карточке бумаги, у идеи недели или в портфеле.', 'No planned purchases. «Want to buy» is on a security card, an idea of the week or the portfolio.')}</p>{/if}
		{#each v.day.want as w (w.positionId)}
			<section class="item want" class:hot={w.status === 'buy' || w.status === 'broken'}>
				<h3><a href="/position/{w.positionId}">{w.symbol}</a><ScoreDot id={w.securityId} /><Marks id={w.securityId} /><StarToggle id={w.securityId} symbol={w.symbol} origin="хочу купить" /><SecurityMenu compact id={w.securityId} symbol={w.symbol} positionId={w.positionId} /> <span class="muted name">{w.name} · {w.portfolio}{w.days !== null ? ` · ${tx(`ждёт ${w.days} дн.`, `waits ${w.days} d`)}` : ''}</span></h3>
				<div class="plan">
					<span>{tx('Сейчас', 'Now')} <b>{pt(w.price, w.priceUnit)}</b></span>
					{#if w.want}<span>{tx('Желаемая', 'Wanted')} <b>{pt(w.want, w.priceUnit)}</b>{#if w.toWant !== null}&nbsp;({w.toWant > 0 ? tx(`ещё −${w.toWant.toFixed(1)}%`, `−${w.toWant.toFixed(1)}% to go`) : tx('дошла', 'reached')}){/if}</span>{/if}
					{#if w.stop}<span>{tx('Стоп', 'Stop')} <b>{pt(w.stop, w.priceUnit)}</b></span>{/if}
					{#if w.target}<span>{tx('Цель', 'Target')} <b>{pt(w.target, w.priceUnit)}</b></span>{/if}
					{#if w.reviewDate}<span>{tx('Решить до', 'Decide by')} {d(w.reviewDate)}</span>{/if}
				</div>
				{#if w.thesis || w.note}<p class="muted small">{w.thesis ?? w.note}</p>{/if}
				<p class="small">{tx(...WANT_STATUS[w.status])}</p>
				<div class="btns"><a class="ghost" href="/position/{w.positionId}">{tx('Купил / Передумал / Новый план', 'Bought / Changed my mind / New plan')} →</a></div>
			</section>
		{/each}
	</Fold>

	<Fold key="sig-buy" title={`${tx('Купить — идеи недели', 'Buy — the week\'s ideas')} · ${v.ideas.length}`} remind="signals.screen">
		{#snippet aside()}<HelpIcon topicKey="signals.screen" label={tx('как отбираются', 'how they are chosen')} />{/snippet}
		<p class="muted small">
			{v.run ? tx(`Отбор от ${d(v.run)}.`, `Chosen on ${d(v.run)}.`) : tx('Идей ещё не было.', 'No ideas yet.')}
			{tx(`Следующий — ${DAYS[v.settings.weekday]} в ${v.settings.hour}:00.`, `Next — ${DAYS[v.settings.weekday]} at ${v.settings.hour}:00.`)}
			{#if !v.run || Date.now() - Date.parse(v.run) > 6 * 86_400_000}<button class="link" disabled={busy} onclick={runNow}>{busy ? tx('отбираю…', 'choosing…') : tx('Отобрать сейчас', 'Choose now')}</button>{/if}
		</p>
		{#each v.ideas as i (i.id)}
			{@const p = i.data.plan}
			<section class="idea" class:done={i.status !== 'new'}>
				<h3><a href="/security/{i.securityId}">{i.data.symbol}</a><ScoreDot id={i.securityId} /><Marks id={i.securityId} /> <span class="muted name">{i.data.name}</span><StarToggle id={i.securityId} symbol={i.data.symbol} origin="идея недели" /><SecurityMenu compact id={i.securityId} symbol={i.data.symbol} /></h3>
				<ul class="why">{#each i.data.reasons as r (r)}<li>{r}</li>{/each}</ul>
				<div class="plan">
					<span>{tx('Цена', 'Price')} <b>{pt(p.price, p.priceUnit)}</b></span>
					{#if p.recommended === 'trail'}<span>{tx('Трейлинг', 'Trailing')} <b>{p.trailPct}%</b></span>{:else}<span>{tx('Стоп', 'Stop')} <b>{pt(p.stop, p.priceUnit)}</b> / {pt(p.limit, p.priceUnit)} (−{((1 - p.stop / p.price) * 100).toFixed(1)}% = {tx('1 риск', '1 risk')})</span>{/if}
					<span>{tx('Цель', 'Target')} <b>{pt(p.target, p.priceUnit)}</b> (+{((p.target / p.price - 1) * 100).toFixed(1)}% · {String(p.targetR).replace('.', tx(',', '.'))} {tx('риска', 'risks')}: {tx('возможная прибыль в', 'the possible gain is')} {String(p.targetR).replace('.', tx(',', '.'))} {tx('раза больше убытка до стопа', 'times the loss to the stop')}) <HelpIcon topicKey="trade.stop" label={tx('что такое риск', 'what a risk is')} /></span>
					{#if p.qty}<span>{tx('Размер', 'Size')} <b>{p.qty}</b> {tx('шт.', 'sh.')}{#if p.amount} · {money(p.amount, p.priceUnit === 'USD' ? 'USD' : 'ILS')}{/if}</span>{/if}
					{#if p.maxLoss !== null && p.currency}<span>{tx('Убыток до стопа', 'Loss to the stop')} {money(p.maxLoss, p.currency)}{#if p.maxLossPct !== null} ({p.maxLossPct.toFixed(1)}%){/if}</span>{/if}
				</div>
				{#if i.status === 'new'}
					{#if i.unsaved}<p class="small warnline">{tx('«Хочу купить» или «Купил» было нажато, но форма не сохранилась — позиции нет. Нажми ещё раз и сохрани форму кнопкой внизу (если она не сохраняется, под ней написано почему).', '«Want to buy» or «Bought» was pressed but the form was not saved — there is no position. Press it again and save the form with the button at the bottom (if it does not save, the reason is written under it).')}</p>{/if}
					{#if skipFor === i.id}
						<input bind:value={skipWhy} placeholder={tx('Пропускаю, потому что…', 'I skip it because…')} />
						<div class="btns"><button class="ghost" onclick={() => mark(i, 'skipped')}>{tx('Пропустить', 'Skip')}</button><button class="ghost" onclick={() => (skipFor = null)}>{tx('Отмена', 'Cancel')}</button></div>
					{:else}
						<div class="btns">
							<button class="primary" onclick={() => mark(i, 'bought')}>{tx('Купил', 'Bought')}</button>
							<button class="ghost" onclick={() => mark(i, 'wanted')}>{tx('Хочу купить', 'Want to buy')}</button>
							<button class="ghost" onclick={() => ((skipFor = i.id), (skipWhy = ''))}>{tx('Пропустить', 'Skip')}</button>
						</div>
					{/if}
				{:else}
					<p class="muted small">{i.status === 'bought' ? tx('Куплено', 'Bought') : i.status === 'wanted' ? tx('В «Хочу купить»', 'In «Want to buy»') : tx(`Пропущено: ${i.reason ?? ''}`, `Skipped: ${i.reason ?? ''}`)}</p>
				{/if}
			</section>
		{/each}
	</Fold>

	<Fold key="sig-settings" remind="signals.screen" title={tx('Настройки сигналов', 'Signal settings')} open={false}>
		<div class="set">
			<label>{tx('День отбора идей', 'The ideas\' day')}<select bind:value={v.settings.weekday} onchange={saveSettings}>{#each DAYS as dn, k (k)}<option value={k}>{dn}</option>{/each}</select></label>
			<label>{tx('Час (Израиль)', 'Hour (Israel)')}<input inputmode="numeric" bind:value={v.settings.hour} onchange={saveSettings} /></label>
			<label>{tx('Идей в неделю, не больше', 'Ideas a week, at most')}<input inputmode="numeric" bind:value={v.settings.maxIdeas} onchange={saveSettings} /></label>
			<div class="mk">
				{tx('Биржи', 'Markets')}:
				{#each [['US', 'США'], ['IL', 'TASE']] as [k, ru] (k)}
					<label class="cb"><input type="checkbox" checked={v.settings.markets.includes(k as 'US' | 'IL')} onchange={(e) => ((v!.settings.markets = e.currentTarget.checked ? [...v!.settings.markets, k as 'US' | 'IL'] : v!.settings.markets.filter((x) => x !== k)), saveSettings())} />{tx(ru, k)}</label>
				{/each}
			</div>
			<label>{tx('Оборот в день, не меньше, $', 'Daily turnover, at least, $')}<input inputmode="numeric" bind:value={v.settings.minTurnoverUsd} onchange={saveSettings} /></label>
			<label>{tx('Цена не ниже, $', 'Price at least, $')}<input inputmode="decimal" bind:value={v.settings.minPriceUsd} onchange={saveSettings} /></label>
			<label>{tx('Без отчёта в ближайшие, дней', 'No report within, days')}<input inputmode="numeric" bind:value={v.settings.reportDays} onchange={saveSettings} /></label>
			<label>{tx('Позиция больше, % портфеля — пересмотреть', 'A position over, % of the portfolio — review')}<input inputmode="numeric" bind:value={v.settings.maxWeightPct} onchange={saveSettings} /></label>
			<label>{tx('Докупка на падении, фонды: ступени, %', 'Adding on a dip, funds: steps, %')}<input inputmode="numeric" value={steps(v.settings.dipEtf)} onchange={(e) => saveSteps('dipEtf', e.currentTarget.value)} /></label>
			<label>{tx('Докупка на падении, акции: ступени, %', 'Adding on a dip, shares: steps, %')}<input inputmode="numeric" value={steps(v.settings.dipStock)} onchange={(e) => saveSteps('dipStock', e.currentTarget.value)} /></label>
			<label>{tx('Забрать прибыль, лестница: ступени, %', 'Taking a gain, the ladder: steps, %')}<input inputmode="numeric" value={steps(v.settings.takeSteps)} onchange={(e) => saveSteps('takeSteps', e.currentTarget.value)} /></label>
			<label>{tx('Забрать прибыль, свинг без цели в плане: прибыль, %', 'Taking a gain, a swing with no target in its plan: the gain, %')}<input inputmode="numeric" bind:value={v.settings.takeSwingPct} onchange={saveSettings} /></label>
			<label>{tx('Цель не ближе, рисков', 'The target at least, risks')}<input inputmode="decimal" bind:value={v.settings.minR} onchange={saveSettings} /></label>
			<label>{tx('Срок идеи, месяцев', 'An idea\'s term, months')}<input inputmode="numeric" bind:value={v.settings.horizonMonths} onchange={saveSettings} /></label>
		</div>
		<p class="muted small">{tx('Стоп, трейлинг, цель (сколько рисков) и OCO — в «Настройки → Защитный план».', 'The stop, trailing, target (how many risks) and OCO — in «Settings → Protective plan».')}</p>
		<button class="ghost wide" onclick={preview}>{tx('Как сработает воронка сейчас', 'How the funnel works now')}</button>
		{#if funnel}
			<ul class="funnel">{#each Object.entries(funnel) as [k, n] (k)}<li><span>{tx(...(FUNNEL[k] ?? [k, k]))}</span><b>{n}</b></li>{/each}</ul>
		{/if}
	</Fold>
{/if}

<style>
	/* a dip to buy: how deep, the ladder of steps, the facts, what to do */
	.dip.off,
	.turn.off {
		opacity: 0.75;
	}
	.depth {
		color: var(--down);
	}
	.ladder {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin: 4px 0 0;
	}
	.ladder i {
		padding: 2px 8px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		font-size: var(--fs-xs);
		font-style: normal;
		color: var(--muted);
	}
	.ladder i.hit {
		border-color: var(--down);
		color: var(--down);
	}
	.ladder i.now {
		background: var(--down);
		border-color: var(--down);
		color: #fff;
		font-weight: 700;
	}
	/* a gain to take: the same ladder, upwards */
	.dir {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--down);
		font-weight: 600;
	}
	.turn.up .dir {
		color: var(--up);
	}
	.sub {
		margin: var(--s3) 0 var(--s1, 4px);
		font-size: var(--fs-s);
		font-weight: 600;
		color: var(--muted);
	}
	.stages {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin: 0;
	}
	.stages i {
		padding: 1px 8px;
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		color: var(--muted);
		font-size: var(--fs-xs);
		font-style: normal;
	}
	.stages i.hit {
		border-color: var(--text);
		color: var(--text);
	}
	.stages i.now {
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
	}
	.gain {
		color: var(--up);
	}
	.ladder.up i.hit {
		border-color: var(--up);
		color: var(--up);
	}
	.ladder.up i.now {
		background: var(--up);
		border-color: var(--up);
		color: #fff;
	}
	.do.ask {
		padding: 6px 10px;
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.facts {
		margin: 4px 0 0;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.do {
		margin: 6px 0 0;
		font-size: var(--fs-s);
	}
	.do.warn {
		color: var(--down);
	}

	.sim {
		margin: 0 0 var(--s3);
		padding: var(--s2) var(--s3);
		border-radius: var(--r2);
		background: var(--warn-bg);
		color: var(--warn-text);
		font-size: var(--fs-xs);
	}
	.muted {
		color: var(--muted);
	}
	.small {
		font-size: var(--fs-xs);
	}
	.row {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: var(--s2) 0;
		border-top: 1px solid var(--line);
		color: var(--text);
		text-decoration: none;
		font-size: var(--fs-s);
	}
	.row a {
		color: var(--text);
		text-decoration: none;
	}
	a.row.hot b,
	a.row.hot {
		color: var(--down);
	}
	.btns {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.btns button,
	.btns a {
		min-height: 36px;
		padding: 0 12px;
		border-radius: var(--r2);
		font-size: var(--fs-s);
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		text-decoration: none;
	}
	.primary {
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 600;
	}
	.ghost {
		border: 1px solid var(--line);
		background: none;
		color: var(--text);
	}
	.wide {
		width: 100%;
		min-height: 38px;
		border-radius: var(--r2);
		margin-top: var(--s2);
	}
	input,
	select {
		min-height: 38px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
		font-size: 16px;
		padding: 0 8px;
	}
	.item,
	.idea {
		padding: var(--s3) 0;
		border-top: 1px solid var(--line);
	}
	.srow {
		display: flex;
		align-items: center;
		gap: 2px;
	}
	.srow > a {
		flex: 1;
		min-width: 0;
	}
	.want.hot {
		border-left: 3px solid var(--accent);
		padding-left: var(--s2);
	}
	.want p {
		margin: 0 0 6px;
	}
	.warnline {
		color: var(--down);
		margin: 0 0 6px;
	}
	.idea.done {
		opacity: 0.7;
	}
	h3 {
		display: flex;
		align-items: center;
		gap: 2px;
		margin: 0 0 6px;
		font-size: var(--fs-m);
	}
	h3 a {
		color: var(--text);
	}
	.name {
		font-size: var(--fs-xs);
		font-weight: 400;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.why {
		margin: 0 0 6px;
		padding-left: 1.2em;
		font-size: var(--fs-xs);
	}
	.plan {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 12px;
		margin-bottom: 8px;
		font-size: var(--fs-xs);
		font-variant-numeric: tabular-nums;
	}
	.link {
		border: none;
		background: none;
		color: var(--accent);
		font-size: var(--fs-xs);
		cursor: pointer;
		padding: 0;
	}
	.set {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.set label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: var(--fs-s);
	}
	.mk {
		display: flex;
		align-items: center;
		gap: 12px;
		font-size: var(--fs-s);
	}
	.cb {
		display: inline-flex !important;
		flex-direction: row !important;
		align-items: center;
		gap: 4px;
	}
	.funnel {
		list-style: none;
		margin: var(--s2) 0 0;
		padding: 0;
	}
	.funnel li {
		display: flex;
		justify-content: space-between;
		padding: 4px 0;
		border-top: 1px solid var(--line);
		font-size: var(--fs-s);
	}
</style>
