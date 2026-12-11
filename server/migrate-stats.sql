-- Statistik (einmalig auf bestehender Datenbank ausführen): erster Besuch je Spieler + Zahlen je Stunde
ALTER TABLE players ADD COLUMN first_ts INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS hourly (
  h INTEGER PRIMARY KEY,               -- Stunde seit 1970 (UTC)
  players INTEGER NOT NULL DEFAULT 0,  -- verschiedene Spieler mit Lauf in dieser Stunde
  newp INTEGER NOT NULL DEFAULT 0,     -- davon zum ersten Mal dabei
  subs INTEGER NOT NULL DEFAULT 0,     -- gemeldete Läufe
  amount INTEGER NOT NULL DEFAULT 0,   -- Summe der Punkte
  best INTEGER NOT NULL DEFAULT 0      -- bester Lauf
);
