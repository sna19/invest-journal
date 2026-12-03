<script lang="ts">
	import { onMount } from 'svelte';
	import HelpIcon from '../HelpIcon.svelte';
	import { loc, tx } from '../i18n.js';
	import { hrefOf, journalVersion, openComposer } from './screen.svelte.js';

	/**
	 * «На чём я остановился» (owner 3.12.2026): the open next steps, the newest first — what the diary shows before
	 * anything else, so that a day begins where the last one ended. A step leads to the place it is about; done
	 * with a tap, it leaves the list and stays in the diary as done.
	 */
	interface Step {
		id: number;
		createdAt: string;
		html: string;
		origin?: string | null;
		links: { type: string; id: string; label: string }[];
	}
	let steps = $state<Step[] | null>(null);
	async function load() {
		const r = await fetch('/api/journal?steps=1').catch(() => null);
		steps = r?.ok ? (await r.json()).items : [];
	}
	onMount(load);
	let seen = journalVersion.n;
	$effect(() => {
		if (journalVersion.n !== seen) ((seen = journalVersion.n), load());
	});
	async function done(id: number) {
		await fetch(`/api/journal/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'step', state: 'done' }) }).catch(() => null);
		journalVersion.n++;
	}
	const words = (html: string) => {
		const t = html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
		return t.length > 220 ? t.slice(0, 217) + '…' : t;
	};
	const when = (iso: string) => {
		const d = new Date(iso);
		const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
		return days <= 0 ? tx('сегодня', 'today') : days === 1 ? tx('вчера', 'yesterday') : d.toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
	};
</script>

{#if steps}
	<section class="steps">
		<h2>{tx('На чём я остановился', 'Where I stopped')} <HelpIcon topicKey="journal.steps" label={tx('следующие шаги', 'next steps')} /></h2>
		{#if !steps.length}
			<p class="muted">{tx('Открытых шагов нет. Заканчивая день, запиши одну строку «что дальше» и отметь «Это следующий шаг» — завтра она встретит тебя здесь.', 'No open steps. Ending the day, write one line of «what next» and tick «This is a next step» — tomorrow it meets you here.')}</p>
		{/if}
		<ul>
			{#each steps as s (s.id)}
				<li>
					<button class="tick" aria-label={tx('Сделано', 'Done')} title={tx('Сделано', 'Done')} onclick={() => done(s.id)}></button>
					<div class="body">
						<p>{words(s.html)}</p>
						<p class="meta">
							<span>{when(s.createdAt)}</span>
							{#if s.origin?.startsWith('tax:')}<a href="/tax?v=year">{tx('Налоги: мой год', 'Taxes: my year')} →</a>{/if}
							{#each s.links.filter((l) => l.type !== 'event') as l (l.type + l.id)}
								{@const h = hrefOf(l.type, l.id)}
								{#if h}<a href={h}>{l.label} →</a>{:else}<span>{l.label}</span>{/if}
							{/each}
						</p>
					</div>
				</li>
			{/each}
		</ul>
		<button class="add" onclick={() => openComposer({ links: [] })}>+ {tx('Записать шаг', 'Write a step')}</button>
	</section>
{/if}

<style>
	.steps {
		max-width: 720px;
		box-sizing: border-box;
		margin-bottom: var(--s4);
		padding: var(--s3) var(--s4);
		border-radius: var(--r3);
		background: var(--surface);
		box-shadow: inset 3px 0 0 var(--accent);
	}
	h2 {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin: 0 0 var(--s2);
		font-size: var(--fs-l);
	}
	ul {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		grid-template-columns: 30px minmax(0, 1fr);
		gap: var(--s2);
		padding: var(--s2) 0;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	.tick {
		width: 26px;
		height: 26px;
		margin-top: 1px;
		padding: 0;
		border: 2px solid var(--accent);
		border-radius: 8px;
		background: none;
		cursor: pointer;
	}
	.tick:active {
		background: var(--accent);
	}
	.body p {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 12px;
		margin-top: 2px !important;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.meta a {
		color: var(--link);
		text-decoration: none;
	}
	.muted {
		margin: 0 0 var(--s2);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.add {
		margin-top: var(--s2);
		padding: 0;
		border: none;
		background: none;
		color: var(--link);
		font-size: var(--fs-s);
		cursor: pointer;
	}
</style>
