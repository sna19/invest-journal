import type Database from 'better-sqlite3';
import { autoMark, cleanGlyph, COLORS, FILLS, FRAMES, STRATEGY_ONLY, type Fill, type Frame, type MarkDef, type MarkType, type SecurityMark } from '../marks.js';
import { trades, unitFactor, type Split } from '../portfolio.js';
import { heldByStrategy } from '../strategies.js';
import { dividendYields } from './divYield.js';
import { InputError } from './journal.js';

/** Marks (30.11.2026): what each thing's sign is, and which signs stand next to which security. */

/** The signs the app itself gives: an open hypothesis outside any shown group, and the kinds of a signal */
export const SYSTEM: { id: number; code: string; name: string; glyph: string; color: string; frame: Frame; fill: Fill }[] = [
	{ id: 1, code: 'hyp', name: 'Открытая гипотеза', glyph: 'Г', color: 'slate', frame: 'square', fill: 'solid' },
	{ id: 2, code: 'recommendation', name: 'Рекомендация', glyph: 'i:circle-check', color: 'green', frame: 'none', fill: 'solid' },
	{ id: 3, code: 'target', name: 'Целевая цена', glyph: 'i:target', color: 'blue', frame: 'none', fill: 'solid' },
	{ id: 4, code: 'opinion', name: 'Мнение', glyph: 'i:lightbulb', color: 'amber', frame: 'none', fill: 'solid' },
	{ id: 5, code: 'news', name: 'Новость', glyph: 'i:newspaper', color: 'slate', frame: 'none', fill: 'solid' },
	{ id: 6, code: 'dividend', name: 'Высокие дивиденды', glyph: 'i:coins', color: 'teal', frame: 'none', fill: 'solid' }
];
export const HYP = 'system:1';

interface Row {
	ownerType: MarkType;
	ownerId: number;
	glyph: string | null;
	color: string | null;
	frame: Frame | null;
	fill: Fill | null;
	label: string | null;
	show: number | null;
}

export function listMarks(app: Database.Database): MarkDef[] {
	const rows = app.prepare('select owner_type as ownerType, owner_id as ownerId, glyph, color, frame, fill, label, show from marks').all() as Row[];
	const own = new Map(rows.map((r) => [`${r.ownerType}:${r.ownerId}`, r]));
	const def = (type: MarkType, id: number, name: string, base: Pick<MarkDef, 'glyph' | 'color' | 'frame' | 'fill'>, shown: boolean): MarkDef => {
		const r = own.get(`${type}:${id}`);
		return {
			key: `${type}:${id}`,
			type,
			id,
			name,
			glyph: r?.glyph ?? base.glyph,
			// a strategy has one colour, its own (strategies.color): the bar, the jug and the sign agree
			color: type !== 'strategy' && r?.color && r.color in COLORS ? r.color : base.color,
			frame: r?.frame ?? base.frame,
			fill: r?.fill ?? base.fill,
			label: r?.label ?? null,
			show: r?.show === null || r?.show === undefined ? shown : r.show === 1,
			auto: !r || (r.glyph === null && r.color === null && r.frame === null && r.fill === null)
		};
	};
	// by default: real portfolios and the owner's own virtual ones — yes; a source's automatic portfolio and a
	// model's group of a period — no: they hold dozens of securities and would stand next to everything
	const portfolios = app.prepare(`select id, name, kind, auto_source_id as auto from portfolios where archived_at is null order by kind = 'virtual', auto_source_id is not null, sort_order, id`).all() as { id: number; name: string; kind: string; auto: number | null }[];
	const groups = app.prepare('select id, name, auto_key as auto from hypothesis_groups order by sort_order, id desc').all() as { id: number; name: string; auto: string | null }[];
	const strategies = app.prepare('select id, name, color from strategies where archived_at is null order by sort_order, id').all() as { id: number; name: string; color: string | null }[];
	return [
		...portfolios.map((p) => def('portfolio', p.id, p.name, autoMark('portfolio', p.id, p.name), p.auto === null)),
		...strategies.map((x) => def('strategy', x.id, x.name, { ...autoMark('strategy', x.id, x.name), ...(x.color && x.color in COLORS ? { color: x.color } : {}) }, true)),
		...groups.map((g) => def('group', g.id, g.name, autoMark('group', g.id, g.name), g.auto === null)),
		...SYSTEM.map((s) => def('system', s.id, s.name, s, true))
	];
}

/**
 * security → its marks: the shown portfolios that hold or plan it, the strategies its held shares were bought for
 * (real portfolios; `market` gives the splits), the shown groups with an open hypothesis on it
 */
export function securityMarks(app: Database.Database, defs = listMarks(app), market?: Database.Database): Record<number, SecurityMark[]> {
	const shown = new Set(defs.filter((d) => d.show).map((d) => d.key));
	const out: Record<number, SecurityMark[]> = {};
	const add = (sec: number, m: SecurityMark) => {
		const list = (out[sec] ??= []);
		const have = list.find((x) => x.k === m.k && x.s === m.s);
		if (have) have.n = (have.n ?? 1) + 1;
		else list.push(m);
	};
	const positions = app
		.prepare(`select p.security_id as sec, p.portfolio_id as pid, p.stage from positions p join portfolios f on f.id = p.portfolio_id
		           where f.archived_at is null and p.stage in ('holding', 'plan_sell', 'plan_buy') order by f.kind = 'virtual', f.sort_order, f.id`)
		.all() as { sec: number; pid: number; stage: string }[];
	for (const p of positions) if (shown.has(`portfolio:${p.pid}`)) add(p.sec, { k: `portfolio:${p.pid}`, s: p.stage === 'holding' ? 'hold' : (p.stage as 'plan_buy' | 'plan_sell') });
	if (shown.size && defs.some((d) => d.type === 'strategy' && d.show)) {
		const held = app
			.prepare(`select p.id, p.security_id as sec, p.price_unit as unit from positions p join portfolios f on f.id = p.portfolio_id
			           where f.archived_at is null and f.kind = 'real' and p.stage in ('holding', 'plan_sell')
			             and exists (select 1 from position_events e where e.position_id = p.id and e.strategy_id is not null and e.cancelled_at is null) order by p.id`)
			.all() as { id: number; sec: number; unit: string }[];
		const evQ = app.prepare(`select id, kind, date, qty, price, fee, fx_rate as fxRate, cost_total as costTotal, reverses_event_id as reversesEventId, cancelled_at as cancelledAt,
			created_at as createdAt, strategy_id as strategyId from position_events where position_id = ? order by date, id`);
		const splitQ = market?.prepare(`select ex_date as date, ratio from market_corporate_actions where security_id = ? and kind = 'split' and ratio > 0`);
		const order = new Map(defs.filter((d) => d.type === 'strategy').map((d, i) => [d.id, i]));
		for (const p of held) {
			const evs = evQ.all(p.id) as (Parameters<typeof trades>[0][number] & { strategyId: number | null })[];
			const of = new Map(evs.map((e) => [e.id, e.strategyId]));
			const f = unitFactor(p.unit);
			const by = heldByStrategy(trades(evs, (splitQ?.all(p.sec) ?? []) as Split[], f), (id) => of.get(id) ?? null, f);
			for (const sid of [...by.keys()].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)))
				if (shown.has(`strategy:${sid}`) && !out[p.sec]?.some((m) => m.k === `strategy:${sid}`)) add(p.sec, { k: `strategy:${sid}`, s: 'hold' });
		}
	}
	const hyps = app.prepare(`select security_id as sec, group_id as gid from hypotheses where status = 'open' order by id`).all() as { sec: number; gid: number | null }[];
	const groups = new Set(defs.filter((d) => d.type === 'group').map((d) => d.id));
	for (const h of hyps) {
		// a hypothesis of a hidden group is not marked at all; one outside the groups carries the common sign
		if (h.gid !== null && groups.has(h.gid)) {
			if (shown.has(`group:${h.gid}`)) add(h.sec, { k: `group:${h.gid}`, s: 'open' });
		} else if (shown.has(HYP)) add(h.sec, { k: HYP, s: 'open' });
	}
	return out;
}

/** PUT { type, id, glyph?, color?, frame?, fill?, label?, show?, reset? } — null returns a field to its default */
export function saveMark(app: Database.Database, input: Record<string, unknown>): MarkDef {
	const type = input.type as MarkType;
	const id = Number(input.id);
	const def = listMarks(app).find((d) => d.type === type && d.id === id);
	if (!def) throw new InputError({ form: 'Такого значка нет' });
	if (input.reset === true) {
		app.prepare('delete from marks where owner_type = ? and owner_id = ?').run(type, id);
		return listMarks(app).find((d) => d.key === def.key)!;
	}
	const set: Record<string, string | number | null> = {};
	if (input.glyph !== undefined) {
		set.glyph = input.glyph === null ? null : cleanGlyph(input.glyph);
		if (input.glyph !== null && !set.glyph) throw new InputError({ form: 'Значок — до трёх букв или цифр, эмодзи или картинка из банка' });
		// the strategies' own icons stay theirs: the picture alone says «a strategy»
		if (type !== 'strategy' && typeof set.glyph === 'string' && set.glyph.startsWith('i:') && STRATEGY_ONLY.has(set.glyph.slice(2))) throw new InputError({ form: 'Этот значок — только для стратегий' });
	}
	if (input.color !== undefined) {
		if (input.color !== null && !(String(input.color) in COLORS)) throw new InputError({ form: 'Такого цвета нет' });
		// a strategy's colour is kept with the strategy
		if (type === 'strategy') app.prepare('update strategies set color = ? where id = ?').run(input.color, id);
		else set.color = input.color as string | null;
	}
	if (input.frame !== undefined) {
		if (input.frame !== null && !FRAMES.includes(input.frame as Frame)) throw new InputError({ form: 'Рамка — круг, квадрат, ромб или без рамки' });
		set.frame = input.frame as string | null;
	}
	if (input.fill !== undefined) {
		if (input.fill !== null && !FILLS.includes(input.fill as Fill)) throw new InputError({ form: 'Заливка — сплошная или контур' });
		set.fill = input.fill as string | null;
	}
	if (input.label !== undefined) set.label = typeof input.label === 'string' && input.label.trim() ? input.label.trim().slice(0, 200) : null;
	if (input.show !== undefined) set.show = input.show === null ? null : input.show ? 1 : 0;
	app.prepare('insert or ignore into marks (owner_type, owner_id) values (?, ?)').run(type, id);
	const cols = Object.keys(set);
	if (cols.length) app.prepare(`update marks set ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where owner_type = ? and owner_id = ?`).run(...cols.map((c) => set[c]), type, id);
	return listMarks(app).find((d) => d.key === def.key)!;
}

/** From this yield of the last 12 months a security carries the dividend mark, % (owner 30.11.2026) */
export const HIGH_DIVIDEND = 4;

/**
 * What a security is by itself, whoever holds it: a high dividend yield — the payments of 12 months over the last
 * close, or the provider's own figure where the payments are not loaded (divYield.ts, without the monthly prices).
 */
export function securityTraits(market: Database.Database, ids: number[]): Record<number, { dy: number }> {
	if (!ids.length) return {};
	const rows = market.prepare(`select security_id as id, data from ref_security_stats where security_id in (${ids.map(() => '?').join(',')})`).all(...ids) as { id: number; data: string | null }[];
	const yahoo = new Map<number, number | null>();
	for (const r of rows) {
		try {
			const d = r.data ? JSON.parse(r.data) : null;
			yahoo.set(r.id, typeof d?.dividendYield === 'number' ? d.dividendYield : null);
		} catch {
			yahoo.set(r.id, null);
		}
	}
	const out: Record<number, { dy: number }> = {};
	for (const [id, dy] of dividendYields(market, ids, () => undefined, 0, () => 'IL', (id) => yahoo.get(id) ?? null)) if (dy !== null && dy >= HIGH_DIVIDEND) out[id] = { dy };
	return out;
}
