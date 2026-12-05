<script lang="ts">
	import { loc, tl, tx } from '#lib/i18n.js';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import ArrowDownRight from '@lucide/svelte/icons/arrow-down-right';
	import X from '@lucide/svelte/icons/x';
	import TopBar from '#lib/TopBar.svelte';
	import HelpIcon from '#lib/HelpIcon.svelte';
	import TickerSearch, { type Security } from '#lib/TickerSearch.svelte';
	import { showToast } from '#lib/toast.svelte.js';
	import Fold from '#lib/Fold.svelte';
	import { HORIZONS, SIGNAL_TYPES, autoInvalidation, autoThesis, horizonFor, israelDate, normalizeUrl, validate, withDefaults, type Errors, type HypothesisInput } from '#lib/hypothesis.js';

	/**
	 * Spec sections 2, 13 and 17 — a new hypothesis in under a minute from the phone: the link picks the source,
	 * the author is suggested, the term is 3 months unless the article names one, the mode is simulation.
	 * /new?url=… comes from the iPhone shortcut «В журнал гипотез» with the link filled in.
	 *
	 * 4.12.2026 (owner: «открывая гипотезу, я в лучшем случае заполняю своё личное мнение, но на странице такое
	 * количество разделов и кнопок, что теряется всё желание добавлять»): the screen shows the least a hypothesis
	 * needs — the security, an opinion (optional), the direction, the group — and «Сохранить». Everything else is
	 * filled in by itself and folded by theme, one line each with what it holds: the source (the article, the paper,
	 * the author, the kind of signal — all in one place), the term, «я неправ, если…», confidence and money, tags.
	 */
	interface Source {
		id: number;
		name: string;
		domain: string | null;
		kind: string;
	}

	let sources = $state<Source[]>([]);
	let authors = $state<string[]>([]);

	let url = $state('');
	let sourceId = $state<number | null>(null);
	let sourceAuto = $state(false);
	let articleId = $state<number | null>(null);
	let articleTitle = $state('');
	let author = $state('');
	let security = $state<Security | null>(null);
	// what is not chosen is an opinion that the security will rise: the commonest hypothesis, one tap from any other
	let signalType = $state<string | null>('opinion');
	let direction = $state<'long' | 'short' | null>('long');
	let directionSource = $state<'article' | 'mine'>('article');
	let horizon = $state<string>('none');
	let horizonDate = $state('');
	let thesis = $state('');
	/** T-032 Д-39: the diary entry this hypothesis is made from — linked both ways once saved */
	let entryId = $state<number | null>(null);
	let invalidation = $state('');
	let confidencePct = $state('');
	let mode = $state<'sim' | 'real'>('sim');
	let targetPrice = $state('');
	let amount = $state('');
	// 30.11.2026: a hypothesis can go straight into a group; the choice stays for «add another»
	let groups = $state<{ id: number; name: string; n?: number; startDate?: string | null; endDate?: string | null }[]>([]);
	/**
	 * 3.12.2026: the group is chosen before the term, because a group with a period gives the term («группа гипотез
	 * на следующий год — определить её начало и конец; тогда группа повлияет на каждую гипотезу внутри неё»). A new
	 * group is made right here, with its period; it is saved with the first hypothesis, not before.
	 */
	let groupChoice = $state<number | 'new' | null>(null);
	let gName = $state('');
	let gStart = $state('');
	let gEnd = $state('');
	const groupId = $derived(typeof groupChoice === 'number' ? groupChoice : null);
	const period = $derived.by(() => {
		if (groupChoice === 'new') return gStart && gEnd ? { start: gStart, end: gEnd } : null;
		const g = groups.find((x) => x.id === groupChoice);
		return g?.startDate && g.endDate ? { start: g.startDate, end: g.endDate } : null;
	});
	const groupError = $derived.by(() => {
		if (groupChoice !== 'new') return '';
		if (!gName.trim()) return tx('Назови группу', 'Name the group');
		if (!gStart !== !gEnd) return tx('Срок группы — два дня: начало и конец', 'A group\'s period is two days: the start and the end');
		if (gStart && gEnd && gEnd <= gStart) return tx('Конец группы — позже её начала', 'The group ends after it starts');
		if (gEnd && gEnd <= today) return tx('Конец группы — позже сегодняшнего дня', 'The group ends after today');
		return '';
	});
	let tags = $state('');
	/** the source's fold opens by itself where the form came with a link or with a group's words: there is something to look at */
	let showSource = $state(false);
	/** spec section 14 question: a security the price provider does not know — warn when it is chosen */
	let noPrices = $state(false);

	/**
	 * Owner 3.12.2026: «выбрать несколько акций и сразу все вставить в группу гипотез — не по одной вставлять данные,
	 * а один раз и для всех». Opened with `?securities=1,2,3` the form is filled once: the source, the thesis, the
	 * direction and the term are the same for all, and each security gets a hypothesis of its own. `?gname=` names
	 * the group they go into (a list of the picked gives its name).
	 */
	let bulk = $state(false);
	let many = $state<Security[]>([]);
	function addMany(sec: Security) {
		if (!many.some((x) => x.id === sec.id)) many = [...many, sec];
	}
	const byId = async (id: number) => ((await fetch(`/api/securities?id=${id}`).then((r) => r.json()).catch(() => null))?.items?.[0] as Security | undefined) ?? null;
	async function choose(s: Security) {
		security = s;
		noPrices = false;
		// «проверьте отмеченные поля» was about the security not chosen
		formError = undefined;
		const r = await fetch(`/api/securities/${s.id}`).then((r) => r.json()).catch(() => null);
		if (security?.id === s.id) noPrices = r?.priceStatus === 'none';
	}

	let newSource = $state<string | null>(null);
	let metaLoading = $state(false);
	let saving = $state(false);
	let submitted = $state(false);
	let serverErrors = $state<Errors>({});
	let formError = $state<string | undefined>();

	const today = israelDate();
	// T-007: an own idea has no article — no «из статьи» for the direction and the term
	const own = $derived(sources.find((x) => x.id === sourceId)?.kind === 'own');
	const input = $derived<HypothesisInput>({
		url,
		sourceId,
		articleId,
		articleTitle,
		author,
		securityId: bulk ? (many[0]?.id ?? null) : (security?.id ?? null),
		signalType,
		direction,
		directionSource: signalType === 'news' || own ? 'mine' : directionSource,
		thesis,
		confidencePct,
		invalidation,
		mode,
		// a group with a period gives the term
		horizon: period ? 'date' : horizon,
		horizonDate: period ? period.end : horizonDate,
		targetPrice: bulk ? '' : targetPrice,
		amount: mode === 'real' ? amount : '',
		tags,
		groupId
	});
	// only the security must be chosen: what is left empty is filled in — the same way the server does it
	const ownId = $derived(sources.find((x) => x.kind === 'own')?.id ?? null);
	const symbol = $derived(bulk ? null : (security?.symbol ?? null));
	const checked = $derived(withDefaults(input, { ownSourceId: ownId, symbol: symbol ?? (bulk ? (many[0]?.symbol ?? null) : null) }));
	// section 13: errors show at the field while typing, not only after «Сохранить»
	const errors = $derived<Errors>({ ...validate(checked, today, !submitted), ...serverErrors });
	// what each folded part holds, in a line
	const autoT = $derived(symbol ? autoThesis(symbol, direction) : null);
	const autoI = $derived(symbol ? autoInvalidation(symbol, direction) : null);
	const sourceSummary = $derived(
		own || !sourceId
			? tx('своя идея', 'my own idea')
			: [tl(sources.find((x) => x.id === sourceId)?.name ?? ''), author.trim(), tl(SIGNAL_TYPES.find((t) => t.id === (signalType ?? 'opinion'))?.label ?? '').toLowerCase()].filter(Boolean).join(' · ')
	);
	const termSummary = $derived.by(() => {
		if (period) return `${tx('по группе', 'by the group')}: ${period.start > today ? day(period.start) : tx('сегодня', 'today')} → ${day(period.end)}`;
		if (horizon === 'date') return horizonDate ? `${tx('до', 'until')} ${day(horizonDate)}` : tx('дата не выбрана', 'no date chosen');
		const h = HORIZONS.find((x) => x.id === horizon) ?? HORIZONS[0];
		return `${h.id === 'none' ? tx('по умолчанию: 3 мес', 'the default: 3 months') : tl(h.label)} · ${tx('до', 'until')} ${day(horizonFor(horizon, null, today).horizonDate)}`;
	});
	const wrongSummary = $derived(invalidation.trim() || (autoI ? `${tx('само', 'by itself')}: «${autoI}»` : tx('заполнится само', 'filled in by itself')));
	const moneySummary = $derived([mode === 'sim' ? tx('симуляция', 'simulation') : tx('реальные деньги', 'real money'), mode === 'real' && amount.trim() ? `${amount.trim()}${security ? ` ${security.currency}` : ''}` : '', confidencePct.trim() ? `${tx('уверенность', 'confidence')} ${confidencePct.trim()}%` : ''].filter(Boolean).join(' · '));
	const unit = $derived(security ? (security.priceUnit === 'ILA' ? tx('агорот', 'agorot') : security.currency) : '');

	onMount(async () => {
		const r = await fetch('/api/sources').then((r) => r.json()).catch(() => ({ items: [] }));
		sources = r.items;
		// no source chosen is the owner's own idea
		if (sourceId === null) sourceId = sources.find((x) => x.kind === 'own')?.id ?? null;
		const gname = (page.url.searchParams.get('gname') ?? '').trim().slice(0, 80);
		const loaded = fetch('/api/hypothesis-groups').then(async (g) => g.ok && (groups = (await g.json()).items)).catch(() => {});
		const ids = [...new Set((page.url.searchParams.get('securities') ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 50);
		if (ids.length) {
			bulk = true;
			many = (await Promise.all(ids.map(byId))).filter((x): x is Security => !!x);
		}
		if (gname) {
			await loaded;
			const have = groups.find((g) => g.name.toLocaleLowerCase() === gname.toLocaleLowerCase());
			// a group of that name is taken; a new one is made with the first hypothesis saved, not before
			if (have) groupChoice = have.id;
			else ((groupChoice = 'new'), (gName = gname));
		}
		// «В гипотезы» from a security's menu: ?group=<id> — into that group, with the words of its latest hypothesis;
		// ?gnew=1 — into a new group made here
		const gid = Number(page.url.searchParams.get('group'));
		if (page.url.searchParams.get('gnew')) groupChoice = 'new';
		else if (gid) {
			await loaded;
			if (groups.some((g) => g.id === gid)) ((groupChoice = gid), await useTemplate(gid));
		}
		// T-022: «Записать гипотезу» from a news item — the security and the type «Новость» come chosen
		const secId = Number(page.url.searchParams.get('security'));
		if (secId) {
			const hit = await fetch(`/api/securities?id=${secId}`).then((r) => r.json()).catch(() => null);
			if (hit?.items?.[0]) void choose(hit.items[0]);
		}
		if (page.url.searchParams.get('signal') === 'news') setSignal('news');
		// T-032 Д-39: a hypothesis from a diary entry — the source «Собственная идея» (the source «Я»), its words, its security
		const fromEntry = Number(page.url.searchParams.get('entry'));
		if (fromEntry) {
			const e = await fetch(`/api/journal/${fromEntry}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
			if (e) {
				entryId = e.id;
				const own = sources.find((x) => x.kind === 'own');
				if (own) pickSource(own.id);
				thesis = e.text.slice(0, 1000);
				if (e.securityId) {
					const hit = await fetch(`/api/securities?id=${e.securityId}`).then((r) => r.json()).catch(() => null);
					if (hit?.items?.[0]) void choose(hit.items[0]);
				}
			}
		}
		const fromShare = page.url.searchParams.get('url') ?? page.url.searchParams.get('text');
		if (fromShare) {
			url = extractUrl(fromShare) ?? fromShare;
			showSource = true;
			await lookup();
		}
		loadAuthors();
	});

	/** Shortcuts sometimes pass «Title https://…» — take the link out of the text. */
	function extractUrl(s: string) {
		return /https?:\/\/\S+/i.exec(s)?.[0] ?? null;
	}

	let lookupSeq = 0;
	async function lookup() {
		const link = normalizeUrl(extractUrl(url) ?? url);
		if (!link) return;
		const my = ++lookupSeq;
		metaLoading = true;
		try {
			const m = await fetch(`/api/article-meta?url=${encodeURIComponent(link)}`).then((r) => r.json());
			if (my !== lookupSeq) return;
			if (m.source) {
				sourceId = m.source.id;
				sourceAuto = true;
				loadAuthors();
			}
			if (m.article) {
				articleId = m.article.id;
				if (m.article.author && !author) author = m.article.author;
			}
			if (m.title && !articleTitle) articleTitle = m.title;
		} catch {
			/* offline: fill by hand */
		} finally {
			if (my === lookupSeq) metaLoading = false;
		}
	}

	async function loadAuthors() {
		const r = await fetch(`/api/authors${sourceId ? `?sourceId=${sourceId}` : ''}`).then((r) => r.json()).catch(() => ({ items: [] }));
		authors = r.items;
	}

	function pickSource(id: number) {
		sourceId = id;
		sourceAuto = false;
		articleId = null;
		delete serverErrors.sourceId;
		loadAuthors();
	}

	async function addSource() {
		const name = newSource?.trim();
		if (!name) return;
		const r = await fetch('/api/sources', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ name, domain: normalizeUrl(url) ? new URL(normalizeUrl(url)!).hostname : null })
		});
		if (!r.ok) return (formError = (await r.json().catch(() => ({}))).message ?? tx('Источник не добавился', 'The source was not added'));
		const s = await r.json();
		if (!sources.some((x) => x.id === s.id)) sources = [...sources, s];
		newSource = null;
		pickSource(s.id);
	}

	// T-007: for a recommendation, a target or an opinion from an outside source the direction is «из статьи»
	// by default; «моё толкование» stays a deliberate choice
	/**
	 * 4.12.2026: «быстро добавлять акцию в группу гипотез» — the form starts from what the group's latest hypothesis
	 * said (the source and its article, the kind of signal, the direction, the thesis, «я неправ, если…»). It is a
	 * start, not a copy: the words are checked against this security before saving.
	 */
	let template = $state<{ symbol: string; group: string } | null>(null);
	async function useTemplate(id: number) {
		const g = await fetch(`/api/hypothesis-groups/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
		const t = g?.template;
		if (!t) return;
		if (sources.some((x) => x.id === t.sourceId)) pickSource(t.sourceId);
		url = t.url ?? '';
		articleTitle = t.articleTitle ?? '';
		author = t.author ?? '';
		signalType = t.signalType;
		direction = t.direction;
		directionSource = t.directionSource;
		thesis = t.thesis;
		invalidation = t.invalidation;
		mode = t.mode === 'real' ? 'real' : 'sim';
		tags = t.tags ?? '';
		showSource = true;
		template = { symbol: t.symbol, group: g.name };
	}
	function clearTemplate() {
		url = articleTitle = author = thesis = invalidation = tags = '';
		signalType = 'opinion';
		direction = 'long';
		directionSource = 'article';
		sourceId = ownId;
		template = null;
	}
	function setSignal(t: string) {
		signalType = t;
		directionSource = t === 'news' ? 'mine' : 'article';
	}

	async function save(again: boolean) {
		submitted = true;
		serverErrors = {};
		formError = undefined;
		if (Object.keys(validate(checked, today)).length || groupError) {
			formError = tx('Проверьте отмеченные поля', 'Check the marked fields');
			document.querySelector('.err')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
			return;
		}
		saving = true;
		try {
			const fresh = groupChoice === 'new' ? { name: gName.trim(), startDate: gStart, endDate: gEnd } : null;
			if (bulk) {
				// once for all: the server makes the group and a hypothesis for each security, all or none
				const r = await fetch('/api/hypotheses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, securityIds: many.map((x) => x.id), ...(fresh ? { newGroup: fresh } : {}) }) });
				const j = await r.json().catch(() => ({}));
				if (!r.ok) {
					serverErrors = j.errors ?? {};
					formError = tl(j.message) || tx('Не сохранилось', 'Not saved');
					return;
				}
				showToast(tx(`Записано гипотез: ${j.items.length}`, `Hypotheses recorded: ${j.items.length}`));
				void goto('/');
				return;
			}
			if (fresh) {
				const g = await fetch('/api/hypothesis-groups', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(fresh) });
				const made = await g.json().catch(() => ({}));
				if (!g.ok) {
					formError = tl(made.message) || tx('Группа не создалась', 'The group was not made');
					return;
				}
				groups = [...groups, { id: made.id, name: fresh.name, startDate: fresh.startDate || null, endDate: fresh.endDate || null }];
				groupChoice = made.id;
			}
			const r = await fetch('/api/hypotheses', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(input)
			});
			const j = await r.json().catch(() => ({}));
			if (!r.ok) {
				serverErrors = j.errors ?? {};
				formError = tl(j.message) || tx('Не сохранилось', 'Not saved');
				return;
			}
			if (entryId) await fetch(`/api/journal/${entryId}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'link', type: 'hypothesis', id: j.id }) }).catch(() => null);
			showToast(`${tx('Записано', 'Recorded')}: ${j.symbol} ${j.direction === 'long' ? '▲' : '▼'} ${tx('до', 'until')} ${new Date(j.horizonDate).toLocaleDateString(loc())}`);
			if (again) {
				// same article: keep the link, source, author and title; the next ticker
				articleId = j.articleId;
				security = null;
				noPrices = false;
				signalType = 'opinion';
				direction = 'long';
				directionSource = 'article';
				horizon = 'none';
				horizonDate = '';
				thesis = '';
				invalidation = '';
				confidencePct = '';
				targetPrice = '';
				amount = '';
				submitted = false;
				window.scrollTo({ top: 0, behavior: 'smooth' });
			} else {
				goto(`/?open=${j.id}`);
			}
		} catch {
			formError = tx('Нет связи с сервером — попробуйте ещё раз', 'No connection to the server — try again');
		} finally {
			saving = false;
		}
	}

	const sourceName = $derived(sources.find((s) => s.id === sourceId)?.name);
	// «1 янв. 2027» — without the «г.» the Russian locale adds: it stands inside sentences
	const day = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\s?г\.$/, '');
</script>

<svelte:head><title>{tx('Новая гипотеза', 'New hypothesis')} · {tx('Журнал гипотез', 'Hypothesis journal')}</title></svelte:head>

<TopBar title={tx('Новая гипотеза', 'New hypothesis')} back={{ href: '/', label: tx('Гипотезы', 'Hypotheses') }} />

{#if template}
	<p class="queue">
		<span>{tx(`Поля взяты из последней гипотезы группы «${template.group}» (${template.symbol}). Проверь тезис и «я неправ, если…»: они должны быть верны и для этой бумаги.`, `The fields come from the latest hypothesis of the group «${template.group}» (${template.symbol}). Check the thesis and «I am wrong if…»: they have to hold for this security too.`)}</span>
		<button type="button" onclick={clearTemplate}>{tx('Очистить', 'Clear')}</button>
	</p>
{/if}
{#if bulk}
	<p class="queue">{tx('Одна форма для нескольких бумаг: источник, тезис, направление и срок вписываются один раз. У каждой бумаги будет своя гипотеза и свой результат.', 'One form for several securities: the source, the thesis, the direction and the term are typed once. Each security gets a hypothesis and a result of its own.')}</p>
{/if}
<form
	novalidate
	onsubmit={(e) => {
		e.preventDefault();
		save(false);
	}}
>
	<!-- the least a hypothesis needs: the security, an opinion if there is one, the direction, the group -->
	<section class="group">
		{#if bulk}
			<div class="lbl-row"><span class="lbl">{tx('Бумаги', 'Securities')} · {many.length}</span></div>
			<ul class="many">
				{#each many as m (m.id)}
					<li><b>{m.symbol}</b><span class="hint">{m.nameEn}</span><button type="button" class="icon" aria-label="{tx('Убрать', 'Remove')} {m.symbol}" onclick={() => (many = many.filter((x) => x.id !== m.id))}><X size={16} /></button></li>
				{/each}
			</ul>
			<TickerSearch label={tx('Добавить бумагу', 'Add a security')} noIndex multi onselect={addMany} />
			<p class="hint">{tx('Бенчмарк у каждой свой: S&P 500 для бумаг США, ТА-125 для TASE.', 'Each has its own benchmark: S&P 500 for US securities, TA-125 for TASE.')}</p>
		{:else if security}
			<div class="lbl-row"><span class="lbl">{tx('Бумага', 'Security')}</span></div>
			<div class="chosen">
				<div>
					<b>{security.symbol}</b> — {security.nameEn}
					<div class="hint">{security.exchangeName} · {unit} · {tx('бенчмарк', 'benchmark')} {security.exchangeCode === 'TASE' ? tx('ТА-125', 'TA-125') : 'S&P 500'}</div>
				</div>
				<button type="button" class="icon" aria-label={tx('Выбрать другую бумагу', 'Choose another security')} onclick={() => (security = null)}><X size={20} /></button>
			</div>
		{:else}
			<TickerSearch label={tx('Бумага', 'Security')} noIndex onselect={choose} />
		{/if}
		{#if errors.securityId}<p class="err">{tl(errors.securityId)}</p>{/if}
		{#if security && noPrices}
			<p class="warn-box" role="alert">
				{tx('У поставщика цен нет этой бумаги: гипотеза запишется, но цена входа и результат не появятся. Если есть такая же бумага на другой бирже — лучше выбрать её.', 'The price provider does not have this security: the hypothesis is saved, but no entry price or result will appear. If the same security trades on another exchange — better choose that.')}
			</p>
		{/if}

		<label class="lbl" for="thesis">{own ? tx('Моё мнение', 'My opinion') : tx('Тезис — что утверждает источник', 'Thesis — what the source claims')} <span class="hint">{tx('необязательно', 'optional')}</span></label>
		<textarea id="thesis" rows="2" maxlength="300" placeholder={bulk ? tx('Одной фразой. Пусто — у каждой бумаги запишется своё: «… обгонит свой бенчмарк за срок»', 'In one sentence. Empty — each security gets its own: «… will beat its benchmark over the term»') : autoT ? tx(`Пусто — запишется: «${autoT}»`, 'In one sentence. Empty — the default one is written') : tx('Одной фразой — почему', 'In one sentence — why')} bind:value={thesis}></textarea>
		{#if errors.thesis}<p class="err">{tl(errors.thesis)}</p>{/if}

		<div class="seg" role="radiogroup" aria-label={tx('Направление', 'Direction')}>
			<button type="button" role="radio" aria-checked={direction === 'long'} class:on={direction === 'long'} onclick={() => (direction = 'long')}
				><ArrowUpRight size={18} /> {tx('Рост', 'Up')}</button
			>
			<button type="button" role="radio" aria-checked={direction === 'short'} class:on={direction === 'short'} onclick={() => (direction = 'short')}
				><ArrowDownRight size={18} /> {tx('Падение', 'Down')}</button
			>
		</div>
		{#if errors.direction}<p class="err">{tl(errors.direction)}</p>{/if}

		<!-- the group: one tap -->
		<div class="lbl-row">
			<span class="lbl">{tx('Группа', 'Group')}</span>
			<HelpIcon topicKey="groups.period" label={tx('группа и её срок', 'a group and its period')} />
		</div>
		<div class="chips row" role="radiogroup" aria-label={tx('Группа', 'Group')}>
			<button type="button" role="radio" aria-checked={groupChoice === null} class:on={groupChoice === null} onclick={() => (groupChoice = null)}>{tx('без группы', 'no group')}</button>
			{#each groups as g (g.id)}
				<button type="button" role="radio" aria-checked={groupChoice === g.id} class:on={groupChoice === g.id} title={g.startDate && g.endDate ? `${day(g.startDate)} – ${day(g.endDate)}` : undefined} onclick={() => (groupChoice = g.id)}>{g.name}</button>
			{/each}
			<button type="button" role="radio" aria-checked={groupChoice === 'new'} class="add" class:on={groupChoice === 'new'} onclick={() => (groupChoice = 'new')}>+ {tx('новая', 'new')}</button>
		</div>
		{#if typeof groupChoice === 'number' && !template && (groups.find((g) => g.id === groupChoice)?.n ?? 0) > 0}
			<button type="button" class="link" onclick={() => useTemplate(groupChoice as number)}>{tx('Заполнить как в последней гипотезе этой группы', 'Fill in as in this group\'s latest hypothesis')}</button>
		{/if}
		{#if groupChoice === 'new'}
			<div class="gnew">
				<!-- svelte-ignore a11y_autofocus -->
				<input aria-label={tx('Название группы', 'The group\'s name')} maxlength="80" autofocus placeholder={tx('Название: «На 2027 год»', 'Name: «For 2027»')} bind:value={gName} />
				<div class="dates">
					<label>{tx('Начало', 'Start')}<input type="date" bind:value={gStart} /></label>
					<label>{tx('Конец', 'End')}<input type="date" min={today} bind:value={gEnd} /></label>
				</div>
				<p class="hint">{tx('Срок необязателен. Если он задан, каждая гипотеза группы входит по первой цене со дня начала и заканчивается в день конца. После первой гипотезы срок группы не меняется.', 'The period is optional. When set, every hypothesis of the group enters at the first price from the start day and ends on the end day. After the first hypothesis the group\'s period does not change.')}</p>
				{#if submitted && groupError}<p class="err">{groupError}</p>{/if}
			</div>
		{/if}
	</section>

	<!-- everything else is filled in by itself: one line each, by theme; opened only to change it -->
	<div class="folds">
	<p class="auto">{tx('Заполнено само — открой, чтобы изменить', 'Filled in by itself — open to change')} <HelpIcon topicKey="hypothesis.new" label={tx('новая гипотеза', 'a new hypothesis')} /></p>

	<!-- the source: the article, the paper, the author, what kind of signal it is — all in one place -->
	<Fold compact key="new-source" title={tx('Источник', 'Source')} summary={sourceSummary} open={false} force={showSource || (submitted && !!(errors.url || errors.sourceId || errors.signalType || errors.targetPrice))}>
		<label class="lbl" for="url">{tx('Ссылка на статью', 'Article link')}</label>
		<input
			id="url"
			type="url"
			inputmode="url"
			autocomplete="off"
			autocapitalize="off"
			placeholder={tx('https://…  (пусто — своя идея)', 'https://…  (empty — own idea)')}
			bind:value={url}
			onchange={lookup}
			onpaste={() => setTimeout(lookup, 0)}
		/>
		{#if errors.url}<p class="err">{tl(errors.url)}</p>{/if}
		{#if metaLoading}<p class="hint">{tx('Ищу источник и заголовок…', 'Looking for the source and title…')}</p>{/if}
		{#if url && (articleTitle || !metaLoading)}
			<input class="title-in" aria-label={tx('Заголовок статьи', 'Article title')} placeholder={tx('Заголовок (необязательно)', 'Title (optional)')} bind:value={articleTitle} />
		{/if}

		<div class="lbl-row"><span class="lbl">{tx('Кто говорит', 'Who says it')}</span>{#if sourceAuto && sourceName}<span class="hint">{tx('по ссылке', 'from the link')}</span>{/if}</div>
		<div class="chips" role="radiogroup" aria-label={tx('Источник', 'Source')}>
			{#each sources as s (s.id)}
				<button type="button" role="radio" aria-checked={sourceId === s.id} class:on={sourceId === s.id} onclick={() => pickSource(s.id)}>{tl(s.name)}</button>
			{/each}
			{#if newSource === null}
				<button type="button" class="add" onclick={() => (newSource = '')}>+ {tx('другой', 'other')}</button>
			{/if}
		</div>
		{#if newSource !== null}
			<div class="inline">
				<!-- svelte-ignore a11y_autofocus -->
				<input aria-label={tx('Новый источник', 'New source')} placeholder={tx('Название источника', 'Source name')} bind:value={newSource} autofocus />
				<button type="button" class="small" onclick={addSource}>{tx('Добавить', 'Add')}</button>
			</div>
		{/if}
		{#if errors.sourceId}<p class="err">{tl(errors.sourceId)}</p>{/if}

		{#if !own}
			<label class="lbl" for="author">{tx('Автор', 'Author')} <span class="hint">{tx('аналитик или инвестдом, а не журналист', 'an analyst or an investment house, not a journalist')}</span></label>
			<input id="author" list="authors" autocomplete="off" placeholder={tx('Например, Morgan Stanley', 'For example, Morgan Stanley')} bind:value={author} />
			<datalist id="authors">{#each authors as a (a)}<option value={a}></option>{/each}</datalist>

			<div class="lbl-row">
				<span class="lbl">{tx('Тип сигнала', 'Signal type')}</span>
				<HelpIcon topicKey="hypothesis.signal_type" label={tx('тип сигнала', 'signal type')} />
			</div>
			<div class="seg four" role="radiogroup" aria-label={tx('Тип сигнала', 'Signal type')}>
				{#each SIGNAL_TYPES as t (t.id)}
					<button type="button" role="radio" aria-checked={signalType === t.id} class:on={signalType === t.id} onclick={() => setSignal(t.id)}>{tl(t.label)}</button>
				{/each}
			</div>
			{#if signalType}<p class="hint">{tl(SIGNAL_TYPES.find((t) => t.id === signalType)?.hint)}</p>{/if}
			{#if errors.signalType}<p class="err">{tl(errors.signalType)}</p>{/if}

			{#if signalType === 'news'}
				<p class="hint">{tx('Для новости направление — ваше толкование.', 'For news the direction is your reading.')}</p>
			{:else}
				<span class="lbl">{tx('Откуда направление', 'Where the direction comes from')}</span>
				<div class="seg small-seg" role="radiogroup" aria-label={tx('Откуда направление', 'Where the direction comes from')}>
					<button type="button" role="radio" aria-checked={directionSource === 'article'} class:on={directionSource === 'article'} onclick={() => (directionSource = 'article')}>{tx('Из статьи', 'From the article')}</button>
					<button type="button" role="radio" aria-checked={directionSource === 'mine'} class:on={directionSource === 'mine'} onclick={() => (directionSource = 'mine')}>{tx('Моё толкование', 'My reading')}</button>
				</div>
			{/if}

			{#if !bulk}
				<label class="lbl" for="tp">{tx('Целевая цена из статьи', 'Target price from the article')}{#if unit}, {unit}{/if} <span class="hint">{tx('необязательно', 'optional')}</span></label>
				<input id="tp" class="narrow" type="text" inputmode="decimal" placeholder="—" bind:value={targetPrice} />
				{#if errors.targetPrice}<p class="err">{tl(errors.targetPrice)}</p>{/if}
			{/if}
		{:else}
			<p class="hint">{tx('Своя идея: направление и срок — твои. Есть статья — вставь ссылку или выбери издание: появятся автор, тип сигнала и целевая цена.', 'An idea of your own: the direction and the term are yours. Is there an article — paste the link or choose the paper: the author, the kind of signal and the target price appear.')}</p>
		{/if}
	</Fold>

	<Fold compact key="new-term" title={tx('Срок', 'Horizon')} summary={termSummary} open={false} force={submitted && !!errors.horizonDate}>
		{#snippet aside()}<HelpIcon topicKey="hypothesis.horizon" label={tx('срок', 'horizon')} />{/snippet}
		{#if period}
			<p class="fromgroup">{tx('Срок задаёт группа', 'The group gives the term')}: <b>{period.start > today ? day(period.start) : tx('сегодня', 'today')} → {day(period.end)}</b>{#if period.start > today}. {tx('До дня начала гипотезы ждут; вход — по первому закрытию с этого дня.', 'Until the start day the hypotheses wait; the entry is the first close from that day.')}{/if}</p>
			{#if errors.horizonDate}<p class="err">{tl(errors.horizonDate)}</p>{/if}
		{:else}
			<div class="chips" role="radiogroup" aria-label={tx('Срок', 'Horizon')}>
				{#each HORIZONS as h (h.id)}
					<button type="button" role="radio" aria-checked={horizon === h.id} class:on={horizon === h.id} onclick={() => (horizon = h.id)}
						>{own && h.id === 'none' ? tx('По умолчанию', 'Default') : tl(h.label)}</button
					>
				{/each}
			</div>
			{#if horizon === 'none'}
				<p class="hint">{own ? tx('Срок не выбран', 'No horizon chosen') : tx('Статья не называет срок', 'The article names no horizon')} — {tx('3 месяца по умолчанию.', '3 months by default.')} <HelpIcon topicKey="hypothesis.default_horizon" label={tx('срок по умолчанию', 'default horizon')} /></p>
			{:else if horizon === 'date'}
				<input type="date" aria-label={tx('Дата горизонта', 'Horizon date')} min={today} bind:value={horizonDate} />
				{#if errors.horizonDate}<p class="err">{tl(errors.horizonDate)}</p>{/if}
			{/if}
		{/if}
	</Fold>

	<Fold compact key="new-wrong" title={tx('Я неправ, если…', 'I am wrong if…')} summary={wrongSummary} open={false} force={submitted && !!errors.invalidation}>
		{#snippet aside()}<HelpIcon topicKey="hypothesis.invalidation" label={tx('условие провала', 'failure condition')} />{/snippet}
		<input id="inv" maxlength="300" aria-label={tx('Я неправ, если…', 'I am wrong if…')} placeholder={tx('Например, выручка ниже прогноза', 'For example, revenue below the forecast')} bind:value={invalidation} />
		{#if errors.invalidation}<p class="err">{tl(errors.invalidation)}</p>{/if}
		<p class="hint">{autoI && !invalidation.trim() ? tx(`Пусто — запишется общее условие: «${autoI}». Своё условие честнее: оно называет, что именно должно пойти не так.`, 'Empty — the general condition is written. One of your own is more honest: it names what exactly must go wrong.') : tx('Назови, что именно должно пойти не так, — заранее, пока нет соблазна объяснять задним числом.', 'Name what exactly must go wrong — beforehand, while there is no temptation to explain it afterwards.')}</p>
	</Fold>

	<Fold compact key="new-money" title={tx('Деньги и уверенность', 'Money and confidence')} summary={moneySummary} open={false} force={submitted && !!(errors.confidencePct || errors.amount)}>
		<div class="lbl-row">
			<span class="lbl">{tx('Режим', 'Mode')}</span>
			<HelpIcon topicKey="hypothesis.mode" label={tx('режим', 'mode')} />
		</div>
		<div class="seg" role="radiogroup" aria-label={tx('Режим', 'Mode')}>
			<button type="button" role="radio" aria-checked={mode === 'sim'} class:on={mode === 'sim'} onclick={() => (mode = 'sim')}>{tx('Симуляция', 'Simulation')}</button>
			<button type="button" role="radio" aria-checked={mode === 'real'} class:on={mode === 'real'} onclick={() => (mode = 'real')}>{tx('Реальные деньги', 'Real money')}</button>
		</div>
		{#if mode === 'real'}
			<label class="lbl" for="amt">{tx('Сумма', 'Amount')}{#if security}, {security.currency}{/if}</label>
			<input id="amt" class="narrow" type="text" inputmode="decimal" placeholder="—" bind:value={amount} />
			{#if errors.amount}<p class="err">{tl(errors.amount)}</p>{/if}
		{/if}
		<div class="lbl-row">
			<label class="lbl" for="conf">{tx('Уверенность, %', 'Confidence, %')} <span class="hint">{tx('необязательно', 'optional')}</span></label>
			<HelpIcon topicKey="hypothesis.confidence" label={tx('уверенность', 'confidence')} />
		</div>
		<input id="conf" class="narrow" type="text" inputmode="numeric" placeholder="—" bind:value={confidencePct} />
		{#if errors.confidencePct}<p class="err">{tl(errors.confidencePct)}</p>{/if}
	</Fold>

	<Fold compact key="new-tags" title={tx('Теги', 'Tags')} summary={tags.trim() || tx('нет', 'none')} open={false} force={submitted && !!errors.tags}>
		<input id="tags" autocomplete="off" aria-label={tx('Теги через запятую', 'Tags, comma-separated')} placeholder={tx('полупроводники, дивиденды', 'semiconductors, dividends')} bind:value={tags} />
		{#if errors.tags}<p class="err">{tl(errors.tags)}</p>{/if}
	</Fold>
	</div>

	{#if formError}<p class="err form" role="alert">{formError}</p>{/if}
	<div class="actions">
		<button type="submit" class="primary" disabled={saving || (bulk && !many.length)}>{saving ? tx('Сохраняю…', 'Saving…') : bulk ? tx(`Записать гипотез: ${many.length}`, `Record ${many.length} hypotheses`) : tx('Сохранить', 'Save')}</button>
		<!-- one more by the same article: only where there is an article -->
		{#if !bulk && url.trim()}<button type="button" class="secondary" disabled={saving} onclick={() => save(true)}>{tx('Сохранить и добавить ещё по этой статье', 'Save and add another from this article')}</button>{/if}
	</div>
	<p class="hint center">{tx('После сохранения тикер, направление, срок, уверенность и условие «я неправ» не меняются.', 'After saving, the ticker, direction, horizon, confidence and the «I was wrong» condition do not change.')} <HelpIcon topicKey="result.locked" label={tx('почему нельзя менять', 'why it cannot change')} /></p>
</form>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: var(--s4);
	}
	.queue {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
		margin: 0 0 var(--s3);
		padding: var(--s2) var(--s3);
		border-radius: var(--r2);
		background: var(--surface-2);
		font-size: var(--fs-s);
	}
	.queue button {
		border: none;
		background: none;
		color: var(--link);
		font: inherit;
		cursor: pointer;
	}
	.many {
		display: grid;
		gap: 4px;
		margin: 0 0 var(--s2);
		padding: 0;
		list-style: none;
	}
	.many li {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 36px;
		padding: 0 var(--s2) 0 var(--s3);
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.many .hint {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.gnew {
		display: grid;
		gap: var(--s2);
		margin-top: var(--s2);
		padding: var(--s3);
		border-radius: var(--r2);
		background: var(--surface-2);
	}
	.dates {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--s2);
	}
	.dates label {
		display: grid;
		gap: 4px;
		min-width: 0;
		font-size: var(--fs-xs);
		color: var(--muted);
	}
	.gnew input {
		box-sizing: border-box;
		width: 100%;
		min-width: 0;
	}
	.fromgroup {
		margin: 0;
		padding: var(--s2) var(--s3);
		border-radius: var(--r2);
		background: var(--surface-2);
		font-size: var(--fs-s);
	}
	.group {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s4);
		border-radius: var(--r3);
		background: var(--surface);
	}
	.lbl {
		font-weight: 600;
		margin-top: var(--s2);
	}
	.lbl-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
		margin-top: var(--s2);
	}
	.lbl-row .lbl {
		margin-top: 0;
	}
	.hint {
		margin: 0;
		color: var(--muted);
		font-size: var(--fs-s);
		font-weight: 400;
	}
	.center {
		text-align: center;
	}
	input,
	textarea {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--tap);
		padding: var(--s2) var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--bg);
		color: var(--text);
	}
	textarea {
		resize: vertical;
		line-height: 1.4;
	}
	input:focus,
	textarea:focus {
		outline: none;
		border-color: var(--accent);
	}
	.narrow {
		max-width: 140px;
	}
	.title-in {
		font-size: var(--fs-m);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s2);
	}
	/* the groups: one line that scrolls sideways — a dozen groups must not push «Сохранить» off the screen */
	.chips.row {
		flex-wrap: nowrap;
		overflow-x: auto;
		margin: 0 calc(-1 * var(--s4));
		padding: 0 var(--s4) 2px;
		scrollbar-width: none;
	}
	.chips.row button {
		flex: none;
		white-space: nowrap;
	}
	.folds {
		display: flex;
		flex-direction: column;
	}
	.auto {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 var(--s2);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	/* what a fold holds is laid out as the form's own parts are */
	form :global(.fold.compact > div[id]:not([hidden])) {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.chips button,
	.seg button {
		min-height: var(--tap);
		padding: 0 var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-pill);
		background: var(--bg);
		cursor: pointer;
	}
	.chips button.on,
	.seg button.on {
		background: var(--text);
		border-color: var(--text);
		color: var(--bg);
	}
	.chips .add {
		border-style: dashed;
		color: var(--muted);
	}
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		gap: var(--s2);
	}
	.seg button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--s1);
		border-radius: var(--r2);
	}
	.seg.four {
		grid-auto-flow: row;
		grid-template-columns: 1fr 1fr;
	}
	.small-seg button {
		min-height: 36px;
		font-size: var(--fs-s);
	}
	.inline {
		display: flex;
		gap: var(--s2);
	}
	.small {
		min-height: var(--tap);
		padding: 0 var(--s3);
		border: none;
		border-radius: var(--r2);
		background: var(--text);
		color: var(--bg);
		cursor: pointer;
	}
	.chosen {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
		padding: var(--s3);
		border-radius: var(--r2);
		background: var(--bg);
	}
	.icon {
		flex: none;
		width: var(--tap);
		height: var(--tap);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: none;
		border-radius: var(--r2);
		background: none;
		cursor: pointer;
	}
	.link {
		align-self: flex-start;
		min-height: var(--tap);
		padding: 0;
		border: none;
		background: none;
		color: var(--link);
		cursor: pointer;
	}
	.warn-box {
		margin: 0;
		padding: var(--s3);
		border-radius: var(--r2);
		background: var(--warn-bg);
		color: var(--warn-text);
		font-size: var(--fs-s);
	}
	.err {
		margin: 0;
		color: var(--down);
		font-size: var(--fs-s);
	}
	.err.form {
		text-align: center;
	}
	/* «Сохранить» stays in sight above the app's bottom bar while the form scrolls: the quickest hypothesis — a
	   security and one tap — needs no scrolling, and a fold opened far down does not hide the way out */
	.actions {
		position: sticky;
		bottom: calc(var(--tabbar-h) + var(--dock-h, 0px) + env(safe-area-inset-bottom));
		z-index: 4;
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		margin: 0 calc(-1 * var(--s4));
		padding: var(--s2) var(--s4);
		background: var(--bg);
		border-top: 1px solid var(--line);
	}
	.primary,
	.secondary {
		min-height: 52px;
		border-radius: var(--r2);
		font-weight: 600;
		cursor: pointer;
	}
	.primary {
		border: none;
		background: var(--accent);
		color: var(--accent-text);
		font-size: var(--fs-m);
	}
	.secondary {
		border: 1px solid var(--line);
		background: var(--surface);
	}
	button:disabled {
		opacity: 0.6;
	}
</style>
