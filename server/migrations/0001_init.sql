CREATE TABLE players (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE INDEX sessions_player ON sessions(player_id);
CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('daily', 'classic')),
  day TEXT NOT NULL,
  lo INTEGER NOT NULL,
  hi INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  moves TEXT,
  pegs INTEGER,
  center INTEGER,
  sweeps INTEGER,
  ms INTEGER,
  points INTEGER
);
-- Tagesaufgabe: genau ein Versuch pro Spieler und Tag.
CREATE UNIQUE INDEX one_daily ON attempts(player_id, day) WHERE mode = 'daily';
CREATE INDEX attempts_board ON attempts(mode, day, finished_at);
CREATE INDEX attempts_player ON attempts(player_id, mode);
CREATE TABLE throttle (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  until INTEGER NOT NULL
);
