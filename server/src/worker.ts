// Bestenliste für Shred Park (Cloudflare Worker + D1).
//   GET  /top?period=all|week|day&me=<pub>  -> { top: [{ name, score, pub }], me: { rank, score } | null }
//   POST /submit { pid, token?, score, secs } -> { ok, pub, name }
//   POST /event { ev }                         -> zählt Schritte im Spiel (einmal je Gerät, z. B. erster Lauf)
//   GET  /stats (Header x-stats-key)           -> Zahlen für die Statistik-Seite (nur mit Schlüssel)
// Namen: CrazyGames-Name aus dem geprüften Anmelde-Nachweis (RS256, JWKS von CrazyGames),
// sonst "Rider" + 4 Ziffern aus der Gast-Kennung. Freie Namen werden nie übernommen.

export interface Env {
  DB: D1Database;
  CG_GAME_ID?: string;
  MAX_SCORE?: string;
  /** geheimer Zusatz für die öffentlichen Kennungen (wrangler secret put SALT) */
  SALT?: string;
  /** Schlüssel für GET /stats (wrangler secret put STATS_KEY) */
  STATS_KEY?: string;
  /** nur für Tests: andere Schlüssel-Adresse */
  CG_JWKS_URL?: string;
}

const JWKS_URL = 'https://userportal.crazygames.com/.well-known/jwks.json';
const MIN_SECS = 25;
const MAX_SECS = 400;
const MAX_PER_SEC = 2500;
const PLAYER_GAP_MS = 20_000;
const IP_WINDOW_MS = 10 * 60_000;
const IP_MAX = 30;
const HOUR_MS = 3600_000;
/** Schritte, die das Spiel melden darf (je Gerät einmal, "back" einmal je Tag) */
const EVENTS = new Set(['open', 'play', 'run1', 'run3', 'run10', 't5', 't15', 't30', 'back']);
const EV_IP_MAX = 60;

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
async function verifyCg(token: string, env: Env): Promise<CgClaims | null> {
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
  if (claims.exp && claims.exp * 1000 < Date.now()) return null;
  if (env.CG_GAME_ID && String(claims.gameId) !== env.CG_GAME_ID) return null;
  if (!claims.userId || !claims.username) return null;
  return claims;
  return null;
}

async function top(env: Env, url: URL) {
  const period = url.searchParams.get('period') || 'all';
  const me = url.searchParams.get('me') || '';
  const now = Date.now();
  let rows: { name: string; score: number; pub: string }[];
  let mine: { rank: number; score: number } | null = null;
  const col = period === 'week' ? 'best_week' : period === 'day' ? 'best_day' : 'best_all';
  const where = period === 'week' ? 'week = ?1 AND best_week > 0' : period === 'day' ? 'day = ?1 AND best_day > 0' : 'best_all > 0 AND ?1 = ?1';
  const key = period === 'week' ? weekKey(now) : period === 'day' ? dayKey(now) : '';
  const res = await env.DB.prepare(`SELECT name, ${col} AS score, pub FROM players WHERE ${where} ORDER BY ${col} DESC, last_ts ASC LIMIT 10`)
    .bind(key)
    .all<{ name: string; score: number; pub: string }>();
  rows = res.results;
  if (/^[0-9a-f]{12}$/.test(me) && !rows.some((r) => r.pub === me)) {
    const p = await env.DB.prepare(`SELECT ${col} AS score FROM players WHERE pub = ?2 AND ${where}`).bind(key, me).first<{ score: number }>();
    if (p) {
      const c = await env.DB.prepare(`SELECT COUNT(*) AS n FROM players WHERE ${where} AND ${col} > ?2`).bind(key, p.score).first<{ n: number }>();
      mine = { rank: (c?.n ?? 0) + 1, score: p.score };
    }
  }
  return json({ top: rows, me: mine, period, key }, 200, { 'cache-control': 'public, max-age=20' });
}

async function submit(req: Request, env: Env) {
  let body: { pid?: unknown; token?: unknown; score?: unknown; secs?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const maxScore = Number(env.MAX_SCORE || 150000);
  const score = Number(body.score), secs = Number(body.secs);
  if (!Number.isInteger(score) || score <= 0 || score > maxScore) return json({ error: 'score' }, 422);
  if (!(secs >= MIN_SECS && secs <= MAX_SECS) || score / secs > MAX_PER_SEC) return json({ error: 'run' }, 422);

  // Bremse je IP
  const now = Date.now();
  const ip = req.headers.get('cf-connecting-ip') || 'x';
  const ipKey = 'ip:' + (await sha(ip + (env.SALT || ''))).slice(0, 16) + ':' + Math.floor(now / IP_WINDOW_MS);
  const hit = await env.DB.prepare('INSERT INTO hits (k, n) VALUES (?1, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind(ipKey).first<{ n: number }>();
  if ((hit?.n ?? 0) > IP_MAX) return json({ error: 'slow down' }, 429);
  if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM hits WHERE k NOT LIKE ?1').bind('%:' + Math.floor(now / IP_WINDOW_MS)).run();

  // wer?
  let pid: string, name: string;
  const token = typeof body.token === 'string' ? body.token : '';
  const cg = token ? await verifyCg(token, env).catch(() => null) : null;
  if (cg) {
    pid = 'cg:' + String(cg.userId).slice(0, 64);
    name = String(cg.username).replace(/[^A-Za-z0-9._]/g, '').slice(0, 24) || 'Rider';
  } else {
    if (typeof body.pid !== 'string' || !/^g:[a-z0-9]{12,32}$/.test(body.pid)) return json({ error: 'pid' }, 422);
    pid = body.pid;
    name = guestName(pid);
  }
  const pub = (await sha(pid + '|' + (env.SALT || 'shred-park'))).slice(0, 12);

  const prev = await env.DB.prepare('SELECT last_ts FROM players WHERE pid = ?1').bind(pid).first<{ last_ts: number }>();
  if (prev && now - prev.last_ts < PLAYER_GAP_MS) return json({ error: 'slow down' }, 429);

  const wk = weekKey(now), dy = dayKey(now);
  const hour = Math.floor(now / HOUR_MS);
  const newInHour = !prev || Math.floor(prev.last_ts / HOUR_MS) !== hour ? 1 : 0;
  await env.DB.batch([
    env.DB.prepare(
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
    ).bind(pid, pub, name, score, wk, dy, now),
    // Stunden-Statistik: aktive Spieler, neue Spieler, Läufe, Punkte
    env.DB.prepare(
      `INSERT INTO hourly (h, players, newp, subs, amount, best) VALUES (?1, ?2, ?3, 1, ?4, ?4)
       ON CONFLICT(h) DO UPDATE SET players = players + ?2, newp = newp + ?3, subs = subs + 1, amount = amount + ?4, best = MAX(best, ?4)`,
    ).bind(hour, newInHour, prev ? 0 : 1, score),
  ]);
  return json({ ok: true, pub, name });
}

/** Ein Schritt im Spiel (Trichter): je Tag und Schritt nur ein Zähler, keine Kennung wird gespeichert */
async function event(req: Request, env: Env) {
  let body: { ev?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const ev = typeof body.ev === 'string' ? body.ev : '';
  if (!EVENTS.has(ev)) return json({ error: 'ev' }, 422);
  const now = Date.now();
  const ip = req.headers.get('cf-connecting-ip') || 'x';
  const ipKey = 'ev:' + (await sha(ip + (env.SALT || ''))).slice(0, 16) + ':' + Math.floor(now / IP_WINDOW_MS);
  const hit = await env.DB.prepare('INSERT INTO hits (k, n) VALUES (?1, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind(ipKey).first<{ n: number }>();
  if ((hit?.n ?? 0) > EV_IP_MAX) return json({ error: 'slow down' }, 429);
  await env.DB.prepare('INSERT INTO funnel (day, ev, n) VALUES (?1, ?2, 1) ON CONFLICT(day, ev) DO UPDATE SET n = n + 1').bind(dayKey(now), ev).run();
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
async function stats(req: Request, env: Env) {
  if (!(await keyOk(req.headers.get('x-stats-key') || '', env.STATS_KEY))) return json({ error: 'forbidden' }, 403);
  const now = Date.now(), hour = Math.floor(now / HOUR_MS);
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
  const funnel = await env.DB.prepare('SELECT day, ev, n FROM funnel WHERE day >= ?1 ORDER BY day').bind(dayKey(now - 31 * 24 * HOUR_MS)).all<{ day: string; ev: string; n: number }>();
  return json(
    {
      game: 'shred-park',
      now,
      tracking_since: since?.h != null ? since.h * HOUR_MS : null,
      totals: tot.results[0],
      active: act.results[0],
      hours: hours.results,
      top: top.results,
      recent: recent.results,
      funnel: funnel.results,
    },
    200,
    { 'cache-control': 'no-store' },
  );
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (req.method === 'GET' && url.pathname === '/top') return await top(env, url);
      if (req.method === 'POST' && url.pathname === '/submit') return await submit(req, env);
      if (req.method === 'GET' && url.pathname === '/stats') return await stats(req, env);
      if (req.method === 'POST' && url.pathname === '/event') return await event(req, env);
      return json({ error: 'not found' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: 'server' }, 500);
    }
  },
};
