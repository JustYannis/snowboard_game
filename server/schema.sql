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
  last_ts INTEGER NOT NULL DEFAULT 0,
  first_ts INTEGER NOT NULL DEFAULT 0  -- erste Meldung (0 = vor Beginn der Statistik)
);
CREATE INDEX IF NOT EXISTS players_all ON players (best_all DESC);
CREATE INDEX IF NOT EXISTS players_week ON players (week, best_week DESC);
CREATE INDEX IF NOT EXISTS players_day ON players (day, best_day DESC);

-- einfache Bremse je IP (gehashte Adresse, 10-Minuten-Fenster)
CREATE TABLE IF NOT EXISTS hits (
  k TEXT PRIMARY KEY,
  n INTEGER NOT NULL
);

-- Statistik je Stunde (für die Statistik-Seite)
CREATE TABLE IF NOT EXISTS hourly (
  h INTEGER PRIMARY KEY,               -- Stunde seit 1970 (UTC)
  players INTEGER NOT NULL DEFAULT 0,  -- verschiedene Spieler mit Lauf in dieser Stunde
  newp INTEGER NOT NULL DEFAULT 0,     -- davon zum ersten Mal dabei
  subs INTEGER NOT NULL DEFAULT 0,     -- gemeldete Läufe
  amount INTEGER NOT NULL DEFAULT 0,   -- Summe der Punkte
  best INTEGER NOT NULL DEFAULT 0      -- bester Lauf
);

-- Trichter: wie viele Geräte erreichen welchen Schritt (je Tag, UTC)
CREATE TABLE IF NOT EXISTS funnel (
  day TEXT NOT NULL,
  ev TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, ev)
);
