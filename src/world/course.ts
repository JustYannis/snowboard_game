// Der endlose Park: Grundhang mit Kurven und Gefälle, darauf Abschnitte mit Elementen nebeneinander.
// Alles hängt am Seed eines Laufs, also sieht jeder Lauf anders aus.
import * as THREE from 'three';
import { rng } from '../util/noise';
import { Feature, Kicker, KickerSize, Pipe, Rollers, SurfTag, smooth } from './features';

export const HALF_W = 48; // befahrbare halbe Breite bis zum Randwall
/** Seitlicher Abstand der Sessellift-Trasse (rechts neben der Piste). */
export const LIFT_U = HALF_W + 15;
export const HUB_LEN = 70;
const TAU = Math.PI * 2;

export type ModuleKind = 'kickers' | 'bigair' | 'pipe' | 'rails' | 'rollers';
export const MODULE_LABEL: Record<ModuleKind, string> = {
  kickers: 'KICKERS',
  bigair: 'BIG AIR',
  pipe: 'HALFPIPE',
  rails: 'RAILS',
  rollers: 'ROLLERS',
};

export interface Rail {
  kind: 'rail' | 'box';
  name: string;
  pts: THREE.Vector3[];
  segs: { a: THREE.Vector3; d: THREE.Vector3; len: number; start: number }[];
  total: number;
  width: number;
  minX: number; maxX: number; minZ: number; maxZ: number;
}

export interface Module { kind: ModuleKind; uc: number; width: number; s0: number; s1: number; label: string }
export interface TreeSpot { x: number; z: number; s: number; scale: number; rot: number }
export interface Sign { x: number; z: number; label: string; kind: ModuleKind }

export interface Section {
  id: number;
  s0: number;
  s1: number;
  modules: Module[];
  features: Feature[];
  rails: Rail[];
  trees: TreeSpot[];
  signs: Sign[];
}

const MOD_W: Record<ModuleKind, number> = { kickers: 22, bigair: 30, pipe: Pipe.width(), rails: 20, rollers: 18 };

const PATTERNS: { mods: ModuleKind[]; w: number }[] = [
  { mods: ['kickers', 'pipe', 'rails'], w: 3 },
  { mods: ['rails', 'bigair', 'kickers'], w: 3 },
  { mods: ['rollers', 'pipe', 'kickers'], w: 2 },
  { mods: ['kickers', 'rails', 'rollers'], w: 2 },
  { mods: ['pipe', 'bigair'], w: 2 },
  { mods: ['bigair', 'rails', 'rollers'], w: 2 },
  { mods: ['rails', 'pipe', 'rollers'], w: 1 },
  { mods: ['kickers', 'bigair', 'kickers'], w: 1 },
];

export class Course {
  seed: number;
  sections: Section[] = [];
  genEnd = 40;
  private rand: () => number;
  private ph: number[];
  private nextId = 0;
  private lastIdx = 0;
  private bigCount = 0;

  constructor(seed: number) {
    this.seed = seed;
    this.rand = rng(seed);
    this.ph = Array.from({ length: 8 }, () => this.rand() * TAU);
  }

  // ---------------------------------------------------------------- Grundhang

  /** Pistenmitte (Welt-x) bei Strecke s. */
  cx(s: number) {
    if (s <= 0) return 0;
    const [p1, p2] = this.ph;
    const r = smooth(0, 160, s);
    return r * (24 * (Math.sin((TAU * s) / 720 + p1) - Math.sin(p1)) + 9 * (Math.sin((TAU * s) / 300 + p2) - Math.sin(p2)));
  }

  /** Gefälle (positiv = bergab) */
  grad(s: number) {
    const [, , p3, p4] = this.ph;
    return 0.26 + 0.06 * Math.sin((TAU * s) / 480 + p3) + 0.03 * Math.sin((TAU * s) / 190 + p4);
  }

  baseY(s: number) {
    const HUB = 0.03;
    if (s <= 0) {
      let y = -HUB * s;
      if (s < -HUB_LEN) y += (-HUB_LEN - s) ** 2 * 0.25;
      return y;
    }
    const [, , p3, p4] = this.ph;
    const w3 = TAU / 480, w4 = TAU / 190;
    const psi = 0.26 * s - (0.06 / w3) * (Math.cos(w3 * s + p3) - Math.cos(p3)) - (0.03 / w4) * (Math.cos(w4 * s + p4) - Math.cos(p4));
    const B = smooth(0, 60, s);
    return -((1 - B) * HUB * s + B * psi);
  }

  berm(u: number) {
    const a = Math.abs(u) - HALF_W;
    if (a <= 0) return 0;
    return a * a * 0.014 + (a > 30 ? (a - 30) * 0.45 : 0);
  }

  und(x: number, s: number) {
    const k = smooth(10, 70, s);
    if (k <= 0) return 0;
    const [, , , , q1, q2, q3] = this.ph;
    return k * (0.32 * Math.sin(0.083 * x + 0.051 * s + q1) * Math.sin(0.061 * s + q2) + 0.2 * Math.sin(0.12 * s - 0.045 * x + q3));
  }

  /** Höhe ohne Park-Elemente (für das Gelände-Mesh). */
  groundBase(x: number, z: number) {
    const u = x - this.cx(z);
    return this.baseY(z) + this.berm(u) + this.und(x, z);
  }

  /** Volle Höhe mit Elementen (für Physik und Element-Meshes). */
  ground(x: number, z: number) {
    const u = x - this.cx(z);
    let h = this.baseY(z) + this.berm(u) + this.und(x, z);
    const sec = this.sectionAt(z);
    if (sec) for (const f of sec.features) if (u >= f.u0 && u <= f.u1 && z >= f.s0 && z <= f.s1) h += f.h(u, z);
    return h;
  }

  normal(x: number, z: number, out: THREE.Vector3) {
    const e = 0.08;
    const hx = this.ground(x + e, z) - this.ground(x - e, z);
    const hz = this.ground(x, z + e) - this.ground(x, z - e);
    return out.set(-hx, 2 * e, -hz).normalize();
  }

  tag(x: number, z: number): SurfTag | null {
    const sec = this.sectionAt(z);
    if (!sec) return null;
    const u = x - this.cx(z);
    for (const f of sec.features) {
      if (u >= f.u0 && u <= f.u1 && z >= f.s0 && z <= f.s1) {
        const t = f.tag(u, z);
        if (t) return t;
      }
    }
    return null;
  }

  sectionAt(s: number): Section | null {
    const secs = this.sections;
    if (!secs.length) return null;
    const c = secs[Math.min(this.lastIdx, secs.length - 1)];
    if (c && s >= c.s0 && s <= c.s1) return c;
    let lo = 0, hi = secs.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const m = secs[mid];
      if (s < m.s0) hi = mid - 1;
      else if (s > m.s1) lo = mid + 1;
      else {
        this.lastIdx = mid;
        return m;
      }
    }
    return null;
  }

  /** Abschnitte bis sMax erzeugen. Gibt neue Abschnitte zurück. */
  ensure(sMax: number): Section[] {
    const made: Section[] = [];
    while (this.genEnd < sMax) {
      const sec = this.makeSection(this.genEnd);
      this.sections.push(sec);
      made.push(sec);
      this.genEnd = sec.s1 + 24 + this.rand() * 14;
    }
    return made;
  }

  /** Alte Abschnitte hinter sMin entfernen. */
  prune(sMin: number): Section[] {
    const gone: Section[] = [];
    while (this.sections.length && this.sections[0].s1 < sMin) gone.push(this.sections.shift()!);
    this.lastIdx = 0;
    return gone;
  }

  // ---------------------------------------------------------------- Abschnitte

  private pick<T extends { w: number }>(items: T[]): T {
    const total = items.reduce((a, b) => a + b.w, 0);
    let r = this.rand() * total;
    for (const it of items) if ((r -= it.w) <= 0) return it;
    return items[items.length - 1];
  }

  private makeSection(s0: number): Section {
    const r = this.rand;
    const first = this.nextId === 0;
    // erste Sektion: immer Kicker, Pipe und Rails (in zufälliger Anordnung), danach freie Muster
    const mods = first ? (['kickers', 'pipe', 'rails'] as ModuleKind[]) : [...this.pick(PATTERNS).mods];
    for (let i = mods.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [mods[i], mods[j]] = [mods[j], mods[i]];
    }
    let len = 175 + r() * 60;
    const sec: Section = { id: this.nextId++, s0, s1: s0 + len, modules: [], features: [], rails: [], trees: [], signs: [] };

    // Breiten verteilen
    const total = mods.reduce((a, m) => a + MOD_W[m], 0);
    const gap = (HALF_W * 2 - total) / (mods.length + 1);
    let cur = -HALF_W + gap;
    for (const kind of mods) {
      const w = MOD_W[kind];
      const uc = cur + w / 2;
      cur += w + gap;
      const m: Module = { kind, uc, width: w, s0: s0 + 8, s1: s0 + len - 6, label: MODULE_LABEL[kind] };
      this.buildModule(sec, m);
      sec.modules.push(m);
      len = Math.max(len, m.s1 - s0 + 6);
      sec.signs.push({ x: this.cx(s0) + uc, z: s0 + 1, label: m.label, kind });
    }
    sec.s1 = s0 + len;

    // Bäume am Rand und zwischen den Spuren
    for (let s = s0 - 10; s < sec.s1 + 10; s += 4 + r() * 4) {
      for (const side of [-1, 1]) {
        const u = side * (HALF_W + 5 + r() * 40);
        const sc = 0.8 + r() * 0.9, rot = r() * TAU;
        if (Math.abs(u - LIFT_U) < 6) continue; // Schneise für den Lift
        const x = this.cx(s) + u;
        sec.trees.push({ x, z: s, s, scale: sc, rot });
      }
    }
    const sorted = [...sec.modules].sort((a, b) => a.uc - b.uc);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i], b = sorted[i + 1];
      const free = b.uc - b.width / 2 - (a.uc + a.width / 2);
      if (free < 5) continue;
      const uMid = (a.uc + a.width / 2 + b.uc - b.width / 2) / 2;
      for (let s = s0 + 20; s < sec.s1 - 20; s += 14 + r() * 16) {
        const x = this.cx(s) + uMid + (r() - 0.5) * Math.min(3, free * 0.3);
        sec.trees.push({ x, z: s, s, scale: 0.55 + r() * 0.35, rot: r() * TAU });
      }
    }
    return sec;
  }

  private buildModule(sec: Section, m: Module) {
    const r = this.rand;
    if (m.kind === 'kickers') {
      const seqs: KickerSize[][] = [['S', 'M', 'L'], ['M', 'L', 'L'], ['S', 'M', 'M', 'L'], ['M', 'M', 'L'], ['S', 'L', 'M']];
      const seq = seqs[Math.floor(r() * seqs.length)];
      let s = m.s0 + 4;
      let gaps = 0;
      for (const size of seq) {
        // ab und zu ein Gap statt Table (nur M/L, höchstens eins pro Linie)
        const gap = size !== 'S' && gaps === 0 && r() < 0.4;
        if (gap) gaps++;
        const k = new Kicker(m.uc + (r() - 0.5) * 3, s, size, this.grad(s), gap);
        if (k.s1 > m.s1 && sec.features.length) break;
        sec.features.push(k);
        s = k.s1 + 5 + r() * 5;
        m.s1 = Math.max(m.s1, k.s1);
      }
      if (gaps) m.label = 'KICKERS + GAP';
    } else if (m.kind === 'bigair') {
      const xxl = this.bigCount++ % 2 === 1 || r() < 0.3;
      const gap = !xxl && r() < 0.45;
      const k = new Kicker(m.uc, m.s0 + 10, xxl ? 'XXL' : 'XL', this.grad(m.s0 + 10), gap);
      sec.features.push(k);
      m.s1 = Math.max(m.s1, k.s1 + 4);
      m.label = xxl ? 'XXL BIG AIR' : gap ? 'BIG GAP' : 'BIG AIR';
    } else if (m.kind === 'pipe') {
      const p = new Pipe(m.uc, m.s0, m.s1 - m.s0);
      sec.features.push(p);
    } else if (m.kind === 'rollers') {
      sec.features.push(new Rollers(m.uc, m.s0 + 4, m.s1 - m.s0 - 8, r));
    } else if (m.kind === 'rails') {
      let s = m.s0 + 6;
      const kinds = ['box', 'rail', 'kink', 'rainbow', 'long', 'down', 'flatdown', 'aframe', 'kickbox', 'kickbox'];
      let last = '';
      while (s < m.s1 - 12) {
        let k = kinds[Math.floor(r() * kinds.length)];
        if (k === last) k = kinds[(kinds.indexOf(k) + 1) % kinds.length];
        last = k;
        const u = m.uc + (r() - 0.5) * 9;
        if (k === 'kickbox') {
          // Mini-Kicker, dahinter eine erhöhte Box: man fliegt direkt drauf
          const kk = new Kicker(u, s, 'MINI', this.grad(s));
          const L = 10;
          const b0 = kk.lipS + 1.4;
          if (b0 + L > m.s1) break;
          sec.features.push(kk);
          sec.rails.push(this.makeRail('kickbox', u, b0, L));
          s = b0 + L + 7 + r() * 6;
          continue;
        }
        const L = k === 'long' ? 22 : k === 'rainbow' ? 11 : k === 'aframe' ? 14 : 12 + r() * 4;
        if (s + L > m.s1) break;
        sec.rails.push(this.makeRail(k, u, s, L));
        s += L + 7 + r() * 6;
      }
    }
  }

  private makeRail(kind: string, u: number, s: number, L: number): Rail {
    const P = (uu: number, ss: number, dy: number) => {
      const x = this.cx(ss) + uu;
      return new THREE.Vector3(x, this.groundBase(x, ss) + dy, ss);
    };
    let pts: THREE.Vector3[];
    let isBox = false;
    let name = '50-50';
    if (kind === 'box') {
      pts = [P(u, s, 0.45), P(u, s + L, 0.45)];
      isBox = true;
      name = 'Boardslide';
    } else if (kind === 'long') {
      pts = [P(u, s, 0.5), P(u, s + L * 0.5, 0.5), P(u, s + L, 0.5)];
      isBox = true;
      name = 'Long Box';
    } else if (kind === 'kink') {
      const a = P(u, s, 0.7);
      const b = P(u, s + 4.5, 0);
      b.y = a.y - 0.15;
      pts = [a, b, P(u, s + L, 0.7)];
      name = 'Kink Rail';
    } else if (kind === 'rainbow') {
      pts = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        pts.push(P(u, s + L * t, 0.55 + 1.1 * Math.sin(Math.PI * t)));
      }
      name = 'Rainbow';
    } else if (kind === 'kickbox') {
      pts = [P(u, s, 1.0), P(u, s + L, 0.85)];
      isBox = true;
      name = 'Kicker to Box';
    } else if (kind === 'flatdown') {
      pts = [P(u, s, 0.7), P(u, s + L * 0.45, 1.3), P(u, s + L, 0.65)];
      name = 'Flat-Down';
    } else if (kind === 'aframe') {
      pts = [P(u, s, 0.35), P(u, s + 3.2, 1.0), P(u, s + L - 3.2, 1.0), P(u, s + L, 0.35)];
      isBox = true;
      name = 'A-Frame';
    } else if (kind === 'down') {
      pts = [P(u, s, 0.75), P(u, s + L, 0.75)];
      name = 'Lipslide';
    } else {
      pts = [P(u, s, 0.8), P(u, s + L, 0.8)];
      name = '50-50';
    }
    const segs: Rail['segs'] = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = pts[i + 1].clone().sub(pts[i]);
      const len = d.length();
      segs.push({ a: pts[i], d: d.normalize(), len, start: total });
      total += len;
    }
    const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z);
    return {
      kind: isBox ? 'box' : 'rail', name, pts, segs, total, width: isBox ? 0.55 : 0.09,
      minX: Math.min(...xs) - 2, maxX: Math.max(...xs) + 2, minZ: Math.min(...zs) - 2, maxZ: Math.max(...zs) + 2,
    };
  }

  /** Rails in der Nähe (aktueller und Nachbar-Abschnitt). */
  /** Rails, deren Anfang knapp vor (x, z) liegt. */
  railsAhead(x: number, z: number): Rail[] {
    const out: Rail[] = [];
    for (const sec of this.sections) {
      if (z < sec.s0 - 15 || z > sec.s1 + 5) continue;
      for (const r of sec.rails) if (x > r.minX - 3 && x < r.maxX + 3 && z > r.minZ - 11 && z < r.minZ + 4) out.push(r);
    }
    return out;
  }

  railsNear(x: number, z: number): Rail[] {
    const out: Rail[] = [];
    for (const sec of this.sections) {
      if (z < sec.s0 - 5 || z > sec.s1 + 5) continue;
      for (const r of sec.rails) if (x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ) out.push(r);
    }
    return out;
  }
}

/** Punkt auf der Rail bei Bogenlänge d. */
export function railPoint(r: Rail, d: number, out: THREE.Vector3, dir?: THREE.Vector3) {
  d = Math.max(0, Math.min(r.total, d));
  for (const sg of r.segs) {
    if (d <= sg.start + sg.len || sg === r.segs[r.segs.length - 1]) {
      out.copy(sg.a).addScaledVector(sg.d, d - sg.start);
      dir?.copy(sg.d);
      return out;
    }
  }
  return out;
}

/** Nächster Punkt (in der Ebene) auf der Rail: Bogenlänge, horizontaler Abstand, Höhe. */
export function railClosest(r: Rail, x: number, z: number) {
  let best = { d: 0, dist: Infinity, y: 0, dirX: 0, dirZ: 1 };
  for (const sg of r.segs) {
    const hx = sg.d.x, hz = sg.d.z;
    const hl2 = hx * hx + hz * hz;
    const px = x - sg.a.x, pz = z - sg.a.z;
    let tt = hl2 > 1e-6 ? (px * hx + pz * hz) / hl2 : 0; // Länge entlang d (3D) über horizontale Projektion
    tt = Math.max(0, Math.min(sg.len, tt));
    const qx = sg.a.x + hx * tt, qz = sg.a.z + hz * tt;
    const dist = Math.hypot(x - qx, z - qz);
    if (dist < best.dist) best = { d: sg.start + tt, dist, y: sg.a.y + sg.d.y * tt, dirX: hx, dirZ: hz };
  }
  return best;
}
