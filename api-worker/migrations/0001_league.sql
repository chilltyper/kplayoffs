CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL,
  racer_id TEXT NOT NULL UNIQUE,
  klavia_username TEXT NOT NULL,
  klavia_display_name TEXT,
  league_display_name TEXT NOT NULL,
  FOREIGN KEY (team_id) REFERENCES teams(id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS matchdays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  matchday_number INTEGER NOT NULL UNIQUE,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled'
);

CREATE TABLE IF NOT EXISTS fixtures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  matchday_id INTEGER NOT NULL,
  home_team_id INTEGER NOT NULL,
  away_team_id INTEGER NOT NULL,
  home_races INTEGER NOT NULL DEFAULT 0,
  away_races INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'scheduled',
  FOREIGN KEY (matchday_id) REFERENCES matchdays(id)
    ON DELETE CASCADE,
  FOREIGN KEY (home_team_id) REFERENCES teams(id),
  FOREIGN KEY (away_team_id) REFERENCES teams(id),
  UNIQUE (matchday_id, home_team_id),
  UNIQUE (matchday_id, away_team_id)
);

CREATE TABLE IF NOT EXISTS race_totals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fixture_id INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  races INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (fixture_id) REFERENCES fixtures(id)
    ON DELETE CASCADE,
  FOREIGN KEY (player_id) REFERENCES players(id)
    ON DELETE CASCADE,
  UNIQUE (fixture_id, player_id)
);
