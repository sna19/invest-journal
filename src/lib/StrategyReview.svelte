<script lang="ts">
	import Sheet from './Sheet.svelte';
	import HelpIcon from './HelpIcon.svelte';
	import { loc, tx } from './i18n.js';
	import { openComposer } from './journal/screen.svelte.js';
	import { money } from './portfolio.js';
	import { reviewStrategy, type Finding, type FindingKey, type ReviewInput, type Tone } from './strategyReview.js';

	/**
	 * «Разбор» of a strategy (owner 3.12.2026: «для каждой стратегии — кнопка с изложением»): the verdict, the numbers
	 * it stands on, each finding with what is done in such a case and the one next step, and the chapter of the guide
	 * that tells it in full. The rules are in lib/strategyReview.ts, the long words — in guides/strategy.
	 */
	interface Props {
		row: ReviewInput;
		all: { profit: number }[];
		currency: string;
		onclose: () => void;
		/** open the strategy's form (to choose an exit tactic) */
		onedit: () => void;
	}
	let { row, all, currency, onclose, onedit }: Props = $props();
	const today = new Date().toLocaleDateString('sv-SE');
	const r = $derived(reviewStrategy(row, all, today));
	const m = (x: number, signed = false) => money(x, currency, signed);
	const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString(loc(), { maximumFractionDigits: 1 })}%`);
	const day = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\s?г\.$/, '');
	const VERDICT: Record<Tone, [string, string]> = { bad: ['Нужно действие', 'Needs action'], warn: ['Есть на что посмотреть', 'Worth a look'], good: ['Работает', 'It works'], info: ['Вердикт рано', 'Too early for a verdict'] };
	const CHAPTER: Record<FindingKey, string> = { empty: 'judge', young: 'early', market: 'losing', losing: 'losing', one_drag: 'drag', one_win: 'star', lagging: 'lagging', concentrated: 'concentrated', single: 'concentrated', over_budget: 'budget', under_budget: 'budget', paper: 'paper', working: 'quarter' };

	interface Words {
		title: string;
		body: string;
		steps: string[];
		next?: { label: string; href?: string; act?: () => void };
	}
	// the outcome of a review is an entry of the strategy's own diary
	const note = () => (onclose(), openComposer({ links: row.id ? [{ type: 'strategy', id: String(row.id), label: row.name }] : [] }));
	function words(f: Finding): Words {
		const n = f.n;
		const s = f.symbol ?? '';
		const card = f.securityId ? `/security/${f.securityId}${f.positionId ? `?position=${f.positionId}` : ''}` : undefined;
		switch (f.key) {
			case 'empty':
				return { title: tx('Под стратегию ещё ничего не куплено', 'Nothing is bought for the strategy yet'), body: tx('Судить нечего. Разбор появится после первой покупки.', 'Nothing to judge. The review comes with the first purchase.'), steps: [] };
			case 'young':
				return {
					title: tx(`Стратегии ${n.days} дн. — судить рано`, `The strategy is ${n.days} days old — too early to judge`),
					body: tx('За первые недели результат зависит от дня входа, а не от идеи. Находки ниже — к сведению; вердикт — после квартала.', 'In the first weeks the result depends on the day of entry, not on the idea. The findings below are for the record; the verdict comes after a quarter.'),
					steps: [tx('Не меняй правило и состав из-за первых недель.', 'Do not change the rule or the holdings for the first weeks.'), tx('Запиши, чего ждёшь от стратегии и на каком сроке.', 'Write down what you expect of the strategy and by when.')],
					next: { label: tx('Записать дату первого разбора', 'Write down the date of the first review'), act: note }
				};
			case 'market':
				return {
					title: tx('В убытке вместе с рынком', 'In a loss together with the market'),
					body: tx(`Стратегия ${pct(n.ret)}, её индекс ${pct(n.bench)} за те же дни. Это убыток рынка, а не правила.`, `The strategy ${pct(n.ret)}, its index ${pct(n.bench)} over the same days. It is the market's loss, not the rule's.`),
					steps: [tx('Не продавай из-за цены: убыток рынка возвращается с рынком.', 'Do not sell for the price: the market\'s loss comes back with the market.'), tx('Проверь стопы и доли.', 'Check the stops and the weights.'), tx('Для долгосрочных бумаг — докупка по ступеням, а не паника.', 'For what is held for long — adding by steps, not panic.')],
					next: { label: tx('Открыть «Сигналы»', 'Open «Signals»'), href: '/signals' }
				};
			case 'losing':
				return {
					title: tx('Теряет деньги и проигрывает рынку', 'It loses money and loses to the market'),
					body: n.known ? tx(`Стратегия ${pct(n.ret)} при индексе ${pct(n.bench)}: ${m(n.money, true)}. Худшая бумага тут не одна — проигрывает само правило.`, `The strategy ${pct(n.ret)} with the index at ${pct(n.bench)}: ${m(n.money, true)}. It is not one bad security — the rule itself loses.`) : tx(`Стратегия в убытке: ${m(n.money, true)}.`, `The strategy is in a loss: ${m(n.money, true)}.`),
					steps: [tx('Останови новые покупки под эту стратегию.', 'Stop new purchases for this strategy.'), tx('По каждой бумаге: «купил бы я её сегодня?» Нет — продай: убыток вернёт часть налога года.', 'For each security: «would I buy it today?» No — sell: the loss brings back a part of the year\'s tax.'), tx('Запиши числом, что должно измениться за квартал, чтобы ты её оставил.', 'Write down in a number what has to change in a quarter for you to keep it.')],
					next: { label: tx('Записать условие на квартал', 'Write down the condition for the quarter'), act: note }
				};
			case 'one_drag':
				return {
					title: n.alone ? tx(`Убыток стратегии — это убыток ${s}`, `The strategy's loss is the loss of ${s}`) : n.losing ? tx(`${s} тянет стратегию в минус`, `${s} drags the strategy into a loss`) : tx(`${s} тянет стратегию назад`, `${s} drags the strategy back`),
					body: n.alone ? tx(`В стратегии одна бумага, и по ней ${m(n.loss, true)} (${pct(n.lossPct)}) при растущем индексе. Судить правило по одной бумаге нельзя — вопрос к самой бумаге.`, `The strategy holds one security, and it stands at ${m(n.loss, true)} (${pct(n.lossPct)}) while the index rose. A rule cannot be judged by one security — the question is to the security itself.`) : tx(`Убыток по ней ${m(n.loss, true)} (${pct(n.lossPct)}). Без неё остальные бумаги — ${m(n.without, true)}. Это вопрос к бумаге, а не к стратегии.`, `Its loss is ${m(n.loss, true)} (${pct(n.lossPct)}). Without it the other securities stand at ${m(n.without, true)}. The question is to the security, not to the strategy.`),
					steps: [tx('Пройди «Разбор просадки» в карточке бумаги.', 'Go through the «Drawdown review» on the security\'s card.'), tx('«Купил бы я её сегодня?» Нет — продай: убыток уменьшит налог года. Не на всю сумму — сократи.', '«Would I buy it today?» No — sell: the loss lowers the year\'s tax. Not for the whole sum — trim.'), tx('Да — поставь стоп, запиши «я неправ, если…» и дату пересмотра.', 'Yes — set a stop, write «I am wrong if…» and a date to review.')],
					next: card ? { label: tx(`Открыть ${s}`, `Open ${s}`), href: card } : undefined
				};
			case 'one_win':
				return {
					title: tx(`Всю прибыль даёт ${s}`, `${s} makes all the gain`),
					body: tx(`По ней ${m(n.gain, true)} (${pct(n.gainPct)}). Без неё остальные бумаги — ${m(n.without, true)}. Правило ещё не доказано, а риск сосредоточен.`, `It stands at ${m(n.gain, true)} (${pct(n.gainPct)}). Without it the other securities stand at ${m(n.without, true)}. The rule is not proven yet, and the risk sits in one place.`),
					steps: [tx('Забери часть прибыли по лестнице — не всё.', 'Take a part of the gain by the ladder — not all of it.'), tx('Проверь её долю в стратегии и в портфеле.', 'Check its weight in the strategy and in the portfolio.'), tx('По остальным: «купил бы сегодня?» Слабые — продай.', 'For the rest: «would I buy it today?» Sell the weak ones.')],
					next: { label: tx('Что забрать — «Сигналы»', 'What to take — «Signals»'), href: '/signals' }
				};
			case 'lagging':
				return {
					title: tx('Зарабатывает, но меньше индекса', 'It earns, but less than its index'),
					body: tx(`Стратегия ${pct(n.ret)} против ${pct(n.bench)} у индекса: отставание ${Math.abs(n.ex).toLocaleString(loc())} п. Фонд на индекс дал бы больше без твоего труда.`, `The strategy ${pct(n.ret)} against the index's ${pct(n.bench)}: ${Math.abs(n.ex).toLocaleString(loc())} points behind. A fund on the index would have given more with none of your work.`),
					steps: [tx('Проверь, честное ли сравнение: срок от года, назначение стратегии (рост или доход).', 'Check that the comparison is fair: a year and more, the purpose of the strategy (growth or income).'), tx('Отставание держится год — уменьши бюджет в пользу ядра (фонд на индекс).', 'A year behind — lower the budget in favour of the core (a fund on the index).'), tx('Запиши условие: «снова отстанет через год — закрываю».', 'Write down the condition: «behind again in a year — I close it».')],
					next: { label: tx('Записать решение', 'Write down the decision'), act: note }
				};
			case 'concentrated':
				return {
					title: tx(`${n.pct.toLocaleString(loc())}% стратегии — в ${s}`, `${n.pct.toLocaleString(loc())}% of the strategy is in ${s}`),
					body: tx(`Бумаг в стратегии ${n.count}, но результат решает одна.`, `The strategy holds ${n.count} securities, but one decides the result.`),
					steps: [tx('Следующие покупки под стратегию — в другие бумаги.', 'The next purchases for the strategy — into other securities.'), tx('Если главная сильно выросла — сокращай по лестнице.', 'If the main one has grown much — trim by the ladder.'), tx('Проверь её долю в портфеле и стоп.', 'Check its weight in the portfolio and the stop.')],
					next: card ? { label: tx(`Открыть ${s}`, `Open ${s}`), href: card } : undefined
				};
			case 'single':
				return { title: tx(`В стратегии одна бумага — ${s}`, `The strategy holds one security — ${s}`), body: tx('Результат стратегии — это результат этой бумаги. Для широкого фонда это нормально; для акции — ставка на одну компанию: ей нужен потолок доли и стоп.', 'The strategy\'s result is this security\'s result. For a broad fund that is fine; for a share it is a bet on one company: it needs a ceiling and a stop.'), steps: [] };
			case 'over_budget':
				return {
					title: tx(`Выше бюджета: ${n.share.toLocaleString(loc())}% при ${n.budget.toLocaleString(loc())}%`, `Over its budget: ${n.share.toLocaleString(loc())}% at ${n.budget.toLocaleString(loc())}%`),
					body: f.tone === 'bad' ? tx('Это потолок: новые покупки под стратегию — только после того, как доля вернётся.', 'It is a ceiling: new purchases for the strategy only after the share comes back.') : tx('Стратегия ушла из коридора. Возвращают её сначала новыми деньгами, продажей — если их нет.', 'The strategy has left its band. It is brought back by new money first, by a sale — when there is none.'),
					steps:
						f.tone === 'bad'
							? [tx('Не покупай под эту стратегию, пока доля не вернётся под потолок.', 'Buy nothing for this strategy until the share is back under the ceiling.'), tx('Сократи самую крупную позицию — или переведи бумагу в другую стратегию, если ты держишь её уже не как спекуляцию («⋯» у позиции → «Стратегия»).', 'Trim the largest position — or move the security to another strategy if you no longer hold it as a speculation («⋯» by the position → «Strategy»).')]
							: [tx('Новые деньги — в стратегии ниже бюджета: ребаланс без налога.', 'New money — to the strategies under their budget: a rebalance without tax.'), tx('Новых денег не будет — продай разницу: сколько, скажут «Сигналы».', 'No new money coming — sell the difference: «Signals» say how much.')],
					next: f.tone === 'bad' ? { label: tx('Открыть портфель', 'Open the portfolio'), href: '/portfolio' } : { label: tx('Открыть «Сигналы»', 'Open «Signals»'), href: '/signals' }
				};
			case 'under_budget':
				return { title: tx(`Не наполнена: ${n.share.toLocaleString(loc())}% при бюджете ${n.budget.toLocaleString(loc())}%`, `Not filled: ${n.share.toLocaleString(loc())}% at a budget of ${n.budget.toLocaleString(loc())}%`), body: tx('Это невыполненный план, а не ошибка. Наполняй частями, на падениях — быстрее. Не хочется наполнять — измени бюджет.', 'It is a plan not carried out, not a mistake. Fill it in parts, faster on dips. No wish to fill it — change the budget.'), steps: [] };
			case 'paper':
				return {
					title: tx(`Прибыль только на бумаге: ${m(n.paper, true)}`, `The gain is only on paper: ${m(n.paper, true)}`),
					body: tx(`Это ${pct(n.paperPct)} к вложенному; забрано ${m(n.taken)}. Тактика выхода у стратегии не выбрана — решение отложено, пока рынок не примет его за тебя.`, `That is ${pct(n.paperPct)} on what was put in; ${m(n.taken)} is taken. The strategy has no exit tactic — the decision waits until the market takes it for you.`),
					steps: [tx('Выбери тактику: лестница — для акций, половина на цели — для свинга, ребаланс — для фондов.', 'Choose a tactic: a ladder for shares, a half at the target for swing, a rebalance for funds.'), tx('После этого «Сигналы» скажут, что и сколько продать уже сейчас.', 'After that «Signals» say what to sell now and how much.')],
					next: { label: tx('Выбрать тактику выхода', 'Choose an exit tactic'), act: onedit }
				};
			default:
				return {
					title: tx('Работает', 'It works'),
					body: n.known ? tx(`Стратегия ${pct(n.ret)} при индексе ${pct(n.bench)} — в плюсе и не отстаёт.`, `The strategy ${pct(n.ret)} with the index at ${pct(n.bench)} — in a gain and not behind.`) : tx('Стратегия в плюсе, тревожных признаков нет.', 'The strategy is in a gain, with no warning signs.'),
					steps: [tx('Не меняй правило: оно делает то, для чего придумано.', 'Do not change the rule: it does what it was made for.'), tx('Следующий разбор — через квартал.', 'The next review — in a quarter.')]
				};
		}
	}
</script>

<Sheet title="{tx('Разбор', 'Review')}: {row.name}" onclose={onclose}>
	<p class="verdict {r.verdict}"><b>{tx(...VERDICT[r.verdict])}</b> <HelpIcon topicKey="portfolio.strategy_review" label={tx('разбор стратегии', 'a strategy\'s review')} /></p>
	{#if row.from}
		<dl class="nums">
			<div><dt>{tx('С', 'Since')} {day(row.from)}</dt><dd>{pct(r.returnPct)}</dd></div>
			<div><dt>{tx('Индекс за те же дни', 'The index over the same days')}</dt><dd>{pct(r.benchPct)}</dd></div>
			<div><dt>{tx('Деньгами', 'In money')}</dt><dd class:neg={row.profit < 0}>{m(row.profit, true)}</dd></div>
			<div><dt>{tx('Доля денег стратегий', 'Share of the strategies\' money')}</dt><dd>{r.moneyPct.toLocaleString(loc())}%</dd></div>
		</dl>
		{#if r.profitPct !== null && r.totalProfit > 0 && row.profit !== 0}
			<p class="part">
				{row.profit > 0 && r.profitPct > 100 ? tx(`Занимает ${r.moneyPct.toLocaleString(loc())}% денег и даёт весь общий результат стратегий (${m(r.totalProfit, true)}), перекрывая убытки остальных.`, `It takes ${r.moneyPct.toLocaleString(loc())}% of the money and gives the whole common result of the strategies (${m(r.totalProfit, true)}), covering the losses of the others.`) : row.profit > 0 ? tx(`Занимает ${r.moneyPct.toLocaleString(loc())}% денег и даёт ${r.profitPct.toLocaleString(loc())}% общего результата стратегий (${m(r.totalProfit, true)}).`, `It takes ${r.moneyPct.toLocaleString(loc())}% of the money and gives ${r.profitPct.toLocaleString(loc())}% of the strategies' common result (${m(r.totalProfit, true)}).`) : tx(`Занимает ${r.moneyPct.toLocaleString(loc())}% денег и уменьшает общий результат стратегий (${m(r.totalProfit, true)}) на ${m(-row.profit)}.`, `It takes ${r.moneyPct.toLocaleString(loc())}% of the money and lowers the strategies' common result (${m(r.totalProfit, true)}) by ${m(-row.profit)}.`)}
				<a href="/strategies/guide?c=total" onclick={onclose}>{tx('Как это читать', 'How to read it')} →</a>
			</p>
		{/if}
	{/if}
	{#each r.findings as f (f.key)}
		{@const w = words(f)}
		<section class="find {f.tone}">
			<h3>{w.title}</h3>
			<p>{w.body}</p>
			{#if w.steps.length}
				<ol>{#each w.steps as st (st)}<li>{st}</li>{/each}</ol>
			{/if}
			<p class="acts">
				{#if w.next?.href}<a class="next" href={w.next.href} onclick={onclose}>{w.next.label} →</a>{:else if w.next?.act}<button class="next" onclick={w.next.act}>{w.next.label} →</button>{/if}
				<a class="more" href="/strategies/guide?c={CHAPTER[f.key]}" onclick={onclose}>{tx('Подробно — в азбуке', 'In full — in the guide')}</a>
			</p>
		</section>
	{/each}
	{#if row.id}
		<p class="diary">
			<button onclick={note}>{tx('Записать вывод в дневник стратегии', 'Write the conclusion into the strategy\'s diary')}</button>
			<a href="/journal?scope=strategy:{row.id}" onclick={onclose}>{tx('Дневник стратегии', 'The strategy\'s diary')} →</a>
		</p>
	{/if}
	<p class="foot">{tx('Разбор — по числам этого экрана и по правилам азбуки. Он подсказывает вопрос; решение — твоё.', 'The review goes by this screen\'s numbers and the guide\'s rules. It prompts the question; the decision is yours.')} <a href="/strategies/guide" onclick={onclose}>{tx('Азбука стратегий', 'The guide to strategies')} →</a></p>
</Sheet>

<style>
	.verdict {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin: 0 0 var(--s3);
		padding: var(--s2) var(--s3);
		border-radius: var(--r2);
		background: var(--surface-2);
		font-size: var(--fs-m);
	}
	.verdict.bad {
		box-shadow: inset 3px 0 0 var(--down);
	}
	.verdict.warn {
		box-shadow: inset 3px 0 0 var(--warn-text, #b8860b);
	}
	.verdict.good {
		box-shadow: inset 3px 0 0 var(--up);
	}
	.nums {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--s2) var(--s4);
		margin: 0 0 var(--s2);
	}
	.nums dt {
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.nums dd {
		margin: 0;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.neg {
		color: var(--down);
	}
	.part {
		margin: 0 0 var(--s3);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.part a,
	.foot a {
		color: var(--link);
		text-decoration: none;
		white-space: nowrap;
	}
	.find {
		margin-top: var(--s3);
		padding: var(--s3);
		border-radius: var(--r2);
		background: var(--bg);
		box-shadow: inset 3px 0 0 var(--line);
	}
	.find.bad {
		box-shadow: inset 3px 0 0 var(--down);
	}
	.find.warn {
		box-shadow: inset 3px 0 0 var(--warn-text, #b8860b);
	}
	.find.good {
		box-shadow: inset 3px 0 0 var(--up);
	}
	.find h3 {
		margin: 0 0 4px;
		font-size: var(--fs-m);
	}
	.find p {
		margin: 0;
		font-size: var(--fs-s);
		line-height: 1.5;
	}
	.find ol {
		margin: var(--s2) 0 0;
		padding-inline-start: 20px;
		font-size: var(--fs-s);
		line-height: 1.5;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2) var(--s4);
		margin-top: var(--s3) !important;
	}
	.next {
		display: inline-flex;
		align-items: center;
		min-height: 36px;
		padding: 0 14px;
		border: none;
		border-radius: var(--r2);
		background: var(--accent);
		color: var(--accent-text);
		font: inherit;
		font-size: var(--fs-s);
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
	}
	.more {
		color: var(--link);
		font-size: var(--fs-s);
		text-decoration: none;
	}
	.diary {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2) var(--s4);
		margin: var(--s4) 0 0;
		font-size: var(--fs-s);
	}
	.diary button {
		min-height: 36px;
		padding: 0 14px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}
	.diary a {
		color: var(--link);
		text-decoration: none;
	}
	.foot {
		margin: var(--s3) 0 0;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
</style>
