import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * app.db — the journal: sources, articles, hypotheses and help texts. Nothing here can be rebuilt from
 * elsewhere, so this file is backed up daily. No foreign keys into market.db: a hypothesis keeps the
 * security's number and a copy of its ticker and name (spec section 14).
 */

const now = () =>
	text()
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`);

/** Spec section 8 — help texts, loaded from help/<key>.md at start; the files are the source. */
export const helpTopics = sqliteTable('help_topics', {
	key: text().primaryKey(),
	title: text().notNull(),
	bodyMd: text().notNull(),
	updatedAt: now()
});

/** Spec sections 3 and 17 — a publication, analyst or channel whose usefulness is measured. */
export const sources = sqliteTable('sources', {
	id: integer().primaryKey({ autoIncrement: true }),
	name: text().notNull().unique(),
	/** globes.co.il — a link from this domain (or its subdomain) picks the source */
	domain: text().unique(),
	/** publication | analyst | channel | own */
	kind: text().notNull().default('publication'),
	/** IL | US | any */
	market: text().notNull().default('any'),
	notes: text(),
	createdAt: now()
});

export const articles = sqliteTable(
	'articles',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		sourceId: integer()
			.notNull()
			.references(() => sources.id),
		/** the analyst or house whose call it is, not the journalist who retells it (section 17) */
		author: text(),
		/** null for an own idea */
		url: text(),
		title: text(),
		publishedAt: text(),
		readAt: text().notNull(),
		note: text(),
		createdAt: now()
	},
	(t) => [index('articles_url').on(t.url), index('articles_source').on(t.sourceId)]
);

export const hypotheses = sqliteTable(
	'hypotheses',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		articleId: integer()
			.notNull()
			.references(() => articles.id),

		// the security — its number in market.db and a copy of what it was called at the time
		securityId: integer().notNull(),
		symbol: text().notNull(),
		securityName: text().notNull(),
		exchangeCode: text().notNull(),
		currency: text().notNull(),
		/** USD | ILS | ILA — the unit of entry, exit and target prices */
		priceUnit: text().notNull(),

		// entered by the user; locked after saving (section 6)
		/** recommendation | target | opinion | news (section 17) */
		signalType: text().notNull(),
		/** long | short */
		direction: text().notNull(),
		/** article | mine — «news» is always «mine» */
		directionSource: text().notNull(),
		thesis: text().notNull(),
		/** optional (section 17); calibration uses only filled ones */
		confidencePct: integer(),
		invalidation: text().notNull(),
		/** sim | real; sim by default */
		mode: text().notNull().default('sim'),
		horizonDate: text().notNull(),
		/** article | default (3 months when the article names no term) */
		horizonSource: text().notNull(),
		targetPrice: real(),
		amount: real(),

		// editable at any time
		tags: text(),
		note: text(),

		// fixed by the app when saving; the price comes with stage 3 («ожидает цену» until then)
		createdAt: now(),
		entryDate: text().notNull(),
		entryPrice: real(),
		benchmarkId: integer().notNull(),
		benchmarkSymbol: text().notNull(),
		benchmarkEntry: real(),
		/** the trading day whose close is the entry: the first one from entry_date (section 6) */
		entryPriceDate: text(),

		// the current result of an open hypothesis, refreshed by the daily job
		lastDate: text(),
		lastPrice: real(),
		benchmarkLast: real(),
		currentReturnPct: real(),
		currentBenchmarkReturnPct: real(),
		currentExcessPct: real(),
		/** why an open hypothesis whose term has come is not closed yet, and the price problem it waits for */
		waitReason: text(),
		waitIssueId: integer(),

		// fixed by the app when closing
		/** open | closed | closed_early | cancelled */
		status: text().notNull().default('open'),
		exitDate: text(),
		exitPrice: real(),
		benchmarkExit: real(),
		returnPct: real(),
		benchmarkReturnPct: real(),
		excessPct: real(),
		/** hit | miss */
		outcome: text(),
		cancelledAt: text(),

		// written by the user after closing
		lesson: text(),
		closeReason: text(),

		/** the quarterly model's version that recorded it (T-009); null — a hypothesis entered by hand */
		modelVersionId: integer(),
		/** the group it stands in (30.11.2026); not a locked field — a group is a folder until it gets a criterion */
		groupId: integer()
	},
	(t) => [index('hypotheses_status').on(t.status, t.horizonDate), index('hypotheses_article').on(t.articleId)]
);

/**
 * Groups of hypotheses (owner's request 30.11.2026): a strategy is tested by a basket, not by one share. One
 * level, a hypothesis stands in one group at most. `autoKey` — a group a model made for its own period
 * (the same text as the tags of its hypotheses: «модель A, 2027-Q1»), so that the next record finds it.
 */
export const hypothesisGroups = sqliteTable(
	'hypothesis_groups',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		name: text().notNull(),
		note: text(),
		/**
		 * 3.12.2026: the group's period, set while it is prepared («группа гипотез на следующий год — определить,
		 * когда её начало и конец; тогда группа повлияет на каждую гипотезу внутри неё»): a hypothesis recorded into
		 * the group enters at `startDate` (today, if the start has passed) and ends at `endDate`. Null — no period.
		 */
		startDate: text(),
		endDate: text(),
		autoKey: text(),
		sortOrder: integer().notNull().default(0),
		createdAt: now()
	},
	(t) => [uniqueIndex('hypothesis_groups_auto').on(t.autoKey)]
);

/**
 * Marks (30.11.2026): the sign of a portfolio or a group of hypotheses, shown next to its securities everywhere.
 * A row is the owner's choice; a thing without a row has an automatic mark (lib/marks.ts).
 */
export const marks = sqliteTable(
	'marks',
	{
		/** portfolio | group | system */
		ownerType: text().notNull(),
		ownerId: integer().notNull(),
		glyph: text(),
		color: text(),
		/** circle | square | none */
		frame: text(),
		/** solid | outline */
		fill: text(),
		label: text(),
		/** 1 | 0; null — by default (lib/server/marks.ts) */
		show: integer(),
		updatedAt: now()
	},
	(t) => [primaryKey({ columns: [t.ownerType, t.ownerId] })]
);

// ── Spec section 18 — portfolios: a history of events, positions and returns are computed from it ─────────

export const portfolios = sqliteTable(
	'portfolios',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		name: text().notNull().unique(),
		/** real | virtual */
		kind: text().notNull().default('real'),
		/** USD | ILS — the currency the broker shows the total in; chosen at creation, never changes (section 18) */
		currency: text().notNull().default('ILS'),
		/** the source whose hypotheses this virtual portfolio buys by itself (section 18) */
		autoSourceId: integer().references(() => sources.id),
		/** the sum an automatic portfolio puts into each hypothesis, in the portfolio's currency */
		autoAmountIls: real().notNull().default(10000),
		/**
		 * T-012, a model's portfolio: 1 — «hold if chosen again» (a share chosen for the next quarter is not sold and
		 * bought again), 0 — without the rule (variant C keeps both, to compare)
		 */
		autoHold: integer().notNull().default(1),
		/** for reference only, as the broker shows it («мас лешалем»): entered by hand, not computed */
		taxAccrued: real(),
		sortOrder: integer().notNull().default(0),
		createdAt: now(),
		archivedAt: text()
	},
	(t) => [uniqueIndex('portfolios_auto_source_currency_hold').on(t.autoSourceId, t.currency, t.autoHold)]
);

export const positions = sqliteTable(
	'positions',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		portfolioId: integer()
			.notNull()
			.references(() => portfolios.id),
		// the security — its number in market.db and a copy of what it was called (as in hypotheses)
		securityId: integer().notNull(),
		symbol: text().notNull(),
		securityName: text().notNull(),
		exchangeCode: text().notNull(),
		/** USD | ILS */
		currency: text().notNull(),
		/** USD | ILS | ILA — the unit of prices in the events */
		priceUnit: text().notNull(),
		/** watch | plan_buy | holding | plan_sell | closed — computed from the events, kept for lists */
		stage: text().notNull().default('watch'),
		openedAt: text().notNull(),
		closedAt: text(),
		createdAt: now()
	},
	(t) => [index('positions_portfolio').on(t.portfolioId, t.stage)]
);

export const positionEvents = sqliteTable(
	'position_events',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		positionId: integer()
			.notNull()
			.references(() => positions.id),
		/**
		 * watch | plan_buy | buy | plan_sell | sell | drop | note | reverse;
		 * opening («Перенесено»: a position bought before the portfolio was kept — qty and the price on that day);
		 * basis (the purchase cost of an opening, added later: `price` = average price, or `costTotal`)
		 */
		kind: text().notNull(),
		date: text().notNull(),
		/** buy, sell */
		qty: real(),
		/** buy, sell: the price paid; plan_buy, plan_sell: the wanted price — in the position's price unit */
		price: real(),
		/** USD | ILS — of price, fee and amount */
		currency: text().notNull(),
		fee: real(),
		/** ILS per one unit of `currency` on `date` (1 for ILS) */
		fxRate: real(),
		/** plan_buy: the sum to put in */
		amount: real(),
		/** opening / basis: the whole purchase cost of the position, in the portfolio's currency (as the broker shows it) */
		costTotal: real(),
		note: text(),
		hypothesisId: integer().references(() => hypotheses.id),
		/** T-020: a trade made from a model's candidate card — the model's version (its variant and parameters) */
		modelVersionId: integer(),
		/** reverse: the event it cancels (storno); both stay in the history */
		reversesEventId: integer(),
		/** written by the app (an automatic portfolio), not by a person */
		auto: integer({ mode: 'boolean' }).notNull().default(false),
		/**
		 * The investment strategy (1.12.2026): of a buy or an opening — the strategy these shares were bought for;
		 * of a sell — the strategy they are sold from (null — in the order of the purchases). The same security can
		 * be held for two strategies, as two purchases.
		 */
		strategyId: integer(),
		/**
		 * 18.12.2026, owner: «докупки от дивидендов… это очень крутая вещь, чтобы отслеживать, что дивиденды работают»
		 * — of a buy: what paid for it; 'dividends' — the dividends received (reinvested), null — the money as usual
		 */
		funding: text(),
		/** an input error undone within 24 hours */
		cancelledAt: text(),
		createdAt: now()
	},
	(t) => [index('position_events_position').on(t.positionId, t.date), index('position_events_hypothesis').on(t.hypothesisId)]
);

/**
 * Investment strategies (owner's request 1.12.2026): the lasting ways the money is invested — the quarterly model,
 * dividends, long-term funds, swing trades. Every purchase belongs to one; each is a small portfolio of its own
 * with a return, a share of the whole and a budget.
 */
export const strategies = sqliteTable('strategies', {
	id: integer().primaryKey({ autoIncrement: true }),
	name: text().notNull(),
	/** the kind of trade a purchase of this strategy has by default: model | spec | null */
	planKind: text(),
	/** its budget: a share of the invested money, % */
	targetPct: real(),
	/** target — a share to hold; max — a ceiling not to pass (a speculation budget) */
	targetKind: text().notNull().default('target'),
	/** a palette key of the app's marks (lib/marks.ts) */
	color: text(),
	note: text(),
	/** 3.12.2026: the tactic «докупать на падениях» — what is held for this strategy is watched for dips (lib/server/dips.ts) */
	dipOn: integer().notNull().default(0),
	/** 4.12.2026: a step of a dip waits for the fall to stop — the price settled back over EMA50 — before it says «buy» */
	dipWait: integer().notNull().default(0),
	/** 3.12.2026: the tactic «забирать прибыль» — ladder | swing | rebalance | null (lib/server/takes.ts) */
	takeKind: text(),
	/** 4.12.2026: the tactic «смена тренда» — long (EMA50/200: add on a turn up) | swing (EMA20/50: leave on a turn down) | null (lib/trend.ts) */
	trendKind: text(),
	sortOrder: integer().notNull().default(0),
	archivedAt: text(),
	createdAt: now()
});

export const cashEvents = sqliteTable(
	'cash_events',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		portfolioId: integer()
			.notNull()
			.references(() => portfolios.id),
		/** deposit | withdraw | convert | dividend | fee | tax | reverse */
		kind: text().notNull(),
		date: text().notNull(),
		/** always positive; the kind gives the sign (convert: the sum given away) */
		amount: real().notNull(),
		/** USD | ILS */
		currency: text().notNull(),
		/** convert: the sum received and its currency; the deal's rate = amount / toAmount, bank fee included */
		toAmount: real(),
		toCurrency: text(),
		fxRate: real(),
		note: text(),
		/** a dividend or a fee of a position */
		positionId: integer().references(() => positions.id),
		reversesEventId: integer(),
		auto: integer({ mode: 'boolean' }).notNull().default(false),
		cancelledAt: text(),
		createdAt: now()
	},
	(t) => [index('cash_events_portfolio').on(t.portfolioId, t.date)]
);

// ── Spec section 21 — the quarterly model (T-009) ───────────────────────────────────────────────────────────

/** the parameters of each variant as the user set them on the model screen (JSON, see model/quarterly.ts) */
export const modelSettings = sqliteTable('model_settings', {
	/** A | B */
	variant: text().primaryKey(),
	params: text().notNull(),
	updatedAt: now()
});

/**
 * A set of parameters the model recorded hypotheses with: the hypotheses refer to it, and statistics are kept per
 * version — a change of parameters is a new version whose results are not mixed with the earlier ones.
 */
export const modelVersions = sqliteTable('model_versions', {
	id: integer().primaryKey({ autoIncrement: true }),
	variant: text().notNull(),
	params: text().notNull(),
	sourceId: integer()
		.notNull()
		.references(() => sources.id),
	createdAt: now()
});

/** a quarter the model has recorded hypotheses for — once per variant and quarter */
export const modelQuarters = sqliteTable(
	'model_quarters',
	{
		variant: text().notNull(),
		/** 2027-Q1 */
		quarter: text().notNull(),
		versionId: integer()
			.notNull()
			.references(() => modelVersions.id),
		hypotheses: integer().notNull(),
		recordedAt: now()
	},
	(t) => [primaryKey({ columns: [t.variant, t.quarter] })]
);

/**
 * T-012: a model's position carried into the next quarter by «hold if chosen again» — the next hypothesis on the
 * same share takes the position of the one that closed, without a sale and a purchase
 */
export const autoCarries = sqliteTable(
	'auto_carries',
	{
		portfolioId: integer()
			.notNull()
			.references(() => portfolios.id),
		hypothesisId: integer()
			.notNull()
			.references(() => hypotheses.id),
		positionId: integer()
			.notNull()
			.references(() => positions.id),
		fromHypothesisId: integer()
			.notNull()
			.references(() => hypotheses.id),
		createdAt: now()
	},
	(t) => [primaryKey({ columns: [t.portfolioId, t.hypothesisId] })]
);

/** a user's own settings, key → value (T-023: «employer» — the symbol of the employer's share, the job's risk) */
export const userSettings = sqliteTable('user_settings', {
	key: text().primaryKey(),
	value: text().notNull(),
	updatedAt: now()
});

/** T-023: a saved «Что если?» scenario — the securities, the amount and where the money comes from */
export const riskScenarios = sqliteTable('risk_scenarios', {
	id: integer().primaryKey({ autoIncrement: true }),
	portfolioId: integer()
		.notNull()
		.references(() => portfolios.id),
	name: text().notNull(),
	/** JSON: { adds: [{ securityId, symbol }], amountPct, source: 'cash' | positionSecurityId } */
	data: text().notNull(),
	createdAt: now()
});

/**
 * The securities the owner picked (owner's request 26.11.2026): a model's candidate opened from the model is picked by
 * that, any card can be picked with ☆. They stay first in the model's list and are compared on «Отмеченные».
 */
export const shortlist = sqliteTable('shortlist', {
	securityId: integer().primaryKey(),
	/** where it was picked: «модель A Q1», «карточка» */
	origin: text(),
	addedAt: now(),
	/**
	 * 4.12.2026: a flag instead of the plain star — one of six colours (lib/flags.ts), each meaning what the owner
	 * decides («ждёт SMA200», «готова к покупке»). Null — a plain star. `flagAt` — since when it flies: the list
	 * shows what the price has done since.
	 */
	flag: text(),
	flagAt: text()
});

/**
 * Lists of the picked (owner 3.12.2026: «отмеченные можно организовывать по спискам, давать спискам имена,
 * добавлять и убирать… из списков потом легче создавать гипотезу; весь список — в запись дневника»). A list is a
 * named part of the picked: a security put on a list is picked by that, an unpicked one leaves its lists.
 */
export const pickLists = sqliteTable('pick_lists', {
	id: integer().primaryKey({ autoIncrement: true }),
	name: text().notNull(),
	sortOrder: integer().notNull().default(0),
	createdAt: now()
});
export const pickListItems = sqliteTable(
	'pick_list_items',
	{
		listId: integer()
			.notNull()
			.references(() => pickLists.id, { onDelete: 'cascade' }),
		securityId: integer().notNull(),
		addedAt: now()
	},
	(t) => [primaryKey({ columns: [t.listId, t.securityId] })]
);

// ── T-015 — trade discipline: the exit conditions of a trade, the review at a sale, the owner's rules ──────────

/**
 * The conditions of a position's trade — kept as versions: a purchase, a «Пересмотрел» or a later fill (a carried-over
 * position) adds a row, the newest row is the current one. The row of a purchase points at its event: «доля сделок
 * с условием выхода» is counted on those.
 */
export const tradePlans = sqliteTable(
	'trade_plans',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		positionId: integer()
			.notNull()
			.references(() => positions.id),
		/** the buy / plan_buy event it came with; null — filled or changed later from the card */
		eventId: integer(),
		/** model | hypothesis | own | spec */
		kind: text().notNull(),
		thesis: text(),
		/** «что докажет, что я неправ» */
		wrongIf: text(),
		/** prices in the position's price unit */
		stop: real(),
		target: real(),
		reviewDate: text(),
		/** saved «без стопа»: why — the position gets the mark */
		noStopReason: text(),
		/** «Пересмотрел»: why the conditions changed */
		reason: text(),
		createdAt: now()
	},
	(t) => [index('trade_plans_position').on(t.positionId)]
);

/** The short review at a sale: the reason of the exit and whether the rule was kept */
export const tradeReviews = sqliteTable('trade_reviews', {
	/** the sell event */
	eventId: integer().primaryKey(),
	/** stop | target | model | thesis_broken | changed_mind */
	reason: text().notNull(),
	/** 1 — the rule was kept */
	followed: integer().notNull(),
	createdAt: now()
});

/** «Мои правила»: an editable list; the first three come with the migration */
export const rules = sqliteTable('rules', {
	id: integer().primaryKey({ autoIncrement: true }),
	/** the rule itself, one line — its heading */
	text: text().notNull(),
	/** the context under the heading (30.11.2026): rich text, sanitised as the diary's (richtext.ts) */
	body: text(),
	sortOrder: integer().notNull().default(0),
	createdAt: now()
});

/** T-015, Web Push: a device that allowed notifications (the home-screen app on an iPhone, a browser) */
export const pushSubscriptions = sqliteTable('push_subscriptions', {
	endpoint: text().primaryKey(),
	p256dh: text().notNull(),
	auth: text().notNull(),
	/** what the device said it is — to tell the devices apart in the settings */
	device: text(),
	createdAt: now()
});

/** a signal already sent: `<kind>|<position>|<conditions version>` — each is sent once */
export const pushSent = sqliteTable('push_sent', {
	key: text().primaryKey(),
	sentAt: now()
});

// ── T-032 «Дневник и решения» (spec section 23), 11а: the core ──────────────────────────────────────────────────

/** Д-01: everything the owner writes is one entry — a note to a trade, an observation, a thought, a day's record */
export const journalEntries = sqliteTable(
	'journal_entries',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		/** when it was written — for a moved-in old note, its own date */
		createdAt: now(),
		/** note | observation | decision | conclusion */
		kind: text().notNull().default('note'),
		/** the latest revision: markdown (format md) or sanitized HTML (format html, the rich editor) */
		body: text().notNull(),
		/** md | html */
		format: text().notNull().default('md'),
		/** Д-37: an observation on a hypothesis — strengthening | weakening | unchanged */
		assessment: text(),
		/** the text without marks — what the search reads */
		bodyText: text().notNull().default(''),
		/** Д-06: a continuation of or an answer to another entry */
		parentEntryId: integer(),
		/** active | archived */
		status: text().notNull().default('active'),
		/**
		 * 3.12.2026: a next step — what the owner means to do next, written so that tomorrow starts where today
		 * stopped. Open until `stepDoneAt` is set; the diary shows the open ones first.
		 */
		step: integer().notNull().default(0),
		stepDoneAt: text(),
		/** moved in from elsewhere: «event:12», «plan:3», «hyp-note:7» — the move runs once per origin */
		origin: text().unique(),
		updatedAt: now()
	},
	(t) => [index('journal_entries_created').on(t.createdAt), index('journal_entries_parent').on(t.parentEntryId)]
);

/** Д-33: every text of an entry, the first one included — an edit never loses the earlier text */
export const entryRevisions = sqliteTable(
	'entry_revisions',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		entryId: integer()
			.notNull()
			.references(() => journalEntries.id),
		body: text().notNull(),
		format: text().notNull().default('md'),
		createdAt: now()
	},
	(t) => [index('entry_revisions_entry').on(t.entryId)]
);

/**
 * Д-03: what an entry is about. object_type: security (a share, an ETF, an index), sector, industry, portfolio,
 * position, event (a trade), hypothesis, source, model_run («A|2027-Q1»); the id is kept as text.
 */
export const entryLinks = sqliteTable(
	'entry_links',
	{
		entryId: integer()
			.notNull()
			.references(() => journalEntries.id),
		objectType: text().notNull(),
		objectId: text().notNull(),
		isPrimary: integer().notNull().default(0)
	},
	(t) => [primaryKey({ columns: [t.entryId, t.objectType, t.objectId] }), index('entry_links_object').on(t.objectType, t.objectId)]
);

/** Д-05, Д-34: the moment frozen at saving, per linked security and portfolio — never changed */
export const entryContext = sqliteTable(
	'entry_context',
	{
		entryId: integer()
			.notNull()
			.references(() => journalEntries.id),
		objectType: text().notNull(),
		objectId: text().notNull(),
		/** JSON */
		data: text().notNull(),
		/** 1 — rebuilt later from the prices of that date (a moved-in old note) */
		restored: integer().notNull().default(0)
	},
	(t) => [primaryKey({ columns: [t.entryId, t.objectType, t.objectId] })]
);

/** Д-12: system tags (set by the links) and personal ones */
export const tags = sqliteTable(
	'tags',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		name: text().notNull(),
		/** stocks | etf | indices | sectors | portfolios | candidates | strategies | hypotheses | decisions | risks | comparisons | personal */
		grp: text().notNull(),
		system: integer().notNull().default(0),
		color: text()
	},
	(t) => [uniqueIndex('tags_name_group').on(t.name, t.grp)]
);

export const entryTags = sqliteTable(
	'entry_tags',
	{
		entryId: integer()
			.notNull()
			.references(() => journalEntries.id),
		tagId: integer()
			.notNull()
			.references(() => tags.id)
	},
	(t) => [primaryKey({ columns: [t.entryId, t.tagId] }), index('entry_tags_tag').on(t.tagId)]
);

/**
 * T-032 11б, Д-14 — Д-19: a decision with its own thesis entry. Built over the trade conditions (T-015): a purchase's
 * thesis is the thesis entry, «Пересмотрел» at a signal is a «hold», a sale's review is the conclusion with «Сбылось?».
 * The key fields never change after saving; within 24 hours a decision can be cancelled.
 */
export const decisions = sqliteTable(
	'decisions',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		createdAt: now(),
		/** buy | add | sell | trim | hold | skip | defer */
		type: text().notNull(),
		securityId: integer().notNull(),
		portfolioId: integer(),
		positionId: integer(),
		/** the trade it came with */
		eventId: integer(),
		/** intuition | hypothesis | model | consensus | mixed */
		basis: text().notNull(),
		/** a hypothesis's id, a model run «A|2027-Q1» */
		basisRef: text(),
		thesisEntryId: integer().notNull(),
		/** what is expected: the target, the stop, words */
		expectation: text(),
		reviewDate: text(),
		/** «Сбылось?» at the sale: yes | partly | no | early */
		outcome: text(),
		outcomeAt: text(),
		conclusionEntryId: integer(),
		/** saved with an empty «Почему» — the position is marked «без обоснования» */
		noReason: integer().notNull().default(0),
		/** the trade conditions version it stands on */
		planId: integer(),
		cancelledAt: text(),
		origin: text().unique()
	},
	(t) => [index('decisions_security').on(t.securityId), index('decisions_position').on(t.positionId)]
);

/**
 * T-032 11г, Д-27 — Д-31: a reminder to an entry or a decision — by a date, or by a condition (the price above or below a
 * level, a change over N days, a position's drawdown, N days before a report, the start of a quarter, the end of a
 * hypothesis's term). A fired one stands in «Сигналы» until it is snoozed or closed with a conclusion.
 */
export const reminders = sqliteTable(
	'reminders',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		entryId: integer()
			.notNull()
			.references(() => journalEntries.id),
		/** date | price_above | price_below | change | drawdown | report | quarter_start | horizon */
		condition: text().notNull(),
		/** JSON: { date } | { securityId, level } | { securityId, days, pct } | { positionId, pct } | { securityId, days } | {} | { hypothesisId } */
		params: text().notNull(),
		title: text().notNull(),
		/** waiting | fired | snoozed | closed */
		state: text().notNull().default('waiting'),
		/** the day it shows again after a snooze (or a date reminder's own day) */
		nextDue: text(),
		snoozes: integer().notNull().default(0),
		firedAt: text(),
		closedAt: text(),
		createdAt: now()
	},
	(t) => [index('reminders_state').on(t.state), index('reminders_entry').on(t.entryId)]
);

/** Д-31: every step of a reminder — created, fired, snoozed (until), closed (with the conclusion entry) */
export const reminderEvents = sqliteTable(
	'reminder_events',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		reminderId: integer()
			.notNull()
			.references(() => reminders.id),
		/** created | fired | snoozed | closed */
		kind: text().notNull(),
		at: now(),
		note: text()
	},
	(t) => [index('reminder_events_reminder').on(t.reminderId)]
);

/**
 * A dip not bought (3.12.2026): the step of a fall the owner chose to pass, with his reason. The key names the
 * position, the step and the day of the peak the fall is measured from — a new peak makes the steps new.
 * The same table keeps the steps of «забрать прибыль» the owner chose to hold through («take|…», lib/server/takes.ts).
 */
export const dipSkips = sqliteTable('dip_skips', {
	/** «dip|12|15|2026-08-12» */
	key: text().primaryKey(),
	reason: text(),
	createdAt: now()
});

/** the trade discipline's signals (T-015) are snoozed the same way: until a day, counted */
export const signalSnoozes = sqliteTable('signal_snoozes', {
	/** «stop|12|34» — the kind, the position, the conditions' version */
	key: text().primaryKey(),
	until: text().notNull(),
	count: integer().notNull().default(1)
});

/**
 * T-032 11в, Д-21 — Д-24: a snapshot kept in an entry — the data, not a picture: a chart, a comparison, the model's
 * candidates with the version of its parameters, a portfolio's composition, a «Что если?» result; or a photo (a file in
 * data/media). Drawn by the same components, never updated.
 */
export const snapshots = sqliteTable(
	'snapshots',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		entryId: integer()
			.notNull()
			.references(() => journalEntries.id),
		/** chart | compare | candidates | portfolio | scenario | photo */
		type: text().notNull(),
		/** JSON: what it is of — a security and a period, a model's variant and quarter, a portfolio */
		params: text().notNull(),
		/** JSON: the frozen numbers */
		data: text().notNull(),
		/** photo: the file under data/media */
		photoPath: text(),
		createdAt: now()
	},
	(t) => [index('snapshots_entry').on(t.entryId)]
);

/** T-016: a fund's composition set by hand — over what the provider gives (MAGS holds its shares through swaps) */
export const fundOverrides = sqliteTable(
	'fund_overrides',
	{
		securityId: integer().notNull(),
		/** sector | country | industry */
		kind: text().notNull(),
		/** JSON { key: weight }, weights as fractions */
		weights: text().notNull(),
		updatedAt: now()
	},
	(t) => [primaryKey({ columns: [t.securityId, t.kind] })]
);

/** T-016 «Разбор позиций»: three answers per open position, kept with their date — a history, not a field */
export const positionReviews = sqliteTable(
	'position_reviews',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		positionId: integer()
			.notNull()
			.references(() => positions.id),
		date: text().notNull(),
		thesis: text(),
		/** «купил бы сегодня по этой цене?» 1 — yes, 0 — no */
		wouldBuy: integer().notNull(),
		exitCondition: text(),
		entryId: integer(),
		createdAt: now()
	},
	(t) => [index('position_reviews_position').on(t.positionId)]
);

// ── T-021 «Защитный план»: the stops placed at the broker and the protected share by day ──────────────────

/**
 * «Я выставил у брокера»: the order the owner placed — a fixed stop-limit (stop, limit) or a trailing stop (%; its
 * level follows the highest close since it was placed, never down). A newer one replaces it (cancelledAt).
 */
export const protectionOrders = sqliteTable(
	'protection_orders',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		positionId: integer()
			.notNull()
			.references(() => positions.id),
		/** fixed | trail */
		type: text().notNull(),
		/** prices in the position's price unit */
		stop: real(),
		limitPrice: real(),
		trailPct: real(),
		/** T-035: the take-profit — a limit sale at the target (with the stop as OCO, or apart) */
		takeProfit: real(),
		/** the price when it was placed: the trailing level starts from it */
		basePrice: real(),
		qty: real(),
		setDate: text().notNull(),
		cancelledAt: text(),
		createdAt: now()
	},
	(t) => [index('protection_orders_position').on(t.positionId)]
);

/** one row a day per real portfolio: the share of its positions' value under a stop (the «Статистика» number) */
export const protectionDays = sqliteTable(
	'protection_days',
	{
		date: text().notNull(),
		portfolioId: integer().notNull(),
		protectedPct: real().notNull(),
		unprotected: integer().notNull()
	},
	(t) => [primaryKey({ columns: [t.date, t.portfolioId] })]
);

/**
 * T-033: a mark of the return's path on a held security («выдыхается», «застряла», «всплеск», «отскок») from the day
 * it appeared to the day it went away; «Пересмотрел» quiets it for 90 days.
 */
export const pathFlags = sqliteTable(
	'path_flags',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		securityId: integer().notNull(),
		flag: text().notNull(),
		since: text().notNull(),
		clearedAt: text(),
		reviewedAt: text(),
		createdAt: now()
	},
	(t) => [index('path_flags_security').on(t.securityId, t.flag)]
);

/**
 * T-035: the week's ideas to buy — what the funnel chose, why, with the plan (stop, trailing, target, size), and what
 * the owner did: bought, wants to buy, skipped (with the reason — the skipped ones are measured too).
 */
export const signalIdeas = sqliteTable(
	'signal_ideas',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		/** the run's date */
		run: text().notNull(),
		securityId: integer().notNull(),
		rank: integer().notNull(),
		score: real().notNull(),
		/** JSON: the reasons and the plan */
		data: text().notNull(),
		/** new | bought | wanted | skipped */
		status: text().notNull().default('new'),
		reason: text(),
		hypothesisId: integer(),
		createdAt: now()
	},
	(t) => [index('signal_ideas_run').on(t.run)]
);

/**
 * Owner 27.11.2026: saved charts — a security's chart with everything chosen on it (the period, the SMAs, the lines
 * shown, the shares added to compare — shown or not — and the shaded quarter), opened, changed and saved again.
 */
export const savedCharts = sqliteTable('saved_charts', {
	id: integer().primaryKey({ autoIncrement: true }),
	name: text().notNull(),
	securityId: integer().notNull(),
	/** JSON: { period, sma, shown, peers, highlight } */
	config: text().notNull(),
	createdAt: now(),
	updatedAt: now()
});
