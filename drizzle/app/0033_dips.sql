CREATE TABLE `dip_skips` (
	`key` text PRIMARY KEY NOT NULL,
	`reason` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `strategies` ADD `dip_on` integer DEFAULT 0 NOT NULL;