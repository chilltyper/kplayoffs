CREATE TABLE players_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL,
  klavia_username TEXT NOT NULL COLLATE NOCASE UNIQUE,
  league_display_name TEXT NOT NULL,
  FOREIGN KEY (team_id) REFERENCES teams(id)
    ON DELETE CASCADE
);

INSERT INTO players_new (
  id,
  team_id,
  klavia_username,
  league_display_name
)
SELECT
  id,
  team_id,
  TRIM(klavia_username),
  league_display_name
FROM players;

DROP TABLE players;

ALTER TABLE players_new RENAME TO players;
