CREATE TABLE IF NOT EXISTS race_snapshots (
  matchday_id INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  last_races INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (matchday_id, player_id),
  FOREIGN KEY (matchday_id) REFERENCES matchdays(id)
    ON DELETE CASCADE,
  FOREIGN KEY (player_id) REFERENCES players(id)
    ON DELETE CASCADE
);
