<script lang="ts">
	import TopBar from '#lib/TopBar.svelte';

	/**
	 * Temporary (29.11.2026): TradingView publishes no link that opens its iOS app on a given symbol, and its
	 * universal links leave /chart/?symbol= out on purpose. The owner taps each candidate on the phone and says
	 * which one lands on Apple; the winner goes into TvLink and this page is removed.
	 */
	const links = [
		'tradingview://chart?symbol=NASDAQ:AAPL',
		'tradingview://chart/?symbol=NASDAQ:AAPL',
		'tradingview://chart?symbol=AAPL',
		'tradingview://chart?ticker=NASDAQ:AAPL',
		'tradingview://symbol?symbol=NASDAQ:AAPL',
		'tradingview://symbol/NASDAQ:AAPL',
		'tradingview://symbols/NASDAQ-AAPL/',
		'tradingview://www.tradingview.com/chart/?symbol=NASDAQ:AAPL',
		'tradingview://www.tradingview.com/symbols/NASDAQ-AAPL/',
		'https://www.tradingview.com/symbols/NASDAQ-AAPL/',
		'https://www.tradingview.com/chart/?symbol=NASDAQ:AAPL'
	];
</script>

<svelte:head><title>TV test</title></svelte:head>

<TopBar title="TradingView: проверка ссылок" back={{ href: '/more', label: 'Ещё' }} />
<p>Каждая ссылка должна открыть Apple (AAPL). Нажмите по очереди и запомните номера тех, что открыли приложение на Apple.</p>
<ol>
	{#each links as l (l)}
		<li><a href={l} target={l.startsWith('https') ? '_blank' : undefined} rel="noopener noreferrer">{l}</a></li>
	{/each}
</ol>

<style>
	p {
		margin: var(--s3) var(--s2);
		color: var(--muted);
	}
	li {
		margin: 0 0 var(--s4);
	}
	a {
		display: inline-block;
		padding: var(--s2) 0;
		color: var(--link);
		word-break: break-all;
	}
</style>
