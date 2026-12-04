<script lang="ts">
	import { goto } from '$app/navigation';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Plus from '@lucide/svelte/icons/plus';
	import Sheet from './Sheet.svelte';
	import HelpIcon from './HelpIcon.svelte';
	import { hypAdd } from './hypAdd.svelte.js';
	import { loc, tx } from './i18n.js';

	/**
	 * Where the new hypothesis about a security goes: into a group (its period becomes the hypothesis' term, and the
	 * words of the group's latest hypothesis fill the form) or into none. A tap leads to the form with the security
	 * and the group already there.
	 */
	interface G {
		id: number;
		name: string;
		n: number;
		auto: boolean;
		startDate: string | null;
		endDate: string | null;
	}
	let groups = $state<G[] | null>(null);
	const today = new Date().toLocaleDateString('sv-SE');
	$effect(() => {
		if (!hypAdd.open) return;
		groups = null;
		fetch('/api/hypothesis-groups')
			.then((r) => (r.ok ? r.json() : null))
			// a model's own groups are the model's; a group whose period has ended takes no new hypotheses
			.then((j) => (groups = ((j?.items ?? []) as G[]).filter((g) => !g.auto && !(g.endDate && g.endDate <= today))))
			.catch(() => (groups = []));
	});
	const day = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\s?г\.$/, '');
	function go(query: string) {
		hypAdd.open = false;
		void goto(`/new?security=${hypAdd.securityId}${query}`);
	}
</script>

{#if hypAdd.open}
	<Sheet title="{tx('В гипотезы', 'To hypotheses')}: {hypAdd.symbol}" onclose={() => (hypAdd.open = false)}>
		<p class="note">{tx('Гипотеза — о бумаге; группа — корзина гипотез с общим результатом. Выбери, куда она пойдёт: форма откроется с этой бумагой.', 'A hypothesis is about a security; a group is a basket of hypotheses with a common result. Choose where it goes: the form opens with this security.')} <HelpIcon topicKey="groups.period" label={tx('группа и её срок', 'a group and its period')} /></p>
		<nav class="menu">
			<button onclick={() => go('')}><span class="name">{tx('Без группы', 'Not in a group')}</span><ChevronRight size={18} /></button>
			{#if groups === null}<p class="muted">…</p>{/if}
			{#each groups ?? [] as g (g.id)}
				<button onclick={() => go(`&group=${g.id}`)}>
					<span class="name"
						>{g.name}
						<small>{g.n ? tx(`гипотез: ${g.n}`, `${g.n} hypotheses`) : tx('пусто', 'empty')}{#if g.startDate && g.endDate}{' · '}{day(g.startDate)} – {day(g.endDate)}{/if}{#if g.n}{' · '}{tx('поля — как в последней', 'the fields — as in the last one')}{/if}</small></span
					>
					<ChevronRight size={18} />
				</button>
			{/each}
			<button class="new" onclick={() => go('&gnew=1')}><Plus size={18} /><span class="name">{tx('Новая группа…', 'A new group…')}</span></button>
		</nav>
	</Sheet>
{/if}

<style>
	.note {
		margin: 0 0 var(--s3);
		font-size: var(--fs-s);
		color: var(--muted);
	}
	.muted {
		margin: 0;
		padding: var(--s2) var(--s3);
		color: var(--muted);
	}
	.menu {
		display: grid;
		gap: 2px;
	}
	.menu button {
		display: flex;
		align-items: center;
		gap: var(--s3);
		min-height: 52px;
		padding: 6px var(--s3);
		border: none;
		border-radius: var(--r2);
		background: none;
		color: var(--text);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.menu button:active {
		background: var(--surface-2);
	}
	.menu :global(svg) {
		flex: none;
		color: var(--muted);
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.name small {
		display: block;
		color: var(--muted);
		font-size: var(--fs-xs);
	}
	.new {
		color: var(--link) !important;
	}
	.new :global(svg) {
		color: var(--link);
	}
</style>
