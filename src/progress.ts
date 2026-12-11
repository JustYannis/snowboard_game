// Langzeit-Fortschritt: Fahrer-Level (XP), Missionen über mehrere Läufe, Tagesbonus mit Serie
// und das Upgrade "Longer runs". Alles reine Rechnungen auf dem Spielstand.
import { SaveData } from './save';
import { FINISH_S } from './world/course';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

// ---------------------------------------------------------------- Level

/** XP für den Schritt von Level L auf L+1 */
// Level 1 -> 2 schon nach dem ersten Lauf: gleich eine Belohnung (Kiste) zum Weiterspielen
export const xpNeed = (L: number) => (L === 1 ? 50 : 300 + (L - 1) * 120);

/** Level und XP im aktuellen Level aus der XP-Summe */
export function levelOf(xp: number) {
  let L = 1, rest = Math.max(0, xp);
  while (rest >= xpNeed(L)) {
    rest -= xpNeed(L);
    L++;
  }
  return { level: L, into: rest, need: xpNeed(L) };
}

/** XP für einen fertigen Lauf: fürs Ankommen, für Ziele und für die Punkte (gedeckelt) */
export function runXp(total: number, goals: number) {
  return 50 + goals * 25 + Math.min(220, Math.round(total / 75));
}

export type Reward = { kind: 'points'; n: number } | { kind: 'crate'; id: string; name: string };

const CRATE_NAME: Record<string, string> = { c_basic: 'Powder Crate', c_pro: 'Pro Crate', c_summit: 'Summit Crate' };
const crate = (id: string): Reward => ({ kind: 'crate', id, name: CRATE_NAME[id] });

/** Belohnung beim Erreichen von Level L */
export function levelReward(L: number): Reward {
  if (L % 10 === 0) return crate('c_summit');
  if (L % 5 === 0) return crate('c_pro');
  if (L % 2 === 0) return crate('c_basic');
  return { kind: 'points', n: 600 + L * 150 };
}

export const rewardText = (r: Reward) => (r.kind === 'points' ? `${fmt(r.n)} flakes` : r.name);

// ---------------------------------------------------------------- Missionen

export type MissionKind = 'runs' | 'grinds' | 'spins' | 'flips' | 'flakes' | 'fire' | 'goals' | 'pipeAirs' | 'perfect' | 'combo' | 'runScore';

export interface Mission {
  k: MissionKind;
  target: number;
  n: number;
  tier: number;
  done: boolean;
}

/** Ziele je Stufe 0..5; "Bestwert"-Missionen (combo, runScore) zählen den höchsten Wert, nicht die Summe */
const TARGETS: Record<MissionKind, number[]> = {
  runs: [3, 5, 8, 12, 15, 20],
  grinds: [10, 20, 35, 50, 70, 100],
  spins: [3, 6, 10, 15, 20, 30],
  flips: [5, 10, 15, 25, 35, 50],
  flakes: [60, 120, 200, 280, 380, 500],
  fire: [1, 2, 4, 6, 8, 10],
  goals: [6, 10, 15, 20, 30, 40],
  pipeAirs: [8, 15, 25, 40, 60, 80],
  perfect: [15, 30, 50, 80, 120, 160],
  combo: [2000, 3000, 4500, 6000, 8000, 10000],
  runScore: [8000, 12000, 16000, 20000, 26000, 32000],
};
const MAX_KINDS: MissionKind[] = ['combo', 'runScore'];
const REWARD = [1500, 2500, 3500, 5000, 7500, 10000];
export const MISSION_XP = 100;

export function missionText(m: Mission) {
  const t = fmt(m.target);
  switch (m.k) {
    case 'runs': return `Finish ${t} runs`;
    case 'grinds': return `Grind ${t} rails or boxes`;
    case 'spins': return `Land ${t} spins of 720 or more`;
    case 'flips': return `Land ${t} flips`;
    case 'flakes': return `Collect ${t} snowflakes`;
    case 'fire': return `Go on fire ${t} times`;
    case 'goals': return `Complete ${t} run goals`;
    case 'pipeAirs': return `Boost ${t} halfpipe airs`;
    case 'perfect': return `Land ${t} perfect tricks`;
    case 'combo': return `Bank a ${t} combo`;
    case 'runScore': return `Score ${t} in one run`;
  }
}

export const missionReward = (m: Mission) => REWARD[m.tier];

export function missionProgress(m: Mission) {
  if (m.done) return 'Done';
  if (MAX_KINDS.includes(m.k)) return `${fmt(m.n)} / ${fmt(m.target)}`;
  return `${fmt(m.n)}/${fmt(m.target)}`;
}

function newMission(s: SaveData, skip: MissionKind[]): Mission {
  const tier = Math.min(5, Math.floor(s.missionsDone / 3));
  const pool = (Object.keys(TARGETS) as MissionKind[]).filter((k) => !skip.includes(k));
  const k = pool[Math.floor(Math.random() * pool.length)];
  return { k, target: TARGETS[k][tier], n: 0, tier, done: false };
}

/** Immer drei Missionen; erledigte werden (zwischen den Läufen) durch neue ersetzt. */
export function refillMissions(s: SaveData) {
  const valid = (m: Mission) => m && typeof m.k === 'string' && m.k in TARGETS && typeof m.n === 'number' && typeof m.target === 'number';
  s.missions = s.missions.filter((m) => valid(m) && !m.done);
  while (s.missions.length < 3) s.missions.push(newMission(s, s.missions.map((m) => m.k)));
}

/**
 * Fortschritt melden. Gibt die gerade fertig gewordenen Missionen zurück (Belohnung wird gleich
 * gutgeschrieben: Punkte und XP).
 */
export function bumpMission(s: SaveData, k: MissionKind, v = 1): Mission[] {
  const out: Mission[] = [];
  for (const m of s.missions) {
    if (m.k !== k || m.done) continue;
    m.n = MAX_KINDS.includes(k) ? Math.max(m.n, v) : m.n + v;
    if (m.n >= m.target) {
      m.n = m.target;
      m.done = true;
      s.missionsDone++;
      s.points += missionReward(m);
      s.xp += MISSION_XP;
      out.push(m);
    }
  }
  return out;
}

// ---------------------------------------------------------------- Tagesbonus

/** Belohnung für Tag 1..7 der Serie (danach wieder von vorn, die Serie zählt weiter) */
export const DAILY: Reward[] = [
  { kind: 'points', n: 600 },
  { kind: 'points', n: 1200 },
  crate('c_basic'),
  { kind: 'points', n: 2500 },
  crate('c_pro'),
  { kind: 'points', n: 4000 },
  crate('c_summit'),
];

/** lokales Datum als JJJJ-MM-TT */
export function localDay(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Ist heute noch nicht abgeholt? Dann: welcher Tag der Serie wäre es */
export function dailyState(s: SaveData, now = Date.now()) {
  const today = localDay(now);
  if (s.dailyDay === today) return { ready: false, streak: s.dailyStreak, today };
  const yesterday = localDay(now - 86_400_000);
  const streak = s.dailyDay === yesterday ? s.dailyStreak + 1 : 1;
  return { ready: true, streak, today };
}

export const dailyIndex = (streak: number) => (Math.max(1, streak) - 1) % 7;

// ---------------------------------------------------------------- Längere Läufe

/** Jede Stufe verlängert die Strecke bis zum Ziel */
export const RUN_STEP = 150;
export const RUN_PRICES = [4000, 10000, 22000, 45000, 90000];
export const runLength = (lvl: number) => FINISH_S + Math.max(0, Math.min(RUN_PRICES.length, lvl)) * RUN_STEP;
/** grob in Sekunden (für die Anzeige) */
export const RUN_SECS = 9;
