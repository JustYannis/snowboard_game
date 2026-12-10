# Shred Park auf CrazyGames hochladen

Alles, was du brauchst, liegt in `release/crazygames/`:

| Datei | Wofür |
|---|---|
| `shred-park-crazygames.zip` | Das Spiel (HTML5-Build mit CrazyGames SDK v3, `index.html` liegt direkt im ZIP) |
| `cover-landscape-1920x1080.png` | Cover quer (16:9) |
| `cover-portrait-800x1200.png` | Cover hoch (2:3) |
| `cover-square-800x800.png` | Cover quadratisch (1:1) |
| `preview-landscape-1920x1080.mp4` | Vorschau-Video quer, ohne Ton |
| `preview-portrait-1080x1620.mp4` | Vorschau-Video hoch, ohne Ton |

Die englischen Texte für das Formular (Beschreibung, Steuerung, Tags) stehen in `docs/crazygames/store-text.md`.

## Schritt für Schritt

1. **Konto:** Öffne <https://developer.crazygames.com> und melde dich an.
2. **Neues Spiel anlegen:** Im Developer Portal ein neues Spiel einreichen. Name: `Shred Park`.
3. **Build hochladen:** Als Typ **HTML5** wählen und `shred-park-crazygames.zip` hochladen.
4. **Im Preview-Tool testen:** einmal spielen.
   - Lädt das Spiel, kommt das Startmenü mit dem pinken Streifen und **Play**?
   - Eine Abfahrt fahren, Tricks machen, Ergebnis-Karte ansehen.
   - Im Basic Launch ist Werbung aus. Dann zeigt das Spiel **keine** Werbe-Knöpfe (kein „Double it", keine grüne „FREE“-Kachel, keine Banner). Das ist so gewollt: CrazyGames lehnt Knöpfe ab, die nichts tun.
5. **Formular ausfüllen** (Texte aus `store-text.md` kopieren):
   - Beschreibung und Steuerung
   - Kategorie *Sports*, Tags wie vorgeschlagen
   - Ausrichtung: quer und hoch, Mobil: ja
   - **Progress Save: „Yes, using the Data Module from the CrazyGames SDK"**
6. **Cover und Videos hochladen:** die drei PNGs und die zwei MP4s.
7. **Einreichen.** CrazyGames prüft das Spiel und startet es zuerst als **Basic Launch**.

## Was danach passiert

- **Basic Launch:** mindestens 7 Tage und 500 Spiele (spätestens nach 21 Tagen ist die Phase vorbei). Werbung ist aus. CrazyGames schaut auf Spielzeit, Wiederkehrer am nächsten Tag und wie oft das Cover angeklickt wird.
- **Full Launch:** Wenn die Zahlen passen. Ab dann schaltet das SDK die Werbung frei und das Spiel zeigt sie von selbst, ohne Code-Änderung:
  - **Midgame-Video** nur bei „Ride again" zwischen zwei Läufen (wie oft, regelt CrazyGames selbst)
  - **Belohnungs-Videos:** „Double it" auf der Ergebnis-Karte und die grüne „FREE"-Kachel im Menü für eine Gratis-Kiste (alle 4 Minuten)
  - **Banner** nur im Menü und auf der Ergebnis-Karte, nie während der Fahrt

## Neuen Build bauen

```bash
npm install
npm run build:crazygames
```

Das Ergebnis liegt in `dist-crazygames/`. Für das ZIP den **Inhalt** dieses Ordners zippen (nicht den Ordner selbst), sodass `index.html` ganz oben im ZIP liegt.
