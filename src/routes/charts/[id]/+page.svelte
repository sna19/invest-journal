<script lang="ts">
	import { goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import TopBar from '#lib/TopBar.svelte';
	import ChartWidget, { type ChartConfig } from '#lib/charts/ChartWidget.svelte';
	import SetMap from '#lib/sets/SetMap.svelte';
	import FreeChart from '#lib/charts/FreeChart.svelte';
	import HelpIcon from '#lib/HelpIcon.svelte';
	import { WORK, addToWork, adoptOldWork, readComposition, setWork } from '#lib/sets/composition.svelte.js';
	import SetCompare from '#lib/sets/SetCompare.svelte';
	import SetRisk from '#lib/sets/SetRisk.svelte';
	import SetBasket from '#lib/sets/SetBasket.svelte';
	import type { SetItem } from '#lib/sets/types.js';
	import { showToast } from '#lib/toast.svelte.js';
	import { tx } from '#lib/i18n.js';

	/**
	 * Owner 27.11.2026: a set — a saved chart's securities (the main one and the added ones), or the picked ones
	 * (/charts/picked) — seen as a chart (the same widget as on the card), a map of ties or a comparison table.
	 * /charts/new?security=<id> — a new one from a security.
	 *
	 * 4.12.2026 — /charts/work, the working set: not saved, kept on the device, the one a security is sent to from
	 * any list («⋯ → Что если?», «На график») and the one a choice on «Отмеченные» fills. It has the same five views
	 * as every set; «Сохранить как набор» makes a named one of it. `?ids=1,2&p=3` — a new working set of exactly
	 * these, `?add=7` — one more security into it, `&view=` — which view to open. (For a few hours of that day there
	 * were two screens of their own for this, «Что если?» and «График»; the owner stopped it: «у нас уже есть „Наборы
	 * и графики“ — там целый мир функций».)
	 */
	type Saved = { id: number; name: string; securityId: number; symbol: string; config: ChartConfig };
	let ch = $state<Saved | null>(null);
	let items = $state<SetItem[] | null>(null);
	let problem = $state<string | null>(null);
	let renaming = $state(false);
	let name = $state('');
	const isNew = $derived(page.params.id === 'new');
	const isPicked = $derived(page.params.id === 'picked');
	const isWork = $derived(page.params.id === WORK);
	/** the set is laid out the same in every view: the key of its composition on the device */
	const compKey = $derived(isPicked ? 'picked' : isWork ? WORK : `set-${page.params.id}`);
	const idsOf = (v: string | null) => [...new Set((v ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0))];
	const newSec = $derived(Number(page.url.searchParams.get('security')) || null);
	const VIEWS = [
		['chart', 'График', 'Chart'],
		['map', 'Карта связей', 'Map of ties'],
		['compare', 'Сравнение', 'Comparison'],
		['risk', 'Риск', 'Risk'],
		['basket', 'Корзина', 'Basket']
	] as const;
	type View = (typeof VIEWS)[number][0];
	let view = $state<View>((VIEWS.find((v) => v[0] === page.url.searchParams.get('view'))?.[0] ?? 'chart') as View);
	function setView(v: View) {
		view = v;
		replaceState(`?view=${v}`, {});
		// the chart and the map may have changed what the set shows: the other views read it again
		if (isWork || isPicked) void load();
	}

	async function load() {
		problem = null;
		if (isNew) return;
		if (isPicked) {
			const r = await fetch('/api/shortlist').catch(() => null);
			own = r?.ok ? (await r.json()).items : [];
			// with what was added to it and without what was taken off, as its chart and its map show it
			const c = readComposition('picked');
			const more = c.extra.filter((x) => !own.some((o) => o.id === x));
			const added = more.length ? (((await fetch(`/api/sets/items?ids=${more.join(',')}`).then((x) => x.json()).catch(() => null))?.items ?? []) as SetItem[]) : [];
			items = [...own, ...added].filter((x) => !c.hidden.includes(x.id));
			return;
		}
		if (isWork) {
			const c = readComposition(WORK);
			const ids = c.extra.filter((x) => !c.hidden.includes(x));
			workPorts = c.portsOn.length;
			items = ids.length ? (((await fetch(`/api/sets/items?ids=${ids.join(',')}`).then((x) => x.json()).catch(() => null))?.items ?? []) as SetItem[]) : [];
			return;
		}
		const r = await fetch(`/api/charts/${page.params.id}`).catch(() => null);
		if (!r?.ok) return void (problem = tx('Нет такого набора', 'No such set'));
		ch = await r.json();
		const ids = [ch!.securityId, ...ch!.config.peers];
		const j = await fetch(`/api/sets/items?ids=${ids.join(',')}`).then((x) => x.json()).catch(() => null);
		items = j?.items ?? [];
	}
	/** the picked themselves (before what the device added to or took off the set) */
	let own = $state<SetItem[]>([]);
	let workPorts = $state(0);
	// «Сохранить как новый» opens the new one on the same screen
	$effect(() => {
		void page.params.id;
		ch = null;
		items = null;
		if (page.params.id === WORK) fillWork();
		void load();
	});
	/** the working set as the address asks: a new one of exactly these, or one more security into what is there */
	function fillWork() {
		adoptOldWork();
		const q = page.url.searchParams;
		const ids = idsOf(q.get('ids')).slice(0, 30);
		const add = Number(q.get('add')) || 0;
		if (ids.length || q.get('p')) setWork(ids, idsOf(q.get('p')));
		else if (add) {
			const had = readComposition(WORK);
			addToWork(add);
			if ((had.extra.length || had.portsOn.length) && !had.extra.includes(add)) showToast(tx('Бумага добавлена в рабочий набор', 'The security is added to the working set'));
		}
		if (ids.length || add || q.get('p')) replaceState(`/charts/${WORK}?view=${view}`, {});
	}
	// the working set saved under a name: a set like any other, its first security the main one
	let saving = $state(false);
	async function saveWork() {
		if (!items?.length || !name.trim()) return;
		const [first, ...rest] = items.map((x) => x.id);
		const r = await fetch('/api/charts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: name.trim(), securityId: first, config: { period: '1Y', sma: [], shown: rest, peers: rest, highlight: null } }) }).catch(() => null);
		if (!r?.ok) return showToast(tx('Не сохранилось', 'Not saved'));
		const made = await r.json();
		saving = false;
		showToast(tx('Набор сохранён', 'The set is saved'));
		void goto(`/charts/${made.id}`);
	}
	async function rename() {
		const r = await fetch(`/api/charts/${ch!.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).catch(() => null);
		if (!r?.ok) return showToast(tx('Не сохранилось', 'Not saved'));
		ch = await r.json();
		renaming = false;
	}
	async function remove() {
		if (!confirm(tx(`Удалить «${ch!.name}»?`, `Delete «${ch!.name}»?`))) return;
		await fetch(`/api/charts/${ch!.id}`, { method: 'DELETE' }).catch(() => null);
		goto('/charts');
	}
	const title = $derived(isWork ? tx('Рабочий набор', 'The working set') : isPicked ? tx('★ Отмеченные', '★ Picked') : (ch?.name ?? (isNew ? tx('Новый график', 'A new chart') : tx('Набор', 'Set'))));
</script>

<svelte:head><title>{title}</title></svelte:head>
<TopBar {title} help={isWork ? 'charts.work' : 'charts.saved'} back={{ href: '/charts', label: tx('Наборы', 'Sets') }} />

{#if problem}
	<p class="muted">{problem}</p>
{:else if isNew && newSec}
	<p class="muted small">{tx('Настрой график и нажми «Сохранить график» под ним.', 'Set up the chart and press «Save the chart» under it.')}</p>
	{#key newSec}
		<ChartWidget securityId={newSec} onsaved={(x) => goto(`/charts/${x.id}`, { replaceState: true })} />
	{/key}
{:else if items}
	{#if ch}
		<p class="head">
			<a href="/security/{ch.securityId}">{ch.symbol} →</a>
			{#if renaming}
				<input bind:value={name} aria-label={tx('Название', 'Name')} />
				<button class="ghost" disabled={!name.trim()} onclick={rename}>{tx('Сохранить', 'Save')}</button>
				<button class="ghost" onclick={() => (renaming = false)}>{tx('Отмена', 'Cancel')}</button>
			{:else}
				<button class="link" onclick={() => ((name = ch!.name), (renaming = true))}>{tx('Переименовать', 'Rename')}</button>
				<button class="link danger" onclick={remove}>{tx('Удалить', 'Delete')}</button>
			{/if}
		</p>
	{:else if isPicked}
		<p class="head"><a href="/shortlist">{tx('Отмеченные', 'Picked')} · {items.length} →</a></p>
	{:else if isWork}
		<p class="head">
			<span class="what">{tx('Собери и сравни: бумаги добавляются плюсом на «Графике» и «Карте связей», из «⋯» у любой бумаги и из выбранных в «Отмеченных». Набор хранится на этом устройстве.', 'Build and compare: securities are added with the plus on «Chart» and «Map of ties», from «⋯» by any security and from the chosen on «Picked». The set is kept on this device.')} <HelpIcon topicKey="charts.work" label={tx('рабочий набор', 'the working set')} /></span>
			{#if saving}
				<!-- svelte-ignore a11y_autofocus -->
				<input bind:value={name} autofocus maxlength="80" placeholder={tx('Название набора', 'The set\'s name')} aria-label={tx('Название набора', 'The set\'s name')} />
				<button class="ghost" disabled={!name.trim()} onclick={saveWork}>{tx('Сохранить', 'Save')}</button>
				<button class="ghost" onclick={() => (saving = false)}>{tx('Отмена', 'Cancel')}</button>
			{:else if items.length}
				<button class="link" onclick={() => ((name = ''), (saving = true))}>{tx('Сохранить как набор', 'Save as a set')}</button>
			{/if}
		</p>
	{/if}
	<div class="views" role="tablist" aria-label={tx('Вид набора', 'The set\'s view')}>
		{#each VIEWS as [k, ru, en] (k)}
			<button role="tab" aria-selected={view === k} class:on={view === k} onclick={() => setView(k)}>{tx(ru, en)}</button>
		{/each}
	</div>
	{#if (isWork || isPicked) && view === 'chart'}
		<!-- a set of equals: every security and the joined portfolios as lines of one scale, in percent -->
		{#key compKey}<FreeChart base={isPicked ? own.map((x) => x.id) : []} storeKey={compKey} clearable={isWork} />{/key}
	{:else if (isWork || isPicked) && view === 'map'}
		{#key compKey}<SetMap items={isPicked ? own : []} storeKey={compKey} summary clearable={isWork} />{/key}
	{:else if !items.length}
		<p class="muted">{isWork ? tx(workPorts ? 'В наборе только портфели. Для этого вида нужны бумаги: добавь их плюсом на «Графике» или «Карте связей».' : 'Рабочий набор пуст. Добавь бумаги плюсом на «Графике» или «Карте связей» — или пришли их сюда из «⋯» у бумаги.', workPorts ? 'The set holds portfolios only. This view needs securities: add them with the plus on «Chart» or «Map of ties».' : 'The working set is empty. Add securities with the plus on «Chart» or «Map of ties» — or send them here from «⋯» by a security.') : tx('В наборе пока нет бумаг.', 'No securities in the set yet.')}</p>
	{:else if view === 'chart'}
		{#key `${page.params.id}`}
			{#if ch}
				<ChartWidget securityId={ch.securityId} config={ch.config} saved={{ id: ch.id, name: ch.name }} onsaved={(x) => goto(`/charts/${x.id}`)} />
			{:else}
				{@const rest = items.slice(1, 9).map((x) => x.id)}
				{#if items.length > 9}<p class="muted small">{tx(`На графике первые 9 из ${items.length}: больше линий не различить.`, `The chart shows the first 9 of ${items.length}: more lines cannot be told apart.`)}</p>{/if}
				<ChartWidget securityId={items[0].id} config={{ period: '1Y', peers: rest, shown: rest, sma: [], highlight: null }} onsaved={(x) => goto(`/charts/${x.id}`)} />
			{/if}
		{/key}
	{:else if view === 'map'}
		<SetMap {items} storeKey={compKey} summary />
	{:else if view === 'compare'}
		<SetCompare {items} />
	{:else if view === 'risk'}
		<SetRisk {items} />
	{:else}
		<SetBasket {items} />
	{/if}
{:else}
	<p class="muted">{tx('Загружаю…', 'Loading…')}</p>
{/if}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		margin: var(--s2) 0 var(--s3);
	}
	.head .what {
		flex: 1 1 100%;
		color: var(--muted);
		font-size: var(--fs-s);
	}
	.head a {
		font-weight: 600;
		color: var(--link);
		text-decoration: none;
		margin-right: auto;
	}
	.head input {
		flex: 1;
		min-width: 0;
		min-height: 36px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
		font-size: 16px;
		padding: 0 8px;
	}
	.views {
		display: flex;
		gap: 4px;
		padding: 3px;
		margin-bottom: var(--s3);
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.views {
		overflow-x: auto;
	}
	.views button {
		flex: 1 0 auto;
		min-height: 36px;
		padding: 0 8px;
		white-space: nowrap;
		border: none;
		border-radius: var(--r1);
		background: none;
		color: var(--text);
		font-size: var(--fs-s);
		cursor: pointer;
	}
	.views button.on {
		background: var(--surface);
		font-weight: 600;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.15);
	}
	.link {
		border: none;
		background: none;
		color: var(--link);
		font-size: var(--fs-s);
		cursor: pointer;
		padding: 6px;
	}
	.danger {
		color: var(--down);
	}
	.ghost {
		min-height: 36px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: none;
		color: var(--text);
		cursor: pointer;
	}
	.muted {
		color: var(--muted);
	}
	.small {
		font-size: var(--fs-xs);
	}
</style>
