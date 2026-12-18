/**
 * «Купить / Продать» in two taps (owner 18.12.2026: «двумя нажатиями купить/продать из портфеля — добавить в меню
 * акции опцию купить или продать»): «⋯» of a security → «Купить» / «Продать», and the form of the trade opens over
 * the screen it was asked from — nothing to leave, nothing to look for. The sheet itself is TradeSheet in the layout.
 * Without a position the purchase first asks which portfolio.
 */
export interface TradeAsk {
	kind: 'buy' | 'sell';
	securityId: number;
	symbol: string;
	/** the owner's position the trade is of; null — a purchase whose portfolio is chosen in the sheet */
	positionId: number | null;
	/** the screen counts again after the trade */
	onsaved?: () => void;
}

export const trade = $state<{ ask: TradeAsk | null }>({ ask: null });

export function openTrade(ask: TradeAsk) {
	trade.ask = ask;
}
