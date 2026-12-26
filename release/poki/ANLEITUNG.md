# Shred Park 9.0 bei Poki einreichen

Bauen: `npm run build:poki`, dann den Inhalt von `dist-poki/` als ZIP packen (index.html ganz oben).

1. ZIP im Poki Inspector prüfen: https://inspector.poki.dev
2. Auf https://app.poki.dev anmelden und ein neues Spiel "Shred Park" anlegen.
3. `shred-park-9.0-poki.zip` hochladen, Handy-Ausrichtung: Hoch- und Querformat.
4. `thumbnail-1024.png` als Vorschaubild hochladen, Kategorie wählen (Sport passt am besten).
5. Die Playtests starten und mindestens 10 Aufnahmen ansehen.
6. Den ersten Test mit 500 Spielern starten. Ziel: im Schnitt über 3 Minuten, mindestens 25 % der Runden über 3 Minuten.

## Was in dieser Fassung anders ist

- Keine Online-Bestenliste, keine Pokale, keine Geister anderer Fahrer, keine eigene Statistik:
  Poki sperrt fremde Server, bis sie genehmigt sind. Das Menü zeigt die eigenen besten Läufe.
- Keine Werbung (`VITE_POKI_ADS=0` in `.env.poki`). Nach den Tests auf 1 stellen: dann fragt das Spiel
  vor jedem neuen Lauf nach einer Werbepause, und Poki entscheidet, ob eine kommt.

Unterlagen von Poki: https://developers.poki.com
