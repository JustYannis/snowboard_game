// Baut und verwaltet die sichtbare Welt rund um den Fahrer: Gelände-Stücke, Park-Elemente,
// Rails, Schilder und Bäume. Was weit hinten liegt, wird wieder entfernt.
import * as THREE from 'three';
import { Course, Section, Rail, HALF_W, ModuleKind } from './course';
import { Feature, SNOW } from './features';
import { paint, merge, place, vcMat } from '../util/build';

const CH = 40; // Länge eines Gelände-Stücks
const ROW = 2;
const AHEAD = 340, BEHIND = 70;

function hash2(a: number, b: number) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return ((h >>> 0) % 100000) / 100000;
}

const U_COLS = (() => {
  const out: number[] = [];
  for (let u = -116; u < -HALF_W; u += 4) out.push(u);
  for (let u = -HALF_W; u < HALF_W; u += 2) out.push(u);
  for (let u = HALF_W; u <= 116; u += 4) out.push(u);
  return out;
})();

const SIGN_COLORS: Record<ModuleKind, string> = {
  kickers: '#ff7a2f',
  bigair: '#ff3fa4',
  pipe: '#2f6bff',
  rails: '#16c79a',
  rollers: '#9b4dff',
};

export class WorldView {
  group = new THREE.Group();
  private chunks = new Map<number, THREE.Mesh>();
  private feats = new Map<Feature, THREE.Mesh>();
  private secObjs = new Map<number, THREE.Group>();
  private terrainMat = vcMat();
  private featMat = vcMat({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  private railMat = vcMat();
  private trees: THREE.InstancedMesh;
  private treesDirty = true;
  private signTex = new Map<string, THREE.Texture>();
  private hub: THREE.Group;

  constructor(private course: Course, scene: THREE.Scene) {
    scene.add(this.group);
    this.trees = new THREE.InstancedMesh(pineGeo(), vcMat(), 3200);
    this.trees.castShadow = true;
    this.trees.count = 0;
    this.trees.frustumCulled = false;
    this.group.add(this.trees);
    this.hub = buildHub(course);
    this.group.add(this.hub);
  }

  /** Neuer Lauf: alles verwerfen. */
  reset(course: Course) {
    this.course = course;
    for (const m of this.chunks.values()) this.disposeMesh(m);
    for (const m of this.feats.values()) this.disposeMesh(m);
    for (const g of this.secObjs.values()) this.disposeGroup(g);
    this.chunks.clear();
    this.feats.clear();
    this.secObjs.clear();
    this.treesDirty = true;
    this.group.remove(this.hub);
    this.disposeGroup(this.hub);
    this.hub = buildHub(course);
    this.group.add(this.hub);
  }

  /** budget: wie viele teure Bauteile in diesem Bild maximal entstehen dürfen. */
  update(s: number, budget = 2) {
    const c = this.course;
    const made = c.ensure(s + AHEAD + 60);
    const gone = c.prune(s - BEHIND - 40);
    if (made.length || gone.length) this.treesDirty = true;
    for (const sec of gone) {
      for (const f of sec.features) {
        const m = this.feats.get(f);
        if (m) this.disposeMesh(m);
        this.feats.delete(f);
      }
      const g = this.secObjs.get(sec.id);
      if (g) this.disposeGroup(g);
      this.secObjs.delete(sec.id);
    }

    // Gelände-Stücke: nächste zuerst
    const k0 = Math.floor((s - BEHIND) / CH), k1 = Math.floor((s + AHEAD) / CH);
    for (const [k, m] of this.chunks) {
      if (k < k0 - 1 || k > k1 + 1) {
        this.disposeMesh(m);
        this.chunks.delete(k);
      }
    }
    const want: number[] = [];
    for (let k = k0; k <= k1; k++) if (!this.chunks.has(k)) want.push(k);
    want.sort((a, b) => Math.abs(a * CH - s) - Math.abs(b * CH - s));
    for (const k of want) {
      if (budget <= 0) break;
      const m = this.buildChunk(k);
      this.chunks.set(k, m);
      this.group.add(m);
      budget--;
    }

    // Elemente, Rails, Schilder
    for (const sec of c.sections) {
      if (sec.s0 > s + AHEAD) break;
      if (!this.secObjs.has(sec.id)) {
        const g = this.buildSectionObjs(sec);
        this.secObjs.set(sec.id, g);
        this.group.add(g);
      }
      for (const f of sec.features) {
        if (this.feats.has(f) || f.s0 > s + AHEAD || budget <= 0) continue;
        const m = this.buildFeature(f);
        this.feats.set(f, m);
        this.group.add(m);
        budget--;
      }
    }
    if (this.treesDirty) this.updateTrees();
  }

  /** Ist um s herum schon alles gebaut? (für Ladebildschirm) */
  ready(s: number) {
    const k0 = Math.floor((s - BEHIND) / CH), k1 = Math.floor((s + 160) / CH);
    for (let k = k0; k <= k1; k++) if (!this.chunks.has(k)) return false;
    for (const sec of this.course.sections) {
      if (sec.s0 > s + 160) break;
      for (const f of sec.features) if (f.s0 < s + 160 && !this.feats.has(f)) return false;
    }
    return true;
  }

  private disposeMesh(m: THREE.Mesh) {
    this.group.remove(m);
    m.geometry.dispose();
  }

  private disposeGroup(g: THREE.Group) {
    this.group.remove(g);
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (o.userData.ownMat) (o.material as THREE.Material).dispose();
      }
    });
  }

  // ---------------------------------------------------------------- Gelände

  private buildChunk(k: number): THREE.Mesh {
    const c = this.course;
    const s0 = k * CH;
    const rows = CH / ROW;
    const ox = c.cx(s0), oy = c.baseY(s0), oz = s0;
    const nu = U_COLS.length;
    const P = new Float32Array((rows + 1) * nu * 3);
    const U = new Float32Array((rows + 1) * nu);
    for (let j = 0; j <= rows; j++) {
      const gj = k * rows + j;
      for (let i = 0; i < nu; i++) {
        const edge = i === 0 || i === nu - 1;
        const ju = edge ? 0 : (hash2(i, gj) - 0.5) * 1.1;
        const js = (hash2(i + 999, gj) - 0.5) * 1.1;
        const s = s0 + j * ROW + js;
        const u = U_COLS[i] + ju;
        const x = c.cx(s) + u;
        const y = c.groundBase(x, s);
        const o = (j * nu + i) * 3;
        P[o] = x - ox;
        P[o + 1] = y - oy;
        P[o + 2] = s - oz;
        U[j * nu + i] = u;
      }
    }
    const tris = rows * (nu - 1) * 2;
    const pos = new Float32Array(tris * 9);
    const col = new Float32Array(tris * 9);
    const tmp = new THREE.Color();
    let t = 0;
    const put = (a: number, b: number, cc: number, uAvg: number, h: number) => {
      const ids = [a, b, cc];
      for (let q = 0; q < 3; q++) {
        pos[t * 9 + q * 3] = P[ids[q] * 3];
        pos[t * 9 + q * 3 + 1] = P[ids[q] * 3 + 1];
        pos[t * 9 + q * 3 + 2] = P[ids[q] * 3 + 2];
      }
      const au = Math.abs(uAvg);
      let base = SNOW;
      if (au > HALF_W + 2) base = au > HALF_W + 24 ? 0xd2deec : 0xe3ebf5;
      tmp.setHex(base);
      const v = (h - 0.5) * 0.035;
      tmp.r += v; tmp.g += v; tmp.b += v * 0.6;
      for (let q = 0; q < 3; q++) tmp.toArray(col, t * 9 + q * 3);
      t++;
    };
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < nu - 1; i++) {
        const a = j * nu + i, b = a + 1, d = a + nu, e = d + 1;
        const h = hash2(i * 7 + 3, k * rows + j);
        const uAvg = (U[a] + U[e]) / 2;
        if (h < 0.5) {
          put(a, d, b, uAvg, hash2(i, j + 51));
          put(b, d, e, uAvg, hash2(i + 5, j + 77));
        } else {
          put(a, d, e, uAvg, hash2(i, j + 51));
          put(a, e, b, uAvg, hash2(i + 5, j + 77));
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.terrainMat);
    m.position.set(ox, oy, oz);
    m.receiveShadow = true;
    return m;
  }

  // ---------------------------------------------------------------- Park-Elemente

  private buildFeature(f: Feature): THREE.Mesh {
    const c = this.course;
    const us = f.uSamples(), ss = f.sSamples();
    const nu = us.length, ns = ss.length;
    const ox = c.cx(f.s0), oy = c.baseY(f.s0), oz = f.s0;
    const P = new Float32Array(nu * ns * 3);
    for (let j = 0; j < ns; j++) {
      const s = ss[j];
      const cx = c.cx(s);
      for (let i = 0; i < nu; i++) {
        const x = cx + us[i];
        const o = (j * nu + i) * 3;
        P[o] = x - ox;
        P[o + 1] = c.ground(x, s) - oy;
        P[o + 2] = s - oz;
      }
    }
    const tris = (nu - 1) * (ns - 1) * 2;
    const pos = new Float32Array(tris * 9);
    const col = new Float32Array(tris * 9);
    const tmp = new THREE.Color();
    let t = 0;
    const put = (ids: number[], hex: number, shade: number) => {
      for (let q = 0; q < 3; q++) {
        pos[t * 9 + q * 3] = P[ids[q] * 3];
        pos[t * 9 + q * 3 + 1] = P[ids[q] * 3 + 1];
        pos[t * 9 + q * 3 + 2] = P[ids[q] * 3 + 2];
      }
      tmp.setHex(hex);
      tmp.r += shade; tmp.g += shade; tmp.b += shade * 0.5;
      for (let q = 0; q < 3; q++) tmp.toArray(col, t * 9 + q * 3);
      t++;
    };
    for (let j = 0; j < ns - 1; j++) {
      for (let i = 0; i < nu - 1; i++) {
        const a = j * nu + i, b = a + 1, d = a + nu, e = d + 1;
        const uc = (us[i] + us[i + 1]) / 2, sc = (ss[j] + ss[j + 1]) / 2;
        const hex = f.color(uc, sc);
        const sh = (hash2(i, j) - 0.5) * 0.025;
        put([a, d, e], hex, sh);
        put([a, e, b], hex, -sh);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.featMat);
    m.position.set(ox, oy, oz);
    m.receiveShadow = true;
    m.castShadow = f.kind !== 'pipe';
    return m;
  }

  // ---------------------------------------------------------------- Rails, Schilder

  private buildSectionObjs(sec: Section): THREE.Group {
    const g = new THREE.Group();
    const ox = this.course.cx(sec.s0), oy = this.course.baseY(sec.s0), oz = sec.s0;
    g.position.set(ox, oy, oz);
    const parts: THREE.BufferGeometry[] = [];
    const accents = [0xffd23f, 0xff7a2f, 0xff3fa4, 0x16c79a, 0x2f6bff];
    sec.rails.forEach((r, i) => parts.push(...railParts(r, this.course, accents[i % accents.length], ox, oy, oz)));
    if (parts.length) {
      const m = new THREE.Mesh(merge(parts), this.railMat);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    // Schilder an jedem Spur-Anfang
    const signParts: THREE.BufferGeometry[] = [];
    for (const sg of sec.signs) {
      const y = this.course.groundBase(sg.x, sg.z);
      for (const dx of [-3.4, 3.4]) {
        signParts.push(paint(place(new THREE.CylinderGeometry(0.12, 0.14, 4.6, 6), sg.x + dx - ox, y + 2.3 - oy, sg.z - oz), 0x39425a));
        signParts.push(paint(place(new THREE.ConeGeometry(0.22, 0.4, 6), sg.x + dx - ox, y + 4.75 - oy, sg.z - oz), 0xffffff));
      }
      const board = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 1.6), new THREE.MeshBasicMaterial({ map: this.signTexture(sg.label, sg.kind), side: THREE.DoubleSide, transparent: true }));
      board.userData.ownMat = true;
      board.position.set(sg.x - ox, y + 3.7 - oy, sg.z - oz);
      board.rotation.y = Math.PI;
      g.add(board);
    }
    if (signParts.length) {
      const m = new THREE.Mesh(merge(signParts), this.railMat);
      m.castShadow = true;
      g.add(m);
    }
    return g;
  }

  private signTexture(label: string, kind: ModuleKind) {
    let tex = this.signTex.get(label);
    if (tex) return tex;
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 124;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(4, 4, 504, 116, 22);
    ctx.fill();
    ctx.fillStyle = SIGN_COLORS[kind];
    ctx.beginPath();
    ctx.roundRect(14, 14, 484, 96, 16);
    ctx.fill();
    ctx.font = "400 58px 'Bungee', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillText(label, 259, 69);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, 256, 65);
    tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.signTex.set(label, tex);
    return tex;
  }

  /** Nach dem Laden der Schrift die Schilder neu zeichnen. */
  refreshSigns() {
    for (const t of this.signTex.values()) t.dispose();
    this.signTex.clear();
    for (const g of this.secObjs.values()) this.disposeGroup(g);
    this.secObjs.clear();
  }

  // ---------------------------------------------------------------- Bäume

  private updateTrees() {
    this.treesDirty = false;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    let n = 0;
    const add = (x: number, z: number, scale: number, rot: number) => {
      if (n >= 3200) return;
      p.set(x, this.course.groundBase(x, z) - 0.2, z);
      q.setFromAxisAngle(up, rot);
      sc.setScalar(scale);
      m.compose(p, q, sc);
      this.trees.setMatrixAt(n++, m);
    };
    for (const sec of this.course.sections) for (const t of sec.trees) add(t.x, t.z, t.scale, t.rot);
    // Start-Bereich
    for (let s = -HUB_TREES_FROM; s < 60; s += 5) {
      for (const side of [-1, 1]) {
        const u = side * (HALF_W + 6 + hash2(s | 0, side + 5) * 36);
        add(this.course.cx(s) + u, s, 0.8 + hash2(s | 0, side) * 0.8, s);
      }
    }
    this.trees.count = n;
    this.trees.instanceMatrix.needsUpdate = true;
  }

  /** Bäume in der Nähe für Kollisionen. */
  treesNear(x: number, z: number, out: { x: number; z: number; r: number }[]) {
    out.length = 0;
    const sec = this.course.sectionAt(z);
    if (!sec) return out;
    for (const t of sec.trees) {
      if (Math.abs(t.z - z) < 4 && Math.abs(t.x - x) < 4) out.push({ x: t.x, z: t.z, r: 0.55 * t.scale });
    }
    return out;
  }
}

const HUB_TREES_FROM = 110;

function railParts(r: Rail, c: Course, accent: number, ox: number, oy: number, oz: number): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (const sg of r.segs) {
    const mid = sg.a.clone().addScaledVector(sg.d, sg.len / 2);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), sg.d);
    const e = new THREE.Euler().setFromQuaternion(q);
    if (r.kind === 'box') {
      parts.push(paint(place(new THREE.BoxGeometry(r.width + 0.1, 0.12, sg.len + 0.02), mid.x - ox, mid.y - 0.06 - oy, mid.z - oz, e.x, e.y, e.z), 0xe9eef5));
      parts.push(paint(place(new THREE.BoxGeometry(r.width, 0.3, sg.len), mid.x - ox, mid.y - 0.27 - oy, mid.z - oz, e.x, e.y, e.z), accent));
    } else {
      const g = new THREE.CylinderGeometry(0.07, 0.07, sg.len + 0.04, 8);
      g.rotateX(Math.PI / 2);
      parts.push(paint(place(g, mid.x - ox, mid.y - 0.07 - oy, mid.z - oz, e.x, e.y, e.z), 0xdfe6ee));
    }
  }
  // Stützen
  const n = Math.max(2, Math.round(r.total / 3.2));
  const p = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const d = (r.total * i) / n;
    let acc = 0;
    for (const sg of r.segs) {
      if (d <= acc + sg.len + 1e-6) {
        p.copy(sg.a).addScaledVector(sg.d, d - acc);
        break;
      }
      acc += sg.len;
    }
    const gy = c.groundBase(p.x, p.z);
    const h = p.y - gy;
    if (h < 0.15) continue;
    const w = r.kind === 'box' ? 0.16 : 0.06;
    parts.push(paint(place(new THREE.BoxGeometry(w, h, w), p.x - ox, gy + h / 2 - 0.12 - oy, p.z - oz), r.kind === 'box' ? 0x39425a : accent));
  }
  void up;
  return parts;
}

function pineGeo(): THREE.BufferGeometry {
  const parts = [
    paint(place(new THREE.CylinderGeometry(0.2, 0.28, 1.4, 5), 0, 0.7, 0), 0x6b4a2f),
    paint(place(new THREE.ConeGeometry(1.9, 2.6, 7), 0, 2.3, 0), 0x1f7a52),
    paint(place(new THREE.ConeGeometry(1.5, 2.2, 7), 0, 3.6, 0, 0, 0.4, 0), 0x248a5c),
    paint(place(new THREE.ConeGeometry(1.0, 1.8, 7), 0, 4.8, 0, 0, 0.9, 0), 0x2a9a66),
    // Schnee auf den Ästen
    paint(place(new THREE.ConeGeometry(1.25, 0.7, 7), 0, 3.25, 0, 0, 0.2, 0), 0xf4f8fc),
    paint(place(new THREE.ConeGeometry(0.85, 0.6, 7), 0, 4.45, 0, 0, 0.7, 0), 0xf4f8fc),
    paint(place(new THREE.ConeGeometry(0.45, 0.55, 7), 0, 5.5, 0, 0, 1.1, 0), 0xf4f8fc),
  ];
  return merge(parts);
}

function buildHub(c: Course): THREE.Group {
  const g = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [];
  const gy = (x: number, z: number) => c.groundBase(x, z);
  // Startbogen bei s = 0
  const z0 = 2;
  for (const x of [-7, 7]) {
    parts.push(paint(place(new THREE.BoxGeometry(1.1, 6, 1.1), x, gy(x, z0) + 3, z0), 0x2b3550));
    parts.push(paint(place(new THREE.BoxGeometry(1.3, 0.3, 1.3), x, gy(x, z0) + 6.1, z0), 0xffd23f));
  }
  parts.push(paint(place(new THREE.BoxGeometry(15.4, 1.6, 0.6), 0, gy(0, z0) + 5.6, z0), 0xff3fa4));
  parts.push(paint(place(new THREE.BoxGeometry(15.4, 0.25, 0.7), 0, gy(0, z0) + 6.45, z0), 0xffffff));
  // Hütte (Shop) links
  const hx = -16, hz = -26, hy = gy(hx, hz);
  parts.push(paint(place(new THREE.BoxGeometry(8, 4, 6), hx, hy + 2, hz), 0x8c5229));
  parts.push(paint(place(new THREE.BoxGeometry(8.4, 0.3, 6.4), hx, hy + 0.1, hz), 0x5b331b));
  const roof = new THREE.CylinderGeometry(0.01, 5.2, 2.6, 4, 1);
  roof.rotateY(Math.PI / 4);
  parts.push(paint(place(roof, hx, hy + 5.3, hz, 0, 0, 0, [1.15, 1, 0.85]), 0xf4f8fc));
  parts.push(paint(place(new THREE.BoxGeometry(2, 2.6, 0.2), hx + 1.5, hy + 1.3, hz + 3.05), 0x5b331b));
  parts.push(paint(place(new THREE.BoxGeometry(2.4, 1.4, 0.2), hx - 2, hy + 2.4, hz + 3.05), 0x9fd8ff));
  // Kisten-Stapel rechts
  const cx = 15, cz = -22, cy = gy(cx, cz);
  const crate = (x: number, y: number, z: number, s: number, col: number, r: number) => {
    parts.push(paint(place(new THREE.BoxGeometry(s, s, s), x, y + s / 2, z, 0, r, 0), col));
    parts.push(paint(place(new THREE.BoxGeometry(s * 1.02, s * 0.18, s * 1.02), x, y + s * 0.62, z, 0, r, 0), 0xffd23f));
  };
  crate(cx, cy, cz, 2.2, 0x4f6bff, 0.3);
  crate(cx + 2.6, cy, cz + 0.6, 1.8, 0x9b4dff, -0.2);
  crate(cx + 1.1, cy + 2.2, cz + 0.2, 1.6, 0xff3fa4, 0.6);
  // Zaun-Pfosten an den Seiten
  for (let z = -60; z < 0; z += 6) {
    for (const x of [-22, 22]) parts.push(paint(place(new THREE.BoxGeometry(0.25, 1.2, 0.25), x, gy(x, z) + 0.6, z), 0xff7a2f));
  }
  const m = new THREE.Mesh(merge(parts), vcMat());
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  return g;
}
