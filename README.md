# Shred Park

Schnelles Low-Poly-Snowboardspiel für den Browser (Three.js, Vite, TypeScript). Ein Lauf dauert etwa eine Minute: Jede Abfahrt erzeugt einen neuen Park mit Kickern, Big Air, Halfpipe, Rails und Rollers. Verschiedene Tricks hintereinander ergeben eine Combo mit Multiplikator (+0,5 je neuem Trick, bis ×4; Wiederholungen zählen weniger, nach 8 Tricks wird die Combo automatisch gesichert). Gesicherte Combos füllen die Hype-Leiste; ist sie voll, ist man 8 Sekunden ON FIRE (alle Punkte ×2). Mit den Punkten kauft man bessere Boards oder öffnet Kisten mit Board-Designs, Outfits und Schnee-Spuren.

## Steuerung

Alles mit einem Daumen, irgendwo auf dem Bildschirm. Es gibt keine Knöpfe im Spiel.

| | PC | Handy |
|---|---|---|
| Lenken | A / D oder Pfeiltasten | Daumen auflegen und seitlich ziehen |
| Springen (auch auf flachem Schnee, von Rails) | ↑ / W / Leertaste | nach oben wischen |
| In der Luft: Drehung | ← / → | seitlich wischen (jeder Wischer +360°) |
| In der Luft: Salto | ↑ | nach oben wischen |
| In der Luft: Grab | ↓ halten | nach unten wischen und Finger liegen lassen |

Kicker springen automatisch ab und haben eine Landehilfe. Wer nicht lenkt, folgt sanft der Piste. Stürze gibt es nur bei zu später oder zu viel Drehung; harte Landungen werden nur wackelig. Eine saubere Landung gibt einen kurzen Tempo-Schub.

## Werbung (CrazyGames)

`src/ads.ts` nutzt das CrazyGames SDK v3, wenn es geladen ist:

- Video zwischen zwei Läufen (Midgame) nur bei „Ride again“
- Belohnungs-Videos: „Double it“ auf der Ergebnis-Karte und eine Gratis-Kiste im Menü (alle 4 Minuten)
- Banner nur im Menü und auf der Ergebnis-Karte, nie während der Fahrt
- `gameplayStart`/`gameplayStop` bei Fahrt, Pause und Ziel; Ton aus während der Werbung

Werbe-Knöpfe und Banner erscheinen nur, wenn das SDK für diese Werbeart wirklich Werbung erlaubt. Im Basic Launch, mit Adblocker oder für Bots bleiben sie unsichtbar, und nach einem Fehlschlag macht der Knopf 90 Sekunden Pause.

Ohne SDK (normale Web-Version) gibt es keine Werbung. Mit `?ads=demo` in der Adresse zeigt das Spiel Platzhalter, damit man Ablauf und Layout prüfen kann.

## Bestenliste

Im Startmenü steht eine Top 10 mit den Reitern All time, Week und Today (UTC, Woche ab Montag). Jeder fertige Lauf wird eingetragen.

- Mit Server: `VITE_LB_URL=https://… npm run build:crazygames` baut die Adresse des Servers ein. Der Server liegt in `server/` (Cloudflare Worker + D1, Anleitung in `server/README.md`).
- Ohne Server: Die Tafel zeigt die eigenen besten Läufe auf diesem Gerät.
- Namen: Angemeldete CrazyGames-Spieler erscheinen mit ihrem CrazyGames-Namen (der Server prüft den Anmelde-Nachweis), Gäste als „Rider“ + 4 Ziffern. Freie Namen gibt es nicht.
- Die eingebaute CrazyGames-Bestenliste lässt sich im Spiel nicht auslesen und gibt es nur auf Einladung und nur wöchentlich; deshalb der eigene Server.

## Entwickeln

```bash
npm install
npm run dev
```

`npm run build` baut nach `dist/`, `npm run build:crazygames` nach `dist-crazygames/`.

## Aufbau

- `src/world/` Strecke (Höhenfunktion, Zufallssektionen), Park-Elemente, Darstellung in Chunks, Himmel
- `src/rider/` Fahrphysik, Trick-Planung, Fahrer-Modell mit IK, Board-Grafiken
- `src/fx/` Schneespray, Spur, Speed-Linien, Bewegungsunschärfe
- `src/ui/` HUD, Menü, Shop, Kisten
- `src/game.ts` Spielablauf, Punkte, Combos, Speichern
