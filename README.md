# Shred Park

Endloser Low-Poly-Snowboardpark im Browser (Three.js, Vite, TypeScript). Jede Abfahrt erzeugt einen neuen Zufallspark mit Kickern, Big Air, Halfpipe, Rails und Rollers nebeneinander. Mit Tricks verdient man Punkte; damit kauft man bessere Boards oder öffnet Kisten mit Board-Designs, Outfits und Schnee-Spuren.

## Steuerung

| | PC | Handy |
|---|---|---|
| Lenken | A / D oder Pfeiltasten | linker Daumen ziehen |
| Laden und Abspringen | Leertaste halten, an der Kante loslassen | rechter Daumen halten und loslassen |
| Mehr Drehung in der Luft | Leertaste in der Luft halten, vor der Landung loslassen | rechter Daumen |
| Bremsen | S / Pfeil runter | – |

Kleine Sprünge (Rollers, Rail-Ausstiege) machen automatisch Tricks. Kicker, Big Air und Halfpipe haben Landehilfen, damit es auch ohne Übung gut aussieht.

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
