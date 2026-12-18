<script lang="ts">
	import '#lib/styles/tokens.css';
	import TabBar from '#lib/TabBar.svelte';
	import SecurityDock from '#lib/SecurityDock.svelte';
	import Toast from '#lib/Toast.svelte';
	import ActivityBar from '#lib/ActivityBar.svelte';
	import Composer from '#lib/journal/Composer.svelte';
	import ListPicker from '#lib/ListPicker.svelte';
	import HypothesisAdd from '#lib/HypothesisAdd.svelte';
	import TradeSheet from '#lib/portfolio/TradeSheet.svelte';
	import { composer } from '#lib/journal/screen.svelte.js';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
	$effect(() => {
		document.documentElement.lang = data.lang;
	});
</script>

<main>{@render children()}</main>
{#if page.url.pathname !== '/login'}<SecurityDock /><TabBar />{/if}
<Toast />
{#if page.url.pathname !== '/login'}<ActivityBar />{/if}
{#if composer.open}<Composer />{/if}
<ListPicker />
<HypothesisAdd />
<TradeSheet />

<style>
	main {
		max-width: 640px;
		margin: 0 auto;
		padding: 0 var(--s4) calc(var(--tabbar-h) + var(--dock-h, 0px) + env(safe-area-inset-bottom) + 96px);
		box-sizing: border-box;
	}
</style>
