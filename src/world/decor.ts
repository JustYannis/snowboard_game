// Landschaft neben der Strecke, je Zone von Hand komponiert und mit dem Seed gewürfelt:
// Gipfel = Grat mit Felszähnen und Seilabsperrung, Wald = dichte Fichten mit Lichtungen, Dorf = Häuserzeilen
// mit Laternen und Marktständen. Das Stadion baut view.ts (es folgt der Piste am Stück).
import type { Course, Section } from './course';
import { LIFT_U } from './course';

export type Clear = (u0: number, u1: number, s0: number, s1: number) => boolean;

const pickOf = <T>(r: () => number, a: T[]) => a[Math.floor(r() * a.length)];
/** freie Gasse für den Sessellift */
const lift = (u: number, w: number) => Math.abs(u - LIFT_U) < w;

export function decorate(c: Course, sec: Section, r: () => number, clear: Clear) {
  const S = sec.s0, L = sec.s1 - sec.s0;
  if (S > c.stadium) return;
  const prop = (m: string, u: number, s: number, rot = 0, k = 1, dy = 0, sy = k, tint = 1) => {
    const x = c.cx(s) + u;
    sec.props.push({ m, x, y: c.groundBase(x, s) + dy, z: s, rot, sx: k, sy, sz: k, tint });
    return x;
  };
  const hit = (u: number, s: number, rad: number, h: number) => sec.hits.push({ x: c.cx(s) + u, z: s, r: rad, h });
  const tree = (u: number, s: number, k: number, kind?: string) => {
    const q = r(), m = kind ?? (q < 0.42 ? 'spruceA' : q < 0.72 ? 'spruceB' : 'spruceC');
    prop(m, u, s, r() * 6.28, k * (0.9 + r() * 0.2), -0.25, k * (0.9 + r() * 0.35), 0.84 + r() * 0.26);
    if (Math.abs(u) < 62) hit(u, s, 0.34 * k, 6 * k);
  };

  // Pistenstangen am Rand
  for (let s = S + 6; s < sec.s1; s += 16) {
    if (s > c.stadium - 6) break;
    for (const side of [-1, 1]) prop('pole', side * (c.lane(s) + 1.4), s, r() * 6);
  }

  for (let half = 0; half < 2; half++) {
    const a = S + (half * L) / 2, b = a + L / 2, z = c.zoneAt((a + b) / 2);
    if ((a + b) / 2 > c.stadium - 4) break;
    const at = () => a + r() * (b - a);

    if (z === 'summit') {
      // Absperrseil am Grat
      if (r() < 0.75) for (const side of [-1, 1]) if (r() < 0.7) for (let s = a + 2; s < b; s += 4) prop('rope', side * 51.5, s, Math.atan2(c.cx(s + 2) - c.cx(s - 2), 4));
      for (const side of [-1, 1]) {
        if (r() < 0.55) {
          const s = at(), u = side * (57 + r() * 5);
          if (!lift(u, 9)) {
            const big = r() < 0.4;
            prop(big ? 'spire' : 'cliff', u, s, r() * 6.28, 0.8 + r() * 0.5, -0.4);
            hit(u, s, big ? 2.4 : 3.8, 8);
          }
        }
        for (let i = 0; i < 2; i++) {
          const s = at(), u = side * (70 + r() * 34);
          prop(pickOf(r, ['spire', 'cliff', 'rockM']), u, s, r() * 6.28, 1 + r() * 0.9, -0.8);
        }
        if (r() < 0.8) {
          const s = at(), u = side * (52.5 + r() * 6), m = pickOf(r, ['rockS', 'rockM']);
          if (!lift(u, 6)) {
            prop(m, u, s, r() * 6.28, 0.8 + r() * 0.5, -0.1);
            hit(u, s, m === 'rockM' ? 1.7 : 0.8, m === 'rockM' ? 2 : 0.8);
          }
        }
      }
      if (r() < 0.35) prop('cairn', pickOf(r, [-1, 1]) * (50 + r()), at(), r() * 6);
      // zum Wald hin die ersten Bäume
      const n = a > 150 ? 7 : a > 90 ? 2 : 0;
      for (let i = 0; i < n; i++) {
        const u = pickOf(r, [-1, 1]) * (51 + r() * 46);
        if (!lift(u, 5)) tree(u, at(), 0.55 + r() * 0.4, pickOf(r, ['spruceC', 'sapling', 'spruceC']));
      }
    } else if (z === 'forest') {
      const cabin = r() < 0.22, cs = pickOf(r, [-1, 1]), cu = cs * (47 + r() * 4), css = (a + b) / 2;
      if (cabin && !lift(cu, 11)) {
        house(c, sec, r, 'cabin', cu, css, 3.6, 4);
        prop('stump', cu - cs * 6, css - 6, 0, 1);
        prop('logs', cu + cs * 1, css - 9.5, r() * 0.5, 0.9);
      }
      const nearHouse = (u: number, s: number) => cabin && Math.abs(u - cu) < 7.5 && Math.abs(s - css) < 9;
      // Waldrand dicht, dahinter lockerer (dort sieht man nur noch Spitzen)
      for (const side of [-1, 1]) {
        for (let i = 0; i < 13; i++) {
          const s = a + ((i + r()) / 13) * (b - a), u = side * (40.5 + Math.pow(r(), 1.5) * 21);
          if (!lift(u, 4.6) && !nearHouse(u, s)) tree(u, s, 0.8 + r() * 0.75);
        }
        for (let i = 0; i < 12; i++) {
          const s = at(), u = side * (62 + r() * 46);
          if (!lift(u, 4.6)) tree(u, s, 1.05 + r() * 0.85);
        }
        for (let i = 0; i < 3; i++) {
          const s = at(), u = side * (39.5 + r() * 9);
          if (nearHouse(u, s)) continue;
          const m = pickOf(r, ['bush', 'bush', 'sapling', 'stump', 'rockS', 'log']);
          prop(m, u, s, r() * 6.28, 0.8 + r() * 0.5, m === 'log' ? 0.32 : -0.05);
          if (m !== 'bush') hit(u, s, 0.6, 1);
        }
        if (r() < 0.55) prop('ray', side * (34 + r() * 9), at(), 0, 0.9 + r() * 0.5, 0);
      }
      if (r() < 0.3) prop('dead', pickOf(r, [-1, 1]) * (41 + r() * 4), at(), r() * 6, 1 + r() * 0.3, -0.2);
      if (r() < 0.3) prop('deer', pickOf(r, [-1, 1]) * (39.6 + r() * 1.5), at(), r() * 6.28, 1);
      // einzelne Bäume ragen in die Piste: da will man außen herum oder knapp daneben durch
      for (let i = 0; i < 2; i++) {
        const u = pickOf(r, [-1, 1]) * (28 + r() * 8), s = at();
        if (r() < 0.4 && clear(u - 2, u + 2, s - 7, s + 4)) tree(u, s, 0.75 + r() * 0.3);
      }
    } else if (z === 'village') {
      for (const side of [-1, 1]) {
        // erste Reihe an der Piste
        const m0 = pickOf(r, ['chaletA', 'chaletC', 'shop', 'chaletB', 'chaletA', 'cabin', 'shop']);
        const s0 = (a + b) / 2 + (r() - 0.5) * 5, u0 = side * (49 + r() * 3);
        const vs = c.spans.find((q) => a >= q.s0 - 26 && a < q.s1)!.s0, church = side < 0 && a - vs >= 25 && a - vs < 50;
        if (church) house(c, sec, r, 'church', side * 55, s0, 4.6, 8, 0.12);
        else house(c, sec, r, m0, u0, s0, m0 === 'chaletB' ? 5.4 : m0 === 'cabin' ? 3.6 : 4.9, m0 === 'chaletB' ? 5.6 : 4.6);
        // Laterne und Kleinzeug davor
        prop('lantern', side * 40.6, a + 3 + r() * 2, r() * 6);
        hit(side * 40.6, a + 3, 0.3, 3.5);
        prop('lights', side * 41.6, a + 13 + r() * 3, Math.PI / 2 + (r() - 0.5) * 0.12, 1, 0);
        const q = r(), ss = a + 1 + r() * 4, su = side * (43 + r() * 1.5);
        if (q < 0.32) {
          const st = pickOf(r, ['stallR', 'stallB', 'stallG']);
          prop(st, su, ss, side > 0 ? -Math.PI / 2 - 0.5 : Math.PI / 2 + 0.5, 1.1, -0.1);
          hit(su, ss, 1.6, 2.6);
        } else if (q < 0.5) prop('snowman', su, ss, side > 0 ? -2 : 2, 0.9 + r() * 0.3, -0.1), hit(su, ss, 0.8, 2.4);
        else if (q < 0.66) prop('bench', su, ss, side > 0 ? -Math.PI / 2 : Math.PI / 2, 1), prop('sled', su + side, ss + 2.4, r() * 6, 1);
        else if (q < 0.74 && side < 0) prop('fountain', su - 1.5, ss, 0, 1, 0), hit(su - 1.5, ss, 2.2, 1.2);
        else for (let i = 0; i < 2; i++) prop('fence', side * 43, ss + i * 4, Math.atan2(c.cx(ss + 2) - c.cx(ss - 2), 4));
        // zweite und dritte Reihe, versetzt; Gasse für den Lift
        for (const [u, far] of [[74 + r() * 5, 0], [97 + r() * 7, 1]] as const) {
          if (side > 0 && u < LIFT_U + 14 && !far) prop(pickOf(r, ['chaletA', 'chaletC', 'barn']), side * (78 + r() * 4), at(), -Math.PI / 2 - 0.35 - r() * 0.5, 1, 0.5);
          else if (r() < 0.85) prop(pickOf(r, ['chaletA', 'chaletB', 'chaletC', 'barn', 'cabin']), side * u, at(), side > 0 ? -Math.PI / 2 - 0.35 - r() * 0.5 : Math.PI / 2 + 0.35 + r() * 0.5, 1 + far * 0.1, 0.5);
        }
        for (let i = 0; i < 4; i++) {
          const u = side * (60 + r() * 48), s = at();
          if (!lift(u, 4.6)) prop(pickOf(r, ['spruceA', 'spruceC', 'sapling', 'bush']), u, s, r() * 6, 0.7 + r() * 0.5, -0.2);
        }
      }
    }
  }
}

/** Haus an die Piste stellen: Front schaut schräg bergauf zum Fahrer, Wände sind hart */
function house(c: Course, sec: Section, r: () => number, m: string, u: number, s: number, hx: number, hz: number, turn = 0.3 + r() * 0.35) {
  const rot = u > 0 ? -Math.PI / 2 - turn : Math.PI / 2 + turn;
  const x = c.cx(s) + u, fx = x + Math.sin(rot) * hz, fz = s + Math.cos(rot) * hz;
  const y = Math.max(c.groundBase(x, s), c.groundBase(fx, fz) - 0.25);
  sec.props.push({ m, x, y, z: s, rot, sx: 1, sy: 1, sz: 1, tint: 0.96 + r() * 0.08 });
  sec.solids.push({ x, z: s, hx: hx + 0.2, hz: hz + 0.2, cos: Math.cos(rot), sin: Math.sin(rot), r: Math.hypot(hx, hz) + 1, top: y + 6 });
}
