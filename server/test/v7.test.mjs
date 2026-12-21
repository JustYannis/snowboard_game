// Lokale Tests für den Worker v7 (Tagespokal, neue Endpunkte, Abwärtskompatibilität zum Spiel 6.2.3).
// Läuft gegen einen laufenden "wrangler dev" mit Testuhr, nur lokal (nie --remote):
//   npx wrangler dev --local --port 8787 --persist-to <ordner> --test-scheduled --var TEST_CLOCK:1 \
//     --var STATS_KEY:testkey --var CG_JWKS_URL:http://127.0.0.1:8788/jwks.json
//   node test/v7.test.mjs fresh      Datenbank aus schema.sql: alles mit 3+ simulierten Tagen
//   node test/v7.test.mjs migrated   alte schema.sql (6.2.3) + test/legacy-sample.sql + migrate-v7.sql
//   node test/v7.test.mjs legacy     alte schema.sql + test/legacy-sample.sql, ohne Migration
//   node test/v7.test.mjs race2      frische Datenbank, zweiter wrangler dev (Port 8789) auf derselben Datenbank
// Alles zusammen: bash test/run-local.sh. Das Skript stellt selbst die Schlüssel (JWKS) auf Port 8788 bereit.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';

const MODE = process.argv[2] || 'fresh';
const BASE = process.env.WORKER_URL || 'http://127.0.0.1:8787';
const BASE2 = process.env.WORKER_URL2 || 'http://127.0.0.1:8789';
// nur für den lokalen Datenbank-Zugang von wrangler dev (Explorer), keine Verbindung zur echten Datenbank
const DB_ID = /database_id\s*=\s*"([^"]+)"/.exec(fs.readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'))[1];

let pass = 0, fail = 0;
function ok(cond, name, info) {
  if (cond) pass++;
  else {
    fail++;
    console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info).slice(0, 600));
  }
}
const eq = (got, want, name) => ok(JSON.stringify(got) === JSON.stringify(want), name, { got, want });

const at = (day, hms = '12:00:00') => Date.parse(`${day}T${hms}Z`);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const ipOf = (s) => {
  const h = crypto.createHash('sha1').update(s).digest();
  return `10.${h[0]}.${h[1]}.${h[2]}`;
};

async function call(method, path, { now, body, ip = '10.200.0.1', base = BASE } = {}) {
  const headers = { 'x-test-now': String(now), 'cf-connecting-ip': ip };
  if (body) Object.assign(headers, { 'content-type': 'application/json', origin: 'http://localhost' });
  if (path === '/stats') headers['x-stats-key'] = 'testkey';
  const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let j = null;
  try {
    j = await r.json();
  } catch {
    /* keine JSON-Antwort */
  }
  return { status: r.status, j };
}
async function sql(q) {
  const r = await fetch(`${BASE}/cdn-cgi/local/explorer/api/d1/database/${DB_ID}/raw`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sql: q }) });
  const d = await r.json();
  if (!d.success) throw new Error(JSON.stringify(d.errors));
  const res = d.result[d.result.length - 1].results;
  return res.rows.map((row) => Object.fromEntries(res.columns.map((c, i) => [c, row[i]])));
}

// ---- CrazyGames-Anmeldung nachstellen: eigener RSA-Schlüssel, JWKS auf Port 8788
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const KID = 'test-' + crypto.randomBytes(4).toString('hex');
const JWK = { ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' };
const jwksServer = http.createServer((_, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [JWK] })));
await new Promise((r) => jwksServer.listen(8788, '127.0.0.1', r));
function token(id, name, now, key = privateKey) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const hp = enc({ alg: 'RS256', kid: KID, typ: 'JWT' }) + '.' + enc({ userId: id, username: name, gameId: 'test', exp: Math.floor(now / 1000) + 3600 });
  return hp + '.' + crypto.sign('sha256', Buffer.from(hp), key).toString('base64url');
}

// ---- Modell der Tageslisten (wie der Server sie beim Abschluss sehen muss)
const model = {}; // Tag -> Map(pid -> { best, last })
const flagged = new Set();
const pubs = {}; // pid -> pub
const owned = []; // erwartete Pokale { day, pid, rank, tier, score }

const guest = (name) => ({ pid: 'g:' + (name + '000000000000').slice(0, 12) });
async function run(p, day, hms, score, o = {}) {
  const now = typeof hms === 'number' ? hms : at(day, hms);
  const body = { pid: p.pid, score, secs: o.secs ?? 60, v: 4 };
  if (p.cg) body.token = token(p.cg.id, p.cg.name, now, o.badToken ? other : privateKey);
  if (o.ghost) Object.assign(body, { course: o.course ?? `${day}:1`, ghost: o.ghost });
  const r = await call('POST', '/submit', { now, body, ip: o.ip ?? ipOf(p.pid), base: o.base });
  if (r.status === 200) {
    const eff = p.cg && !o.badToken ? 'cg:' + p.cg.id : p.pid;
    pubs[eff] = r.j.pub;
    const m = (model[day] ??= new Map());
    m.set(eff, { best: Math.max(m.get(eff)?.best ?? 0, score), last: now });
  }
  if (!o.quiet) ok(r.status === (o.expect ?? 200), `submit ${p.pid} ${day} ${score}`, r);
  return r;
}
function ranking(day) {
  return [...(model[day] ?? new Map())]
    .filter(([pid]) => !flagged.has(pid))
    .sort((a, b) => b[1].best - a[1].best || a[1].last - b[1].last || (a[0] < b[0] ? -1 : 1))
    .map(([pid, e], i) => ({ pid, rank: i + 1, score: e.best }));
}
const bOf = (_n) => 20;
/** erwarteter Platz direkt aus der Datenbank (Reihenfolge wie die Liste, ohne versteckte Spieler) */
async function sqlRank(col, cond, pub) {
  const [r] = await sql(
    `SELECT COUNT(*) + 1 AS r FROM players p, (SELECT ${col} AS s, last_ts AS lt, pid FROM players WHERE pub = '${pub}') m
     WHERE ${cond} AND p.${col} > 0 AND p.flag = 0 AND (p.${col} > m.s OR (p.${col} = m.s AND (p.last_ts < m.lt OR (p.last_ts = m.lt AND p.pid < m.pid))))`,
  );
  return r.r;
}
const tierOf = (rk) => (rk <= 3 ? 1 : rk <= 10 ? 2 : 3);
async function flag(pid) {
  await sql(`UPDATE players SET flag = 1 WHERE pub = '${pubs[pid]}'`);
  flagged.add(pid);
}
/** Abschluss eines Tages prüfen: genau die erwarteten Plätze, Stufen und Punkte */
async function checkClosed(day) {
  const r = ranking(day);
  const B = bOf(r.length);
  const want = r.filter((x) => x.rank <= B).map((x) => ({ pid: x.pid, rank: x.rank, tier: tierOf(x.rank), score: x.score }));
  const got = await sql(`SELECT pid, rank, tier, score FROM trophies WHERE day = '${day}' ORDER BY rank`);
  // Pokale, die inzwischen aufs Konto gewandert sind, zählen beim Konto
  eq(got.map((x) => x.rank), want.map((x) => x.rank), `${day}: Plätze 1..${B}`);
  eq(got.map(({ rank, tier, score }) => ({ rank, tier, score })), want.map(({ rank, tier, score }) => ({ rank, tier, score })), `${day}: Stufen und Punkte`);
  eq(got.map((x) => x.pid), want.map((x) => x.pid), `${day}: richtige Spieler`);
  const td = await sql(`SELECT entrants, bronze_rank, awarded FROM trophy_days WHERE day = '${day}'`);
  eq(td, [{ entrants: r.length, bronze_rank: B, awarded: want.length }], `${day}: trophy_days`);
  for (const w of want) owned.push({ day, ...w });
}
function ownedTr(pid) {
  const t = { g: 0, s: 0, b: 0 };
  for (const o of owned) if (o.pid === pid) t['gsb'[o.tier - 1]]++;
  return t;
}
/** erwartete ewige Pokal-Liste */
function board() {
  const m = new Map();
  for (const o of owned) {
    const e = m.get(o.pid) ?? { pid: o.pid, g: 0, s: 0, b: 0, first: o.day };
    e['gsb'[o.tier - 1]]++;
    if (o.day < e.first) e.first = o.day;
    m.set(o.pid, e);
  }
  return [...m.values()].filter((e) => !flagged.has(e.pid)).sort((a, b) => b.g - a.g || b.s - a.s || b.b - a.b || (a.first < b.first ? -1 : a.first > b.first ? 1 : a.pid < b.pid ? -1 : 1));
}
/** Antwortfelder, die das Spiel 6.2.3 liest (src/leaderboard.ts, src/funnel.ts) */
function shape623(path, j) {
  if (path === '/submit') ok(j?.ok === true && /^[0-9a-f]{12}$/.test(j.pub) && typeof j.name === 'string', '6.2.3 /submit', j);
  if (path === '/top') {
    ok(Array.isArray(j?.top) && j.top.every((r) => typeof r.name === 'string' && typeof r.score === 'number' && typeof r.pub === 'string'), '6.2.3 /top rows', j);
    ok(j.me === null || (typeof j.me.rank === 'number' && typeof j.me.score === 'number'), '6.2.3 /top me', j.me);
  }
  if (path === '/ghosts') ok(Array.isArray(j?.ghosts) && j.ghosts.every((g) => typeof g.name === 'string' && typeof g.score === 'number' && typeof g.pub === 'string' && typeof g.data === 'string'), '6.2.3 /ghosts', j);
}
async function schemaPrint() {
  const cols = await sql(
    `SELECT m.name AS t, p.cid, p.name, p.type, p."notnull" AS nn, p.dflt_value AS d, p.pk FROM sqlite_master m JOIN pragma_table_info(m.name) p
     WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%' AND m.name <> 'd1_migrations' ORDER BY m.name, p.cid`,
  );
  const idx = await sql(
    `SELECT m.name AS i, m.tbl_name AS t, x.seqno, x.name, x."desc" AS d FROM sqlite_master m JOIN pragma_index_xinfo(m.name) x
     WHERE m.type = 'index' AND m.name NOT LIKE 'sqlite_%' AND x.key = 1 ORDER BY m.name, x.seqno`,
  );
  if (process.env.SCHEMA_OUT) fs.writeFileSync(process.env.SCHEMA_OUT, JSON.stringify({ cols, idx }, null, 1));
}
const GHOST = 'QUJD'.repeat(40);

// =====================================================================================================
async function fresh() {
  const D1 = '2030-01-01', D2 = '2030-01-02', D3 = '2030-01-03', D4 = '2030-01-04', D5 = '2030-01-05', D6 = '2030-01-06';
  // Cron mit echter Uhr: allererster Abschluss legt nur eine Marke für gestern an, ohne Pokale
  const cron = await fetch(BASE + '/__scheduled?cron=1+0+*+*+*');
  ok(cron.status === 200, 'cron läuft', cron.status);
  const realY = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  eq(await sql('SELECT day, awarded FROM trophy_days'), [{ day: realY, awarded: 0 }], 'Cron: Start-Marke für gestern, keine Pokale');

  // ---- Tag 1: 40 Gäste, ein Gerät G (meldet sich später an), ein Schummler F
  const P = Array.from({ length: 40 }, (_, i) => guest('tp' + String(i).padStart(4, '0')));
  const G = guest('gdevice'), F = guest('cheater');
  for (let i = 0; i < 40; i++) await run(P[i], D1, at(D1, '10:00:00') + i * 30_000, i === 12 ? 79000 : 90000 - i * 1000, { secs: 60 + i });
  await run(G, D1, '11:00:00', 89500, { ghost: GHOST });
  await run(F, D1, '11:01:00', 150000, { secs: 61, ghost: GHOST });
  await flag(F.pid);
  await run(P[3], D1, '13:00:00', 95000, { secs: 70 }); // verbessert: neuer Tagesbestwert, day_secs 70
  await run(P[4], D1, '13:00:00', 500, { secs: 30 }); // schlechter: day_secs bleibt 64
  await run(P[11], D1, '13:00:00', 100, { secs: 30 }); // Gleichstand 79000 mit P12: wer zuletzt gemeldet hat, steht hinten

  // Liste am Abend: Grenzen, versteckter Spieler, eigener Platz
  const r1 = ranking(D1);
  const t1 = await call('GET', `/top?period=day&me=${pubs[P[30].pid]}`, { now: at(D1, '23:00:00') });
  eq(t1.j.top.map((x) => x.pub), r1.slice(0, 10).map((x) => pubs[x.pid]), 'Tag 1: Top 10 wie Modell');
  eq(t1.j.cuts, { g: r1[2].score, s: r1[9].score, b: r1[19].score, bRank: 20, n: r1.length }, 'Tag 1: cuts');
  eq(t1.j.me, { rank: r1.find((x) => x.pid === P[30].pid).rank, score: 60000, tr: { g: 0, s: 0, b: 0 } }, 'Tag 1: me mit Platz und tr');
  ok(t1.j.api === 7 && t1.j.resetIn === 3600 && t1.j.top.every((r) => r.tr && r.tr.g === 0), 'Tag 1: api, resetIn, tr je Zeile', t1.j);
  shape623('/top', t1.j);
  const tie = await call('GET', `/top?period=day&me=${pubs[P[11].pid]}`, { now: at(D1, '23:00:00') });
  eq(tie.j.me?.rank, r1.find((x) => x.pid === P[11].pid).rank, 'Tag 1: Gleichstand, Platz nach Meldezeit');
  const tf = await call('GET', `/top?period=day&me=${pubs[F.pid]}`, { now: at(D1, '23:00:00') });
  ok(tf.j.me === null && !tf.j.top.some((r) => r.pub === pubs[F.pid]), 'versteckter Spieler nicht in der Tagesliste', tf.j);
  for (const per of ['all', 'week']) {
    const t = await call('GET', `/top?period=${per}`, { now: at(D1, '23:00:00') });
    ok(t.status === 200 && !t.j.top.some((r) => r.pub === pubs[F.pid]) && t.j.top.every((r) => r.tr), `versteckter Spieler nicht in ${per}`, t.j);
    shape623('/top', t.j);
  }
  const gh1 = await call('GET', `/ghosts?course=${D1}:1`, { now: at(D1, '23:00:00') });
  ok(gh1.j.ghosts.length === 1 && gh1.j.ghosts[0].pub === pubs[G.pid] && gh1.j.ghosts[0].tr, 'Ghosts: versteckter Spieler fehlt, tr dabei', gh1.j);
  shape623('/ghosts', gh1.j);
  const st1 = await call('GET', '/stats', { now: at(D1, '23:00:00') });
  const row3 = st1.j.today.find((r) => r.pub === pubs[P[3].pid]), row4 = st1.j.today.find((r) => r.pub === pubs[P[4].pid]);
  ok(row3?.secs === 70 && row3.pps === Math.round(95000 / 70) && row4?.secs === 64 && row4.score === 86000, 'day_secs gehört zum Tagesbestwert', { row3, row4 });
  ok(st1.j.today.find((r) => r.pub === pubs[F.pid])?.flag === 1 && st1.j.today.length === 30 && !JSON.stringify(st1.j.today).includes('"g:'), '/stats today: mit flag, ohne pid', st1.j.today.slice(0, 2));

  // ---- Mitternacht: viele Anfragen gleichzeitig, darunter neue Läufe von Spielern aus Tag 1
  const n0 = at(D2, '00:00:01');
  const burst = [];
  for (let i = 0; i < 10; i++) burst.push(run(P[i], D2, n0 + i, 1000 + i, { quiet: true }));
  for (let i = 0; i < 15; i++) burst.push(call('GET', '/top?period=day', { now: n0 }));
  for (let i = 0; i < 5; i++) burst.push(call('GET', `/me?pub=${pubs[P[i].pid]}`, { now: n0 }));
  burst.push(call('GET', `/ghosts?course=${D2}:1`, { now: n0 }));
  const res = await Promise.all(burst);
  eq(res.map((r) => r.status).filter((s) => s !== 200), [], 'Mitternacht: alle Anfragen 200');
  eq((await sql(`SELECT COUNT(*) AS n FROM trophy_days WHERE day = '${D1}'`))[0].n, 1, 'Tag 1 genau einmal geschlossen');
  await checkClosed(D1);
  const me0 = await call('GET', `/me?pub=${pubs[P[3].pid]}`, { now: at(D2, '08:00:00') });
  eq(me0.j.yesterday, { day: D1, tier: 1, rank: 1, score: 95000, n: ranking(D1).length }, '/me yesterday (n = Spieler der Tagesliste)');
  ok(me0.j.streak === 1 && me0.j.closed === D1 && me0.j.day === D2 && me0.j.resetIn === 16 * 3600 && me0.j.tr.g === 1, '/me streak, closed, day, resetIn', me0.j);

  // ---- Tag 2: 261 Spieler (B = 27), Konto A auf einem anderen Gerät, G gewinnt wieder, F schummelt weiter
  const A = { pid: guest('hdevice').pid, cg: { id: 'u1', name: 'TestAcc' } };
  const Q = Array.from({ length: 248 }, (_, j) => guest('tq' + String(j).padStart(4, '0')));
  for (let j = 0; j < Q.length; j++) await run(Q[j], D2, at(D2, '09:00:00') + j * 1000, 50000 - j * 100, j === 0 ? { ghost: GHOST } : {});
  await run(G, D2, '10:00:00', 99000, { ghost: GHOST });
  await run(guest('boundary'), D2, '10:00:00', 75000, { secs: 30 }); // genau 2500 Punkte je Sekunde: gilt
  await run(A, D2, '10:30:00', 49650);
  await run(F, D2, '10:40:00', 140000, { ghost: GHOST });
  // Plausibilität: über MAX_SCORE, zu kurz, zu viele Punkte je Sekunde
  eq((await run(guest('rej1'), D2, '11:00:00', 300001, { expect: 422 })).j, { error: 'score' }, 'MAX_SCORE 300000');
  eq((await run(guest('rej2'), D2, '11:00:00', 1000, { secs: 20, expect: 422 })).j, { error: 'run' }, 'MIN_SECS');
  eq((await run(guest('rej3'), D2, '11:00:00', 150100, { secs: 60, expect: 422 })).j, { error: 'run' }, 'MAX_PER_SEC 2500');
  const r2 = ranking(D2);
  ok(r2.length === 261, 'Tag 2: 261 Spieler', r2.length);
  const t2 = await call('GET', '/top?period=day', { now: at(D2, '23:30:00') });
  eq(t2.j.cuts, { g: r2[2].score, s: r2[9].score, b: r2[19].score, bRank: 20, n: 261 }, 'Tag 2: cuts mit B = 20 (fest)');
  // Grenzen im Speicher: nach jedem Lauf sofort richtig (weit unter B, über B, neuer Spieler)
  const cutsNow = async (name) => {
    const r = ranking(D2), t = await call('GET', '/top?period=day', { now: at(D2, '23:35:00') });
    eq(t.j.cuts, { g: r[2].score, s: r[9].score, b: r[bOf(r.length) - 1].score, bRank: bOf(r.length), n: r.length }, name);
  };
  await run(Q[200], D2, '23:31:00', 30050);
  await cutsNow('cuts: Lauf weit unter B ändert nichts');
  await run(Q[100], D2, '23:32:00', 48000);
  await cutsNow('cuts: Lauf über B verschiebt B sofort');
  await run(guest('cutnew1'), D2, '23:33:00', 100);
  await cutsNow('cuts: neuer Spieler zählt sofort');
  const gh2 = await call('GET', `/ghosts?course=${D2}:1`, { now: at(D2, '23:30:00') });
  eq(gh2.j.ghosts.map((g) => [g.pub, g.tr]), [[pubs[G.pid], { g: 1, s: 0, b: 0 }], [pubs[Q[0].pid], { g: 0, s: 0, b: 0 }]], 'Ghosts Tag 2: tr, ohne versteckten');
  // Trichter mit Gerät
  for (const [ev, dev] of [['trophy_shown', 'd'], ['trophy_shown', 'd'], ['trophy_won', 'm'], ['run1', 'x'], ['tmr_shown', undefined], ['trophy_claimed_next_day', 'm']]) {
    const e = await call('POST', '/event', { now: at(D2, '12:00:00'), body: { ev, v: '7.0.0', ...(dev ? { dev } : {}) } });
    eq(e.j, { ok: true }, `/event ${ev} ${dev}`);
  }
  ok((await call('POST', '/event', { now: at(D2, '12:00:00'), body: { ev: 'nope', dev: 'd' } })).status === 422, '/event unbekannt -> 422');
  const st2 = await call('GET', '/stats', { now: at(D2, '23:30:00') });
  eq(st2.j.funnel_dev.filter((r) => r.day === D2).sort((a, b) => (a.dev + a.ev < b.dev + b.ev ? -1 : 1)), [{ day: D2, dev: 'd', ev: 'trophy_shown', n: 2 }, { day: D2, dev: 'm', ev: 'trophy_claimed_next_day', n: 1 }, { day: D2, dev: 'm', ev: 'trophy_won', n: 1 }].sort((a, b) => (a.dev + a.ev < b.dev + b.ev ? -1 : 1)), 'funnel_dev', );
  ok(st2.j.funnel_vdev.length === 3 && st2.j.funnel_vdev.every((r) => r.v === '7.0.0'), 'funnel_vdev', st2.j.funnel_vdev);
  ok(st2.j.funnel.some((r) => r.day === D2 && r.ev === 'run1' && r.n === 1) && st2.j.funnel.some((r) => r.ev === 'tmr_shown'), 'funnel zählt weiter (auch ohne/ungültiges dev)', st2.j.funnel);
  eq(st2.j.rejects.filter((r) => r.day === D2).map(({ reason, n, top }) => ({ reason, n, top })).sort((a, b) => (a.reason < b.reason ? -1 : 1)), [{ reason: 'pps', n: 1, top: 2501.7 }, { reason: 'score', n: 1, top: 300001 }, { reason: 'secs', n: 1, top: 20 }], 'rejects');
  ok(st2.j.trophy_days[0].day === D1 && !('tok' in st2.j.trophy_days[0]), '/stats trophy_days ohne tok', st2.j.trophy_days[0]);

  // Rückkehr der Erstgewinner (winner_back): Spieler mit dem ersten Pokal an Tag 1, die an Tag 2 gefahren sind
  const back2 = (await sql(`SELECT COUNT(*) AS n FROM trophy_totals t JOIN players p ON p.pid = t.pid WHERE t.first_day = '${D1}' AND t.g + t.s + t.b > 0 AND p.day = '${D2}'`))[0].n;
  const won1 = (await sql(`SELECT COUNT(*) AS n FROM trophy_totals WHERE first_day = '${D1}' AND g + s + b > 0`))[0].n;
  ok(back2 > 0 && back2 < won1, 'winner_back: Testdaten mit Rückkehrern und Nicht-Rückkehrern', { back2, won1 });
  // Tag 1 wurde regulär geschlossen (die leeren Tage davor schon am Morgen von Tag 1 nachgeholt): 0, am Vortag gab es keine Pokale
  eq(await sql("SELECT day, n FROM funnel_dev WHERE dev = 'srv'"), [{ day: D1, n: 0 }], 'winner_back: Tag 1 gezählt (0), Tag 2 noch offen');

  // ---- Tag 3: der allererste Request ist ein Lauf eines Gewinners von gestern
  const first = Q[10];
  await run(first, D3, '00:00:00.500', 1234);
  await checkClosed(D2);
  eq(await sql(`SELECT n FROM funnel_dev WHERE day = '${D2}' AND dev = 'srv' AND ev = 'winner_back'`), [{ n: back2 }], 'winner_back: beim Abschluss von Tag 2 gezählt');
  await run(P[3], D3, '00:00:03', 1500); // ein Rückkehrer fährt am neuen Tag: der Wert von Tag 2 bleibt
  const sw = await call('GET', '/stats', { now: at(D3, '00:00:04') });
  ok(sw.j.funnel_dev.some((r) => r.day === D2 && r.dev === 'srv' && r.ev === 'winner_back' && r.n === back2) && sw.j.first_winners.find((r) => r.day === D1)?.n === won1, '/stats: winner_back von Tag 2 und first_winners von Tag 1', { fd: sw.j.funnel_dev.filter((r) => r.dev === 'srv'), fw: sw.j.first_winners });
  const mf = await call('GET', `/me?pub=${pubs[first.pid]}`, { now: at(D3, '00:00:02') });
  eq(mf.j.yesterday, { day: D2, tier: owned.find((o) => o.day === D2 && o.pid === first.pid).tier, rank: ranking(D2).find((x) => x.pid === first.pid).rank, score: 49000, n: ranking(D2).length }, 'erster Lauf am neuen Tag: Pokal von gestern stimmt');
  const m3 = await call('GET', `/me?pub=${pubs[P[3].pid]}`, { now: at(D3, '01:00:00') });
  ok(m3.j.yesterday === null && m3.j.streak === 0 && m3.j.list.length === 1, 'kein Pokal gestern: yesterday null, streak 0', m3.j);

  // Gast G meldet sich als A an: Tag-1-Pokal geht aufs Konto, Tag 2 bleibt (Konto hat dort selbst einen)
  const gBefore = ownedTr(G.pid);
  await run({ pid: G.pid, cg: A.cg }, D3, '02:00:00', 2000, { badToken: true }); // falscher Nachweis: kein Übertrag
  eq((await call('GET', `/me?pub=${pubs[G.pid]}`, { now: at(D3, '02:00:10') })).j.tr, gBefore, 'falscher Nachweis: Pokale bleiben beim Gast');
  const pre = Object.fromEntries((await sql(`SELECT pid, runs, best_all FROM players WHERE pid IN ('${G.pid}', 'cg:u1')`)).map((r) => [r.pid, r]));
  const login = await run({ pid: G.pid, cg: A.cg }, D3, '02:01:00', 77000);
  { // 7.3: Bestwerte, Läufe und Ghosts des Gasts gehen aufs Konto, die Gast-Zeile verschwindet aus den Listen
    const m = model[D3]; m.delete(G.pid);
    const rows = Object.fromEntries((await sql(`SELECT pid, runs, best_all, best_week, best_day FROM players WHERE pid IN ('${G.pid}', 'cg:u1')`)).map((r) => [r.pid, r]));
    eq(rows[G.pid], { pid: G.pid, runs: 0, best_all: 0, best_week: 0, best_day: 0 }, 'Merge: Gast-Zeile geleert');
    ok(rows['cg:u1'].best_all === Math.max(pre['cg:u1'].best_all, pre[G.pid].best_all, 77000) && rows['cg:u1'].runs === pre['cg:u1'].runs + pre[G.pid].runs + 1, 'Merge: Konto hat Bestwert und Läufe', { pre, rows });
    for (const per of ['day', 'week', 'all']) {
      const t = await call('GET', `/top?period=${per}`, { now: at(D3, '02:01:30') });
      const pubsIn = JSON.stringify(t.j);
      ok(!pubsIn.includes(pubs[G.pid]) && pubsIn.split(pubs['cg:u1']).length === 2, `Merge: ${per}-Liste ohne Gast, Konto einmal`, t.j);
    }
    eq(await sql(`SELECT COUNT(*) AS n FROM ghosts WHERE pid = '${G.pid}'`), [{ n: 0 }], 'Merge: Ghosts des Gasts verschoben');
    ok((await sql(`SELECT pub, name FROM ghosts WHERE pid = 'cg:u1'`)).every((g) => g.pub === pubs['cg:u1'] && g.name === 'TestAcc'), 'Merge: Ghosts mit pub und Name des Kontos');
  }
  for (const o of owned) if (o.pid === G.pid && !owned.some((x) => x.pid === 'cg:u1' && x.day === o.day)) o.pid = 'cg:u1';
  eq(login.j.tr, ownedTr('cg:u1'), '/submit liefert tr nach dem Übertrag');
  const meA = await call('GET', `/me?pub=${pubs['cg:u1']}`, { now: at(D3, '02:02:00') });
  const meG = await call('GET', `/me?pub=${pubs[G.pid]}`, { now: at(D3, '02:02:00') });
  eq([meA.j.tr, meG.j.tr], [ownedTr('cg:u1'), ownedTr(G.pid)], 'Übertrag Gast -> Konto (ohne Tage, die das Konto schon hat)');
  ok(meA.j.list.map((x) => x.day).join() === `${D2},${D1}` && meA.j.streak === 2, 'Konto: Liste und Serie 2', meA.j);
  eq((await sql(`SELECT pub, name FROM trophies WHERE pid = 'cg:u1' AND day = '${D1}'`))[0], { pub: pubs['cg:u1'], name: 'TestAcc' }, 'übertragener Pokal: pub und Name des Kontos');
  // versteckter Gast mit Pokal meldet sich an: Pokale bleiben beim versteckten Gast, das Konto bekommt keine
  const H = P[0], hTr = ownedTr(P[0].pid);
  ok(hTr.g + hTr.s + hTr.b > 0, 'Testvoraussetzung: Gast H hat Pokale', hTr);
  await flag(H.pid);
  const hLogin = await run({ pid: H.pid, cg: { id: 'u2', name: 'HidAcc' } }, D3, '02:05:00', 1500);
  eq(hLogin.j.tr, { g: 0, s: 0, b: 0 }, 'versteckter Gast: kein Übertrag aufs Konto');
  eq(await sql(`SELECT pid, COUNT(*) AS n FROM trophies WHERE pid IN ('${H.pid}', 'cg:u2') GROUP BY pid`), [{ pid: H.pid, n: hTr.g + hTr.s + hTr.b }], 'versteckter Gast: Pokale bleiben bei ihm');
  // halber alter Übertrag (Pokale schon beim Konto, Summen des Gastes noch alt): die nächste Eintragung repariert die Summen
  const R = guest('repairme');
  await sql(`INSERT INTO trophy_totals (pid, g, s, b, first_day, last_day) VALUES ('${R.pid}', 1, 0, 0, '${D1}', '${D1}')`);
  await run({ pid: R.pid, cg: { id: 'u3', name: 'RepAcc' } }, D3, '02:06:00', 1600);
  eq(await sql(`SELECT g, s, b FROM trophy_totals WHERE pid = '${R.pid}'`), [{ g: 0, s: 0, b: 0 }], 'halber Übertrag: Summen des Gastes repariert');
  const noT = guest('nothing1');
  await run({ pid: noT.pid, cg: { id: 'u4', name: 'NoTro' } }, D3, '02:07:00', 1700);
  eq(await sql(`SELECT COUNT(*) AS n FROM trophy_totals WHERE pid IN ('${noT.pid}', 'cg:u4')`), [{ n: 0 }], 'Gast ohne Pokale: kein Schreiben in trophy_totals');
  // weitere Spieler am Tag 3
  for (let i = 0; i < 30; i++) await run(P[i], D3, at(D3, '12:00:00') + i * 1000, 40000 - i * 500);
  // eigener Platz außerhalb der Top 10 in allen drei Listen (Zählung als Bereich im Index, gleiche Reihenfolge wie die Liste)
  for (const [per, col, cond, who] of [
    ['all', 'best_all', '1', P[35]],
    ['week', 'best_week', "p.week = '2029-12-31'", P[35]],
    ['day', 'best_day', `p.day = '${D3}'`, P[25]],
  ]) {
    const t = await call('GET', `/top?period=${per}&me=${pubs[who.pid]}`, { now: at(D3, '20:00:00') });
    const want = await sqlRank(col, cond, pubs[who.pid]);
    ok(want > 10 && t.j.me?.rank === want, `me-Platz ${per} außerhalb der Top 10`, { me: t.j.me, want });
  }
  // ewige Pokal-Liste vor dem nächsten Abschluss
  const wb = board();
  const bz = wb.findLastIndex((e) => e.b === 1 && e.g + e.s === 0); // ein Bronze-Spieler weit hinten
  const tb = await call('GET', `/top?period=trophies&me=${pubs[wb[bz].pid]}`, { now: at(D3, '20:00:00') });
  eq(tb.j.top.map((r) => [r.pub, r.tr, r.score]), wb.slice(0, 10).map((e) => [pubs[e.pid], { g: e.g, s: e.s, b: e.b }, e.g + e.s + e.b]), 'Pokal-Liste: Reihenfolge g, s, b, erster Pokal');
  eq(tb.j.me, { rank: bz + 1, score: 1, tr: { g: 0, s: 0, b: 1 } }, 'Pokal-Liste: me außerhalb der Top 10');
  const tn = await call('GET', `/top?period=trophies&me=${pubs[P[35].pid]}`, { now: at(D3, '20:00:00') });
  ok(tn.j.me === null, 'Pokal-Liste: me ohne Pokal = null', tn.j.me);
  ok(tb.j.key === D2 && tb.j.api === 7, 'Pokal-Liste: key = letzter geschlossener Tag', tb.j.key);
  const tday = await call('GET', '/top?period=day', { now: at(D3, '20:00:00') });
  const rowA = tday.j.top.find((r) => r.pub === pubs['cg:u1']);
  eq(rowA?.tr, ownedTr('cg:u1'), 'Tagesliste: tr je Zeile');

  // ---- Tag 4: Abschluss von Tag 3, Serie 3 für das Konto
  await call('GET', '/top?period=all', { now: at(D4, '00:00:01') });
  await checkClosed(D3);
  const me4 = await call('GET', `/me?pub=${pubs['cg:u1']}`, { now: at(D4, '00:05:00') });
  ok(me4.j.streak === 3 && me4.j.yesterday?.day === D3 && me4.j.yesterday.tier === 1, '/me: Serie 3, gestern Gold', me4.j);
  const tb4 = await call('GET', '/top?period=trophies', { now: at(D4, '00:05:00') });
  eq(tb4.j.top.map((r) => r.pub), board().slice(0, 10).map((e) => pubs[e.pid]), 'Pokal-Liste nach Tag 3');
  for (let i = 0; i < 30; i++) await run(Q[i], D4, at(D4, '12:00:00') + i * 1000, 30000 + i * 7);

  // ---- Wettlauf im selben Isolate: Anfragen für zwei verschiedene "gestern" schließen Tag 4 gleichzeitig
  const race = [];
  for (let i = 0; i < 6; i++) race.push(call('GET', '/top?period=day', { now: at(D5, '00:00:01') }), call('GET', '/top?period=day', { now: at(D6, '00:00:01') }));
  eq((await Promise.all(race)).map((r) => r.status).filter((s) => s !== 200), [], 'Wettlauf: alle 200');
  await checkClosed(D4);
  eq(await sql(`SELECT day, entrants, awarded FROM trophy_days WHERE day >= '${D4}' ORDER BY day`), [{ day: D4, entrants: 30, awarded: 20 }, { day: D5, entrants: 0, awarded: 0 }], 'Tag 4 einmal vergeben, Tag 5 leer geschlossen');
  // Summen in trophy_totals stimmen mit trophies überein
  const drift = await sql(
    `SELECT t.pid FROM trophy_totals t LEFT JOIN (SELECT pid, SUM(tier = 1) g, SUM(tier = 2) s, SUM(tier = 3) b FROM trophies GROUP BY pid) x ON x.pid = t.pid
     WHERE t.g <> COALESCE(x.g, 0) OR t.s <> COALESCE(x.s, 0) OR t.b <> COALESCE(x.b, 0)`,
  );
  eq(drift, [], 'trophy_totals = Summe aus trophies');
  eq((await sql("SELECT COUNT(*) AS n FROM trophies WHERE pid = 'g:cheater00000'"))[0].n, 0, 'versteckter Spieler hat keinen Pokal');
  shape623('/submit', (await run(guest('lastone'), D6, '12:00:00', 5000)).j);
  await schemaPrint();

  // ---- Ghosts: versteckte Spieler verdrängen keine echten Fahrlinien aus den 10 Plätzen je Strecke
  const C6 = `${D6}:2`, HG = guest('ghosthid');
  await run(HG, D6, '12:01:00', 99000, { ghost: GHOST, course: C6 });
  await flag(HG.pid);
  for (let i = 0; i < 10; i++) await run(guest('gk' + i), D6, at(D6, '12:02:00') + i * 1000, 50000 + i * 100, { ghost: GHOST, course: C6 });
  await run(HG, D6, '12:10:00', 99500, { ghost: GHOST, course: C6 }); // versteckt: Lauf zählt, Fahrlinie nicht
  await run(guest('gkxx'), D6, '12:11:00', 40000, { ghost: GHOST, course: C6 }); // Platz 11 der echten: fällt raus
  const g6 = await call('GET', `/ghosts?course=${C6}`, { now: at(D6, '12:20:00') });
  eq(g6.j.ghosts.map((g) => g.score), Array.from({ length: 10 }, (_, i) => 50900 - i * 100), 'Ghosts: 10 echte trotz verstecktem Spieler');
  eq(await sql(`SELECT score FROM ghosts WHERE course = '${C6}' AND pid = '${HG.pid}'`), [{ score: 99000 }], 'Ghosts: alte Zeile des Versteckten bleibt (nicht gelöscht, nicht erneuert)');

  // ---- Tagesabschluss im Blick (/stats), dann Notbremse: Abschluss scheitert dauerhaft
  const s6 = await call('GET', '/stats', { now: at(D6, '13:00:00') });
  ok(s6.j.closed === D5 && s6.j.close_lag === false && s6.j.close_fail === null && s6.j.trophy_days[0].skip === 0, '/stats: closed, close_lag false', s6.j);
  const D7 = '2030-01-07', D8 = '2030-01-08', last = guest('lastone');
  await sql("CREATE TRIGGER test_fail BEFORE INSERT ON trophies BEGIN SELECT RAISE(ABORT, 'test close fails'); END");
  eq((await run(last, D7, '00:00:05', 6000, { expect: 503 })).j, { error: 'busy' }, 'Abschluss scheitert: /submit 503');
  eq(await sql(`SELECT (SELECT COUNT(*) FROM trophy_days WHERE day = '${D6}') AS td, (SELECT day || ':' || best_day FROM players WHERE pid = '${last.pid}') AS p`), [{ td: 0, p: `${D6}:5000` }], 'Abschluss scheitert: nichts halb geschrieben, gestern nicht überschrieben');
  ok((await call('GET', '/top?period=day', { now: at(D7, '00:00:10') })).status === 200, 'Abschluss scheitert: Listen laufen weiter');
  const s7 = await call('GET', '/stats', { now: at(D7, '00:01:00') });
  ok(s7.j.closed === D5 && s7.j.close_lag === true && s7.j.close_fail?.day === D6 && /test close fails/.test(s7.j.close_fail.err), '/stats: close_lag true, close_fail', s7.j);
  eq((await run(last, D7, '00:29:00', 6000, { expect: 503 })).j, { error: 'busy' }, 'nach 29 min noch 503');
  await run(last, D7, '00:31:00', 6000); // nach 30 min: gestern ohne Pokale übersprungen, Läufe gehen wieder
  eq(await sql(`SELECT entrants, awarded, tok, (SELECT COUNT(*) FROM trophies WHERE day = '${D6}') AS n FROM trophy_days WHERE day = '${D6}'`), [{ entrants: 0, awarded: 0, tok: 'skip', n: 0 }], 'Notbremse: Marke skip, keine Pokale');
  const s8 = await call('GET', '/stats', { now: at(D7, '00:32:00') });
  ok(s8.j.closed === D6 && s8.j.close_lag === false && s8.j.close_fail === null && s8.j.trophy_days[0].skip === 1, '/stats nach der Notbremse', s8.j);
  await sql('DROP TRIGGER test_fail');
  for (let i = 0; i < 12; i++) await run(guest('d7p' + String(i).padStart(2, '0')), D7, at(D7, '12:00:00') + i * 1000, 20000 + i * 10);
  await call('GET', '/top?period=day', { now: at(D8, '00:00:01') });
  await checkClosed(D7); // danach wieder normal
  const s9 = await call('GET', '/stats', { now: at(D8, '00:00:30') });
  ok(Array.isArray(s9.j.first_winners) && s9.j.first_winners.length > 0 && s9.j.first_winners.every((r) => /^\d{4}-\d\d-\d\d$/.test(r.day) && r.n > 0), '/stats first_winners', s9.j.first_winners);
  eq(s9.j.first_winners.find((r) => r.day === D7)?.n, (await sql(`SELECT COUNT(*) AS n FROM trophy_totals WHERE first_day = '${D7}' AND g + s + b > 0`))[0].n, '/stats first_winners zählt wie trophy_totals');

  // ---- Notbremse mit gemeinsamer Uhr: Fehler erst seit kurzem (wie ein neues Isolate), aber gestern ist um 00:30 UTC noch
  // offen: erst nach mindestens 3 Fehlern über mindestens 5 Minuten wird gestern übersprungen. Ein kurzer Ausfall (Fehler
  // über gut eine Minute) schließt keinen vollständigen Tag ohne Pokale.
  const D9 = '2030-01-09', last9 = guest('lastnine');
  for (let i = 0; i < 6; i++) await run(guest('d8p' + String(i).padStart(2, '0')), D8, at(D8, '12:00:00') + i * 1000, 21000 + i * 10);
  await sql("CREATE TRIGGER test_fail2 BEFORE INSERT ON trophies BEGIN SELECT RAISE(ABORT, 'test close fails'); END");
  eq((await run(last9, D9, '00:35:00', 6000, { expect: 503 })).j, { error: 'busy' }, 'Uhr-Notbremse: 1. Fehler 503');
  eq((await run(last9, D9, '00:35:30', 6000, { expect: 503 })).j, { error: 'busy' }, 'Uhr-Notbremse: 2. Fehler 503');
  eq((await run(last9, D9, '00:35:50', 6000, { expect: 503 })).j, { error: 'busy' }, 'Uhr-Notbremse: 3. Fehler nach 50 s noch 503');
  eq((await run(last9, D9, '00:36:10', 6000, { expect: 503 })).j, { error: 'busy' }, 'Uhr-Notbremse: 4. Fehler nach 70 s noch 503 (kurzer Ausfall)');
  eq((await sql(`SELECT COUNT(*) AS n FROM trophy_days WHERE day = '${D8}'`))[0].n, 0, 'Uhr-Notbremse: nach 70 s nichts übersprungen');
  eq((await run(last9, D9, '00:39:50', 6000, { expect: 503 })).j, { error: 'busy' }, 'Uhr-Notbremse: nach 4:50 min noch 503');
  await run(last9, D9, '00:40:05', 6000); // 5:05 min: gestern ohne Pokale übersprungen
  eq(await sql(`SELECT tok, (SELECT COUNT(*) FROM trophies WHERE day = '${D8}') AS n FROM trophy_days WHERE day = '${D8}'`), [{ tok: 'skip', n: 0 }], 'Uhr-Notbremse: Marke skip, keine Pokale');
  await sql('DROP TRIGGER test_fail2');
}

// =====================================================================================================
async function migrated() {
  const D = '2030-01-02', E = '2030-01-03';
  // erster Request mit v7: Marke für gestern (Tag mit Altdaten), keine Pokale
  const t = await call('GET', '/top?period=all&me=a00000000005', { now: at(D, '00:00:10') });
  ok(t.status === 200 && t.j.api === 7 && t.j.top.length === 6 && t.j.top[0].score === 148170 && t.j.top[0].tr, 'alte Daten nach Migration', t.j);
  shape623('/top', t.j);
  eq(await sql('SELECT day, awarded FROM trophy_days'), [{ day: '2030-01-01', awarded: 0 }], 'erster Abschluss: nur Marke');
  eq((await sql('SELECT COUNT(*) AS n FROM trophies'))[0].n, 0, 'erster Abschluss: keine Pokale');
  eq(await sql("SELECT DISTINCT flag, day_secs FROM players"), [{ flag: 0, day_secs: 0 }], 'neue Spalten mit Standardwerten');
  const old = await call('GET', `/ghosts?course=2030-01-01:1`, { now: at(D, '00:01:00') });
  ok(old.j.ghosts.length === 1 && old.j.ghosts[0].tr, 'alte Ghosts mit tr', old.j);
  for (let i = 0; i < 30; i++) await run(guest('mp' + String(i).padStart(3, '0')), D, at(D, '10:00:00') + i * 1000, 20000 + i * 100, { secs: 40 });
  shape623('/submit', (await run({ pid: 'g:legacyaaaa0001' }, D, '11:00:00', 3000)).j);
  await call('GET', '/top?period=day', { now: at(E, '00:00:05') });
  await checkClosed(D);
  const st = await call('GET', '/stats', { now: at(E, '00:01:00') });
  ok(st.status === 200 && st.j.funnel_v.length === 2 && Array.isArray(st.j.funnel_dev), '/stats nach Migration', st.j);
  await schemaPrint();
}

// =====================================================================================================
async function legacy() {
  const D = '2030-01-01';
  const now = at(D, '20:00:00');
  for (const per of ['all', 'week', 'day']) {
    const t = await call('GET', `/top?period=${per}&me=a00000000006`, { now });
    ok(t.status === 200 && !('api' in t.j) && !('cuts' in t.j) && t.j.top.every((r) => !('tr' in r)), `alt: /top ${per} wie bisher`, t.j);
    shape623('/top', t.j);
  }
  const s = await run(guest('legacynew'), D, '20:00:00', 12345);
  eq(Object.keys(s.j).sort(), ['name', 'ok', 'pub'], 'alt: /submit wie bisher');
  shape623('/submit', s.j);
  const g = await call('GET', `/ghosts?course=${D}:1`, { now });
  ok(g.status === 200 && g.j.ghosts.length === 1 && !('tr' in g.j.ghosts[0]), 'alt: /ghosts wie bisher', g.j);
  shape623('/ghosts', g.j);
  for (const body of [{ ev: 'run1', v: '6.2.3' }, { ev: 'trophy_shown', v: '7.0.0', dev: 'd' }]) eq((await call('POST', '/event', { now, body })).j, { ok: true }, `alt: /event ${body.ev}`);
  const me = await call('GET', '/me?pub=a00000000001', { now });
  ok(me.status === 200 && me.j.streak === 0 && me.j.list.length === 0 && !('api' in me.j), 'alt: /me leer, kein Fehler', me.j);
  const tb = await call('GET', '/top?period=trophies', { now });
  ok(tb.status === 200 && tb.j.top.length === 0, 'alt: Pokal-Liste leer', tb.j);
  const st = await call('GET', '/stats', { now });
  ok(st.status === 200 && !('funnel_dev' in st.j) && st.j.funnel.some((r) => r.ev === 'trophy_shown'), 'alt: /stats wie bisher', st.j);
  ok((await fetch(BASE + '/__scheduled?cron=1+0+*+*+*')).status === 200, 'alt: Cron ohne Fehler');
  const next = await call('GET', '/top?period=day', { now: at('2030-01-02', '00:00:05') });
  ok(next.status === 200 && next.j.top.length === 0, 'alt: Tageswechsel ohne Fehler', next.j);
  eq((await run(guest('rejold'), D, '21:00:00', 999999, { expect: 422 })).j, { error: 'score' }, 'alt: Abweisung ohne rejects-Tabelle');
  // eigener Platz außerhalb der Top 10 (alte Zählung: nur mehr Punkte zählen)
  for (let i = 0; i < 8; i++) await run(guest('legrank' + i), D, at(D, '20:30:00') + i * 1000, 30000 + i * 1000);
  const lowPub = pubs[guest('legacynew').pid];
  for (const per of ['all', 'day']) {
    const t = await call('GET', `/top?period=${per}&me=${lowPub}`, { now: at(D, '21:00:00') });
    const col = per === 'all' ? 'best_all' : 'best_day';
    const [w] = await sql(`SELECT COUNT(*) + 1 AS r FROM players WHERE ${per === 'day' ? `day = '${D}' AND ` : ''}${col} > 12345`);
    ok(w.r > 10 && t.j.me?.rank === w.r && t.j.me.score === 12345, `alt: me-Platz ${per}`, { me: t.j.me, want: w.r });
  }
}

// =====================================================================================================
async function race2() {
  // zwei lokale Prozesse auf derselben Datenbank (wie zwei Isolates). Lokal kann SQLite dabei "database is locked"
  // melden (in D1 laufen Abfragen nacheinander); solche Antworten werden gezählt, an der Vergabe darf sich nichts ändern.
  const D = '2031-01-01', N = '2031-01-02';
  for (let i = 0; i < 40; i++) await run(guest('rc' + String(i).padStart(3, '0')), D, at(D, '12:00:00') + i * 1000, 50000 - i * 100, { base: i % 2 ? BASE2 : BASE });
  const n0 = at(N, '00:00:01');
  const jobs = [];
  for (let i = 0; i < 40; i++) {
    jobs.push(run(guest('rc' + String(i).padStart(3, '0')), N, n0, 100 + i, { base: i % 2 ? BASE2 : BASE, quiet: true }));
    jobs.push(call('GET', '/top?period=day', { now: n0, base: i % 2 ? BASE : BASE2 }));
  }
  const st = (await Promise.all(jobs)).map((r) => r.status);
  console.log(`race2: ${st.filter((s) => s === 200).length} von ${st.length} Anfragen 200, Rest lokale Sperre (${[...new Set(st)].join(',')})`);
  model[N] = undefined;
  await checkClosed(D);
}

try {
  await { fresh, migrated, legacy, race2 }[MODE]();
} catch (e) {
  fail++;
  console.log('FAIL Ausnahme', e);
}
jwksServer.close();
console.log(`${MODE}: ${pass} ok, ${fail} Fehler`);
process.exit(fail ? 1 : 0);
