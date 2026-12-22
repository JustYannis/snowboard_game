// Natur: Fichten in mehreren Wuchsformen, Lärchen, junge Bäume, Stümpfe, Baumstämme, Felsen, Büsche.
import * as THREE from 'three';
import { C, Geo, at, face, grad, join, mixHex, pillow, rng, rock, shade, solid, V, cone } from './kit';

export interface TreeCols { cones: [number, number, number]; cap: number; trunk: number }

/**
 * Ein Astkranz: zackiger, hängender Saum mit Schnee obenauf. Innen beginnt er am Stamm (Höhe y1), außen hängt er
 * bis y0. Die Zacken sind verschieden lang, der Schnee liegt nur auf der oberen Hälfte.
 */
function skirt(r: () => number, y0: number, y1: number, rad: number, n: number, col: number, under: number, cap: number, snowK: number): Geo[] {
  const hem: V[] = [], mid: V[] = [], top: V = [0, y1, 0];
  const rot = r() * Math.PI * 2;
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i / (n * 2)) * Math.PI * 2, tip = i % 2 === 0;
    const k = tip ? 0.92 + r() * 0.2 : 0.62 + r() * 0.08;
    const y = tip ? y0 - (y1 - y0) * (0.02 + r() * 0.1) : y0 + (y1 - y0) * 0.16;
    hem.push([Math.cos(a) * rad * k, y, Math.sin(a) * rad * k]);
    const km = tip ? 0.56 * (0.85 + r() * 0.4) * snowK + 0.12 : 0.34 * snowK + 0.1;
    // Punkt auf der Linie Spitze → Saum
    mid.push([hem[i][0] * km, y1 + (hem[i][1] - y1) * km * 0.94, hem[i][2] * km]);
  }
  const snow: number[] = [], green: number[] = [], bot: number[] = [];
  const m = n * 2;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    snow.push(...top, ...mid[j], ...mid[i]);
    green.push(...mid[i], ...mid[j], ...hem[j], ...mid[i], ...hem[j], ...hem[i]);
    bot.push(...hem[i], ...hem[j], 0, y0 + (y1 - y0) * 0.3, 0);
  }
  const mk = (p: number[]) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)) as Geo;
  const hi = shade(col, 0.1), lo = shade(col, -0.2);
  return [
    face(mk(snow), () => cap, 0.015),
    face(mk(green), (f) => mixHex(lo, hi, Math.max(0, Math.min(1, (f.y - y0) / (y1 - y0) + 0.25))), 0.05),
    face(mk(bot), () => under, 0.02),
  ];
}

/** Fichte: H = Höhe, R = Radius unten, k = Kränze, n = Zacken, snow = Schneemenge 0..1 */
function spruce(seed: number, H: number, R: number, k: number, n: number, snow: number, t: TreeCols): Geo {
  const lo = k < 4;
  const r = rng(seed * 6151 + 3);
  const parts: Geo[] = [];
  const base = H * 0.12;
  parts.push(grad(new THREE.CylinderGeometry(R * 0.07, R * 0.15, H * 0.4, lo ? 4 : 6, 1, true).translate(0, H * 0.2 - 0.3, 0), shade(t.trunk, -0.25), t.trunk, -0.3, H * 0.2));
  // Schneehügel um den Stamm
  if (!lo) parts.push(face(at(new THREE.IcosahedronGeometry(R * 0.42, 0), 0, -R * 0.1, 0, 0.3, 0.5, 0, [1.25, 0.42, 1.25]), (f) => (f.ny > 0.2 ? C.snow : C.snowB)));
  for (let i = 0; i < k; i++) {
    const f = i / (k - 1 || 1);
    const y0 = base + (H - base) * Math.pow(f, 0.92) * 0.8, h = (H - base) * (0.36 - f * 0.1) * (k < 4 ? 1.55 : 1);
    const rad = R * (1 - f * 0.74) * (0.94 + r() * 0.12);
    const col = f < 0.4 ? mixHex(t.cones[0], t.cones[1], f / 0.4) : mixHex(t.cones[1], t.cones[2], (f - 0.4) / 0.6);
    const g = skirt(r, y0, Math.min(H, y0 + h), rad, Math.max(5, Math.round(n * (1 - f * 0.25))), col, shade(col, -0.45), t.cap, snow);
    if (lo) g.pop();
    for (const q of g) parts.push(at(q, (r() - 0.5) * R * 0.05, 0, (r() - 0.5) * R * 0.05));
  }
  return join(parts);
}

/** Baumarten. lo = weit weg (viel weniger Dreiecke) */
export const TREES: Record<string, (t: TreeCols, lo: boolean) => Geo> = {
  /** schlanke, hohe Bergfichte */
  spruceA: (t, lo) => (lo ? spruce(1, 7.4, 1.75, 3, 4, 0.9, t) : spruce(1, 7.4, 1.75, 6, 7, 0.95, t)),
  /** breite Fichte */
  spruceB: (t, lo) => (lo ? spruce(2, 6.2, 2.2, 3, 4, 0.9, t) : spruce(2, 6.2, 2.2, 5, 8, 0.9, t)),
  /** tief verschneit, etwas geneigt */
  spruceC: (t, lo) => at(lo ? spruce(3, 5.4, 1.9, 3, 4, 1.35, t) : spruce(3, 5.4, 1.9, 5, 7, 1.4, t), 0, 0, 0, 0.03, 0, -0.045),
  /** junger Baum */
  sapling: (t, lo) => (lo ? spruce(4, 2.6, 0.95, 2, 4, 1, t) : spruce(4, 2.6, 0.95, 4, 6, 1.05, t)),
};

/** abgestorbener Baum mit Aststummeln und Schnee auf den Ästen */
export function deadTree(): Geo {
  const r = rng(91), parts: Geo[] = [];
  parts.push(grad(at(new THREE.CylinderGeometry(0.06, 0.3, 5.2, 6), 0, 2.5, 0, 0.05, 0, 0.06), shade(C.bark, -0.2), C.barkL, 0, 5));
  for (let i = 0; i < 7; i++) {
    const y = 1.6 + i * 0.5, a = i * 2.3, L = 1.5 - i * 0.13, up = 0.35 + r() * 0.4;
    const g = new THREE.CylinderGeometry(0.025, 0.07, L, 5).translate(0, L / 2, 0);
    parts.push(solid(at(g, 0, y, 0, 0, 0, 0).rotateZ(0), C.barkL));
    parts[parts.length - 1].translate(0, -y, 0).rotateZ(Math.PI / 2 - up).rotateY(a).translate(0.06, y, 0);
    const s = pillow(L * 0.7, 0.14, 0.09, i, 3, 1).translate(L * 0.5, 0.05, 0).rotateZ(up * 0.99).rotateY(a).translate(0.06, y, 0);
    parts.push(s);
  }
  return join(parts);
}

/** Baumstumpf mit Jahresringen und Schneehaube */
export function stump(): Geo {
  const parts: Geo[] = [];
  parts.push(grad(new THREE.CylinderGeometry(0.42, 0.62, 0.8, 9).translate(0, 0.25, 0), shade(C.bark, -0.25), C.barkL, -0.1, 0.65));
  parts.push(solid(new THREE.CylinderGeometry(0.4, 0.42, 0.04, 9).translate(0, 0.66, 0), C.cut));
  parts.push(solid(new THREE.CylinderGeometry(0.22, 0.22, 0.045, 9).translate(0, 0.67, 0), C.cutD));
  parts.push(at(pillow(0.62, 0.5, 0.16, 4, 3, 2), 0.08, 0.68, 0.1, 0, 0.4));
  for (let i = 0; i < 4; i++) parts.push(solid(cone(0.16, 0.7, 5, 0.48 * Math.cos(i * 1.7), 0.02, 0.48 * Math.sin(i * 1.7), 0.5 * Math.sin(i * 1.7), -0.5 * Math.cos(i * 1.7)), C.bark));
  return join(parts);
}

/** Baumstamm entlang z, Länge 1 (wird gestreckt), Radius R: Rinde mit Kerben, helle Schnittflächen */
export function logPiece(R: number, L: number, seed = 1, snow = true, n = 9, rough = false): Geo[] {
  const r = rng(seed * 733 + 1), parts: Geo[] = [];
  const segs = rough ? 1 : Math.max(1, Math.round(L / 2.6)), pos: number[] = [];
  const ring = (z: number, k: number): V[] => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2, q = R * k * (0.94 + r() * 0.12);
    return [Math.cos(a) * q, Math.sin(a) * q, z];
  });
  const rings = Array.from({ length: segs + 1 }, (_, i) => ring(-L / 2 + (L * i) / segs, i === 0 || i === segs ? 0.97 : 1));
  for (let i = 0; i < segs; i++) for (let j = 0; j < n; j++) {
    const a = rings[i][j], b = rings[i][(j + 1) % n], c = rings[i + 1][(j + 1) % n], d = rings[i + 1][j];
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  parts.push(face(g, (f) => mixHex(shade(C.bark, -0.18), C.barkL, Math.max(0, Math.min(1, 0.5 + f.ny * 0.5))), 0.07));
  for (const s of [-1, 1]) {
    const disc = (q: number, o: number, hex: number) => parts.push(at(solid(new THREE.CircleGeometry(R * q, n), hex), 0, 0, s * (L / 2 + o), 0, s > 0 ? 0 : Math.PI));
    disc(0.95, 0.004, C.cut);
    disc(0.62, 0.016, C.cutD);
    disc(0.34, 0.028, C.cut);
  }
  if (snow) parts.push(at(pillow(R * 1.25, L * 0.94, R * 0.34, seed, 3, rough ? 4 : Math.max(3, Math.round(L / 1.3)), 0.5), 0, R * 0.86, 0));
  return parts;
}

/** Stapel dicker Stämme quer zur Fahrt, über den man springt: w = Breite, d = Tiefe, eave/ridge = Höhen wie im Element */
export function logPile(w: number, d: number, eave: number, ridge: number, seed: number): Geo[] {
  const parts: Geo[] = [];
  const R = Math.max(0.34, Math.min(0.72, d / 13)), rowH = R * 1.72;
  const top = (z: number) => eave + (ridge - eave) * (1 - Math.abs(z) / (d / 2));
  let q = seed;
  for (let row = 0; ; row++) {
    const y = R * 0.9 + row * rowH;
    const zs: number[] = [];
    for (let z = -d / 2 + R + (row % 2 ? R : 0); z <= d / 2 - R + 0.01; z += R * 2.02) if (y + R <= top(z) + R * 0.75) zs.push(z);
    if (!zs.length) break;
    zs.forEach((z) => {
      const over = y + rowH + R > top(z) + R * 0.75;
      const k = (((q = (q * 16807 + 11) % 2147483647) % 1000) / 1000 - 0.5) * 0.7;
      for (const g of logPiece(R, w - 0.4 + k, q % 97, over, 7, true)) parts.push(at(g, k * 0.4, y, z, 0, Math.PI / 2, 0));
    });
    if (row > 8) break;
  }
  // Pfosten halten den Stapel
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    parts.push(solid(new THREE.CylinderGeometry(0.13, 0.17, eave + 1.7, 7).translate(sx * w * 0.36, eave / 2 + 0.1, sz * (d / 2 + 0.1)), C.wood));
    parts.push(at(pillow(0.3, 0.3, 0.12, 5 + sx, 2, 2), sx * w * 0.36, eave + 0.94, sz * (d / 2 + 0.1)));
  }
  return parts;
}

/** Felsgruppe, über die man springt */
export function rockPile(w: number, d: number, eave: number, ridge: number, seed: number): Geo[] {
  const r = rng(seed + 9), parts: Geo[] = [];
  parts.push(at(rock(seed % 991, w * 0.9, ridge * 1.02, d * 0.95, 0x7f8bab, 0.52, 18), 0, -0.1, 0));
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.4, k = 0.42 + r() * 0.12;
    const s = eave * (0.75 + r() * 0.5);
    parts.push(at(rock((seed % 877) + i * 7, s * 1.7, s, s * 1.5, i % 2 ? 0x8d97b5 : 0x74809f, 0.5, 12), Math.cos(a) * w * k, -0.15, Math.sin(a) * d * k, 0, r() * 6));
  }
  return parts;
}

export const ROCKS: Record<string, () => Geo> = {
  rockS: () => join([at(rock(11, 1.7, 0.95, 1.4, 0x8993b2, 0.5, 12), 0, -0.1, 0), at(rock(12, 0.8, 0.5, 0.7, 0x7681a1, 0.5, 10), 1.0, -0.08, 0.45)]),
  rockM: () => join([at(rock(21, 3.4, 2.4, 2.8, 0x8490b1, 0.5, 16), 0, -0.2, 0), at(rock(22, 1.8, 1.2, 1.7, 0x929cba, 0.5, 13), 1.8, -0.15, 0.7), at(rock(23, 1.3, 0.8, 1.2, 0x717c9d, 0.5, 11), -1.5, -0.1, 1)]),
  /** hoher Felszahn */
  spire: () => join([
    at(rock(31, 4.2, 9.5, 3.6, 0x7b87a9, 0.42, 20), 0, -0.6, 0, 0, 0, 0.08),
    at(rock(32, 3.4, 5.6, 3, 0x8a95b4, 0.45, 16), 2.2, -0.5, 0.4, 0, 1, -0.12),
    at(rock(33, 2.8, 3.4, 2.6, 0x6e799b, 0.45, 14), -2.1, -0.4, 0.8, 0, 2, 0.1),
    at(rock(34, 1.7, 1.3, 1.5, 0x929cba, 0.5, 12), 0.6, -0.2, 2.4),
  ]),
  /** breite Felswand */
  cliff: () => join([
    at(rock(41, 7.5, 6.2, 4.2, 0x7f8bac, 0.46, 22), 0, -0.8, 0),
    at(rock(42, 5, 4.3, 3.6, 0x8c97b6, 0.46, 17), 4.6, -0.7, 0.5, 0, 0.7),
    at(rock(43, 4.4, 3.4, 3.4, 0x727d9f, 0.46, 16), -4.4, -0.6, 0.6, 0, 2.1),
    at(rock(44, 2.2, 1.7, 2, 0x929cba, 0.5, 12), 1.6, -0.3, 2.6),
    at(rock(45, 1.6, 1.1, 1.5, 0x7681a1, 0.5, 11), -1.9, -0.2, 2.8),
  ]),
};

/** verschneiter Busch */
export function bush(lo = false): Geo {
  const parts: Geo[] = [];
  for (const [x, z, s, i] of [[0, 0, 0.8, 1], [0.7, 0.2, 0.55, 2], [-0.6, 0.35, 0.5, 3]] as const) {
    parts.push(face(at(new THREE.IcosahedronGeometry(s, lo ? 0 : 1), x, s * 0.45, z, i, i * 2, 0, [1, 0.8, 1]), (f) => (f.ny > 0.35 ? C.snow : f.ny > 0.12 ? C.snowB : 0x2c6e5b), 0.05));
  }
  return join(parts);
}

/** Reh: steht am Waldrand und schaut */
export function deer(): Geo {
  const p: Geo[] = [], F = 0xa9673b, D = 0x7d4526, L = 0xe9cfa9;
  p.push(face(at(new THREE.IcosahedronGeometry(0.5, 1), 0, 1.15, 0, 0, 0, 0, [0.62, 0.66, 1.25]), (f) => (f.ny < -0.45 ? L : f.ny > 0.55 ? shade(F, -0.12) : F), 0.04));
  for (const [x, z] of [[-0.18, 0.42], [0.18, 0.42], [-0.18, -0.42], [0.18, -0.42]] as const) p.push(solid(new THREE.CylinderGeometry(0.075, 0.045, 0.55, 5).translate(x, 0.78, z), F), solid(new THREE.CylinderGeometry(0.045, 0.04, 0.6, 5).translate(x, 0.26, z + 0.02), D));
  p.push(at(solid(new THREE.CylinderGeometry(0.11, 0.2, 0.75, 6), F), 0, 1.62, 0.62, 0.5));
  p.push(face(at(new THREE.IcosahedronGeometry(0.2, 1), 0, 2.02, 0.86, 0.25, 0, 0, [0.8, 0.85, 1.35]), (f) => (f.z > 1.0 ? D : F), 0.03));
  for (const s of [-1, 1]) {
    p.push(at(solid(new THREE.ConeGeometry(0.07, 0.3, 4), F), s * 0.2, 2.2, 0.74, -0.2, 0, -s * 1.0), solid(new THREE.IcosahedronGeometry(0.03, 0).translate(s * 0.14, 2.06, 0.98), 0x1b1446));
    for (const [a, b] of [[[0.07, 2.17, 0.76], [0.2, 2.5, 0.66]], [[0.2, 2.5, 0.66], [0.17, 2.82, 0.74]], [[0.2, 2.5, 0.66], [0.38, 2.68, 0.72]], [[0.12, 2.32, 0.72], [0.17, 2.45, 0.92]]] as const) {
      const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const g = new THREE.CylinderGeometry(0.018, 0.028, d, 4).rotateX(Math.PI / 2);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(s * (b[0] - a[0]), b[1] - a[1], b[2] - a[2]).normalize()));
      g.translate((s * (a[0] + b[0])) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      p.push(solid(g, 0xd9bd92));
    }
  }
  p.push(at(solid(new THREE.ConeGeometry(0.08, 0.24, 5), C.snow), 0, 1.34, -0.64, -2.3));
  return join(p);
}
