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
  // 5.5: Kisten sind etwas Besonderes, nur jedes 5. Level
  if (L % 10 === 0) return crate('c_pro');
  if (L % 5 === 0) return crate('c_basic');
  return { kind: 'points', n: 300 + L * 100 };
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
const REWARD = [400, 700, 1000, 1500, 2200, 3000];
export const MISSION_XP = 100;

export function missionText(m: Mission) {
  const t = fmt(m.target);
  switch (m.k) {
    case 'runs': return `Finish ${t} runs`;
    case 'grinds': return `Grind ${t} rails or boxes`;
    case 'spins': return `Land ${t} spins of 720 or more`;
    case 'flips': return `Land ${t} flips`;
    case 'flakes': return `Collect ${t} snowflakes`;
    case 'fire': return t === '1' ? 'Go on fire once' : `Go on fire ${t} times`;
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
  crate('c_basic'),
  { kind: 'points', n: 4000 },
  crate('c_pro'),
];

/**
 * Tagespokal (7.0), abzuholen beim nächsten Besuch: Gold eine Pro-Kiste, Silber eine Basic-Kiste, Bronze 2.000 Flocken
 * (so viel wie der Bonus für 5 Läufe am Tag). Nur Aussehen und wenige Flocken, ohne Video.
 */
export function trophyReward(tier: number): Reward {
  return tier === 1 ? crate('c_pro') : tier === 2 ? crate('c_basic') : { kind: 'points', n: 2000 };
}

/** lokales Datum als JJJJ-MM-TT */
export function localDay(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Ist heute noch nicht abgeholt? Dann: welcher Tag der Serie wäre es */
export function dailyState(s: SaveData, now = Date.now()) {
  const today = localDay(now);
  if (s.dailyDay === today) return { ready: false, streak: s.dailyStreak, today };
  // gestern über das Kalenderdatum (nicht "jetzt minus 24 Stunden": das trifft am Tag der Zeitumstellung daneben)
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const yesterday = localDay(y.getTime());
  const streak = s.dailyDay === yesterday ? s.dailyStreak + 1 : 1;
  return { ready: true, streak, today };
}

export const dailyIndex = (streak: number) => (Math.max(1, streak) - 1) % 7;

// ---------------------------------------------------------------- Längere Läufe

/** Jede Stufe verlängert die Strecke bis zum Ziel */
export const RUN_STEP = 150;
export const RUN_PRICES = [4000, 10000, 22000, 45000, 90000];
export const runLength = (lvl: number) => FINISH_S + Math.max(0, Math.min(RUN_PRICES.length, lvl)) * RUN_STEP;
/**
 * Erster Lauf etwas länger als normal: so fährt jeder, der ihn beendet, sicher über eine Minute
 * (CrazyGames zählt "Gameplay Conversion" erst ab 1 Minute reiner Fahrzeit). Danach normal.
 */
export const FIRST_RUNS = [1200];
export const courseLength = (runs: number, lvl: number) => FIRST_RUNS[runs] ?? runLength(lvl);

// ---------------------------------------------------------------- Rookie Road

/** Belohnungen für die ersten zehn Abfahrten (einmalig, nach Lauf Nr. run) */
export const ROOKIE: { run: number; r: Reward }[] = [
  { run: 2, r: { kind: 'points', n: 1000 } },
  { run: 3, r: { kind: 'points', n: 1500 } },
  { run: 5, r: crate('c_basic') },
  { run: 7, r: { kind: 'points', n: 3000 } },
  { run: 10, r: crate('c_pro') },
];
export const ROOKIE_LEN = 10;
/** nächste offene Station nach `runs` fertigen Läufen */
export const rookieNext = (runs: number) => ROOKIE.find((x) => x.run > runs) ?? null;
export const rookieAt = (runs: number) => ROOKIE.find((x) => x.run === runs) ?? null;

// ---------------------------------------------------------------- Tages-Leiter (7.2)

/** nach der Rookie Road: jeden Tag neu, Belohnung nach dem 3., 6. und 10. Lauf des Tages */
export const LADDER: { run: number; r: Reward }[] = [
  { run: 3, r: { kind: 'points', n: 1000 } },
  { run: 6, r: { kind: 'points', n: 3000 } },
  { run: 10, r: crate('c_basic') },
];
export const LADDER_LEN = 10;
export const ladderAt = (runs: number) => LADDER.find((x) => x.run === runs) ?? null;
export const ladderNext = (runs: number) => LADDER.find((x) => x.run > runs) ?? null;
/** kurz für die Leiter: +1K, +1.5K, Kiste */
export const rewardShort = (r: Reward) => (r.kind === 'crate' ? r.name.replace(' Crate', '') : '+' + (r.n >= 1000 ? +(r.n / 1000).toFixed(1) + 'K' : r.n));

// ---------------------------------------------------------------- Bonusläufe

/** Jeder vierte Lauf ist ein Golden Run: alle Flocken des Laufs noch einmal obendrauf */
export const isGolden = (runNo: number) => runNo >= 4 && runNo % 4 === 0;
/** Serie in einer Sitzung: ab dem 2. Lauf +10 % je Lauf, höchstens +50 % */
export const streakBonus = (sessionRun: number) => Math.min(0.5, Math.max(0, sessionRun - 1) * 0.1);
/** grob in Sekunden (für die Anzeige): 150 m bei rund 20 m/s */
export const RUN_SECS = 7;
