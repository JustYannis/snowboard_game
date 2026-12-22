// Stadion: Eingangstor, Tribünen mit Publikum, Banden, Flutlicht, Fahnen, Ziel mit Videowand.
// Die Tribünen werden als Querschnitt entlang der Piste ausgezogen, folgen also Kurven und Gefälle.
import * as THREE from 'three';
import type { Course } from '../course';
import { C, Geo, V, at, bar, box, cbox, face, join, lit, pillow, rng, solid } from './kit';

/** Querschnitt einer Tribüne: Abstand u von der Pistenmitte, Höhe über dem Pistenrand */
export const ROWS = 9, U_WALL = 46.6, U_ROW = 48.6, ROW_D = 1.28, ROW_H = 0.7, Y_ROW = 1.9;

/** Zuschauer: Jacke, Kopf mit Mütze; Höhe etwa 1,2 m, Füße im Ursprung */
export function fan(): Geo {
  const p: Geo[] = [];
  p.push(solid(new THREE.CylinderGeometry(0.19, 0.31, 0.74, 4, 1, true).rotateY(Math.PI / 4).translate(0, 0.4, 0), 0xffffff, 0.03));
  const skin = p.length;
  p.push(solid(new THREE.OctahedronGeometry(0.2, 0).translate(0, 0.94, 0), 0xf6cda8, 0.02));
  p.push(solid(new THREE.ConeGeometry(0.22, 0.26, 4, 1, true).translate(0, 1.1, 0), 0xffffff, 0.03));
  // Arme nach oben
  for (const s of [-1, 1]) p.push(solid(new THREE.PlaneGeometry(0.12, 0.5).rotateZ(-s * 0.45).translate(s * 0.31, 0.86, 0.06), 0xffffff, 0.03));
  // wippen im Shader (fx.y < 0; -0.19 = Hautfarbe, nimmt die Jackenfarbe nicht an), dazu etwas Flutlicht (fx.x)
  p.forEach((g, i) => {
    const fx = g.attributes.fx.array as Float32Array;
    for (let k = 0; k < fx.length; k += 2) (fx[k] = 0.42), (fx[k + 1] = i === skin ? -0.19 : -0.2);
  });
  return join(p);
}

/** Zuschauer von weitem: nur Jacke und Kopf */
export function fanFar(): Geo {
  const p: Geo[] = [
    solid(new THREE.CylinderGeometry(0.2, 0.34, 0.78, 3, 1, true).rotateY(Math.PI).translate(0, 0.4, 0), 0xffffff, 0.03),
    solid(new THREE.TetrahedronGeometry(0.27, 0).translate(0, 0.95, 0), 0xf6cda8, 0.02),
  ];
  p.forEach((g, i) => {
    const fx = g.attributes.fx.array as Float32Array;
    for (let k = 0; k < fx.length; k += 2) (fx[k] = 0.42), (fx[k + 1] = i ? -0.19 : -0.2);
  });
  return join(p);
}

/** Fahne am Mast (weht), Höhe h */
export function bigFlag(col: number, col2: number): Geo {
  const p: Geo[] = [], h = 7, w = 2.7, hh = 1.7;
  p.push(solid(new THREE.CylinderGeometry(0.05, 0.09, h + 1, 6).translate(0, h / 2 - 0.5, 0), C.steelL), solid(new THREE.IcosahedronGeometry(0.14, 0).translate(0, h + 0.05, 0), C.yellow));
  for (const s of [0, 1]) {
    const g = new THREE.PlaneGeometry(w, hh, 6, 2).toNonIndexed();
    if (s) {
      const a = g.attributes.position.array as Float32Array;
      for (let i = 0; i < a.length; i += 9) for (let q = 0; q < 3; q++) [a[i + q], a[i + 3 + q]] = [a[i + 3 + q], a[i + q]];
    }
    g.translate(w / 2 + 0.05, h - hh / 2 - 0.15, 0);
    p.push(face(g, (f) => (f.y > h - 1.0 ? col : col2), 0.02, 0.35, (x) => (x / w) * 0.22));
  }
  return join(p);
}

/** Flutlichtmast: Gitterturm, Kopf mit Lampen (zeigt nach -x, leicht nach unten); Höhe 21 m */
export function floodlight(): Geo {
  const p: Geo[] = [], H = 21, a = 0.9, b = 0.42;
  p.push(box(3, 3, 3, 0, -2.2, 0, C.stone, 0.12));
  const P = (sx: number, sz: number, t: number): V => [sx * (a + (b - a) * t), 0.6 + t * (H - 0.6), sz * (a + (b - a) * t)];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.push(bar(P(sx, sz, 0), P(sx, sz, 1), 0.16, C.steelL));
  const n = 7;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, f = i % 2 ? 1 : -1;
    p.push(bar(P(-1, f, t0), P(1, f, t1), 0.08, C.steel), bar(P(f, -1, t0), P(f, 1, t1), 0.08, C.steel));
    p.push(bar(P(-1, -1, t1), P(1, -1, t1), 0.07, C.steel), bar(P(-1, 1, t1), P(1, 1, t1), 0.07, C.steel));
  }
  // Lampenkopf
  const head: Geo[] = [solid(cbox(0.3, 3.4, 6.2, 0.08), C.navy)];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) {
    head.push(solid(new THREE.CylinderGeometry(0.5, 0.38, 0.34, 8).rotateZ(Math.PI / 2).translate(-0.25, (r - 1) * 1.08, (c - 2) * 1.18), C.navyL));
    head.push(lit(new THREE.CircleGeometry(0.42, 8).rotateY(-Math.PI / 2).translate(-0.44, (r - 1) * 1.08, (c - 2) * 1.18), 0xfdfcff, 2));
  }
  head.push(at(pillow(0.5, 6.1, 0.2, 3, 2, 5, 0.4), 0, 1.7, 0));
  for (const g of head) p.push(at(g, -0.2, H + 1.2, 0, 0, 0, 0.32));
  return join(p);
}

/** Lichtkegel zum Mast (additiv gezeichnet), Spitze beim Lampenkopf */
export function lightCone(): THREE.BufferGeometry {
  const L = 44, g = new THREE.CylinderGeometry(2.6, 13, L, 14, 1, true);
  g.translate(0, -L / 2, 0);
  g.rotateZ(-0.98);
  g.translate(-0.6, 22, 0);
  return g;
}

/** Tribünen beider Seiten und das Rund hinter dem Ziel. Ursprung = (cx(S), baseY(S), S) */
export function stands(c: Course, s0: number, s1: number, side: number): Geo[] {
  const p: Geo[] = [], step = 4, n = Math.ceil((s1 - s0) / step);
  const O = c.stadium, ox = c.cx(O), oy = c.baseY(O);
  const prof: [number, number][] = [[U_WALL, -1.5], [U_WALL, 1.25], [U_WALL + 0.35, 1.25], [U_WALL + 0.35, 0.9], [U_ROW, 0.9]];
  for (let r = 0; r < ROWS; r++) prof.push([U_ROW + r * ROW_D, Y_ROW + r * ROW_H], [U_ROW + (r + 1) * ROW_D, Y_ROW + r * ROW_H]);
  const uB = U_ROW + ROWS * ROW_D, yB = Y_ROW + (ROWS - 1) * ROW_H;
  prof.push([uB, yB + 1.3], [uB + 0.35, yB + 1.3], [uB + 0.35, -4]);
  // Höhe des Pistenrands je Stützstelle
  const S = Array.from({ length: n + 1 }, (_, i) => s0 + ((s1 - s0) * i) / n);
  const edge = S.map((s) => c.baseY(s));
  const mid = S.map((s) => c.cx(s));
  const pos: number[] = [], cols: number[] = [];
  const P = (i: number, k: number): V => [mid[i] + side * prof[k][0] - ox, edge[i] + prof[k][1] - oy, S[i] - O];
  for (let i = 0; i < n; i++) for (let k = 0; k < prof.length - 1; k++) {
    const a = P(i, k), b = P(i, k + 1), d = P(i + 1, k), e = P(i + 1, k + 1);
    if (side > 0) pos.push(...a, ...d, ...e, ...a, ...e, ...b);
    else pos.push(...a, ...b, ...e, ...a, ...e, ...d);
    const row = Math.floor((k - 5) / 2), tread = k >= 5 && (k - 5) % 2 === 0;
    let col: number = C.navy;
    if (k === 0) col = C.navy;
    else if (k < 3) col = C.pink;
    else if (k === 3) col = 0x3a3270;
    else if (k < prof.length - 4) col = tread ? (row % 2 ? 0x4b4294 : 0x433a87) : 0x2f2768;
    else col = k === prof.length - 3 ? C.pink : 0x2a2360;
    // Treppenaufgänge
    if (k >= 4 && k < prof.length - 4 && i % 8 === 3) col = tread ? 0x8d86c9 : 0x7a72bd;
    cols.push(col, col);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)) as Geo;
  p.push(face(g, (f) => cols[f.i], 0.02));
  // Dach über den hinteren Reihen: Träger und helle Bahn, LED-Kante
  const roof: number[] = [], led: number[] = [];
  const A = uB + 0.6, B = uB - 7.4, yA = yB + 4.6, yE = yB + 6.2;
  for (let i = 0; i < n; i++) {
    const q = (j: number, u: number, y: number): V => [mid[j] + side * u - ox, edge[j] + y - oy, S[j] - O];
    const a = q(i, A, yA), b = q(i, B, yE), d = q(i + 1, A, yA), e = q(i + 1, B, yE);
    const a2 = q(i, A, yA + 0.35), b2 = q(i, B, yE + 0.35), d2 = q(i + 1, A, yA + 0.35), e2 = q(i + 1, B, yE + 0.35);
    const quad = (w: V, x: V, y: V, z: V) => (side > 0 ? [...w, ...x, ...y, ...w, ...y, ...z] : [...w, ...z, ...y, ...w, ...y, ...x]);
    roof.push(...quad(a, d, e, b).map((v) => v), ...quad(b2, e2, d2, a2), ...quad(b, e, e2, b2));
    const l1 = q(i, B - 0.04, yE + 0.02), l2 = q(i + 1, B - 0.04, yE + 0.02), l3 = q(i + 1, B - 0.04, yE + 0.24), l4 = q(i, B - 0.04, yE + 0.24);
    led.push(...quad(l1, l2, l3, l4));
    if (i % 4 === 0) {
      p.push(bar(q(i, A - 0.2, 0.5), q(i, A - 0.2, yA + 0.2), 0.34, C.steelL), bar(q(i, A - 0.2, yA - 2.4), q(i, B + 2.4, yE - 0.45), 0.2, C.steelL), bar(q(i, A, yA - 0.12), q(i, B, yE - 0.12), 0.24, C.steelL));
    }
  }
  p.push(face(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(roof, 3)) as Geo, (f) => (f.i % 6 === 2 || f.i % 6 === 3 ? C.snow : f.i % 6 < 2 ? 0x6b63b5 : C.navy), 0.01));
  p.push(lit(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(led, 3)) as Geo, side > 0 ? C.cyan : C.pink, 2));
  return p;
}

/** Bogen hinter dem Auslauf: halbrunde Tribüne, schließt das Stadion ab. Ursprung wie bei stands */
export function endBowl(c: Course, s: number): Geo[] {
  const O = c.stadium, ox = c.cx(O), oy = c.baseY(O), x0 = c.cx(s), y0 = c.baseY(s);
  const n = 22, prof: [number, number][] = [[0, -2], [0, 1.25], [0.35, 1.25], [0.35, 0.9], [2, 0.9]];
  for (let r = 0; r < ROWS; r++) prof.push([2 + r * ROW_D, Y_ROW + r * ROW_H], [2 + (r + 1) * ROW_D, Y_ROW + r * ROW_H]);
  prof.push([2 + ROWS * ROW_D, Y_ROW + ROWS * ROW_H + 0.6], [2.4 + ROWS * ROW_D, -4]);
  const P = (i: number, k: number): V => {
    const a = (i / n) * Math.PI, R = U_WALL + prof[k][0];
    return [x0 + Math.cos(a) * R - ox, y0 + prof[k][1] - oy, s + Math.sin(a) * R * 0.62 - O];
  };
  const pos: number[] = [], cols: number[] = [];
  for (let i = 0; i < n; i++) for (let k = 0; k < prof.length - 1; k++) {
    const a = P(i, k), b = P(i, k + 1), d = P(i + 1, k), e = P(i + 1, k + 1);
    pos.push(...a, ...d, ...e, ...a, ...e, ...b);
    const row = Math.floor((k - 5) / 2), tread = k >= 5 && (k - 5) % 2 === 0;
    let col = k === 0 ? C.navy : k < 3 ? C.pink : k < 5 ? 0x3a3270 : tread ? (row % 2 ? 0x4b4294 : 0x433a87) : 0x2f2768;
    if (k > prof.length - 4) col = 0x2a2360;
    if (k >= 4 && k < prof.length - 3 && i % 5 === 2) col = tread ? 0x8d86c9 : 0x7a72bd;
    cols.push(col, col);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)) as Geo;
  return [face(g, (f) => cols[f.i], 0.02)];
}

/** Plätze fürs Publikum (Welt-Koordinaten), Blickrichtung rot */
export function seats(c: Course, s0: number, s1: number, density: number, max: number) {
  const r = rng(c.seed ^ 0x5ea7), out: { x: number; y: number; z: number; rot: number; h: number }[] = [];
  for (let s = s0 + 1; s < s1; s += 0.98) for (const side of [-1, 1]) for (let k = 0; k < ROWS; k++) {
    // Gruppen statt gleichmäßigem Rauschen
    const g = 0.5 + 0.5 * Math.sin(s * 0.21 + side * 2 + k * 0.6) * Math.sin(s * 0.043 + k);
    if (r() > density * (0.55 + g * 0.6)) continue;
    if (Math.floor((s - s0) / 4) % 8 === 3) continue;
    const u = side * (U_ROW + (k + 0.45 + (r() - 0.5) * 0.3) * ROW_D);
    out.push({ x: c.cx(s) + u, y: c.baseY(s) + Y_ROW + k * ROW_H, z: s + (r() - 0.5) * 0.4, rot: side > 0 ? -Math.PI / 2 : Math.PI / 2, h: 0.92 + r() * 0.3 });
  }
  const e = s1, n = 120;
  for (let i = 0; i < n; i++) for (let k = 0; k < ROWS; k++) {
    if (r() > density * 0.9) continue;
    const a = ((i + r() * 0.6) / n) * Math.PI, R = U_WALL + 2 + (k + 0.45) * ROW_D;
    if (Math.floor((a / Math.PI) * 22) % 5 === 2) continue;
    out.push({ x: c.cx(e) + Math.cos(a) * R, y: c.baseY(e) + Y_ROW + k * ROW_H, z: e + Math.sin(a) * R * 0.62, rot: Math.PI + (Math.PI / 2 - a), h: 0.92 + r() * 0.3 });
  }
  // zu viele: gleichmäßig ausdünnen
  if (out.length > max) {
    const k = max / out.length;
    return out.filter(() => r() < k);
  }
  return out;
}

/** Fachwerk-Brücke quer über die Piste: Stadion-Eingang und Ziel. w = halbe Spannweite, H = Höhe der Unterkante */
export function truss(w: number, H: number, col: number, acc: number, deep = 1.5, towers: [number, number] = [0, 0]): Geo[] {
  const p: Geo[] = [], h = 1.7, n = Math.round((w * 2) / 2.6);
  for (const y of [0, h]) for (const z of [-deep / 2, deep / 2]) p.push(box(w * 2 + 1, 0.2, 0.2, 0, H + y - 0.1, z, col, 0));
  for (let i = 0; i <= n; i++) {
    const x = -w + (2 * w * i) / n, x1 = -w + (2 * w * (i + 1)) / n;
    for (const z of [-deep / 2, deep / 2]) {
      p.push(solid(new THREE.BoxGeometry(0.1, h, 0.1).translate(x, H + h / 2, z), col));
      if (i < n) p.push(bar(i % 2 ? [x, H, z] : [x, H + h, z], i % 2 ? [x1, H + h, z] : [x1, H, z], 0.09, col, 3 + 1));
    }
    if (i % 2 === 0) p.push(solid(new THREE.BoxGeometry(0.1, 0.1, deep).translate(x, H + h, 0), col));
  }
  for (const s of [-1, 1]) {
    const y0 = towers[s < 0 ? 0 : 1] - 1.5, x = s * w, q = 1.5;
    for (const a of [-1, 1]) for (const b of [-1, 1]) p.push(box(0.26, H + h - y0 + 0.4, 0.26, x + (a * q) / 2, y0, (b * deep) / 2, col, 0));
    const m = Math.round((H - y0) / 2);
    for (let i = 0; i < m; i++) {
      const y = y0 + ((H + h - y0) * i) / m, y1 = y0 + ((H + h - y0) * (i + 1)) / m, f = i % 2 ? 1 : -1;
      for (const b of [-1, 1]) p.push(bar([x - (f * q) / 2, y, (b * deep) / 2], [x + (f * q) / 2, y1, (b * deep) / 2], 0.1, col));
    }
    // beleuchtete Verkleidung vorn
    p.push(box(q + 0.5, H + h - y0 - 0.6, 0.12, x, y0, -deep / 2 - 0.24, C.navy, 0.03));
    for (const a of [-1, 1]) p.push(lit(new THREE.BoxGeometry(0.12, H + h - y0 - 1.2, 0.08).translate(x + a * (q / 2 + 0.08), (H + h + y0) / 2, -deep / 2 - 0.34), acc, 2));
    p.push(box(q + 1.4, 1.1, deep + 1.6, x, y0 + 1.1, 0, C.stone, 0.12));
  }
  return p;
}

/** Rahmen der Videowand; Fläche 15 × 8,4 m, Mitte der Fläche bei y = 11 */
export function videoWall(): Geo[] {
  const p: Geo[] = [];
  p.push(box(16.4, 9.8, 0.9, 0, 6.1, 0.55, C.navy, 0.14));
  for (const s of [-1, 1]) {
    p.push(box(0.9, 14, 0.9, s * 5.6, -2, 1.3, C.steelL, 0.08), bar([s * 5.6, 1.5, 5], [s * 5.6, 9.5, 1.4], 0.4, C.steel));
    p.push(lit(new THREE.BoxGeometry(0.16, 9.2, 0.1).translate(s * 7.95, 11, 0.06), C.pink, 2));
  }
  for (const y of [6.5, 15.5]) p.push(lit(new THREE.BoxGeometry(16, 0.16, 0.1).translate(0, y, 0.06), C.cyan, 2));
  p.push(at(pillow(16.4, 1.2, 0.4, 12, 8, 2, 0.5), 0, 15.9, 0.55));
  return p;
}
