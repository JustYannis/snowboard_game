// Werkzeuge für die Low-Poly-Modelle (7.4): gefaste Kanten, Farbverläufe, Schneehauben, Felsen, Leuchten.
// Jede Geometrie trägt Farbe je Eckpunkt und "fx": x = Leuchten (0..1 Fenster und Laternen, hängt an der Tageszeit;
// 2 = LED, leuchtet immer), y = Bewegung im Wind (Fahnen, Baumspitzen).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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

/** auf unindizierte Dreiecke ohne uv bringen */
function raw(g: Geo): Geo {
  const o = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'color' && k !== 'fx') o.deleteAttribute(k);
  return o;
}

export interface FaceInfo { x: number; y: number; z: number; nx: number; ny: number; nz: number; i: number }
const pa = new THREE.Vector3(), pb = new THREE.Vector3(), pc = new THREE.Vector3(), pn = new THREE.Vector3();

/** je Dreieck einfärben: fn bekommt Mitte und Normale. jit = zufälliger Helligkeitsunterschied der Flächen */
export function face(g0: Geo, fn: (f: FaceInfo) => number, jit = 0.02, glow = 0, wave: ((x: number, y: number, z: number) => number) | null = null): Geo {
  const g = raw(g0), p = g.attributes.position, n = p.count;
  const col = new Float32Array(n * 3), fx = new Float32Array(n * 2);
  const f: FaceInfo = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, i: 0 };
  for (let i = 0; i < n; i += 3) {
    pa.fromBufferAttribute(p, i); pb.fromBufferAttribute(p, i + 1); pc.fromBufferAttribute(p, i + 2);
    f.x = (pa.x + pb.x + pc.x) / 3; f.y = (pa.y + pb.y + pc.y) / 3; f.z = (pa.z + pb.z + pc.z) / 3;
    pn.copy(pb).sub(pa).cross(tcv.copy(pc).sub(pa)).normalize();
    f.nx = pn.x; f.ny = pn.y; f.nz = pn.z; f.i = i / 3;
    tc.setHex(fn(f));
    const h = Math.sin(i * 12.9898 + f.x * 7.1 + f.z * 3.3) * 43758.5453, j = 1 + ((h - Math.floor(h)) - 0.5) * 2 * jit;
    for (let k = 0; k < 3; k++) {
      col[(i + k) * 3] = tc.r * j; col[(i + k) * 3 + 1] = tc.g * j; col[(i + k) * 3 + 2] = tc.b * j;
      fx[(i + k) * 2] = glow;
      if (wave) fx[(i + k) * 2 + 1] = wave(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('fx', new THREE.BufferAttribute(fx, 2));
  return g;
}
const tcv = new THREE.Vector3();

/** einfarbig (mit kleinem Unterschied je Fläche) */
export const solid = (g: Geo, hex: number, jit = 0.02) => face(g, () => hex, jit);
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
  for (const g of parts) {
    if (g.index) throw new Error('kit.join: Teil ohne Farbe');
    if (g.attributes.normal) g.deleteAttribute('normal');
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

/** Quader mit gefasten Kanten (c = Fase): die Kanten fangen Licht, wirkt sofort hochwertiger als ein nackter Würfel */
export function cbox(w: number, h: number, d: number, c = 0.05): Geo {
  const X = w / 2, Y = h / 2, Z = d / 2;
  c = Math.min(c, X * 0.9, Y * 0.9, Z * 0.9); // sehr kleine Fasen sieht man beim Fahren nicht: einfacher Quader spart viel
  if (c <= 0.031) return new THREE.BoxGeometry(w, h, d);
  // je Ecke drei Punkte: auf der x-, y- und z-Fläche
  const P = (sx: number, sy: number, sz: number, a: number): V3 => [sx * (a === 0 ? X : X - c), sy * (a === 1 ? Y : Y - c), sz * (a === 2 ? Z : Z - c)];
  const pos: number[] = [];
  const tri = (a: V3, b: V3, e: V3) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = e[0] - a[0], vy = e[1] - a[1], vz = e[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = a[0] + b[0] + e[0], my = a[1] + b[1] + e[1], mz = a[2] + b[2] + e[2];
    if (nx * mx + ny * my + nz * mz < 0) pos.push(...a, ...e, ...b);
    else pos.push(...a, ...b, ...e);
  };
  const quad = (a: V3, b: V3, e: V3, f: V3) => { tri(a, b, e); tri(a, e, f); };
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
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Quader (gefast) an eine Stelle: x, z = Mitte, y = Unterkante */
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, c = 0.04, ry = 0, rz = 0, rx = 0) =>
  solid(at(cbox(w, h, d, c), x, y + h / 2, z, rx, ry, rz), hex);

const vz = new THREE.Vector3(0, 0, 1);
/** Balken (eckig) oder Stange (n ≥ 5 Seiten) von a nach b */
export function bar(a: V3, b: V3, w: number, hex: number, n = 4, h = w): Geo {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va), L = d.length();
  let g: Geo;
  if (n === 4) g = cbox(w, h, L, Math.min(w, h) * 0.18);
  else {
    g = new THREE.CylinderGeometry(w / 2, w / 2, L, n);
    g.rotateX(Math.PI / 2);
  }
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(vz, d.normalize()));
  g.translate((va.x + vb.x) / 2, (va.y + vb.y) / 2, (va.z + vb.z) / 2);
  return solid(g, hex);
}

/** Rohr entlang von Punkten (Lichterkette, Seil, Geländer) */
export function tube(pts: V3[], r: number, hex: number, n = 5, glow = 0): Geo {
  const parts: Geo[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const g = bar(pts[i], pts[i + 1], r * 2, hex, n);
    if (glow) (g.attributes.fx.array as Float32Array).forEach((_, k, a) => { if (k % 2 === 0) a[k] = glow; });
    parts.push(g);
  }
  return parts.length === 1 ? parts[0] : mergeGeometries(parts)!;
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
    parts.push(at(g, ((i + 0.5 + (r() - 0.5) * 0.7) / n - 0.5) * w, -L / 2, 0, Math.PI));
  }
  return solid(mergeGeometries(parts.map(raw))!, 0xcfeaff, 0.04);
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
