// 7.2: Signature-Tricks. Mit dem Level schalten sich feste Kombinationen frei (dieselben 4 Wischer wie immer).
// Wer eine davon steht, bekommt Flocken: beim allerersten Mal viel, danach einmal pro Lauf ein bisschen.
// Punkte für die Bestenliste bleiben unverändert, damit die Liste fair bleibt.

export interface SigTrick {
  id: string;
  name: string;
  level: number;
  /** Wischer-Rezept für Anzeige (Pfeile) */
  recipe: string;
  test: (r: { degrees: number; flips: number; grabbed: boolean }) => boolean;
}

export const SIG_FIRST = 500;
export const SIG_AGAIN = 100;

/** sortiert nach Level; spätere sind schwerer und gehen bei mehreren Treffern vor */
export const SIGS: SigTrick[] = [
  { id: 'g360', name: '360 Grab', level: 3, recipe: '→ ↓', test: (r) => r.degrees >= 360 && r.grabbed },
  { id: 'fgrab', name: 'Flip Grab', level: 5, recipe: '↑ ↓', test: (r) => r.flips >= 1 && r.grabbed },
  { id: 'c720', name: 'Cork 720', level: 7, recipe: '↑ → →', test: (r) => r.flips >= 1 && r.degrees >= 720 },
  { id: 'tri', name: 'Triple Threat', level: 9, recipe: '↑ → → ↓', test: (r) => r.flips >= 1 && r.degrees >= 720 && r.grabbed },
  { id: 'dflip', name: 'Double Flip', level: 11, recipe: '↑ ↑', test: (r) => r.flips >= 2 },
  { id: 's1080', name: '1080', level: 13, recipe: '→ → →', test: (r) => r.degrees >= 1080 },
  { id: 'dc1080', name: 'Double Cork 1080', level: 15, recipe: '↑ ↑ → → →', test: (r) => r.flips >= 2 && r.degrees >= 1080 },
];

export const sigUnlocked = (level: number) => SIGS.filter((s) => s.level <= level);
export const sigsAt = (level: number) => SIGS.filter((s) => s.level === level);

/** schwerster freigeschalteter Signature-Trick, den diese Landung erfüllt */
export function sigMatch(level: number, r: { degrees: number; flips: number; grabbed: boolean }) {
  let hit: SigTrick | null = null;
  for (const s of SIGS) if (s.level <= level && s.test(r)) hit = s;
  return hit;
}

/** nächster noch nicht gestandener, freigeschalteter Trick (für den Tipp am Laufstart) */
export const sigTodo = (level: number, landed: string[]) => sigUnlocked(level).find((s) => !landed.includes(s.id)) ?? null;

/** Pfeile hübsch: jede Richtung als eigene Taste */
export const recipeHtml = (s: SigTrick) => s.recipe.split(' ').map((a) => `<kbd class="sig-k">${a}</kbd>`).join('');
