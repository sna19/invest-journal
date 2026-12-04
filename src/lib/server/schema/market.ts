import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * market.db — market data (spec section 14). Table groups by prefix: ref_* (reference), ops_* (service);
 * market_* (prices) comes with stage 3. This file can be rebuilt from /raw, so it holds no journal data.
 */

const now = () =>
	text()
		.notNull()
		.default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`);

// ── ref ────────────────────────────────────────────────────────────────────────

export const exchanges = sqliteTable('ref_exchanges', {
	/** NASDAQ, NYSE, NYSE_AMERICAN, NYSE_ARCA, CBOE_BZX, TASE, INDEX_US */
	code: text().primaryKey(),
	name: text().notNull(),
	country: text().notNull(),
	currency: text().notNull(),
	timezone: text().notNull()
});

export const securities = sqliteTable(
	'ref_securities',
	{
		/** permanent internal number: does not change when the ticker changes */
		id: integer().primaryKey({ autoIncrement: true }),
		exchangeCode: text()
			.notNull()
			.references(() => exchanges.code),
		/** stock | etf | index */
		type: text().notNull(),
		/** current ticker (history in ref_security_symbols) — kept here for search */
		symbol: text().notNull(),
		nameEn: text().notNull(),
		nameHe: text(),
		isin: text(),
		currency: text().notNull(),
		/** USD | ILS | ILA (agorot) */
		priceUnit: text().notNull(),
		listedAt: text(),
		delistedAt: text(),
		active: integer({ mode: 'boolean' }).notNull().default(true),
		isBenchmark: integer({ mode: 'boolean' }).notNull().default(false),
		/** added by hand for a portfolio (an ETF UCITS on the LSE): not in the search, not in models (section 18) */
		manual: integer({ mode: 'boolean' }).notNull().default(false),
		/** null — not tried yet; ok — the price provider knows it; none — it does not («нет цен») */
		priceStatus: text(),
		/** lower-case «symbol name_en name_he» for the search field */
		search: text().notNull(),
		updatedAt: now()
	},
	(t) => [index('ref_securities_symbol').on(t.symbol), index('ref_securities_exchange').on(t.exchangeCode, t.active)]
);

export const securitySymbols = sqliteTable(
	'ref_security_symbols',
	{
		securityId: integer()
			.notNull()
			.references(() => securities.id),
		symbol: text().notNull(),
		validFrom: text().notNull(),
		/** null while the ticker is current */
		validTo: text()
	},
	(t) => [primaryKey({ columns: [t.securityId, t.validFrom] })]
);

export const providerSymbols = sqliteTable(
	'ref_provider_symbols',
	{
		securityId: integer()
			.notNull()
			.references(() => securities.id),
		/** nasdaqtrader | tase | yahoo */
		providerCode: text().notNull(),
		providerSymbol: text().notNull()
	},
	(t) => [
		primaryKey({ columns: [t.securityId, t.providerCode] }),
		uniqueIndex('ref_provider_symbols_lookup').on(t.providerCode, t.providerSymbol)
	]
);

export const tradingDays = sqliteTable(
	'ref_trading_days',
	{
		exchangeCode: text().notNull(),
		date: text().notNull()
	},
	(t) => [primaryKey({ columns: [t.exchangeCode, t.date] })]
);

// ── ops ────────────────────────────────────────────────────────────────────────

export const providers = sqliteTable('ops_providers', {
	code: text().primaryKey(),
	name: text().notNull(),
	/** listings | prices | actions — comma-separated */
	dataKind: text().notNull(),
	/** requests per second, a soft limit */
	rateLimit: integer(),
	enabled: integer({ mode: 'boolean' }).notNull().default(true),
	priority: integer().notNull().default(0)
});

export const ingestRuns = sqliteTable(
	'ops_ingest_runs',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		/** listings | prices | actions | history | gaps */
		job: text().notNull(),
		providerCode: text().notNull(),
		startedAt: now(),
		finishedAt: text(),
		/** running | ok | suspicious | error */
		status: text().notNull().default('running'),
		rowsReceived: integer().notNull().default(0),
		rowsAdded: integer().notNull().default(0),
		rowsUpdated: integer().notNull().default(0),
		error: text()
	},
	(t) => [index('ops_ingest_runs_job').on(t.job, t.startedAt)]
);

export const ingestTasks = sqliteTable(
	'ops_ingest_tasks',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		job: text().notNull(),
		securityId: integer().notNull(),
		periodFrom: text().notNull(),
		periodTo: text().notNull(),
		/** queued | running | done | failed */
		status: text().notNull().default('queued'),
		attempts: integer().notNull().default(0),
		lastError: text(),
		updatedAt: now()
	},
	(t) => [index('ops_ingest_tasks_status').on(t.status, t.job)]
);

export const rawFiles = sqliteTable('ops_raw_files', {
	id: integer().primaryKey({ autoIncrement: true }),
	runId: integer()
		.notNull()
		.references(() => ingestRuns.id),
	providerCode: text().notNull(),
	/** path under RAW_DIR */
	path: text().notNull(),
	sha256: text().notNull(),
	bytes: integer().notNull(),
	createdAt: now()
});

export const qualityIssues = sqliteTable(
	'ops_quality_issues',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		runId: integer(),
		securityId: integer(),
		date: text(),
		rule: text().notNull(),
		detail: text(),
		/** the refused price row (JSON), so that «Цена верна» can put it back */
		payload: text(),
		/** open | known | resolved | confirmed (a person said the price is right) | rejected (a person said it is wrong) */
		status: text().notNull().default('open'),
		createdAt: now()
	},
	(t) => [index('ops_quality_issues_status').on(t.status)]
);

/** Key-value settings of the data subsystem, e.g. ring = 1 | 2 | 3 (spec section 14). */
export const settings = sqliteTable('ops_settings', {
	key: text().primaryKey(),
	value: text().notNull()
});

// ── market ─────────────────────────────────────────────────────────────────────

/** Daily prices as the provider gave them (Yahoo: already adjusted for splits, not for dividends). */
export const pricesDaily = sqliteTable(
	'market_prices_daily',
	{
		securityId: integer().notNull(),
		date: text().notNull(),
		open: real(),
		high: real(),
		low: real(),
		close: real().notNull(),
		volume: real(),
		providerCode: text().notNull(),
		runId: integer()
	},
	(t) => [primaryKey({ columns: [t.securityId, t.date] })]
);

export const corporateActions = sqliteTable(
	'market_corporate_actions',
	{
		securityId: integer().notNull(),
		exDate: text().notNull(),
		/** dividend | split */
		kind: text().notNull(),
		/** split: new shares per old one (10 for 10:1) */
		ratio: real(),
		/** dividend per share, in the security's price unit */
		amount: real(),
		providerCode: text().notNull()
	},
	(t) => [primaryKey({ columns: [t.securityId, t.exDate, t.kind] })]
);

/**
 * Cumulative dividend factor: prices strictly before `date` are multiplied by `factor`. Recomputed only for a
 * security that got a new action. Splits need no factor: the provider's prices are split-adjusted already.
 */
export const adjustmentFactors = sqliteTable(
	'market_adjustment_factors',
	{
		securityId: integer().notNull(),
		date: text().notNull(),
		factor: real().notNull()
	},
	(t) => [primaryKey({ columns: [t.securityId, t.date] })]
);

/**
 * Spec section 18 — daily exchange rate for portfolios: ILS per one unit of the base currency.
 * USD/ILS — the Bank of Israel representative rate (published on Israeli business days).
 */
export const fxDaily = sqliteTable(
	'market_fx_daily',
	{
		/** USD/ILS */
		pair: text().notNull(),
		date: text().notNull(),
		rate: real().notNull(),
		providerCode: text().notNull(),
		runId: integer()
	},
	(t) => [primaryKey({ columns: [t.pair, t.date] })]
);

/**
 * Live quotes (owner's request, 19.11.2026): the last price of each security of an open position and the dollar
 * rate, refreshed during the trading day. Kept apart from market_prices_daily — statistics, hypotheses and the
 * model use only checked daily closes; the portfolio screen uses a quote when it is newer than the last close.
 * key: 'sec:<id>' | 'fx:USD/ILS'. Prices in the security's price unit (agorot for TASE shares), like the closes.
 */
export const quotes = sqliteTable('market_quotes', {
	key: text().primaryKey(),
	securityId: integer(),
	price: real().notNull(),
	prevClose: real(),
	currency: text(),
	/** when the exchange printed the price, ISO */
	marketTime: text().notNull(),
	fetchedAt: text().notNull(),
	providerCode: text().notNull()
});

/**
 * What a security is (owner's request 19.11.2026: the portfolio's allocation by sector and other measures):
 * Yahoo's profile — the sector, industry and country of a company, its market capitalisation, and for a fund the
 * category and the weights of the sectors it holds (JSON {technology: 0.38, …}). Refreshed monthly.
 */
export const securityProfiles = sqliteTable('ref_security_profiles', {
	securityId: integer()
		.primaryKey()
		.references(() => securities.id),
	/** stock | etf | none (the provider does not know it) */
	kind: text().notNull(),
	sector: text(),
	industry: text(),
	country: text(),
	marketCap: real(),
	capCurrency: text(),
	fundCategory: text(),
	sectorWeights: text(),
	/** a fund's annual fee (expense ratio), a fraction: 0.0105 = 1.05% a year */
	expenseRatio: real(),
	/** T-016: a fund's top holdings, JSON [{ symbol, name, weight }] — the look-through to industries and countries */
	holdings: text(),
	fetchedAt: text().notNull()
});

/**
 * Monthly prices for the quarterly model (spec section 21): only the quarter borders are needed, so all shares with
 * a long history get monthly bars instead of daily ones — about 20 times fewer rows. `adjClose` is adjusted for
 * splits and dividends (Yahoo's adjclose), `close` only for splits, as the daily closes. Only complete months.
 */
export const pricesMonthly = sqliteTable(
	'market_prices_monthly',
	{
		securityId: integer().notNull(),
		/** YYYY-MM */
		month: text().notNull(),
		close: real().notNull(),
		adjClose: real().notNull(),
		/** shares traded in the month */
		volume: real(),
		providerCode: text().notNull(),
		fetchedAt: text().notNull()
	},
	(t) => [primaryKey({ columns: [t.securityId, t.month] })]
);

/** the last monthly load of each security (also when the provider had nothing: not asked again every night) */
export const monthlyLoads = sqliteTable('ops_monthly_loads', {
	securityId: integer().primaryKey(),
	fetchedAt: text().notNull(),
	/** ok | none | error */
	status: text().notNull(),
	months: integer().notNull().default(0),
	firstMonth: text(),
	lastMonth: text(),
	error: text()
});

// ── T-022: news «Почему двигается?» ─────────────────────────────────────────────

/**
 * A news item from a feed: the title, the link (unique), the publisher, the time, a short fragment from the feed —
 * never the article's text. Duplicates are merged by the link and by the title's key (a normalised title).
 */
export const newsItems = sqliteTable(
	'news_items',
	{
		id: integer().primaryKey({ autoIncrement: true }),
		url: text().notNull().unique(),
		title: text().notNull(),
		/** the title lower-cased, without the publisher's suffix and punctuation: the same story from two feeds */
		titleKey: text().notNull(),
		/** the publisher: Reuters, Globes, מאיה… */
		publisher: text(),
		/** google | yahoo | maya | globes | themarker | sec */
		provider: text().notNull(),
		publishedAt: text().notNull(),
		snippet: text(),
		/** 4.12.2026: the title and the fragment in Russian (machine translation, lib/server/news/translate.ts);
		 *  null — not looked at yet; '' — needs none (Russian, Hebrew) */
		titleRu: text(),
		snippetRu: text(),
		fetchedAt: text().notNull()
	},
	(t) => [index('news_items_title_key').on(t.titleKey), index('news_items_published').on(t.publishedAt)]
);

/** which security a news item is about, and how: the share itself, its sector (ETF, neighbours) or the market */
export const newsLinks = sqliteTable(
	'news_links',
	{
		newsId: integer().notNull(),
		/** the security whose card the item belongs to */
		securityId: integer().notNull(),
		/** stock | sector | market */
		role: text().notNull()
	},
	(t) => [primaryKey({ columns: [t.newsId, t.securityId, t.role] }), index('news_links_security').on(t.securityId, t.role)]
);

/** when a feed was last asked for a key («google:stock:123»): not more often than every half hour */
export const newsFetches = sqliteTable('news_fetches', {
	key: text().primaryKey(),
	fetchedAt: text().notNull(),
	items: integer().notNull().default(0),
	error: text()
});

/** a TASE security's company on Maya (the stock exchange's reports site) */
export const mayaCompanies = sqliteTable('news_maya_companies', {
	securityId: integer().primaryKey(),
	companyId: integer(),
	fetchedAt: text().notNull()
});

/**
 * T-022, the trigger: a day the security moved by at least max(2 ATR%, 3%) — with the move split into the market,
 * the sector and the share itself, and the news found then
 */
export const newsMoves = sqliteTable(
	'news_moves',
	{
		securityId: integer().notNull(),
		date: text().notNull(),
		movePct: real().notNull(),
		atrPct: real(),
		marketPct: real(),
		sectorPct: real(),
		ownPct: real(),
		news: integer().notNull().default(0),
		topTitle: text(),
		createdAt: text().notNull()
	},
	(t) => [primaryKey({ columns: [t.securityId, t.date] })]
);

// ── T-013: the reason of a seasonality — report and dividend dates ───────────────

/** a company's earnings report or a dividend's ex-date: the calendar the model's reason labels read */
export const securityEvents = sqliteTable(
	'ref_security_events',
	{
		securityId: integer().notNull(),
		/** earnings | dividend */
		kind: text().notNull(),
		/** YYYY-MM-DD (the report's day in the exchange's time zone; the dividend's ex-date) */
		date: text().notNull(),
		/** yahoo-calendar | yahoo-chart | yahoo-next */
		providerCode: text().notNull()
	},
	(t) => [primaryKey({ columns: [t.securityId, t.kind, t.date] })]
);

/** the last load of a security's events (also when there were none: not asked again for a month) */
export const eventsLoads = sqliteTable('ops_events_loads', {
	securityId: integer().primaryKey(),
	fetchedAt: text().notNull(),
	/** ok | none | error */
	status: text().notNull(),
	earnings: integer().notNull().default(0),
	dividends: integer().notNull().default(0),
	error: text()
});

/** a security's ratios from Yahoo (owner's request 26.11.2026: P/S, beta and the rest): the raw numbers as JSON */
export const securityStats = sqliteTable('ref_security_stats', {
	securityId: integer().primaryKey(),
	data: text().notNull(),
	fetchedAt: text().notNull()
});

/**
 * «О компании» (owner 26.11.2026: «для каждой бумаги — что это за фирма и что она делает»): the business summary of a
 * company or a fund from Yahoo's profile, its site, staff and seat; the Russian translation is kept with it.
 */
export const securityAbout = sqliteTable('ref_security_about', {
	securityId: integer()
		.primaryKey()
		.references(() => securities.id),
	/** the provider's text, English */
	summary: text(),
	/** its translation; null — not translated (yet) */
	summaryRu: text(),
	website: text(),
	employees: integer(),
	city: text(),
	country: text(),
	/** a fund's family: «iShares», «SPDR State Street» */
	fundFamily: text(),
	fetchedAt: text().notNull()
});
