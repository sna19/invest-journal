ALTER TABLE `strategies` ADD `take_kind` text;--> statement-breakpoint
-- where the kind of a strategy already says how its profit is taken: a speculation — a half at the target;
-- the long-term funds — a rebalance to the budget. The owner changes it in the strategy's form.
UPDATE strategies SET take_kind = 'swing' WHERE plan_kind = 'spec' AND take_kind IS NULL;
--> statement-breakpoint
UPDATE strategies SET take_kind = 'rebalance' WHERE name = 'Долгосрочные ETF' AND take_kind IS NULL;
