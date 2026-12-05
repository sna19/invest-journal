/**
 * Moves an element to the end of the page's body for as long as it lives. A sheet opened from inside a table's
 * sticky cell (the «⋯» of a row) would otherwise be drawn within that cell's own layer — and the sticky cells of
 * the rows after it would lie over it (owner 5.12.2026, the «Страны» screen: «одно накладывается на другое при
 * открытии меню»). In the body nothing of the screen can stand over it.
 */
export function portal(node: HTMLElement) {
	document.body.appendChild(node);
	return {
		destroy() {
			node.remove();
		}
	};
}
