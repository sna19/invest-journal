import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/** «График» is a view of the working set in «Наборы и графики» (4.12.2026): the old address leads there */
export const load: PageLoad = ({ url }) => {
	const q = new URLSearchParams(url.searchParams);
	q.set('view', 'chart');
	redirect(307, `/charts/work?${q}`);
};
