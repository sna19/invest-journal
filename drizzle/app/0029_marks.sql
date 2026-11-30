CREATE TABLE `marks` (
	`owner_type` text NOT NULL,
	`owner_id` integer NOT NULL,
	`glyph` text,
	`color` text,
	`frame` text,
	`fill` text,
	`label` text,
	`show` integer,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`owner_type`, `owner_id`)
);
