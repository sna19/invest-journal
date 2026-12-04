ALTER TABLE `strategies` ADD `trend_kind` text;--> statement-breakpoint
-- the push of a trend's turn is on from the start, also where the list of kinds was saved before the kind existed (the rule itself is set per strategy)
UPDATE `user_settings` SET `value` = json_insert(`value`, '$[#]', 'trend') WHERE `key` = 'push_kinds' AND json_valid(`value`) AND `value` NOT LIKE '%"trend"%';
