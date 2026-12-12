// Spielstand im localStorage (mit Absicherung, falls Speicher gesperrt ist).
import { STARTER } from './config';
import type { Mission } from './progress';

export interface SaveData {
  points: number;
  board: number;
  owned: string[];
  eqBoard: string;
  eqOutfit: string;
  eqTrail: string;
  best: number;
  totalTricks: number;
  muted: boolean;
  tutorial: number;
  /** geschaffte Lauf-Ziele insgesamt (bestimmt die Schwierigkeit neuer Ziele) */
  goalsDone: number;
  runs: number;
  bestRun: number;
  /** Airs aus der Halfpipe insgesamt (Hinweis nur für Neulinge) */
  pipeAirs: number;
  /** Zeitpunkt der letzten Gratis-Kiste per Werbe-Video (ms) */
  freeCrateAt: number;
  /** schon einmal per Wischen in der Luft getrickst (Tutorial) */
  swiped: number;
  /** Luft-Tutorial: erledigte Schritte als Bits (1 Spin, 2 Flip, 4 Grab) */
  tutAir: number;
  /** Fassung der Punktewertung; neue Wertung = Bestwert neu */
  scoreVer: number;
  /** Fahrer-XP insgesamt (Level wird daraus berechnet) */
  xp: number;
  /** drei laufende Missionen und wie viele schon geschafft sind (bestimmt die Stufe) */
  missions: Mission[];
  missionsDone: number;
  /** Tagesbonus: zuletzt abgeholt (lokales Datum) und Serie */
  dailyDay: string;
  dailyStreak: number;
  /** Upgrade "Longer runs" (0..5) */
  runLen: number;
  /** noch zu öffnende Geschenk-Kisten (Level, Tagesbonus) */
  gifts: string[];
  /** Tagesziel: Abfahrten heute (lokales Datum), bei 5 gibt es eine Gratis-Kiste */
  todayDay: string;
  todayRuns: number;
}

// Web-Fassung (Artefakt) kann per .env.production einen eigenen Spielstand bekommen; CrazyGames bleibt bei v1
export const SAVE_KEY = 'shred-park-v1' + ((import.meta.env.VITE_SAVE_SUFFIX as string | undefined) || '');
export const SCORE_VER = 3;

let remote: ((json: string) => void) | null = null;
export function setRemoteSave(fn: (json: string) => void) {
  remote = fn;
}

export const DEFAULT_SAVE: SaveData = {
  points: 0,
  board: 0,
  owned: [...STARTER],
  eqBoard: 'b_basic',
  eqOutfit: 'o_basic',
  eqTrail: 't_basic',
  best: 0,
  totalTricks: 0,
  muted: false,
  tutorial: 0,
  goalsDone: 0,
  runs: 0,
  bestRun: 0,
  pipeAirs: 0,
  freeCrateAt: 0,
  swiped: 0,
  tutAir: 0,
  scoreVer: 0,
  xp: 0,
  missions: [],
  missionsDone: 0,
  dailyDay: '',
  dailyStreak: 0,
  runLen: 0,
  gifts: [],
  todayDay: '',
  todayRuns: 0,
};

export function load(): SaveData {
  try {
    return parseSave(localStorage.getItem(SAVE_KEY));
  } catch {
    return structuredClone(DEFAULT_SAVE);
  }
}

export function parseSave(raw: string | null): SaveData {
  const out = structuredClone(DEFAULT_SAVE);
  try {
    if (!raw) return out;
    const d = JSON.parse(raw);
    for (const k of Object.keys(out) as (keyof SaveData)[]) {
      const v = d[k];
      if (Array.isArray(out[k]) ? Array.isArray(v) : typeof v === typeof out[k]) (out as unknown as Record<string, unknown>)[k] = v;
    }
    for (const s of STARTER) if (!out.owned.includes(s)) out.owned.push(s);
    if (d.tutAir === undefined && (out.swiped || out.runs > 2)) out.tutAir = 7;
    // neue Punktewertung (v3): alte Bestwerte sind nicht vergleichbar
    if (out.scoreVer < SCORE_VER) {
      out.bestRun = 0;
      out.scoreVer = SCORE_VER;
    }
    return out;
  } catch {
    return out;
  }
}

export function save(d: SaveData) {
  const json = JSON.stringify(d);
  try {
    localStorage.setItem(SAVE_KEY, json);
  } catch {
    // privater Modus o. ä.: einfach weiterspielen
  }
  remote?.(json);
}
