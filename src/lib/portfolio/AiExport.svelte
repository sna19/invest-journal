<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
	import Sheet from '#lib/Sheet.svelte';
	import { tx } from '#lib/i18n.js';
	import { showToast } from '#lib/toast.svelte.js';

	/**
	 * «Экспорт для AI» (owner 8.12.2026: «одним нажатием… три линии, опция экспорта, окно прогресса экспорта, сообщение
	 * „экспортировано в память, вставьте в нужное место“»). One tap in the menu: the window shows each part being
	 * gathered, the text goes to the clipboard by itself, then the message. The clipboard is asked in the tap and
	 * filled when the text is ready — Safari forgets the tap after a wait. If the browser still refuses, «Скопировать».
	 */
	interface Props {
		portfolioId: number;
		name: string;
	}
	let { portfolioId, name }: Props = $props();

	const STEPS: [string, string][] = [
		['summary', tx('Итоги и распределение', 'Totals and allocation')],
		['positions', tx('Позиции, планы, гипотезы', 'Positions, plans, hypotheses')],
		['history', tx('История сделок и денег', 'Trades and money history')],
		['results', tx('Результат по месяцам и закрытые сделки', 'Monthly results and closed trades')],
		['income', tx('Дивиденды', 'Dividends')],
		['risk', tx('Риск и сигналы', 'Risk and signals')],
		['diary', tx('Решения и дневник', 'Decisions and diary')]
	];

	interface Run {
		step: number;
		text: string | null;
		/** 'wait' — still copying, 'yes' — on the clipboard, 'no' — the browser refused: a button to copy */
		copied: 'wait' | 'yes' | 'no';
		error: string | null;
	}
	let run = $state<Run | null>(null);
	let area = $state<HTMLTextAreaElement | undefined>();

	/** Starts at once, in the tap that opened it. */
	export function start() {
		run = { step: 0, text: null, copied: 'wait', error: null };
		const r = run;
		const id = portfolioId;
		const build = (async () => {
			const out: string[] = [];
			for (let i = 0; i < STEPS.length; i++) {
				r.step = i;
				const res = await fetch(`/api/portfolios/${id}/export?part=${STEPS[i][0]}`).catch(() => null);
				if (!res?.ok) throw new Error(STEPS[i][1]);
				out.push(await res.text());
			}
			r.step = STEPS.length;
			return out.join('\n');
		})();
		build.then(
			(t) => (r.text = t),
			(e: Error) => ((r.error = tx(`Не получилось собрать: ${e.message}`, `Could not gather: ${e.message}`)), (r.copied = 'no'))
		);
		let wrote: Promise<void>;
		try {
			wrote = navigator.clipboard.write([new ClipboardItem({ 'text/plain': build.then((t) => new Blob([t], { type: 'text/plain' })) })]);
		} catch {
			// no ClipboardItem: the plain way once the text is there (works where the page keeps its permission)
			wrote = build.then((t) => navigator.clipboard.writeText(t));
		}
		wrote.then(
			() => {
				r.copied = 'yes';
				if (run !== r) showToast(tx('Экспорт для AI в буфере обмена — вставьте в нужное место', 'Export for AI is on the clipboard — paste it where you need'));
			},
			() => {
				if (!r.error) r.copied = 'no';
			}
		);
	}

	function copyByHand() {
		if (!run?.text) return;
		const r = run;
		navigator.clipboard
			.writeText(r.text!)
			.catch(() => {
				// older Safari: select the text and copy it the old way
				area?.select();
				document.execCommand('copy');
			})
			.then(() => (r.copied = 'yes'));
	}
	const kb = (s: string) => (s.length / 1024).toFixed(0);
</script>

{#if run}
	{@const r = run}
	<Sheet title="{tx('Экспорт для AI', 'Export for AI')} · {name}" onclose={() => (run = null)}>
		<div class="box" aria-live="polite">
			{#if r.copied === 'yes' && r.text}
				<div class="done" role="status">
					<ClipboardCheck size={40} />
					<b>{tx('Экспортировано в буфер обмена', 'Exported to the clipboard')}</b>
					<span>{tx('Вставьте в нужное место — в чат с AI вместе со своим вопросом.', 'Paste it where you need — into a chat with AI along with your question.')}</span>
					<small class="muted">{kb(r.text)} {tx('КБ текста', 'KB of text')} · {STEPS.length} {tx('разделов', 'sections')}</small>
				</div>
				<button class="main" onclick={() => (run = null)}>{tx('Готово', 'Done')}</button>
			{:else}
				<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax={STEPS.length} aria-valuenow={r.step} aria-label={tx('Собрано разделов', 'Sections gathered')}>
					<i style:width="{(r.step / STEPS.length) * 100}%"></i>
				</div>
				<ol class="steps">
					{#each STEPS as [key, label], i (key)}
						<li class:now={i === r.step && !r.error} class:ok={i < r.step} class:bad={!!r.error && i === r.step}>
							<span class="ic">
								{#if i < r.step}<Check size={16} />{:else if r.error && i === r.step}<CircleAlert size={16} />{:else if i === r.step}<LoaderCircle size={16} class="spin" />{:else}<i class="dot"></i>{/if}
							</span>
							{label}
						</li>
					{/each}
				</ol>
				{#if r.error}
					<p class="err" role="alert">{r.error}</p>
					<button class="main" onclick={start}>{tx('Ещё раз', 'Try again')}</button>
				{:else if r.copied === 'no' && r.text}
					<p class="muted">{tx('Браузер не дал скопировать сам — одно нажатие:', 'The browser did not let it copy by itself — one tap:')}</p>
					<button class="main" onclick={copyByHand}>{tx('Скопировать', 'Copy')}</button>
					<textarea bind:this={area} readonly value={r.text} aria-label={tx('Текст экспорта', 'The export text')}></textarea>
				{:else if r.step >= STEPS.length}
					<p class="muted">{tx('Копирую…', 'Copying…')}</p>
				{/if}
			{/if}
		</div>
	</Sheet>
{/if}

<style>
	.box {
		display: grid;
		gap: var(--s3);
		padding-bottom: var(--s3);
	}
	.bar {
		height: 6px;
		border-radius: var(--r-pill);
		background: var(--line);
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: var(--accent);
		transition: width 0.25s ease;
	}
	.steps {
		display: grid;
		gap: var(--s2);
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.steps li {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 24px;
	}
	.steps li.ok,
	.steps li.now {
		color: var(--text);
	}
	.steps li.now {
		font-weight: 600;
	}
	.ic {
		display: inline-grid;
		place-items: center;
		width: 20px;
		height: 20px;
	}
	.ok .ic {
		color: var(--up);
	}
	.bad .ic,
	.err {
		color: var(--down);
	}
	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--line);
	}
	.ic :global(.spin) {
		animation: spin 0.9s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.ic :global(.spin) {
			animation: none;
		}
	}
	.done {
		display: grid;
		justify-items: center;
		gap: var(--s2);
		padding: var(--s4) 0 var(--s2);
		text-align: center;
	}
	.done :global(svg) {
		color: var(--up);
	}
	.done b {
		font-size: var(--fs-l);
	}
	.muted {
		color: var(--muted);
	}
	p {
		margin: 0;
	}
	.main {
		min-height: var(--tap);
		border: none;
		border-radius: var(--r2);
		background: var(--accent);
		color: var(--accent-text);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	textarea {
		box-sizing: border-box;
		width: 100%;
		height: 120px;
		padding: var(--s2);
		border: 1px solid var(--line);
		border-radius: var(--r1);
		background: var(--bg);
		color: var(--text);
		font: 12px/1.4 ui-monospace, monospace;
	}
</style>
