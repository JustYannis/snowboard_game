// Verwaltet alle wiederholten Modelle der Landschaft als Instanzen: pro Modell ein Mesh nah (volle Details,
// mit Schatten) und eines fern (vereinfacht, ohne Schatten). Modelle entstehen erst, wenn man sie braucht,
// und werden im Menü der Reihe nach vorgebaut, damit während der Fahrt nichts ruckelt.
import * as THREE from 'three';
import type { Course, Prop } from './course';
import { worldMat } from './models/mat';
import { Geo, join } from './models/kit';
import { ROCKS, TREES, TreeCols, bush, deadTree, deer, logPiece, logPile, stump } from './models/nature';
import { HOUSES, bench, fence, fountain, lantern, lights, sled, snowman, stall } from './models/village';
import { cairn, pole, pylon, pylonFar, ropeFence } from './models/park';
import { bigFlag, floodlight } from './models/stadium';
import { C } from './models/kit';

interface Def { hi: () => Geo; lo?: () => Geo; /** ab hier nur noch die einfache Form (Faktor zur Nah-Grenze) */ near?: number; shadow?: boolean; /** weiter weg gar nicht zeichnen */ max?: number; mat?: THREE.Material }

const rayMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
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
  pole: { hi: pole, max: 130, shadow: false },
  rope: { hi: ropeFence, max: 170 },
  cairn: { hi: cairn, max: 170 },
  dead: { hi: deadTree, max: 220 },
  stump: { hi: stump, max: 120 },
  bush: { hi: () => bush(), lo: () => bush(true), max: 150, near: 0.5 },
  deer: { hi: deer, max: 170 },
  ray: { hi: rays, max: 170, shadow: false, mat: rayMat },
  log: { hi: () => join(logPiece(0.38, 4.2, 5)), max: 160 },
  logs: { hi: () => join(logPile(4, 3.4, 0.9, 1.5, 3)), max: 200 },
  lantern: { hi: () => lantern(), lo: () => lantern(true), max: 260, near: 0.7 },
  lights: { hi: () => lights(9, 0.35, 4.4), lo: () => lights(9, 0.35, 4.4, true), max: 200, near: 0.7, shadow: false },
  stallR: { hi: () => stall(0xe0453a), max: 220 },
  stallB: { hi: () => stall(0x2f7fd0), max: 220 },
  stallG: { hi: () => stall(0x2f9a68), max: 220 },
  snowman: { hi: snowman, max: 160 },
  fountain: { hi: fountain, max: 180 },
  bench: { hi: bench, max: 130 },
  sled: { hi: sled, max: 110 },
  fence: { hi: fence, max: 170 },
  pylon: { hi: pylon, lo: pylonFar },
  flood: { hi: floodlight, shadow: false },
  flagP: { hi: () => bigFlag(C.pink, C.yellow), shadow: false },
  flagC: { hi: () => bigFlag(C.cyan, C.white), shadow: false },
};
for (const [id, f] of Object.entries(TREES)) DEFS[id] = { hi: () => f(cols, false), lo: () => f(cols, true) };
for (const [id, f] of Object.entries(ROCKS)) DEFS[id] = { hi: f };
for (const [id, f] of Object.entries(HOUSES)) DEFS[id] = { hi: () => f(false), lo: () => f(true), near: 0.85 };
/** Reihenfolge des Vorbauens: was zuerst ins Bild kommt, zuerst; einfache Formen vor den Details */
const ORDER = [
  'spruceC', 'sapling', 'spruceA', 'spruceB', 'pole', 'rope', 'cairn', 'rockS', 'rockM', 'spire', 'cliff', 'pylon', 'bush', 'ray', 'stump', 'log', 'logs', 'dead', 'deer', 'cabin',
  'chaletA', 'chaletC', 'shop', 'chaletB', 'church', 'barn', 'lantern', 'lights', 'stallR', 'stallB', 'stallG', 'snowman', 'fence', 'bench', 'sled', 'fountain', 'flood', 'flagP', 'flagC',
];

class Batch {
  mesh: THREE.InstancedMesh | null = null;
  n = 0;
  constructor(private group: THREE.Group, public geo: Geo, private shadow: boolean, private mat: THREE.Material) {}
  noShadow() {
    this.shadow = false;
    if (this.mesh) this.mesh.castShadow = false;
  }
  begin() {
    this.n = 0;
  }
  push(m: THREE.Matrix4, tint: number) {
    if (!this.mesh || this.n >= this.mesh.instanceMatrix.count) this.grow();
    const im = this.mesh!;
    im.setMatrixAt(this.n, m);
    (im.instanceColor!.array as Float32Array).fill(tint, this.n * 3, this.n * 3 + 3);
    this.n++;
  }
  private grow() {
    const old = this.mesh, cap = old ? old.instanceMatrix.count * 2 : 16;
    const im = new THREE.InstancedMesh(this.geo, this.mat, cap);
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    im.frustumCulled = false;
    im.castShadow = this.shadow;
    im.receiveShadow = true;
    if (old) {
      (im.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
      (im.instanceColor.array as Float32Array).set(old.instanceColor!.array as Float32Array);
      this.group.remove(old);
      old.dispose();
    }
    this.mesh = im;
    this.group.add(im);
  }
  end() {
    const im = this.mesh;
    if (!im) return;
    im.count = this.n;
    im.visible = this.n > 0;
    if (!this.n) return;
    for (const a of [im.instanceMatrix, im.instanceColor!]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }
  swap(geo: Geo) {
    this.geo.dispose();
    this.geo = geo;
    if (this.mesh) this.mesh.geometry = geo;
  }
}

export class PropField {
  group = new THREE.Group();
  /** Grenze zwischen nah und fern (m) und Anteil der fernen Bäume */
  near = 62;
  thin = false;
  extra: Prop[] = [];
  private hi = new Map<string, Batch>();
  private lo = new Map<string, Batch>();
  private last = NaN;
  dirty = true;
  private todo: [string, boolean][] = [];

  constructor() {
    for (const id of ORDER) if (DEFS[id].lo) this.todo.push([id, true]);
    for (const id of ORDER) this.todo.push([id, false]);
    this.todo.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
  }

  /** Farben der Bäume je Welt */
  setTrees(t: TreeCols) {
    cols = t;
    for (const id of Object.keys(TREES)) {
      this.hi.get(id)?.swap(DEFS[id].hi());
      this.lo.get(id)?.swap(DEFS[id].lo!());
    }
  }

  private make(id: string, lo: boolean) {
    const map = lo ? this.lo : this.hi;
    let b = map.get(id);
    if (!b) {
      const d = DEFS[id];
      const g = lo ? d.lo!() : d.hi();
      g.computeBoundingSphere();
      b = new Batch(this.group, g, this.dark && !lo && d.shadow !== false, d.mat ?? worldMat);
      map.set(id, b);
    }
    return b;
  }

  private dark = true;
  noShadows() {
    this.dark = false;
    for (const b of this.hi.values()) b.noShadow();
  }

  /** ein Modell vorbauen; false = alles fertig */
  prewarm() {
    while (this.todo.length) {
      const [id, lo] = this.todo.shift()!;
      if ((lo ? this.lo : this.hi).has(id)) continue;
      this.make(id, lo);
      return true;
    }
    return false;
  }

  /** Instanzen neu verteilen (alle paar Meter). ahead = Sichtweite */
  update(c: Course, s: number, ahead: number) {
    if (!this.dirty && Math.abs(s - this.last) < 7) return;
    this.dirty = false;
    this.last = s;
    for (const b of this.hi.values()) b.begin();
    for (const b of this.lo.values()) b.begin();
    let i = 0;
    // im Menü schaut die Kamera zurück zum Gipfel
    const xc = c.cx(s), back = s < 20 ? -110 : -48;
    const put = (p: Prop) => {
      i++;
      const dz = p.z - s, dx = p.x - xc;
      if (dz < back || dz > ahead) return;
      const d = DEFS[p.m], a = Math.hypot(dx * 0.85, dz);
      if (d.max && dz > d.max) return;
      const far = !!d.lo && a > this.near * (d.near ?? 1);
      if (far && this.thin && i % 3 === 0 && p.m.startsWith('spruce') && a > 110) return;
      M.compose(P.set(p.x, p.y, p.z), Q.setFromAxisAngle(UP, p.rot), Sc.set(p.sx, p.sy, p.sz));
      this.make(p.m, far).push(M, p.tint);
    };
    for (const sec of c.sections) if (sec.s1 > s - 60 && sec.s0 < s + ahead) for (const p of sec.props) put(p);
    for (const p of this.extra) put(p);
    for (const b of this.hi.values()) b.end();
    for (const b of this.lo.values()) b.end();
  }
}
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), Sc = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
