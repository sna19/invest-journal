CREATE TABLE `strategies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`plan_kind` text,
	`target_pct` real,
	`target_kind` text DEFAULT 'target' NOT NULL,
	`color` text,
	`note` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`archived_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `position_events` ADD `strategy_id` integer;--> statement-breakpoint
-- the four ways the owner invests, to start from; the names are his to change
INSERT INTO strategies (name, plan_kind, target_kind, color, sort_order) VALUES
 ('Квартальная', 'model', 'target', 'blue', 1),
 ('Дивидендная', NULL, 'target', 'teal', 2),
 ('Долгосрочные ETF', NULL, 'target', 'purple', 3),
 ('Свинг', 'spec', 'max', 'orange', 4);
--> statement-breakpoint
-- purchases whose kind of trade already says the strategy: a model's — «Квартальная», a speculation — «Свинг»
UPDATE position_events SET strategy_id = (
  SELECT s.id FROM strategies s
   WHERE s.plan_kind = (SELECT tp.kind FROM trade_plans tp WHERE tp.event_id = position_events.id ORDER BY tp.id DESC LIMIT 1))
 WHERE kind = 'buy' AND cancelled_at IS NULL;
