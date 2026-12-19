// Park-Elemente als Höhenprofile. Jedes Element liefert seine Höhe über dem Grundhang,
// eine Markierung für die Physik (Rampe, Coping ...) und Stützstellen für das Mesh.
// Koordinaten: u = seitlich zur Pistenmitte, s = Strecke hangabwärts (= Welt-z).
import { G } from '../config';

export interface SurfTag {
  kind: 'ramp' | 'coping' | 'pipe' | 'land';
  /** Zielgeschwindigkeit an der Kante (Rampe) */
  design?: number;
  /** große Schanze: Taste lohnt sich */
  big?: boolean;
  /** Kicker-Größe */
  size?: KickerSize;
  /** Coping: Seite nach außen (+1 rechts, -1 links) */
  out?: number;
  /** Rampe: Strecke s des Sweet Spots in der Landung */
  landS?: number;
  /** Halfpipe: Mitte (u) */
  pc?: number;
  /** Halfpipe: Wandhöhe 0..1 (Ein-/Auslauf flacher) */
  pf?: number;
  /** Quarterpipe (nur eine Wand) */
  q?: boolean;
  /** Rampe der Final-Schanze: Tempo an der Kante fest auf den Sollwert (fair für alle) */
  fin?: boolean;
}

export interface Feature {
  kind: 'kicker' | 'pipe' | 'rollers';
  u0: number;
  u1: number;
  s0: number;
  s1: number;
  h(u: number, s: number): number;
  tag(u: number, s: number): SurfTag | null;
  uSamples(): number[];
  /** optional: Stützstellen quer je Zeile (gleich viele wie uSamples) */
  rowU?(s: number): number[];
  sSamples(): number[];
  color(u: number, s: number): number;
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const range = (a: number, b: number, step: number) => {
  const out: number[] = [];
  const n = Math.max(1, Math.ceil((b - a) / step));
  for (let i = 0; i <= n; i++) out.push(a + ((b - a) * i) / n);
  return out;
};
const uniq = (arr: number[]) => {
  const s = [...arr].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of s) if (!out.length || v - out[out.length - 1] > 0.02) out.push(v);
  return out;
};

export const SNOW = 0xf3f7fc, SNOW_D = 0xdde7f2, SNOW_DD = 0xc9d7e8;
export const DYE_BLUE = 0x2f6bff, DYE_ORANGE = 0xff7a2f, DYE_LIGHT = 0x8cc8ff;

// ---------------------------------------------------------------- Kicker

export type KickerSize = 'MINI' | 'S' | 'M' | 'L' | 'XL' | 'XXL';
const KSPEC: Record<KickerSize, { H: number; a: number; v: number; w: number }> = {
  MINI: { H: 0.8, a: 21, v: 15, w: 3.2 },
  S: { H: 1.3, a: 25, v: 17, w: 5.5 },
  M: { H: 2.1, a: 29, v: 19, w: 6.5 },
  L: { H: 3.2, a: 32, v: 21, w: 7.5 },
  XL: { H: 5.0, a: 34, v: 23.5, w: 9 },
  XXL: { H: 7.0, a: 35, v: 26, w: 10.5 },
};
/** Breite der seitlichen Böschung bei Höhe p (weich, ohne Knick am Fuß) */
const sideOf = (p: number) => 0.8 + 0.9 * p;
const SIDE_N = 6;

export class Kicker implements Feature {
  kind = 'kicker' as const;
  u0: number; u1: number; s1: number;
  H: number; Lr: number; dz = 0.3; Ht: number; Lt = 0; Lk = 2.5; m = 0.38; Ll = 0; Lrun = 6;
  /** Gap: Rückseite des Kickers und Vorderwand der Landung */
  Lb = 0; Lf = 0;
  w: number; wl: number; design: number; airTime = 0; landAt = 0;
  big: boolean;
  /** nur Rampe, keine Landung (vor einer Box) */
  mini = false;
  /** Schanze des Big-Air-Finales am Ende des Laufs */
  finale = false;
  private nTop: number;

  constructor(public uc: number, public s0: number, public size: KickerSize, grad: number, public gap = false, wide = 0) {
    const k = KSPEC[size];
    this.big = size === 'XL' || size === 'XXL';
    this.H = k.H;
    const a = (k.a * Math.PI) / 180;
    this.Lr = (2 * k.H) / Math.tan(a);
    this.Ht = k.H * (gap ? 0.78 : 0.84);
    // Stufe von der Kante zum Tisch nicht zu steil: wer seitlich an der Kante vorbeifährt, soll nicht hängen bleiben
    this.dz = Math.max(0.3, (k.H - this.Ht) * 1.3);
    // wide: breiter als normal (Finale), sonst gleiche Form
    this.w = k.w + wide;
    this.wl = this.w + (size === 'XXL' ? 5 : 4);
    this.design = k.v;
    if (gap || size === 'MINI') {
      this.dz = 0;
      this.Lb = 0.55 * k.H + 0.6;
      this.Lf = 0.5 * this.Ht + 0.8;
    }
    if (size === 'MINI') {
      this.mini = true;
      this.Lb = 2.2;
      this.wl = this.w;
      this.s1 = s0 + this.Lr + this.Lb;
      const half = this.w / 2 + sideOf(this.H) + 0.2;
      this.u0 = uc - half;
      this.u1 = uc + half;
      this.nTop = 3;
      return;
    }
    // Flugbahn im Hang-System: so lang machen, dass man bei Zielgeschwindigkeit mitten in der Landung aufkommt
    const gam = Math.atan(grad);
    const gn = G * Math.cos(gam), gt = G * Math.sin(gam);
    const vt = k.v * Math.cos(a), vn = k.v * Math.sin(a);
    let dist = 0;
    for (let it = 0; it < 2; it++) {
      const top = this.Ht - (this.m * this.Lk) / 2;
      const bot = (this.m * this.Lrun) / 2;
      const nL = bot + 0.55 * (top - bot);
      const tau = (vn + Math.sqrt(vn * vn + 2 * gn * (k.H - nL))) / gn;
      dist = vt * tau + 0.5 * gt * tau * tau;
      const slope = (vn - gn * tau) / (vt + gt * tau);
      this.m = clamp(-slope * 0.85, 0.26, 0.5);
      this.airTime = tau;
    }
    const top = this.Ht - (this.m * this.Lk) / 2;
    const bot = (this.m * this.Lrun) / 2;
    const nL = bot + 0.55 * (top - bot);
    this.Ll = (top - bot) / this.m;
    const minDeck = gap ? this.Lb + this.Lf + 2.5 : 1.5;
    this.Lt = Math.max(minDeck, dist - this.dz - this.Lk - (top - nL) / this.m);
    this.landAt = this.Lr + this.dz + this.Lt + this.Lk + (top - nL) / this.m;
    const total = this.Lr + this.dz + this.Lt + this.Lk + this.Ll + this.Lrun;
    this.s1 = s0 + total;
    const half = Math.max(this.w / 2 + sideOf(this.H), this.wl / 2 + sideOf(this.Ht)) + 0.2;
    this.u0 = uc - half;
    this.u1 = uc + half;
    this.nTop = Math.max(4, Math.ceil(this.wl / 1.15));
  }

  get lipS() {
    return this.s0 + this.Lr;
  }

  /** Strecke s, an der die Landung beginnt (Knuckle) */
  get knuckleS() {
    return this.s0 + this.Lr + this.dz + this.Lt;
  }

  profile(t: number): number {
    if (t <= 0) return 0;
    if (t < this.Lr) return this.H * (t / this.Lr) ** 2;
    t -= this.Lr;
    if (this.mini) return t < this.Lb ? this.H * (1 - smooth(0, this.Lb, t)) : 0;
    if (t < this.dz) return this.H + (this.Ht - this.H) * (t / this.dz);
    t -= this.dz;
    if (t < this.Lt) {
      if (!this.gap) return this.Ht;
      if (t < this.Lb) return this.H * (1 - smooth(0, this.Lb, t));
      if (t > this.Lt - this.Lf) return this.Ht * smooth(this.Lt - this.Lf, this.Lt, t);
      return 0;
    }
    t -= this.Lt;
    if (t < this.Lk) return this.Ht - (this.m * t * t) / (2 * this.Lk);
    t -= this.Lk;
    const top = this.Ht - (this.m * this.Lk) / 2;
    if (t < this.Ll) return top - this.m * t;
    t -= this.Ll;
    if (t < this.Lrun) return (this.m * (this.Lrun - t) ** 2) / (2 * this.Lrun);
    return 0;
  }

  /** halbe Breite der Oberfläche: Kicker schmal, Landung breiter */
  private hw(t: number) {
    // der Tisch wird erst ab der Kante und über seine ganze Länge breiter: seitlich keine Wand
    const k = smooth(0, Math.max(5, this.dz + this.Lt), t - this.Lr);
    return this.w / 2 + (this.wl - this.w) * 0.5 * k;
  }

  h(u: number, s: number) {
    const t = s - this.s0;
    const p = this.profile(t);
    if (p <= 0) return 0;
    const hw = this.hw(t);
    const du = Math.abs(u - this.uc);
    if (du <= hw) return p;
    const side = sideOf(p);
    return p * smooth(hw + side, hw, du);
  }

  tag(u: number, s: number): SurfTag | null {
    const t = s - this.s0;
    const du = Math.abs(u - this.uc);
    if (t > 0 && t < this.Lr && du < this.w / 2 + 0.4) return { kind: 'ramp', design: this.design, big: this.big, size: this.size, landS: this.mini ? undefined : this.s0 + this.landAt, fin: this.finale || undefined };
    if (this.mini) return null;
    if (t > this.Lr + this.dz + this.Lt && t < this.s1 - this.s0 && du < this.wl / 2) return { kind: 'land' };
    return null;
  }

  uSamples() {
    return this.rowU(this.s0 + this.Lr);
  }

  /** Stützstellen quer, pro Zeile an die Kanten angepasst (gleich viele in jeder Zeile) */
  rowU(s: number) {
    const t = s - this.s0;
    const hw = this.hw(t);
    const side = sideOf(Math.max(0, this.profile(t)));
    const out: number[] = [];
    for (let i = SIDE_N; i >= 1; i--) out.push(this.uc - hw - (side * i) / SIDE_N);
    for (let i = 0; i <= this.nTop; i++) out.push(this.uc - hw + (2 * hw * i) / this.nTop);
    for (let i = 1; i <= SIDE_N; i++) out.push(this.uc + hw + (side * i) / SIDE_N);
    return out;
  }

  sSamples() {
    const s0 = this.s0, lip = s0 + this.Lr;
    if (this.mini) return uniq([...range(s0, lip - 0.4, 0.4), lip - 0.3, lip - 0.02, lip, ...range(lip, this.s1, 0.25)]);
    const tab = lip + this.dz, kn = tab + this.Lt, ld = kn + this.Lk, run = ld + this.Ll;
    const deck = this.gap
      ? [...range(tab, tab + this.Lb, 0.35), ...range(tab + this.Lb, kn - this.Lf, 3), ...range(kn - this.Lf, kn, 0.3)]
      : [...range(tab, tab + 5, 1), ...range(tab + 5, kn, 2.5)];
    return uniq([
      ...range(s0, lip - 0.55, 0.55), lip - 0.5, lip - 0.02, lip, ...range(lip, tab, 0.35), tab,
      ...deck, kn + 0.4,
      ...range(kn, ld, 0.5),
      ...range(ld, run, 1.2), s0 + this.landAt - 0.25, s0 + this.landAt + 0.25,
      ...range(run, this.s1, 1),
    ]);
  }

  color(u: number, s: number) {
    const t = s - this.s0;
    const du = Math.abs(u - this.uc);
    const hw = this.hw(t);
    if (du > hw + 0.05) return SNOW_D;
    if (t > this.Lr - 0.5 && t <= this.Lr + 0.01) return DYE_BLUE;
    const kn = this.Lr + this.dz + this.Lt;
    if ((this.gap || this.mini) && t > this.Lr && t < kn - 0.05) return SNOW_DD;
    if (t > kn && t < kn + 0.4) return DYE_ORANGE;
    if (Math.abs(t - this.landAt) < 0.25) return DYE_LIGHT;
    return SNOW;
  }
}

// ---------------------------------------------------------------- Halfpipe

export const PIPE_DIM = { fw: 11, R: 5.6, th: (80 * Math.PI) / 180 };

export class Pipe implements Feature {
  kind = 'pipe' as const;
  u0: number; u1: number; s1: number;
  fw = PIPE_DIM.fw; R = PIPE_DIM.R; th = PIPE_DIM.th; deck = 2.6; outer = 6.5;
  dTop: number; Hc: number; half: number;
  design = 15;

  constructor(public uc: number, public s0: number, public len: number) {
    this.dTop = this.R * Math.sin(this.th);
    this.Hc = this.R * (1 - Math.cos(this.th));
    this.half = this.fw / 2 + this.dTop + this.deck + this.outer;
    this.u0 = uc - this.half;
    this.u1 = uc + this.half;
    this.s1 = s0 + len;
  }

  static width() {
    const R = 5.6, th = (80 * Math.PI) / 180;
    return 2 * (11 / 2 + R * Math.sin(th) + 2.6 + 6.5);
  }

  cross(d: number) {
    if (d <= 0) return 0;
    const { R, dTop, Hc, deck, outer } = this;
    if (d < dTop) return R - Math.sqrt(R * R - d * d);
    if (d < dTop + deck) return Hc;
    const o = d - dTop - deck;
    if (o < outer) return Hc * (1 - smooth(0, outer, o));
    return 0;
  }

  fade(t: number) {
    return smooth(0, 16, t) * smooth(this.len, this.len - 16, t);
  }

  h(u: number, s: number) {
    const f = this.fade(s - this.s0);
    if (f <= 0) return 0;
    return this.cross(Math.abs(u - this.uc) - this.fw / 2) * f;
  }

  tag(u: number, s: number): SurfTag | null {
    const t = s - this.s0;
    if (t < 0 || t > this.len) return null;
    const d = Math.abs(u - this.uc) - this.fw / 2;
    const f = this.fade(t);
    if (f > 0.8 && d > this.dTop - 0.7 && d <= this.dTop + 0.08) return { kind: 'coping', out: Math.sign(u - this.uc), design: this.design, pc: this.uc, pf: f };
    if (d < this.dTop) return { kind: 'pipe', design: this.design, pc: this.uc, pf: f };
    return null;
  }

  uSamples() {
    const { uc, fw, R, th, dTop, deck, outer } = this;
    const ds: number[] = [0];
    for (let i = 1; i <= 16; i++) ds.push(R * Math.sin((th * i) / 16));
    ds.push(dTop - 0.35);
    ds.push(dTop + 0.02, dTop + deck, dTop + deck + outer * 0.35, dTop + deck + outer * 0.7, dTop + deck + outer);
    const pts: number[] = [...range(uc - fw / 2, uc + fw / 2, 2.2)];
    for (const d of ds) pts.push(uc - fw / 2 - d, uc + fw / 2 + d);
    return uniq(pts);
  }

  sSamples() {
    return uniq([...range(this.s0, this.s0 + 16, 1), ...range(this.s0 + 16, this.s1 - 16, 2), ...range(this.s1 - 16, this.s1, 1)]);
  }

  color(u: number, s: number) {
    const d = Math.abs(u - this.uc) - this.fw / 2;
    if (d > this.dTop - 0.4 && d < this.dTop + 0.03) return DYE_BLUE;
    if (d > this.dTop + this.deck) return SNOW_D;
    if (d <= 0) {
      // Bodenmarkierung alle 20 m
      const t = s - this.s0;
      if (t % 20 < 0.6 && Math.abs(u - this.uc) < 1.2) return DYE_LIGHT;
    }
    return SNOW;
  }
}

/** Quarterpipe: nur eine Wand der Halfpipe (side +1 rechts, -1 links), die andere Seite bleibt offen. */
export class QuarterPipe extends Pipe {
  quarter = true;
  constructor(uc: number, s0: number, len: number, public side: 1 | -1) {
    super(uc, s0, len);
    // offene Seite: nur der Boden bis zur Mitte
    if (side > 0) this.u0 = uc - this.fw / 2;
    else this.u1 = uc + this.fw / 2;
  }

  h(u: number, s: number) {
    return Math.sign(u - this.uc) === -this.side ? 0 : super.h(u, s);
  }

  tag(u: number, s: number): SurfTag | null {
    // nur auf der Wandseite zählt die Pipe (Schwung, Coping); offene Seite ist normaler Schnee
    if ((u - this.uc) * this.side < 0) return null;
    const t = super.tag(u, s);
    if (t) t.q = true;
    return t;
  }

  uSamples() {
    return super.uSamples().filter((x) => x >= this.u0 - 0.01 && x <= this.u1 + 0.01);
  }
}

// ---------------------------------------------------------------- Rollers

const RSIDE = 3;

export class Rollers implements Feature {
  kind = 'rollers' as const;
  u0: number; u1: number; s1: number;
  bumps: { t0: number; len: number; A: number }[] = [];
  w = 10;

  constructor(public uc: number, public s0: number, len: number, rand: () => number) {
    let t = 0;
    while (true) {
      const L = 8 + rand() * 5;
      if (t + L > len) break;
      this.bumps.push({ t0: t, len: L, A: 0.9 + rand() * 0.8 });
      t += L + rand() * 3;
    }
    this.s1 = s0 + Math.max(t, 1);
    this.u0 = uc - this.w / 2 - RSIDE;
    this.u1 = uc + this.w / 2 + RSIDE;
  }

  h(u: number, s: number) {
    const t = s - this.s0;
    const lat = smooth(this.w / 2 + RSIDE, this.w / 2, Math.abs(u - this.uc));
    if (lat <= 0) return 0;
    for (const b of this.bumps) {
      if (t >= b.t0 && t <= b.t0 + b.len) return lat * b.A * 0.5 * (1 - Math.cos((2 * Math.PI * (t - b.t0)) / b.len));
    }
    return 0;
  }

  tag() {
    return null;
  }

  uSamples() {
    return uniq([...range(this.u0, this.uc - this.w / 2, RSIDE / 5), ...range(this.uc - this.w / 2, this.uc + this.w / 2, 1.25), ...range(this.uc + this.w / 2, this.u1, RSIDE / 5)]);
  }

  sSamples() {
    const out: number[] = [];
    for (const b of this.bumps) out.push(...range(this.s0 + b.t0, this.s0 + b.t0 + b.len, 0.8));
    return uniq(out);
  }

  color(u: number, s: number) {
    const t = s - this.s0;
    for (const b of this.bumps) if (Math.abs(t - (b.t0 + b.len / 2)) < 0.4 && Math.abs(u - this.uc) < this.w / 2) return DYE_LIGHT;
    return Math.abs(u - this.uc) > this.w / 2 ? SNOW_D : SNOW;
  }
}
