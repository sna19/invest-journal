CREATE TABLE `hypothesis_groups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`note` text,
	`auto_key` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hypothesis_groups_auto` ON `hypothesis_groups` (`auto_key`);--> statement-breakpoint
ALTER TABLE `hypotheses` ADD `group_id` integer;
--> statement-breakpoint
-- the models' hypotheses recorded so far stand in their periods' groups: the tags a model wrote
-- («модель a, 2027-q1», kept in lower case) are the group's key; the app gives it a proper name at its start
INSERT INTO hypothesis_groups (name, auto_key)
SELECT DISTINCT tags, tags
  FROM hypotheses WHERE model_version_id IS NOT NULL AND tags IS NOT NULL AND status <> 'cancelled';
--> statement-breakpoint
UPDATE hypotheses SET group_id = (SELECT g.id FROM hypothesis_groups g WHERE g.auto_key = hypotheses.tags)
 WHERE model_version_id IS NOT NULL AND tags IS NOT NULL AND status <> 'cancelled';
