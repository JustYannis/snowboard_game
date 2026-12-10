# Bestenliste für Shred Park (Cloudflare Worker + D1)

Kleiner Server für die Top 10 (All time, Week, Today). Kostenlos im Free-Plan von Cloudflare (100.000 Anfragen am Tag).

## Einmal einrichten

```bash
cd server
npm install
npx wrangler login                       # Cloudflare-Konto im Browser bestätigen
npx wrangler d1 create shred-park-lb     # gibt eine database_id aus
```

Die `database_id` in `wrangler.toml` bei `REPLACE_WITH_D1_ID` eintragen, dazu `CG_GAME_ID` (Spiel-ID aus dem CrazyGames Developer Portal, steht unter dem Spielnamen). Dann:

```bash
npm run db:remote                        # Tabellen anlegen
npx wrangler secret put SALT             # beliebiger langer Zufallstext
npm run deploy                           # gibt die Adresse aus, z. B. https://shred-park-lb.<name>.workers.dev
```

Spiel mit dieser Adresse bauen (im Hauptordner):

```bash
VITE_LB_URL=https://shred-park-lb.<name>.workers.dev npm run build:crazygames
```

## Schnittstelle

- `GET /top?period=all|week|day&me=<pub>` gibt `{ top: [{ name, score, pub }], me: { rank, score } | null }` zurück.
- `POST /submit { pid, token?, score, secs }` trägt einen Lauf ein und gibt `{ ok, pub, name }` zurück.

## Schutz

- Namen nur aus dem geprüften CrazyGames-Anmelde-Nachweis (RS256, Schlüssel von CrazyGames, Spiel-ID wird verglichen) oder „Rider“ + 4 Ziffern.
- Punkte über `MAX_SCORE` (150.000), Läufe unter 25 Sekunden oder mehr als 2.500 Punkte je Sekunde werden abgewiesen.
- Höchstens ein Lauf je Spieler alle 20 Sekunden, höchstens 30 je IP in 10 Minuten.
- Eine Zeile je Spieler (Bestwerte), die Datenbank bleibt klein.

## Lokal testen

```bash
npm run db:local
npm run dev                              # http://127.0.0.1:8787
```
