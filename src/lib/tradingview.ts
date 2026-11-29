/**
 * A link to the security's chart on TradingView (owner's request 20.11.2026): opens in a new window, by
 * exchange and ticker. Our exchange codes → TradingView's prefixes; NYSE Arca lines trade there as AMEX.
 */
const PREFIX: Record<string, string> = {
	NASDAQ: 'NASDAQ',
	NYSE: 'NYSE',
	NYSE_AMERICAN: 'AMEX',
	NYSE_ARCA: 'AMEX',
	CBOE_BZX: 'CBOE',
	TASE: 'TASE',
	LSE: 'LSE'
};
const INDEX: Record<string, string> = { SPX: 'SP:SPX', 'TA-125': 'TASE:TA125' };

function tvSymbol(exchange: string | null | undefined, symbol: string): string {
	return INDEX[symbol] ?? (PREFIX[exchange ?? ''] ? `${PREFIX[exchange!]}:${symbol}` : symbol);
}

export function tradingViewUrl(exchange: string | null | undefined, symbol: string): string {
	return `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol(exchange, symbol))}`;
}

/**
 * The same chart in the TradingView app, by its own URL scheme (owner's request 29.11.2026). Needed only where
 * the https link cannot reach the app by itself: an iOS PWA opens outside links in its built-in browser, and
 * universal links do not work from there.
 */
export function tradingViewAppUrl(exchange: string | null | undefined, symbol: string): string {
	return `tradingview://chart?symbol=${encodeURIComponent(tvSymbol(exchange, symbol))}`;
}

/** An iPhone or iPad (it calls itself a Mac) running the app from the home screen */
export function isIosStandalone(): boolean {
	if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
	const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
	const standalone = (navigator as { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
	return ios && !!standalone;
}
