// Werkzeuge für die Low-Poly-Modelle (7.4): gefaste Kanten, Farbverläufe, Schneehauben, Felsen, Leuchten.
// Jede Geometrie trägt Farbe je Eckpunkt und "fx": x = Leuchten (0..1 Fenster und Laternen, hängt an der Tageszeit;
// 2 = LED, leuchtet immer), y = Bewegung im Wind (Fahnen, Baumspitzen).
import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { rng } from '../../util/noise';

export type Geo = THREE.BufferGeometry;
export type Col = number;
type V3 = [number, number, number];

/** Farben der Welt an einer Stelle */
export const C = {
  snow: 0xf6f9ff, snowB: 0xdbe8fb, snowC: 0xbdd2f2,
  woodD: 0x5a3426, wood: 0x84502f, woodL: 0xae7443, honey: 0xd49a5b, plank: 0xc78a50,
  bark: 0x5d4034, barkL: 0x7d5a45, cut: 0xe3b67c, cutD: 0xc08e56,
  stone: 0x8b93ac, stoneD: 0x666e8a, stoneL: 0xaeb6cc, plaster: 0xf0e2cb, plasterB: 0xd9c3a4,
  glass: 0xffc45c, glassHot: 0xffe6a8, iron: 0x2d3150, steel: 0x8e9ab4, steelL: 0xc5cfe0, steelD: 0x4b5573,
  navy: 0x1b1446, navyL: 0x2e2470, pink: 0xff2e88, yellow: 0xffd21f, cyan: 0x21d4fd, white: 0xffffff,
  red: 0xc9403a, redD: 0x96302f, green: 0x2f7d63, teal: 0x1f6f78, orange: 0xff7a2f, blue: 0x2f6bff,
};

const tc = new THREE.Color(), tc2 = new THREE.Color();
/** Mischfarbe zweier Farben (sRGB-Hex) */
export const mixHex = (a: number, b: number, k: number) => {
  const f = (sh: number) => Math.round(((a >> sh) & 255) + (((b >> sh) & 255) - ((a >> sh) & 255)) * k);
  return (f(16) << 16) | (f(8) << 8) | f(0);
};
export const shade = (a: number, k: number) => (k < 0 ? mixHex(a, 0x1b1446, -k) : mixHex(a, 0xffffff, k));

/** sRGB-Farbe → lineare Werte, gemerkt (die Umrechnung ist sonst der teuerste Teil beim Bauen) */
const linCache = new Map<number, [number, number, number]>();
function lin(hex: number) {
  let v = linCache.get(hex);
  if (!v) {
    tc.setHex(hex);
    linCache.set(hex, (v = [tc.r, tc.g, tc.b]));
  }
  return v;
}

/** auf unindizierte Dreiecke ohne uv und Normalen bringen */
function strip(g: Geo) {
  for (const k in g.attributes) if (k !== 'position' && k !== 'color' && k !== 'fx') g.deleteAttribute(k);
}
function raw(g: Geo): Geo {
  strip(g);
  return g.index ? g.toNonIndexed() : g;
}

export interface FaceInfo { x: number; y: number; z: number; nx: number; ny: number; nz: number; i: number }
/** je Dreieck einfärben: fn bekommt Mitte und Normale. jit = zufälliger Helligkeitsunterschied der Flächen */
export function face(g0: Geo, fn: (f: FaceInfo) => number, jit = 0.02, glow = 0, wave: ((x: number, y: number, z: number) => number) | null = null): Geo {
  const g = raw(g0), p = g.attributes.position.array as Float32Array, n = p.length / 3;
  const col = new Float32Array(n * 3), fx = new Float32Array(n * 2);
  const f: FaceInfo = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, i: 0 };
  for (let i = 0, q = 0; i < n; i += 3, q += 9) {
    const ax = p[q], ay = p[q + 1], az = p[q + 2], bx = p[q + 3], by = p[q + 4], bz = p[q + 5], cx = p[q + 6], cy = p[q + 7], cz = p[q + 8];
    f.x = (ax + bx + cx) / 3; f.y = (ay + by + cy) / 3; f.z = (az + bz + cz) / 3;
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    f.nx = nx / L; f.ny = ny / L; f.nz = nz / L; f.i = i / 3;
    const c = lin(fn(f));
    const h = Math.sin(i * 12.9898 + f.x * 7.1 + f.z * 3.3) * 43758.5453, j = 1 + ((h - Math.floor(h)) - 0.5) * 2 * jit;
    for (let k = 0; k < 9; k += 3) {
      col[q + k] = c[0] * j; col[q + k + 1] = c[1] * j; col[q + k + 2] = c[2] * j;
    }
    for (let k = 0; k < 3; k++) {
      fx[(i + k) * 2] = glow;
      if (wave) fx[(i + k) * 2 + 1] = wave(p[q + k * 3], p[q + k * 3 + 1], p[q + k * 3 + 2]);
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('fx', new THREE.BufferAttribute(fx, 2));
  return g;
}

/** einfarbig (mit kleinem Unterschied je Fläche) */
export function solid(g0: Geo, hex: number, jit = 0.02): Geo {
  const g = raw(g0), p = g.attributes.position.array as Float32Array, n = p.length / 3, c = lin(hex);
  const col = new Float32Array(n * 3);
  for (let i = 0, q = 0; i < n; i += 3, q += 9) {
    const h = Math.sin(i * 12.9898 + ((p[q] + p[q + 3] + p[q + 6]) / 3) * 7.1 + ((p[q + 2] + p[q + 5] + p[q + 8]) / 3) * 3.3) * 43758.5453;
    const j = 1 + ((h - Math.floor(h)) - 0.5) * 2 * jit, r = c[0] * j, gr = c[1] * j, b = c[2] * j;
    for (let k = 0; k < 9; k += 3) {
      col[q + k] = r; col[q + k + 1] = gr; col[q + k + 2] = b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('fx', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
/** leuchtend: k 0..1 = Fenster/Laternen (abends), 2 = LED (immer) */
export const lit = (g: Geo, hex: number, k = 1) => face(g, () => hex, 0, k);
/** senkrechter Verlauf je Eckpunkt, z. B. unten dunkler: wirkt wie Schatten am Boden */
export function grad(g0: Geo, lo: number, hi: number, y0: number, y1: number, glow = 0): Geo {
  const g = raw(g0), p = g.attributes.position, n = p.count;
  const col = new Float32Array(n * 3), fx = new Float32Array(n * 2);
  tc.setHex(lo); tc2.setHex(hi);
  for (let i = 0; i < n; i++) {
    const k = Math.max(0, Math.min(1, (p.getY(i) - y0) / (y1 - y0)));
    col[i * 3] = tc.r + (tc2.r - tc.r) * k; col[i * 3 + 1] = tc.g + (tc2.g - tc.g) * k; col[i * 3 + 2] = tc.b + (tc2.b - tc.b) * k;
    fx[i * 2] = glow;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('fx', new THREE.BufferAttribute(fx, 2));
  return g;
}

const tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), te = new THREE.Euler(), tp = new THREE.Vector3(), tsv = new THREE.Vector3();
/** verschieben, drehen, skalieren */
export function at(g: Geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s: number | V3 = 1): Geo {
  strip(g);
  const sv = Array.isArray(s) ? tsv.set(...s) : tsv.set(s, s, s);
  tm.compose(tp.set(x, y, z), tq.setFromEuler(te.set(rx, ry, rz)), sv);
  g.applyMatrix4(tm);
  // gespiegelt: Dreiecke umdrehen, sonst zeigt die Fläche nach innen
  if (sv.x * sv.y * sv.z < 0) flip(g);
  return g;
}
export function flip(g: Geo) {
  if (g.index) {
    const a = g.index.array as Uint16Array;
    for (let i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1], a[i]];
    return g;
  }
  for (const k of Object.keys(g.attributes)) {
    const b = g.attributes[k] as THREE.BufferAttribute, sz = b.itemSize, a = b.array as Float32Array;
    for (let i = 0; i < b.count; i += 3) for (let q = 0; q < sz; q++) [a[i * sz + q], a[(i + 1) * sz + q]] = [a[(i + 1) * sz + q], a[i * sz + q]];
  }
  return g;
}

export function join(parts: Geo[]): Geo {
  let n = 0;
  for (const g of parts) {
    if (g.index || !g.attributes.fx) throw new Error('kit.join: Teil ohne Farbe');
    n += g.attributes.position.count;
  }
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), K = new Float32Array(n * 3), F = new Float32Array(n * 2);
  let o = 0;
  for (const g of parts) {
    const a = g.attributes;
    P.set(a.position.array as Float32Array, o * 3); K.set(a.color.array as Float32Array, o * 3); F.set(a.fx.array as Float32Array, o * 2);
    o += a.position.count;
  }
  for (let q = 0; q < n * 3; q += 9) {
    const ux = P[q + 3] - P[q], uy = P[q + 4] - P[q + 1], uz = P[q + 5] - P[q + 2], vx = P[q + 6] - P[q], vy = P[q + 7] - P[q + 1], vz = P[q + 8] - P[q + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    N[q] = N[q + 3] = N[q + 6] = nx / L; N[q + 1] = N[q + 4] = N[q + 7] = ny / L; N[q + 2] = N[q + 5] = N[q + 8] = nz / L;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.BufferAttribute(K, 3));
  g.setAttribute('fx', new THREE.BufferAttribute(F, 2));
  return g;
}

/**
 * Vorlage für den gefasten Quader: je Eckpunkt Vorzeichen x, y, z und auf welcher Fläche (0 = x, 1 = y, 2 = z) er liegt,
 * schon richtig herum gedreht. So ist jeder Quader nur noch eine Multiplikation.
 */
const BEVEL = (() => {
  const out: number[] = [];
  type P4 = [number, number, number, number];
  const xyz = (p: P4): V3 => [p[0] * (p[3] === 0 ? 1 : 0.8), p[1] * (p[3] === 1 ? 1 : 0.8), p[2] * (p[3] === 2 ? 1 : 0.8)];
  const P = (sx: number, sy: number, sz: number, a: number): P4 => [sx, sy, sz, a];
  const tri = (pa: P4, pb: P4, pe: P4) => {
    const a = xyz(pa), b = xyz(pb), e = xyz(pe);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = e[0] - a[0], vy = e[1] - a[1], vz = e[2] - a[2];
    const s = (uy * vz - uz * vy) * (a[0] + b[0] + e[0]) + (uz * vx - ux * vz) * (a[1] + b[1] + e[1]) + (ux * vy - uy * vx) * (a[2] + b[2] + e[2]);
    if (s < 0) out.push(...pa, ...pe, ...pb);
    else out.push(...pa, ...pb, ...pe);
  };
  const quad = (a: P4, b: P4, e: P4, f: P4) => { tri(a, b, e); tri(a, e, f); };
  for (const s of [-1, 1]) {
    quad(P(s, -1, -1, 0), P(s, 1, -1, 0), P(s, 1, 1, 0), P(s, -1, 1, 0));
    quad(P(-1, s, -1, 1), P(1, s, -1, 1), P(1, s, 1, 1), P(-1, s, 1, 1));
    quad(P(-1, -1, s, 2), P(1, -1, s, 2), P(1, 1, s, 2), P(-1, 1, s, 2));
  }
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    quad(P(a, b, -1, 0), P(a, b, 1, 0), P(a, b, 1, 1), P(a, b, -1, 1));
    quad(P(a, -1, b, 0), P(a, 1, b, 0), P(a, 1, b, 2), P(a, -1, b, 2));
    quad(P(-1, a, b, 1), P(1, a, b, 1), P(1, a, b, 2), P(-1, a, b, 2));
    for (const e of [-1, 1]) tri(P(a, b, e, 0), P(a, b, e, 1), P(a, b, e, 2));
  }
  return Int8Array.from(out);
})();

const UNIT = new THREE.BoxGeometry(1, 1, 1).toNonIndexed().attributes.position.array as Float32Array;
/** Quader mit gefasten Kanten (c = Fase): die Kanten fangen Licht, wirkt sofort hochwertiger als ein nackter Würfel */
export function cbox(w: number, h: number, d: number, c = 0.05): Geo {
  const X = w / 2, Y = h / 2, Z = d / 2;
  c = Math.min(c, X * 0.9, Y * 0.9, Z * 0.9); // sehr kleine Fasen sieht man beim Fahren nicht: einfacher Quader spart viel
  if (c <= 0.031) {
    const a = new Float32Array(108);
    for (let i = 0; i < 108; i += 3) {
      a[i] = UNIT[i] * w; a[i + 1] = UNIT[i + 1] * h; a[i + 2] = UNIT[i + 2] * d;
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(a, 3)) as Geo;
  }
  const n = BEVEL.length / 4, a = new Float32Array(n * 3);
  for (let i = 0, q = 0; i < a.length; i += 3, q += 4) {
    const f = BEVEL[q + 3];
    a[i] = BEVEL[q] * (f === 0 ? X : X - c); a[i + 1] = BEVEL[q + 1] * (f === 1 ? Y : Y - c); a[i + 2] = BEVEL[q + 2] * (f === 2 ? Z : Z - c);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(a, 3)) as Geo;
}

/** Quader (gefast) an eine Stelle: x, z = Mitte, y = Unterkante */
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, c = 0.04, ry = 0, rz = 0, rx = 0) =>
  solid(at(cbox(w, h, d, c), x, y + h / 2, z, rx, ry, rz), hex);

const vz = new THREE.Vector3(0, 0, 1), bd = new THREE.Vector3(), bq = new THREE.Quaternion(), bm = new THREE.Matrix4();
/** Stangen-Vorlagen je Seitenzahl: Radius 1, Länge 1 entlang z */
const RODS = new Map<number, Float32Array>();
/** Balken (eckig) oder Stange (n ≥ 5 Seiten) von a nach b */
export function bar(a: V3, b: V3, w: number, hex: number, n = 4, h = w): Geo {
  bd.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const L = bd.length();
  let p: Float32Array;
  if (n === 4) p = cbox(w, h, L, Math.min(w, h) * 0.18).attributes.position.array as Float32Array;
  else {
    let u = RODS.get(n);
    if (!u) RODS.set(n, (u = new THREE.CylinderGeometry(1, 1, 1, n).rotateX(Math.PI / 2).toNonIndexed().attributes.position.array as Float32Array));
    p = new Float32Array(u.length);
    for (let i = 0; i < u.length; i += 3) {
      p[i] = (u[i] * w) / 2; p[i + 1] = (u[i + 1] * w) / 2; p[i + 2] = u[i + 2] * L;
    }
  }
  const e = bm.makeRotationFromQuaternion(bq.setFromUnitVectors(vz, bd.normalize())).elements;
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, mz = (a[2] + b[2]) / 2;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    p[i] = e[0] * x + e[4] * y + e[8] * z + mx; p[i + 1] = e[1] * x + e[5] * y + e[9] * z + my; p[i + 2] = e[2] * x + e[6] * y + e[10] * z + mz;
  }
  return solid(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)) as Geo, hex);
}

/** Rohr entlang von Punkten (Lichterkette, Seil, Geländer) */
export function tube(pts: V3[], r: number, hex: number, n = 5, glow = 0): Geo {
  const parts: Geo[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const g = bar(pts[i], pts[i + 1], r * 2, hex, n);
    if (glow) (g.attributes.fx.array as Float32Array).forEach((_, k, a) => { if (k % 2 === 0) a[k] = glow; });
    parts.push(g);
  }
  return parts.length === 1 ? parts[0] : join(parts);
}

/** Prisma: Umriss in der xy-Ebene, in z ausgezogen (Tiefe d, mittig) */
export function prism(pts: [number, number][], d: number): Geo {
  const sh = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  return g;
}

/** Drehkörper aus (Radius, Höhe)-Punkten */
export const lathe = (pts: [number, number][], n = 8) => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), n);

/**
 * Weiches Schneekissen: rechteckige Platte w × d (Mitte im Ursprung, Unterseite y = 0), oben gewölbt, die Ränder rund
 * und unregelmäßig überhängend. Liegt auf Dächern, Simsen, Stämmen.
 */
export function pillow(w: number, d: number, th: number, seed = 1, nx = 6, nz = 3, drip = 0.35): Geo {
  const r = rng(seed * 7919 + 13);
  const X = nx + 2, Z = nz + 2;
  const xs = [0, 0.03, ...Array.from({ length: nx - 1 }, (_, i) => (i + 1) / nx), 0.97, 1].map((t) => (t - 0.5) * w);
  const zs = [0, 0.05, ...Array.from({ length: nz - 1 }, (_, i) => (i + 1) / nz), 0.95, 1].map((t) => (t - 0.5) * d);
  const P: V3[][] = [];
  for (let i = 0; i <= X; i++) {
    P.push([]);
    for (let j = 0; j <= Z; j++) {
      const ei = i === 0 || i === X, ej = j === 0 || j === Z;
      const e2 = i === 1 || i === X - 1 || j === 1 || j === Z - 1;
      const k = ei || ej ? 0 : e2 ? 0.74 : 1;
      const jx = ei || ej ? 0 : (r() - 0.5) * (w / nx) * 0.35, jz = ei || ej ? 0 : (r() - 0.5) * (d / nz) * 0.3;
      const over = 0.06;
      P[i].push([
        xs[i] + jx + (ei ? (i ? over : -over) : 0), k * th * (0.88 + r() * 0.24) + (k === 0 ? th * 0.3 : 0),
        zs[j] + jz + (ej ? (j ? over : -over) : 0),
      ]);
    }
  }
  const pos: number[] = [];
  const quad = (a: V3, b: V3, c: V3, e: V3) => pos.push(...a, ...b, ...c, ...a, ...c, ...e);
  for (let i = 0; i < X; i++) for (let j = 0; j < Z; j++) quad(P[i][j], P[i][j + 1], P[i + 1][j + 1], P[i + 1][j]);
  // Rand: hängt unregelmäßig über
  const rim: V3[] = [];
  for (let i = 0; i < X; i++) rim.push(P[i][0]);
  for (let j = 0; j < Z; j++) rim.push(P[X][j]);
  for (let i = X; i > 0; i--) rim.push(P[i][Z]);
  for (let j = Z; j > 0; j--) rim.push(P[0][j]);
  const low = rim.map((p, i): V3 => [p[0] * 0.985, -th * drip * (i % 2 ? 0.35 + r() * 0.5 : 0.8 + r() * 0.6), p[2] * 0.985]);
  for (let i = 0; i < rim.length; i++) {
    const k = (i + 1) % rim.length;
    quad(rim[i], rim[k], low[k], low[i]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return face(g, (f) => (f.ny > 0.8 ? C.snow : f.ny > 0.35 ? 0xe9f1fe : C.snowB), 0.012);
}

/** Eiszapfen-Reihe entlang x (Länge w), hängt von y = 0 nach unten */
export function icicles(w: number, n: number, len: number, seed = 1): Geo {
  const r = rng(seed * 31 + 7), parts: Geo[] = [];
  for (let i = 0; i < n; i++) {
    const L = len * (0.4 + r() * 0.8), g = new THREE.ConeGeometry(0.05 + L * 0.05, L, 4);
    parts.push(solid(at(g, ((i + 0.5 + (r() - 0.5) * 0.7) / n - 0.5) * w, -L / 2, 0, Math.PI), 0xcfeaff, 0.04));
  }
  return join(parts);
}

/** Kantiger Fels (konvexe Hülle): oben Schnee, unten kühl und dunkler. Mitte unten im Ursprung */
export function rock(seed: number, w: number, h: number, d: number, col: number = C.stone, snow = 0.5, n = 15): Geo {
  const r = rng(seed * 104729 + 5);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 * 2.4 + r() * 0.8, y = r() < 0.4 ? 0 : 0.25 + r() * 0.75;
    const rad = Math.sqrt(1 - Math.pow(y, 2.2)) * (0.78 + r() * 0.3) + 0.12;
    pts.push(new THREE.Vector3(Math.cos(a) * rad * w * 0.5, y * h, Math.sin(a) * rad * d * 0.5));
  }
  const g = new ConvexGeometry(pts);
  const lo = shade(col, -0.28), hi = shade(col, 0.1);
  return face(g, (f) => (f.ny > snow ? C.snow : f.ny > snow - 0.16 ? C.snowB : mixHex(lo, hi, Math.max(0, Math.min(1, f.y / h + f.nx * 0.18)))), 0.035);
}

/** glimmende Kugel (Lampion, Lichterkette) */
export const bulb = (x: number, y: number, z: number, r: number, hex: number = C.glassHot, k = 1.4) => lit(at(new THREE.IcosahedronGeometry(r, 0), x, y, z), hex, k);

export { rng };

export type V = V3;
/** Kegel mit Fuß bei (x, y, z), geneigt */
export const cone = (r: number, h: number, n: number, x: number, y: number, z: number, rx = 0, rz = 0) => new THREE.ConeGeometry(r, h, n).rotateX(rx).rotateZ(rz).translate(x, y + h * 0.35, z);
