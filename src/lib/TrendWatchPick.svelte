<script lang="ts">
	import TrendingUp from '@lucide/svelte/icons/trending-up';
	import HelpIcon from './HelpIcon.svelte';
	import { tx } from './i18n.js';
	import { picked, setTrendWatch } from './picked.svelte.js';
	import { showToast } from './toast.svelte.js';

	/**
	 * Whether the trend of a flag's or a list's securities is watched, and at which speed (owner 4.12.2026: «сигналы
	 * определить я должен в избранных… и тогда сигнал будет на каждую из акций»). One control for a flag and for a
	 * list: `target` is «flag:green» or «list:3». A turn up of a watched security comes to «Сигналы» and as a push.
	 */
	let { target }: { target: string } = $props();
	const value = $derived(picked.trendWatch[target] ?? '');
	let busy = $state(false);
	async function choose(e: Event) {
		const v = (e.currentTarget as HTMLSelectElement).value as '' | 'long' | 'swing';
		busy = true;
		const ok = await setTrendWatch(target, v || null);
		busy = false;
		showToast(!ok ? tx('Не сохранилось', 'Not saved') : v ? tx('Слежу: разворот вверх придёт в «Сигналы»', 'Watching: a turn up will come to «Signals»') : tx('Больше не слежу', 'Not watching any more'));
	}
</script>

<label class="tw" class:on={!!value}>
	<TrendingUp size={16} />
	<span>{tx('Сигнал разворота вверх', 'A turn-up signal')}</span>
	<select {value} disabled={busy} onchange={choose} aria-label={tx('Сигнал разворота вверх', 'A turn-up signal')}>
		<option value="">{tx('не следить', 'not watched')}</option>
		<option value="swing">{tx('свинг — EMA20/50', 'swing — EMA20/50')}</option>
		<option value="long">{tx('долгосрочная — EMA50/200', 'long-term — EMA50/200')}</option>
	</select>
	<HelpIcon topicKey="signals.trend" label={tx('смена тренда', 'a turn of the trend')} />
</label>

<style>
	.tw {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.tw.on {
		color: var(--text);
	}
	select {
		min-height: 34px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--r2);
		background: var(--surface);
		color: var(--text);
		font-size: 14px;
	}
	.tw.on select {
		border-color: var(--text);
		font-weight: 600;
	}
</style>
