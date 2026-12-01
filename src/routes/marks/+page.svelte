<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import TopBar from '#lib/TopBar.svelte';
	import Sheet from '#lib/Sheet.svelte';
	import Mark from '#lib/Mark.svelte';
	import { MARK_ICONS } from '#lib/markIcons.js';
	import { loadMarks, marks } from '#lib/marks.svelte.js';
	import { COLORS, EMOJI_BANK, FILLS, FRAMES, STRATEGY_ICONS, STRATEGY_ONLY, TEXT_BANK, cleanGlyph, isIcon, isText, type Fill, type Frame, type MarkDef } from '#lib/marks.js';
	import { tl, tx } from '#lib/i18n.js';
	import { showToast } from '#lib/toast.svelte.js';

	/**
	 * Marks (30.11.2026): the legend — every sign and what it says — and the place where a sign is chosen: letters,
	 * a line icon or a picture from the bank, a colour, a frame.
	 */
	let editing = $state<MarkDef | null>(null);
	let draft = $state<MarkDef | null>(null);
	let tab = $state<'text' | 'icon' | 'pic'>('text');
	let typed = $state('');
	let error = $state<string | null>(null);

	const SECTIONS: { type: MarkDef['type']; ru: string; en: string }[] = [
		{ type: 'portfolio', ru: 'Портфели', en: 'Portfolios' },
		{ type: 'strategy', ru: 'Стратегии', en: 'Strategies' },
		{ type: 'group', ru: 'Группы гипотез', en: 'Groups of hypotheses' },
		{ type: 'system', ru: 'Гипотезы и виды сигнала', en: 'Hypotheses and kinds of a signal' }
	];
	const FRAME: Record<Frame, [string, string]> = { circle: ['Круг', 'Circle'], square: ['Квадрат', 'Square'], diamond: ['Ромб', 'Diamond'], none: ['Без рамки', 'No frame'] };
	const FILL: Record<Fill, [string, string]> = { solid: ['Заливка', 'Solid'], outline: ['Контур', 'Outline'] };
	const sample = (d: MarkDef, over: Partial<MarkDef> = {}): MarkDef => ({ ...d, ...over });
	const twin = $derived(draft ? marks.list.find((d) => d.key !== draft!.key && d.show && d.glyph === draft!.glyph && d.color === draft!.color && d.frame === draft!.frame) : undefined);

	function open(d: MarkDef) {
		editing = d;
		draft = { ...d };
		tab = isIcon(d.glyph) ? 'icon' : isText(d.glyph) ? 'text' : 'pic';
		typed = isIcon(d.glyph) ? '' : d.glyph;
		error = null;
	}
	function type(v: string) {
		typed = v;
		const g = cleanGlyph(v);
		if (g && draft) draft.glyph = g;
	}
	function pick(g: string) {
		if (!draft) return;
		draft.glyph = g;
		typed = isIcon(g) ? '' : g;
	}
	async function put(body: Record<string, unknown>) {
		const r = await fetch('/api/marks', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
		if (!r.ok) {
			error = tl((await r.json().catch(() => ({}))).message) || tx('Не получилось', 'It did not work');
			return false;
		}
		await loadMarks(true);
		return true;
	}
	async function save() {
		if (!draft) return;
		const { type, id, glyph, color, frame, fill, label, show } = draft;
		if (await put({ type, id, glyph, color, frame, fill, label, show })) {
			showToast(tx('Значок сохранён', 'Mark saved'));
			editing = draft = null;
		}
	}
	async function reset() {
		if (!draft) return;
		if (await put({ type: draft.type, id: draft.id, reset: true })) editing = draft = null;
	}

	onMount(async () => {
		await loadMarks(true);
		const k = page.url.searchParams.get('edit');
		const d = k ? marks.defs[k] : null;
		if (d) open(d);
	});
</script>

<svelte:head><title>{tx('Значки', 'Marks')} · {tx('Журнал гипотез', 'Hypothesis journal')}</title></svelte:head>

<TopBar title={tx('Значки', 'Marks')} help="app.marks" back={{ href: '/more', label: tx('Ещё', 'More') }} />

<section class="card">
	<h2>{tx('Как читать', 'How to read')}</h2>
	{#if marks.list.length}
		{@const p = marks.list.find((d) => d.type === 'portfolio') ?? marks.list[0]}
		{@const g = marks.list.find((d) => d.type === 'group') ?? marks.defs['system:1']}
		<ul class="read">
			<li><Mark def={sample(p, { frame: 'circle' })} state={{ k: p.key, s: 'hold' }} quiet /> {tx('круг — портфель: бумага в нём есть', 'a circle — a portfolio: it holds the security')}</li>
			{#if marks.list.find((d) => d.type === 'strategy')}{@const st = marks.list.find((d) => d.type === 'strategy')!}<li><Mark def={sample(st, { frame: 'diamond' })} quiet /> {tx('ромб — стратегия, для которой куплены акции', 'a diamond — the strategy the shares were bought for')}</li>{/if}
			<li><Mark def={sample(p, { frame: 'circle' })} state={{ k: p.key, s: 'plan_buy' }} quiet /> {tx('пунктир — только план: «хочу купить»', 'dashed — only a plan: «want to buy»')}</li>
			<li><Mark def={sample(p, { frame: 'circle' })} state={{ k: p.key, s: 'plan_sell' }} quiet /> {tx('красная точка — есть, но «хочу продать»', 'a red dot — held, but «want to sell»')}</li>
			{#if g}<li><Mark def={sample(g, { frame: 'square' })} state={{ k: g.key, s: 'open' }} quiet /> {tx('квадрат — открытая гипотеза по бумаге, значок её группы', 'a square — an open hypothesis on the security, its group\'s mark')}</li>{/if}
		</ul>
	{/if}
	<p class="muted small">{tx('В любом списке нажмите значок (на компьютере — наведите мышку): он назовёт себя. Форма и рамка — по умолчанию; их можно сменить, но круг для портфелей и квадрат для гипотез читаются быстрее всего.', 'In any list tap a mark (on a computer — hover): it names itself. The shape and frame are defaults; they can be changed, but a circle for portfolios and a square for hypotheses read the fastest.')}</p>
</section>

{#each SECTIONS as s (s.type)}
	{@const rows = marks.list.filter((d) => d.type === s.type)}
	{#if rows.length}
		<h2 class="sec">{tx(s.ru, s.en)}</h2>
		<ul class="menu">
			{#each rows as d (d.key)}
				<li>
					<button onclick={() => open(d)}>
						<Mark def={d} size={28} quiet />
						<span class="who"><b>{tl(d.name)}</b>{#if d.label}<span class="muted small">{d.label}</span>{/if}</span>
						{#if !d.show}<span class="tag">{tx('в списках скрыт', 'hidden in lists')}</span>{/if}
						<ChevronRight size={18} />
					</button>
				</li>
			{/each}
		</ul>
	{/if}
{/each}

{#if editing && draft}
	{@const d = draft}
	<Sheet title={tl(editing.name)} onclose={() => (editing = draft = null)}>
		<div class="preview">
			<Mark def={d} size={44} quiet />
			<span class="states">
				<Mark def={d} state={{ k: d.key, s: d.type === 'portfolio' ? 'hold' : 'open' }} quiet />
				{#if d.type === 'portfolio'}<Mark def={d} state={{ k: d.key, s: 'plan_buy' }} quiet /><Mark def={d} state={{ k: d.key, s: 'plan_sell' }} quiet />{/if}
				<span class="muted small">{tx('так в списках', 'as in lists')}</span>
			</span>
		</div>
		{#if twin}<p class="warn">{tx('Такой же значок уже у', 'The same mark already belongs to')} «{tl(twin.name)}» — {tx('их не отличить с первого взгляда.', 'a glance will not tell them apart.')}</p>{/if}

		<div class="seg" role="tablist">
			{#each [['text', tx('Буквы', 'Letters')], ['icon', tx('Значки', 'Icons')], ['pic', tx('Картинки', 'Pictures')]] as [k, t] (k)}
				<button role="tab" aria-selected={tab === k} class:on={tab === k} onclick={() => (tab = k as typeof tab)}>{t}</button>
			{/each}
		</div>
		{#if tab === 'text'}
			<input class="in" maxlength="6" placeholder={tx('До трёх букв или цифр', 'Up to three letters or digits')} value={typed} oninput={(e) => type(e.currentTarget.value)} aria-label={tx('Буквы значка', 'The mark\'s letters')} />
			{#each TEXT_BANK as b (b.ru)}
				<p class="muted small cap">{tx(b.ru, b.en)}</p>
				<div class="grid text">{#each b.items as g (g)}<button class:on={d.glyph === g} onclick={() => pick(g)}>{g}</button>{/each}</div>
			{/each}
		{:else if tab === 'icon' && d.type === 'strategy'}
			<!-- a strategy takes its sign from its own bank, by what the strategy is -->
			{#each STRATEGY_ICONS as b (b.ru)}
				<p class="muted small cap">{tx(b.ru, b.en)}</p>
				<div class="grid icons own">
					{#each b.items as name (name)}
						{@const Icon = MARK_ICONS[name]}
						<button class:on={d.glyph === `i:${name}`} onclick={() => pick(`i:${name}`)} aria-label={name} title={name}><Icon size={20} /></button>
					{/each}
				</div>
			{/each}
		{:else if tab === 'icon'}
			<div class="grid icons">
				{#each Object.entries(MARK_ICONS).filter(([name]) => !STRATEGY_ONLY.has(name)) as [name, Icon] (name)}
					<button class:on={d.glyph === `i:${name}`} onclick={() => pick(`i:${name}`)} aria-label={name} title={name}><Icon size={20} /></button>
				{/each}
			</div>
		{:else}
			<input class="in" maxlength="16" placeholder={tx('Любой эмодзи с клавиатуры', 'Any emoji from the keyboard')} value={typed} oninput={(e) => type(e.currentTarget.value)} aria-label={tx('Эмодзи значка', 'The mark\'s emoji')} />
			{#each EMOJI_BANK as b (b.ru)}
				<p class="muted small cap">{tx(b.ru, b.en)}</p>
				<div class="grid pics">{#each b.items as g (g)}<button class:on={d.glyph === g} onclick={() => pick(g)}>{g}</button>{/each}</div>
			{/each}
		{/if}

		<p class="muted small cap">{tx('Цвет', 'Colour')}</p>
		<div class="colors">
			{#each Object.entries(COLORS) as [k, c] (k)}
				<button class:on={d.color === k} style:--c={c.hex} onclick={() => (d.color = k)} aria-label={tx(c.ru, c.en)} aria-pressed={d.color === k} title={tx(c.ru, c.en)}></button>
			{/each}
		</div>
		<p class="muted small cap">{tx('Рамка', 'Frame')}</p>
		<div class="seg">
			{#each FRAMES as f (f)}<button class:on={d.frame === f} aria-pressed={d.frame === f} onclick={() => (d.frame = f)}>{tx(...FRAME[f])}</button>{/each}
		</div>
		{#if d.frame !== 'none'}
			<div class="seg two">
				{#each FILLS as f (f)}<button class:on={d.fill === f} aria-pressed={d.fill === f} onclick={() => (d.fill = f)}>{tx(...FILL[f])}</button>{/each}
			</div>
		{/if}

		<label class="muted small cap" for="mlabel">{tx('Что он значит — своими словами', 'What it means — in your words')}</label>
		<input id="mlabel" class="in" maxlength="200" placeholder={tx('Например: долгосрок у Excellence', 'E.g. the long-term account')} bind:value={d.label} />
		<label class="check"><input type="checkbox" bind:checked={d.show} /> {tx('Показывать рядом с бумагами в списках', 'Show next to securities in lists')}</label>

		{#if error}<p class="err">{error}</p>{/if}
		<button class="primary" onclick={save}>{tx('Сохранить', 'Save')}</button>
		{#if !editing.auto || editing.label}<button class="plain" onclick={reset}>{tx('Вернуть значок по умолчанию', 'Back to the default mark')}</button>{/if}
	</Sheet>
{/if}

<style>
	.card {
		margin-bottom: var(--s4);
		padding: var(--s3) var(--s4);
		border-radius: var(--r2);
		background: var(--surface);
	}
	h2 {
		margin: 0 0 var(--s2);
		font-size: var(--fs-m);
	}
	.sec {
		margin: var(--s4) var(--s2) var(--s2);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.read {
		list-style: none;
		margin: 0 0 var(--s2);
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		font-size: var(--fs-s);
	}
	.menu {
		list-style: none;
		margin: 0;
		padding: 0;
		border-radius: var(--r2);
		background: var(--surface);
		overflow: hidden;
	}
	.menu li + li {
		border-top: 1px solid var(--line);
	}
	.menu button {
		width: 100%;
		display: flex;
		align-items: center;
		gap: var(--s3);
		min-height: 52px;
		padding: var(--s2) var(--s3) var(--s2) var(--s4);
		border: none;
		background: none;
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}
	.who {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.tag {
		flex: none;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.muted {
		color: var(--muted);
	}
	.small {
		font-size: var(--fs-xs);
	}
	.cap {
		display: block;
		margin: var(--s3) 0 var(--s1, 4px);
	}
	.preview {
		display: flex;
		align-items: center;
		gap: var(--s4);
		margin-bottom: var(--s3);
	}
	.states {
		display: flex;
		align-items: center;
		gap: var(--s2);
	}
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: 2px;
		padding: 2px;
		margin-bottom: var(--s2);
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.seg button {
		min-height: 36px;
		border: none;
		border-radius: 10px;
		background: none;
		color: var(--text);
		cursor: pointer;
	}
	.seg button.on {
		background: var(--surface);
		font-weight: 600;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
	}
	.in {
		box-sizing: border-box;
		width: 100%;
		min-height: 44px;
		padding: var(--s2) var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
		gap: 4px;
	}
	.grid.icons {
		max-height: 220px;
		overflow-y: auto;
	}
	.grid.icons.own {
		max-height: none;
	}
	.grid button {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 40px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: var(--surface-2);
		color: var(--text);
		font-size: var(--fs-m);
		cursor: pointer;
	}
	.grid.text button {
		font-size: var(--fs-s);
		font-weight: 600;
	}
	.grid button.on {
		border-color: var(--accent);
		background: var(--surface);
	}
	.colors {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	.colors button {
		width: 32px;
		height: 32px;
		border: 2px solid transparent;
		border-radius: 50%;
		background: var(--c);
		background-clip: padding-box;
		cursor: pointer;
	}
	.colors button.on {
		border-color: var(--text);
		box-shadow: inset 0 0 0 2px var(--surface);
	}
	.check {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin: var(--s3) 0;
		font-size: var(--fs-s);
	}
	.warn {
		padding: var(--s2) var(--s3);
		border-radius: var(--r2);
		background: var(--warn-bg);
		color: var(--warn-text);
		font-size: var(--fs-s);
	}
	.err {
		color: var(--down);
		font-size: var(--fs-s);
	}
	.primary {
		width: 100%;
		min-height: 48px;
		border: none;
		border-radius: var(--r2);
		background: var(--accent);
		color: var(--accent-text);
		font-weight: 600;
		cursor: pointer;
	}
	.plain {
		width: 100%;
		min-height: 44px;
		margin-top: var(--s2);
		border: none;
		background: none;
		color: var(--link);
		cursor: pointer;
	}
</style>
