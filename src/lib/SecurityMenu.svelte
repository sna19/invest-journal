<script lang="ts">
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import { ACT } from './actions.js';
	import FileText from '@lucide/svelte/icons/file-text';
	import ChartCandlestick from '@lucide/svelte/icons/chart-candlestick';
	import Star from '@lucide/svelte/icons/star';
	import Tags from '@lucide/svelte/icons/tags';
	import Target from '@lucide/svelte/icons/target';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import Check from '@lucide/svelte/icons/check';
	import Sheet from './Sheet.svelte';
	import SecurityNotes from './SecurityNotes.svelte';
	import { openComposer } from './journal/screen.svelte.js';
	import { openListPicker, picked, setPicked, wantPicked } from './picked.svelte.js';
	import { openHypAdd } from './hypAdd.svelte.js';
	import { showToast } from './toast.svelte.js';
	import { addToWork, readComposition, WORK, writeComposition } from './sets/composition.svelte.js';
	import { tradingViewUrl } from './tradingview.js';
	import { tx } from './i18n.js';

	/**
	 * «⋯» by a security in a list (owner 3.12.2026: «акции можно было бы открывать через три точки и в меню быстро
	 * переходить к их дневникам и всем релевантным местам»): its card, a diary entry about it, its diary, a new
	 * hypothesis about it, a list of the picked to put it on, its chart on TradingView, the star — without opening
	 * the card first. By a position of a real portfolio — its strategy too, changed right here.
	 */
	interface Props {
		id: number;
		symbol: string;
		exchange?: string | null;
		/** the owner's position in it, when the row is one */
		positionId?: number | null;
		/** the position is of a real portfolio: its strategy can be changed here */
		strategy?: boolean;
		/** the strategy was changed: the screen may want to count again */
		onchanged?: () => void;
		/** the row itself may open the menu */
		open?: boolean;
		/** a small button without a frame: for a table's rows and next to other marks */
		compact?: boolean;
		/** the button of the owner's notes about the security beside the dots (off where the notes are the screen itself) */
		notes?: boolean;
	}
	let { id, symbol, exchange = null, positionId = null, strategy = false, onchanged, open = $bindable(false), compact = false, notes = true }: Props = $props();
	const card = $derived(positionId ? `/security/${id}?position=${positionId}` : `/security/${id}`);
	const on = $derived(picked.ids.has(id));
	const lists = $derived(picked.lists.filter((l) => l.ids.includes(id)));
	function show(e: MouseEvent) {
		e.preventDefault();
		e.stopPropagation();
		open = true;
	}
	// the working set as it stands on this device: read when the menu opens, so the label and the count are true
	let workIds = $state<number[]>([]);
	$effect(() => {
		if (open) workIds = readComposition(WORK).extra;
	});
	const inWork = $derived(workIds.includes(id));
	const workN = $derived(workIds.length);
	function toWork() {
		if (inWork) {
			const c = readComposition(WORK);
			writeComposition(WORK, { ...c, extra: c.extra.filter((x) => x !== id) });
			showToast(tx(`${symbol} убрана из рабочего набора`, `${symbol} is off the working set`));
		} else {
			addToWork(id);
			const n = readComposition(WORK).extra.length;
			// stays where one is: the next security can be added at once; the way to the set is in the same menu
			showToast(tx(`${symbol} — в рабочем наборе · бумаг: ${n}`, `${symbol} is in the working set · ${n} securities`));
		}
		open = false;
	}
	function write() {
		open = false;
		openComposer({ links: [{ type: 'security', id: String(id), label: symbol }, ...(positionId ? [{ type: 'position', id: String(positionId), label: tx('позиция', 'position') }] : [])] });
	}
	function toList() {
		open = false;
		openListPicker([id], symbol);
	}

	// ── the strategy of the position ──────────────────────────────────────────────────────────────────────
	type S = { id: number; name: string };
	let view = $state<'menu' | 'strategy'>('menu');
	let all = $state<S[]>([]);
	let held = $state<number[] | null>(null);
	let busy = $state(false);
	$effect(() => {
		if (!open) return void ((view = 'menu'), (held = null));
		wantPicked();
		if (strategy && positionId)
			fetch(`/api/strategies?form=1&position=${positionId}`)
				.then((r) => (r.ok ? r.json() : null))
				.then((j) => {
					if (!j) return;
					all = j.strategies;
					held = (j.held as { id: number }[]).map((h) => h.id);
				})
				.catch(() => {});
	});
	const now = $derived(held === null ? '…' : held.filter((x) => x !== 0).map((x) => all.find((s) => s.id === x)?.name).filter(Boolean).join(', ') || tx('без стратегии', 'no strategy'));
	async function move(to: number | null) {
		busy = true;
		const r = await fetch('/api/strategies/assign', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ positionId, strategyId: to }) }).catch(() => null);
		busy = false;
		if (!r?.ok) return showToast(((await r?.json().catch(() => null))?.message as string) || tx('Не получилось', 'It did not work'));
		showToast(`${symbol} → ${to === null ? tx('без стратегии', 'no strategy') : all.find((s) => s.id === to)?.name}`);
		open = false;
		onchanged?.();
	}
</script>

<!-- the owner's own notes about the security, where there are any: every list that has the menu has them -->
{#if notes}<SecurityNotes {id} {symbol} />{/if}
<button class="dots" class:compact aria-haspopup="menu" aria-label="{symbol}: {tx('меню', 'menu')}" title={tx('Меню бумаги', 'The security\'s menu')} onclick={show}><Ellipsis size={18} /></button>
{#if open}
	<Sheet title={view === 'strategy' ? `${symbol}: ${tx('стратегия', 'strategy')}` : symbol} onclose={() => (open = false)}>
		{#if view === 'strategy'}
			<nav class="menu" aria-label={tx('Стратегия позиции', 'The position\'s strategy')}>
				<button class="back" onclick={() => (view = 'menu')}><ChevronLeft size={20} /><span>{tx('Назад', 'Back')}</span></button>
				{#if held && held.filter((x) => x !== 0).length > 1}<p class="muted">{tx('Сейчас позиция куплена под несколько стратегий. Выбор переведёт её в одну целиком.', 'The position is held for several strategies now. A choice moves all of it to one.')}</p>{/if}
				{#each all as s (s.id)}
					<button role="menuitemradio" aria-checked={held?.includes(s.id) ?? false} disabled={busy} onclick={() => move(s.id)}><span class="tick">{#if held?.includes(s.id)}<Check size={20} />{/if}</span><span>{s.name}</span></button>
				{/each}
				<button role="menuitemradio" aria-checked={held !== null && held.every((x) => x === 0)} disabled={busy} onclick={() => move(null)}><span class="tick">{#if held !== null && held.every((x) => x === 0)}<Check size={20} />{/if}</span><span class="muted">{tx('Без стратегии', 'No strategy')}</span></button>
				<a class="more" href="/strategies" onclick={() => (open = false)}>{tx('Стратегии: бюджеты и результат', 'Strategies: budgets and results')} →</a>
			</nav>
		{:else}
			<nav class="menu" aria-label={symbol}>
				<a href={card} onclick={() => (open = false)}><FileText size={20} /><span>{positionId ? tx('Карточка и позиция', 'The card and the position') : tx('Карточка бумаги', 'The security\'s card')}</span></a>
				<button onclick={write}><ACT.write size={20} /><span>{tx('Записать в дневник', 'Write to the diary')}</span></button>
				<a href="/journal?scope=security:{id}" onclick={() => (open = false)}><ACT.diary size={20} /><span>{tx('Дневник бумаги', 'The security\'s diary')}</span></a>
				<button onclick={() => ((open = false), openHypAdd(id, symbol))}><ACT.hypothesis size={20} /><span>{tx('В гипотезы…', 'To hypotheses…')}</span></button>
				{#if strategy && positionId}
					<button onclick={() => (view = 'strategy')}><Target size={20} /><span>{tx('Стратегия', 'Strategy')}: <b>{now}</b></span><ChevronRight size={18} class="go" /></button>
				{/if}
				<hr />
				<button onclick={toList}><ACT.toList size={20} /><span>{tx('В отмеченные: список…', 'To the picked: a list…')}{#if lists.length}{' '}<small>{lists.map((l) => l.name).join(', ')}</small>{/if}</span></button>
				<button onclick={() => setPicked(id, !on, 'меню')}><Star size={20} fill={on ? 'currentColor' : 'none'} /><span>{on ? tx('Снять отметку', 'Unpick') : tx('Отметить', 'Pick')}</span></button>
				<hr />
				<!-- owner 4.12.2026: «в любой акции, в любом окне я могу послать её в „Что если?“» — into the working set of «Наборы и графики» -->
<!-- owner 5.12.2026: «добавляя на график или в карту связей из тикеров или скринеров, не переходи сразу — дай
				     добавить несколько; добавь „перейти на…“ — когда закончу, перейду»: adding stays where one is -->
				<button onclick={toWork}><ACT.add size={20} /><span>{inWork ? tx('Уже в рабочем наборе — убрать', 'In the working set already — take it off') : tx('В рабочий набор: график, карта связей', 'To the working set: chart, map of ties')}</span></button>
				<a href="/charts/work" onclick={() => (open = false)}><ACT.whatIf size={20} /><span>{tx('Перейти в рабочий набор', 'Go to the working set')}{workN ? ` · ${workN}` : ''} →</span></a>
				<a href="/tags?g=stocks&v=list" onclick={() => (open = false)}><Tags size={20} /><span>{tx('Теги бумаг', 'Tags of securities')}</span></a>
				<a href={tradingViewUrl(exchange, symbol)} target="_blank" rel="noopener noreferrer" onclick={() => (open = false)}><ChartCandlestick size={20} /><span>{tx('График на TradingView', 'The chart on TradingView')}</span></a>
			</nav>
		{/if}
	</Sheet>
{/if}

<style>
	.dots {
		display: inline-grid;
		place-items: center;
		width: 34px;
		height: 30px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: var(--r1);
		background: var(--surface);
		color: var(--muted);
		cursor: pointer;
	}
	.dots.compact {
		width: 28px;
		height: 26px;
		border: none;
		background: none;
	}
	.menu {
		display: grid;
		gap: 2px;
	}
	.menu a,
	.menu button {
		display: flex;
		align-items: center;
		gap: var(--s3);
		min-height: 48px;
		padding: 0 var(--s3);
		border: none;
		border-radius: var(--r2);
		background: none;
		color: var(--text);
		font: inherit;
		font-size: var(--fs-m);
		text-align: start;
		text-decoration: none;
		cursor: pointer;
	}
	.menu a:active,
	.menu button:active {
		background: var(--surface-2);
	}
	.menu span {
		flex: 1;
		min-width: 0;
	}
	.menu small {
		color: var(--muted);
		font-size: var(--fs-xs);
	}
	.menu :global(.go) {
		color: var(--muted);
	}
	.menu hr {
		width: 100%;
		margin: 4px 0;
		border: none;
		border-top: 1px solid var(--line);
	}
	.tick {
		display: inline-grid;
		place-items: center;
		flex: none !important;
		width: 20px;
		color: var(--accent);
	}
	.back {
		color: var(--muted) !important;
	}
	.muted {
		color: var(--muted);
	}
	p.muted {
		margin: 0;
		padding: 0 var(--s3) var(--s2);
		font-size: var(--fs-s);
	}
	.more {
		color: var(--link) !important;
		font-size: var(--fs-s) !important;
	}
</style>
