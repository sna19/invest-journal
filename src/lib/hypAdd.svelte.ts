/**
 * «В гипотезы» (owner 4.12.2026: «мне нужно быстро добавлять акцию в гипотезы либо в группу гипотез»): the one
 * picker of the app — which group the new hypothesis about a security goes into, or none. Opened from the menu on
 * top of a security's card and from a security's «⋯»; the sheet itself is HypothesisAdd in the layout.
 */
export const hypAdd = $state<{ open: boolean; securityId: number; symbol: string }>({ open: false, securityId: 0, symbol: '' });

export function openHypAdd(securityId: number, symbol: string) {
	hypAdd.securityId = securityId;
	hypAdd.symbol = symbol;
	hypAdd.open = true;
}
