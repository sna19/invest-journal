<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import TopBar from '#lib/TopBar.svelte';
	import HelpIcon from '#lib/HelpIcon.svelte';
	import SetMap from '#lib/sets/SetMap.svelte';
	import { tx } from '#lib/i18n.js';
	import { showToast } from '#lib/toast.svelte.js';

	/**
	 * «Что если?» — a screen of its own (owner 4.12.2026: «сделаем „Что если“ универсальным: в отмеченных выбираю
	 * несколько акций — „Что если“ только между ними; могу прикрепить портфель или портфели; могу убрать всё и
	 * добавлять акции плюсом, одну за другой; из любой акции в любом окне могу послать её сюда; могу открыть как
	 * отдельную иконку»). One working set, kept on the device: any securities and any portfolios on one map of ties,
	 * with the answer in words — how many independent bets they make and which of them are one bet.
	 *
	 * How it is filled from outside: `?ids=1,2,3` — a new set of exactly these (a choice on «Отмеченные», a list);
	 * `?add=7` — one more security into the set as it is; into an empty one it comes with all the real portfolios
	 * («что будет, если я её куплю»). `&p=all` or `&p=1,2` attaches portfolios to a new set.
	 */
	const KEY = 'setmap:whatif';
	let ready = $state(false);
	const idsOf = (s: string | null) => [...new Set((s ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0))];
	async function realPortfolios(): Promise<number[]> {
		const j = await fetch('/api/portfolios').then((r) => r.json()).catch(() => null);
		return ((j?.items ?? []) as { id: number; kind: string; auto_source_id: number | null; archived_at?: string | null }[]).filter((p) => p.kind === 'real' && !p.auto_source_id && !p.archived_at).map((p) => p.id);
	}
	onMount(async () => {
		const q = page.url.searchParams;
		const ids = idsOf(q.get('ids')).slice(0, 30);
		const add = Number(q.get('add')) || 0;
		const p = q.get('p');
		try {
			let st: { portsOn: number[]; extra: number[]; hidden: number[] } = { portsOn: [], extra: [], hidden: [] };
			try {
				const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
				st = { portsOn: Array.isArray(v.portsOn) ? v.portsOn : [], extra: Array.isArray(v.extra) ? v.extra : [], hidden: Array.isArray(v.hidden) ? v.hidden : [] };
			} catch {
				/* a broken record: start empty */
			}
			if (ids.length) {
				st = { extra: ids, portsOn: p === 'all' ? await realPortfolios() : idsOf(p), hidden: [] };
			} else if (add) {
				const empty = !st.extra.length && !st.portsOn.length;
				const had = st.extra.includes(add);
				st = { extra: had ? st.extra : [...st.extra, add], portsOn: empty ? await realPortfolios() : st.portsOn, hidden: st.hidden.filter((x) => x !== add) };
				if (!empty && !had) showToast(tx('Бумага добавлена к набору «Что если?»', 'The security is added to the «What if?» set'));
			}
			if (ids.length || add) localStorage.setItem(KEY, JSON.stringify(st));
		} catch {
			/* private mode: the screen opens with what it has */
		}
		if (ids.length || add) replaceState('/whatif', {});
		ready = true;
	});
</script>

<svelte:head><title>{tx('Что если?', 'What if?')}</title></svelte:head>
<TopBar title={tx('Что если?', 'What if?')} help="whatif.screen" back={{ href: '/more', label: tx('Ещё', 'More') }} />

<p class="note">
	{tx('Собери набор и посмотри, что получится: бумаги добавляются плюсом — одна за другой, портфели — кнопками с их именами, лишнее убирается крестиком. Набор остаётся здесь, пока не очистишь.', 'Build a set and see what comes of it: securities are added with the plus — one after another, portfolios — with the buttons of their names, what is not needed goes with the cross. The set stays here until you clear it.')}
	<HelpIcon topicKey="whatif.screen" label={tx('что если', 'what if')} />
</p>
<section class="card">
	{#if ready}<SetMap items={[]} storeKey="whatif" summary clearable />{:else}<div class="skeleton"></div>{/if}
</section>
<p class="note"><a href="/portfolio/risk?p=all">{tx('Риск портфеля: доли денег против долей риска и расчёт покупки на сумму', 'The portfolio\'s risk: shares of money against shares of risk, and a purchase of a given sum')} →</a></p>

<style>
	.note {
		max-width: 680px;
		margin: 0 0 var(--s3);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.note a {
		color: var(--link);
		text-decoration: none;
	}
	.card {
		margin-bottom: var(--s3);
		padding: var(--s3) var(--s4);
		border-radius: var(--r3);
		background: var(--surface);
	}
</style>
