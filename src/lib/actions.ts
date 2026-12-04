import AlarmClock from '@lucide/svelte/icons/alarm-clock';
import Archive from '@lucide/svelte/icons/archive';
import BookmarkPlus from '@lucide/svelte/icons/bookmark-plus';
import BookOpen from '@lucide/svelte/icons/book-open';
import ChartSpline from '@lucide/svelte/icons/chart-spline';
import Eraser from '@lucide/svelte/icons/eraser';
import ExternalLink from '@lucide/svelte/icons/external-link';
import Footprints from '@lucide/svelte/icons/footprints';
import Languages from '@lucide/svelte/icons/languages';
import Lightbulb from '@lucide/svelte/icons/lightbulb';
import ListPlus from '@lucide/svelte/icons/list-plus';
import ListX from '@lucide/svelte/icons/list-x';
import Maximize2 from '@lucide/svelte/icons/maximize-2';
import Minimize2 from '@lucide/svelte/icons/minimize-2';
import Pencil from '@lucide/svelte/icons/pencil';
import Plus from '@lucide/svelte/icons/plus';
import RefreshCw from '@lucide/svelte/icons/refresh-cw';
import Reply from '@lucide/svelte/icons/reply';
import SquarePen from '@lucide/svelte/icons/square-pen';
import StarOff from '@lucide/svelte/icons/star-off';
import Stethoscope from '@lucide/svelte/icons/stethoscope';
import Trash from '@lucide/svelte/icons/trash';
import Undo2 from '@lucide/svelte/icons/undo-2';
import Waypoints from '@lucide/svelte/icons/waypoints';
import X from '@lucide/svelte/icons/x';

/**
 * Which icon stands for which action — one for the whole app (4.12.2026, the rules of icon controls and of one common
 * widget): a sheet with a pen is always «write to the diary», a book — «the diary of this», a light bulb — «a hypothesis of it».
 * A new action gets its icon here, not in the screen that needs it first.
 */
export const ACT = {
	/** write a diary entry about this — a sheet with a pen, not the bare pencil of «edit» beside which it often stands */
	write: SquarePen,
	/** the diary of this: what was written about it */
	diary: BookOpen,
	/** make a hypothesis of it */
	hypothesis: Lightbulb,
	/** change it: the text, the name, the settings */
	edit: Pencil,
	reply: Reply,
	/** make it a next step */
	step: Footprints,
	remind: AlarmClock,
	archive: Archive,
	restore: Undo2,
	delete: Trash,
	add: Plus,
	/** empty it: take everything off, keeping the thing itself */
	clear: Eraser,
	/** take this one off */
	remove: X,
	refresh: RefreshCw,
	/** «Что если?» — the map of ties of the working set */
	whatIf: Waypoints,
	/** as lines on the chart of the working set */
	chart: ChartSpline,
	toList: ListPlus,
	offList: ListX,
	unpick: StarOff,
	/** what its numbers say: the review */
	review: Stethoscope,
	/** keep it as a saved set */
	saveSet: BookmarkPlus,
	/** the same thing as a screen of its own */
	openApart: ExternalLink,
	/** the text as it was written, or its translation again */
	original: Languages,
	fullScreen: Maximize2,
	fullScreenOff: Minimize2
} as const;
