// Bestwerte aus der Zeit der längeren Strecken (bis 7.3) auf die feste Strecke von 7.4 umrechnen.
//   node tools/scale74.mjs          nur rechnen und die neue Bestenliste zeigen
//   node tools/scale74.mjs --write  vorher sichern (BACKUP=Ordner), dann eintragen
// Geändert werden nur best_all, best_week und best_day in players. Pokale (trophies, trophy_totals) bleiben, wie sie sind.
// Einmal ausführen, gleich nachdem 7.4 online ist: Läufe mit 7.4 (Strecke "...:1") zählen schon richtig und bleiben.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const WRITE = process.argv.includes('--write'), BASE = 1060, STEP = 150, BYTES = 22;
const d1 = (sql) => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'shred-park-lb', '--remote', '--json', '--command', sql], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;

const players = d1('SELECT pid, name, best_all, best_week, best_day, day, day_secs, flag FROM players WHERE best_all > 0');
const ghosts = d1("SELECT course, pid, score, data FROM ghosts");

/** Ziellinie eines Laufs aus der Fahrlinie (letzter Punkt) */
const finish = (b64) => {
  const b = Buffer.from(b64, 'base64'), z = b.readFloatLE(b.length - BYTES + 8);
  return [1060, 1200, 1210, 1360, 1510, 1660, 1810].find((l) => l >= z - 4) ?? 1810;
};
const runs = new Map();
for (const g of ghosts) {
  const l = runs.get(g.pid) ?? [];
  l.push({ score: g.score, len: finish(g.data), neu: !g.course.endsWith(':0') });
  runs.set(g.pid, l);
}
/** Länge aus der Laufzeit: 1060 m dauern rund 55 s, jede Stufe rund 7,5 s mehr */
const bySecs = (s) => BASE + STEP * Math.max(0, Math.min(5, Math.round((s - 56) / 7.5)));
/** nichts bekannt: über 60.000 nach und nach als längerer Lauf gerechnet (so lagen die bekannten Läufe) */
const byScore = (s) => BASE + STEP * Math.max(0, Math.min(5, (s - 60000) / 15000));

const why = { linie: 0, zeit: 0, punkte: 0, neu: 0 };
function conv(p, score) {
  if (!score) return score;
  const g = runs.get(p.pid)?.find((r) => r.score === score);
  if (g?.neu) return why.neu++, score;
  let len;
  if (g) (len = g.len), why.linie++;
  // kleine Werte bleiben: wer oft stürzt, braucht auch auf der kurzen Strecke länger
  else if (score < 40000) return score;
  else if (score === p.best_day && p.day_secs > 0) (len = bySecs(p.day_secs)), why.zeit++;
  else (len = byScore(score)), why.punkte++;
  return Math.round((score * BASE) / len);
}
const out = players.map((p) => {
  const n = { ...p, all: conv(p, p.best_all), week: conv(p, p.best_week), today: conv(p, p.best_day) };
  n.week = Math.max(n.week, p.best_week ? Math.min(n.today, p.best_week) : 0);
  n.all = Math.max(n.all, n.week, n.today);
  return n;
});
const rows = out.filter((n) => n.flag === 0).sort((a, b) => b.all - a.all);
const old = [...rows].sort((a, b) => b.best_all - a.best_all);
console.log('Spieler', players.length, 'geändert', out.filter((n) => n.all !== n.best_all || n.week !== n.best_week || n.today !== n.best_day).length, JSON.stringify(why));
rows.slice(0, 25).forEach((n, i) => console.log(`${String(i + 1).padStart(3)}  ${n.name.padEnd(22)} ${String(n.best_all).padStart(7)} -> ${String(n.all).padStart(7)}   vorher Platz ${old.indexOf(n) + 1}`));

if (WRITE) {
  const dir = process.env.BACKUP;
  if (!dir) throw new Error('BACKUP=Ordner fehlt');
  const file = `${dir}/players-vor-7.4.json`;
  writeFileSync(file, JSON.stringify(players), { flag: 'wx' });
  const ch = out.filter((n) => n.all !== n.best_all || n.week !== n.best_week || n.today !== n.best_day), q = (s) => s.replace(/'/g, "''");
  for (let i = 0; i < ch.length; i += 60) {
    // nur, solange der alte Wert noch dort steht (ein Lauf dazwischen gewinnt)
    d1(ch.slice(i, i + 60).map((n) => `UPDATE players SET best_all = ${n.all}, best_week = ${n.week}, best_day = ${n.today} WHERE pid = '${q(n.pid)}' AND best_all = ${n.best_all} AND best_week = ${n.best_week} AND best_day = ${n.best_day}`).join('; '));
  }
  console.log('eingetragen:', ch.length, 'Sicherung:', file);
}
