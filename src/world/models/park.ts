// Park: Rails und Boxen, Verkleidung der Schanzen, Halfpipe-Kanten, Pistenraupe, Schilder, Stangen, Sessellift.
// Jede Zone baut dasselbe Element aus ihrem eigenen Material: Gipfel = lackierter Stahl, Wald = Stämme,
// Dorf = Bretter und Schmiedeeisen, Stadion = LED.
import * as THREE from 'three';
import type { Rail } from '../course';
import { Kicker, Pipe } from '../features';
import type { Zone } from '../zones';
import { C, Geo, V, at, bar, box, bulb, cbox, face, grad, join, lathe, lit, mixHex, pillow, prism, shade, solid, tube } from './kit';
import { logPiece, logPile, rockPile } from './nature';
import { jumpHouse } from './village';

export type GroundFn = (x: number, z: number) => number;

const q0 = new THREE.Quaternion(), vZ = new THREE.Vector3(0, 0, 1);
/** Teil (entlang z gebaut) auf eine Rail-Strecke legen; ox.. = Ursprung des Abschnitts */
function along(g: Geo, mid: THREE.Vector3, d: THREE.Vector3, ox: number, oy: number, oz: number, dy = 0) {
  g.applyQuaternion(q0.setFromUnitVectors(vZ, d));
  g.translate(mid.x - ox, mid.y - oy + dy, mid.z - oz);
  return g;
}

const RAIL_COL = [C.pink, C.cyan, C.yellow, C.orange, 0x8a5bff];

/** Rail oder Box im Look ihrer Zone */
export function railModel(r: Rail, ground: GroundFn, i: number, ox: number, oy: number, oz: number): Geo[] {
  const p: Geo[] = [], z = r.zone, isBox = r.kind === 'box', acc = RAIL_COL[i % RAIL_COL.length];
  const arch = r.shape === 'rainbow';
  const arcCols = [C.red, C.orange, C.yellow, 0x3ccf7a, C.cyan, C.blue, 0x8a5bff, C.pink];
  r.segs.forEach((sg, k) => {
    const mid = sg.a.clone().addScaledVector(sg.d, sg.len / 2), L = sg.len;
    const add = (g: Geo, dy = 0) => p.push(along(g, mid, sg.d, ox, oy, oz, dy));
    if (z === 'forest') {
      if (isBox) {
        // halbierter Stamm: oben glatt gehobelt
        const R = 0.42, n = 8, sh: [number, number][] = [];
        for (let a = 0; a <= n; a++) sh.push([Math.cos(Math.PI + (a / n) * Math.PI) * R, Math.sin(Math.PI + (a / n) * Math.PI) * R * 0.95]);
        const g = prism(sh, L + 0.04);
        add(face(g, (f) => (Math.abs(f.nz) > 0.8 ? C.cut : f.ny > 0.7 ? C.cut : mixHex(shade(C.bark, -0.2), C.barkL, 0.5 + f.nx * 0.4)), 0.05));
        for (const x of [-0.16, 0.05, 0.22]) add(solid(new THREE.BoxGeometry(0.025, 0.012, L * 0.96).translate(x, 0.004, 0), C.cutD));
      } else add(joinRaw(logPiece(0.17, L + (arch ? 0.06 : 0.1), 7 + k + i, false, 7, true)), -0.17);
    } else if (z === 'village') {
      if (isBox) {
        for (let b = 0; b < 3; b++) add(solid(cbox(0.2, 0.1, L + 0.03, 0.02).translate((b - 1) * 0.215, -0.05, 0), [C.honey, C.plank, C.honey][b]));
        add(solid(new THREE.BoxGeometry(0.44, 0.16, L).translate(0, -0.18, 0), C.woodD));
        for (const s of [-1, 1]) add(solid(cbox(0.06, 0.2, L + 0.02, 0.01).translate(s * 0.3, -0.13, 0), shade(C.red, k % 2 ? 0 : 0.05)));
      } else {
        add(solid(new THREE.CylinderGeometry(0.075, 0.075, L + 0.04, 8).rotateX(Math.PI / 2).translate(0, -0.075, 0), 0x3c4468));
        add(solid(new THREE.CylinderGeometry(0.035, 0.035, L, 5).rotateX(Math.PI / 2).translate(0, -0.42, 0), 0x3c4468));
      }
    } else {
      const led = z === 'stadium';
      if (isBox) {
        add(solid(cbox(r.width + 0.12, 0.1, L + 0.02, 0.035).translate(0, -0.05, 0), 0xf3f6ff));
        add(solid(new THREE.BoxGeometry(r.width - 0.02, 0.34, L).translate(0, -0.27, 0), led ? C.navy : C.navyL));
        for (const s of [-1, 1]) {
          add(led ? lit(new THREE.BoxGeometry(0.03, 0.12, L).translate(s * (r.width / 2 + 0.005), -0.19, 0), acc, 2) : solid(new THREE.BoxGeometry(0.03, 0.2, L).translate(s * (r.width / 2 + 0.005), -0.22, 0), acc));
        }
        // Streifen quer: zeigen Tempo und Länge
        for (let t = -L / 2 + 0.8; t < L / 2 - 0.2; t += 1.6) add(solid(new THREE.BoxGeometry(r.width + 0.1, 0.012, 0.16).translate(0, 0.004, t), acc));
      } else {
        const col = arch ? arcCols[k % 8] : led ? 0xe9f0ff : acc;
        add(solid(new THREE.CylinderGeometry(0.08, 0.08, L + 0.05, 8).rotateX(Math.PI / 2).translate(0, -0.08, 0), col));
        if (led) add(lit(new THREE.BoxGeometry(0.05, 0.05, L).translate(0, -0.2, 0), arch ? arcCols[k % 8] : acc, 2));
        else add(solid(new THREE.CylinderGeometry(0.04, 0.04, L, 5).rotateX(Math.PI / 2).translate(0, -0.34, 0), C.steelL));
      }
    }
  });
  // Stützen
  const n = Math.max(2, Math.round(r.total / (z === 'forest' ? 4.2 : 3.4))), pt = new THREE.Vector3(), dir = new THREE.Vector3();
  for (let k = 0; k <= n; k++) {
    let d = 0.35 + ((r.total - 0.7) * k) / n;
    for (const sg of r.segs) {
      if (d <= sg.len + 1e-6 || sg === r.segs[r.segs.length - 1]) {
        pt.copy(sg.a).addScaledVector(sg.d, d);
        dir.copy(sg.d);
        break;
      }
      d -= sg.len;
    }
    const g = ground(pt.x, pt.z), h = pt.y - g, x = pt.x - ox, y = g - oy, zz = pt.z - oz;
    if (h < 0.12) continue;
    if (z === 'forest') {
      // gekreuzte Knüppel
      const w = 0.3 + h * 0.4, top = h - (isBox ? 0.3 : 0.24);
      for (const s of [-1, 1]) p.push(bar([x + s * w, y - 0.25, zz + s * 0.06], [x - s * 0.2, y + top + 0.12, zz + s * 0.06], 0.15, s > 0 ? C.bark : C.barkL, 6));
      if (k % 2 === 0) p.push(at(pillow(0.7, 0.5, 0.2, k + i, 2, 2, 0.2), x, y - 0.02, zz));
    } else if (z === 'village') {
      if (isBox) {
        for (const s of [-1, 1]) p.push(bar([x + s * (0.3 + h * 0.25), y - 0.2, zz], [x - s * 0.12, y + h - 0.2, zz], 0.11, C.wood));
        p.push(box(0.75, 0.09, 0.12, x, y + h * 0.35, zz, C.woodD, 0.02));
      } else {
        p.push(box(0.09, h, 0.09, x, y - 0.1, zz, 0x3c4468, 0.02), solid(new THREE.IcosahedronGeometry(0.1, 0).translate(x, y + h - 0.45, zz), 0xd8a53c), box(0.42, 0.16, 0.42, x, y - 0.06, zz, C.stone, 0.05));
      }
    } else {
      const led = z === 'stadium';
      if (isBox) {
        p.push(box(0.4, h - 0.3, 0.12, x, y - 0.05, zz, led ? C.navyL : C.steelD, 0.03), box(0.9, 0.1, 0.4, x, y - 0.03, zz, C.steelD, 0.03));
      } else {
        for (const s of [-1, 1]) p.push(bar([x + s * (0.16 + h * 0.22), y - 0.1, zz], [x, y + h - 0.1, zz], 0.07, led ? C.steelL : C.steel, 5));
        p.push(box(0.6 + h * 0.4, 0.07, 0.3, x, y, zz, C.steelD, 0.02));
      }
    }
  }
  // Treppe unter dem Handlauf im Dorf
  if (z === 'village' && !isBox && !arch) {
    const a = r.pts[0], b = r.pts[r.pts.length - 1], L = b.z - a.z, m = Math.max(4, Math.round(L / 0.85));
    for (let k = 0; k < m; k++) {
      const t = (k + 0.5) / m, zz = a.z + L * t, xx = a.x + (b.x - a.x) * t + 1.15;
      const g0 = ground(xx, zz - L / m / 2);
      p.push(box(1.7, 0.6, L / m + 0.02, xx - ox, g0 - 0.42 - oy, zz - oz, k % 2 ? C.stoneL : C.stone, 0.04));
    }
    for (const s of [0, 1]) {
      const zz = a.z + L * s, xx = a.x + (b.x - a.x) * s + 1.15 + 1.05;
      p.push(box(0.36, 1.0, 0.36, xx - ox, ground(xx, zz) - 0.2 - oy, zz - oz, C.stoneL, 0.05), at(pillow(0.46, 0.46, 0.16, 3 + s, 2, 2, 0.4), xx - ox, ground(xx, zz) + 0.8 - oy, zz - oz));
    }
  }
  // Fähnchen am Anfang: man sieht die Rail von weitem
  const e = r.pts[0], ex = e.x - ox + 0.75, ez = e.z - oz - 0.2, ey = ground(e.x + 0.75, e.z - 0.2) - oy;
  if (z === 'summit' || z === 'stadium') p.push(...flagPole(ex, ey, ez, 1.7, acc, z === 'stadium'));
  return p;
}

const joinRaw = (gs: Geo[]) => join(gs);

/** Stange mit kleinem Wimpel (weht) */
function flagPole(x: number, y: number, z: number, h: number, col: number, led = false): Geo[] {
  const w = 0.62, hh = 0.4;
  const pl = new THREE.PlaneGeometry(w, hh, 3, 1).translate(w / 2, 0, 0), ps = pl.attributes.position;
  for (let i = 0; i < ps.count; i++) ps.setY(i, ps.getY(i) * (1 - (ps.getX(i) / w) * 0.75));
  const back = pl.clone().toNonIndexed();
  const fl = (g: Geo) => face(g, () => col, 0.02, led ? 0.6 : 0, (vx) => (vx / w) * 0.1);
  const a = fl(pl), b = fl(flipTri(back));
  for (const g of [a, b]) at(g, x, y + h - hh / 2, z, 0, -0.35);
  return [solid(new THREE.CylinderGeometry(0.03, 0.035, h + 0.5, 5).translate(x, y + h / 2 - 0.25, z), led ? C.white : 0xf3d489), a, b];
}
function flipTri(g: Geo) {
  const a = g.attributes.position.array as Float32Array;
  for (let i = 0; i < a.length; i += 9) for (let q = 0; q < 3; q++) [a[i + q], a[i + 3 + q]] = [a[i + 3 + q], a[i + q]];
  return g;
}

/** Streifen auf dem Schnee: folgt der Oberfläche von (ua, sa) nach (ub, sb), Breite w (längs) */
function decal(pts: [number, number][], w: number, y: (u: number, s: number) => number, X: (u: number, s: number) => number, hex: number, glow = 0): Geo {
  const pos: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ua, sa] = pts[i], [ub, sb] = pts[i + 1];
    const P = (u: number, s: number): V => [X(u, s), y(u, s), s];
    const a = P(ua, sa), b = P(ub, sb), c = P(ub, sb + w), d = P(ua, sa + w);
    if (ub > ua) pos.push(...a, ...d, ...c, ...a, ...c, ...b);
    else pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)) as Geo;
  return glow ? lit(g, hex, glow) : solid(g, hex, 0);
}

export const ZONE_ACC: Record<Zone, [number, number]> = {
  summit: [C.pink, C.yellow],
  forest: [C.orange, C.yellow],
  village: [C.yellow, C.red],
  stadium: [C.cyan, C.pink],
};

/** Verkleidung einer Schanze: Kanten, Pfeile auf der Rampe, Pfosten am Absprung, Rückwand, dazu das Ding in der Lücke */
export function* kickerModel(k: Kicker, cx: (s: number) => number, ground: GroundFn, ox: number, oy: number, oz: number, slope: number): Generator<void, Geo[]> {
  const p: Geo[] = [], z = k.zone, [acc, acc2] = ZONE_ACC[z], led = z === 'stadium';
  const lip = k.lipS, L = k.Lr, H = k.H;
  const X = (u: number, s: number) => cx(s) + u;
  const Y = (u: number, s: number) => ground(X(u, s), s) + k.hm(u, s);
  const loc = (g: Geo) => (g.translate(-ox, -oy, -oz), g);
  // Pfeile zeigen nach oben: hier wird gesprungen
  const nCh = k.size === 'MINI' ? 0 : H < 1.5 ? 2 : 3, cw = k.w * 0.2;
  for (let i = 0; i < nCh; i++) {
    const s0 = k.s0 + L * (0.3 + (i * 0.54) / nCh), w = 0.34 + H * 0.05, rise = cw * 0.55;
    const y = (u: number, s: number) => Y(u, s) + 0.045;
    const col = i === nCh - 1 ? acc : mixHex(acc, C.snow, 0.32 * (nCh - 1 - i));
    for (const sg of [-1, 1]) p.push(loc(decal([[k.uc + sg * cw, s0], [k.uc + sg * cw * 0.5, s0 + rise * 0.5], [k.uc, s0 + rise]], w, y, X, col, led ? 0.9 : 0)));
  }
  // Kanten der Rampe
  const e = k.w / 2 + 0.12, n = Math.max(4, Math.round(L / 1.6));
  for (const sg of [-1, 1]) {
    const pts: V[] = [];
    for (let i = 0; i <= n; i++) {
      const s = k.s0 + L * (0.14 + (0.86 * i) / n) - 0.03, u = k.uc + sg * e;
      pts.push([X(u, s), Y(k.uc + sg * (k.w / 2 - 0.05), s) + 0.02, s]);
    }
    if (z === 'forest') for (let i = 0; i < pts.length - 1; i++) p.push(loc(bar(pts[i], pts[i + 1], 0.32, i % 2 ? C.barkL : C.bark, 7)));
    else if (z === 'village') for (let i = 0; i < pts.length - 1; i++) p.push(loc(bar(pts[i], pts[i + 1], 0.14, i % 2 ? C.honey : C.plank, 4, 0.34)));
    else if (led) p.push(loc(tube(pts.map(([a, b, c]) => [a, b + 0.03, c] as V), 0.075, sg > 0 ? acc : acc2, 5, 2)));
    else p.push(loc(tube(pts, 0.07, acc, 5)));
    // Pfosten am Absprung
    const pu = k.uc + sg * (k.w / 2 + 0.42), px = X(pu, lip - 0.1) - ox, pg = ground(X(pu, lip), lip) - oy, top = H + (H > 4 ? 2.3 : 1.5), pz = lip - 0.1 - oz;
    if (k.mini) continue;
    if (z === 'forest') {
      p.push(grad(new THREE.CylinderGeometry(0.17, 0.21, top + 0.6, 7).translate(px, pg + top / 2 - 0.3, pz), shade(C.bark, -0.2), C.barkL, pg, pg + top));
      p.push(at(pillow(0.42, 0.42, 0.2, 9, 2, 2, 0.4), px, pg + top, pz), solid(new THREE.CylinderGeometry(0.225, 0.225, 0.26, 7).translate(px, pg + top - 0.5, pz), acc));
      if (H > 1.8) p.push(at(lit(new THREE.CylinderGeometry(0.13, 0.1, 0.26, 6), C.glassHot, 1.4), px + sg * -0.34, pg + top - 0.62, pz), bar([px, pg + top - 0.36, pz], [px - sg * 0.36, pg + top - 0.36, pz], 0.06, C.iron));
    } else if (z === 'village') {
      p.push(box(0.2, top + 0.4, 0.2, px, pg - 0.4, pz, C.wood, 0.035));
      p.push(solid(new THREE.CylinderGeometry(0.2, 0.15, 0.06, 6).translate(px, pg + top + 0.03, pz), C.iron), lit(new THREE.CylinderGeometry(0.19, 0.13, 0.36, 6).translate(px, pg + top + 0.24, pz), C.glassHot, 1.6), solid(new THREE.ConeGeometry(0.28, 0.22, 6).translate(px, pg + top + 0.52, pz), C.iron));
    } else if (led) {
      p.push(box(0.26, top + 0.4, 0.26, px, pg - 0.4, pz, C.navy, 0.04), lit(new THREE.BoxGeometry(0.1, top * 0.8, 0.04).translate(px, pg + top * 0.55, pz - 0.15), sg > 0 ? acc : acc2, 2), lit(new THREE.IcosahedronGeometry(0.17, 0).translate(px, pg + top + 0.18, pz), C.white, 2));
    } else p.push(...flagPole(px, pg, pz, top + 0.5, sg > 0 ? acc : acc2));
  }
  // Rückwand unter der Kante bei Gap-Kickern: Stämme, Bretter oder Platten
  if (k.gap && H > 1.6) {
    const w = k.w - 0.1, zb = lip + 0.12 - oz, xb = X(k.uc, lip) - ox, gb = ground(X(k.uc, lip), lip) - oy, rows = Math.max(2, Math.round(H / (z === 'forest' ? 0.52 : 0.62)));
    for (let i = 0; i < rows; i++) {
      const y = gb + ((i + 0.5) / rows) * (H - 0.16);
      if (z === 'forest') p.push(solid(new THREE.CylinderGeometry(H / rows / 2, H / rows / 2, w + (i % 2) * 0.4, 7).rotateZ(Math.PI / 2).translate(xb, y, zb), i % 2 ? C.bark : C.barkL));
      else p.push(box(w, H / rows - 0.05, 0.12, xb, y - H / rows / 2, zb, z === 'village' ? (i % 2 ? C.plank : C.wood) : led ? (i % 2 ? C.navy : C.navyL) : i % 2 ? 0xf3f6ff : acc, 0.03));
    }
  }
  // in der Lücke
  yield;
  const dk = k.deck;
  if (dk) {
    const sm = k.s0 + (dk.a0 + dk.a1) / 2, xm = X(k.uc, sm), D = dk.a1 - dk.a0, gm = ground(xm, sm);
    const yaw = Math.atan2(cx(sm + 4) - cx(sm - 4), 8);
    let gs: Geo[];
    if (dk.kind === 'house') gs = yield* jumpHouse(dk.hw, D, dk.eave, dk.ridge, dk.am - (dk.a0 + dk.a1) / 2, slope, dk.seed, k.w);
    else if (dk.kind === 'cat') gs = groomer();
    else if (dk.kind === 'logs') gs = logPile(dk.hw * 2, D, dk.eave, dk.ridge, dk.seed);
    else gs = rockPile(dk.hw * 2, D, dk.eave, dk.ridge, dk.seed);
    const tilt = dk.kind === 'house' ? 0 : Math.atan(slope);
    yield;
    for (const g of gs) p.push(at(g, xm - ox, gm - oy, sm - oz, tilt, dk.kind === 'house' ? 0 : yaw, 0));
  }
  return p;
}

/** Kanten, Linien und Fahnen der Halfpipe */
export function pipeModel(f: Pipe, cx: (s: number) => number, ground: GroundFn, ox: number, oy: number, oz: number): Geo[] {
  const p: Geo[] = [], z = f.zone, [acc, acc2] = ZONE_ACC[z], led = z === 'stadium';
  const du = f.fw / 2 + f.dTop, n = Math.round(f.len / 4);
  const Y = (u: number, s: number) => ground(cx(s) + u, s) + f.h(u, s);
  for (const sg of [-1, 1]) {
    const pts: V[] = [];
    for (let i = 0; i <= n; i++) {
      const s = f.s0 + 5 + ((f.len - 10) * i) / n, u = f.uc + sg * (du + 0.12);
      pts.push([cx(s) + u - ox, Y(f.uc + sg * (du + 0.3), s) + 0.04 - oy, s - oz]);
    }
    if (z === 'forest') for (let i = 0; i < n; i++) p.push(bar(pts[i], pts[i + 1], 0.26, i % 2 ? C.bark : C.barkL, 6));
    else p.push(tube(pts, led ? 0.1 : 0.09, sg > 0 ? acc : led ? acc2 : acc, 5, led ? 2 : 0));
    // Fahnen auf dem Deck
    for (let i = 1; i < f.len / 14; i++) {
      const s = f.s0 + i * 14, u = f.uc + sg * (du + f.deck - 0.3), x = cx(s) + u - ox, y = Y(u, s) - oy, zz = s - oz;
      if (led) p.push(box(0.16, 2.1, 0.16, x, y - 0.3, zz, C.navy, 0.03), lit(new THREE.BoxGeometry(0.2, 0.7, 0.2).translate(x, y + 1.6, zz), i % 2 ? acc : acc2, 2));
      else p.push(...flagPole(x, y, zz, 2.3, i % 2 ? acc : acc2));
    }
  }
  return p;
}

/** Pistenraupe: steht mit der Schaufel zum Tal, Mitte im Ursprung, etwa 7,4 m lang und 5,4 m breit */
export function groomer(): Geo[] {
  const p: Geo[] = [], R = 0xe8432f, D = 0x2a2f4a;
  // Ketten
  for (const s of [-1, 1]) {
    const x = s * 1.75;
    const tr = prism([[-2.6, 0.42], [-2.2, 0.02], [2.2, 0.02], [2.7, 0.5], [2.3, 1.02], [-2.2, 1.02]], 1.25);
    p.push(at(solid(tr, 0x23263d), x, 0, 0, 0, Math.PI / 2));
    for (let i = 0; i < 9; i++) p.push(box(1.36, 0.08, 0.16, x, 1.0, -2.1 + i * 0.53, 0x59608a, 0.02));
    for (let i = 0; i < 5; i++) p.push(solid(new THREE.CylinderGeometry(0.36, 0.36, 0.1, 9).rotateZ(Math.PI / 2).translate(x + s * 0.64, 0.5, -1.8 + i * 0.9), i % 2 ? 0x8791b3 : 0x6d769a));
    p.push(at(pillow(1.1, 3.2, 0.14, 5 + s, 2, 5, 0.3), x, 1.06, -0.4));
  }
  // Rumpf, Kabine, Ladefläche
  p.push(solid(at(cbox(2.3, 1.0, 5.2, 0.16), 0, 1.25, -0.1), R));
  p.push(box(2.36, 0.16, 5.24, 0, 0.98, -0.1, C.yellow, 0.03), box(2.9, 0.34, 2.3, 0, 1.62, -1.35, D, 0.06));
  p.push(solid(at(cbox(2.5, 1.45, 1.9, 0.2), 0, 2.36, 0.85), R));
  p.push(lit(at(cbox(2.2, 0.86, 0.1, 0.03), 0, 2.5, 1.82, -0.08), 0xbfe9ff, 0.5));
  for (const s of [-1, 1]) p.push(lit(at(cbox(0.08, 0.82, 1.2, 0.03), s * 1.25, 2.5, 0.9), 0xa9dcf8, 0.5), solid(at(cbox(0.1, 0.5, 0.3, 0.03), s * 1.52, 2.6, 1.75), D));
  p.push(solid(at(cbox(2.6, 0.12, 2.1, 0.04), 0, 3.08, 0.82), 0xffffff));
  for (let i = 0; i < 4; i++) p.push(lit(new THREE.BoxGeometry(0.36, 0.2, 0.14).translate(-0.9 + i * 0.6, 3.16, 1.78), C.glassHot, 2));
  p.push(lit(new THREE.CylinderGeometry(0.13, 0.15, 0.2, 7).translate(0.8, 3.22, 0.2), C.orange, 2));
  p.push(at(pillow(2.3, 1.5, 0.12, 4, 4, 3, 0.3), 0, 3.14, 0.6));
  // Schaufel vorn, Fräse hinten
  const bl = prism([[0, 0], [0.24, 0.05], [0.42, 0.45], [0.38, 1.1], [0.14, 1.3], [0.22, 0.6]], 5.1);
  p.push(at(solid(bl, C.yellow), 0, 0.12, 3.15, 0, -Math.PI / 2), bar([-0.8, 0.9, 2.4], [-1, 0.75, 3.3], 0.2, D), bar([0.8, 0.9, 2.4], [1, 0.75, 3.3], 0.2, D));
  for (const s of [-1, 1]) p.push(at(solid(cbox(1.3, 1.05, 0.12, 0.04), shade(C.yellow, -0.08)), s * 2.35, 0.75, 3.5, 0, s * -0.5));
  p.push(box(5.0, 0.42, 0.75, 0, 0.12, -3.15, D, 0.1), box(4.9, 0.12, 0.8, 0, 0.55, -3.15, R, 0.04));
  for (let i = 0; i < 12; i++) p.push(at(solid(new THREE.BoxGeometry(0.34, 0.03, 0.6), 0x3b4168), -2.25 + i * 0.41, 0.1, -3.72, 0.3));
  return p;
}

/** Pistenstange am Rand */
export function pole(): Geo {
  return join([
    solid(new THREE.CylinderGeometry(0.055, 0.06, 1.3, 6).translate(0, 0.35, 0), C.navyL),
    solid(new THREE.CylinderGeometry(0.06, 0.06, 0.34, 6).translate(0, 1.17, 0), C.orange),
    solid(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 6).translate(0, 1.49, 0), C.white),
    solid(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 6).translate(0, 1.76, 0), C.orange),
  ]);
}

/** Absperrseil mit Wimpeln am Grat: 4 m entlang z */
export function ropeFence(): Geo {
  const p: Geo[] = [], cols = [C.pink, C.yellow, C.cyan];
  p.push(solid(new THREE.CylinderGeometry(0.06, 0.08, 1.9, 6).translate(0, 0.55, -2), 0xf3c873), solid(new THREE.CylinderGeometry(0.075, 0.075, 0.16, 6).translate(0, 1.4, -2), C.pink));
  const pts: V[] = [0, 1, 2, 3, 4].map((i) => [0, 1.25 - 0.3 * 4 * (i / 4) * (1 - i / 4), -2 + i] as V);
  p.push(tube(pts, 0.022, C.navyL, 4));
  for (let i = 0; i < 3; i++) {
    const zz = -1.35 + i * 1.1, t = (zz + 2) / 4, y = 1.25 - 1.2 * t * (1 - t);
    for (const s of [0, 1]) {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(s ? [0, y, zz + 0.22, 0, y, zz - 0.22, 0, y - 0.46, zz] : [0, y, zz - 0.22, 0, y, zz + 0.22, 0, y - 0.46, zz], 3)) as Geo;
      p.push(face(g, () => cols[i], 0, 0, (_x, yy) => (y - yy) * 0.22));
    }
  }
  return join(p);
}

/** Steinmännchen */
export function cairn(): Geo {
  const p: Geo[] = [];
  let y = -0.05;
  [[1.0, 0.42], [0.78, 0.34], [0.86, 0.26], [0.56, 0.3], [0.4, 0.22], [0.24, 0.24]].forEach(([w, h], i) => {
    p.push(at(solid(cbox(w, h, w * 0.86, h * 0.34), shade(i % 2 ? C.stoneL : C.stone, 0.02 * i), 0.05), (i % 2 ? 1 : -1) * 0.04, y + h / 2, 0.03 * i, 0, i * 1.3, (i % 2 ? 1 : -1) * 0.05));
    y += h * 0.94;
  });
  p.push(at(pillow(0.5, 0.45, 0.12, 6, 2, 2, 0.4), 0.05, 1.2, 0));
  return join(p);
}

/** Holz-Wegweiser */
export function signpost(): Geo {
  const p: Geo[] = [box(0.2, 3.1, 0.2, 0, -0.4, 0, C.wood, 0.03), at(pillow(0.34, 0.34, 0.16, 4, 2, 2), 0, 2.7, 0)];
  const arr = (y: number, col: number, ry: number) => p.push(at(solid(prism([[-0.3, -0.2], [1.1, -0.2], [1.4, 0], [1.1, 0.2], [-0.3, 0.2]], 0.09), col), 0, y, 0, 0, ry, 0), at(solid(prism([[0, -0.05], [0.95, -0.05], [1.05, 0], [0.95, 0.05], [0, 0.05]], 0.11), C.white), 0, y, 0, 0, ry, 0));
  arr(2.3, C.yellow, 0.3);
  arr(1.8, C.pink, Math.PI - 0.4);
  arr(1.3, C.cyan, -0.5);
  return join(p);
}

export const LIFT = { H: 9.4, gap: 2 };
/** Lift-Stütze, Seilhöhe LIFT.H über dem Boden */
export function pylon(): Geo {
  const p: Geo[] = [], H = LIFT.H, G = LIFT.gap;
  p.push(solid(cbox(1.7, 3, 1.7, 0.15).translate(0, -1.0, 0), C.stone), at(pillow(1.6, 1.6, 0.22, 8, 3, 3, 0.4), 0, 0.5, 0));
  p.push(grad(new THREE.CylinderGeometry(0.24, 0.42, H + 0.3, 8).translate(0, H / 2 + 0.2, 0), C.steelD, C.steel, 0, H));
  p.push(solid(new THREE.CylinderGeometry(0.31, 0.34, 0.6, 8).translate(0, H * 0.58, 0), C.yellow), solid(new THREE.CylinderGeometry(0.33, 0.36, 0.2, 8).translate(0, H * 0.58 - 0.5, 0), C.navy));
  p.push(box(G * 2 + 1.3, 0.34, 0.5, 0, H + 0.1, 0, C.navyL, 0.06), at(pillow(G * 2 + 1.2, 0.5, 0.2, 9, 5, 2, 0.4), 0, H + 0.44, 0), box(0.8, 0.5, 0.8, 0, H, 0, C.navyL, 0.08));
  for (const s of [-1, 1]) {
    p.push(box(0.2, 0.3, 2.2, s * G, H - 0.14, 0, C.steelD, 0.04), bar([s * 0.3, H - 0.9, 0], [s * (G - 0.2), H + 0.1, 0], 0.12, C.navyL));
    for (let i = 0; i < 4; i++) p.push(solid(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 8).rotateZ(Math.PI / 2).translate(s * G, H - 0.16, -0.8 + i * 0.53), C.yellow));
  }
  for (let i = 0; i < 9; i++) p.push(solid(new THREE.BoxGeometry(0.4, 0.05, 0.05).translate(0, 1.4 + i * 0.8, -0.38 + i * 0.012), C.steelL));
  return join(p);
}

/** Stütze von weitem */
export function pylonFar(): Geo {
  const p: Geo[] = [], H = LIFT.H, G = LIFT.gap;
  p.push(box(1.7, 3, 1.7, 0, -2.5, 0, C.stone, 0), solid(new THREE.CylinderGeometry(0.24, 0.42, H + 0.3, 5, 1, true).translate(0, H / 2 + 0.2, 0), C.steelD), solid(new THREE.CylinderGeometry(0.32, 0.35, 0.8, 5, 1, true).translate(0, H * 0.56, 0), C.yellow));
  p.push(box(G * 2 + 1.3, 0.34, 0.5, 0, H + 0.1, 0, C.navyL, 0), box(G * 2 + 1.2, 0.16, 0.5, 0, H + 0.44, 0, C.snow, 0));
  for (const s of [-1, 1]) p.push(box(0.2, 0.44, 2.2, s * G, H - 0.3, 0, C.steelD, 0));
  return join(p);
}

/** Zweiersessel; hängt am Seil (Ursprung), Rückenlehne bei +z */
export function chair(): Geo {
  const p: Geo[] = [], rod = (a: V, b: V, r: number, col: number) => p.push(bar(a, b, r, col, 3));
  p.push(box(0.26, 0.24, 0.4, 0, -0.24, 0, C.navy, 0));
  rod([0, -0.1, 0], [0, -0.7, 0.24], 0.1, C.steelL);
  rod([0, -0.66, 0.24], [0, -1.34, 0.34], 0.1, C.steelL);
  rod([-0.82, -1.34, 0.34], [0.82, -1.34, 0.34], 0.09, C.steelL);
  p.push(solid(at(cbox(1.56, 0.13, 0.62, 0), 0, -2.02, 0), C.navyL), solid(at(cbox(1.56, 0.62, 0.11, 0.04), 0, -1.68, 0.33, -0.16), C.pink), solid(at(cbox(1.3, 0.1, 0.14, 0), 0, -1.5, 0.27, -0.16), C.white));
  for (const s of [-1, 1]) {
    rod([s * 0.8, -1.36, 0.34], [s * 0.82, -2.0, 0.34], 0.07, C.steelL);
    rod([s * 0.82, -1.62, 0.3], [s * 0.82, -1.62, -0.32], 0.06, C.yellow);
  }
  rod([-0.82, -1.62, -0.32], [0.82, -1.62, -0.32], 0.07, C.yellow);
  rod([0, -1.62, -0.32], [0, -2.5, -0.4], 0.05, C.yellow);
  rod([-0.5, -2.5, -0.4], [0.5, -2.5, -0.4], 0.06, C.yellow);
  return join(p);
}

/** Liftstation: offene Halle mit Holzdach, Glasfront und Umlenkrad (Rad-Mitte wheelH über dem Boden). Seil läuft nach dir·z */
export function station(wheelH: number, dir: number): Geo[] {
  const p: Geo[] = [], G = LIFT.gap, H = wheelH + 2.2;
  p.push(grad(cbox(10, 7, 12, 0.2).translate(0, -3.0, 0), C.stoneD, C.stone, -3, 0.5));
  p.push(box(9.4, 0.14, 11.4, 0, 0.5, 0, C.plank, 0));
  for (let i = 0; i < 9; i++) p.push(solid(new THREE.BoxGeometry(9.42, 0.02, 0.05).translate(0, 0.65, -5 + i * 1.25), C.wood));
  p.push(solid(lathe([[0, 0], [0.9, 0], [0.7, 0.6], [0.5, 1.2], [0.42, wheelH], [0, wheelH]], 9).translate(0, 0.5, 0), C.navyL));
  p.push(solid(new THREE.CylinderGeometry(G + 0.14, G + 0.14, 0.26, 22).translate(0, wheelH - 0.02, 0), C.yellow), solid(new THREE.CylinderGeometry(G - 0.22, G - 0.22, 0.3, 22).translate(0, wheelH - 0.02, 0), C.navy));
  for (let i = 0; i < 3; i++) p.push(at(solid(cbox(G * 1.9, 0.34, 0.22, 0.04), C.yellow), 0, wheelH - 0.02, 0, 0, (i * Math.PI) / 3));
  for (const x of [-1, 1]) for (const z of [-1, 0, 1]) {
    p.push(box(0.34, H, 0.34, x * 4.1, 0.4, z * 4.6, C.wood, 0.05));
    p.push(bar([x * 4.1, H - 1, z * 4.6], [x * 2.8, H + 0.25, z * 4.6], 0.2, C.wood));
  }
  // Pultdach mit Schnee
  for (const s of [-1, 1]) {
    p.push(at(solid(cbox(5.6, 0.24, 11.6, 0.06), C.woodD), s * 2.55, H + 0.95, 0, 0, 0, -s * 0.3), at(pillow(5.6, 11.6, 0.5, 40 + s, 5, 8, 0.4), s * 2.6, H + 1.12, 0, 0, 0, -s * 0.3));
    p.push(at(solid(cbox(5.6, 0.42, 0.14, 0.03), C.pink), s * 2.55, H + 0.92, 5.85, 0, 0, -s * 0.3), at(solid(cbox(5.6, 0.42, 0.14, 0.03), C.pink), s * 2.55, H + 0.92, -5.85, 0, 0, -s * 0.3));
  }
  p.push(at(pillow(1.0, 11.5, 0.3, 44, 3, 8, 0.8), 0, H + 2.12, 0));
  // Häuschen des Liftwarts
  const bz = -dir * 3.6;
  p.push(box(2.6, 2.6, 2.6, -2.9, 0.6, bz, C.plank, 0.06), box(2.9, 0.18, 2.9, -2.9, 3.2, bz, C.woodD, 0.04));
  p.push(lit(new THREE.BoxGeometry(2.64, 1.05, 1.9).translate(-2.9, 2.2, bz), C.glass, 1), lit(new THREE.BoxGeometry(1.9, 1.05, 2.64).translate(-2.9, 2.2, bz), C.glass, 1));
  for (const x of [-1, 1]) for (const z of [-1, 1]) p.push(box(0.2, 2.6, 0.2, -2.9 + x * 1.26, 0.6, bz + z * 1.26, C.woodD, 0.02));
  p.push(bulb(0, H + 0.1, 2.4, 0.22, C.glassHot, 1.4), bulb(0, H + 0.1, -2.4, 0.22, C.glassHot, 1.4));
  return p;
}
