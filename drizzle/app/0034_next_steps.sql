ALTER TABLE `journal_entries` ADD `step` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `step_done_at` text;