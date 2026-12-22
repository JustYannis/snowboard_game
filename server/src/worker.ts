// Bestenliste für Shred Park (Cloudflare Worker + D1).
//   GET  /top?period=all|week|day&me=<pub>  -> { top: [{ name, score, pub, tr }], me: { rank, score, tr } | null, period, key }
//        period=day zusätzlich (ab v7): cuts { g, s, b, bRank, n } (Punkte auf Platz 3, 10 und B) und resetIn (Sekunden)
//   GET  /top?period=trophies&me=<pub>       -> ewige Pokal-Liste { top: [{ name, pub, score, tr }], me: { rank, score, tr } | null }
//   GET  /me?pub=<pub>                       -> eigene Pokale { tr, list:[{day,tier,rank,score,n}], yesterday, streak, closed, day, resetIn }
//   POST /submit { pid, token?, score, secs } -> { ok, pub, name, tr? }
//   POST /submit kann { course, ghost } mitschicken: Fahrlinie für die Tagesstrecke (nur der beste Lauf je Spieler)
//   GET  /ghosts?course=<tag>:<welt>           -> { ghosts: [{ name, score, pub, data, tr }] } (die besten 11)
//   POST /event { ev, v?, dev? }               -> zählt Schritte im Spiel (einmal je Gerät, z. B. erster Lauf)
//   GET  /stats (Header x-stats-key)           -> Zahlen für die Statistik-Seite (nur mit Schlüssel)
// tr = { g, s, b }: Zahl der Gold-, Silber- und Bronze-Pokale. "api": 7 in einer Antwort heißt: Pokale sind aktiv
// (Datenbank mit migrate-v7.sql). Ohne Migration laufen alle alten Endpunkte wie bisher, die neuen Teile bleiben leer.
//
// Tagespokal (ab v7): Um 00:00 UTC schließt die Tagesliste ("Today"). Platz 1-3 Gold, 4-10 Silber, 11 bis B Bronze,
// B = 20 (fest, ab 7.1; vorher min(100, max(25, 10 % der Spieler))). Reihenfolge wie in der Liste (Punkte, dann wer früher
// da war). Abgeschlossen wird beim ersten Request nach Mitternacht, der players liest oder schreibt (vor dem Schreiben,
// damit kein Tagesbestwert von gestern überschrieben ist), und zur Sicherheit per Cron (00:01 bis 00:26 UTC, alle 5 Minuten).
// Versteckte Spieler (players.flag = 1) erscheinen in keiner Liste und bekommen keine Pokale.
//
// Namen: CrazyGames-Name aus dem geprüften Anmelde-Nachweis (RS256, JWKS von CrazyGames),
// sonst "Rider" + 4 Ziffern aus der Gast-Kennung. Freie Namen werden nie übernommen.

export interface Env {
  DB: D1Database;
  CG_GAME_ID?: string;
  /** "1" = Läufe der alten Version auf die Streckenlänge von 7.4 umrechnen */
  SCALE_OLD?: string;
  MAX_SCORE?: string;
  /** höchstens so viele Punkte je Sekunde Laufzeit (Standard 2500) */
  MAX_PER_SEC?: string;
  /** geheimer Zusatz für die öffentlichen Kennungen (wrangler secret put SALT) */
  SALT?: string;
  /** Schlüssel für GET /stats (wrangler secret put STATS_KEY) */
  STATS_KEY?: string;
  /** nur für Tests: andere Schlüssel-Adresse */
  CG_JWKS_URL?: string;
  /** nur für lokale Tests ("wrangler dev --var TEST_CLOCK:1"), nie in wrangler.toml: Header x-test-now (ms) gilt als Uhrzeit */
  TEST_CLOCK?: string;
}

const JWKS_URL = 'https://userportal.crazygames.com/.well-known/jwks.json';
const MIN_SECS = 25;
const MAX_SECS = 400;
/** Standardwerte, wenn MAX_SCORE / MAX_PER_SEC nicht gesetzt sind (Begründung: docs/crazygames/worker-v7.md) */
const DEF_MAX_SCORE = 300_000;
const DEF_MAX_PER_SEC = 2500;
const PLAYER_GAP_MS = 20_000;
const IP_WINDOW_MS = 10 * 60_000;
const IP_MAX = 30;
const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;
/** so viele Tage holt der Tagesabschluss höchstens nach */
const CLOSE_BACK = 7;
/** so lange (ms) gelten die Pokal-Grenzen der Tagesliste im Speicher des Isolates */
const CUTS_MS = 20_000;
const GUEST_RE = /^g:[a-z0-9]{12,32}$/;
const PUB_RE = /^[0-9a-f]{12}$/;

/** Nur Anfragen aus dem Spiel selbst (CrazyGames, Artefakt, lokal) dürfen schreiben. */
function gameOrigin(req: Request) {
  const o = req.headers.get('origin');
  if (!o) return false;
  let h: string;
  try {
    h = new URL(o).hostname;
  } catch {
    return false;
  }
  return /(^|\.)crazygames\.[a-z.]+$/.test(h) || /(^|\.)(claude\.ai|claudeusercontent\.com|anthropic\.com)$/.test(h) || h === 'localhost' || h === '127.0.0.1';
}

/**
 * Schritte, die das Spiel melden darf (je Gerät einmal, "back" einmal je Tag). Ab v7 dazu: trophy_shown (Pokal-Stand
 * live gesehen), trophy_won (Moment "gestern gewonnen" gesehen), trophy_claimed_next_day (Pokal am Folgetag
 * abgeholt), tmr_shown (Vorschau auf morgen gesehen), err (Fehler im Spiel abgefangen, einmal je Sitzung).
 */
const EVENTS = new Set(['open', 'play', 'run1', 'run2', 'run3', 'run5', 'run7', 'run10', 't5', 't15', 't30', 'back', 'trophy_shown', 'trophy_won', 'trophy_claimed_next_day', 'tmr_shown', 'err']);
const EV_IP_MAX = 60;
/** Tagesstrecke: UTC-Tag und Welt 0-4 */
const COURSE_RE = /^\d{4}-\d{2}-\d{2}:[0-4]$/;
const GHOST_MAX = 48_000;
const GHOSTS_KEEP = 10;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS, ...extra } });
}

/** gleiche Rechnung wie im Spiel (src/leaderboard.ts) */
function guestName(pid: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < pid.length; i++) h = Math.imul(h ^ pid.charCodeAt(i), 0x01000193) >>> 0;
  return 'Rider' + (1000 + (h % 9000));
}

function dayKey(ts: number) {
  return new Date(ts).toISOString().slice(0, 10);
}
function weekKey(ts: number) {
  const d = new Date(ts);
  const back = (d.getUTCDay() + 6) % 7;
  return dayKey(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back));
}
const addDays = (day: string, n: number) => dayKey(Date.parse(day + 'T00:00:00Z') + n * DAY_MS);
/** Sekunden bis zum nächsten Tageswechsel (00:00 UTC) */
const resetIn = (now: number) => Math.max(1, Math.ceil((Date.parse(dayKey(now) + 'T00:00:00Z') + DAY_MS - now) / 1000));
/** letzter Platz mit Bronze bei n Spielern in der Tagesliste (gleiche Rechnung wie in closeDay) */
/** ab 7.1: Bronze immer bis Platz 20 (Gold 1-3, Silber 4-10, Bronze 11-20) */
const BRONZE_RANK = 20;
const bronzeRank = (_n: number) => BRONZE_RANK;

/** Uhrzeit dieser Anfrage. Nur mit TEST_CLOCK=1 (lokale Tests) darf der Header x-test-now sie vorgeben. */
function clock(req: Request, env: Env) {
  if (env.TEST_CLOCK === '1') {
    const t = Number(req.headers.get('x-test-now'));
    if (Number.isFinite(t) && t > 0) return t;
  }
  return Date.now();
}

function num(v: string | undefined, def: number) {
  const n = Number(v);
  return v && Number.isFinite(n) && n > 0 ? n : def;
}

async function sha(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function b64url(s: string) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

let jwks: { at: number; keys: JsonWebKey[] } | null = null;
async function cgKeys(env: Env, force = false): Promise<(JsonWebKey & { kid?: string })[]> {
  if (!force && jwks && Date.now() - jwks.at < 6 * 3600_000) return jwks.keys;
  const res = await fetch(env.CG_JWKS_URL || JWKS_URL, { cf: { cacheTtl: 3600 } } as RequestInit);
  if (!res.ok) throw new Error('jwks ' + res.status);
  const d = (await res.json()) as { keys: JsonWebKey[] };
  jwks = { at: Date.now(), keys: d.keys };
  return d.keys;
}

interface CgClaims {
  userId: string;
  username: string;
  gameId?: string;
  exp?: number;
}

/** CrazyGames-Anmelde-Nachweis prüfen; null, wenn ungültig */
async function verifyCg(token: string, env: Env, now: number): Promise<CgClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let head: { alg?: string; kid?: string }, claims: CgClaims;
  try {
    head = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
  } catch {
    return null;
  }
  if (head.alg !== 'RS256') return null;
  const data = new TextEncoder().encode(parts[0] + '.' + parts[1]);
  const sig = b64url(parts[2]);
  // Schlüssel aus dem Zwischenspeicher; nur neu laden, wenn die Schlüssel-ID fehlt
  let jwk = (await cgKeys(env)).find((k) => !head.kid || k.kid === head.kid);
  if (!jwk) jwk = (await cgKeys(env, true)).find((k) => !head.kid || k.kid === head.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data))) return null;
  if (claims.exp && claims.exp * 1000 < now) return null;
  if (env.CG_GAME_ID && String(claims.gameId) !== env.CG_GAME_ID) return null;
  if (!claims.userId || !claims.username) return null;
  return claims;
}

// ---------------------------------------------------------------- v7: Aufbau der Datenbank erkennen

/** Fragt alle Tabellen und Spalten aus migrate-v7.sql ab; scheitert mit "no such table/column", wenn etwas fehlt. */
const V7_PROBE = `SELECT (SELECT COUNT(flag) + COUNT(day_secs) FROM players WHERE 0) + (SELECT COUNT(*) FROM trophies WHERE 0)
  + (SELECT COUNT(*) FROM trophy_days WHERE 0) + (SELECT COUNT(*) FROM trophy_totals WHERE 0) + (SELECT COUNT(*) FROM funnel_dev WHERE 0)
  + (SELECT COUNT(*) FROM funnel_vdev WHERE 0) + (SELECT COUNT(*) FROM rejects WHERE 0) AS n`;
let v7: { ok: boolean; at: number } | null = null;

/** Ist migrate-v7.sql gelaufen? Einmal je Isolate prüfen ("nein" nach einer Minute noch einmal, falls inzwischen migriert). */
async function hasV7(env: Env): Promise<boolean> {
  if (v7 && (v7.ok || Date.now() - v7.at < 60_000)) return v7.ok;
  try {
    await env.DB.prepare(V7_PROBE).first();
    v7 = { ok: true, at: Date.now() };
  } catch (e) {
    // nur "Tabelle/Spalte fehlt" heißt alte Datenbank; andere Fehler (Netz, Last) nicht merken
    if (!/no such (table|column)/i.test(String((e as Error)?.message ?? e))) throw e;
    v7 = { ok: false, at: Date.now() };
  }
  return v7.ok;
}
/** für Lese-Anfragen, die auch das Spiel 6.2.3 stellt: im Zweifel ohne die neuen Teile antworten */
const v7On = (env: Env) => hasV7(env).catch(() => false);
/**
 * für die neuen Endpunkte (nur Spiel 7.0): Fehler bei der Prüfung (nicht "Tabelle fehlt") ergibt null -> 503. Sonst sähe
 * ein kurzer D1-Fehler aus wie "nicht migriert", und das Spiel schaltet die Pokale für die ganze Sitzung ab.
 */
const v7OrBusy = (env: Env) =>
  hasV7(env).catch((e) => {
    console.error('v7', e);
    return null;
  });

// ---------------------------------------------------------------- v7: Tagesabschluss

/** bis zu diesem Tag (einschließlich) ist alles geschlossen (Speicher des Isolates, spart die Abfrage) */
let closedThrough = '';
/**
 * Abschluss scheitert ohne Unterbrechung seit since (Uhrzeit der Anfrage), n Fehler hintereinander, nur dieses Isolate;
 * für /stats und die Notbremse
 */
let closeFail: { day: string; since: number; n: number; err: string } | null = null;
/** so lange darf der Abschluss ununterbrochen scheitern, dann wird der Tag ohne Pokale übersprungen (Notbremse) */
const CLOSE_GIVEUP_MS = 30 * 60_000;
/** Notbremse nach 00:30 UTC: so lange muss dieses Isolate ohne Erfolg dazwischen scheitern (siehe giveUp) */
const CLOSE_LATE_SPAN_MS = 5 * 60_000;

function newTok() {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Schließt alle offenen Tage bis gestern. Vor jedem Request aufrufen, der players liest oder schreibt.
 * Ist schon alles geschlossen (der Normalfall), kostet es keine Abfrage.
 * Jede Anfrage schließt selbst (kein gemeinsames Warten über Anfragen hinweg: bricht die erste ab, hinge sonst der Rest).
 * Gleichzeitige Abschlüsse sind sicher, weil nur die Transaktion mit der eigenen Marke vergibt (closeDay).
 * ctx.waitUntil: der Abschluss läuft zu Ende, auch wenn der Spieler die Verbindung schon getrennt hat.
 */
async function ensureClosed(env: Env, now: number, ctx?: ExecutionContext): Promise<void> {
  if (!(await hasV7(env))) return;
  const y = dayKey(now - DAY_MS);
  if (closedThrough >= y) return;
  const p = closeThrough(env, y, now).then(
    () => {
      closeFail = null;
    },
    (e) => giveUp(env, y, now, e),
  );
  ctx?.waitUntil(p.catch(() => {}));
  return p;
}

/**
 * Notbremse: Scheitert der Abschluss dauerhaft (z. B. ein Fehler in der Abfrage, nicht ein kurzer D1-Ausfall), wird
 * gestern ohne Pokale als geschlossen markiert (tok 'skip'). Sonst nähme /submit nie wieder Läufe an. Kein Tag bekommt
 * Pokale aus unvollständigen Daten: Bis zur Marke wurde nichts überschrieben. Dauerhaft heißt:
 * a) dieses Isolate scheitert seit 30 Minuten ohne Unterbrechung, oder
 * b) gestern ist um 00:30 UTC noch offen (normal ist es um 00:00 mit der ersten Anfrage geschlossen, sonst versucht es
 *    der Cron um 00:01, 00:06 ... 00:26) und dieses Isolate ist mindestens 3-mal über mindestens 5 Minuten ohne Erfolg
 *    dazwischen gescheitert. Nötig, weil Isolates oft keine 30 Minuten leben; die Uhrzeit teilen alle. 5 Minuten, damit
 *    ein kurzer D1-Ausfall (einzelne Fehler über eine Minute) keinen vollständigen Tag ohne Pokale schließt.
 */
async function giveUp(env: Env, y: string, now: number, e: unknown): Promise<void> {
  const err = String((e as Error)?.message ?? e).slice(0, 300);
  if (!closeFail || closeFail.day !== y) closeFail = { day: y, since: now, n: 1, err };
  else {
    closeFail.err = err;
    closeFail.n++;
  }
  const long = now - closeFail.since >= CLOSE_GIVEUP_MS;
  const late = now - Date.parse(dayKey(now) + 'T00:00:00Z') >= CLOSE_GIVEUP_MS && closeFail.n >= 3 && now - closeFail.since >= CLOSE_LATE_SPAN_MS;
  if (!long && !late) throw e;
  await env.DB.prepare("INSERT INTO trophy_days (day, entrants, bronze_rank, awarded, tok, ts) VALUES (?1, 0, 0, 0, 'skip', ?2) ON CONFLICT(day) DO NOTHING")
    .bind(y, now)
    .run();
  console.error('close: aufgegeben, Tage bis', y, 'ohne Pokale übersprungen:', err);
  if (y > closedThrough) closedThrough = y;
  cutsMemo.clear();
  closeFail = null;
}

async function closeThrough(env: Env, y: string, now: number) {
  const row = await env.DB.prepare('SELECT MAX(day) AS d FROM trophy_days').first<{ d: string | null }>();
  const last = row?.d ?? '';
  if (!last) {
    // allererster Lauf mit v7: nur eine Marke für gestern, keine Pokale (Daten von vor dem Deploy können unvollständig sein)
    await env.DB.prepare('INSERT INTO trophy_days (day, entrants, bronze_rank, awarded, tok, ts) VALUES (?1, 0, 0, 0, ?2, ?3) ON CONFLICT(day) DO NOTHING')
      .bind(y, newTok(), now)
      .run();
  } else {
    // 7.0: Rückkehr der Erstgewinner zählen, bevor y geschlossen wird (nur wenn genau y offen ist)
    if (last === addDays(y, -1)) await winnersBack(env, y);
    // höchstens die letzten 7 Tage nachholen (gestern zählt mit)
    const from = addDays(y, 1 - CLOSE_BACK);
    for (let d = last < from ? from : addDays(last, 1); d <= y; d = addDays(d, 1)) await closeDay(env, d, now);
  }
  if (y > closedThrough) closedThrough = y;
  cutsMemo.clear();
}

/**
 * Erstgewinner, die am Tag danach wieder gefahren sind: Spieler mit dem ersten Pokal an Tag y-1 (sichtbar ab y) und
 * einem Lauf an Tag y. Steht in funnel_dev als Tag y, dev 'srv', ev 'winner_back' (n = 0 heißt: keiner kam wieder).
 * Geteilt durch first_winners von y-1 (/stats) ergibt das die Rückkehr der Gewinner am Tag danach, je Spieler gezählt.
 * Läuft vor dem Abschluss von y: bis dahin nimmt /submit keine Läufe des neuen Tages an, players.day ist also noch der
 * Stand von y. Nur eine Zählung, kein Teil des Abschlusses: scheitert sie, fehlt nur dieser Wert. Mehrere Isolates:
 * die erste Zählung bleibt (DO NOTHING), alle zählen dasselbe. Hat ein anderes Isolate y inzwischen geschlossen
 * (trophy_days hat y), zählt diese Abfrage nicht mehr: danach können schon Läufe des neuen Tages players.day
 * überschrieben haben, die Zahl wäre zu klein. Prüfung und Eintrag sind eine Anweisung.
 */
async function winnersBack(env: Env, y: string) {
  try {
    await env.DB.prepare(
      `INSERT INTO funnel_dev (day, dev, ev, n)
       SELECT ?1, 'srv', 'winner_back', (SELECT COUNT(*) FROM trophy_totals t JOIN players p ON p.pid = t.pid
         WHERE t.first_day = ?2 AND t.g + t.s + t.b > 0 AND p.day = ?1)
       WHERE NOT EXISTS (SELECT 1 FROM trophy_days WHERE day = ?1)
       ON CONFLICT(day, dev, ev) DO NOTHING`,
    )
      .bind(y, addDays(y, -1))
      .run();
  } catch (e) {
    console.error('winner_back:', String((e as Error)?.message ?? e).slice(0, 200));
  }
}

/**
 * Einen Tag schließen, alles in einer Transaktion (D1 batch): Marke anlegen (nur wenn es sie noch nicht gibt), dann
 * vergibt nur die Transaktion Pokale, deren Zufallswert tok in der Marke steht. Laufen mehrere Abschlüsse gleichzeitig
 * (mehrere Isolates, Cron), legt genau einer die Marke an und vergibt; die anderen ändern nichts.
 */
async function closeDay(env: Env, d: string, now: number) {
  const tok = newTok();
  const vis = 'day = ?1 AND best_day > 0 AND flag = 0';
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO trophy_days (day, entrants, bronze_rank, awarded, tok, ts)
       SELECT ?1, n, 20, 0, ?2, ?3 FROM (SELECT COUNT(*) AS n FROM players WHERE ${vis}) WHERE 1
       ON CONFLICT(day) DO NOTHING`,
    ).bind(d, tok, now),
    // gleiche Reihenfolge wie die Liste "Today" (GET /top?period=day)
    env.DB.prepare(
      `INSERT OR IGNORE INTO trophies (day, pid, pub, name, rank, tier, score, ts)
       SELECT ?1, pid, pub, name, rk, CASE WHEN rk <= 3 THEN 1 WHEN rk <= 10 THEN 2 ELSE 3 END, best_day, ?3
       FROM (SELECT pid, pub, name, best_day, ROW_NUMBER() OVER (ORDER BY best_day DESC, last_ts ASC, pid ASC) AS rk FROM players WHERE ${vis})
       WHERE rk <= (SELECT bronze_rank FROM trophy_days WHERE day = ?1 AND tok = ?2)`,
    ).bind(d, tok, now),
    env.DB.prepare('UPDATE trophy_days SET awarded = (SELECT COUNT(*) FROM trophies WHERE day = ?1) WHERE day = ?1 AND tok = ?2').bind(d, tok),
    env.DB.prepare(
      `INSERT INTO trophy_totals (pid, g, s, b, first_day, last_day)
       SELECT pid, SUM(tier = 1), SUM(tier = 2), SUM(tier = 3), MIN(day), MAX(day) FROM trophies
       WHERE pid IN (SELECT pid FROM trophies WHERE day = ?1) AND EXISTS (SELECT 1 FROM trophy_days WHERE day = ?1 AND tok = ?2)
       GROUP BY pid
       ON CONFLICT(pid) DO UPDATE SET g = excluded.g, s = excluded.s, b = excluded.b, first_day = excluded.first_day, last_day = excluded.last_day`,
    ).bind(d, tok),
  ]);
}

/** Pokal-Summen eines Spielers aus trophies neu rechnen (nach dem Übertrag Gast -> Konto) */
function refreshTotals(env: Env, pid: string) {
  return env.DB.prepare(
    `INSERT INTO trophy_totals (pid, g, s, b, first_day, last_day)
     SELECT ?1, COALESCE(SUM(tier = 1), 0), COALESCE(SUM(tier = 2), 0), COALESCE(SUM(tier = 3), 0), COALESCE(MIN(day), ''), COALESCE(MAX(day), '')
     FROM trophies WHERE pid = ?1
     ON CONFLICT(pid) DO UPDATE SET g = excluded.g, s = excluded.s, b = excluded.b, first_day = excluded.first_day, last_day = excluded.last_day`,
  ).bind(pid);
}

interface Tr {
  g: number;
  s: number;
  b: number;
}
const tr = (r: { tr_g?: number | null; tr_s?: number | null; tr_b?: number | null }): Tr => ({ g: r.tr_g ?? 0, s: r.tr_s ?? 0, b: r.tr_b ?? 0 });
/** Spalten und Verknüpfung für die Pokal-Summen (players p) */
const TR_COLS = ', COALESCE(t.g, 0) AS tr_g, COALESCE(t.s, 0) AS tr_s, COALESCE(t.b, 0) AS tr_b';
const TR_JOIN = ' LEFT JOIN trophy_totals t ON t.pid = p.pid';

// ---------------------------------------------------------------- Listen

/** Pokal-Grenzen der heutigen Liste, kurz im Speicher (die Zählung liest alle Spieler des Tages) */
const cutsMemo = new Map<string, { at: number; n: number; bRank: number; b: number | null }>();

async function dayCuts(env: Env, day: string, rows: { score: number }[]) {
  let m = cutsMemo.get(day);
  if (!m || Date.now() - m.at > CUTS_MS) {
    const vis = 'day = ?1 AND best_day > 0 AND flag = 0';
    const c = await env.DB.prepare(`SELECT COUNT(*) AS n FROM players WHERE ${vis}`).bind(day).first<{ n: number }>();
    const n = c?.n ?? 0;
    const bRank = bronzeRank(n);
    const r =
      n >= bRank
        ? await env.DB.prepare(`SELECT best_day AS score FROM players WHERE ${vis} ORDER BY best_day DESC, last_ts ASC, pid ASC LIMIT 1 OFFSET ?2`)
            .bind(day, bRank - 1)
            .first<{ score: number }>()
        : null;
    m = { at: Date.now(), n, bRank, b: r?.score ?? null };
    if (cutsMemo.size > 4) cutsMemo.clear();
    cutsMemo.set(day, m);
  }
  return { g: rows[2]?.score ?? null, s: rows[9]?.score ?? null, b: m.b, bRank: m.bRank, n: m.n };
}

async function top(env: Env, url: URL, now: number) {
  const period = url.searchParams.get('period') || 'all';
  const me = url.searchParams.get('me') || '';
  if (period === 'trophies') return trophyBoard(env, me);
  const on = await v7On(env);
  type Row = { name: string; score: number; pub: string; tr_g?: number; tr_s?: number; tr_b?: number };
  let mine: { rank: number; score: number; tr?: Tr } | null = null;
  const col = period === 'week' ? 'best_week' : period === 'day' ? 'best_day' : 'best_all';
  const where = period === 'week' ? 'p.week = ?1 AND p.best_week > 0' : period === 'day' ? 'p.day = ?1 AND p.best_day > 0' : 'p.best_all > 0 AND ?1 = ?1';
  const key = period === 'week' ? weekKey(now) : period === 'day' ? dayKey(now) : '';
  // für den eigenen Platz: nur Zeilen ab der eigenen Punktzahl lesen (Bereich im Index statt aller Spieler des Zeitraums)
  const rankWhere = period === 'week' ? 'p.week = ?1 AND p.best_week >= ?2' : period === 'day' ? 'p.day = ?1 AND p.best_day >= ?2' : 'p.best_all >= ?2 AND ?1 = ?1';
  // ab v7: versteckte Spieler ausblenden, Pokal-Summen dazu, bei gleichem Stand entscheidet zuletzt die Kennung
  const vis = on ? ' AND p.flag = 0' : '';
  const cols = on ? TR_COLS : '';
  const join = on ? TR_JOIN : '';
  const res = await env.DB.prepare(
    `SELECT p.name, p.${col} AS score, p.pub${cols} FROM players p${join} WHERE ${where}${vis} ORDER BY p.${col} DESC, p.last_ts ASC${on ? ', p.pid ASC' : ''} LIMIT 10`,
  )
    .bind(key)
    .all<Row>();
  const rows = res.results.map((r) => (on ? { name: r.name, score: r.score, pub: r.pub, tr: tr(r) } : { name: r.name, score: r.score, pub: r.pub }));
  if (PUB_RE.test(me) && !rows.some((r) => r.pub === me)) {
    const p = await env.DB.prepare(`SELECT p.${col} AS score, p.last_ts AS lt, p.pid${cols} FROM players p${join} WHERE p.pub = ?2 AND ${where}${vis}`)
      .bind(key, me)
      .first<Row & { lt: number; pid: string }>();
    if (p) {
      const c = on
        ? await env.DB.prepare(
            `SELECT COUNT(*) AS n FROM players p WHERE ${rankWhere}${vis} AND (p.${col} > ?2 OR (p.${col} = ?2 AND (p.last_ts < ?3 OR (p.last_ts = ?3 AND p.pid < ?4))))`,
          )
            .bind(key, p.score, p.lt, p.pid)
            .first<{ n: number }>()
        : await env.DB.prepare(`SELECT COUNT(*) AS n FROM players p WHERE ${rankWhere} AND p.${col} > ?2`).bind(key, p.score).first<{ n: number }>();
      mine = { rank: (c?.n ?? 0) + 1, score: p.score };
      if (on) mine.tr = tr(p);
    }
  }
  const out: Record<string, unknown> = { top: rows, me: mine, period, key };
  if (on) {
    out.api = 7;
    if (period === 'day') {
      out.cuts = await dayCuts(env, key, rows);
      out.resetIn = resetIn(now);
    }
  }
  return json(out, 200, { 'cache-control': 'public, max-age=20' });
}

/** Ewige Pokal-Liste: Gold, dann Silber, dann Bronze, bei Gleichstand wer zuerst einen Pokal hatte */
async function trophyBoard(env: Env, me: string) {
  const hdr = { 'cache-control': 'public, max-age=60' };
  const on = await v7OrBusy(env);
  if (on === null) return json({ error: 'busy' }, 503);
  if (!on) return json({ top: [], me: null, period: 'trophies', key: '' }, 200, hdr);
  type Row = { name: string; pub: string; tr_g: number; tr_s: number; tr_b: number };
  const [res, cl] = await env.DB.batch<Row | { d: string | null }>([
    env.DB.prepare(
      `SELECT p.name, p.pub, t.g AS tr_g, t.s AS tr_s, t.b AS tr_b FROM trophy_totals t JOIN players p ON p.pid = t.pid
       WHERE p.flag = 0 AND t.g + t.s + t.b > 0 ORDER BY t.g DESC, t.s DESC, t.b DESC, t.first_day ASC, t.pid ASC LIMIT 10`,
    ),
    env.DB.prepare('SELECT MAX(day) AS d FROM trophy_days'),
  ]);
  const rows = (res.results as Row[]).map((r) => ({ name: r.name, pub: r.pub, score: r.tr_g + r.tr_s + r.tr_b, tr: tr(r) }));
  let mine: { rank: number; score: number; tr: Tr } | null = null;
  if (PUB_RE.test(me) && !rows.some((r) => r.pub === me)) {
    const p = await env.DB.prepare(
      `SELECT t.pid, t.g AS tr_g, t.s AS tr_s, t.b AS tr_b, t.first_day AS f FROM players p JOIN trophy_totals t ON t.pid = p.pid
       WHERE p.pub = ?1 AND p.flag = 0 AND t.g + t.s + t.b > 0`,
    )
      .bind(me)
      .first<Row & { pid: string; f: string }>();
    if (p) {
      const c = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM trophy_totals t JOIN players p ON p.pid = t.pid WHERE p.flag = 0 AND t.g + t.s + t.b > 0 AND
         (t.g > ?1 OR (t.g = ?1 AND (t.s > ?2 OR (t.s = ?2 AND (t.b > ?3 OR (t.b = ?3 AND (t.first_day < ?4 OR (t.first_day = ?4 AND t.pid < ?5))))))))`,
      )
        .bind(p.tr_g, p.tr_s, p.tr_b, p.f, p.pid)
        .first<{ n: number }>();
      mine = { rank: (c?.n ?? 0) + 1, score: p.tr_g + p.tr_s + p.tr_b, tr: tr(p) };
    }
  }
  const closed = (cl.results[0] as { d: string | null } | undefined)?.d ?? '';
  return json({ top: rows, me: mine, period: 'trophies', key: closed, api: 7 }, 200, hdr);
}

/** Eigene Pokale: Summen, die letzten 30, gestern, Serie (Tage mit Pokal hintereinander bis gestern) */
async function meInfo(env: Env, url: URL, now: number) {
  const pub = url.searchParams.get('pub') || '';
  if (!PUB_RE.test(pub)) return json({ error: 'pub' }, 422);
  const yday = dayKey(now - DAY_MS);
  const base = { day: dayKey(now), resetIn: resetIn(now) };
  const hdr = { 'cache-control': 'public, max-age=15' };
  const on = await v7OrBusy(env);
  if (on === null) return json({ error: 'busy' }, 503);
  if (!on) return json({ tr: { g: 0, s: 0, b: 0 }, list: [], yesterday: null, streak: 0, closed: null, ...base }, 200, hdr);
  type T = { day: string; tier: number; rank: number; score: number; n: number };
  const [list, tot, cl] = await env.DB.batch<unknown>([
    // n: Spieler in der Tagesliste dieses Tages ("#7 of 214 riders")
    env.DB.prepare(
      'SELECT t.day AS day, t.tier AS tier, t.rank AS rank, t.score AS score, COALESCE(d.entrants, 0) AS n FROM trophies t LEFT JOIN trophy_days d ON d.day = t.day WHERE t.pub = ?1 ORDER BY t.day DESC LIMIT 30',
    ).bind(pub),
    env.DB.prepare('SELECT COALESCE(SUM(tier = 1), 0) AS tr_g, COALESCE(SUM(tier = 2), 0) AS tr_s, COALESCE(SUM(tier = 3), 0) AS tr_b FROM trophies WHERE pub = ?1').bind(pub),
    env.DB.prepare('SELECT MAX(day) AS d FROM trophy_days'),
  ]);
  const rows = list.results as T[];
  // Serie: von gestern rückwärts, solange jeder Tag einen Pokal hat
  let streak = 0;
  let want = yday;
  const count = (days: string[]) => {
    for (const d of days) {
      if (d > want) continue;
      if (d !== want) return false;
      streak++;
      want = addDays(want, -1);
    }
    return true;
  };
  if (count(rows.map((r) => r.day)) && rows.length === 30 && streak === 30) {
    // sehr lange Serie: weiter zurück nachsehen
    const more = await env.DB.prepare('SELECT day FROM trophies WHERE pub = ?1 AND day <= ?2 ORDER BY day DESC LIMIT 400').bind(pub, want).all<{ day: string }>();
    count(more.results.map((r) => r.day));
  }
  const y = rows.find((r) => r.day === yday) ?? null;
  return json(
    {
      tr: tr(tot.results[0] as { tr_g: number; tr_s: number; tr_b: number }),
      list: rows,
      yesterday: y,
      streak,
      closed: (cl.results[0] as { d: string | null } | undefined)?.d ?? null,
      ...base,
      api: 7,
    },
    200,
    hdr,
  );
}

// ---------------------------------------------------------------- Läufe

/** Bremse je IP: true = noch erlaubt */
async function ipHit(env: Env, req: Request, prefix: string, now: number, max: number) {
  const ip = req.headers.get('cf-connecting-ip') || 'x';
  const ipKey = prefix + (await sha(ip + (env.SALT || ''))).slice(0, 16) + ':' + Math.floor(now / IP_WINDOW_MS);
  const hit = await env.DB.prepare('INSERT INTO hits (k, n) VALUES (?1, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind(ipKey).first<{ n: number }>();
  return (hit?.n ?? 0) <= max;
}

/**
 * Ab Version 7.4 sind alle Strecken gleich lang (1060 m). In offenen Tabs läuft noch eine Weile 7.3 mit Strecken bis
 * 1810 m (Streckenname endet auf ":0"): solche Läufe zählen auf 1060 m umgerechnet, wie die alten Bestwerte
 * (tools/scale74.mjs). Nur mit SCALE_OLD = "1", also erst, wenn 7.4 online ist.
 */
export function scaleOld(score: number, secs: number, course: unknown, env: { SCALE_OLD?: string }) {
  if (env.SCALE_OLD !== '1' || score < 40_000 || typeof course !== 'string' || !course.endsWith(':0')) return score;
  const steps = Math.max(0, Math.min(5, Math.round((secs - 56) / 7.5)));
  return Math.round((score * 1060) / (1060 + 150 * steps));
}

async function submit(req: Request, env: Env, now: number) {
  let body: { pid?: unknown; token?: unknown; score?: unknown; secs?: unknown; course?: unknown; ghost?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const on = await hasV7(env);
  const maxScore = num(env.MAX_SCORE, DEF_MAX_SCORE);
  const maxPs = num(env.MAX_PER_SEC, DEF_MAX_PER_SEC);
  const secs = Number(body.secs);
  const score = scaleOld(Number(body.score), secs, body.course, env);
  let bad = '', val = 0;
  if (!Number.isInteger(score) || score <= 0 || score > maxScore) [bad, val] = ['score', score];
  else if (!(secs >= MIN_SECS && secs <= MAX_SECS)) [bad, val] = ['secs', secs];
  else if (score / secs > maxPs) [bad, val] = ['pps', score / secs];

  // Bremse je IP (zählt auch abgewiesene Läufe)
  const ipOk = await ipHit(env, req, 'ip:', now, IP_MAX);
  if (bad) {
    // ab v7 mitzählen, damit sich die Grenzen an echten Zahlen einstellen lassen
    if (on && ipOk && Number.isFinite(val))
      await env.DB.prepare('INSERT INTO rejects (day, reason, n, top) VALUES (?1, ?2, 1, ?3) ON CONFLICT(day, reason) DO UPDATE SET n = n + 1, top = MAX(top, ?3)')
        .bind(dayKey(now), bad, Math.round(val * 10) / 10)
        .run()
        .catch((e) => console.error('rejects', e));
    return json({ error: bad === 'score' ? 'score' : 'run' }, 422);
  }
  if (!ipOk) return json({ error: 'slow down' }, 429);
  if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM hits WHERE k NOT LIKE ?1').bind('%:' + Math.floor(now / IP_WINDOW_MS)).run();

  // wer?
  let pid: string, name: string;
  const token = typeof body.token === 'string' ? body.token : '';
  const cg = token ? await verifyCg(token, env, now).catch(() => null) : null;
  if (cg) {
    pid = 'cg:' + String(cg.userId).slice(0, 64);
    name = String(cg.username).replace(/[^A-Za-z0-9._]/g, '').slice(0, 24) || 'Rider';
  } else {
    if (typeof body.pid !== 'string' || !GUEST_RE.test(body.pid)) return json({ error: 'pid' }, 422);
    pid = body.pid;
    name = guestName(pid);
  }
  const pub = (await sha(pid + '|' + (env.SALT || 'shred-park'))).slice(0, 12);

  const prev = await env.DB.prepare(`SELECT last_ts, day, best_day${on ? ', flag' : ''} FROM players WHERE pid = ?1`)
    .bind(pid)
    .first<{ last_ts: number; day: string; best_day: number; flag?: number }>();
  /** versteckt (ab v7): Lauf zählt weiter, aber keine Fahrlinie (sie würde nie gezeigt) */
  const hidden = on && prev?.flag === 1;
  if (prev && now - prev.last_ts < PLAYER_GAP_MS) return json({ error: 'slow down' }, 429);

  const wk = weekKey(now), dy = dayKey(now);
  const hour = Math.floor(now / HOUR_MS);
  const newInHour = !prev || Math.floor(prev.last_ts / HOUR_MS) !== hour ? 1 : 0;
  const upsert = on
    ? // ab v7 zusätzlich: Laufzeit des Laufs, der den Tagesbestwert setzt (day_secs). Im SET gelten die alten Werte der Zeile.
      env.DB.prepare(
        `INSERT INTO players (pid, pub, name, best_all, best_week, week, best_day, day, runs, last_ts, first_ts, day_secs)
         VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?4, ?6, 1, ?7, ?7, ?8)
         ON CONFLICT(pid) DO UPDATE SET
           name = ?3,
           best_all = MAX(best_all, ?4),
           best_week = CASE WHEN week = ?5 THEN MAX(best_week, ?4) ELSE ?4 END,
           week = ?5,
           day_secs = CASE WHEN day = ?6 AND best_day >= ?4 THEN day_secs ELSE ?8 END,
           best_day = CASE WHEN day = ?6 THEN MAX(best_day, ?4) ELSE ?4 END,
           day = ?6,
           runs = runs + 1,
           last_ts = ?7`,
      ).bind(pid, pub, name, score, wk, dy, now, secs)
    : env.DB.prepare(
        `INSERT INTO players (pid, pub, name, best_all, best_week, week, best_day, day, runs, last_ts, first_ts)
         VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?4, ?6, 1, ?7, ?7)
         ON CONFLICT(pid) DO UPDATE SET
           name = ?3,
           best_all = MAX(best_all, ?4),
           best_week = CASE WHEN week = ?5 THEN MAX(best_week, ?4) ELSE ?4 END,
           week = ?5,
           best_day = CASE WHEN day = ?6 THEN MAX(best_day, ?4) ELSE ?4 END,
           day = ?6,
           runs = runs + 1,
           last_ts = ?7`,
      ).bind(pid, pub, name, score, wk, dy, now);
  await env.DB.batch([
    upsert,
    // Stunden-Statistik: aktive Spieler, neue Spieler, Läufe, Punkte
    env.DB.prepare(
      `INSERT INTO hourly (h, players, newp, subs, amount, best) VALUES (?1, ?2, ?3, 1, ?4, ?4)
       ON CONFLICT(h) DO UPDATE SET players = players + ?2, newp = newp + ?3, subs = subs + 1, amount = amount + ?4, best = MAX(best, ?4)`,
    ).bind(hour, newInHour, prev ? 0 : 1, score),
  ]);
  // Pokal-Grenzen im Speicher nur verwerfen, wenn sich Teilnehmerzahl oder Bronze-Grenze ändern können (spart gelesene Zeilen)
  const memo = cutsMemo.get(dy);
  if (memo && (!prev || prev.day !== dy || !(prev.best_day > 0) || memo.b === null || score > memo.b)) cutsMemo.delete(dy);
  // Fahrlinie für die Tagesstrecke: nur heute oder gestern (Zeitzonen), nur wenn besser als der eigene bisherige
  const course = typeof body.course === 'string' ? body.course : '';
  const ghost = typeof body.ghost === 'string' ? body.ghost : '';
  const cday = course.slice(0, 10);
  if (!hidden && COURSE_RE.test(course) && (cday === dy || cday === dayKey(now - DAY_MS) || cday === dayKey(now + DAY_MS)) && ghost.length > 100 && ghost.length <= GHOST_MAX && /^[A-Za-z0-9+/=]+$/.test(ghost)) {
    // nur die besten 10 behalten. Ab v7 zählen versteckte Spieler dabei nicht mit (sonst verdrängen sie echte Fahrlinien);
    // ihre alten Zeilen bleiben bis zum Aufräumen nach 3 Tagen liegen (werden nie gezeigt). Abfragen je Zeile über den Schlüssel.
    const trim = on
      ? `DELETE FROM ghosts WHERE course = ?1 AND NOT EXISTS (SELECT 1 FROM players p WHERE p.pid = ghosts.pid AND p.flag = 1)
         AND pid NOT IN (SELECT g.pid FROM ghosts g LEFT JOIN players p ON p.pid = g.pid WHERE g.course = ?1 AND COALESCE(p.flag, 0) = 0
                         ORDER BY g.score DESC, g.ts ASC LIMIT ${GHOSTS_KEEP})`
      : `DELETE FROM ghosts WHERE course = ?1 AND pid NOT IN (SELECT pid FROM ghosts WHERE course = ?1 ORDER BY score DESC, ts ASC LIMIT ${GHOSTS_KEEP})`;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO ghosts (course, pid, pub, name, score, ts, data) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(course, pid) DO UPDATE SET name = ?4, score = ?5, ts = ?6, data = ?7 WHERE ?5 > ghosts.score`,
      ).bind(course, pid, pub, name, score, now, ghost),
      env.DB.prepare(trim).bind(course),
    ]);
    if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM ghosts WHERE ts < ?1').bind(now - 3 * DAY_MS).run();
  }
  if (!on) return json({ ok: true, pub, name });

  // Gast meldet sich an: Pokale der Gast-Kennung gehen aufs Konto (nur Tage, an denen das Konto noch keinen hat).
  // Die Gast-Kennung kennt nur das Gerät des Spielers, der Anmelde-Nachweis ist geprüft: Fremde Pokale holen geht nicht.
  // Ist die Gast-Kennung versteckt, bleiben ihre Pokale bei ihr (sonst kämen sie über das Konto wieder in die Pokal-Liste).
  // Übertrag und Summen in einer Transaktion (D1 batch), sonst blieben die Summen nach einem Fehler dazwischen für immer
  // falsch. Nur wenn es etwas zu tun gibt: der Gast hat Pokale, oder noch Summen (repariert auch einen alten halben Übertrag).
  if (cg && typeof body.pid === 'string' && GUEST_RE.test(body.pid)) {
    try {
      const has = await env.DB.prepare(
        'SELECT (EXISTS (SELECT 1 FROM trophies WHERE pid = ?1) OR EXISTS (SELECT 1 FROM trophy_totals WHERE pid = ?1 AND g + s + b > 0)) AS x',
      )
        .bind(body.pid)
        .first<{ x: number }>();
      if (has?.x)
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE trophies SET pid = ?2, pub = ?3, name = ?4
             WHERE pid = ?1 AND day NOT IN (SELECT day FROM trophies WHERE pid = ?2) AND NOT EXISTS (SELECT 1 FROM players WHERE pid = ?1 AND flag = 1)`,
          ).bind(body.pid, pid, pub, name),
          refreshTotals(env, body.pid),
          refreshTotals(env, pid),
        ]);
    } catch (e) {
      console.error('move', e);
    }
  }
  // 7.3: Gast meldet sich an: seine Bestwerte (Tag, Woche, Allzeit), Läufe und Fahrlinien gehen aufs Konto, die Gast-Zeile
  // verschwindet aus den Listen (Bestwerte 0; spielt das Gerät später wieder als Gast, zählt nur das Neue). Sonst stand
  // derselbe Spieler zweimal in der Bestenliste. Wie bei den Pokalen: nur mit geprüftem Konto, nicht für versteckte Gäste.
  if (cg && typeof body.pid === 'string' && GUEST_RE.test(body.pid) && body.pid !== pid) {
    try {
      const g = await env.DB.prepare('SELECT 1 AS x FROM players WHERE pid = ?1 AND flag = 0 AND (best_all > 0 OR runs > 0)')
        .bind(body.pid)
        .first<{ x: number }>();
      if (g) {
        await env.DB.batch([
          // im SET gelten die alten Werte der Konto-Zeile (day_secs vor best_day)
          env.DB.prepare(
            `UPDATE players AS a SET
               best_all = MAX(a.best_all, g.best_all),
               best_week = CASE WHEN g.week = a.week THEN MAX(a.best_week, g.best_week) ELSE a.best_week END,
               day_secs = CASE WHEN g.day = a.day AND g.best_day > a.best_day THEN g.day_secs ELSE a.day_secs END,
               best_day = CASE WHEN g.day = a.day THEN MAX(a.best_day, g.best_day) ELSE a.best_day END,
               runs = a.runs + g.runs,
               first_ts = CASE WHEN g.first_ts > 0 AND (a.first_ts = 0 OR g.first_ts < a.first_ts) THEN g.first_ts ELSE a.first_ts END
             FROM players AS g WHERE a.pid = ?2 AND g.pid = ?1 AND g.flag = 0`,
          ).bind(body.pid, pid),
          env.DB.prepare('UPDATE players SET best_all = 0, best_week = 0, best_day = 0, day_secs = 0, runs = 0 WHERE pid = ?1 AND flag = 0').bind(body.pid),
          // Fahrlinien: je Strecke bleibt die bessere, und sie gehört jetzt dem Konto
          env.DB.prepare(
            `DELETE FROM ghosts WHERE pid = ?2 AND EXISTS (SELECT 1 FROM ghosts g WHERE g.pid = ?1 AND g.course = ghosts.course AND g.score > ghosts.score)`,
          ).bind(body.pid, pid),
          env.DB.prepare(`DELETE FROM ghosts WHERE pid = ?1 AND EXISTS (SELECT 1 FROM ghosts a WHERE a.pid = ?2 AND a.course = ghosts.course)`).bind(body.pid, pid),
          env.DB.prepare('UPDATE ghosts SET pid = ?2, pub = ?3, name = ?4 WHERE pid = ?1').bind(body.pid, pid, pub, name),
        ]);
        cutsMemo.delete(dy);
      }
    } catch (e) {
      console.error('merge', e);
    }
  }
  const t = await env.DB.prepare('SELECT g AS tr_g, s AS tr_s, b AS tr_b FROM trophy_totals WHERE pid = ?1')
    .bind(pid)
    .first<{ tr_g: number; tr_s: number; tr_b: number }>()
    .catch(() => null);
  return json({ ok: true, pub, name, tr: tr(t ?? {}), api: 7 });
}

/** Die besten Fahrlinien einer Tagesstrecke */
async function ghosts(env: Env, url: URL) {
  const course = url.searchParams.get('course') || '';
  if (!COURSE_RE.test(course)) return json({ error: 'course' }, 422);
  type Row = { name: string; score: number; pub: string; data: string; tr_g?: number; tr_s?: number; tr_b?: number };
  const on = await v7On(env);
  const res = on
    ? await env.DB.prepare(
        `SELECT g.name, g.score, g.pub, g.data${TR_COLS} FROM ghosts g LEFT JOIN players p ON p.pid = g.pid LEFT JOIN trophy_totals t ON t.pid = g.pid
         WHERE g.course = ?1 AND COALESCE(p.flag, 0) = 0 ORDER BY g.score DESC, g.ts ASC LIMIT 11`,
      )
        .bind(course)
        .all<Row>()
    : await env.DB.prepare('SELECT name, score, pub, data FROM ghosts WHERE course = ?1 ORDER BY score DESC, ts ASC LIMIT 11').bind(course).all<Row>();
  const list = res.results.map((r) => (on ? { name: r.name, score: r.score, pub: r.pub, data: r.data, tr: tr(r) } : r));
  return json({ course, ghosts: list, ...(on ? { api: 7 } : {}) }, 200, { 'cache-control': 'public, max-age=30' });
}

/** Ein Schritt im Spiel (Trichter): je Tag und Schritt nur ein Zähler, keine Kennung wird gespeichert */
async function event(req: Request, env: Env, now: number) {
  let body: { ev?: unknown; v?: unknown; dev?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const ev = typeof body.ev === 'string' ? body.ev : '';
  if (!EVENTS.has(ev)) return json({ error: 'ev' }, 422);
  if (!(await ipHit(env, req, 'ev:', now, EV_IP_MAX))) return json({ error: 'slow down' }, 429);
  const day = dayKey(now);
  // zusätzlich je Spielversion (ab 6.1), damit sich Versionen direkt vergleichen lassen
  const v = typeof body.v === 'string' && /^\d{1,2}\.\d{1,2}\.\d{1,2}$/.test(body.v) ? body.v : '';
  // ab v7: Gerät (d = Desktop, m = Handy), alles andere wird nicht nach Gerät gezählt
  const dev = body.dev === 'd' || body.dev === 'm' ? body.dev : '';
  const on = dev ? await v7On(env) : false;
  const q = [env.DB.prepare('INSERT INTO funnel (day, ev, n) VALUES (?1, ?2, 1) ON CONFLICT(day, ev) DO UPDATE SET n = n + 1').bind(day, ev)];
  if (v) q.push(env.DB.prepare('INSERT INTO funnel_v (v, ev, n) VALUES (?1, ?2, 1) ON CONFLICT(v, ev) DO UPDATE SET n = n + 1').bind(v, ev));
  if (on) {
    q.push(env.DB.prepare('INSERT INTO funnel_dev (day, dev, ev, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT(day, dev, ev) DO UPDATE SET n = n + 1').bind(day, dev, ev));
    if (v) q.push(env.DB.prepare('INSERT INTO funnel_vdev (v, dev, ev, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT(v, dev, ev) DO UPDATE SET n = n + 1').bind(v, dev, ev));
  }
  await env.DB.batch(q);
  return json({ ok: true });
}

/** Schlüssel vergleichen, ohne dass die Laufzeit etwas verrät */
async function keyOk(given: string, want: string | undefined) {
  if (!want) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(given)), crypto.subtle.digest('SHA-256', enc.encode(want))]);
  return crypto.subtle.timingSafeEqual(a, b);
}

/** Zahlen für die Statistik-Seite: nur mit Schlüssel, Kennungen bleiben auf dem Server */
async function stats(req: Request, env: Env, now: number) {
  if (!(await keyOk(req.headers.get('x-stats-key') || '', env.STATS_KEY))) return json({ error: 'forbidden' }, 403);
  const hour = Math.floor(now / HOUR_MS);
  const [tot, act, hours, top, recent] = await env.DB.batch([
    env.DB.prepare(`SELECT COUNT(*) AS players, COALESCE(SUM(pid LIKE 'cg:%'), 0) AS cg, COALESCE(SUM(runs), 0) AS runs, COALESCE(MAX(best_all), 0) AS best FROM players`),
    env.DB.prepare(
      `SELECT COALESCE(SUM(last_ts > ?1), 0) AS h1, COALESCE(SUM(last_ts > ?2), 0) AS h24, COALESCE(SUM(last_ts > ?3), 0) AS d7,
              COALESCE(SUM(first_ts > ?2), 0) AS new24, COALESCE(SUM(first_ts > ?3), 0) AS new7 FROM players`,
    ).bind(now - HOUR_MS, now - 24 * HOUR_MS, now - 168 * HOUR_MS),
    env.DB.prepare('SELECT h, players, newp, subs, amount, best FROM hourly WHERE h > ?1 ORDER BY h').bind(hour - 24 * 31),
    env.DB.prepare(`SELECT name, best_all AS score, runs, last_ts, first_ts, pid LIKE 'cg:%' AS cg FROM players ORDER BY best_all DESC, last_ts ASC LIMIT 10`),
    env.DB.prepare(`SELECT name, best_all AS score, runs, last_ts, first_ts, pid LIKE 'cg:%' AS cg FROM players ORDER BY last_ts DESC LIMIT 25`),
  ]);
  const since = await env.DB.prepare('SELECT MIN(h) AS h FROM hourly').first<{ h: number | null }>();
  const funnel = await env.DB.prepare('SELECT day, ev, n FROM funnel WHERE day >= ?1 ORDER BY day').bind(dayKey(now - 31 * DAY_MS)).all<{ day: string; ev: string; n: number }>();
  const funnelV = await env.DB.prepare('SELECT v, ev, n FROM funnel_v ORDER BY v').all<{ v: string; ev: string; n: number }>().catch(() => ({ results: [] }));
  const out: Record<string, unknown> = {
    game: 'shred-park',
    now,
    tracking_since: since?.h != null ? since.h * HOUR_MS : null,
    totals: tot.results[0],
    active: act.results[0],
    hours: hours.results,
    top: top.results,
    recent: recent.results,
    funnel: funnel.results,
    funnel_v: funnelV.results,
  };
  if (await v7On(env)) {
    const from = dayKey(now - 31 * DAY_MS);
    const [fd, fvd, td, today, rj, cl, fw] = await env.DB.batch<unknown>([
      env.DB.prepare('SELECT day, dev, ev, n FROM funnel_dev WHERE day >= ?1 ORDER BY day').bind(from),
      env.DB.prepare('SELECT v, dev, ev, n FROM funnel_vdev ORDER BY v'),
      // skip = 1: Tag ohne Pokale übersprungen (Notbremse oder von Hand gesetzte Marke)
      env.DB.prepare("SELECT day, entrants, bronze_rank, awarded, ts, tok = 'skip' AS skip FROM trophy_days ORDER BY day DESC LIMIT 31"),
      // heutige Tagesliste zum Prüfen auf Schummeln (auch versteckte Spieler, mit flag); pub zum Verstecken, keine pid
      env.DB.prepare(
        `SELECT name, pub, best_day AS score, day_secs AS secs, CASE WHEN day_secs > 0 THEN ROUND(best_day / day_secs) END AS pps,
                runs, first_ts, pid LIKE 'cg:%' AS cg, flag
         FROM players WHERE day = ?1 AND best_day > 0 ORDER BY best_day DESC, last_ts ASC, pid ASC LIMIT 30`,
      ).bind(dayKey(now)),
      env.DB.prepare('SELECT day, reason, n, top FROM rejects WHERE day >= ?1 ORDER BY day').bind(from),
      env.DB.prepare('SELECT MAX(day) AS d FROM trophy_days'),
      // Spieler, die an diesem Tag ihren ersten Pokal gewonnen haben (Nenner für "kommen Gewinner wieder?")
      env.DB.prepare('SELECT first_day AS day, COUNT(*) AS n FROM trophy_totals WHERE first_day >= ?1 AND g + s + b > 0 GROUP BY first_day ORDER BY day').bind(from),
    ]);
    // Tagesabschluss im Blick: closed = letzter geschlossener Tag, close_lag = true heißt "gestern ist noch offen"
    // (dann nimmt /submit keine Läufe an, 503). close_fail = letzter Fehler, nur aus dem Isolate, das diese Anfrage beantwortet.
    const closed = (cl.results[0] as { d: string | null } | undefined)?.d ?? null;
    Object.assign(out, {
      funnel_dev: fd.results,
      funnel_vdev: fvd.results,
      trophy_days: td.results,
      first_winners: fw.results,
      today: today.results,
      rejects: rj.results,
      closed,
      close_lag: !closed || closed < dayKey(now - DAY_MS),
      close_fail: closeFail,
      api: 7,
    });
  }
  return json(out, 200, { 'cache-control': 'no-store' });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const now = clock(req, env);
    const path = url.pathname;
    try {
      if (req.method === 'POST' && (path === '/submit' || path === '/event') && !gameOrigin(req)) return json({ error: 'origin' }, 403);
      // Tagesabschluss vor allem, was players liest oder schreibt
      const reads = req.method === 'GET' && (path === '/top' || path === '/me' || path === '/ghosts' || path === '/stats');
      if (reads || (req.method === 'POST' && path === '/submit')) {
        try {
          await ensureClosed(env, now, ctx);
        } catch (e) {
          console.error('close', e);
          // ein Lauf darf den gestrigen Tagesbestwert erst überschreiben, wenn der Tag geschlossen ist
          if (!reads) return json({ error: 'busy' }, 503);
        }
      }
      if (req.method === 'GET' && path === '/top') return await top(env, url, now);
      if (req.method === 'GET' && path === '/me') return await meInfo(env, url, now);
      if (req.method === 'GET' && path === '/ghosts') return await ghosts(env, url);
      if (req.method === 'POST' && path === '/submit') return await submit(req, env, now);
      if (req.method === 'GET' && path === '/stats') return await stats(req, env, now);
      if (req.method === 'POST' && path === '/event') return await event(req, env, now);
      return json({ error: 'not found' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: 'server' }, 500);
    }
  },

  /** Cron (wrangler.toml, 00:01 bis 00:26 UTC alle 5 Minuten): Tagesabschluss auch dann, wenn nach Mitternacht niemand spielt. Echte Zeit. */
  async scheduled(ctl: ScheduledController, env: Env): Promise<void> {
    await ensureClosed(env, ctl.scheduledTime);
  },
};
