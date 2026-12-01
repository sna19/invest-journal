-- the signs of the four starting strategies (1.12.2026); a renamed one keeps its first letter until the owner chooses
INSERT OR IGNORE INTO marks (owner_type, owner_id, glyph) SELECT 'strategy', id, 'i:calendar-range' FROM strategies WHERE name = 'Квартальная';
--> statement-breakpoint
INSERT OR IGNORE INTO marks (owner_type, owner_id, glyph) SELECT 'strategy', id, 'i:hand-coins' FROM strategies WHERE name = 'Дивидендная';
--> statement-breakpoint
INSERT OR IGNORE INTO marks (owner_type, owner_id, glyph) SELECT 'strategy', id, 'i:mountain-snow' FROM strategies WHERE name = 'Долгосрочные ETF';
--> statement-breakpoint
INSERT OR IGNORE INTO marks (owner_type, owner_id, glyph) SELECT 'strategy', id, 'i:activity' FROM strategies WHERE name = 'Свинг';
