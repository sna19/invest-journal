<script lang="ts">
	import { onMount, tick } from 'svelte';
	import TopBar from '#lib/TopBar.svelte';
	import Sheet from '#lib/Sheet.svelte';
	import RichEditor from '#lib/journal/RichEditor.svelte';
	import { tl, tx } from '#lib/i18n.js';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Plus from '@lucide/svelte/icons/plus';

	/**
	 * T-015 «Мои правила»: the owner's own rules, editable. The first three came from the review of 20.11.2026
	 * (three losing positions). The list is shown folded above the form of a purchase.
	 * 30.11.2026: a rule is a heading and its context — rich text as in the diary; the context is folded until the
	 * heading is tapped, and the opened rule comes up to the top of the screen.
	 */
	interface Rule {
		id: number;
		text: string;
		body: string | null;
	}
	let items = $state<Rule[]>([]);
	let open = $state<Record<number, boolean>>({});
	/** the rule in the editor: null — closed, 0 — a new one */
	let editing = $state<number | null>(null);
	let title = $state('');
	let body = $state('');
	let problem = $state<string | null>(null);

	async function call(url: string, init?: RequestInit) {
		problem = null;
		const r = await fetch(url, init).catch(() => null);
		const j = r ? await r.json().catch(() => ({})) : {};
		if (!r?.ok) return (problem = tl(j.message) || tl(j.errors?.text) || tx('Не сохранилось', 'Not saved')), false;
		items = j.items;
		return true;
	}
	const post = (b: object) => call('/api/rules', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
	onMount(() => call('/api/rules'));

	async function toggle(id: number, e: MouseEvent) {
		open[id] = !open[id];
		if (!open[id]) return;
		// the opened rule comes up: its heading to the top, the context under it in sight
		const li = (e.currentTarget as HTMLElement).closest('li');
		await tick();
		li?.scrollIntoView({ block: 'start', behavior: 'smooth' });
	}
	const allOpen = $derived(items.length > 0 && items.every((r) => open[r.id]));
	function all() {
		const v = !allOpen;
		for (const r of items) open[r.id] = v;
	}
	function edit(r: Rule | null) {
		editing = r?.id ?? 0;
		title = r?.text ?? '';
		body = r?.body ?? '';
		problem = null;
	}
	async function save() {
		const id = editing;
		if (await post({ ...(id ? { id } : {}), text: title, body })) {
			editing = null;
			if (!id) open[items.at(-1)!.id] = true;
		}
	}
	async function remove(id: number) {
		if (confirm(tx('Удалить правило?', 'Delete the rule?'))) await call(`/api/rules/${id}`, { method: 'DELETE' });
	}
</script>

<svelte:head><title>{tx('Мои правила', 'My rules')}</title></svelte:head>

<TopBar title={tx('Мои правила', 'My rules')} help="trade.rules" back={{ href: '/more', label: tx('Ещё', 'More') }} />

<div class="tools">
	<button class="main" onclick={() => edit(null)}><Plus size={18} /> {tx('Новое правило', 'New rule')}</button>
	{#if items.length}<button class="ghost" onclick={all}>{allOpen ? tx('Свернуть все', 'Fold all') : tx('Развернуть все', 'Unfold all')}</button>{/if}
</div>
{#if problem && editing === null}<p class="err" role="alert">{problem}</p>{/if}

<ol class="list">
	{#each items as r, i (r.id)}
		<li class:open={open[r.id]}>
			<button class="head" onclick={(e) => toggle(r.id, e)} aria-expanded={!!open[r.id]}>
				<span class="n">{i + 1}</span>
				<span class="t">{r.text}</span>
				<span class="chev"><ChevronDown size={18} /></span>
			</button>
			<div class="fold" inert={!open[r.id]}>
				<div class="in">
					{#if r.body}
						<div class="body">{@html r.body}</div>
					{:else}
						<p class="empty">{tx('Контекста пока нет. Запиши, из какой ошибки родилось правило и как его проверить.', 'No context yet. Write down the mistake the rule came from and how to check it.')}</p>
					{/if}
					<div class="acts">
						<button onclick={() => edit(r)}><Pencil size={16} /> {tx('Изменить', 'Edit')}</button>
						<span class="grow"></span>
						<button aria-label={tx('Выше', 'Up')} disabled={i === 0} onclick={() => post({ id: r.id, move: 'up' })}><ArrowUp size={16} /></button>
						<button aria-label={tx('Ниже', 'Down')} disabled={i === items.length - 1} onclick={() => post({ id: r.id, move: 'down' })}><ArrowDown size={16} /></button>
						<button aria-label={tx('Удалить', 'Delete')} onclick={() => remove(r.id)}><Trash2 size={16} /></button>
					</div>
				</div>
			</div>
		</li>
	{/each}
</ol>

{#if editing !== null}
	<Sheet title={editing ? tx('Правило', 'Rule') : tx('Новое правило', 'New rule')} onclose={() => (editing = null)}>
		<label class="lbl" for="rtitle">{tx('Заголовок — само правило, одной строкой', 'Heading — the rule itself, in one line')}</label>
		<textarea id="rtitle" rows="2" maxlength="500" bind:value={title} placeholder={tx('Нет условия выхода — нет сделки', 'No exit condition — no trade')}></textarea>
		<p class="lbl">{tx('Контекст — откуда оно, как проверить, исключения', 'Context — where it came from, how to check it, exceptions')}</p>
		<RichEditor bind:value={body} minHeight="9em" placeholder={tx('Выдели слова — сделай жирными, покрась или подсвети', 'Select words to make them bold, paint or highlight them')} />
		{#if problem}<p class="err" role="alert">{problem}</p>{/if}
		<div class="btns">
			<button class="main" disabled={!title.trim()} onclick={save}>{tx('Сохранить', 'Save')}</button>
			<button class="ghost" onclick={() => (editing = null)}>{tx('Отмена', 'Cancel')}</button>
		</div>
	</Sheet>
{/if}

<style>
	.tools {
		display: flex;
		gap: var(--s2);
		margin-bottom: var(--s3);
	}
	.tools button {
		padding: 0 var(--s3);
		white-space: nowrap;
	}
	.tools .main {
		display: inline-flex;
		align-items: center;
		gap: var(--s1, 4px);
	}
	.list {
		list-style: none;
		margin: 0 0 var(--s4);
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	li {
		border-radius: var(--r2);
		background: var(--surface);
		/* the opened rule stops under the screen's top edge */
		scroll-margin-top: var(--s3);
	}
	li.open {
		box-shadow: inset 3px 0 0 var(--accent);
	}
	.head {
		width: 100%;
		display: flex;
		align-items: flex-start;
		gap: var(--s3);
		min-height: 52px;
		padding: var(--s3);
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.n {
		flex: none;
		min-width: 24px;
		height: 24px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: 50%;
		background: var(--surface-2);
		color: var(--muted);
		font-size: var(--fs-s);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	li.open .n {
		background: var(--accent);
		color: var(--accent-text);
	}
	.t {
		flex: 1;
		min-width: 0;
		font-weight: 600;
		line-height: 1.35;
	}
	.chev {
		flex: none;
		color: var(--muted);
		transition: transform 0.2s;
	}
	li.open .chev {
		transform: rotate(180deg);
	}
	/* the context slides out from under the heading */
	.fold {
		display: grid;
		grid-template-rows: 0fr;
		transition: grid-template-rows 0.22s ease;
	}
	li.open .fold {
		grid-template-rows: 1fr;
	}
	.in {
		overflow: hidden;
		min-height: 0;
	}
	.body,
	.empty {
		margin: 0;
		padding: 0 var(--s3) var(--s2) calc(var(--s3) + 24px + var(--s3));
		line-height: 1.5;
		overflow-wrap: anywhere;
	}
	.empty {
		color: var(--muted);
		font-size: var(--fs-s);
	}
	/* a highlight stays readable in the dark theme */
	.body :global(span[style*='background-color']) {
		color: #1a1a1a;
		border-radius: 3px;
		padding: 0 2px;
	}
	.body :global(blockquote) {
		margin: 0 0 var(--s2);
		padding-left: var(--s2);
		border-left: 3px solid var(--line);
	}
	.body :global(p),
	.body :global(div) {
		margin: 0 0 var(--s1, 4px);
	}
	.body :global(ul),
	.body :global(ol) {
		margin: 0 0 var(--s2);
		padding-left: 1.2em;
	}
	.acts {
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 0 var(--s2) var(--s2) calc(var(--s3) + 24px + var(--s2));
	}
	.acts button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--s1, 4px);
		min-width: 36px;
		min-height: 36px;
		padding: 0 var(--s2);
		border: none;
		background: none;
		color: var(--muted);
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.acts button:disabled {
		opacity: 0.3;
	}
	.grow {
		flex: 1;
	}
	.lbl {
		display: block;
		margin: var(--s3) 0 var(--s1, 4px);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	textarea {
		width: 100%;
		box-sizing: border-box;
		padding: var(--s2) var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r1);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-weight: 600;
	}
	.btns {
		display: flex;
		gap: var(--s2);
		width: 100%;
		margin-top: var(--s3);
	}
	.btns .main {
		flex: 1;
	}
	.main,
	.ghost {
		min-height: var(--tap);
		padding: 0 var(--s4);
		border-radius: var(--r2);
		font-weight: 600;
		cursor: pointer;
	}
	.main {
		border: none;
		background: var(--accent);
		color: var(--accent-text);
	}
	.main:disabled {
		opacity: 0.5;
	}
	.ghost {
		border: 1px solid var(--line);
		background: var(--surface);
		color: var(--text);
	}
	.err {
		color: var(--down);
	}
</style>
