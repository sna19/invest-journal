<script lang="ts">
	import Sheet from '../Sheet.svelte';
	import { showToast } from '../toast.svelte.js';
	import { loc, tx } from '../i18n.js';
	import { money } from '../portfolio.js';

	/**
	 * Owner 18.12.2026: the year's dividends from the broker's list, pasted at once. Two steps, nothing written before
	 * the second: «Проверить» shows each payment as it will be recorded (the position it goes to, already recorded,
	 * left out and why, the lines not read); «Записать» records the new ones. Server: lib/server/dividendImport.ts.
	 */
	let { portfolioId, onclose, onsaved }: { portfolioId: number; onclose: () => void; onsaved: () => void } = $props();
	type Item = { symbol: string; date: string; amount: number; currency: string; positionId: number | null; status: 'new' | 'dup' | 'skip'; reason?: string; lines: number[] };
	type Res = { items: Item[]; unread: { line: number; text: string }[]; added: number };
	let text = $state('');
	let res = $state<Res | null>(null);
	let busy = $state(false);
	let err = $state('');
	const fresh = $derived(res ? res.items.filter((i) => i.status === 'new') : []);
	const total = $derived(fresh.reduce((n, i) => n + i.amount, 0));
	const d = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' });

	async function send(apply: boolean) {
		busy = true;
		err = '';
		const r = await fetch(`/api/portfolios/${portfolioId}/dividends/import`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, apply }) }).catch(() => null);
		busy = false;
		const j = await r?.json().catch(() => null);
		if (!r?.ok || !j) {
			err = j?.message ?? Object.values(j?.errors ?? {})[0] ?? tx('Нет связи с сервером', 'No connection to the server');
			return;
		}
		if (apply) {
			showToast(tx(`Записано дивидендов: ${j.added}`, `Dividends recorded: ${j.added}`));
			onsaved();
			onclose();
		} else res = j;
	}
</script>

<Sheet title={tx('Дивиденды из выписки', 'Dividends from a statement')} {onclose}>
	{#if !res}
		<p class="note">{tx('Строка — выплата: тикер, дата и сумма, как в списке брокера. Например:', 'A line a payment: the ticker, the date and the sum, as in the broker\'s list. For example:')}<br /><code>ABC 15.03.2026 12.40</code></p>
		<textarea bind:value={text} rows="10" placeholder={'ABC 15.03.2026 12.40\nXYZ 2026-06-10 +$3.75'} aria-label={tx('Выписка', 'Statement')}></textarea>
		{#if err}<p class="err">{err}</p>{/if}
		<div class="btns"><button class="primary" disabled={busy || !text.trim()} onclick={() => send(false)}>{busy ? '…' : tx('Проверить', 'Check')}</button></div>
	{:else}
		<p class="note">
			{#if fresh.length}{tx(`Новых выплат: ${fresh.length}`, `New payments: ${fresh.length}`)}{#if fresh.every((i) => i.currency === fresh[0].currency)}{' · '}{money(total, fresh[0].currency)}{/if}{:else}{tx('Новых выплат нет — всё уже записано.', 'No new payments — all are recorded already.')}{/if}
		</p>
		<ul class="list">
			{#each res.items as i (i.symbol + i.date + i.currency)}
				<li class:off={i.status !== 'new'}>
					<b>{i.symbol}</b>
					<span class="dt">{d(i.date)}</span>
					<span class="sum">{money(i.amount, i.currency)}</span>
					<small>
						{#if i.status === 'dup'}{tx('уже записано', 'recorded already')}
						{:else if i.status === 'skip'}{i.reason}
						{:else if !i.positionId}{tx('позиции нет — в деньги портфеля', 'no position — into the portfolio\'s money')}{/if}
						{#if i.lines.length > 1}{' · '}{tx(`строк сведено: ${i.lines.length}`, `lines added up: ${i.lines.length}`)}{/if}
					</small>
				</li>
			{/each}
		</ul>
		{#if res.unread.length}
			<p class="err">{tx('Не прочитаны (нет тикера, даты или суммы):', 'Not read (no ticker, date or sum):')}</p>
			<ul class="unread">{#each res.unread as u (u.line)}<li>{u.line}: {u.text}</li>{/each}</ul>
		{/if}
		{#if err}<p class="err">{err}</p>{/if}
		<div class="btns">
			<button class="ghost" disabled={busy} onclick={() => (res = null)}>{tx('Исправить', 'Edit')}</button>
			<button class="primary" disabled={busy || !fresh.length} onclick={() => send(true)}>{busy ? '…' : tx(`Записать ${fresh.length}`, `Record ${fresh.length}`)}</button>
		</div>
	{/if}
</Sheet>

<style>
	.note {
		margin: 0 0 var(--s2);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	code {
		font-size: var(--fs-s);
	}
	textarea {
		width: 100%;
		box-sizing: border-box;
		padding: var(--s2);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: 16px;
		font-variant-numeric: tabular-nums;
		margin-bottom: var(--s2);
	}
	.list,
	.unread {
		list-style: none;
		margin: 0 0 var(--s3);
		padding: 0;
	}
	.list li {
		display: grid;
		grid-template-columns: 4.5em 1fr auto;
		align-items: baseline;
		gap: 0 var(--s2);
		padding: 6px 0;
		border-bottom: 1px solid var(--line);
		font-variant-numeric: tabular-nums;
	}
	.list small {
		grid-column: 2 / -1;
		color: var(--muted);
		font-size: var(--fs-xs);
	}
	.list small:empty {
		display: none;
	}
	.list .off {
		opacity: 0.55;
	}
	.dt {
		color: var(--muted);
		font-size: var(--fs-s);
	}
	.sum {
		text-align: end;
	}
	.unread li {
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.err {
		color: var(--down);
		font-size: var(--fs-s);
		margin: 0 0 var(--s2);
	}
	.btns {
		display: flex;
		gap: var(--s2);
	}
	.primary,
	.ghost {
		min-height: var(--tap);
		padding: 0 var(--s4);
		border-radius: var(--r2);
		font-weight: 600;
		cursor: pointer;
	}
	.primary {
		flex: 1;
		border: none;
		background: var(--accent);
		color: var(--accent-text);
	}
	.ghost {
		border: 1px solid var(--line);
		background: var(--surface);
		color: var(--text);
	}
	.primary:disabled {
		opacity: 0.5;
	}
</style>
