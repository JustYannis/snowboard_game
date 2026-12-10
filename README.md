# Shred Park

Schnelles Low-Poly-Snowboardspiel für den Browser (Three.js, Vite, TypeScript). Ein Lauf dauert etwa eine Minute: Jede Abfahrt erzeugt einen neuen Park mit Kickern, Big Air, Halfpipe, Rails und Rollers. Tricks hintereinander ergeben eine Combo mit Multiplikator (×Anzahl Tricks, bis ×10). Mit den Punkten kauft man bessere Boards oder öffnet Kisten mit Board-Designs, Outfits und Schnee-Spuren.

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
