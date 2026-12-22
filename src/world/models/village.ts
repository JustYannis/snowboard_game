// Bergdorf: Chalets, Hütten, Kirche, Marktstand, Laternen und die Häuser, über deren Dach man springt.
// Die Front (Giebel mit Balkon) zeigt nach +z. Alle Häuser haben einen Sockel, der tief in den Hang reicht.
import * as THREE from 'three';
import { C, Geo, V, at, bar, box, bulb, cbox, cone, face, grad, icicles, join, lathe, lit, mixHex, pillow, prism, rng, shade, solid, tube } from './kit';

type Pt = [number, number];

/** Bretterwand in der xy-Ebene (Blick von +z) zwischen Umrisslinien l(y) und r(y): waagrechte Bretter, leicht versetzt in Farbe und Tiefe */
function planks(y0: number, y1: number, l: (y: number) => number, r: (y: number) => number, z: number, hex: number, step: number, rnd: () => number): Geo {
  const pos: number[] = [], cols: number[] = [];
  const n = Math.max(1, Math.round((y1 - y0) / step));
  for (let i = 0; i < n; i++) {
    const a = y0 + ((y1 - y0) * i) / n, b = y0 + ((y1 - y0) * (i + 1)) / n, zz = z + (i % 2 ? 0.035 : 0);
    const la = l(a), ra = r(a), lb = l(b), rb = r(b);
    if (ra - la < 0.05 && rb - lb < 0.05) continue;
    pos.push(la, a, zz, ra, a, zz, rb, b, zz, la, a, zz, rb, b, zz, lb, b, zz);
    const h = shade(hex, (rnd() - 0.5) * 0.16);
    cols.push(h, h);
    // Schattenfuge unter dem vorstehenden Brett
    if (i % 2) {
      pos.push(la, a, z, ra, a, z, ra, a, zz, la, a, z, ra, a, zz, la, a, zz);
      cols.push(shade(hex, -0.4), shade(hex, -0.4));
    }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)) as Geo;
  return face(g, (f) => cols[f.i], 0);
}

interface Win { w: number; h: number; shut?: number; lo?: boolean; dark?: boolean; frame?: number; box?: number }
/** Fenster an einer Wand mit Blick nach +z, Mitte im Ursprung: Rahmen, warmes Glas, Sprossen, Läden, Sims mit Schnee */
function win(o: Win): Geo[] {
  const { w, h } = o, fr = o.frame ?? 0xf4e8d6, p: Geo[] = [], glow = o.dark ? 0.35 : 1, t = 0.1;
  const pane = (ww: number, hh: number, x: number, y: number, z: number, hex: number, ry = 0) => solid(at(new THREE.PlaneGeometry(ww, hh), x, y, z, 0, ry), hex);
  if (o.lo) {
    // aus der Ferne reichen Flächen
    p.push(pane(w + t * 2, h + t * 2, 0, 0, 0.045, fr), lit(new THREE.PlaneGeometry(w, h).translate(0, 0, 0.09), o.dark ? 0x9a7f8d : C.glass, glow));
    if (o.shut !== undefined) for (const s of [-1, 1]) p.push(pane(w * 0.44, h + 0.06, s * (w / 2 + t + w * 0.24), 0, 0.09, o.shut));
    return p;
  }
  p.push(lit(new THREE.PlaneGeometry(w, h).translate(0, 0, 0.05), o.dark ? 0x9a7f8d : C.glass, glow));
  p.push(lit(new THREE.PlaneGeometry(w * 0.8, h * 0.42).translate(0, -h * 0.2, 0.056), o.dark ? 0xa98b8f : C.glassHot, glow));
  p.push(box(w + t * 2, t, 0.14, 0, h / 2, 0.04, fr, 0), box(w + t * 2, t, 0.14, 0, -h / 2 - t, 0.04, fr, 0));
  p.push(box(t, h, 0.14, -w / 2 - t / 2, -h / 2, 0.04, fr, 0), box(t, h, 0.14, w / 2 + t / 2, -h / 2, 0.04, fr, 0));
  p.push(pane(0.05, h, 0, 0, 0.075, fr), pane(w, 0.05, 0, h * 0.08, 0.077, fr));
  p.push(at(solid(cbox(w + 0.34, 0.13, 0.3, 0.05), C.snow), 0, -h / 2 + 0.03, 0.17));
  if (o.shut !== undefined) for (const s of [-1, 1]) {
    const x = s * (w / 2 + t + w * 0.24);
    p.push(at(box(w * 0.44, h + 0.06, 0.07, 0, -h / 2 - 0.03, 0, o.shut, 0), x, 0, 0.07, 0, s * 0.12, 0));
    for (const y of [0.26, -0.26]) p.push(pane(w * 0.32, 0.08, x, y * h, 0.128, shade(o.shut, 0.25), s * 0.12));
  }
  if (o.box !== undefined) {
    p.push(box(w + 0.2, 0.24, 0.26, 0, -h / 2 - 0.36, 0.2, C.wood, 0));
    for (let i = 0; i < 3; i++) p.push(at(solid(new THREE.OctahedronGeometry(0.15, 0), i === 1 ? o.box : 0x3d8a63, 0.05), (i - 1) * w * 0.32, -h / 2 - 0.1, 0.22, i, i, 0));
  }
  return p;
}

const put = (gs: Geo[], x: number, y: number, z: number, ry = 0) => gs.map((g) => at(g, x, y, z, 0, ry, 0));

/** Satteldach mit First entlang z: Bretter, Pfetten, geschnitzte Windbretter, Schnee und Eiszapfen */
function gableRoof(w: number, d: number, y: number, rise: number, over: number, seed: number, lo: boolean, wood: number, snowTh = 0.42): Geo[] {
  const p: Geo[] = [];
  const hw = w / 2 + over, L = d + over * 2, ang = Math.atan2(rise, w / 2), len = hw / Math.cos(ang) + 0.05;
  const ry = y + rise;
  for (const s of [-1, 1]) {
    const cx = (s * hw) / 2, cy = ry - (hw / 2) * Math.tan(ang);
    p.push(at(solid(cbox(len, 0.16, L, 0.04), shade(wood, -0.15)), cx, cy + 0.08, 0, 0, 0, -s * ang));
    p.push(at(pillow(len * 0.985, L * 0.985, snowTh, seed + s + 2, lo ? 3 : 5, lo ? 3 : 6, 0.45), cx + s * 0.02, cy + 0.17, 0, 0, 0, -s * ang));
    // Windbretter an beiden Giebeln
    for (const e of [-1, 1]) {
      p.push(at(solid(cbox(len + 0.06, 0.3, 0.09, 0.02), shade(wood, 0.16)), cx, cy - 0.02, e * (L / 2 + 0.02), 0, 0, -s * ang));
      if (!lo) p.push(at(solid(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 8).rotateX(Math.PI / 2), shade(wood, 0.24)), s * (hw - 0.03), ry - hw * Math.tan(ang) - 0.02, e * (L / 2 + 0.03)));
    }
    if (!lo) p.push(at(icicles(L * 0.9, 9, 0.42, seed + s * 3), s * (hw + 0.02), ry - hw * Math.tan(ang) - 0.02, 0, 0, Math.PI / 2, 0));
  }
  // Firstschnee und Pfettenköpfe
  p.push(at(pillow(0.95, L * 0.97, snowTh * 0.62, seed + 9, 3, lo ? 3 : 6, 0.9), 0, ry + snowTh * 0.72, 0));
  if (!lo) for (const e of [-1, 1]) {
    for (const [x, yy] of [[0, ry - 0.24], [-w / 2, y - 0.06], [w / 2, y - 0.06], [-w / 4, y + rise / 2 - 0.12], [w / 4, y + rise / 2 - 0.12]] as const) p.push(solid(at(cbox(0.2, 0.24, over + 0.3, 0.04), x, yy, e * (d / 2 + over / 2 - 0.05)), shade(wood, -0.05)));
  }
  return p;
}

function chimney(x: number, y: number, z: number, h: number, s = 0.8): Geo[] {
  return [
    grad(cbox(s, h, s, 0.06).translate(x, y + h / 2, z), C.stoneD, C.stoneL, y, y + h),
    box(s + 0.22, 0.16, s + 0.22, x, y + h, z, C.stoneD, 0.04),
    at(pillow(s + 0.2, s + 0.2, 0.26, 3, 2, 2, 0.5), x, y + h + 0.16, z),
    box(s * 0.4, 0.3, s * 0.4, x + 0.05, y + h + 0.16, z, C.iron, 0.03),
  ];
}

/** Balkon mit geschnitzten Brettern, Mitte unten an der Wand, ragt nach +z */
function balcony(w: number, dep: number, h: number, wood: number, lo: boolean): Geo[] {
  const p: Geo[] = [];
  p.push(box(w, 0.16, dep, 0, -0.16, dep / 2, shade(wood, -0.12), 0.03));
  const n = lo ? 0 : Math.round(w / 0.34);
  for (let i = 0; i < n; i++) p.push(solid(new THREE.BoxGeometry(0.22, h - 0.2, 0.05).translate(((i + 0.5) / n - 0.5) * (w - 0.1), h / 2, dep - 0.06), i % 2 ? wood : shade(wood, 0.14)));
  if (lo) p.push(box(w - 0.1, h - 0.2, 0.06, 0, 0.1, dep - 0.06, wood, 0));
  for (const s of [-1, 1]) {
    p.push(box(0.06, h - 0.2, dep - 0.15, s * (w / 2 - 0.05), 0.1, dep / 2 - 0.02, shade(wood, 0.05), 0));
    p.push(box(0.14, h + 0.05, 0.14, s * (w / 2 - 0.06), 0, dep - 0.06, shade(wood, -0.2), 0.02));
    if (!lo) p.push(bar([s * (w / 2 - 0.4), -0.9, 0], [s * (w / 2 - 0.4), -0.14, dep - 0.2], 0.14, shade(wood, -0.2)));
  }
  p.push(box(w + 0.06, 0.1, 0.14, 0, h - 0.04, dep - 0.06, shade(wood, 0.2), 0.02));
  if (!lo) p.push(at(pillow(w, 0.2, 0.13, Math.round(w * 13), 6, 1, 0.5), 0, h + 0.05, dep - 0.06));
  return p;
}

/** Tür mit Bogenrahmen und Lampe */
function door(w: number, h: number, hex: number, lo: boolean): Geo[] {
  const p = [box(w + 0.3, h + 0.16, 0.12, 0, 0, 0.02, 0xf1e3cd, 0.04), box(w, h, 0.12, 0, 0, 0.06, hex, 0.03)];
  if (lo) return p;
  for (let i = 0; i < 3; i++) p.push(solid(new THREE.BoxGeometry(0.04, h * 0.9, 0.04).translate((i - 1) * w * 0.26, h * 0.5, 0.125), shade(hex, -0.3)));
  p.push(lit(new THREE.PlaneGeometry(w * 0.46, h * 0.2).translate(0, h * 0.76, 0.128), C.glass, 1));
  p.push(bulb(w * 0.36, h * 0.48, 0.15, 0.05, 0xe9c06a, 0));
  p.push(box(0.05, 0.05, 0.3, 0, h + 0.36, 0.14, C.iron, 0), box(0.2, 0.05, 0.2, 0, h + 0.33, 0.28, C.iron, 0.01), bulb(0, h + 0.22, 0.28, 0.11, C.glassHot, 1.5));
  p.push(at(pillow(w + 0.7, 0.5, 0.1, 5, 3, 1, 0.3), 0, h + 0.16, 0.14));
  return p;
}

interface HouseOpt {
  w: number; d: number; h1: number; h2: number; rise: number; seed: number;
  low: 'plaster' | 'stone' | 'log'; lowCol?: number; wood: number; shut: number; doorCol: number; balcony?: boolean; floors?: number; flower?: number; shop?: boolean; wood2?: boolean;
}

/** Chalet mit Steinsockel, Erdgeschoss, Holzgeschoss und Satteldach; gilt für alle Dorfhäuser */
export function house(o: HouseOpt, lo: boolean): Geo {
  const p: Geo[] = [], rnd = rng(o.seed * 97 + 5);
  const { w, d } = o, base = 0.7, y1 = base + o.h1, y2 = y1 + o.h2, over = 0.95;
  // Sockel aus Feldsteinen
  p.push(grad(cbox(w + 0.3, 6 + base, d + 0.3, 0.1).translate(0, (base - 6) / 2, 0), C.stoneD, C.stone, -1.2, base));
  if (!lo) for (let i = 0; i < 12; i++) {
    const s = i % 2 ? 1 : -1, k = Math.floor(i / 2);
    p.push(at(solid(cbox(0.5 + rnd() * 0.4, 0.3 + rnd() * 0.2, 0.16, 0.06), shade(i % 3 ? C.stoneL : C.stone, (rnd() - 0.5) * 0.2)), ((k + 0.5) / 6 - 0.5) * w, 0.12 + rnd() * 0.35 - (i > 5 ? 0.3 : 0), s * (d / 2 + 0.14)));
  }
  // Erdgeschoss
  const lowCol = o.lowCol ?? (o.low === 'plaster' ? C.plaster : o.low === 'stone' ? C.stoneL : C.woodL);
  if (o.low === 'log') {
    const n = Math.round(o.h1 / (lo ? 0.6 : 0.36));
    for (let i = 0; i < n; i++) {
      const y = base + (i + 0.5) * (o.h1 / n), hex = shade(lowCol, (rnd() - 0.5) * 0.14), q = lo ? 4 : 6;
      for (const s of [-1, 1]) {
        p.push(solid(new THREE.CylinderGeometry(0.2, 0.2, w + 0.5, q).rotateZ(Math.PI / 2).translate(0, y, s * (d / 2)), hex));
        p.push(solid(new THREE.CylinderGeometry(0.2, 0.2, d + 0.5, q).rotateX(Math.PI / 2).translate(s * (w / 2), y + 0.09, 0), hex));
      }
    }
    p.push(solid(new THREE.BoxGeometry(w, o.h1, d).translate(0, base + o.h1 / 2, 0), shade(lowCol, -0.3)));
  } else {
    p.push(grad(cbox(w, o.h1, d, 0.05).translate(0, base + o.h1 / 2, 0), shade(lowCol, -0.16), lowCol, base, base + o.h1 * 0.8));
    if (!lo) for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let i = 0; i < 5; i++) {
      const long = i % 2 === 0;
      p.push(box(long ? 0.62 : 0.4, o.h1 / 5 - 0.03, long ? 0.4 : 0.62, sx * (w / 2 - (long ? 0.26 : 0.15)), base + (i * o.h1) / 5, sz * (d / 2 - (long ? 0.15 : 0.26)), shade(C.stoneL, (rnd() - 0.6) * 0.18), 0.03));
    }
  }
  // Holzgeschoss mit Giebel: etwas breiter, Bretter
  const ww = w + 0.24, dd = d + 0.24;
  p.push(box(ww + 0.1, 0.26, dd + 0.1, 0, y1 - 0.13, 0, shade(o.wood, -0.25), 0.04));
  if (!lo) for (let i = 0; i < 6; i++) for (const s of [-1, 1]) p.push(box(0.2, 0.2, 0.3, ((i + 0.5) / 6 - 0.5) * w, y1 - 0.32, s * (dd / 2 + 0.02), shade(o.wood, -0.1), 0.03));
  const edge = (y: number) => (y <= y2 ? ww / 2 : Math.max(0, (ww / 2) * (1 - (y - y2) / o.rise)));
  const step = lo ? 0.9 : 0.42;
  for (const s of [0, 1]) {
    const f = planks(y1, y2 + o.rise, (y) => -edge(y), edge, dd / 2, o.wood, step, rnd);
    p.push(s ? at(f, 0, 0, 0, 0, Math.PI, 0) : f);
    p.push(at(planks(y1, y2, () => -dd / 2, () => dd / 2, ww / 2, shade(o.wood, -0.05), step, rnd), 0, 0, 0, 0, s ? Math.PI / 2 : -Math.PI / 2, 0));
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.push(box(0.22, o.h2 + 0.1, 0.22, sx * (ww / 2 - 0.02), y1, sz * (dd / 2 - 0.02), shade(o.wood, -0.3), 0.03));
  p.push(...gableRoof(ww, dd, y2, o.rise, over, o.seed, lo, o.wood, 0.44));
  p.push(...chimney(-w * 0.24, y2 + o.rise * 0.45, -d * 0.18, o.rise * 0.55 + 1.2, 0.85));
  // Front: Tür oder Laden unten, Balkon und Fenster darüber
  const zf = d / 2, W = 0.92, H = 1.15;
  if (o.shop) {
    p.push(...put(win({ w: w * 0.42, h: 1.55, lo, frame: shade(o.doorCol, 0.1) }), -w * 0.17, base + 1.35, zf + 0.02));
    p.push(...put(door(1.05, 2.05, o.doorCol, lo), w * 0.27, base, zf + 0.02));
    // gestreifte Markise mit Schnee
    const n = 7, aw = w * 0.62;
    for (let i = 0; i < n; i++) p.push(at(solid(new THREE.BoxGeometry(aw / n, 0.07, 1.35), i % 2 ? 0xfdf3e4 : o.shut), -w * 0.14 + ((i + 0.5) / n - 0.5) * aw, base + 2.62, zf + 0.66, 0.42));
    p.push(at(pillow(aw * 0.96, 1.0, 0.16, o.seed + 40, 5, 2, 0.4), -w * 0.14, base + 2.74, zf + 0.52, 0.42));
  } else {
    p.push(...put(door(1.15, 2.1, o.doorCol, lo), 0, base, zf + 0.02));
    for (const s of [-1, 1]) p.push(...put(win({ w: W, h: H, shut: o.shut, lo, dark: rnd() < 0.12, box: o.flower }), s * w * 0.31, base + 1.45, zf + 0.02));
  }
  p.push(box(1.9, 0.35, 0.9, o.shop ? w * 0.27 : 0, 0.32, zf + 0.5, C.stone, 0.06), box(2.3, 0.35, 1.5, o.shop ? w * 0.27 : 0, 0, zf + 0.7, C.stoneD, 0.06));
  const fl = o.floors ?? 1, fh = o.h2 / fl;
  for (let f = 0; f < fl; f++) {
    const y = y1 + fh * f + Math.min(1.45, fh * 0.55), nn = w > 9 ? 4 : w > 6.4 ? 3 : 2;
    for (let i = 0; i < nn; i++) p.push(...put(win({ w: W * 0.95, h: H, shut: nn > 3 ? undefined : o.shut, lo, dark: rnd() < 0.18, box: !o.balcony ? o.flower : undefined }), ((i + 0.5) / nn - 0.5) * w * 0.96, y, dd / 2 + 0.05));
    if (o.balcony && (f === 0 || fl > 1)) p.push(...put(balcony(w * (f ? 0.7 : 0.98), 1.25, 0.95, shade(o.wood, 0.08), lo), 0, y1 + fh * f + 0.05, dd / 2));
  }
  p.push(...put(win({ w: 0.8, h: 0.85, lo }), 0, y2 + o.rise * 0.36, dd / 2 + 0.05));
  // Seiten und Rückseite
  for (const s of [-1, 1]) for (let i = 0; i < (d > 8 ? 3 : 2); i++) {
    const n = d > 8 ? 3 : 2, z = ((i + 0.5) / n - 0.5) * d * 0.9;
    for (let f = 0; f < fl; f++) p.push(...put(win({ w: W, h: H, shut: o.shut, lo, dark: rnd() < 0.25 }), s * (ww / 2 + 0.05), y1 + fh * f + Math.min(1.45, fh * 0.55), z, (s * Math.PI) / 2));
    if (o.low !== 'log' && !lo && i % 2 === 0) p.push(...put(win({ w: W * 0.9, h: H * 0.9, lo, dark: rnd() < 0.4 }), s * (w / 2 + 0.03), base + 1.4, z, (s * Math.PI) / 2));
  }
  for (const s of [-1, 1]) p.push(...put(win({ w: W, h: H, shut: o.shut, lo }), s * w * 0.25, y1 + Math.min(1.45, fh * 0.55), -dd / 2 - 0.05, Math.PI));
  // Holzstapel an der Seite
  if (o.wood2 && !lo) {
    const x = w / 2 + 0.45;
    for (let r = 0; r < 4; r++) for (let i = 0; i < 7; i++) p.push(solid(new THREE.CylinderGeometry(0.17, 0.17, 0.75, 6).rotateZ(Math.PI / 2).translate(x, base + 0.17 + r * 0.31, -0.2 + (i + (r % 2) * 0.5) * 0.35), (i + r) % 3 ? C.cut : C.cutD));
    p.push(at(pillow(0.8, 2.6, 0.2, 77, 2, 5), x, base + 1.32, 0.95));
  }
  return join(p);
}

/** offener Heustadel aus dunklem Holz */
function barn(lo: boolean): Geo {
  const p: Geo[] = [], rnd = rng(55), w = 6.6, d = 7.4, y0 = 1.1, h = 2.7, wood = 0x6d4330;
  for (const x of [-1, 0, 1]) for (const z of [-1, 1]) {
    p.push(grad(new THREE.CylinderGeometry(0.34, 0.48, 6, 7).translate(x * w * 0.42, y0 - 3.1, z * d * 0.42), C.stoneD, C.stoneL, -1, y0));
    p.push(solid(new THREE.CylinderGeometry(0.62, 0.62, 0.16, 8).translate(x * w * 0.42, y0 - 0.06, z * d * 0.42), C.stone));
  }
  p.push(box(w + 0.5, 0.26, d + 0.5, 0, y0, 0, shade(wood, -0.2), 0.05));
  p.push(solid(new THREE.BoxGeometry(w - 0.3, h, d - 0.3).translate(0, y0 + 0.2 + h / 2, 0), shade(wood, -0.42)));
  p.push(lit(new THREE.PlaneGeometry(2, 2).translate(0, y0 + 1.35, d / 2 - 0.13), 0xffb14f, 0.8));
  const n = lo ? 7 : 14, rise = 2.5, yt = y0 + 0.2 + h;
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - 0.5) * w, hh = h + rise * (1 - Math.abs(x) / (w / 2)) * 0.96, c = shade(wood, (rnd() - 0.5) * 0.22);
    if (Math.abs(x) > 1.1) p.push(solid(new THREE.BoxGeometry((w / n) * 0.82, hh, 0.1).translate(x, y0 + 0.2 + hh / 2, d / 2), c));
    else p.push(solid(new THREE.BoxGeometry((w / n) * 0.82, hh - 2.3, 0.1).translate(x, y0 + 2.5 + (hh - 2.3) / 2, d / 2), c));
    p.push(solid(new THREE.BoxGeometry((w / n) * 0.82, hh, 0.1).translate(x, y0 + 0.2 + hh / 2, -d / 2), c));
    for (const s of [-1, 1]) p.push(solid(new THREE.BoxGeometry(0.1, h, (d / n) * 0.82).translate((s * w) / 2, y0 + 0.2 + h / 2, ((i + 0.5) / n - 0.5) * d), c));
  }
  p.push(...gableRoof(w, d, yt, rise, 0.9, 71, lo, wood, 0.46));
  // Heuballen und Leiter
  p.push(at(solid(cbox(1.1, 0.7, 0.8, 0.08), 0xe0b45c), -0.4, y0 + 0.62, d / 2 - 0.5, 0, 0.2), at(solid(cbox(0.9, 0.6, 0.7, 0.08), 0xd3a34c), 0.7, y0 + 0.55, d / 2 - 0.45, 0, -0.3));
  p.push(bar([-0.3, 0, d / 2 + 1.1], [-0.3, y0 + 0.4, d / 2 + 0.1], 0.1, C.woodL), bar([0.3, 0, d / 2 + 1.1], [0.3, y0 + 0.4, d / 2 + 0.1], 0.1, C.woodL));
  return join(p);
}

/** Dorfkirche: verputztes Schiff, Turm mit Uhr und spitzem Helm */
function church(lo: boolean): Geo {
  const p: Geo[] = [], w = 7.4, d = 11, h = 4.6, rise = 4.2;
  p.push(grad(cbox(w + 0.5, 7, d + 0.5, 0.1).translate(0, -2.9, 0), C.stoneD, C.stone, -1.5, 0.6));
  p.push(grad(cbox(w, h, d, 0.06).translate(0, 0.6 + h / 2, 0), C.plasterB, 0xfbf1df, 0.6, 3.5));
  for (const s of [-1, 1]) p.push(at(solid(prism([[-w / 2, 0], [w / 2, 0], [0, rise]] as Pt[], 0.3), 0xfbf1df), 0, 0.6 + h, s * (d / 2 - 0.15)));
  p.push(...gableRoof(w, d, 0.6 + h, rise, 0.55, 81, lo, 0x7a4a35, 0.42));
  // hohe Bogenfenster
  const arch = (hh: number, ww: number): Geo[] => {
    const pts: Pt[] = [[-ww / 2, 0], [ww / 2, 0], [ww / 2, hh]];
    for (let i = 1; i < 6; i++) pts.push([Math.cos((i / 6) * Math.PI) * (ww / 2), hh + Math.sin((i / 6) * Math.PI) * (ww / 2)]);
    pts.push([-ww / 2, hh]);
    const f = pts.map(([x, y]): Pt => [x * 1.34, y * 1.06 - 0.1]);
    return [solid(prism(f, 0.14), C.stoneL), lit(prism(pts, 0.18), C.glass, 1), solid(new THREE.BoxGeometry(0.06, hh + ww * 0.45, 0.22).translate(0, hh / 2 + 0.1, 0), C.iron)];
  };
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) p.push(...put(arch(1.9, 0.85), s * (w / 2 + 0.02), 1.7, (i - 1) * 3.1 - 0.4, Math.PI / 2));
  // Turm
  const tw = 3.8, th = 10.2, tz = d / 2 + tw * 0.32;
  p.push(grad(cbox(tw + 0.4, 7, tw + 0.4, 0.1).translate(0, -2.9, tz), C.stoneD, C.stone, -1.5, 0.6));
  p.push(grad(cbox(tw, th, tw, 0.08).translate(0, 0.6 + th / 2, tz), C.plasterB, 0xfff6e6, 0.6, 5));
  for (const y of [5.6, 0.6 + th]) p.push(box(tw + 0.36, 0.28, tw + 0.36, 0, y - 0.14, tz, C.stoneL, 0.06), ...(lo ? [] : [at(pillow(tw + 0.34, tw + 0.34, 0.1, 6 + y, 4, 4, 0.5), 0, y + 0.13, tz)]));
  for (const [x, z, ry] of [[0, tz + tw / 2, 0], [tw / 2, tz, Math.PI / 2], [-tw / 2, tz, -Math.PI / 2], [0, tz - tw / 2, Math.PI]] as const) {
    p.push(...put(arch(1.35, 1.1), x, 8.4, z, ry));
    // Uhr
    p.push(...put([
      solid(new THREE.CylinderGeometry(0.92, 0.92, 0.12, 16).rotateX(Math.PI / 2), 0xb98a3c), lit(new THREE.CylinderGeometry(0.8, 0.8, 0.16, 16).rotateX(Math.PI / 2), 0xfff3cf, 0.7),
      solid(new THREE.BoxGeometry(0.08, 0.62, 0.05).translate(0, 0.26, 0.1), C.navy), solid(new THREE.BoxGeometry(0.08, 0.46, 0.05).translate(0, 0.2, 0).rotateZ(-2).translate(0, 0, 0.1), C.navy),
    ], x, 7.1, z, ry));
  }
  p.push(...put(door(1.6, 2.6, 0x7a3a2c, lo), 0, 0.6, tz + tw / 2 + 0.02), box(3, 0.3, 1.4, 0, 0.3, tz + tw / 2 + 0.6, C.stone, 0.06), box(3.6, 0.3, 2.1, 0, 0, tz + tw / 2 + 0.8, C.stoneD, 0.06));
  // Turmhelm: unten breit ausgestellt, oben spitz; Schnee auf den Flächen
  const helm = new THREE.CylinderGeometry(0.06, 1.75, 6.2, 8, 1).rotateY(Math.PI / 8).translate(0, 0.6 + th + 4.2, tz);
  p.push(face(helm, (f) => (f.x > -0.3 && f.i % 4 < 2 ? 0x2f6f70 : 0x3b8583), 0.03));
  p.push(face(new THREE.CylinderGeometry(1.75, 2.95, 1.3, 4, 1).rotateY(Math.PI / 4).translate(0, 0.6 + th + 0.65, tz), () => 0x357a78, 0.03));
  for (let i = 0; i < 4; i++) p.push(at(pillow(2.6, 1.1, 0.2, 20 + i, 4, 2, 0.4), 0, 0.6 + th + 0.72, tz, 0, 0, 0).translate(0, 0, -tz).translate(0, 0, 0).rotateX(0).applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, 0)));
  p.splice(-4, 4);
  for (let i = 0; i < 4; i++) {
    const g = pillow(2.7, 1.0, 0.2, 20 + i, 4, 2, 0.5);
    at(g, 0, 0, 0, 0.86);
    at(g, 0, 0.6 + th + 0.78, 1.72);
    at(g, 0, 0, 0, 0, (i * Math.PI) / 2);
    p.push(at(g, 0, 0, tz));
  }
  p.push(bulb(0, 0.6 + th + 7.5, tz, 0.24, 0xf0c04a, 0.3), solid(new THREE.CylinderGeometry(0.04, 0.04, 1, 5).translate(0, 0.6 + th + 8, tz), 0xf0c04a));
  // Wetterhahn
  p.push(solid(at(prism([[-0.5, 0], [0.1, 0.1], [0.45, 0.5], [0.42, 0.05], [0.2, -0.25], [-0.2, -0.25]] as Pt[], 0.05), 0, 0.6 + th + 8.5, tz), 0xf0c04a));
  return join(p);
}

export const HOUSES: Record<string, (lo: boolean) => Geo> = {
  chaletA: (lo) => house({ w: 8.2, d: 8.6, h1: 2.6, h2: 2.5, rise: 2.7, seed: 1, low: 'plaster', wood: 0x9a5f38, shut: 0xc4453d, doorCol: 0x7d3b2b, balcony: true, flower: 0xff5d7a, wood2: true }, lo),
  chaletB: (lo) => house({ w: 9.6, d: 10.2, h1: 2.7, h2: 5.0, floors: 2, rise: 3.2, seed: 2, low: 'stone', wood: 0x7a4630, shut: 0x2f7d63, doorCol: 0x2b5f6b, balcony: true }, lo),
  cabin: (lo) => house({ w: 5.6, d: 6.4, h1: 2.4, h2: 0.7, rise: 2.4, seed: 3, low: 'log', lowCol: 0xa96a3d, wood: 0x8a5232, shut: 0x2b6f9e, doorCol: 0x2b6f9e, wood2: true }, lo),
  shop: (lo) => house({ w: 7.2, d: 7.4, h1: 3.0, h2: 2.3, rise: 2.5, seed: 4, low: 'plaster', lowCol: 0xf6d9a8, wood: 0xa8693f, shut: 0xe0533f, doorCol: 0x2c6b61, shop: true, flower: 0xffd21f }, lo),
  chaletC: (lo) => house({ w: 7.4, d: 9.2, h1: 2.6, h2: 2.6, rise: 2.9, seed: 5, low: 'plaster', lowCol: 0xe7edf4, wood: 0xb57442, shut: 0x33608f, doorCol: 0x8d3f2e, balcony: true, flower: 0xffa23f }, lo),
  barn,
  church,
};

/** Laterne mit warmem Licht */
export function lantern(lo = false): Geo {
  const p: Geo[] = [];
  if (lo) {
    p.push(solid(new THREE.CylinderGeometry(0.1, 0.16, 3.3, 3, 1, true).translate(0, 1.65, 0), C.iron), at(lit(new THREE.CylinderGeometry(0.27, 0.2, 0.56, 4, 1, true), C.glassHot, 1.5), 0, 3.6, 0), solid(new THREE.ConeGeometry(0.42, 0.44, 4).translate(0, 4.08, 0), C.snow));
    return join(p);
  }
  p.push(solid(lathe([[0, 0], [0.34, 0], [0.34, 0.14], [0.2, 0.3], [0.1, 0.5], [0.08, 3.1], [0.16, 3.2], [0, 3.24]], 8), C.iron));
  p.push(at(solid(new THREE.CylinderGeometry(0.3, 0.2, 0.1, 6), C.iron), 0, 3.3, 0));
  p.push(at(lit(new THREE.CylinderGeometry(0.26, 0.18, 0.52, 6), C.glassHot, 1.5), 0, 3.6, 0));
  for (let i = 0; i < 6; i++) p.push(bar([Math.cos((i / 6) * 6.283) * 0.2, 3.34, Math.sin((i / 6) * 6.283) * 0.2], [Math.cos((i / 6) * 6.283) * 0.28, 3.88, Math.sin((i / 6) * 6.283) * 0.28], 0.035, C.iron));
  p.push(solid(new THREE.ConeGeometry(0.4, 0.34, 6).translate(0, 4.05, 0), C.iron));
  p.push(at(solid(new THREE.SphereGeometry(0.34, 7, 3, 0, 6.3, 0, 1.4), C.snow), 0, 4.02, 0, 0, 0, 0, [1.05, 0.72, 1.05]));
  return join(p);
}

/** Lichterkette zwischen zwei Masten: Länge 1 entlang x (wird gestreckt), hängt in der Mitte durch */
export function lights(span: number, sag: number, h0: number, lo = false): Geo {
  const p: Geo[] = [], n = lo ? 8 : 14, cols = [C.yellow, C.pink, C.cyan, 0xfff1c9];
  const y = (t: number) => h0 - sag * 4 * t * (1 - t);
  const pts: V[] = Array.from({ length: n + 1 }, (_, i) => [(i / n - 0.5) * span, y(i / n), 0]);
  if (!lo) p.push(tube(pts, 0.025, C.iron, 3 + 1));
  for (let i = 1; i < n * 2; i += 2) {
    const t = i / (n * 2);
    p.push(at(lit(lo ? new THREE.TetrahedronGeometry(0.24, 0) : new THREE.OctahedronGeometry(0.16, 0), cols[((i - 1) / 2) % 4], 1.6), (t - 0.5) * span, y(t) - 0.2, 0, 0, 0, 0, [1, 1.35, 1]));
  }
  for (const s of [-1, 1]) {
    p.push(solid(new THREE.CylinderGeometry(0.08, 0.13, h0 + 3, lo ? 3 : 6, 1, lo).translate((s * span) / 2, h0 / 2 - 1.4, 0), C.wood));
    if (!lo) p.push(at(pillow(0.3, 0.3, 0.13, 5, 2, 2), (s * span) / 2, h0 + 0.12, 0));
  }
  return join(p);
}

/** Marktstand mit gestreiftem Dach, Theke und warmem Licht */
export function stall(stripe: number): Geo {
  const p: Geo[] = [], w = 3.4, d = 2.2;
  for (const x of [-1, 1]) for (const z of [-1, 1]) p.push(box(0.14, z > 0 ? 2.4 : 2.9, 0.14, x * (w / 2 - 0.1), -0.3, z * (d / 2 - 0.1), C.wood, 0.02));
  p.push(box(w - 0.1, 0.95, 0.12, 0, 0, d / 2 - 0.12, C.plank, 0.02), box(w + 0.2, 0.1, 0.62, 0, 0.95, d / 2 - 0.2, C.honey, 0.03), box(w - 0.2, 2.2, 0.08, 0, 0, -d / 2 + 0.1, C.woodD, 0.02));
  for (let i = 0; i < 5; i++) p.push(solid(new THREE.BoxGeometry(0.03, 0.85, 0.04).translate((i - 2) * 0.62, 0.5, d / 2 - 0.05), C.woodD));
  const n = 8, L = d + 1;
  for (let i = 0; i < n; i++) p.push(at(solid(new THREE.BoxGeometry((w + 0.5) / n, 0.08, L), i % 2 ? 0xfff4e2 : stripe), ((i + 0.5) / n - 0.5) * (w + 0.5), 2.42, 0.12, 0.24));
  p.push(at(pillow(w + 0.4, L * 0.92, 0.26, stripe % 97, 5, 3, 0.4), 0, 2.48, 0.05, 0.24));
  // Waren: Tassen, Körbe, Lebkuchen
  const goods = [C.red, C.honey, C.cyan, 0xfff1d0, C.pink];
  for (let i = 0; i < 6; i++) p.push(i % 2 ? solid(new THREE.CylinderGeometry(0.1, 0.09, 0.22, 7).translate((i - 2.5) * 0.5, 1.16, d / 2 - 0.12), goods[i % 5]) : solid(cbox(0.32, 0.2, 0.3, 0.05).translate((i - 2.5) * 0.5, 1.15, d / 2 - 0.2), goods[i % 5]));
  p.push(bulb(-0.8, 2.05, 0.75, 0.13, C.glassHot, 1.6), bulb(0.8, 2.05, 0.75, 0.13, C.glassHot, 1.6));
  p.push(lit(new THREE.PlaneGeometry(w - 0.6, 1.0).translate(0, 1.55, -d / 2 + 0.15), 0xf0a653, 0.7));
  return join(p);
}

/** Schneemann mit Schal, Zylinder und Karottennase */
export function snowman(): Geo {
  const ball = (r: number, y: number, s: number) => face(at(new THREE.IcosahedronGeometry(r, 1), 0, y, 0, s, s * 2, 0), (f) => (f.ny > -0.1 ? C.snow : C.snowB), 0.012);
  const p: Geo[] = [ball(0.8, 0.62, 1), ball(0.58, 1.62, 2), ball(0.42, 2.38, 3)];
  p.push(solid(new THREE.ConeGeometry(0.08, 0.5, 6).rotateX(Math.PI / 2).translate(0, 2.36, 0.62), C.orange));
  for (const s of [-1, 1]) p.push(solid(new THREE.IcosahedronGeometry(0.055, 0).translate(s * 0.15, 2.5, 0.37), C.navy), bar([s * 0.45, 1.75, 0], [s * 1.25, 2.2, 0.15], 0.07, C.bark), bar([s * 1.0, 2.05, 0.1], [s * 1.2, 1.9, 0.2], 0.05, C.bark));
  for (let i = 0; i < 3; i++) p.push(solid(new THREE.IcosahedronGeometry(0.06, 0).translate(0, 1.38 + i * 0.22, 0.56 - Math.abs(i - 1) * 0.03), C.navy));
  p.push(solid(new THREE.TorusGeometry(0.4, 0.11, 5, 10).rotateX(Math.PI / 2).translate(0, 2.05, 0), C.red), at(box(0.2, 0.7, 0.09, 0, -0.7, 0, C.red, 0.03), 0.25, 2.05, 0.42, -0.1, 0.2, 0.12));
  p.push(solid(new THREE.CylinderGeometry(0.5, 0.5, 0.06, 10).translate(0, 2.72, 0), C.navy), solid(new THREE.CylinderGeometry(0.31, 0.33, 0.5, 10).translate(0, 2.98, 0), C.navy), solid(new THREE.CylinderGeometry(0.34, 0.34, 0.1, 10).translate(0, 2.8, 0), C.red));
  return join(p);
}

/** gefrorener Dorfbrunnen */
export function fountain(): Geo {
  const p: Geo[] = [];
  p.push(grad(new THREE.CylinderGeometry(2.1, 2.3, 1.6, 8).translate(0, -0.1, 0), C.stoneD, C.stoneL, -0.6, 0.7));
  p.push(solid(new THREE.CylinderGeometry(1.8, 1.8, 0.06, 8).translate(0, 0.76, 0), 0x9fdcff, 0.03));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    p.push(at(solid(cbox(1.72, 0.24, 0.42, 0.05), shade(C.stoneL, i % 2 ? 0.05 : -0.05)), Math.sin(a) * 1.95, 0.95, Math.cos(a) * 1.95, 0, a));
    p.push(at(pillow(1.7, 0.4, 0.13, i, 3, 1, 0.5), Math.sin(a) * 1.95, 1.07, Math.cos(a) * 1.95, 0, a));
  }
  p.push(solid(lathe([[0, 0.7], [0.4, 0.7], [0.32, 1.1], [0.22, 1.4], [0.26, 2.3], [0.42, 2.5], [0.42, 2.66], [0, 2.7]], 8), C.stone));
  p.push(at(solid(new THREE.SphereGeometry(0.42, 7, 4, 0, 6.3, 0, 1.5), C.snow), 0, 2.6, 0, 0, 0, 0, [1, 0.8, 1]));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    p.push(bar([Math.cos(a) * 0.25, 1.9, Math.sin(a) * 0.25], [Math.cos(a) * 0.75, 1.95, Math.sin(a) * 0.75], 0.09, C.iron));
    p.push(solid(new THREE.ConeGeometry(0.13, 1.15, 5).rotateX(Math.PI).translate(Math.cos(a) * 0.76, 1.36, Math.sin(a) * 0.76), 0xbfeaff, 0.04));
  }
  return join(p);
}

/** Bank mit Schneekissen */
export function bench(): Geo {
  const p: Geo[] = [];
  for (const s of [-1, 1]) p.push(box(0.12, 0.5, 0.5, s * 0.7, 0, 0, C.iron, 0.02), box(0.1, 0.6, 0.08, s * 0.7, 0.5, -0.24, C.iron, 0.02));
  for (let i = 0; i < 3; i++) p.push(box(1.9, 0.07, 0.15, 0, 0.5, -0.17 + i * 0.18, C.honey, 0.02));
  for (let i = 0; i < 2; i++) p.push(box(1.9, 0.16, 0.06, 0, 0.72 + i * 0.22, -0.26, C.honey, 0.02));
  p.push(at(pillow(1.8, 0.5, 0.17, 8, 4, 2, 0.4), 0, 0.57, 0.02));
  return join(p);
}

/** Schlitten, an die Wand oder in den Schnee gestellt */
export function sled(): Geo {
  const p: Geo[] = [];
  for (const s of [-1, 1]) p.push(tube([[s * 0.28, 0.42, 0.95], [s * 0.28, 0.2, 0.88], [s * 0.28, 0.04, 0.7], [s * 0.28, 0.03, -0.7]], 0.035, C.red, 5), bar([s * 0.28, 0.04, 0.4], [s * 0.28, 0.34, 0.4], 0.06, C.wood), bar([s * 0.28, 0.04, -0.45], [s * 0.28, 0.34, -0.45], 0.06, C.wood));
  for (let i = 0; i < 4; i++) p.push(box(0.14, 0.05, 1.45, -0.27 + i * 0.18, 0.34, -0.02, i % 2 ? C.honey : C.plank, 0.015));
  p.push(tube([[-0.28, 0.42, 0.95], [0.28, 0.42, 0.95]], 0.035, C.red, 5));
  return join(p);
}

/** Holzzaun-Stück, Länge 4 entlang z */
export function fence(): Geo {
  const p: Geo[] = [];
  for (const z of [-2, 0]) {
    p.push(box(0.17, 1.35, 0.17, 0, -0.3, z, C.wood, 0.03), at(pillow(0.27, 0.27, 0.13, 7 + z, 2, 2, 0.5), 0, 1.05, z));
  }
  for (const [y, k] of [[0.35, 0.03], [0.78, -0.03]] as const) p.push(bar([0.02, y + k, -2.05], [0.02, y - k, 2.05], 0.1, C.woodL, 4, 0.17));
  p.push(at(pillow(0.17, 3.7, 0.1, 19, 1, 7, 0.4), 0.02, 0.86, 0));
  return join(p);
}

/**
 * Haus, über das man springt: First quer zur Fahrt, zur Bergseite ein kurzes, zur Talseite ein langes Dach.
 * Maße wie im Element (hw halbe Breite, D Tiefe, eave/ridge über dem Hang, zm = Lage des Firsts), slope = Gefälle.
 * x = quer, z = entlang (0 = Mitte), y = 0 am Hang in der Mitte.
 */
export function* jumpHouse(hw: number, D: number, eave: number, ridge: number, zm: number, slope: number, seed: number, rampW: number): Generator<void, Geo[]> {
  const p: Geo[] = [], rnd = rng(seed + 3);
  const z0 = -D / 2, z1 = D / 2, gy = (z: number) => -slope * z;
  const woods = [0x9a5f38, 0x7f4a31, 0xb07040], shuts = [0xc4453d, 0x2f7d63, 0x33608f, 0xe0a030];
  const wood = woods[seed % 3], shut = shuts[(seed >> 2) % 4], plaster = [C.plaster, 0xf6d9a8, 0xe9eef5][(seed >> 4) % 3];
  const Y0 = eave + gy(z0), Ym = ridge + gy(zm), Y1 = eave + gy(z1), T = 0.42; // Dach samt Schnee liegt genau unter der Fahrfläche
  const i0 = z0 + 0.7, i1 = z1 - 0.7, W = hw - 0.55;
  const roofY = (z: number) => (z < zm ? Y0 + ((Ym - Y0) * (z - z0)) / (zm - z0) : Ym + ((Y1 - Ym) * (z - zm)) / (z1 - zm)) - T - 0.12;
  // Seitenwände (Umriss in z/y), unten Stein, oben Holz
  const mid = Math.max(gy(z0) + eave * 0.42, gy(0) + eave * 0.3);
  const poly = (lo: (z: number) => number, hi: (z: number) => number): Pt[] => {
    const zs = [i0, zm, i1], pts: Pt[] = [];
    for (const z of zs) pts.push([-z, Math.max(lo(z), hi(z) - 20)]);
    for (const z of zs.reverse()) pts.push([-z, hi(z)]);
    return pts;
  };
  const deep = Math.min(gy(z1), gy(z0)) - 1.5;
  for (const s of [-1, 1]) {
    p.push(at(solid(prism(poly(() => deep, (z) => Math.min(mid, roofY(z))), 0.3), plaster, 0.03), s * W, 0, 0, 0, Math.PI / 2, 0));
    p.push(at(solid(prism(poly(() => mid - 0.05, (z) => Math.max(mid, roofY(z))), 0.36), wood, 0.05), s * W, 0, 0, 0, Math.PI / 2, 0));
    p.push(box(0.44, 0.22, i1 - i0 + 0.2, s * W, mid - 0.16, (i0 + i1) / 2, shade(wood, -0.28), 0.03));
    // Fenster in der Seite, unter dem First
    const n = Math.max(2, Math.floor((i1 - i0) / 2.6));
    for (let i = 0; i < n; i++) {
      if (!(i % 2)) yield;
      const z = i0 + ((i + 0.5) / n) * (i1 - i0), top = roofY(z);
      const y = mid + 1.15;
      if (y + 0.75 < top) p.push(...put(win({ w: 0.95, h: 1.05, shut, dark: rnd() < 0.2 }), s * (W + 0.19), y, z, (s * Math.PI) / 2));
      if (mid - 1.6 > gy(z) + 0.3) p.push(...put(win({ w: 0.95, h: 1.0, shut, dark: rnd() < 0.3 }), s * (W + 0.16), mid - 1.1, z, (s * Math.PI) / 2));
    }
  }
  // Wand zum Fahrer (z0) und Talwand (z1)
  const wall = (z: number, top: number, ry: number, sg: number) => {
    const g = gy(z);
    p.push(grad(new THREE.BoxGeometry(W * 2 + 0.3, top - deep, 0.3).translate(0, (top + deep) / 2, z), shade(plaster, -0.2), plaster, g, g + 1.5));
    const yb = Math.max(g + top * 0, mid);
    if (top - yb > 0.4) p.push(at(planks(yb, top, () => -W - 0.2, () => W + 0.2, 0.17, wood, 0.42, rnd), 0, 0, z, 0, ry, 0), box(W * 2 + 0.6, 0.2, 0.44, 0, yb - 0.1, z, shade(wood, -0.28), 0.03));
    for (const s of [-1, 1]) {
      p.push(box(0.3, top - g + 0.6, 0.3, s * (W + 0.02), g - 0.6, z + sg * 0.06, shade(wood, -0.32), 0.03));
      // Fenster neben der Schanze
      const xs = hw - rampW / 2 > 3.4 ? [hw - 1.5, hw - 3.3] : [hw - 1.6];
      for (const x of xs) {
        const hgt = top - g;
        if (hgt > 1.7) p.push(...put(win({ w: 0.95, h: Math.min(1.15, hgt - 1), shut, box: 0xff5d7a }), s * x, g + hgt * 0.55, z + sg * 0.2, ry));
      }
    }
  };
  yield;
  wall(i0, roofY(i0), Math.PI, -1);
  yield;
  wall(i1, roofY(i1), 0, 1);
  // Dachflächen: Bretter, Schnee, Eiszapfen
  const plane = (za: number, ya: number, zb: number, yb: number, sd: number) => {
    const L = Math.hypot(zb - za, yb - ya), a = Math.atan2(ya - yb, zb - za), cz = (za + zb) / 2, cy = (ya + yb) / 2;
    p.push(at(solid(cbox(hw * 2 + 0.5, 0.16, L + 0.1, 0.04), shade(wood, -0.1)), 0, cy - T - 0.04, cz, a));
    p.push(at(pillow(hw * 2 + 0.4, L + 0.05, T, seed % 91 + sd, 7, Math.max(3, Math.round(L / 1.7)), 0.4), 0, cy - T + 0.02, cz, a));
    for (const s of [-1, 1]) p.push(at(solid(cbox(0.1, 0.34, L + 0.2, 0.02), shade(wood, 0.2)), s * (hw + 0.27), cy - T - 0.03, cz, a));
  };
  yield;
  plane(z0, Y0, zm, Ym, 1);
  yield;
  plane(zm, Ym, z1, Y1, 2);
  yield;
  p.push(at(pillow(hw * 2 + 0.45, 1.0, 0.24, seed % 53, 7, 3, 0.8), 0, Ym - 0.2, zm));
  p.push(at(icicles(hw * 2, 13, 0.5, seed), 0, Y0 - T - 0.1, z0));
  // Lichterkette am Dachrand zeigt den Sprung
  const nb = Math.round(hw * 1.7), cols = [C.yellow, 0xfff1c9, C.pink, 0xfff1c9];
  for (let i = 0; i <= nb; i++) p.push(at(lit(new THREE.OctahedronGeometry(0.13, 0), cols[i % 4], 1.6), (i / nb - 0.5) * hw * 2, Y0 - T - 0.16, z0 - 0.16));
  // Kamine außen (nicht in der Flugbahn), Gauben mit Licht
  p.push(...chimney((seed % 2 ? 1 : -1) * (hw - 1.4), Ym - 1.2, zm + 0.9, 2.1, 0.85));
  yield;
  if (hw > 6) {
    const zg = z0 + (zm - z0) * 0.45, yg = Y0 + (Ym - Y0) * 0.45;
    for (const s of [-1, 1]) {
      const x = s * (hw * 0.62);
      p.push(box(1.5, 1.15, 1.7, x, yg - 0.75, zg + 0.35, wood, 0.03), ...put(win({ w: 0.8, h: 0.62 }), x, yg + 0.02, zg - 0.52, Math.PI));
      p.push(at(pillow(1.9, 2.0, 0.26, 60 + s, 3, 3, 0.5), x, yg + 0.4, zg + 0.3, -0.1));
    }
  }
  return p;
}
