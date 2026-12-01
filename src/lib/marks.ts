/**
 * Marks (owner's request 30.11.2026): one small sign per thing — a portfolio, a group of hypotheses — shown next
 * to a security wherever it stands, so that a glance tells «held there», «planned», «in that hypothesis».
 * The vocabulary is fixed: the shape says the kind (a circle — a portfolio, a diamond — a strategy the shares were
 * bought for, a square — hypotheses), the fill says
 * the state (solid — held or open, dashed — only planned), the letter or picture and the colour are the owner's.
 * A mark never speaks by colour alone.
 */
export type MarkType = 'portfolio' | 'strategy' | 'group' | 'system';
export type Frame = 'circle' | 'square' | 'diamond' | 'none';
export type Fill = 'solid' | 'outline';
export type MarkState = 'hold' | 'plan_buy' | 'plan_sell' | 'open';

export interface MarkDef {
	/** «portfolio:3», «strategy:2», «group:12», «system:hyp» */
	key: string;
	type: MarkType;
	id: number;
	/** the thing's own name: the portfolio's, the group's */
	name: string;
	/** up to three letters or digits, an emoji, or «i:name» — a line icon of the bank */
	glyph: string;
	color: string;
	frame: Frame;
	fill: Fill;
	/** the owner's words about it, shown in the hint and the legend */
	label: string | null;
	/** whether it is shown next to securities; the legend lists it either way */
	show: boolean;
	/** nothing chosen yet: the first letter and a colour by its number */
	auto: boolean;
}

export interface SecurityMark {
	k: string;
	s: MarkState;
	/** how many of the thing: open hypotheses of the group on this security */
	n?: number;
}

/** Colours that carry white text in both themes */
export const COLORS: Record<string, { hex: string; ru: string; en: string }> = {
	slate: { hex: '#5b6472', ru: 'серый', en: 'grey' },
	blue: { hex: '#1f5fd1', ru: 'синий', en: 'blue' },
	cyan: { hex: '#0e8fa8', ru: 'голубой', en: 'cyan' },
	teal: { hex: '#0f8a6d', ru: 'бирюзовый', en: 'teal' },
	green: { hex: '#2e8b2e', ru: 'зелёный', en: 'green' },
	olive: { hex: '#7a8a12', ru: 'оливковый', en: 'olive' },
	amber: { hex: '#b97a00', ru: 'янтарный', en: 'amber' },
	orange: { hex: '#d1601f', ru: 'оранжевый', en: 'orange' },
	red: { hex: '#c2331f', ru: 'красный', en: 'red' },
	pink: { hex: '#c2337f', ru: 'розовый', en: 'pink' },
	purple: { hex: '#7a3fd1', ru: 'фиолетовый', en: 'purple' },
	brown: { hex: '#7a5230', ru: 'коричневый', en: 'brown' },
	black: { hex: '#20242b', ru: 'чёрный', en: 'black' }
};
const AUTO_COLORS = ['blue', 'teal', 'purple', 'orange', 'pink', 'green', 'cyan', 'amber', 'brown', 'red', 'olive'];

export const FRAMES: Frame[] = ['circle', 'square', 'diamond', 'none'];
export const FILLS: Fill[] = ['solid', 'outline'];

/** A glyph as text: its first letter or digit run, upper case — «Модель A · 2027-Q1» → «М» */
export function firstLetter(name: string): string {
	const m = name.trim().match(/[\p{L}\p{N}]/u);
	return m ? m[0].toUpperCase() : '•';
}

/** What a thing looks like before the owner chose anything */
export function autoMark(type: MarkType, id: number, name: string): Pick<MarkDef, 'glyph' | 'color' | 'frame' | 'fill'> {
	return {
		glyph: firstLetter(name),
		color: AUTO_COLORS[(id + (type === 'group' ? 4 : 0)) % AUTO_COLORS.length],
		frame: type === 'portfolio' ? 'circle' : type === 'strategy' ? 'diamond' : 'square',
		fill: 'solid'
	};
}

export const isIcon = (glyph: string) => glyph.startsWith('i:');
/** letters and digits are drawn as text in the mark's colour; anything else is a picture (an emoji) */
export const isText = (glyph: string) => !isIcon(glyph) && /^[\p{L}\p{N}.+\-%№#&]+$/u.test(glyph);

/** A glyph the owner typed: trimmed, at most three signs (an emoji with its joiners counts as one) */
export function cleanGlyph(v: unknown): string | null {
	const s = typeof v === 'string' ? v.trim() : '';
	if (!s) return null;
	if (isIcon(s)) return /^i:[a-z0-9-]{1,40}$/.test(s) ? s : null;
	const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((x) => x.segment);
	return parts.slice(0, 3).join('');
}

const STATE: Record<MarkState, [string, string]> = {
	hold: ['в портфеле', 'held'],
	plan_buy: ['хочу купить', 'want to buy'],
	plan_sell: ['в портфеле · хочу продать', 'held · want to sell'],
	open: ['открытая гипотеза', 'open hypothesis']
};

/** The hint of a mark next to a security: «Основной: в портфеле», «ИИ-корзина: открытая гипотеза ×2» */
export function markText(d: MarkDef, m: SecurityMark | null, en = false): string {
	// a strategy's sign says what the shares were bought for
	if (d.type === 'strategy') return [`${en ? 'Strategy' : 'Стратегия'}: ${d.name}`, d.label].filter(Boolean).join(' — ');
	const what = m ? STATE[m.s][en ? 1 : 0] + (m.n && m.n > 1 ? ` ×${m.n}` : '') : '';
	const head = d.type === 'system' ? (m ? '' : d.name) : d.name;
	return [head && what ? `${head}: ${what}` : head || what.charAt(0).toUpperCase() + what.slice(1), d.label].filter(Boolean).join(' — ');
}

// ── the bank ────────────────────────────────────────────────────────────────────────────────────────────

/** Ready letters and numbers: quarters, halves, months, years */
export const TEXT_BANK: { ru: string; en: string; items: string[] }[] = [
	{ ru: 'Кварталы и полугодия', en: 'Quarters and halves', items: ['Q1', 'Q2', 'Q3', 'Q4', '1К', '2К', '3К', '4К', 'H1', 'H2'] },
	{ ru: 'Месяцы', en: 'Months', items: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'] },
	{ ru: 'Годы', en: 'Years', items: ['25', '26', '27', '28', '29', '30'] },
	{ ru: 'Знаки', en: 'Signs', items: ['$', '₪', '€', '%', '+', '−', '!', '?', '№', '★', '▲', '▼', '●', '■', '◆'] }
];

const flag = (cc: string) => String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
const FLAGS =
	'US IL GB DE FR JP CN IN CA AU CH NL SE NO DK FI ES IT PT IE AT BE PL CZ GR TR RU UA KR TW HK SG TH VN ID MY PH NZ BR MX AR CL CO PE ZA EG NG SA AE QA KW EU'.split(' ');

/** Pictures: flags of the markets, seasons, sectors, signs. Any other emoji can be typed from the keyboard. */
export const EMOJI_BANK: { ru: string; en: string; items: string[] }[] = [
	{ ru: 'Флаги', en: 'Flags', items: FLAGS.map(flag) },
	{ ru: 'Сезоны и время', en: 'Seasons and time', items: ['🌱', '☀️', '🍂', '❄️', '🌙', '🌅', '⏳', '📅', '🕐', '🔁'] },
	{ ru: 'Цвета', en: 'Colours', items: ['🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '🟤', '⚫', '⚪', '🟥', '🟧', '🟨', '🟩', '🟦', '🟪'] },
	{ ru: 'Деньги и рынок', en: 'Money and market', items: ['💰', '💵', '🏦', '📈', '📉', '📊', '🎯', '💎', '🛡️', '⚖️', '🧾', '🪙', '🏆', '🎲', '🔒'] },
	{ ru: 'Отрасли', en: 'Sectors', items: ['🤖', '💻', '📱', '🧠', '🔋', '⚡', '🛢️', '⛏️', '☢️', '🌾', '💊', '🧬', '🏥', '🏠', '🏗️', '🏭', '🚗', '✈️', '🚢', '🚀', '🛰️', '🛒', '👕', '🍔', '🎮', '🎬', '📡', '🔬', '🧪', '💧'] },
	{ ru: 'Сигналы', en: 'Signals', items: ['⭐', '🔥', '⚠️', '❗', '❓', '✅', '❌', '👀', '🔔', '⚓', '🧊', '🌋', '🌈', '🍀', '☂️'] }
];

/**
 * Names of the line icons kept for strategies alone (1.12.2026), by what a strategy is: its term, its income, growth, swing, a basket,
 * calm. No portfolio or group can take one, so the picture itself says «a strategy».
 */
export const STRATEGY_ICONS: { ru: string; en: string; items: string[] }[] = [
	{ ru: 'Срок', en: 'Term', items: ['calendar-range', 'calendar-clock', 'calendar-sync', 'milestone', 'turtle', 'rabbit'] },
	{ ru: 'Доход', en: 'Income', items: ['hand-coins', 'badge-percent', 'banknote-arrow-up', 'egg', 'vault', 'nut'] },
	{ ru: 'Рост и долгосрок', en: 'Growth and long term', items: ['mountain-snow', 'trees', 'sailboat', 'flower-2', 'clover', 'chart-spline'] },
	{ ru: 'Свинг и спекуляция', en: 'Swing and speculation', items: ['activity', 'audio-waveform', 'dices', 'swords', 'tornado', 'arrow-up-down', 'shuffle', 'fishing-hook'] },
	{ ru: 'Индекс и корзины', en: 'Index and baskets', items: ['layers-2', 'boxes', 'blocks', 'chart-no-axes-combined', 'magnet', 'gauge'] },
	{ ru: 'Покой и защита', en: 'Calm and defence', items: ['armchair', 'bed', 'house-plus'] },
];
export const STRATEGY_ONLY = new Set(STRATEGY_ICONS.flatMap((g) => g.items));
