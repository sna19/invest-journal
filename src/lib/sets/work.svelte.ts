import { tx } from '../i18n.js';
import { showToast } from '../toast.svelte.js';
import { addToWork, readComposition, WORK, writeComposition } from './composition.svelte.js';

/**
 * A security onto the chart and into the comparison — the working set of «Наборы и графики» — from wherever its
 * ticker stands (owner 5.12.2026: «если у меня тикер, где угодно, я не могу его добавить в график или сравнение: в
 * меню нет такой опции»). One action for every place that has it: a security's «⋯», its card's menu, its tab in the
 * dock. `work.ids` is what the set holds on this device; it is read again whenever one of those places opens.
 */
export const work = $state<{ ids: number[] }>({ ids: [] });
export const readWork = () => (work.ids = readComposition(WORK).extra);

/** the words of the two menu items, the same everywhere */
export const workLabel = (id: number) =>
	work.ids.includes(id) ? tx('Убрать с графика и из сравнения', 'Take off the chart and the comparison') : tx('На график и в сравнение', 'Onto the chart and into the comparison');
export const workGoLabel = () => `${tx('Открыть график и сравнение', 'Open the chart and the comparison')}${work.ids.length ? ` · ${work.ids.length}` : ''}`;

/** added, or taken off when it is there already; one stays where one is — the next security can be added at once */
export function toggleWork(id: number, symbol: string) {
	readWork();
	if (work.ids.includes(id)) {
		const c = readComposition(WORK);
		writeComposition(WORK, { ...c, extra: c.extra.filter((x) => x !== id) });
		readWork();
		showToast(tx(`${symbol} убрана с графика и из сравнения`, `${symbol} is off the chart and the comparison`));
	} else {
		addToWork(id);
		readWork();
		showToast(tx(`${symbol} — на графике и в сравнении · бумаг: ${work.ids.length}`, `${symbol} is on the chart and in the comparison · ${work.ids.length} securities`));
	}
}
