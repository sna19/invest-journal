<script lang="ts">
	import { onMount } from 'svelte';
	import Pencil from '@lucide/svelte/icons/pencil';
	import HelpIcon from './HelpIcon.svelte';
	import { tx } from './i18n.js';
	import { money } from './portfolio.js';
	import { showToast } from './toast.svelte.js';

	/**
	 * «Цель года в деньгах» (owner 3.12.2026): one line that speaks of earning, not of holding — what the year has
	 * earned against the goal he set, and how much of it is already taken. On the diary (the first screen) and on
	 * the portfolio. The bar: solid — taken (sales closed, dividends); hatched — still on paper; the mark — where
	 * the goal would stand today if earned evenly over the year.
	 */
	interface Goal {
		year: number;
		goal: number | null;
		earned: number;
		taken: number;
		paper: number;
		pace: number;
		daysLeft: number;
	}
	let g = $state<Goal | null>(null);
	let editing = $state(false);
	let draft = $state('');
	let busy = $state(false);
	onMount(async () => {
		const r = await fetch('/api/goal').catch(() => null);
		if (r?.ok) g = await r.json();
	});
	async function save(value: string) {
		busy = true;
		const r = await fetch('/api/goal', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal: value }) }).catch(() => null);
		busy = false;
		const j = await r?.json().catch(() => null);
		if (!r?.ok) return showToast(Object.values(j?.errors ?? {}).join(', ') || tx('Не сохранилось', 'Not saved'));
		g = j;
		editing = false;
	}
	const part = (x: number) => (g?.goal ? Math.max(0, Math.min(100, (x / g.goal) * 100)) : 0);
	// what is taken can be more than what is earned (the paper part is under water): the bar never shows more than is earned
	const solid = $derived(g ? part(Math.min(g.taken, g.earned)) : 0);
	const hatched = $derived(g ? Math.max(0, part(g.earned) - solid) : 0);
	const pct = $derived(g?.goal ? Math.round((g.earned / g.goal) * 100) : null);
	const due = $derived(g?.goal ? g.goal * g.pace : 0);
</script>

{#if g}
	<section class="goal" aria-label={tx('Цель года', 'The goal of the year')}>
		<header>
			<h2>{tx('Цель', 'Goal')} {g.year} <HelpIcon topicKey="goal.year" label={tx('цель года', 'the goal of the year')} /></h2>
			{#if g.goal && !editing}
				<button class="edit" aria-label={tx('Изменить цель', 'Change the goal')} title={tx('Изменить цель', 'Change the goal')} onclick={() => ((draft = String(g!.goal)), (editing = true))}><Pencil size={15} /></button>
			{/if}
		</header>
		{#if editing || !g.goal}
			{#if !g.goal && !editing}
				<p class="line">{tx('За год заработано', 'Earned this year')} <b class:neg={g.earned < 0}>{money(g.earned, 'ILS', true)}</b>, {tx('из них забрано', 'of it taken')} <b>{money(g.taken, 'ILS')}</b>.</p>
				<p class="hint">{tx('Сколько денег портфели должны принести за год? Одно число — и каждый день видно, где ты относительно него.', 'How much money should the portfolios bring this year? One number — and every day shows where you stand against it.')}</p>
				<button class="set" onclick={() => ((draft = ''), (editing = true))}>{tx('Задать цель года', 'Set the goal of the year')}</button>
			{:else}
				<form onsubmit={(e) => (e.preventDefault(), save(draft))}>
					<label>
						<span>{tx('Цель года, ₪', 'The goal of the year, ₪')}</span>
						<!-- svelte-ignore a11y_autofocus -->
						<input inputmode="numeric" bind:value={draft} placeholder="40 000" autofocus />
					</label>
					<div class="btns">
						<button class="primary" disabled={busy || !draft.trim()}>{tx('Сохранить', 'Save')}</button>
						<button type="button" class="ghost" onclick={() => (editing = false)}>{tx('Отмена', 'Cancel')}</button>
						{#if g.goal}<button type="button" class="ghost" disabled={busy} onclick={() => save('')}>{tx('Убрать цель', 'Remove the goal')}</button>{/if}
					</div>
				</form>
			{/if}
		{:else}
			<p class="big"><b class:neg={g.earned < 0}>{money(g.earned, 'ILS', true)}</b> <span>{tx('из', 'of')} {money(g.goal, 'ILS')}</span> <span class="pct">{pct}%</span></p>
			<div class="bar" role="img" aria-label={tx(`Заработано ${pct}% цели`, `${pct}% of the goal earned`)}>
				{#if solid > 0}<i class="taken" style:width="{solid}%"></i>{/if}
				{#if hatched > 0}<i class="paper" style:width="{hatched}%"></i>{/if}
				<span class="pace" style:inset-inline-start="{Math.min(100, g.pace * 100)}%" title={tx('По календарю к сегодня', 'By the calendar today')}></span>
			</div>
			<dl>
				<div><dt><i class="sw taken"></i>{tx('Забрано', 'Taken')}</dt><dd>{money(g.taken, 'ILS', true)}</dd></div>
				<div><dt><i class="sw paper"></i>{tx('На бумаге', 'On paper')}</dt><dd class:neg={g.paper < 0}>{money(g.paper, 'ILS', true)}</dd></div>
				<div><dt><i class="sw mark"></i>{tx('По календарю', 'By the calendar')}</dt><dd>{money(due, 'ILS')}</dd></div>
			</dl>
			{#if g.earned >= g.goal}
				<p class="hint good">{tx('Цель года выполнена. Бумажная часть — ещё не деньги: что из неё пора забрать, говорят «Сигналы».', 'The goal of the year is met. The paper part is not money yet: «Signals» say what of it is due to be taken.')}</p>
			{:else if g.paper > g.taken && g.paper > 0}
				<p class="hint">{tx('Большая часть заработанного — на бумаге. Деньгами она станет только после продажи.', 'Most of what is earned is on paper. It becomes money only after a sale.')} <a href="/signals">{tx('Что забрать', 'What to take')} →</a></p>
			{/if}
		{/if}
	</section>
{/if}

<style>
	.goal {
		max-width: 720px;
		box-sizing: border-box;
		margin-bottom: var(--s4);
		padding: var(--s3) var(--s4);
		border-radius: var(--r3);
		background: var(--surface);
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
	}
	h2 {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin: 0;
		font-size: var(--fs-s);
		font-weight: 600;
		color: var(--muted);
	}
	.edit {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		border: none;
		border-radius: 50%;
		background: none;
		color: var(--muted);
		cursor: pointer;
	}
	.big {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 8px;
		margin: 2px 0 var(--s2);
		color: var(--muted);
		font-size: var(--fs-s);
	}
	.big b {
		color: var(--text);
		font-size: var(--fs-xl, 22px);
		font-weight: 800;
		letter-spacing: -0.01em;
	}
	.pct {
		margin-inline-start: auto;
		color: var(--text);
		font-weight: 600;
	}
	.neg {
		color: var(--down) !important;
	}
	.bar {
		position: relative;
		display: flex;
		gap: 2px;
		height: 10px;
		border-radius: 5px;
		background: var(--surface-2);
	}
	.bar i {
		display: block;
		height: 100%;
		border-radius: 4px;
	}
	.taken {
		background: var(--up);
	}
	.paper {
		background: repeating-linear-gradient(135deg, var(--up) 0 3px, transparent 3px 6px);
		opacity: 0.75;
	}
	.pace {
		position: absolute;
		top: -4px;
		bottom: -4px;
		width: 2px;
		margin-inline-start: -1px;
		border-radius: 1px;
		background: var(--text);
	}
	dl {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 18px;
		margin: var(--s3) 0 0;
		font-size: var(--fs-s);
	}
	dl div {
		display: flex;
		align-items: baseline;
		gap: 6px;
	}
	dt {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-weight: 600;
	}
	.sw {
		display: inline-block;
		width: 10px;
		height: 10px;
		border-radius: 3px;
	}
	.sw.mark {
		width: 2px;
		height: 12px;
		border-radius: 1px;
		background: var(--text);
	}
	.line {
		margin: var(--s2) 0 0;
	}
	.hint {
		margin: var(--s2) 0 0;
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.hint a {
		color: var(--link);
		text-decoration: none;
		white-space: nowrap;
	}
	.set {
		margin-top: var(--s2);
		padding: 0;
		border: none;
		background: none;
		color: var(--link);
		font-size: var(--fs-s);
		cursor: pointer;
	}
	form {
		display: grid;
		gap: var(--s2);
		margin-top: var(--s2);
	}
	label {
		display: grid;
		gap: 4px;
		max-width: 240px;
		font-size: var(--fs-s);
		color: var(--muted);
	}
	input {
		min-height: 38px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
	}
	.btns {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.btns button {
		min-height: 36px;
		padding: 0 14px;
		border-radius: var(--r2);
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.primary {
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 600;
	}
	.primary:disabled {
		opacity: 0.5;
	}
	.ghost {
		border: 1px solid var(--line);
		background: none;
		color: var(--text);
	}
</style>
