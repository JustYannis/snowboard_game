// Die Strecke: Grundhang mit Kurven und Gefälle durch vier Zonen (zones.ts), darauf zufällig verstreute Elemente.
// Alles hängt am Seed des Tages: alle Spieler fahren dieselbe Strecke, morgen ist sie neu gemischt.
import * as THREE from 'three';
import { rng } from '../util/noise';
import { G } from '../config';
import { Deck, Feature, Kicker, KickerSize, Pipe, PIPE_LAST_AIR, Rollers, SurfTag, smooth } from './features';
import { LANE, RUNOUT, STADIUM_LEN, Zone, ZoneSpan, zoneMix, zoneSpans } from './zones';
import { decorate } from './decor';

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
  /** Form (für die Pose des Fahrers und das Modell) und Zone, in der sie steht (Look) */
  shape: string;
  zone: Zone;
}

/** Ein Modell in der Landschaft (nur Bild; was hart ist, steht zusätzlich in hits oder solids) */
export interface Prop { m: string; x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; tint: number }
/** runder Klotz zum Dagegenfahren (Baumstamm, Fels, Laterne), h = Höhe über dem Boden */
export interface Hit { x: number; z: number; r: number; h: number }
/** Haus mit senkrechten Wänden: um die Hochachse gedrehtes Rechteck, h = Höhe über dem Boden */
export interface Solid { x: number; z: number; hx: number; hz: number; cos: number; sin: number; r: number; top: number; /** befahrbares Dach (Element-Höhe): nur seitlich hart */ roof?: boolean }
export interface Sign { x: number; z: number; label: string; kind: ModuleKind }
/** Schneeflocke zum Einsammeln (Welt-Koordinaten) */
export interface Flake { x: number; y: number; z: number; got: boolean }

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
  props: Prop[];
  hits: Hit[];
  solids: Solid[];
  zone: Zone;
  signs: Sign[];
  flakes: Flake[];
  /** größtes s, bis zu dem Elemente dieses Stücks reichen */
  reach: number;
}

/** Belegte Fläche (u, s) inklusive Anlauf vor und Auslauf hinter einem Element. */
interface Rect { u0: number; u1: number; s0: number; s1: number }

const BLOCK = 50; // Länge eines Strecken-Stücks
const START_FREE = 34; // bis hier nur Anfahrt
const APPROACH: Record<KickerSize, number> = { MINI: 8, S: 11, M: 15, L: 19, XL: 26, XXL: 32 };

type ObKind = 'kS' | 'kM' | 'kL' | 'gap' | 'xl' | 'xxl' | 'rail' | 'kickbox' | 'pipe' | 'rollers' | 'line' | 'combo' | 'house' | 'cat';
interface Planned { kind: ObKind; u: number; s: number }

export class Course {
  seed: number;
  spans: ZoneSpan[];
  /** Beginn des Stadions */
  stadium: number;
  /** Seite der Stadion-Pipe (+1 / -1) */
  pipeSide: number;
  private plan: Planned[] = [];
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

  /** Ziellinie dieses Laufs (Upgrade "Longer runs" verschiebt sie nach hinten) */
  finish: number;

  constructor(seed: number, finish = FINISH_S) {
    this.seed = seed;
    this.finish = finish;
    this.rand = rng(seed);
    this.ph = Array.from({ length: 8 }, () => this.rand() * TAU);
    this.spans = zoneSpans(finish);
    this.stadium = finish - STADIUM_LEN;
    this.pipeSide = this.rand() < 0.5 ? -1 : 1;
    // Übergang Start → Hang über das Gefälle (nicht über die Höhe) mischen, sonst entsteht ein steiler Buckel
    const n = Math.round(BLEND / BLEND_H);
    this.blendTab = new Float64Array(n + 1);
    for (let i = 1; i <= n; i++) {
      const a = (i - 1) * BLEND_H, b = i * BLEND_H;
      this.blendTab[i] = this.blendTab[i - 1] + (BLEND_H / 6) * (this.blendF(a) + 4 * this.blendF((a + b) / 2) + this.blendF(b));
    }
    this.endY = this.hillY(finish);
    this.endG = this.grad(finish);
    this.planStadium();
  }

  // ---------------------------------------------------------------- Zonen

  private mixTmp: Record<Zone, number> = { summit: 1, forest: 0, village: 0, stadium: 0 };
  private mixS = NaN;
  /** Anteile der Zonen für die Form des Geländes (Übergang 60 m) */
  zones(s: number) {
    if (s !== this.mixS) {
      this.mixS = s;
      zoneMix(this.spans, s, 60, this.mixTmp);
    }
    return this.mixTmp;
  }
  zoneAt(s: number): Zone {
    for (const z of this.spans) if (s < z.s1) return z.zone;
    return 'stadium';
  }
  /** halbe befahrbare Breite bei s */
  lane(s: number) {
    const m = this.zones(s);
    return m.summit * LANE.summit + m.forest * LANE.forest + m.village * LANE.village + m.stadium * LANE.stadium;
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

  private endY = 0;
  private endG = 0;
  /** Höhe der Pistenmitte; hinter dem Ziel läuft der Hang im Stadion flach aus */
  baseY(s: number) {
    if (s <= this.finish) return this.hillY(s);
    const L = 44, t = s - this.finish, g1 = 0.02, k = Math.min(t, L);
    return this.endY - (this.endG * k - ((this.endG - g1) * k * k) / (2 * L)) - Math.max(0, t - L) * g1;
  }

  private hillY(s: number) {
    if (s <= 0) {
      let y = -HUB * s;
      // hinter dem Start ein verschneiter Rücken mit Kuppe
      const d = -HUB_LEN - s;
      if (d > 0) y += d < 5 ? d * d * 0.25 : 6.25 + (d - 5) * 0.4 - Math.max(0, d - 26) ** 2 * 0.012;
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

  /** Rand der Piste: am Gipfel ein Grat, der dahinter abfällt, im Wald ein Tal, im Dorf flache Terrassen, im Stadion Ränge */
  berm(u: number, s: number) {
    const a = Math.abs(u) - HALF_W;
    if (a <= -12) return 0;
    const m = this.zones(s);
    let h = 0;
    if (a > 0) {
      const base = a * a * 0.014;
      if (m.summit > 0) h += m.summit * (a < 13 ? base : 2.366 + (a - 13) * 0.364 - (a - 13) ** 2 * 0.021);
      if (m.forest > 0) h += m.forest * (a < 13 ? base : 2.366 + (a - 13) * 0.34 + (a > 34 ? (a - 34) * 0.16 : 0));
      if (m.village > 0) h += m.village * (a < 10 ? base * 0.6 : 0.84 + (a - 10) * 0.168 + (a > 38 ? (a - 38) * 0.3 : 0));
    }
    // Stadion: ab der Bande sanft hoch zu den Tribünen
    if (m.stadium > 0) h += m.stadium * (a < 0 ? 0 : a < 6 ? a * a * 0.03 : 1.08 + (a - 6) * 0.36);
    return h;
  }

  und(x: number, s: number) {
    if (s < -HUB_LEN) {
      const d = Math.min(1, (-HUB_LEN - s) / 16);
      return d * (1.7 * Math.sin(0.052 * x + 1) + 1.0 * Math.sin(0.13 * x + 0.1 * s));
    }
    const k = smooth(10, 70, s) * (1 - smooth(this.finish - 14, this.finish + 4, s));
    if (k <= 0) return 0;
    const [, , , , q1, q2, q3] = this.ph;
    return k * (0.32 * Math.sin(0.083 * x + 0.051 * s + q1) * Math.sin(0.061 * s + q2) + 0.2 * Math.sin(0.12 * s - 0.045 * x + q3));
  }

  /** Höhe ohne Park-Elemente (für das Gelände-Mesh). */
  groundBase(x: number, z: number) {
    const u = x - this.cx(z);
    return this.baseY(z) + this.berm(u, z) + this.und(x, z);
  }

  /** Volle Höhe mit Elementen (für Physik und Element-Meshes). */
  ground(x: number, z: number) {
    const u = x - this.cx(z);
    let h = this.baseY(z) + this.berm(u, z) + this.und(x, z);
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

  /** Stadion-Elemente werden fest geplant; alles andere muss davor enden */
  private inPlan = false;

  private free(rc: Rect) {
    const ln = this.inPlan ? LANE.stadium : Math.min(this.lane(rc.s0), this.lane(rc.s1)) - 1;
    if (rc.u0 < -ln || rc.u1 > ln) return false;
    // vor dem Ziel freie Bahn, vor dem Stadion-Tor auch
    if (rc.s1 > (this.inPlan ? this.finish - 14 : this.stadium - 8)) return false;
    for (const o of this.occ) if (rc.u0 < o.u1 && rc.u1 > o.u0 && rc.s0 < o.s1 && rc.s1 > o.s0) return false;
    return true;
  }

  /**
   * Finale: eine Halfpipe auf der einen Seite, daneben eine Slopestyle-Linie über die Pistenraupe, danach die
   * große Schlussschanze (XXL) in der Mitte und zwei kleinere daneben. So endet jeder Lauf groß, egal wo man fährt.
   */
  private planStadium() {
    const S = this.stadium, p = this.pipeSide, r = rng((this.seed ^ 0x57ad1a) >>> 0);
    const add = (kind: ObKind, u: number, s: number) => this.plan.push({ kind, u, s });
    const o = -p, big = (): ObKind => (r() < 0.5 ? 'kL' : 'cat');
    add('pipe', p * 24, S + 13);
    add('rail', o * (7 + r() * 3), S + 5);
    add('rail', o * (30 + r() * 5), S + 12 + r() * 2);
    add('rail', o * (31 + r() * 5), S + 44);
    add('cat', o * 11, S + 54);
    add('kM', o * 35, S + 86);
    add('rail', p * (29 + r() * 5), S + 128);
    add('xxl', 0, S + 143);
    add(big(), o * 29, S + 150);
    add(big(), p * 29, S + 170);
    add('rail', o * (27 + r() * 5), S + 214);
    this.plan.sort((a, b) => a.s - b.s);
  }

  /** Gewichte der Elemente je Zone; d = Schwierigkeit 0..1 (wächst mit der Strecke) */
  private mixOf(z: Zone, d: number, pipeOk: boolean, xxlOk: boolean): [ObKind, number][] {
    const pipe = pipeOk ? 4 + d * 2 : 0;
    if (z === 'summit') return [['kS', 6], ['kM', 11], ['kL', 10], ['gap', 6], ['xl', 4], ['xxl', xxlOk ? 2.5 : 0], ['rail', 11], ['kickbox', 4], ['pipe', pipe], ['rollers', 4], ['line', 5], ['combo', 4]];
    if (z === 'forest') return [['kS', 6], ['kM', 11], ['kL', 7], ['gap', 8], ['xl', 1.5], ['rail', 19], ['kickbox', 5], ['pipe', pipe], ['rollers', 3], ['line', 5], ['combo', 6]];
    if (z === 'village') return [['house', 22], ['kS', 4], ['kM', 7], ['kL', 4], ['rail', 19], ['kickbox', 5], ['line', 4], ['combo', 6], ['pipe', pipe * 0.6]];
    return [['rail', 1]];
  }

  /**
   * Ein Stück mit zufällig verstreuten Elementen: jeder Typ der Zone kann überall stehen, nebeneinander und
   * hintereinander gemischt. Vor jedem Element bleibt die Anfahrt frei, dahinter der Auslauf.
   */
  private makeSection(s0: number): Section {
    const id = this.nextId++;
    // eigener Zufall je Stück: ein anderes Ende (Lauflänge) ändert die Strecke davor nicht
    const r = (this.rand = rng((Math.imul(this.seed, 31) + Math.imul(id + 1, 0x9e3779b1)) >>> 0));
    const zone = this.zoneAt(s0 + BLOCK / 2);
    const sec: Section = { id, s0, s1: s0 + BLOCK, zone, features: [], over: [], rails: [], props: [], hits: [], solids: [], signs: [], flakes: [], reach: s0 + BLOCK };
    // ragen ältere Elemente hier herein?
    this.live = this.live.filter((f) => f.s1 > s0);
    for (const f of this.live) sec.over.push(f);
    this.occ = this.occ.filter((o) => o.s1 > s0 - 10);

    const dist = Math.max(0, s0 - START_FREE);
    const d = Math.min(1, dist / 920); // Schwierigkeit wächst mit der Strecke
    this.inPlan = true;
    for (const p of this.plan) if (p.s >= s0 && p.s < sec.s1) this.place(sec, p.kind, p.u, p.s);
    this.inPlan = false;
    if (id === 0) {
      // Einstieg: ein mittlerer Kicker fast in der Mitte und eine Box daneben
      this.place(sec, 'kM', (r() - 0.5) * 10, START_FREE + 15);
      this.place(sec, 'rail', 14 + r() * 8, START_FREE + 6);
      this.place(sec, 'kS', -18 - r() * 8, START_FREE + 12);
    }
    if (s0 < this.stadium) {
      const w = this.lane(s0 + BLOCK / 2);
      // Halfpipe und XXL zuerst versuchen, sonst finden die großen Brocken nie Platz
      if (zone !== 'village' && s0 - this.lastPipe > 300 && s0 > 150 && r() < 0.6) for (let i = 0; i < 4; i++) if (this.place(sec, 'pipe', (r() * 2 - 1) * (w - 22), s0 + r() * BLOCK * 0.6)) break;
      // im Dorf zuerst ein Haus, über das man springt: davon lebt die Zone
      if (zone === 'village') for (let i = 0; i < 6; i++) if (this.place(sec, 'house', (r() * 2 - 1) * (w - 9), s0 + r() * BLOCK)) break;
      const tries = Math.round((30 + Math.floor(d * 8)) * (w / HALF_W));
      for (let i = 0; i < tries; i++) {
        const s = s0 + r() * BLOCK, u = (r() * 2 - 1) * (this.lane(s) - 4);
        const kind = this.pick<ObKind>(this.mixOf(this.zoneAt(s), d, s0 - this.lastPipe > 300 && s0 > 100, s0 > 120 && s0 - this.lastXXL > 380));
        if (s < START_FREE) continue;
        this.place(sec, kind, u, s);
      }
    }

    // Flocken-Linien im freien Gelände: eine Schlangenlinie lädt zum Carven ein
    const lines = s0 > this.stadium ? 0 : 1 + (r() < 0.85 ? 1 : 0);
    for (let i = 0; i < lines; i++) {
      for (let tr = 0; tr < 8; tr++) {
        const n = 6, step = 3.4, amp = 2 + r() * 3, ph = r() * TAU;
        const s = s0 + r() * BLOCK, u = (r() * 2 - 1) * (this.lane(s) - 8);
        const rc = { u0: u - amp - 1.5, u1: u + amp + 1.5, s0: s - 3, s1: s + n * step + 3 };
        if (s < START_FREE + 12 || !this.free(rc)) continue;
        for (let k = 0; k < n; k++) {
          const ss = s + k * step, x = this.cx(ss) + u + amp * Math.sin(ph + k * 0.95);
          sec.flakes.push({ x, y: this.groundBase(x, ss) + 0.95, z: ss, got: false });
        }
        this.occ.push(rc);
        break;
      }
    }

    for (const f of sec.features) {
      sec.reach = Math.max(sec.reach, f.s1);
      if (f.s1 > sec.s1) this.live.push(f);
    }
    for (const rl of sec.rails) sec.reach = Math.max(sec.reach, rl.maxZ);

    // Landschaft: Bäume, Felsen, Häuser, Tribünen (eigener Zufall, damit neue Deko nie die Strecke verschiebt)
    decorate(this, sec, rng((Math.imul(this.seed, 17) + Math.imul(id + 1, 0x51ed270b)) >>> 0), (u0, u1, a, b) => this.clear(u0, u1, a, b));
    return sec;
  }

  /** Fläche frei von Elementen (samt Anlauf und Auslauf)? Für harte Deko auf der Piste. Belegt sie auch gleich. */
  private clear(u0: number, u1: number, a: number, b: number) {
    const rc = { u0, u1, s0: a, s1: b };
    for (const o of this.occ) if (u0 < o.u1 && u1 > o.u0 && a < o.s1 && b > o.s0) return false;
    this.occ.push(rc);
    return true;
  }

  /** Versucht ein Element an (u, s) zu setzen (s = Beginn des Elements). */
  private place(sec: Section, kind: ObKind, u: number, s: number): boolean {
    const r = this.rand;
    const PAD = 2.5;
    const zone = this.zoneAt(s);
    const box = (u0: number, u1: number, a: number, b: number): Rect => ({ u0: u0 - PAD, u1: u1 + PAD, s0: a, s1: b });
    const kicker = (size: KickerSize, uu: number, ss: number, gap = false) => {
      const k = new Kicker(uu, ss, size, this.slopeOver(ss, ss + 30), gap);
      k.zone = zone;
      return k;
    };
    /** was in der Lücke eines Gap-Kickers steht */
    const filler = (k: Kicker, force?: Deck['kind']) => {
      const kindOf: Record<Zone, Deck['kind']> = { summit: 'rocks', forest: 'logs', village: 'house', stadium: 'cat' };
      k.setDeck(force ?? kindOf[zone], Math.floor(r() * 1e6));
    };

    if (kind === 'kS' || kind === 'kM' || kind === 'kL' || kind === 'gap' || kind === 'xl' || kind === 'xxl' || kind === 'house' || kind === 'cat') {
      const q = r();
      const size: KickerSize = kind === 'kS' ? 'S' : kind === 'kM' ? 'M' : kind === 'kL' || kind === 'cat' ? 'L' : kind === 'gap' ? (q < 0.5 ? 'M' : 'L') : kind === 'house' ? (q < 0.42 ? 'M' : q < 0.86 ? 'L' : 'XL') : kind === 'xl' ? 'XL' : 'XXL';
      const gap = kind === 'gap' || kind === 'house' || kind === 'cat' || (kind === 'xl' && r() < 0.35);
      const k = kicker(size, u, s, gap);
      if (gap) filler(k);
      const rc = box(k.u0, k.u1, s - (this.inPlan ? Math.min(20, APPROACH[size]) : APPROACH[size]), k.s1 + 6);
      if (!this.free(rc)) return false;
      this.occ.push(rc);
      sec.features.push(k);
      this.flakesKicker(sec, k);
      if (size === 'XXL') this.lastXXL = s;
      if (size === 'XL' || size === 'XXL' || gap) {
        const label = size === 'XXL' ? 'XXL' : k.deck?.kind === 'house' ? 'ROOF GAP' : size === 'XL' ? (gap ? 'BIG GAP' : 'BIG AIR') : 'GAP';
        // Schild neben der Anfahrt, nicht darüber: sonst fährt die Kamera durch
        const sz = s - APPROACH[size] * 0.7, su = u > 0 ? k.u0 - 2.2 : k.u1 + 2.2;
        sec.signs.push({ x: this.cx(sz) + su, z: sz, label, kind: 'bigair' });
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
        if (k.gap) filler(k);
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
      let rk = this.railKind();
      if (this.inPlan && rk === 'long') rk = 'rail';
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
      const len = this.inPlan ? 100 : 95 + r() * 55;
      const p = new Pipe(u, s, len);
      p.zone = zone;
      const rc = box(p.u0, p.u1, s - 12, p.s1 + 6);
      if (this.inPlan) rc.u0 += PAD, (rc.u1 -= PAD);
      if (!this.free(rc)) return false;
      this.occ.push(rc);
      sec.features.push(p);
      if (!this.inPlan) sec.signs.push({ x: this.cx(s - 6) + (u > 0 ? p.u0 - 2.2 : p.u1 + 2.2), z: s - 6, label: 'HALFPIPE', kind: 'pipe' });
      // über den Kanten, abwechselnd links und rechts: wer hoch genug airt, sammelt sie
      let side = r() < 0.5 ? -1 : 1;
      for (let ss = s + 12; ss < p.s1 - PIPE_LAST_AIR + 6; ss += 9) {
        const x = this.cx(ss) + u + side * (p.fw / 2 + p.dTop - 0.4);
        sec.flakes.push({ x, y: this.groundBase(x, ss) + p.Hc + 1.3, z: ss, got: false });
        side = -side;
      }
      this.lastPipe = s;
      return true;
    }
    if (kind === 'rollers') {
      const f = new Rollers(u, s, 24 + r() * 22, r);
      f.zone = zone;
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
      kind: isBox ? 'box' : 'rail', name, pts, segs, total, width: isBox ? 0.55 : 0.09, shape: kind, zone: this.zoneAt(s),
      minX: Math.min(...xs) - 2, maxX: Math.max(...xs) + 2, minZ: Math.min(...zs) - 2, maxZ: Math.max(...zs) + 2,
    };
  }

  /** Äußerste seitliche Lage: weiter kommt niemand (im Stadion steht dort die Bande) */
  wall(s: number) {
    const m = this.zones(s);
    return (HALF_W + 13) * (1 - m.stadium) + (HALF_W - 2.6) * m.stadium;
  }

  /**
   * Hartes in der Nähe von (x, z) auf Höhe y: schreibt Richtung und Tiefe des Herausschiebens nach out.
   * 'post' = Baum, Fels, Laterne (voller Aufprall), 'wall' = Haus, Tribüne (daran rutscht man entlang).
   */
  collide(x: number, z: number, y: number, out: { nx: number; nz: number; d: number }): 'post' | 'wall' | null {
    const R = 0.35;
    const u = x - this.cx(z);
    const i = this.sections.indexOf(this.sectionAt(z)!);
    if (i < 0) return null;
    const cur = this.sections[i];
    for (const list of [cur.features, cur.over]) {
      for (const f of list) {
        const k = f as Kicker, dk = f.kind === 'kicker' ? k.deck : null;
        if (!dk) continue;
        const t = z - k.s0, du = u - k.uc;
        if (t < dk.a0 - R || t > dk.a1 + R || Math.abs(du) > dk.hw + R) continue;
        const top = k.deckH(Math.min(Math.abs(du), dk.hw), Math.max(dk.a0, Math.min(dk.a1, t)));
        if (y > this.groundBase(x, z) + top - 0.75) continue;
        const ds = dk.hw + R - Math.abs(du), db = t - (dk.a0 - R), df = dk.a1 + R - t;
        if (ds <= db && ds <= df) (out.nx = Math.sign(du) || 1), (out.nz = 0), (out.d = ds);
        else (out.nx = 0), (out.nz = db < df ? -1 : 1), (out.d = Math.min(db, df));
        return 'wall';
      }
    }
    for (let j = Math.max(0, i - 1); j <= Math.min(this.sections.length - 1, i + 1); j++) {
      const sec = this.sections[j];
      for (const h of sec.hits) {
        const dx = x - h.x, dz = z - h.z, r = h.r + R;
        if (Math.abs(dx) > r || Math.abs(dz) > r) continue;
        const d = Math.hypot(dx, dz);
        if (d >= r || y > this.groundBase(h.x, h.z) + h.h) continue;
        out.nx = dx / (d || 1);
        out.nz = dz / (d || 1);
        out.d = r - d;
        return 'post';
      }
      for (const b of sec.solids) {
        const dx = x - b.x, dz = z - b.z;
        if (Math.abs(dx) > b.r || Math.abs(dz) > b.r || y > b.top) continue;
        const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
        const px = b.hx + R - Math.abs(lx), pz = b.hz + R - Math.abs(lz);
        if (px <= 0 || pz <= 0) continue;
        const ax = px < pz ? Math.sign(lx) || 1 : 0, az = px < pz ? 0 : Math.sign(lz) || 1;
        out.nx = ax * b.cos + az * b.sin;
        out.nz = -ax * b.sin + az * b.cos;
        out.d = Math.min(px, pz);
        return 'wall';
      }
    }
    return null;
  }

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
