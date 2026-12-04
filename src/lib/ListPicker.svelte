<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Sheet from './Sheet.svelte';
	import { tx } from './i18n.js';
	import Star from '@lucide/svelte/icons/star';
	import { createList, listPicker, picked, setInList, setPicked } from './picked.svelte.js';
	import { showToast } from './toast.svelte.js';

	/**
	 * «В список» (owner 3.12.2026): the one picker of the app — opened by a long press on a star, by «В список…» of a
	 * security's menu or for several securities chosen on «Отмеченные». A tap puts the securities on a list or takes
	 * them off; a new list is made right here and gets them at once.
	 */
	let name = $state('');
	let adding = $state(false);
	let busy = $state(false);
	const ids = $derived(listPicker.ids);
	const stateOf = (list: number[]) => {
		const n = ids.filter((x) => list.includes(x)).length;
		return n === 0 ? 'none' : n === ids.length ? 'all' : 'some';
	};
	async function toggle(id: number, st: string) {
		busy = true;
		const e = await setInList(id, ids, st !== 'all');
		busy = false;
		if (e) showToast(e);
	}
	// «без списка»: the star itself — picked, on no list (4.12.2026: «при добавлении выбери список или без»)
	const starred = $derived(ids.filter((x) => picked.ids.has(x)).length);
	async function star() {
		busy = true;
		const on = starred !== ids.length;
		for (const id of ids) if (picked.ids.has(id) !== on) await setPicked(id, on, 'меню');
		busy = false;
	}
	async function make() {
		if (!name.trim()) return;
		busy = true;
		const e = await createList(name, ids);
		busy = false;
		if (e) return showToast(e);
		name = '';
		adding = false;
	}
	function close() {
		listPicker.open = false;
		adding = false;
		name = '';
	}
</script>

{#if listPicker.open}
	<Sheet title="{tx('В отмеченные', 'To the picked')}: {listPicker.label}" onclose={close}>
		<ul>
			<li class="first">
				<button role="checkbox" aria-checked={starred === ids.length ? 'true' : starred ? 'mixed' : 'false'} disabled={busy} onclick={star}>
					<span class="box" class:on={starred > 0}>{#if starred === ids.length}<Check size={16} />{:else if starred}<Minus size={16} />{/if}</span>
					<span class="name"><Star size={16} /> {tx('Отмеченные — без списка', 'Picked — on no list')}</span>
				</button>
			</li>
		</ul>
		{#if !picked.lists.length && !adding}
			<p class="muted">{tx('Списков пока нет. Список — именованная часть «Отмеченных»: например, «Чипы для ИИ» или «Кандидаты на январь».', 'No lists yet. A list is a named part of «Picked»: say, «AI chips» or «Candidates for January».')}</p>
		{/if}
		<ul>
			{#each picked.lists as l (l.id)}
				{@const st = stateOf(l.ids)}
				<li>
					<button role="checkbox" aria-checked={st === 'all' ? 'true' : st === 'some' ? 'mixed' : 'false'} disabled={busy} onclick={() => toggle(l.id, st)}>
						<span class="box" class:on={st !== 'none'}>{#if st === 'all'}<Check size={16} />{:else if st === 'some'}<Minus size={16} />{/if}</span>
						<span class="name">{l.name}</span>
						<small>{l.ids.length}</small>
					</button>
				</li>
			{/each}
		</ul>
		{#if adding || !picked.lists.length}
			<form onsubmit={(e) => (e.preventDefault(), make())}>
				<!-- svelte-ignore a11y_autofocus -->
				<input bind:value={name} maxlength="60" placeholder={tx('Название нового списка', 'The new list\'s name')} aria-label={tx('Название нового списка', 'The new list\'s name')} autofocus={adding} />
				<button class="primary" disabled={busy || !name.trim()}>{tx('Создать и добавить', 'Create and add')}</button>
			</form>
		{:else}
			<button class="new" onclick={() => (adding = true)}><Plus size={18} /> {tx('Новый список', 'A new list')}</button>
		{/if}
		<div class="foot">
			<a href="/shortlist" onclick={close}>{tx('Все списки — в «Отмеченных»', 'All the lists — in «Picked»')} →</a>
			<button class="done" onclick={close}>{tx('Готово', 'Done')}</button>
		</div>
	</Sheet>
{/if}

<style>
	.muted {
		margin: 0 0 var(--s3);
		color: var(--muted);
		font-size: var(--fs-s);
	}
	ul {
		display: grid;
		gap: 2px;
		margin: 0 0 var(--s2);
		padding: 0;
		list-style: none;
	}
	li button {
		display: flex;
		align-items: center;
		gap: var(--s3);
		width: 100%;
		min-height: 48px;
		padding: 0 var(--s2);
		border: none;
		border-radius: var(--r2);
		background: none;
		color: var(--text);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	li button:active {
		background: var(--surface-2);
	}
	.box {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: 22px;
		height: 22px;
		border: 2px solid var(--line);
		border-radius: 6px;
		color: var(--accent-text);
	}
	.box.on {
		border-color: var(--accent);
		background: var(--accent);
	}
	.first {
		border-bottom: 1px solid var(--line);
	}
	.name :global(svg) {
		vertical-align: -2px;
		color: var(--warn-text, #b8860b);
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	small {
		color: var(--muted);
	}
	form {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	input {
		flex: 1;
		min-width: 160px;
		min-height: 44px;
		padding: 0 var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
	}
	.primary,
	.done {
		min-height: 44px;
		padding: 0 var(--s4);
		border: none;
		border-radius: var(--r2);
		background: var(--accent);
		color: var(--accent-text);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.primary:disabled {
		opacity: 0.5;
	}
	.new {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		padding: 0 var(--s2);
		border: none;
		background: none;
		color: var(--link);
		font: inherit;
		cursor: pointer;
	}
	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
		margin-top: var(--s3);
		padding-top: var(--s3);
		border-top: 1px solid var(--line);
		font-size: var(--fs-s);
	}
	.foot a {
		color: var(--link);
		text-decoration: none;
	}
</style>
