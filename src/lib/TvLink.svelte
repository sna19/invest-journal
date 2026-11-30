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

<a class="tv" href={tradingViewUrl(exchange, symbol)} target="_blank" rel="noopener noreferrer" title={tx('График на TradingView', 'Chart on TradingView')} aria-label="{symbol}: {tx('график на TradingView', 'chart on TradingView')}" onclick={open}>
	<!-- TradingView's own sign: the link leads to their site (30.11.2026 — an icon instead of «TV ↗») -->
	<svg viewBox="0 0 36 28" width="18" height="14" aria-hidden="true"><path d="M14 22H7V11H0V4h14v18zM28 22h-8l7.5-18h8L28 22z" /><circle cx="20" cy="8" r="4" /></svg>
</a>

<style>
	.tv {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 30px;
		height: 22px;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: var(--surface);
		color: var(--text);
		vertical-align: middle;
	}
	.tv:hover {
		border-color: var(--link);
		color: var(--link);
	}
	svg {
		fill: currentColor;
	}
</style>
