// Kleine Tests ohne wrangler: Fehlerfälle, die sich mit einer echten lokalen Datenbank schlecht nachstellen lassen.
// Der Worker wird mit esbuild in einen Temp-Ordner gebaut und mit einer nachgemachten Datenbank (env.DB) aufgerufen.
//   node test/v7.unit.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v7unit-'));
const out = path.join(dir, 'worker.mjs');
const root = new URL('..', import.meta.url).pathname;
execFileSync(path.join(root, 'node_modules/.bin/esbuild'), [path.join(root, 'src/worker.ts'), '--bundle', '--format=esm', '--platform=neutral', '--log-level=warning', `--outfile=${out}`]);

// der Worker meldet die nachgestellten Fehler mit console.error; hier erwartet, darum still
console.error = () => {};
let pass = 0, fail = 0;
const ok = (c, name, info) => (c ? pass++ : (fail++, console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info))));

/** nachgemachte D1: probe = was die v7-Prüfung tut ('ok' | Fehlertext), closed = MAX(day) in trophy_days */
function fakeDb({ probe = 'ok', closed = null } = {}) {
  const answer = (sql) => {
    if (sql.includes('FROM trophy_totals WHERE 0')) {
      if (probe !== 'ok') throw new Error(probe);
      return { n: 0 };
    }
    if (sql.includes('MAX(day) AS d FROM trophy_days')) return { d: closed };
    return null;
  };
  const stmt = (sql) => ({
    bind: () => stmt(sql),
    first: async () => answer(sql),
    all: async () => ({ results: answer(sql) ? [answer(sql)] : [] }),
    run: async () => (answer(sql), { meta: { changes: 0 } }),
  });
  return { prepare: stmt, batch: async (list) => Promise.all(list.map((s) => s.all())) };
}

let n = 0;
async function call(db, method, p, ctx = { waitUntil() {} }) {
  const w = (await import(pathToFileURL(out).href + '?i=' + n++)).default; // neues Modul = neues Isolate
  const headers = method === 'POST' ? { origin: 'http://localhost', 'content-type': 'application/json' } : {};
  const body = method === 'POST' ? JSON.stringify({ pid: 'g:abcdefabcdef', score: 1000, secs: 60, v: 4 }) : undefined;
  const r = await w.fetch(new Request('http://x' + p, { method, headers, body }), { DB: db }, ctx);
  return { status: r.status, j: await r.json() };
}

// kurzer D1-Fehler bei der allerersten Prüfung: neue Endpunkte 503 (Spiel 7.0 versucht es später wieder), alte wie bisher
const net = { probe: 'D1_ERROR: Network connection lost.' };
let r = await call(fakeDb(net), 'GET', '/me?pub=abcdefabcdef');
ok(r.status === 503 && r.j.error === 'busy', '/me bei Prüf-Fehler: 503', r);
r = await call(fakeDb(net), 'GET', '/top?period=trophies');
ok(r.status === 503 && r.j.error === 'busy', 'Pokal-Liste bei Prüf-Fehler: 503', r);
r = await call(fakeDb(net), 'GET', '/top?period=day');
ok(r.status === 200 && Array.isArray(r.j.top) && !('api' in r.j), '/top day bei Prüf-Fehler: wie 6.2.3', r);
r = await call(fakeDb(net), 'POST', '/submit');
ok(r.status === 503 && r.j.error === 'busy', '/submit bei Prüf-Fehler: 503, nichts geschrieben', r);

// alte Datenbank (Spalte fehlt): kein Fehler, /me mit Nullen
r = await call(fakeDb({ probe: 'D1_ERROR: no such column: flag' }), 'GET', '/me?pub=abcdefabcdef');
ok(r.status === 200 && r.j.closed === null && !('api' in r.j), '/me ohne Migration: Nullen', r);

// Tagesabschluss nötig: läuft über ctx.waitUntil weiter, auch wenn die Anfrage abbricht
const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const kept = [];
r = await call(fakeDb({ closed: y }), 'GET', '/top?period=day', { waitUntil: (p) => kept.push(p) });
ok(r.status === 200 && r.j.api === 7 && kept.length === 1 && typeof kept[0]?.then === 'function', 'Abschluss mit ctx.waitUntil', { r, kept: kept.length });

// 7.4: Läufe aus offenen Tabs der alten Version werden auf 1060 m umgerechnet, sonst nichts
const { scaleOld } = await import(pathToFileURL(out));
const on = { SCALE_OLD: '1' };
ok(scaleOld(178772, 97.2, '2026-12-21:0', on) === Math.round((178772 * 1060) / 1810), 'scaleOld: lange Strecke');
ok(scaleOld(100360, 55.8, '2026-12-20:0', on) === 100360, 'scaleOld: kurze Strecke bleibt');
ok(scaleOld(100360, 97, '2026-12-23:1', on) === 100360, 'scaleOld: neue Version bleibt');
ok(scaleOld(12000, 97, '2026-12-20:0', on) === 12000, 'scaleOld: kleine Werte bleiben');
ok(scaleOld(178772, 97.2, '2026-12-21:0', {}) === 178772, 'scaleOld: ohne Schalter aus');

fs.rmSync(dir, { recursive: true, force: true });
console.log(`unit: ${pass} ok, ${fail} Fehler`);
process.exit(fail ? 1 : 0);
