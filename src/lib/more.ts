import type { Component } from 'svelte';
import Radar from '@lucide/svelte/icons/radar';
import BookOpen from '@lucide/svelte/icons/book-open';
import Tags from '@lucide/svelte/icons/tags';
import Scale from '@lucide/svelte/icons/scale';
import ChartPie from '@lucide/svelte/icons/chart-pie';
import CalendarRange from '@lucide/svelte/icons/calendar-range';
import Globe from '@lucide/svelte/icons/globe';
import ListChecks from '@lucide/svelte/icons/list-checks';
import Filter from '@lucide/svelte/icons/filter';
import Earth from '@lucide/svelte/icons/earth';
import ChartLine from '@lucide/svelte/icons/chart-line';
import Star from '@lucide/svelte/icons/star';
import Database from '@lucide/svelte/icons/database';
import Shapes from '@lucide/svelte/icons/shapes';
import Settings from '@lucide/svelte/icons/settings';
import UserRound from '@lucide/svelte/icons/user-round';
import Landmark from '@lucide/svelte/icons/landmark';
import { t, tx } from './i18n.js';

/**
 * The screens behind «Ещё», in one place: the menu that rises over the tab bar and the full page «Ещё» show the same
 * list in the same order (owner 3.12.2026: «превратим кнопку в подкидывающееся меню и быстрый переход на нужную
 * страницу; если недостаточно места — внизу будет „ещё“ и уже тогда переход»).
 */
export interface MoreItem {
	href: string;
	icon: Component<{ size?: number; strokeWidth?: number }>;
	label: () => string;
}
export const MORE_ITEMS: MoreItem[] = [
	{ href: '/signals', icon: Radar, label: () => tx('Сигналы', 'Signals') },
	{ href: '/journal', icon: BookOpen, label: () => tx('Дневник', 'Diary') },
	{ href: '/tags', icon: Tags, label: () => tx('Теги', 'Tags') },
	{ href: '/review', icon: Scale, label: () => tx('Честный разбор', 'Honest review') },
	{ href: '/strategies', icon: ChartPie, label: () => tx('Стратегии', 'Strategies') },
	{ href: '/model', icon: CalendarRange, label: () => tx('Квартальная модель', 'Quarterly model') },
	{ href: '/model/momentum', icon: Globe, label: () => tx('Страновой моментум', 'Country momentum') },
	{ href: '/rules', icon: ListChecks, label: () => tx('Мои правила', 'My rules') },
	{ href: '/tax', icon: Landmark, label: () => tx('Налоги', 'Taxes') },
	{ href: '/screener', icon: Filter, label: () => tx('Скринер', 'Screener') },
	{ href: '/countries', icon: Earth, label: () => tx('Страны (ETF)', 'Countries (ETF)') },
	{ href: '/charts', icon: ChartLine, label: () => tx('Наборы и графики', 'Sets and charts') },
	{ href: '/shortlist', icon: Star, label: () => tx('Отмеченные', 'Picked') },
	{ href: '/tickers', icon: Database, label: () => t('more.tickers') },
	{ href: '/marks', icon: Shapes, label: () => tx('Значки', 'Marks') },
	{ href: '/settings', icon: Settings, label: () => t('more.settings') },
	{ href: '/account', icon: UserRound, label: () => t('more.account') }
];

/** the item a path belongs to: the longest address that begins it («/model/momentum» before «/model») */
export function moreItemOf(path: string): MoreItem | undefined {
	return MORE_ITEMS.filter((x) => path === x.href || path.startsWith(x.href + '/')).sort((a, b) => b.href.length - a.href.length)[0];
}
