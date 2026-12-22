// Die vier Zonen eines Laufs (7.4): Gipfel, Wald, Bergdorf, Stadion. Die ersten drei liegen für alle Lauflängen an
// derselben Stelle (Ghosts und Replays anderer Längen passen dort), das Stadion hängt immer am Ziel.

export type Zone = 'summit' | 'forest' | 'village' | 'stadium';
export const ZONES: Zone[] = ['summit', 'forest', 'village', 'stadium'];
/** Länge des Stadions bis zur Ziellinie */
export const STADIUM_LEN = 260;
/** Länge des Auslaufs hinter der Ziellinie */
export const RUNOUT = 64;

/** Beginn jeder Zone (m). Hinter dem ersten Dorf wechseln sich Wald und Dorf ab (nur Läufe mit "Longer runs") */
const PLAN: [number, Zone][] = [[-1e9, 'summit'], [250, 'forest'], [520, 'village'], [950, 'forest'], [1250, 'village']];

export interface ZoneSpan { zone: Zone; s0: number; s1: number }

export function zoneSpans(finish: number): ZoneSpan[] {
  const end = finish - STADIUM_LEN;
  const out: ZoneSpan[] = [];
  for (let i = 0; i < PLAN.length; i++) {
    const s0 = PLAN[i][0], s1 = Math.min(end, PLAN[i + 1]?.[0] ?? end);
    if (s1 - s0 > 1) out.push({ zone: PLAN[i][1], s0, s1 });
  }
  out.push({ zone: 'stadium', s0: end, s1: 1e9 });
  return out;
}

/** halbe befahrbare Breite je Zone: zwischen Bäumen und Häusern wird es enger */
export const LANE: Record<Zone, number> = { summit: 48, forest: 38, village: 38, stadium: 46 };

const ss = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Anteil jeder Zone an der Stelle s (Summe 1), weich über die Länge w um die Grenze */
export function zoneMix(spans: ZoneSpan[], s: number, w: number, out: Record<Zone, number>) {
  out.summit = out.forest = out.village = out.stadium = 0;
  for (const z of spans) {
    const a = z.s0 < -1e8 ? 1 : ss(z.s0 - w / 2, z.s0 + w / 2, s);
    const b = z.s1 > 1e8 ? 1 : 1 - ss(z.s1 - w / 2, z.s1 + w / 2, s);
    out[z.zone] += Math.min(a, b);
  }
  return out;
}
