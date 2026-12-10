-- Bestenliste Shred Park: eine Zeile je Spieler mit seinen Bestwerten (insgesamt, Woche, Tag).
CREATE TABLE IF NOT EXISTS players (
  pid TEXT PRIMARY KEY,          -- "cg:<userId>" (CrazyGames, geprüft) oder "g:<zufall>" (Gast)
  pub TEXT NOT NULL UNIQUE,      -- öffentliche Kennung (Hash), markiert die eigene Zeile
  name TEXT NOT NULL,
  best_all INTEGER NOT NULL DEFAULT 0,
  best_week INTEGER NOT NULL DEFAULT 0,
  week TEXT NOT NULL DEFAULT '',  -- Montag der Woche (UTC), z. B. 2026-12-07
  best_day INTEGER NOT NULL DEFAULT 0,
  day TEXT NOT NULL DEFAULT '',   -- Tag (UTC), z. B. 2026-12-10
  runs INTEGER NOT NULL DEFAULT 0,
  last_ts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS players_all ON players (best_all DESC);
CREATE INDEX IF NOT EXISTS players_week ON players (week, best_week DESC);
CREATE INDEX IF NOT EXISTS players_day ON players (day, best_day DESC);

-- einfache Bremse je IP (gehashte Adresse, 10-Minuten-Fenster)
CREATE TABLE IF NOT EXISTS hits (
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL
);
