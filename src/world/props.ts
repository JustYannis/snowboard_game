// Die Landschaft neben der Piste. Alle Modelle eines 24-m-Blocks werden zu EINEM Mesh gebacken: fern (vereinfacht,
// ohne Schatten) und nah (volle Details, mit Schatten). So braucht die ganze Landschaft rund ein Dutzend
// Zeichenaufrufe, und während der Fahrt wird nichts laufend neu auf die Grafikkarte geschoben (wichtig für Handys).
import * as THREE from 'three';
import type { Course, Prop } from './course';
import { bakeMat } from './models/mat';
import { Geo, join } from './models/kit';
import { ROCKS, TREES, TreeCols, bush, deadTree, deer, logPiece, logPile, stump } from './models/nature';
import { HOUSES, bench, fence, fountain, lantern, lights, sled, snowman, stall } from './models/village';
import { cairn, pole, pylon, pylonFar, ropeFence } from './models/park';
import { bigFlag, floodlight } from './models/stadium';
import { C } from './models/kit';

interface Def { hi: () => Geo; lo?: () => Geo; /** ab diesem Abstand zur Pistenmitte nur die einfache Form (Faktor zur Nah-Grenze) */ near?: number; /** nur im nahen Block zeigen */ small?: boolean }

const rayMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, forceSinglePass: true });
/** Sonnenstrahlen zwischen den Bäumen: schmale Bahnen in Richtung der Sonne, an beiden Enden ausgeblendet */
function rays(): Geo {
  const pos: number[] = [], col: number[] = [], d = [0.62, 0.62, 0.48], c = [1.0, 0.78, 0.42];
  for (const [x, z, w, L, k] of [[0, 0, 1.5, 15, 0.2], [2.4, 1.6, 0.8, 13, 0.15], [-2.2, -1.2, 1.1, 16, 0.17], [4.2, -0.6, 0.6, 14, 0.12]]) {
    const at = (t: number, s: number) => [x + d[0] * L * t + s * w * 0.55, d[1] * L * t, z + d[2] * L * t - s * w * 0.7];
    for (const [t0, t1, a, b] of [[0, 0.3, 0, 1], [0.3, 1, 1, 0]]) {
      const A = at(t0, -1), B = at(t0, 1), C2 = at(t1, 1), D = at(t1, -1);
      pos.push(...A, ...B, ...C2, ...A, ...C2, ...D);
      for (const q of [a, a, b, a, b, b]) col.push(c[0] * k * q, c[1] * k * q, c[2] * k * q);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

let cols: TreeCols = { cones: [0x17594f, 0x1f7457, 0x359664], cap: 0xf6f9ff, trunk: 0x5d4034 };
const DEFS: Record<string, Def> = {
  pole: { hi: pole },
  rope: { hi: ropeFence },
  cairn: { hi: cairn },
  dead: { hi: deadTree },
  stump: { hi: stump, small: true },
  bush: { hi: () => bush(), lo: () => bush(true), near: 0.5 },
  deer: { hi: deer, small: true },
  log: { hi: () => join(logPiece(0.38, 4.2, 5)) },
  logs: { hi: () => join(logPile(4, 3.4, 0.9, 1.5, 3)) },
  lantern: { hi: () => lantern(), lo: () => lantern(true), near: 0.7 },
  lights: { hi: () => lights(9, 0.35, 4.4), lo: () => lights(9, 0.35, 4.4, true), near: 0.7 },
  stallR: { hi: () => stall(0xe0453a) },
  stallB: { hi: () => stall(0x2f7fd0) },
  stallG: { hi: () => stall(0x2f9a68) },
  snowman: { hi: snowman },
  fountain: { hi: fountain },
  bench: { hi: bench, small: true },
  sled: { hi: sled, small: true },
  fence: { hi: fence },
  pylon: { hi: pylon, lo: pylonFar },
  flood: { hi: floodlight },
  flagP: { hi: () => bigFlag(C.pink, C.yellow) },
  flagC: { hi: () => bigFlag(C.cyan, C.white) },
};
for (const [id, f] of Object.entries(TREES)) DEFS[id] = { hi: () => f(cols, false), lo: () => f(cols, true) };
for (const [id, f] of Object.entries(ROCKS)) DEFS[id] = { hi: f };
for (const [id, f] of Object.entries(HOUSES)) DEFS[id] = { hi: () => f(false), lo: () => f(true), near: 0.85 };
/** Reihenfolge des Vorbauens: was zuerst ins Bild kommt, zuerst; einfache Formen vor den Details */
const ORDER = [
  'spruceC', 'sapling', 'spruceA', 'spruceB', 'pole', 'rope', 'cairn', 'rockS', 'rockM', 'spire', 'cliff', 'pylon', 'bush', 'stump', 'log', 'logs', 'dead', 'deer', 'cabin',
  'chaletA', 'chaletC', 'shop', 'chaletB', 'church', 'barn', 'lantern', 'lights', 'stallR', 'stallB', 'stallG', 'snowman', 'fence', 'bench', 'sled', 'fountain', 'flood', 'flagP', 'flagC',
];

/** ein Modell, fertig gepackt zum Einbacken */
interface Src { n: number; pos: Float32Array; nor: Int8Array; /** je Helligkeitsstufe: Farbe (Wurzel, 8 Bit) und Leuchten */ cg: Uint8Array[]; wind: Int16Array }
const TINTS = [0.88, 0.94, 1, 1.06, 1.12];
function pack(g0: Geo): Src {
  const g = g0.attributes.normal ? g0 : join([g0]);
  const a = g.attributes, pos = a.position.array as Float32Array, n = pos.length / 3;
  const N = a.normal.array as Float32Array, K = a.color.array as Float32Array, F = a.fx.array as Float32Array;
  const nor = new Int8Array(n * 4), wind = new Int16Array(n), cg = TINTS.map(() => new Uint8Array(n * 4));
  for (let i = 0; i < n; i++) {
    nor[i * 4] = N[i * 3] * 127; nor[i * 4 + 1] = N[i * 3 + 1] * 127; nor[i * 4 + 2] = N[i * 3 + 2] * 127;
    wind[i] = Math.max(0, Math.min(1, F[i * 2 + 1])) * 32767;
    const gl = Math.round(Math.max(0, Math.min(2, F[i * 2])) * 127.5);
    TINTS.forEach((t, k) => {
      const c = cg[k];
      for (let q = 0; q < 3; q++) c[i * 4 + q] = Math.round(Math.sqrt(Math.min(1, Math.max(0, K[i * 3 + q] * t))) * 255);
      c[i * 4 + 3] = gl;
    });
  }
  return { n, pos, nor, cg, wind };
}

/** Länge eines Blocks (m) */
const BK = 24;
/** Reichweite der gepackten Ankerpunkte (m, Bakes liegen immer innerhalb) */
export const ANC = 160;
interface Block { far: THREE.Mesh | null; near: THREE.Mesh | null; ray: THREE.Mesh | null; done: 0 | 1 | 2 }

export class PropField {
  group = new THREE.Group();
  /** bis hier zeigt ein Block volle Details (m) */
  near = 60;
  /** weniger Bäume weit draußen (schwache Geräte) */
  thin = false;
  extra: Prop[] = [];
  private hi = new Map<string, Src>();
  private lo = new Map<string, Src>();
  private blocks = new Map<number, Block>();
  private work: { k: number; lv: 1 | 2; it: Generator<void, void> } | null = null;
  private todo: [string, boolean][] = [];

  constructor(lite: boolean) {
    for (const id of ORDER) if (DEFS[id].lo) this.todo.push([id, true]);
    // Häuser stehen auf dem Handy immer weit genug weg für die einfache Form
    for (const id of ORDER) if (!(lite && id in HOUSES)) this.todo.push([id, false]);
    this.todo.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
  }

  /** Farben der Bäume je Welt */
  setTrees(t: TreeCols) {
    if (JSON.stringify(t) === JSON.stringify(cols) && this.lo.size) return;
    cols = t;
    for (const id of Object.keys(TREES)) {
      this.hi.delete(id);
      this.lo.delete(id);
      this.todo.unshift([id, true], [id, false]);
    }
    this.clear();
  }

  private src(id: string, lo: boolean): Src {
    const map = lo ? this.lo : this.hi;
    let s = map.get(id);
    if (!s) map.set(id, (s = pack(lo ? DEFS[id].lo!() : DEFS[id].hi())));
    return s;
  }

  private dark = true;
  shadows(on: boolean) {
    this.dark = on;
    for (const b of this.blocks.values()) if (b.near) b.near.castShadow = on;
  }

  /** ein Modell vorbauen; false = alles fertig */
  prewarm() {
    while (this.todo.length) {
      const [id, lo] = this.todo.shift()!;
      if ((lo ? this.lo : this.hi).has(id)) continue;
      this.src(id, lo);
      return true;
    }
    return false;
  }

  /** alles verwerfen (neue Strecke oder neue Farben) */
  clear() {
    for (const k of [...this.blocks.keys()]) this.drop(k);
    this.work = null;
  }

  private drop(k: number) {
    const b = this.blocks.get(k);
    if (!b) return;
    for (const m of [b.far, b.near, b.ray]) if (m) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.blocks.delete(k);
  }

  /** Abstand von s zum Block k (0 = mittendrin) */
  private static dist(k: number, s: number) {
    return Math.max(0, k * BK - s, s - (k + 1) * BK);
  }

  /** im Menü schaut die Kamera zurück zum Gipfel */
  private range(s: number, ahead: number) {
    return [Math.floor((s - (s < 20 ? 110 : 44)) / BK), Math.floor((s + ahead) / BK)];
  }

  ready(s: number, ahead: number) {
    const [k0, k1] = this.range(s, ahead);
    for (let k = k0; k <= k1; k++) if (!this.blocks.get(k)?.done) return false;
    return true;
  }

  /** Sichtbarkeit umschalten, Altes löschen. true = es gibt etwas zu backen (step aufrufen) */
  update(s: number, ahead: number) {
    const [k0, k1] = this.range(s, ahead);
    for (const [k, b] of this.blocks) {
      if (k < k0 || k > k1 + 1) this.drop(k);
      else if (b.near && b.far) {
        const n = PropField.dist(k, s) < this.near;
        b.near.visible = n;
        b.far.visible = !n;
      }
    }
    if (this.work) return true;
    // Wichtigstes zuerst: was fehlt ganz (nah vor fern), dann Details für das, was gleich nah ist
    let best = -1e9, pick: [number, 1 | 2] | null = null;
    for (let k = k0; k <= k1; k++) {
      const d = PropField.dist(k, s), done = this.blocks.get(k)?.done ?? 0;
      const lv = d < this.near + 26 ? 2 : 1;
      if (done >= lv) continue;
      const v = (done ? 0 : 200) - d;
      if (v > best) best = v, (pick = [k, done || d < this.near ? lv : 1]);
    }
    if (pick) this.next = pick;
    return !!pick;
  }
  private next: [number, 1 | 2] = [0, 1];

  /** ein Stück weiterbacken (kleine Portionen, damit kein Bild hängt) */
  step(c: Course) {
    if (!this.work) this.work = { k: this.next[0], lv: this.next[1], it: this.bake(c, this.next[0], this.next[1]) };
    if (this.work.it.next().done) this.work = null;
  }

  private *bake(c: Course, k: number, lv: 1 | 2): Generator<void, void> {
    const z0 = k * BK, z1 = z0 + BK, ox = c.cx(z0), oy = c.baseY(z0), list: [Prop, Src][] = [], sun: Prop[] = [];
    let n = 0;
    const take = (p: Prop): boolean => {
      if (p.z < z0 || p.z >= z1) return false;
      if (p.m === 'ray') return sun.push(p), false;
      const d = DEFS[p.m], u = Math.abs(p.x - c.cx(p.z));
      if (d.small && lv === 1) return false;
      if (this.thin && u > 58 && p.m.startsWith('spruce') && Math.abs(p.x * 7.31 + p.z * 3.7) % 1 < 0.45) return false;
      const lo = !!d.lo && (lv === 1 || u * 0.85 > this.near * (d.near ?? 1)), fresh = !(lo ? this.lo : this.hi).has(p.m);
      const s = this.src(p.m, lo);
      list.push([p, s]);
      n += s.n;
      return fresh;
    };
    for (const sec of c.sections) if (sec.s1 > z0 - 60 && sec.s0 < z1 + 60) for (const p of sec.props) if (take(p)) yield;
    for (const p of this.extra) if (take(p)) yield;
    const P = new Float32Array(n * 3), N = new Int8Array(n * 4), K = new Uint8Array(n * 4), A = new Int16Array(n * 4);
    let o = 0, cost = 0, lox = 1e9, hix = -1e9, loy = 1e9, hiy = -1e9, loz = 1e9, hiz = -1e9;
    for (const [p, s] of list) {
      const cs = Math.cos(p.rot), sn = Math.sin(p.rot), tx = p.x - ox, ty = p.y - oy, tz = p.z - z0, S = s.pos, SN = s.nor;
      const ax = (tx / ANC) * 32767, ay = (ty / ANC) * 32767, az = (tz / ANC) * 32767;
      let ti = 2;
      for (let i = 0; i < TINTS.length; i++) if (Math.abs(TINTS[i] - p.tint) < Math.abs(TINTS[ti] - p.tint)) ti = i;
      K.set(s.cg[ti], o * 4);
      for (let i = 0, a = 0, q = o * 3, w = o * 4; i < s.n; i++, a += 3, q += 3, w += 4) {
        const x = S[a] * p.sx, y = S[a + 1] * p.sy, z = S[a + 2] * p.sz, X = x * cs + z * sn + tx, Y = y + ty, Z = z * cs - x * sn + tz;
        P[q] = X; P[q + 1] = Y; P[q + 2] = Z;
        if (X < lox) lox = X; if (X > hix) hix = X;
        if (Y < loy) loy = Y; if (Y > hiy) hiy = Y;
        if (Z < loz) loz = Z; if (Z > hiz) hiz = Z;
        const nx = SN[i * 4], nz = SN[i * 4 + 2];
        N[w] = nx * cs + nz * sn; N[w + 1] = SN[i * 4 + 1]; N[w + 2] = nz * cs - nx * sn;
        A[w] = ax; A[w + 1] = ay; A[w + 2] = az; A[w + 3] = s.wind[i];
      }
      o += s.n;
      if ((cost += s.n) > 9000) {
        cost = 0;
        yield;
      }
    }
    let b = this.blocks.get(k);
    if (!b) this.blocks.set(k, (b = { far: null, near: null, ray: null, done: 0 }));
    b.done = lv;
    if (n) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true));
      g.setAttribute('cg', new THREE.BufferAttribute(K, 4, true));
      g.setAttribute('anw', new THREE.BufferAttribute(A, 4, true));
      const C0 = new THREE.Vector3((lox + hix) / 2, (loy + hiy) / 2, (loz + hiz) / 2);
      g.boundingSphere = new THREE.Sphere(C0, Math.hypot(hix - lox, hiy - loy, hiz - loz) / 2 + 0.5);
      const m = new THREE.Mesh(g, bakeMat);
      m.position.set(ox, oy, z0);
      m.receiveShadow = true;
      m.castShadow = lv === 2 && this.dark;
      this.group.add(m);
      if (lv === 2) b.near = m;
      else b.far = m;
      if (lv === 2 && b.far) b.near!.visible = false;
    }
    if (sun.length && !b.ray && !this.thin) {
      const one = rays(), RP = one.attributes.position.array as Float32Array, RC = one.attributes.color.array as Float32Array, L = RP.length;
      const pp = new Float32Array(L * sun.length), cc = new Float32Array(L * sun.length);
      sun.forEach((p, i) => {
        M.compose(V.set(p.x - ox, p.y - oy, p.z - z0), Q.setFromAxisAngle(UP, p.rot), Sc.set(p.sx, p.sy, p.sz));
        const q = one.attributes.position.clone().applyMatrix4(M);
        pp.set(q.array as Float32Array, i * L);
        cc.set(RC, i * L);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pp, 3));
      g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
      b.ray = new THREE.Mesh(g, rayMat);
      b.ray.position.set(ox, oy, z0);
      this.group.add(b.ray);
    }
  }
}
const M = new THREE.Matrix4(), V = new THREE.Vector3(), Q = new THREE.Quaternion(), Sc = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
export { rayMat };
