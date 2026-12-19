// Der endlose Park: Grundhang mit Kurven und Gefälle, darauf zufällig verstreute Elemente aller Art.
// Alles hängt am Seed eines Laufs, also sieht jeder Lauf anders aus.
import * as THREE from 'three';
import { rng } from '../util/noise';
import { G } from '../config';
import { Feature, Kicker, KickerSize, Pipe, QuarterPipe, Rollers, SurfTag, smooth } from './features';

export const HALF_W = 48; // befahrbare halbe Breite bis zum Randwall
/** Seitlicher Abstand der Sessellift-Trasse (rechts neben der Piste). */
export const LIFT_U = HALF_W + 15;
export const HUB_LEN = 70;
/** Ziellinie: ein Lauf ist etwa zwei Minuten lang */
export const FINISH_S = 1060;
const TAU = Math.PI * 2;
/** Gefälle im Startbereich und Länge des Übergangs in den richtigen Hang */
const HUB = 0.03, BLEND = 60, BLEND_H = 0.25;

export type ModuleKind = 'kickers' | 'bigair' | 'pipe' | 'rails' | 'rollers';

export interface Rail {
  kind: 'rail' | 'box';
  name: string;
  pts: THREE.Vector3[];
  segs: { a: THREE.Vector3; d: THREE.Vector3; len: number; start: number }[];
  total: number;
  width: number;
  minX: number; maxX: number; minZ: number; maxZ: number;
}

export interface TreeSpot { x: number; z: number; s: number; scale: number; rot: number }
export interface Sign { x: number; z: number; label: string; kind: ModuleKind }
/** Schneeflocke zum Einsammeln (Welt-Koordinaten) */
export interface Flake { x: number; y: number; z: number; got: boolean }
/** Fass zum Abtippen (7.1): hit > 0 = getroffen, dann fliegt es (v) und verschwindet; mesh setzt die Ansicht */
export interface Barrel { x: number; y: number; z: number; hit: number; vx: number; vy: number; vz: number; mesh?: { position: { x: number; y: number; z: number }; rotation: { x: number; z: number }; visible: boolean } }

/**
 * Ein Stück der Strecke (fester Längenbereich, lückenlos aneinander). Elemente gehören dem Stück, in dem
 * sie beginnen (features/rails); was weiter hineinragt, steht zusätzlich in over (nur für Höhe und Physik).
 */
export interface Section {
  id: number;
  s0: number;
  s1: number;
  features: Feature[];
  over: Feature[];
  rails: Rail[];
  trees: TreeSpot[];
  signs: Sign[];
  flakes: Flake[];
  /** Gondeln über Gaps (Welt-Koordinaten der Kabinen-Mitte, Seil quer über die Piste) */
  gondolas: { x: number; y: number; z: number }[];
  /** Fässer zum Abtippen */
  barrels: Barrel[];
  /** größtes s, bis zu dem Elemente dieses Stücks reichen */
  reach: number;
}

/** Belegte Fläche (u, s) inklusive Anlauf vor und Auslauf hinter einem Element. */
interface Rect { u0: number; u1: number; s0: number; s1: number }

const BLOCK = 50; // Länge eines Strecken-Stücks
/** Finale: Schanzen beginnen so weit vor dem Ziel (XXL ist ~90 m lang), davor bleibt die Anfahrt frei */
const FINALE_LEN = 110, FINALE_RUN = 40;
const START_FREE = 34; // bis hier nur Anfahrt
const KICK_A_XL = 34;
const APPROACH: Record<KickerSize, number> = { MINI: 8, S: 11, M: 15, L: 19, XL: 26, XXL: 32 };

type ObKind = 'kS' | 'kM' | 'kL' | 'gap' | 'xl' | 'xxl' | 'rail' | 'kickbox' | 'pipe' | 'quarter' | 'rollers' | 'line' | 'combo' | 'barrels';

export class Course {
  seed: number;
  sections: Section[] = [];
  genEnd = 40;
  private rand: () => number;
  private ph: number[];
  private nextId = 0;
  private lastIdx = 0;
  private occ: Rect[] = [];
  private live: Feature[] = [];
  private lastPipe = -999;
  private lastXXL = -999;
  private lastQuarter = -999;
  private lastGondola = -999;
  /** nächstes Gap groß und mit Gondel (erzwungen, falls noch keine kam) */
  private wantGondola = false;

  /** Ziellinie dieses Laufs (Upgrade "Longer runs" verschiebt sie nach hinten) */
  finish: number;
  /** Beginn des Finales: eine Reihe XXL-Schanzen quer über die Piste, Landung vor dem Ziel */
  finaleS: number;

  constructor(seed: number, finish = FINISH_S) {
    this.seed = seed;
    this.finish = finish;
    this.finaleS = finish - FINALE_LEN;
    this.rand = rng(seed);
    this.ph = Array.from({ length: 8 }, () => this.rand() * TAU);
    // Übergang Start → Hang über das Gefälle (nicht über die Höhe) mischen, sonst entsteht ein steiler Buckel
    const n = Math.round(BLEND / BLEND_H);
    this.blendTab = new Float64Array(n + 1);
    for (let i = 1; i <= n; i++) {
      const a = (i - 1) * BLEND_H, b = i * BLEND_H;
      this.blendTab[i] = this.blendTab[i - 1] + (BLEND_H / 6) * (this.blendF(a) + 4 * this.blendF((a + b) / 2) + this.blendF(b));
    }
  }

  private blendTab: Float64Array;
  private blendF(s: number) {
    return smooth(0, BLEND, s) * (this.grad(s) - HUB);
  }
  /** Integral von blendF über [0, s] (Hermite zwischen den Tabellenwerten, stetig im Gefälle) */
  private blendInt(s: number) {
    const h = BLEND_H, i = Math.min(this.blendTab.length - 2, Math.floor(s / h));
    const t = (s - i * h) / h, t2 = t * t, t3 = t2 * t;
    const y0 = this.blendTab[i], y1 = this.blendTab[i + 1];
    const d0 = this.blendF(i * h) * h, d1 = this.blendF((i + 1) * h) * h;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * d0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * d1;
  }

  /** mittleres Gefälle zwischen a und b */
  slopeOver(a: number, b: number) {
    return (this.baseY(a) - this.baseY(b)) / (b - a);
  }

  /** wirkliches Gefälle des Grundhangs bei s (positiv = bergab) */
  slope(s: number) {
    if (s <= 0) return HUB;
    if (s < BLEND) return HUB + this.blendF(s);
    return this.grad(s);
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
    if (s <= 0) {
      let y = -HUB * s;
      if (s < -HUB_LEN) y += (-HUB_LEN - s) ** 2 * 0.25;
      return y;
    }
    if (s < BLEND) return -(HUB * s + this.blendInt(s));
    return -(this.blendTab[this.blendTab.length - 1] + this.psi(s) - this.psi(BLEND) + HUB * BLEND);
  }

  /** Integral von grad über [0, s] */
  private psi(s: number) {
    const [, , p3, p4] = this.ph;
    const w3 = TAU / 480, w4 = TAU / 190;
    return 0.26 * s - (0.06 / w3) * (Math.cos(w3 * s + p3) - Math.cos(p3)) - (0.03 / w4) * (Math.cos(w4 * s + p4) - Math.cos(p4));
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
    if (sec) {
      for (const f of sec.features) if (u >= f.u0 && u <= f.u1 && z >= f.s0 && z <= f.s1) h += f.h(u, z);
      for (const f of sec.over) if (u >= f.u0 && u <= f.u1 && z >= f.s0 && z <= f.s1) h += f.h(u, z);
    }
    return h;
  }

  /**
   * Normale nur aus dem Stück hinter z (einseitig). Auf einer Schanze: so zählt kurz vor der Kante
   * nicht schon die abfallende Rückseite mit, die sonst den Absprung nach unten knickt.
   */
  normalBack(x: number, z: number, out: THREE.Vector3) {
    const e = 0.08;
    const hx = this.ground(x + e, z - e) - this.ground(x - e, z - e);
    const hz = this.ground(x, z) - this.ground(x, z - 2 * e);
    return out.set(-hx, 2 * e, -hz).normalize();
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
    for (const list of [sec.features, sec.over]) {
      for (const f of list) {
        if (u >= f.u0 && u <= f.u1 && z >= f.s0 && z <= f.s1) {
          const t = f.tag(u, z);
          if (t) return t;
        }
      }
    }
    return null;
  }

  sectionAt(s: number): Section | null {
    const secs = this.sections;
    if (!secs.length) return null;
    const c = secs[Math.min(this.lastIdx, secs.length - 1)];
    if (c && s >= c.s0 && s < c.s1) return c;
    let lo = 0, hi = secs.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const m = secs[mid];
      if (s < m.s0) hi = mid - 1;
      else if (s >= m.s1) lo = mid + 1;
      else {
        this.lastIdx = mid;
        return m;
      }
    }
    return null;
  }

  /** Stücke bis sMax erzeugen. Gibt neue Stücke zurück. */
  ensure(sMax: number): Section[] {
    const made: Section[] = [];
    while (this.genEnd < sMax) {
      const sec = this.makeSection(this.genEnd);
      this.sections.push(sec);
      made.push(sec);
      this.genEnd = sec.s1;
    }
    return made;
  }

  /** Alte Stücke entfernen, deren Elemente komplett hinter sMin liegen. */
  prune(sMin: number): Section[] {
    const gone: Section[] = [];
    while (this.sections.length > 1 && this.sections[0].reach < sMin) gone.push(this.sections.shift()!);
    this.lastIdx = 0;
    return gone;
  }

  // ---------------------------------------------------------------- Zufalls-Park

  private pick<T extends string>(items: [T, number][]): T {
    const total = items.reduce((a, b) => a + b[1], 0);
    let r = this.rand() * total;
    for (const it of items) if ((r -= it[1]) <= 0) return it[0];
    return items[items.length - 1][0];
  }

  private free(rc: Rect) {
    if (rc.u0 < -HALF_W + 1 || rc.u1 > HALF_W - 1) return false;
    if (rc.s1 > this.finaleS - FINALE_RUN) return false; // vor dem Finale freie Anfahrt
    for (const o of this.occ) if (rc.u0 < o.u1 && rc.u1 > o.u0 && rc.s0 < o.s1 && rc.s1 > o.s0) return false;
    return true;
  }

  /**
   * Ein Stück mit zufällig verstreuten Elementen: jeder Typ kann überall stehen, nebeneinander und
   * hintereinander gemischt. Vor jedem Element bleibt die Anfahrt frei, dahinter der Auslauf.
   */
  private makeSection(s0: number): Section {
    const r = this.rand;
    const sec: Section = { id: this.nextId++, s0, s1: s0 + BLOCK, features: [], over: [], rails: [], trees: [], signs: [], flakes: [], gondolas: [], barrels: [], reach: s0 + BLOCK };
    // ragen ältere Elemente hier herein?
    this.live = this.live.filter((f) => f.s1 > s0);
    for (const f of this.live) sec.over.push(f);
    this.occ = this.occ.filter((o) => o.s1 > s0 - 10);

    const dist = Math.max(0, s0 - START_FREE);
    const d = Math.min(1, dist / 920); // Schwierigkeit wächst mit der Strecke
    if (sec.id === 0) {
      // Einstieg: ein mittlerer Kicker fast in der Mitte und eine Box daneben
      this.place(sec, 'kM', (r() - 0.5) * 10, START_FREE + 15);
      this.place(sec, 'rail', 14 + r() * 8, START_FREE + 6);
      this.place(sec, 'kS', -18 - r() * 8, START_FREE + 12);
    }
    if (this.finaleS >= s0 && this.finaleS < s0 + BLOCK) this.placeFinale(sec);
    // Halfpipe und XXL zuerst versuchen, sonst finden die großen Brocken nie Platz
    // erste Minute: die Halfpipe kommt sicher früh und fast in der Mitte
    if (this.lastPipe < 0 && s0 >= 150) for (let i = 0; i < 14 && this.lastPipe < 0; i++) this.place(sec, 'pipe', (r() * 2 - 1) * (4 + i * 2), s0 + 4 + i * 3.2);
    if (s0 - this.lastPipe > 300 && s0 > 150 && r() < 0.55) for (let i = 0; i < 4; i++) if (this.place(sec, 'pipe', (r() * 2 - 1) * 26, s0 + r() * BLOCK * 0.6)) break;
    if (s0 - this.lastXXL > 380 && s0 > 300 && r() < 0.3 + d * 0.3) for (let i = 0; i < 3; i++) if (this.place(sec, 'xxl', (r() * 2 - 1) * 32, s0 + r() * BLOCK)) break;
    // die Gondel sollte jeder einmal sehen: früh ein großes Gap erzwingen
    if (this.lastGondola < 0 && s0 > 330 && s0 < 800) {
      this.wantGondola = true;
      for (let i = 0; i < 16 && this.lastGondola < 0; i++) this.place(sec, 'gap', (r() * 2 - 1) * 30, s0 + r() * BLOCK);
      this.wantGondola = false;
    }
    const tries = 13 + Math.floor(d * 5);
    for (let i = 0; i < tries; i++) {
      const pipeOk = s0 - this.lastPipe > 300;
      const xxlOk = s0 - this.lastXXL > 300;
      const qOk = s0 - this.lastQuarter > 180 && s0 > 260;
      const kind = this.pick<ObKind>([
        ['kS', 9 - d * 5], ['kM', 11], ['kL', 7 + d * 4], ['gap', 3 + d * 4], ['xl', 2 + d * 3], ['xxl', xxlOk ? 1.2 + d * 3 : 0],
        ['rail', 9], ['barrels', s0 > 120 ? 4 : 0], ['kickbox', 4], ['pipe', pipeOk ? 4 + d * 2 : 0], ['quarter', qOk ? 6 : 0], ['rollers', 3], ['line', 4 + d * 2], ['combo', 5],
      ]);
      const u = (r() * 2 - 1) * (HALF_W - 4);
      const s = s0 + r() * BLOCK;
      if (s < START_FREE) continue;
      this.place(sec, kind, u, s);
    }
    // ein XXL sollte jeder früh einmal sehen
    if (this.lastXXL < 0 && s0 > 380 && s0 < 700) for (let i = 0; i < 6 && this.lastXXL < 0; i++) this.place(sec, 'xxl', (r() * 2 - 1) * 30, s0 + r() * BLOCK);

    // Flocken-Linien im freien Gelände: eine Schlangenlinie lädt zum Carven ein
    const lines = 1 + (r() < 0.6 ? 1 : 0);
    for (let i = 0; i < lines; i++) {
      for (let tr = 0; tr < 8; tr++) {
        const n = 6, step = 3.4, amp = 2 + r() * 3, ph = r() * TAU;
        const u = (r() * 2 - 1) * (HALF_W - 8), s = s0 + r() * BLOCK;
        if (s < START_FREE + 12 || !this.free({ u0: u - amp - 1.5, u1: u + amp + 1.5, s0: s - 3, s1: s + n * step + 3 })) continue;
        for (let k = 0; k < n; k++) {
          const ss = s + k * step, x = this.cx(ss) + u + amp * Math.sin(ph + k * 0.95);
          sec.flakes.push({ x, y: this.groundBase(x, ss) + 0.95, z: ss, got: false });
        }
        break;
      }
    }

    for (const f of sec.features) {
      sec.reach = Math.max(sec.reach, f.s1);
      if (f.s1 > sec.s1) this.live.push(f);
    }
    for (const rl of sec.rails) sec.reach = Math.max(sec.reach, rl.maxZ);

    // Bäume am Rand
    for (let s = s0; s < sec.s1; s += 4 + r() * 4) {
      for (const side of [-1, 1]) {
        const u = side * (HALF_W + 5 + r() * 40);
        const sc = 0.8 + r() * 0.9, rot = r() * TAU;
        if (Math.abs(u - LIFT_U) < 6) continue; // Schneise für den Lift
        const x = this.cx(s) + u;
        sec.trees.push({ x, z: s, s, scale: sc, rot });
      }
    }
    return sec;
  }

  /** Big-Air-Finale: eine große, breite XXL-Schanze mitten auf der Piste. Die Landung endet vor dem Ziel. */
  private placeFinale(sec: Section) {
    let s = this.finaleS;
    const WIDE = 14;
    let k = new Kicker(0, s, 'XXL', this.slopeOver(s, s + 30), false, WIDE);
    if (k.s1 > this.finish - 6) {
      s -= k.s1 - (this.finish - 6);
      k = new Kicker(0, s, 'XXL', this.slopeOver(s, s + 30), false, WIDE);
    }
    k.finale = true;
    sec.features.push(k);
    this.occ.push({ u0: k.u0, u1: k.u1, s0: s - APPROACH.XXL, s1: k.s1 + 4 });
    this.flakesKicker(sec, k);
    // Flocken-Trichter: zwei Linien von außen auf die Schanze zu, damit keiner sie verpasst
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const f = i / 4, ss = s - 44 + f * 34, u = side * (32 - f * 22);
        const x = this.cx(ss) + u;
        sec.flakes.push({ x, y: this.groundBase(x, ss) + 0.95, z: ss, got: false });
      }
    }
    this.finaleS = s;
    this.lastXXL = s;
  }

  /** Versucht ein Element an (u, s) zu setzen (s = Beginn des Elements). */
  private place(sec: Section, kind: ObKind, u: number, s: number): boolean {
    const r = this.rand;
    const PAD = 2.5;
    const box = (u0: number, u1: number, a: number, b: number): Rect => ({ u0: u0 - PAD, u1: u1 + PAD, s0: a, s1: b });
    const kicker = (size: KickerSize, uu: number, ss: number, gap = false) => new Kicker(uu, ss, size, this.slopeOver(ss, ss + 30), gap);

    if (kind === 'kS' || kind === 'kM' || kind === 'kL' || kind === 'gap' || kind === 'xl' || kind === 'xxl') {
      const size: KickerSize = kind === 'kS' ? 'S' : kind === 'kM' ? 'M' : kind === 'kL' ? 'L' : kind === 'gap' ? (this.wantGondola || r() < 0.5 ? 'L' : 'M') : kind === 'xl' ? 'XL' : 'XXL';
      const gap = kind === 'gap' || (kind === 'xl' && r() < 0.35);
      const k = kicker(size, u, s, gap);
      const rc = box(k.u0, k.u1, s - APPROACH[size], k.s1 + 6);
      if (!this.free(rc)) return false;
      this.occ.push(rc);
      sec.features.push(k);
      this.flakesKicker(sec, k);
      if (size === 'XXL') this.lastXXL = s;
      if (size === 'XL' || size === 'XXL' || gap) {
        const label = size === 'XXL' ? 'XXL' : size === 'XL' ? (gap ? 'BIG GAP' : 'BIG AIR') : 'GAP';
        // Schild neben der Anfahrt, nicht darüber: sonst fährt die Kamera durch
        const sz = s - APPROACH[size] * 0.7, su = u > 0 ? k.u0 - 2.2 : k.u1 + 2.2;
        // XL-Gap: ab und zu fährt eine Gondel neben der Flugbahn vorbei
        const gondola = gap && (size === 'XL' || size === 'L') && s - this.lastGondola > 200 && (this.lastGondola < 0 || r() < 0.6);
        sec.signs.push({ x: this.cx(sz) + su, z: sz, label: gondola ? 'GONDOLA GAP' : label, kind: 'bigair' });
        if (gondola) {
          this.lastGondola = s;
          const lip = s + k.Lr, vn = k.design * Math.sin((KICK_A_XL * Math.PI) / 180);
          const z = lip + k.airTime * 0.42 * k.design * 0.83;
          const x = this.cx(z) + u + (u > 0 ? -1 : 1) * (k.w / 2 + 3.6);
          sec.gondolas.push({ x, y: this.groundBase(this.cx(lip) + u, lip) + k.H + (vn * vn) / (2 * G) * 0.8, z });
        }
      }
      return true;
    }
    if (kind === 'line') {
      // zwei bis drei Kicker hintereinander: eine kleine Sprung-Linie
      const seqs: KickerSize[][] = [['S', 'M'], ['M', 'M'], ['M', 'L'], ['S', 'M', 'L'], ['M', 'L', 'L']];
      const seq = seqs[Math.floor(r() * seqs.length)];
      const ks: Kicker[] = [];
      let ss = s;
      for (const size of seq) {
        const k = kicker(size, u + (r() - 0.5) * 2, ss, size !== 'S' && r() < 0.25);
        ks.push(k);
        ss = k.s1 + 6 + r() * 5;
      }
      const u0 = Math.min(...ks.map((k) => k.u0)), u1 = Math.max(...ks.map((k) => k.u1));
      const rc = box(u0, u1, s - APPROACH[seq[0]], ks[ks.length - 1].s1 + 6);
      if (!this.free(rc)) return false;
      this.occ.push(rc);
      sec.features.push(...ks);
      for (const k of ks) this.flakesKicker(sec, k);
      return true;
    }
    if (kind === 'combo') {
      // Kicker und direkt im Auslauf eine Rail (oder umgekehrt)
      const railFirst = r() < 0.4;
      const rk = this.railKind();
      const L = this.railLen(rk);
      if (railFirst) {
        const rail = this.makeRail(rk, u, s, L);
        const k = kicker(r() < 0.5 ? 'S' : 'M', u, s + L + 9);
        const rc = box(Math.min(k.u0, u - 2), Math.max(k.u1, u + 2), s - 8, k.s1 + 6);
        if (!this.free(rc)) return false;
        this.occ.push(rc);
        sec.rails.push(rail);
        sec.features.push(k);
        this.flakesRail(sec, rail);
        this.flakesKicker(sec, k);
      } else {
        const k = kicker(r() < 0.6 ? 'S' : 'M', u, s);
        const rs = k.s1 + 5;
        const rail = this.makeRail(rk, u, rs, L);
        const rc = box(Math.min(k.u0, u - 2), Math.max(k.u1, u + 2), s - APPROACH[k.size], rs + L + 6);
        if (!this.free(rc)) return false;
        this.occ.push(rc);
        sec.features.push(k);
        sec.rails.push(rail);
        this.flakesKicker(sec, k);
        this.flakesRail(sec, rail);
      }
      return true;
    }
    if (kind === 'rail') {
      const rk = this.railKind();
      const L = this.railLen(rk);
      const rc = box(u - 1.2, u + 1.2, s - 8, s + L + 6);
      if (!this.free(rc)) return false;
      this.occ.push(rc);
      const rail = this.makeRail(rk, u, s, L);
      sec.rails.push(rail);
      this.flakesRail(sec, rail);
      return true;
    }
    if (kind === 'kickbox') {
      // Mini-Kicker, dahinter eine erhöhte Box: man fliegt direkt drauf
      const kk = kicker('MINI', u, s);
      const L = 10;
      const b0 = kk.lipS + 1.4;
      const rc = box(kk.u0, kk.u1, s - APPROACH.MINI, b0 + L + 6);
      if (!this.free(rc)) return false;
      this.occ.push(rc);
      sec.features.push(kk);
      const box2 = this.makeRail('kickbox', u, b0, L);
      sec.rails.push(box2);
      this.flakesRail(sec, box2);
      return true;
    }
    if (kind === 'pipe') {
      const len = 95 + r() * 55;
      const p = new Pipe(u, s, len);
      const rc = box(p.u0, p.u1, s - 12, p.s1 + 6);
      if (!this.free(rc)) return false;
      this.occ.push(rc);
      sec.features.push(p);
      sec.signs.push({ x: this.cx(s - 6) + (u > 0 ? p.u0 - 2.2 : p.u1 + 2.2), z: s - 6, label: 'HALFPIPE', kind: 'pipe' });
      // über den Kanten, abwechselnd links und rechts: wer hoch genug airt, sammelt sie
      let side = r() < 0.5 ? -1 : 1;
      for (let ss = s + 12; ss < p.s1 - 8; ss += 9) {
        const x = this.cx(ss) + u + side * (p.fw / 2 + p.dTop - 0.4);
        sec.flakes.push({ x, y: this.groundBase(x, ss) + p.Hc + 1.3, z: ss, got: false });
        side = -side;
      }
      this.lastPipe = s;
      return true;
    }
    if (kind === 'quarter') {
      // eine Wand, offen zur Pistenmitte: wer hinfährt, airt raus und kommt wieder rein
      const side: 1 | -1 = u > 0 ? 1 : -1;
      const p = new QuarterPipe(u, s, 60 + r() * 30, side);
      const rc = box(p.u0, p.u1, s - 12, p.s1 + 6);
      if (!this.free(rc)) return false;
      this.occ.push(rc);
      sec.features.push(p);
      this.lastQuarter = s;
      sec.signs.push({ x: this.cx(s - 6) + (side > 0 ? p.u0 - 2.2 : p.u1 + 2.2), z: s - 6, label: 'QUARTERPIPE', kind: 'pipe' });
      let ss = s + 14;
      for (; ss < p.s1 - 10; ss += 11) {
        const x = this.cx(ss) + u + side * (p.fw / 2 + p.dTop - 0.4);
        sec.flakes.push({ x, y: this.groundBase(x, ss) + p.Hc + 1.3, z: ss, got: false });
      }
      return true;
    }
    if (kind === 'barrels') {
      // drei Fässer in einer leichten Zickzack-Reihe: im Sprung abtippen (Bonk) oder umfahren
      const n = 3, step = 6.5, side = r() < 0.5 ? -1 : 1;
      const rc = box(u - 2.6, u + 2.6, s - 10, s + n * step + 6);
      if (!this.free(rc)) return false;
      this.occ.push(rc);
      for (let i = 0; i < n; i++) {
        const ss = s + i * step, x = this.cx(ss) + u + (i % 2 ? side : -side) * 1.1;
        sec.barrels.push({ x, y: this.groundBase(x, ss), z: ss, hit: 0, vx: 0, vy: 0, vz: 0 });
      }
      sec.signs.push({ x: this.cx(s - 8) + u + (u > 0 ? -4.5 : 4.5), z: s - 8, label: 'BARREL BONK', kind: 'rails' });
      return true;
    }
    if (kind === 'rollers') {
      const f = new Rollers(u, s, 24 + r() * 22, r);
      const rc = box(f.u0, f.u1, s - 6, f.s1 + 4);
      if (!this.free(rc)) return false;
      this.occ.push(rc);
      sec.features.push(f);
      return true;
    }
    return false;
  }

  /** drei Flocken auf der Flugbahn bei Zielgeschwindigkeit */
  private flakesKicker(sec: Section, k: Kicker) {
    if (k.mini) return;
    const sl = k.s0 + k.Lr;
    const pitch = Math.atan((2 * k.H) / k.Lr) - Math.atan(this.slopeOver(k.s0, k.s0 + 30));
    const vz = k.design * Math.cos(pitch), vy = k.design * Math.sin(pitch);
    const x0 = this.cx(sl) + k.uc, y0 = this.groundBase(x0, sl) + k.H;
    for (const f of [0.24, 0.5, 0.76]) {
      const t = k.airTime * f, z = sl + vz * t;
      sec.flakes.push({ x: this.cx(z) + k.uc, y: y0 + vy * t - 0.5 * G * t * t + 0.95, z, got: false });
    }
  }

  /** Flocken knapp über der Rail: wer grindet, sammelt sie */
  private flakesRail(sec: Section, rail: Rail) {
    for (let d = 1.6; d < rail.total - 1; d += 2.6) {
      let acc = 0;
      for (const sg of rail.segs) {
        if (d <= acc + sg.len) {
          const p = sg.a.clone().addScaledVector(sg.d, d - acc);
          sec.flakes.push({ x: p.x, y: p.y + 0.95, z: p.z, got: false });
          break;
        }
        acc += sg.len;
      }
    }
  }

  private railKind() {
    const kinds = ['box', 'rail', 'kink', 'rainbow', 'long', 'down', 'flatdown', 'aframe'];
    return kinds[Math.floor(this.rand() * kinds.length)];
  }

  private railLen(k: string) {
    return k === 'long' ? 22 : k === 'rainbow' ? 11 : k === 'aframe' ? 14 : 12 + this.rand() * 4;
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
      if (z < sec.s0 - 15 || z > sec.reach + 5) continue;
      for (const r of sec.rails) if (x > r.minX - 3 && x < r.maxX + 3 && z > r.minZ - 11 && z < r.minZ + 4) out.push(r);
    }
    return out;
  }

  railsNear(x: number, z: number): Rail[] {
    const out: Rail[] = [];
    for (const sec of this.sections) {
      if (z < sec.s0 - 5 || z > sec.reach + 5) continue;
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
