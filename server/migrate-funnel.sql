-- Trichter-Statistik (einmalig auf bestehender Datenbank ausführen)
-- Trichter: wie viele Geräte erreichen welchen Schritt (je Tag, UTC)
CREATE TABLE IF NOT EXISTS funnel (
  day TEXT NOT NULL,
  ev TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, ev)
);
