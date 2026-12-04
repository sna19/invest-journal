import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/**
 * «Что если?» is a view of the working set in «Наборы и графики» (4.12.2026): an address kept from the few hours it
 * was a screen of its own leads there, with whatever it carried.
 */
export const load: PageLoad = ({ url }) => {
	const q = new URLSearchParams(url.searchParams);
	q.set('view', 'map');
	redirect(307, `/charts/work?${q}`);
};
