<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import TopBar from '#lib/TopBar.svelte';
	import FreeChart from '#lib/charts/FreeChart.svelte';
	import { tx } from '#lib/i18n.js';
	import { showToast } from '#lib/toast.svelte.js';

	/**
	 * «График» — a screen of its own (owner 4.12.2026: «то же самое сделаем и для графика: это виджет на экране
	 * тикера, но также и независимое окно с кнопкой в „Ещё“»). One working chart kept on the device; filled from
	 * outside the way «Что если?» is: `?ids=1,2` (and `&p=3,4`) — a new chart of exactly these; `?add=7` — one more
	 * line onto the chart as it is.
	 */
	const KEY = 'chart:free';
	let ready = $state(false);
	const idsOf = (s: string | null) => [...new Set((s ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0))];
	onMount(() => {
		const q = page.url.searchParams;
		const ids = idsOf(q.get('ids')).slice(0, 12);
		const ports = idsOf(q.get('p')).slice(0, 6);
		const add = Number(q.get('add')) || 0;
		try {
			let st: { ids: number[]; ports: number[]; period?: string; slots?: Record<string, number> } = { ids: [], ports: [] };
			try {
				const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
				st = { ids: Array.isArray(v.ids) ? v.ids : [], ports: Array.isArray(v.ports) ? v.ports : [], period: v.period, slots: v.slots };
			} catch {
				/* a broken record: start empty */
			}
			if (ids.length || ports.length) st = { ids, ports, period: q.get('period') ?? st.period };
			else if (add && !st.ids.includes(add)) {
				if (st.ids.length || st.ports.length) showToast(tx('Линия добавлена на график', 'The line is added to the chart'));
				st = { ...st, ids: [...st.ids, add] };
			}
			if (ids.length || ports.length || add) localStorage.setItem(KEY, JSON.stringify(st));
		} catch {
			/* private mode: the screen opens with what it has */
		}
		if (ids.length || ports.length || add) replaceState('/chart', {});
		ready = true;
	});
</script>

<svelte:head><title>{tx('График', 'Chart')}</title></svelte:head>
<TopBar title={tx('График', 'Chart')} help="chart.free" back={{ href: '/more', label: tx('Ещё', 'More') }} />

<p class="note">{tx('Сравни всё, что имеет цену: акции, фонды, индексы и доходность своих портфелей — на одной шкале, в процентах от начала периода. График остаётся здесь, пока не очистишь.', 'Compare anything that has a price: shares, funds, indices and the return of your portfolios — on one scale, in percent from the start of the period. The chart stays here until you clear it.')}</p>
<section class="card">
	{#if ready}<FreeChart />{:else}<div class="skeleton"></div>{/if}
</section>
<p class="note"><a href="/charts">{tx('Наборы и сохранённые графики', 'Sets and saved charts')} →</a></p>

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
