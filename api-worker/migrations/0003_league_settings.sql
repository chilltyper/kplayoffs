CREATE TABLE IF NOT EXISTS league_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  season_name TEXT NOT NULL DEFAULT 'Season 1',
  race_monitoring_enabled INTEGER NOT NULL DEFAULT 1,
  win_points INTEGER NOT NULL DEFAULT 3,
  draw_points INTEGER NOT NULL DEFAULT 1,
  loss_points INTEGER NOT NULL DEFAULT 0,
  tiebreakers TEXT NOT NULL DEFAULT '["race_difference","races_for","team_name"]',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO league_settings (id)
VALUES (1);
