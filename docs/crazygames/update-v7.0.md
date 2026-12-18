# Shred Park 7.0

## Update notes (English, for CrazyGames)

**Daily Trophies!**

- Every day at midnight (UTC) the "Today" leaderboard closes. Places 1-3 win a Gold Trophy, places 4-10 Silver, and the next riders (at least the top 25) Bronze.
- The menu and the results screen show your place today, how many points you need for the next trophy, and when the day resets.
- Come back the next day to collect your trophy and its reward: a Pro Crate for Gold, a Powder Crate for Silver, 2,000 flakes for Bronze.
- New trophy shelf in the Locker, trophy counts next to names on the leaderboard, a new "Trophies" tab, and cups on the ghosts of trophy winners.
- A fresh look: yellow beanie, the new "Poster Pop" board, a brighter menu and colourful ghost riders.
- Faster halfpipe: you keep your speed through the whole pipe, every air carries you down the pipe, and the airs are even and easy to land. Longer pipes for more tricks.
- The leaderboard now opens on "Today", so you see the race for today's trophies first.
- Cleaner results screen: the "Double it" button is centred.
- Holding a key no longer stops "Ride again", and the game keeps running after a rare graphics hiccup.

### Store text: new feature line (Description → Features)

- Daily trophies: finish in today's top 3, top 10 or top 25 to win Gold, Silver or Bronze, and come back tomorrow to collect your reward

## Kurz (Deutsch)

7.0 baut auf 6.2.3 (`main` `53ef6f0`) auf. Hauptteil ist der **Tagespokal**: ein Grund, morgen wiederzukommen (D1), und ein Ziel für den nächsten Lauf heute (Spielzeit). Der erste Lauf eines neuen Spielers läuft genau wie in 6.2.3; nur die Farben des Start-Fahrers, des Menü-Himmels und des Logos sind wie auf den neuen Covern. Werbung ist im Basic Launch aus; alle Pokal-Belohnungen kommen ohne Werbung.

Plan und Entscheidungen: `plan-v7.md`. Server, Deploy und Rücknahme: `worker-v7.md`.

## Reihenfolge beim Veröffentlichen

1. **Zuerst der Worker** (`worker-v7.md`, Abschnitt 3: Zählen, Sicherung, Migration, Deploy, Prüfen). Nicht zwischen 23:45 und 00:15 UTC.
2. **Dann das Spiel 7.0** hochladen. ZIP bauen wie immer: `npm run build:crazygames` mit der echten Server-Adresse aus `.env`, den **Inhalt** von `dist-crazygames/` zippen (`index.html` ganz oben). Das Test-ZIP aus der Prüfung ist **nicht** der Upload: Es wurde ohne Server-Adresse gebaut, damit kein Test den echten Server erreicht. Vor dem Hochladen am echten Build kurz prüfen:
   - `grep -o "https://[a-z0-9.-]*workers.dev" dist-crazygames/assets/*.js | sort -u` zeigt genau die Adresse des echten Workers.
   - `grep -c "lb.test\|127.0.0.1\|localhost\|__game" dist-crazygames/assets/*.js` ergibt überall 0.
   - 13 Dateien (das ZIP zeigt mit dem Ordner `assets/` 14 Einträge); die Größen wie im Test-Build (`index-*.js` nur um die Länge der Adresse größer).
3. Geht das Spiel vor dem Worker live, ist das harmlos: Ohne neuen Worker bleiben alle Pokal-Teile unsichtbar (eine `/me`-Anfrage je Sitzung bekommt 404, neue Ereignisse 422), Karte und Menü sehen aus wie 6.2.3.
4. Die ersten Pokale gibt es für den Deploy-Tag, in der Nacht nach dem Deploy (00:00 UTC = 01:00 deutscher Zeit). Den großen Moment "You won … yesterday!" sehen Spieler also frühestens am Tag nach dem Deploy.

## Änderungsliste: jede Änderung, warum sicher, wie getestet

| # | Änderung | Warum sicher | Wie getestet |
|---|---|---|---|
| 1 | **Worker v7: Tagespokal am Server.** Tagesabschluss um 00:00 UTC (Cron 00:01 bis 00:26 und erster Aufruf danach, genau einmal, höchstens 7 Tage nachholen), neue Tabellen `trophies`, `trophy_days`, `funnel_dev`, `funnel_vdev`, Spalten `players.flag` und `players.day_secs`; `/top?period=day` mit `cuts` und `tr`, `/top?period=trophies`, `/me`, `/ghosts` mit `tr`, `/event` mit Gerät; Grenzen gegen gefälschte Punkte (`MAX_SCORE` 300000, 2500 Punkte je Sekunde); `winner_back` für die Messung. | Nur neue Tabellen und Spalten, nichts wird gelöscht oder zurückgesetzt. 6.2.3 sendet und liest dieselben Felder wie bisher, alte Endpunkte laufen auch ohne Migration. Notbremse: lieber ein Tag ohne Pokale als keine Läufe. Deploy und Rücknahme in `worker-v7.md`. | Lokal mit `wrangler dev --local` und Test-Uhr: neuer Server 526, alte Datenbank mit Migration 44, Datenbank aus 6.2.3 33, Wettlauf nach Mitternacht 44, Einzeltests 6, alle ohne Fehler; Schema gleich. Spiel gegen den lokalen Worker mit Tageswechsel 45/45. |
| 2 | **Ergebnis-Karte:** Platz heute, Pokal-Zone, nächste Grenze ("Only 340 to Top 10!"), "resets in …", kurzer Zonen-Ton; Morgen-Hinweis ab Lauf 2. | Nur wenn der Server `api: 7` meldet, sonst die Zeile wie 6.2.3. Die Karte kommt erst nach dem Lauf. | Neuer Spieler bis Lauf 3 (PC, Handy hochkant, Handy quer) 45/45, mit Pokal-Teilen 123/124 (der eine Fehlschlag ist in 6.2.3 gleich); gegen den alten Worker 21/21, Platz-Hinweis gleich wie 6.2.3; Bildschirmfotos PC 1366 und 1920, Handy hochkant und quer. |
| 3 | **Menü:** Pokal-Zähler bei den Chips, Status-Zeile über "Play". | Nur mit Spielstand (`runs` > 0) und Worker v7. Der Play-Knopf bleibt der eine große Knopf. | Wie Karte; kein Pokal-Teil vor dem Ende von Lauf 1, auch nicht bei Pause → Menü in Lauf 1. Release-Build (verkleinert) mit Pokal-Server: alle Prüfungen bestanden. |
| 4 | **Pokal am Folgetag:** "You won a Silver Trophy yesterday!" mit Platz, Spielerzahl und Serie; "Collect" gibt Gold eine Pro-Kiste, Silber eine Powder-Kiste, Bronze 2.000 Flakes, höchstens 7 Belohnungen (die neuesten); eigene Fanfare im Browser erzeugt. | Neue Spieler haben keinen Pokal, ihr erster Lauf bleibt ungestört. Nur im Menü vor der Fahrt. "Abgeholt bis" steht im Spielstand (`trophySeen`), darum nicht doppelt. Keine Werbung. | Moment am Folgetag in der Sitzung nach Mitternacht 45/45; 9 offene Pokale: nur die 7 neuesten bezahlt, nach Neuladen nichts doppelt (21/21); Login-Fälle 84/84 ohne doppelte Belohnung. |
| 5 | **Bestenliste:** Pokal-Zahl neben den Namen, Reiter "Trophies". **Locker:** Pokal-Regal mit Summen, den letzten Pokalen und Serie. **Ghosts:** kleiner Pokal vor dem Namen. | Nur Anzeige, nur wenn der Server die Felder liefert. | Bestenliste, Reiter, Regal und Ghosts in den Tests mit Pokal-Teilen (123/124) und im Release-Build; Regal auf Handy quer scrollbar, Fußnote erreichbar. |
| 6 | **Spielstand:** neue Felder `trophies`, `trophySeen`, `trophyPub`, `trophyLog`; Zusammenführen je Tag, Summen und "gesehen" als Maximum. | Schlüssel `shred-park-v1` und `SCORE_VER` 3 unverändert; alte Spielstände lesen sich wie vorher, 6.2.3 liest den neuen Stand. Ghost-Plätze unverändert. | Spielstand 6.2.3 ↔ 7.0 in beide Richtungen; Login- und Speicher-Tests aus 6.2.x Zeile für Zeile wie vorher (195 bestanden, 25 bekannte Fehlschläge in zwei Tests). |
| 7 | **An- und Abmelden:** Pokale gehören nur zu einer Kennung, die sicher diesem Spieler gehört; "abgeholt bis" des Gastes geht ins Konto; ein offenes Pokal-Fenster schließt sich beim Wechsel ohne abzuholen; auch ein nicht gemeldeter Wechsel stellt die Bestenliste um. | Verhindert doppelte Belohnungen und fremde Pokale; es geht nichts verloren (der Server verschiebt die Pokale des Gastes, nichts wird gelöscht). | 84/84 (Gast → neues Konto, Gast → Konto mit mehr Fortschritt, Abmelden aus Menü, Fahrt und Panel, anderes Gerät, Anmelden während `/me` lädt oder das Pokal-Fenster offen ist, Speicher aus 6.2.3, stilles Abmelden). |
| 8 | **Messung:** Gerät (`d`/`m`) an jedem Funnel-Ereignis; neue Ereignisse `trophy_shown`, `trophy_won`, `trophy_claimed_next_day`, `tmr_shown`, `err`. | Ein Feld mehr in derselben Anfrage; der alte Worker ignoriert es. Im ersten Lauf gleiche Anfragen wie 6.2.3. | Gegen den lokalen Worker: Ereignisse mit Gerät in `funnel_dev`, `/stats` zeigt Pokaltage, Erstgewinner und `winner_back`; Lauf 1 mit denselben Netz-Anfragen im selben Bild wie 6.2.3. |
| 9 | **Cover-Look:** gelbe Mütze, magenta Brett "Poster Pop", Menü-Himmel blau, Logo "Shred" gelb und "Park" pink, "SHRED"-Banner, bunte Ghosts. | Nur Farben, kein Layout, keine Physik. Einzige Änderung, die Lauf 1 berührt; Messregel in `plan-v7.md`, Kapitel 2. | Lauf 1 Bild für Bild gegen 6.2.3: 0 von 139–146 Messpunkten verschieden (nur Farben); Spam-Bot in allen 96 Läufen gleich; Bildschirmfotos. |
| 10 | **"Ride again" robust (S3):** Tasten-Wiederholung und gehaltene Fahrtasten brechen den Countdown nicht mehr ab. | Nur auf der Karte, nach dem Lauf. | Tasten-Test auf der Karte: 7.0 hält den Countdown in 9 von 14 Fällen (Fahrtasten in der ersten Sekunde, gehaltene Tasten, Leertaste, ohne Taste) und bricht in 5 bewusst ab (echte Eingabe nach 1 s, Escape, Shift, andere Tasten); 6.2.3 brach in 12 von 14 Fällen ab. |
| 11 | **Fehler-Schutz (S4):** Ein Fehler in einem Bild stoppt das Spiel nicht mehr und wird einmal als `err` gemeldet; verliert der Browser den 3D-Kontext, pausiert die Fahrt und geht danach weiter. | Ohne Fehler laufen dieselben Bilder wie in 6.2.3. | 21/21: Fehler in einem Bild meldet genau einmal `err`, das Spiel läuft weiter; Verlust des 3D-Kontexts pausiert und geht weiter. |
| 12 | **Funde der Schluss-Prüfung (nach `742b9e8`):** angemeldete Eintragung mit neuer Kennung verwirft gemerkte und laufende Pokal-Abfragen; alte Kennung ohne Besitzer gilt auf Geräten ohne 6.2+ als "unbekannt"; während An- oder Abmeldung keine Pokal-Zähler in den Spielstand; `/me` mit dem Tag des Spiels (`&d=`); `winner_back` nur solange der Tag offen ist. | Nur Pokal-Teile, nichts in Lauf 1; jeder Fix macht eine Belohnung oder Zahl seltener falsch, keiner gibt mehr. | Nachtest am Stand `3580224` (letzter Punkt der Gesamt-Prüfung): Worker-Tests ohne Fehler, Schema gleich; `winner_back` direkt in SQLite geprüft (offener Tag einmal gezählt, Wiederholung ändert nichts, geschlossener Tag nichts); die nachgestellten Fälle der Prüfung (ein Gast bekäme den Pokal eines Kontos angeboten) liefern jetzt nichts; erster Lauf gegen 6.2.3 am selben Tag ohne Unterschied; Login 84/84; Tageswechsel mit lokalem Server 45/45, der Moment nach Mitternacht jetzt ohne Wartezeit. |

## Bleibt wie 6.2.3

- Start-Tor, Tutorial, Steuerung, Physik, Kamera, Punkte, Lauf-Ziele, Missionen, Ergebnis-Karte (Layout), Werbe-Logik, Speicher-Schlüssel `shred-park-v1`, `SCORE_VER` 3.
- `input.ts`, `physics.ts`, `src/world/*` (außer der Farbe des "SHRED"-Banners) sind unverändert.
- Ein neuer Spieler sieht vor dem Ende von Lauf 1 keinen Pokal, kein Fenster und keine zusätzliche Anfrage.

## Gesamt-Prüfung

Abschlusstest am Stand `742b9e8` (Nacht 17./18.12.); die Fixes danach sind am Stand `3580224` noch einmal geprüft (letzter Punkt dieser Liste). Alle Browser-Tests mit Mock-SDK; `workers.dev` und `crazygames.com` gesperrt oder simuliert, 0 Anfragen an den echten Server.

- **Erster Lauf Bild für Bild gegen 6.2.3** (PC ruhig, PC folgt dem Tutorial, Handy hochkant folgt dem Tutorial, Handy quer ruhig; je 2 Durchgänge, dazu 4 weitere auf dem PC): 0 von 139–146 Messpunkten verschieden. Gleich sind Position (0 m Abweichung), Tempo, Punkte, Stürze, Tricks, Ziele, Tutorial-Hinweise, Zeiten, Trichter-Meldungen sowie SDK-Aufrufe, Speicher-Schreibvorgänge und Netz-Anfragen im selben Bild. Unterschiede gibt es nur dort, wo sie gewollt sind:
  - der Versions-Text
  - das versteckte Pokal-Element
  - 65 Byte mehr im Spielstand (die vier neuen Felder)
  - die Hinweis-Box liegt 4–8 px anders (ein CSS-Übergang; das zeigt 6.2.3 auch gegen sich selbst)
- **Spam-Bot** (24 Läufe je Bot, Brett 0 / Brett 5), Stürze je Minute, 6.2.3 → 7.0:
  - Flip alle 0,1 s: 31,1/26,4 → 31,1/26,4
  - Flip alle 0,2 s: 28,6/25,6 → 28,6/25,6
  - Wisch-Flip alle 0,2 s: 28,6/25,6 → 28,6/25,6
  - ruhig: 0 → 0

  Alle 96 Läufe sind gleich in Fahrpunkten, Stürzen, Zeit und Höchsttempo. Das Spiel ist nicht leichter geworden.
- **Neuer Spieler bis Lauf 3** auf PC 1366×768, Handy hochkant 390×844 und Handy quer 844×390:
  - 45/45 bestanden.
  - Mit Pokal-Teilen und dem Moment am Folgetag 123/124. Der eine Fehlschlag: "Menu" liegt auf Handy quer bei Karte 3 unter dem Bildrand. Das ist in 6.2.3 genauso (dort 3 Fehlschläge in diesem Test). Mit gleichem Inhalt ist die Karte in beiden Versionen 477 px hoch.
  - Kein Pokal-Teil und keine `/me`-Anfrage vor dem Ende von Lauf 1, auch nicht bei Pause → Menü in Lauf 1.
- **Server lokal** (`wrangler dev --local` mit Test-Uhr), alle ohne Fehler:
  - neuer Server: 526 Prüfungen
  - alte Datenbank mit Migration: 44
  - Datenbank aus 6.2.3: 33
  - Wettlauf direkt nach Mitternacht: 44
  - Einzeltests: 6
  - Schema: alte Datenbank plus Migration ergibt dasselbe Schema wie die neue
- **Spiel gegen den echten lokalen Server mit Tageswechsel** (mehrere Spieler, simulierte Tage): 45/45. Der Pokal-Moment kommt in derselben Sitzung gleich nach Mitternacht, sobald der Gewinner wieder im Menü ist (ohne Neuladen). `/stats` zählt Pokaltage, Erstgewinner und deren Rückkehr (`winner_back`).
- **Login-Fälle** (Gast → neues Konto, Gast → Konto mit mehr Fortschritt, Abmelden aus Menü, Fahrt und Panel, anderes Gerät, Anmelden während `/me` lädt oder das Pokal-Fenster offen ist, Speicher aus 6.2.3, stilles Abmelden): 84/84. Nicht mitgezählt ist ein älterer Fall ("Pokal sofort nach dem Anmelden umziehen"), dessen Erwartung Entscheidung 14 in `plan-v7.md` bewusst geändert hat; die neue Erwartung prüft die zweite Login-Reihe. Keine doppelte Belohnung, kein fremder Pokal, Spielstand und Ghost-Plätze bleiben.
- **7.0 gegen den alten Server (6.2.3-Worker)**: 21/21. Kein Pokal-Teil in Menü, Bestenliste, Locker, Karte; `/me` höchstens einmal je Sitzung, keine abgewiesenen Ereignisse, keine Fehler. Der Platz-Hinweis auf der Karte ist gleich wie in 6.2.3.
- **Spielstand 6.2.3 ↔ 7.0**: 7.0 behält jedes Feld von 6.2.3 und fügt nur die vier Pokal-Felder hinzu, ein Lauf auf dem alten Stand geht. Zurück auf 6.2.3 und wieder auf 7.0: Ein angemeldeter Gewinner bekommt nach dem ersten Lauf mit 7.0 seine Pokale noch einmal angeboten und abgeholt (bekannte Grenze, siehe "Zurück zu 6.2.3"; 6.2.3 kennt die Felder nicht). Ohne Zurückrollen tritt das nicht auf. Test: 13 bestanden, 1 Fehlschlag, und das ist genau dieser Fall.
- **Login-, Speicher- und Karten-Tests aus 6.2.x** (12 Tests): Ergebnis Zeile für Zeile gleich wie vor den letzten Fixes, 195 bestanden. Tasten-Test und Ghost-Farben sind ohne Fehler und unverändert. Bekannt und gewollt sind 25 Fehlschläge in zwei Tests:
  - Karten-Test: 24. Er erwartet eine Zeile, die 6.2.3 entfernt hat.
  - Werbe-Sperre: 1. "happytime" beim Verdoppeln, wie seit 6.1.1.
- **Fehler-Schutz und Abhol-Grenze**: 21/21.
  - Ein Fehler in einem Bild meldet genau einmal `err`, und das Spiel läuft weiter.
  - Verliert der Browser den 3D-Kontext, pausiert die Fahrt und geht danach weiter.
  - Bei 9 offenen Pokalen werden nur die 7 neuesten bezahlt; nach dem Neuladen wird nichts doppelt bezahlt.
- **Release-Build** (`npm run build:crazygames` ohne Server-Adresse, wie die ZIP): keine Test- oder Server-Adresse im Build (`workers.dev`, `lb.test`, `127.0.0.1`, `localhost` je 0), Version 7.0.0, ZIP mit 13 Dateien (14 Einträge mit dem Ordner) und `index.html` oben. Größe gegen 6.2.3: JS +21,5 kB (+2,7 %, mit gzip +7,2 kB), CSS +11,8 kB, alles zusammen +0,8 %.
- **Smoke-Test auf dem Release-Build** (PC, Handy, beide als Basic Launch, wiederkehrender Spieler): 52/52. Im Basic Launch sind "Double it", die Gratis-Video-Kiste und "Claim ×2" unsichtbar, keine Werbe- oder Banner-Aufrufe; Punkte, Tagesbonus und Kisten gehen ohne Werbung. 0 Anfragen an `workers.dev` oder andere Server, 0 Fehler in der Konsole.
- **Pokal-Teile im verkleinerten Release-Build** (eigener Build mit Mock-Server): 28/28, zweimal. Moment, Abholen genau einmal (auch nach zweitem Klick und Neuladen), Zähler, Statuszeile, Reiter; neuer Spieler ohne Pokal-Teil und ohne `/me` bis zum Ende von Lauf 1.
- **Ladezeit und FPS** (Release-Build, je 10 Messungen abwechselnd): bis zum Start-Bildschirm 1665 ms gegen 1604 ms bei 6.2.3, FPS 6,8 gegen 6,9 (Software-Grafik im Test, nur der Vergleich zählt); in 5 von 10 Paaren war 7.0 langsamer, in 5 schneller, und die Schwankung zwischen zwei Messreihen war größer als der Unterschied. Kein messbarer Unterschied.
- **Bildschirmfotos** (56 Stück: PC 1366×768 und 1920×1080, Handy hochkant und quer): nichts abgeschnitten, keine Fehler; Pokal-Teile, Moment, Regal und Reiter ohne Überlappung. Wie in 6.2.3: auf Handy quer liegt "Menu" der Ergebnis-Karte unter dem Rand (die Karte scrollt), und bei 1920×1080 wird die Oberfläche nicht größer.
- **Nachtest am Stand `3580224`** (nach den Funden der Schluss-Prüfung, 18.12. ab 00:50 UTC):
  - Worker-Tests: Einzeltests 6, neuer Server 526, Migration 44, Datenbank aus 6.2.3 33, Wettlauf nach Mitternacht 44, alle ohne Fehler; Schema gleich; Typprüfung Spiel und Worker ohne Fehler.
  - Erster Lauf Bild für Bild gegen 6.2.3 (am selben UTC-Tag, 4 Spielertypen, je 2 Durchgänge): 0 von 144–146 Messpunkten verschieden; Unterschiede nur wie oben (Spielstand +65 Byte, verstecktes Pokal-Element).
  - Login 84/84, 7.0 gegen den alten Server 21/21, Abhol-Grenze 21/21, Spielstand 13/1 (der bekannte Fall beim Zurückrollen).
  - Neuer Spieler bis Lauf 3 mit Pokal-Teilen: 122/124. Beide Fehlschläge betreffen Handy quer: ein Knopf der Ergebnis-Karte liegt unter dem Bildrand ("Ride again" bei Karte 2, "Menu" bei Karte 3). Das hängt an der Textlänge auf der Karte: Ein zweizeiliger Hinweis macht sie höher. 6.2.3 im selben Test am selben Tag: bei gleichem Text gleich hohe Karten (442 und 464 px) und ebenfalls "Menu" bei Karte 3 unter dem Rand.
  - Tageswechsel mit dem echten lokalen Server: 45/45. Der Spielstand im Test entspricht jetzt einem Gerät, auf dem schon 6.2 oder neuer lief. Ohne diese Angabe zeigt 7.0 die Pokale absichtlich erst nach dem nächsten Lauf (Entscheidung 19). `/stats` zählt `winner_back` je Tag (Gewinner vom 24.12. am 25.12. zurück: 1).
  - Release-Build aus einem eigenen Arbeitsbaum (ohne Server-Adresse): keine Test- oder Server-Adresse, Version 7.0.0. Gegen `742b9e8` hat sich nur `index-*.js` geändert (+577 Byte, mit gzip +164); CSS, Schriften, Musik und `index.html` sind gleich. ZIP mit 13 Dateien.
  - Smoke-Test auf dem Release-Build 52/52 in allen 5 Fällen, keine Anfrage an `workers.dev` oder `crazygames.com`. Pokal-Teile im verkleinerten Build 28/28, zweimal.
  - Neuer Spieler bis Lauf 3 auf PC 1920×1080 (vorher nur 1366×768): alle PC-Prüfungen bestanden. Die Karten sind 679–747 px hoch (von 1080), nichts ist abgeschnitten. Der einzige Fehlschlag ist wieder Handy quer, Karte 3 "Menu". Pokal-Fenster und "Collect" bei 1920 sind schon am Stand `742b9e8` geprüft (Bildschirmfotos, nichts abgeschnitten).
  - Alt und neu gemischt, je neuer und wiederkehrender Spieler, alles lokal am selben Tag:

    | Spiel | Worker | Datenbank | Ergebnis |
    |---|---|---|---|
    | 6.2.3 | alt | alt | 24/24 (Vergleichswert) |
    | 7.0 | alt | alt | 26/26: kein Pokal-Teil, `/me` einmal je Sitzung mit 404 |
    | 6.2.3 | neu | nach Migration | 24/24: Anfragen, Antworten und Anzeige wie gegen den alten Worker, nur zusätzliche Felder, die 6.2.3 nicht liest |
    | 7.0 | neu | nach Migration | 23/23 |
    | 7.0 / 6.2.3 | neu | ohne Migration | 26/26 und 24/24 |
    | 6.2.3 / 7.0 | alt (zurück) | migriert und vom neuen Worker beschrieben | 24/24 und 26/26 |

  - Datenbank vor und nach der Migration (alte Tabellen mit Beispieldaten), Zeile für Zeile verglichen:
    - Alle alten Tabellen, Spalten, Indizes und Zeilen sind gleich. Nur `players` hat am Ende `flag` und `day_secs`, überall 0.
    - 6 neue Tabellen und 3 neue Indizes; nichts ist gelöscht.
    - Ein zweiter Lauf bricht mit `duplicate column name: flag` ab. Die Datenbank bleibt Byte für Byte gleich.
    - Danach Einträge und zwei Tagesabschlüsse mit dem neuen Worker: Keine alte Zeile ist gelöscht, `best_all` und `runs` werden nie kleiner. Geändert sind nur die Felder, die jeder Lauf ändert.
    - Dabei fiel ein falscher Satz in `worker-v7.md` auf: Eine nach einer Teil-Migration fehlende Tabelle legt ein zweiter Lauf der ganzen Datei nicht an. Der Satz ist korrigiert, der richtige Weg lokal nachgestellt.

## Erwartete Wirkung (vermutet) und wie man sie misst

Alle Werte in diesem Abschnitt sind **vermutet** [v], außer wo eine Quelle steht. Ziele für den PC aus dem Auftrag.

| Wert (PC) | Ziel | Was in 7.0 darauf wirkt | Erwartet [v] | Woran man es sieht |
|---|---|---|---|---|
| **D1** | 2,90 → 3,47 % (+0,57 pp) | Tagespokal: Platz und Pokal-Zone ab der ersten Ergebnis-Karte, "resets in …", Morgen-Hinweis ab Lauf 2, Belohnung nur beim nächsten Besuch | **+0,2 bis +0,8 pp**. Rechnung [v]: Von etwa 130 neuen PC-Spielern am Tag (etwa 900 in 7 Tagen [b: analyse-v7.md, Kapitel 3]) holen 5–10 schon am ersten Tag einen Pokal, und von ihnen kommen 5–10 % zusätzlich zurück; dazu wenig von Countdown und Morgen-Hinweis bei allen anderen. Der Punkt ist möglich, aber nicht sicher: Der Zufall allein schwankt um etwa 0,56 pp [b: analyse-v7.md, Kapitel 3] | CrazyGames-Dashboard D1 Desktop (Kohorten ab dem Deploy-Tag, erscheint 1–2 Tage später); `/stats`: `winner_back` von Tag D+1 geteilt durch `first_winners` von Tag D; `back` je Gerät |
| **Spielzeit** | 6m07 → 6m26 (+19 s) | nächstes Ziel auf der Karte ("Only 340 to Top 10!"), Pokal-Status im Menü, "Ride again" bricht bei gehaltener Taste nicht mehr ab (S3), bunte Ghosts als Mitfahrer | **+5 bis +15 s**. Modell [v, analyse-v7.md 6.3]: +1 pp Spieler mit Lauf 2 bringt etwa +3 bis +4 s; für +19 s bräuchte es an den Tagen mit 7.0 etwa 6–8 pp mehr. Das schafft 7.0 allein vermutlich nicht | Dashboard Spielzeit Desktop; `/stats` `funnel_vdev`: run2, run3, run10 je Gerät, 7.0 gegen die Tage mit 6.2.3 |
| **Conversion** | 74,6 → 76,4 % (+1,8 pp) | Die erste Minute fällt in Lauf 1 [b: analyse-v7.md, Kapitel 2], und Lauf 1 ist bis auf die Farben gleich. Farben wie auf dem Cover (Wiedererkennung), Fehler-Schutz (S4) | **etwa ±0**. Ein kleiner Gewinn durch die Wiedererkennung ist möglich. +1,8 pp sind etwa 1,4 Standardfehler [b: analyse-v7.md, Kapitel 3], der Zufall kann den Punkt also bringen oder kosten | Dashboard Conversion Desktop; `/stats` run1/play je Gerät und Version |
| **CTR** | 1,94 → 2,56 % | kommt von den neuen Covern (außerhalb des Codes, schon gemacht). 7.0 sorgt nur dafür, dass Spiel und Cover zusammenpassen (gelbe Mütze, Brett "Poster Pop", Logo, bunte Ghosts) | **kein direkter Effekt von 7.0** | Dashboard CTR |
| **Mobile** | darf nicht kaputtgehen | dieselben Teile; Handy hochkant und quer getestet | D1 ähnlich wie PC leicht positiv; sonst unverändert | dieselben Zahlen mit `dev` = `m` |

**Zeitlinie** (wenn der Worker am 18.12. deployt wird): erste Pokale für den 18.12. in der Nacht zum 19.12. (00:00 UTC = 01:00 deutscher Zeit), der große Moment "You won … yesterday!" ab dem 19.12., `winner_back` für den 19.12. steht ab dem 20.12. in `/stats`, D1 der Kohorte vom 18.12. im Dashboard etwa ab dem 20./21.12. Ab etwa 19.12. beginnen in vielen Ländern die Weihnachtsferien [v]; Vorher-nachher-Vergleiche sind darum unsauber. Darum zählt der Vergleich je Gerät und je Version am meisten.

**Warnzeichen und was dann** (Schwellen geschätzt [v], außer wo genannt):

- run1/play fällt kumuliert um mehr als 2 Standardfehler unter 6.2.3 → in 7.0.1 die alten Farben zurück (Regel aus `plan-v7.md`, Kapitel 2).
- `/stats` zeigt `close_fail` > 0 oder einen Tag ohne Pokale → `worker-v7.md`, Abschnitt 8.
- Ereignis `err` an mehr als 1 % der Plays eines Tages → Fehler suchen, bevor weitere Änderungen kommen.
- Rückkehr der Gewinner (`winner_back` / `first_winners`) nach einer Woche unter etwa 20 % → der Pokal ist als Grund für morgen zu schwach; dann den Hinweis auf die Belohnung früher und deutlicher zeigen (nach dem 25.12., nicht in den Ferien-Releases).

## Zurück zu 6.2.3

- Spiel: das 6.2.3-ZIP wieder hochladen. Spielstände bleiben lesbar (6.2.3 kennt die neuen Felder nicht, die Pokale stehen aber auf dem Server). Folge beim späteren Wechsel zurück auf 7.0: 6.2.3 schreibt den Spielstand ohne die Pokal-Felder, darum zeigt 7.0 danach jedem Gewinner den großen Moment noch einmal und gibt bis zu 7 Belohnungen erneut (Kisten, Flakes, keine Punkte). Nur zurückrollen, wenn es wirklich nötig ist.
- Worker: `worker-v7.md`, Abschnitt 5. Die neuen Tabellen bleiben stehen, nichts wird gelöscht.
