// Startbereich auf dem Gipfel: Starttor aus Holz, Pro-Shop, Kisten, Feuerschale, Gipfelkreuz, Fahnen.
import * as THREE from 'three';
import { C, Geo, V, at, bar, box, bulb, cbox, cone, face, grad, lathe, lit, pillow, rock, shade, solid, tube } from './kit';
import { house } from './village';

/** Starttor: dicke Holzbalken, Banner-Fläche 13,6 × 1,7 m (Mitte bei y = 5,75, z = -0.36), y0 = Bodenhöhe je Seite */
export function startGate(yL: number, yR: number): Geo[] {
  const p: Geo[] = [];
  for (const [s, y] of [[-1, yL], [1, yR]] as const) {
    const x = s * 7.7;
    p.push(at(rock(60 + s, 2.6, 1.0, 2.4, 0x8993b2, 0.5, 14), x, y - 0.3, 0));
    p.push(box(0.75, 8.1, 0.75, x, y - 0.4, 0, C.wood, 0.1));
    p.push(bar([x + s * 2.0, y - 0.2, 0.9], [x + s * 0.2, y + 4.6, 0.1], 0.36, C.woodD), bar([x - s * 0.1, y + 4.3, 0], [x - s * 2.2, y + 6.5, 0], 0.34, C.woodD));
    for (const [h, c] of [[1.35, C.pink], [2.05, C.yellow]] as const) p.push(box(0.82, 0.34, 0.82, x, y + h, 0, c, 0.05));
    p.push(at(pillow(1.05, 1.05, 0.34, 15 + s, 3, 3, 0.6), x, y + 7.7, 0));
    // Laterne innen
    p.push(bar([x - s * 0.3, y + 3.6, -0.2], [x - s * 1.0, y + 3.6, -0.2], 0.1, C.iron), at(lit(new THREE.CylinderGeometry(0.2, 0.15, 0.44, 6), C.glassHot, 1.6), x - s * 0.95, y + 3.2, -0.2), solid(new THREE.ConeGeometry(0.32, 0.26, 6).translate(x - s * 0.95, y + 3.55, -0.2), C.iron));
  }
  const y = Math.max(yL, yR);
  p.push(box(17.4, 0.6, 0.6, 0, y + 6.65, 0, C.wood, 0.09), box(16.4, 0.4, 0.44, 0, y + 4.55, 0, C.woodD, 0.06));
  for (const s of [-1, 1]) p.push(at(solid(new THREE.CylinderGeometry(0.31, 0.31, 0.06, 9).rotateZ(Math.PI / 2), C.cut), s * 8.72, y + 6.95, 0));
  // kleines Schneedach
  for (const s of [-1, 1]) p.push(at(solid(cbox(17.6, 0.14, 1.15, 0.03), C.woodD), 0, y + 7.55, s * 0.46, s * 0.55), at(pillow(17.6, 1.2, 0.34, 21 + s, 12, 2, 0.5), 0, y + 7.62, s * 0.48, s * 0.55));
  p.push(at(pillow(17.5, 0.6, 0.26, 25, 12, 2, 0.6), 0, y + 7.94, 0));
  return p;
}

export const proShop = () => house({ w: 8.4, d: 7, h1: 2.9, h2: 1.7, rise: 2.7, seed: 12, low: 'log', lowCol: 0xb87a48, wood: 0x8f5735, shut: C.pink, doorCol: C.navyL, shop: true, flower: 0xffd21f }, false);

/** Snowboards im Schnee vor dem Shop */
export function boardRack(): Geo[] {
  const p: Geo[] = [], cols = [C.pink, C.cyan, C.yellow, C.orange, 0x8a5bff, 0x3ccf7a];
  p.push(box(3.9, 0.14, 0.16, 0, 1.0, 0.1, C.wood, 0.03), box(0.16, 1.5, 0.16, -1.95, -0.4, 0.1, C.wood, 0.03), box(0.16, 1.5, 0.16, 1.95, -0.4, 0.1, C.wood, 0.03));
  cols.forEach((c, i) => {
    const sh = new THREE.Shape();
    sh.absarc(0, 1.55, 0.17, 0, Math.PI, false);
    sh.lineTo(-0.13, 0.85);
    sh.absarc(0, 0.17, 0.17, Math.PI, Math.PI * 2, false);
    sh.lineTo(0.13, 0.85);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false, curveSegments: 3 });
    p.push(at(face(g, (f) => (Math.abs(f.nz) < 0.5 ? C.white : c), 0.01), (i - 2.5) * 0.62, -0.1, -0.12, 0.13, 0, (i % 2 ? 1 : -1) * 0.05, 1.12));
    p.push(at(solid(new THREE.BoxGeometry(0.2, 0.1, 0.03), C.white), (i - 2.5) * 0.62, 0.95, -0.03, 0.13, 0, (i % 2 ? 1 : -1) * 0.05));
  });
  return p;
}

/** Holzkiste mit Metallbändern in der Farbe der Seltenheit */
export function crate(s: number, col: number): Geo[] {
  const p: Geo[] = [], b = 0.12 * s;
  p.push(solid(at(cbox(s * 0.94, s * 0.94, s * 0.94, 0.03), 0, s / 2, 0), shade(col, -0.25)));
  for (const r of [0, 1, 2, 3]) {
    const a = (r * Math.PI) / 2;
    for (let i = 0; i < 4; i++) p.push(at(solid(new THREE.BoxGeometry(s * 0.2, s * 0.8, 0.05), shade(col, i % 2 ? 0.04 : -0.06)), (i - 1.5) * s * 0.215, s / 2, s * 0.475).rotateY(a));
    p.push(at(solid(cbox(s, b, b, 0.02), C.navyL), 0, b / 2, s * 0.47).rotateY(a), at(solid(cbox(s, b, b, 0.02), C.navyL), 0, s - b / 2, s * 0.47).rotateY(a), at(solid(cbox(b, s, b, 0.02), C.navyL), s * 0.47, s / 2, s * 0.47).rotateY(a));
  }
  p.push(solid(new THREE.BoxGeometry(s * 0.9, 0.06, s * 0.9).translate(0, s * 0.97, 0), col), box(s * 0.22, s * 0.24, 0.1, 0, s * 0.66, s * 0.52, C.yellow, 0.03));
  p.push(at(pillow(s * 0.86, s * 0.86, s * 0.12, Math.round(s * 31), 3, 3, 0.3), 0, s, 0));
  return p;
}

/** Feuerschale mit Holzstapel und Bänken */
export function firepit(): Geo[] {
  const p: Geo[] = [];
  for (let i = 0; i < 9; i++) p.push(at(solid(cbox(0.5, 0.4, 0.4, 0.09), i % 2 ? C.stoneL : C.stone), Math.cos((i / 9) * 6.283) * 1.05, 0.12, Math.sin((i / 9) * 6.283) * 1.05, 0, -(i / 9) * 6.283));
  for (let i = 0; i < 5; i++) p.push(bar([Math.cos(i * 1.257) * 0.75, 0.05, Math.sin(i * 1.257) * 0.75], [Math.cos(i * 1.257 + 2.8) * 0.12, 0.75, Math.sin(i * 1.257 + 2.8) * 0.12], 0.17, C.bark, 6));
  const fl: [number, number, number, number][] = [[0, 0, 0.42, 1.25], [0.2, 0.12, 0.26, 0.8], [-0.22, 0.05, 0.24, 0.7], [0.02, -0.22, 0.22, 0.62]];
  fl.forEach(([x, z, r, h], i) => p.push(face(cone(r, h, 6, x, 0.2, z), (f) => (f.y > 0.75 ? 0xff7a2f : f.y > 0.45 ? 0xffb52e : 0xffe07a), 0, 2, (_x, y) => Math.max(0, y - 0.3) * (0.1 + i * 0.01))));
  for (const a of [0.6, 2.7, 4.7]) p.push(...[solid(new THREE.CylinderGeometry(0.28, 0.28, 1.9, 8).rotateZ(Math.PI / 2), C.barkL), solid(new THREE.CylinderGeometry(0.29, 0.29, 0.02, 8).rotateZ(Math.PI / 2).translate(0.96, 0, 0), C.cut), solid(new THREE.CylinderGeometry(0.29, 0.29, 0.02, 8).rotateZ(Math.PI / 2).translate(-0.96, 0, 0), C.cut), at(pillow(1.7, 0.4, 0.14, Math.round(a * 9), 4, 1, 0.4), 0, 0.24, 0)].map((g) => at(g, Math.sin(a) * 2.5, 0.22, Math.cos(a) * 2.5, 0, a)));
  return p;
}

/** Gipfelzeichen auf Felsen: Mast mit Stahlseilen, Wetterstation und Gebetsfahnen-artigen Wimpeln */
export function summitMast(): Geo[] {
  const p: Geo[] = [], H = 8;
  p.push(at(rock(71, 6.4, 3.1, 5.4, 0x7f8bac, 0.5, 18), 0, -0.6, 0), at(rock(72, 3.2, 1.7, 3, 0x929cba, 0.5, 13), 3.1, -0.5, 0.8), at(rock(73, 2.4, 1.2, 2.2, 0x717c9d, 0.5, 12), -2.9, -0.4, 1.2));
  p.push(grad(new THREE.CylinderGeometry(0.1, 0.2, H, 7).translate(0, 2.2 + H / 2, 0), C.steelD, C.steelL, 2, 8));
  p.push(bar([-1.5, 9.1, 0], [1.5, 9.1, 0], 0.12, C.steelL), bulb(0, 10.4, 0, 0.2, C.pink, 2));
  for (let i = 0; i < 3; i++) p.push(at(solid(new THREE.SphereGeometry(0.17, 6, 4), C.yellow), 1.5 + Math.cos(i * 2.09) * 0.42, 9.45, Math.sin(i * 2.09) * 0.42), bar([1.5, 9.45, 0], [1.5 + Math.cos(i * 2.09) * 0.4, 9.45, Math.sin(i * 2.09) * 0.4], 0.04, C.steelL));
  p.push(solid(new THREE.BoxGeometry(0.75, 0.42, 0.03).translate(-1.35, 9.5, 0), C.orange), bar([1.5, 9.1, 0], [1.5, 9.5, 0], 0.06, C.steelL), solid(lathe([[0, 0], [0.32, 0], [0.32, 0.5], [0, 0.6]], 8).translate(0, 6.2, 0.35), C.white));
  const cols = [C.pink, C.yellow, C.cyan, C.white, C.orange];
  for (const [ex, ez] of [[-7, 3], [7.4, 2], [1, 7]] as const) {
    const n = 9, pts: V[] = Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      return [ex * t, 8.6 - 8 * t - 1.6 * t * (1 - t) * 2, ez * t];
    });
    p.push(tube(pts, 0.025, C.navyL, 4));
    for (let i = 1; i < n; i++) {
      const [x, y, z] = pts[i], a = Math.atan2(ex, ez);
      for (const s of [0, 1]) p.push(at(face(new THREE.PlaneGeometry(0.62, 0.44, 1, 1).translate(0, -0.24, 0), () => cols[(i + Math.round(ex)) % 5] ?? C.pink, 0, 0, (_x, yy) => -yy * 0.22), x, y, z, 0, a - Math.PI / 2 + s * Math.PI));
    }
  }
  return p;
}

/** Beachflag im Schnee (weht) */
export function beachFlag(col: number, col2: number): Geo[] {
  const p: Geo[] = [];
  const pts: V[] = [[0, -0.4, 0], [0, 2.6, 0], [0.12, 3.5, 0], [0.5, 4.1, 0], [1.0, 4.3, 0]];
  p.push(tube(pts, 0.035, C.steelL, 5));
  const pos: number[] = [], out: [number, number, number, number][] = [[0, 0.9, 0.95, 0.8], [0, 1.8, 1.05, 1.7], [0, 2.6, 1.08, 2.6], [0.12, 3.5, 1.1, 3.5], [0.5, 4.1, 1.05, 4.0], [1.0, 4.3, 1.02, 4.25]];
  for (let i = 0; i < out.length - 1; i++) {
    const [a, y0, b, y1] = out[i], [c, y2, d, y3] = out[i + 1];
    const A = [a, y0, 0], B = [b, y1, 0], CC = [d, y3, 0], D = [c, y2, 0];
    pos.push(...A, ...B, ...CC, ...A, ...CC, ...D, ...A, ...CC, ...B, ...A, ...D, ...CC);
  }
  p.push(face(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)) as Geo, (f) => (f.y > 1.7 && f.y < 2.5 ? col2 : col), 0.01, 0.1, (x) => x * 0.09));
  return p;
}
