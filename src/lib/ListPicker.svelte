<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Sheet from './Sheet.svelte';
	import { tx } from './i18n.js';
	import Flag from '@lucide/svelte/icons/flag';
	import { FLAGS, flagColorName, flagHex } from './flags.js';
	import { lang } from './i18n.js';
	import { createList, listPicker, nameFlag, picked, setFlag, setInList, setPicked } from './picked.svelte.js';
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
	// the mark itself (4.12.2026): a plain star or a flag of a colour — choosing one picks; «Снять отметку» unpicks
	const starred = $derived(ids.filter((x) => picked.ids.has(x)).length);
	/** the flag all of them carry; undefined — none, or different ones */
	const flagOf = $derived.by(() => {
		const all = ids.map((x) => picked.flags[x]);
		return all.length && all[0] && all.every((f) => f === all[0]) ? all[0] : undefined;
	});
	let naming = $state(false);
	let meaning = $state('');
	async function choose(flag: string | null) {
		busy = true;
		await setFlag(ids, flag);
		busy = false;
		naming = false;
	}
	async function saveMeaning() {
		if (flagOf && (await nameFlag(flagOf, meaning))) naming = false;
	}
	async function unpickAll() {
		busy = true;
		for (const id of ids) if (picked.ids.has(id)) await setPicked(id, false, '');
		busy = false;
		close();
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
		<!-- the mark itself: a plain star, or a flag of a colour that means what the owner decided -->
		<div class="flags" role="radiogroup" aria-label={tx('Отметка', 'The mark')}>
			<button role="radio" aria-checked={starred === ids.length && !flagOf} class:on={starred === ids.length && !flagOf} disabled={busy} title={tx('Звёздочка без флажка', 'A star without a flag')} onclick={() => choose(null)}><span class="plain">★</span></button>
			{#each FLAGS as f (f)}
				<button role="radio" aria-checked={flagOf === f} class:on={flagOf === f} disabled={busy} title={picked.flagNames[f] ?? flagColorName(f, lang() === 'en')} style:--c={flagHex(f)} onclick={() => choose(f)}><Flag size={20} fill="currentColor" /></button>
			{/each}
			<!-- the mark taken off stands with the marks: «отмена — незакрашенная звёздочка» -->
			{#if starred}<button class="none" disabled={busy} aria-label={tx('Снять отметку', 'Unpick')} title={tx('Снять отметку: бумага уйдёт из отмеченных и из списков', 'Unpick: the security leaves the picked and its lists')} onclick={unpickAll}><span class="plain off">☆</span><small>{tx('снять', 'unpick')}</small></button>{/if}
		</div>
		{#if flagOf}
			<p class="fname">
				{#if naming}
					<!-- svelte-ignore a11y_autofocus -->
					<input bind:value={meaning} maxlength="40" autofocus placeholder={tx('Что значит этот флажок', 'What this flag means')} aria-label={tx('Что значит этот флажок', 'What this flag means')} onkeydown={(e) => e.key === 'Enter' && saveMeaning()} />
					<button class="mini" onclick={saveMeaning}>{tx('Сохранить', 'Save')}</button>
				{:else}
					<span style:color={flagHex(flagOf)}><Flag size={14} fill="currentColor" /></span>
					<span>{picked.flagNames[flagOf] ?? tx(`${flagColorName(flagOf, false)} флажок — без названия`, `the ${flagColorName(flagOf, true)} flag — unnamed`)}</span>
					<button class="mini" onclick={() => ((meaning = picked.flagNames[flagOf!] ?? ''), (naming = true))}>{tx('Назвать', 'Name it')}</button>
				{/if}
			</p>
		{/if}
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
	/* the star, six flags and «снять» — eight equal cells in one line, whatever the width */
	.flags {
		display: grid;
		grid-template-columns: repeat(8, minmax(0, 1fr));
		gap: 6px;
		margin-bottom: var(--s2);
	}
	.flags button {
		display: grid;
		place-items: center;
		width: 100%;
		height: 44px;
		padding: 0;
		border: 2px solid transparent;
		border-radius: var(--r2);
		background: var(--surface-2);
		color: var(--c, var(--muted));
		cursor: pointer;
	}
	.flags button.on {
		border-color: var(--text);
		background: var(--surface);
	}
	.plain {
		font-size: 1.3rem;
		color: var(--warn-text, #b8860b);
	}
	.fname {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 var(--s3);
		padding-bottom: var(--s2);
		border-bottom: 1px solid var(--line);
		font-size: var(--fs-s);
	}
	.fname span:nth-child(2) {
		flex: 1;
		min-width: 0;
	}
	.fname input {
		min-height: 36px;
	}
	.mini {
		min-height: 32px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--r1);
		background: none;
		color: var(--link);
		font: inherit;
		font-size: var(--fs-xs);
		cursor: pointer;
	}
	.flags .none {
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		grid-column: 8;
		padding: 0;
		background: none;
		border: 1px dashed var(--line);
		color: var(--muted);
	}
	.flags .none small {
		font-size: 10px;
		line-height: 1;
	}
	.plain.off {
		color: var(--muted);
		font-size: 1.1rem;
		line-height: 1;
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
