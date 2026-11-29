<script lang="ts">
	import { isIosStandalone, tradingViewAppUrl, tradingViewUrl } from './tradingview.js';
	import { tx } from './i18n.js';

	/** «TV» — the security's chart on TradingView: the app on the phone, the site in a new window elsewhere */
	let { exchange, symbol }: { exchange: string | null | undefined; symbol: string } = $props();

	/**
	 * On the phone (PWA) try the app first; if in a second and a half we are still on the screen, the app is not
	 * installed — open the site as before. Elsewhere the plain link does it (Safari and Android hand an https
	 * link to the app themselves).
	 */
	const APP_LINK = false;

	function open(e: MouseEvent) {
		e.stopPropagation();
		// off until a link that lands on the symbol is found (see /more/tv-test): the app opened, but not on the security
		if (!APP_LINK || !isIosStandalone()) return;
		e.preventDefault();
		const web = tradingViewUrl(exchange, symbol);
		let left = false;
		const onHide = () => {
			if (document.hidden) left = true;
		};
		document.addEventListener('visibilitychange', onHide);
		window.addEventListener('pagehide', onHide);
		setTimeout(() => {
			document.removeEventListener('visibilitychange', onHide);
			window.removeEventListener('pagehide', onHide);
			if (left || document.hidden) return;
			if (!window.open(web, '_blank', 'noopener')) window.location.href = web;
		}, 1500);
		window.location.href = tradingViewAppUrl(exchange, symbol);
	}
</script>

<a class="tv" href={tradingViewUrl(exchange, symbol)} target="_blank" rel="noopener noreferrer" title={tx('График на TradingView', 'Chart on TradingView')} aria-label="{symbol}: {tx('график на TradingView', 'chart on TradingView')}" onclick={open}>TV ↗</a>

<style>
	.tv {
		display: inline-flex;
		align-items: center;
		padding: 0 6px;
		min-height: 22px;
		border: 1px solid var(--line);
		border-radius: 6px;
		color: var(--link);
		font-size: var(--fs-xs);
		font-weight: 600;
		text-decoration: none;
		white-space: nowrap;
		vertical-align: middle;
	}
</style>
