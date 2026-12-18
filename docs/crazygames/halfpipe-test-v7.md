# Halfpipe-Test 7.0 (50 Bots × 10 Halfpipes = 500 Läufe je Version)

Bots mit verschiedenem Wandwinkel (32–82°), Lenk-Stärke, Reaktionszeit (0–13 Bilder), Zittern und Board (0–1).
Gleiche 10 Halfpipes (Seeds 1…) für alle. Echte Spiel-Physik (`src/rider/physics.ts`), ohne Browser.

| Wert | 6.2.3 | 7.0 |
|---|---|---|
| Tempo entlang der Pipe (Ø) | 9,6 m/s | 13,7 m/s (+43 %) |
| langsamster Lauf | 3,7 m/s | 7,3 m/s |
| Läufe unter 10 m/s | 231 | 11 |
| Läufe, die fast stehen bleiben | 40 | 0 |
| Tempo beim Rausfahren | 15,1 m/s | 19,9 m/s |
| Airs pro Sekunde | 0,28 | 0,32 |
| Airtime Ø / 10 %-Wert | 1,54 s / 1,37 s | 1,43 s / 1,35 s |
| Airs mit Zeit für einen 360 | 99,8 % | 100 % |
| wackelige Landungen (Aufprall > 12,5) | 5,6 % | 7,5 % |
| Landungen auf dem Deck (mitten in der Pipe) | 8 | 1 |

Änderungen (`PIPE_TUNE` in physics.ts): Tempo entlang max 17 statt 10,5, darunter schiebt die Pipe bis 14 an;
jede Air trägt mit mindestens 12 m/s die Pipe hinunter; Air-Höhe begrenzt (gleichmäßige Airs, faire Landungen);
etwas mehr Zug nach innen an der Kante. Pipes 95–150 m statt 75–120 m.
