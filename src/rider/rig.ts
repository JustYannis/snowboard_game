// Der Fahrer: Low-Poly-Figur mit Cel-Shading und dunklem Umriss. Beine und Arme werden per IK
// gestellt, so greifen die Hände bei Grabs wirklich ans Board.
// Jeder starre Körperteil ist ein einziges Mesh mit Vertex-Farben; das Outfit färbt nur die Farben um.
// Board-Raum: +z = Nose, +y = oben, Fahrer schaut nach -x (Zehenkante).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BoardSkin, OutfitSkin } from '../config';
import { Grab } from './tricks';
import { boardTexture } from './boardart';

const UPY = new THREE.Vector3(0, 1, 0);
export const COM = 0.62; // Drehpunkt über dem Board

interface Pose {
  hipY: number;
  hipX: number;
  pitch: number; // Oberkörper nach vorn (Richtung -x)
  twist: number; // Schultern zur Nose drehen
  roll: number;
  handF: THREE.Vector3;
  handB: THREE.Vector3;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const POSES: Record<string, Pose> = {
  stand: { hipY: 0.7, hipX: 0.02, pitch: 0.08, twist: 0.35, roll: 0, handF: V(-0.12, 0.42, 0.3), handB: V(0.02, 0.42, -0.3) },
  ride: { hipY: 0.6, hipX: 0.03, pitch: 0.3, twist: 0.55, roll: 0, handF: V(-0.32, 0.72, 0.52), handB: V(0.02, 0.6, -0.5) },
  crouch: { hipY: 0.44, hipX: 0.0, pitch: 0.62, twist: 0.45, roll: 0, handF: V(-0.42, 0.45, 0.38), handB: V(-0.2, 0.42, -0.38) },
  air: { hipY: 0.5, hipX: 0.02, pitch: 0.35, twist: 0.4, roll: 0, handF: V(-0.32, 0.88, 0.6), handB: V(0.12, 0.84, -0.58) },
  grind: { hipY: 0.55, hipX: 0.02, pitch: 0.35, twist: 0.2, roll: 0, handF: V(-0.15, 0.85, 0.64), handB: V(0.1, 0.8, -0.64) },
  bail: { hipY: 0.42, hipX: 0.1, pitch: 1.1, twist: 0.1, roll: 0.3, handF: V(-0.45, 0.9, 0.7), handB: V(0.3, 1.0, -0.6) },
};
const GRAB_POSES: Record<Grab, Pose> = {
  indy: { hipY: 0.36, hipX: -0.04, pitch: 0.78, twist: 0.25, roll: 0, handF: V(-0.3, 0.92, 0.55), handB: V(-0.15, 0.08, -0.02) },
  mute: { hipY: 0.36, hipX: -0.04, pitch: 0.84, twist: 0.45, roll: 0, handF: V(-0.15, 0.08, 0.07), handB: V(0.15, 0.9, -0.6) },
  melon: { hipY: 0.37, hipX: 0.06, pitch: 0.35, twist: 0.1, roll: 0.1, handF: V(0.15, 0.08, 0.03), handB: V(0.1, 0.95, -0.55) },
  stalefish: { hipY: 0.37, hipX: 0.06, pitch: 0.3, twist: -0.25, roll: -0.1, handF: V(-0.3, 0.95, 0.55), handB: V(0.15, 0.08, -0.08) },
  nose: { hipY: 0.38, hipX: -0.02, pitch: 0.7, twist: 1.0, roll: 0.35, handF: V(0.0, 0.1, 0.6), handB: V(0.2, 0.95, -0.45) },
  tail: { hipY: 0.38, hipX: -0.02, pitch: 0.65, twist: -0.5, roll: -0.35, handF: V(-0.25, 0.95, 0.5), handB: V(0.0, 0.1, -0.6) },
  method: { hipY: 0.4, hipX: 0.14, pitch: 0.05, twist: 0.0, roll: 0.25, handF: V(0.15, 0.08, 0.05), handB: V(-0.2, 1.0, -0.4) },
  japan: { hipY: 0.34, hipX: -0.06, pitch: 1.0, twist: 0.6, roll: 0.25, handF: V(-0.15, 0.08, 0.12), handB: V(0.2, 0.95, -0.55) },
};

function copyPose(a: Pose, b: Pose) {
  a.hipY = b.hipY; a.hipX = b.hipX; a.pitch = b.pitch; a.twist = b.twist; a.roll = b.roll;
  a.handF.copy(b.handF);
  a.handB.copy(b.handB);
}
function lerpPose(out: Pose, a: Pose, b: Pose, t: number) {
  out.hipY = a.hipY + (b.hipY - a.hipY) * t;
  out.hipX = a.hipX + (b.hipX - a.hipX) * t;
  out.pitch = a.pitch + (b.pitch - a.pitch) * t;
  out.twist = a.twist + (b.twist - a.twist) * t;
  out.roll = a.roll + (b.roll - a.roll) * t;
  out.handF.lerpVectors(a.handF, b.handF, t);
  out.handB.lerpVectors(a.handB, b.handB, t);
}
const newPose = (): Pose => ({ hipY: 0, hipX: 0, pitch: 0, twist: 0, roll: 0, handF: new THREE.Vector3(), handB: new THREE.Vector3() });

const tIk = new THREE.Vector3(), tDir = new THREE.Vector3();
/** Zwei-Knochen-IK: liefert Ellbogen/Knie und den erreichbaren Endpunkt. */
function ik(a: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, outMid: THREE.Vector3, outEnd: THREE.Vector3) {
  const dir = tDir.copy(target).sub(a);
  let d = dir.length();
  const maxD = l1 + l2 - 0.001;
  if (d > maxD) d = maxD;
  if (d < 0.05) d = 0.05;
  dir.normalize();
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const b = tIk.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (b.lengthSq() < 1e-6) b.set(0, 0, 1).addScaledVector(dir, -dir.z);
  b.normalize();
  outMid.copy(a).addScaledVector(dir, l1 * cosA).addScaledVector(b, l1 * sinA);
  outEnd.copy(a).addScaledVector(dir, d);
}

// ------------------------------------------------------------------ Material

/** Drei harte Lichtstufen statt weichem Verlauf. */
const GRAD = (() => {
  const t = new THREE.DataTexture(new Uint8Array([105, 185, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
})();
const INK = 0x0e1b38;
const OUTLINE = 0.017;
const bodyMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: GRAD });
const inkMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
inkMat.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n  transformed += normalize(normal) * ${OUTLINE.toFixed(4)};`);
};
inkMat.customProgramCacheKey = () => 'rider-ink';

/** Spiegelglas der Brille: fester Verlauf, unabhängig vom Licht. */
function lensTexture() {
  const cv = document.createElement('canvas');
  cv.width = 8;
  cv.height = 64;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, '#ffe680');
  g.addColorStop(0.35, '#ff8a1f');
  g.addColorStop(0.7, '#ff3d7a');
  g.addColorStop(1, '#5a2bd6');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillRect(0, 14, 8, 5);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Slot = 'jacket' | 'pants' | 'helmet' | 'goggles' | 'trim' | 'skin' | 'boot' | 'edge' | 'sole' | 'hair' | 'eye' | 'cheek';
const SLOTS: Slot[] = ['jacket', 'pants', 'helmet', 'goggles', 'trim', 'skin', 'boot', 'edge', 'sole', 'hair', 'eye', 'cheek'];

/** Wie der Fahrer aussieht: Kopfgröße, Kopfbedeckung, Gesicht, Schnitt der Kleidung. */
export type LookId = 'pro' | 'beanie' | 'hood' | 'cap' | 'critter';
interface Look {
  head: number; // Kopf-Skalierung (größer = mehr Charakter, besser lesbar)
  wear: 'helmet' | 'beanie' | 'cap' | 'hood' | 'ears';
  face: boolean; // Augen, Mund, Wangen sichtbar
  gog: 'face' | 'up' | 'shades';
  gaiter: boolean; // Halstuch über dem Kinn
  scarf: boolean; // Schal mit wehenden Enden
  puffer: boolean; // Steppjacke mit Wülsten
  bag: number; // Hosenweite
  bulk: number; // Jackenweite
  hem: number; // Jacke länger
  hair: number;
  mitt: number;
}
export const LOOKS: Record<LookId, Look> = {
  pro: { head: 1.18, wear: 'helmet', face: false, gog: 'face', gaiter: true, scarf: false, puffer: true, bag: 1.12, bulk: 1.06, hem: 0.02, hair: 0x3a2618, mitt: 1.2 },
  beanie: { head: 1.32, wear: 'beanie', face: true, gog: 'up', gaiter: false, scarf: false, puffer: false, bag: 1.22, bulk: 1.1, hem: 0.07, hair: 0x6b3f22, mitt: 1.25 },
  hood: { head: 1.22, wear: 'hood', face: false, gog: 'face', gaiter: true, scarf: false, puffer: false, bag: 1.3, bulk: 1.16, hem: 0.12, hair: 0x3a2618, mitt: 1.2 },
  cap: { head: 1.28, wear: 'cap', face: true, gog: 'shades', gaiter: false, scarf: false, puffer: false, bag: 1.25, bulk: 1.1, hem: 0.08, hair: 0x2b1d14, mitt: 1.2 },
  critter: { head: 1.36, wear: 'ears', face: true, gog: 'up', gaiter: false, scarf: true, puffer: true, bag: 1.15, bulk: 1.08, hem: 0.03, hair: 0x3a2618, mitt: 1.3 },
};
export const LOOK_IDS = Object.keys(LOOKS) as LookId[];
let defaultLook: LookId = 'beanie';
if (import.meta.env.DEV) {
  const q = new URLSearchParams(location.search).get('look') as LookId | null;
  if (q && q in LOOKS) defaultLook = q;
}
type PartDef = [THREE.BufferGeometry, Slot];

/** Geometrie verschieben/drehen/skalieren. */
function at(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  g.applyMatrix4(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(sx, sy, sz)));
  return g;
}
const sph = (r: number, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);
const cyl = (rTop: number, rBot: number, h: number, n = 10, open = false) => new THREE.CylinderGeometry(rTop, rBot, h, n, 1, open);

/** Ein starrer Körperteil: ein Mesh, Farben je Slot, plus Umriss-Hülle. */
class Body {
  mesh: THREE.Mesh;
  private ranges: { slot: Slot; start: number; count: number }[] = [];

  constructor(parts: PartDef[], outline = true) {
    const geos: THREE.BufferGeometry[] = [];
    let start = 0;
    for (const [g0, slot] of parts) {
      const g = g0.index ? g0.toNonIndexed() : g0;
      g.deleteAttribute('uv');
      if (!g.attributes.normal) g.computeVertexNormals();
      const n = g.attributes.position.count;
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      this.ranges.push({ slot, start, count: n });
      start += n;
      geos.push(g);
    }
    const geo = mergeGeometries(geos)!;
    this.mesh = new THREE.Mesh(geo, bodyMat);
    this.mesh.castShadow = true;
    if (outline) {
      const h = geo.clone();
      h.deleteAttribute('normal');
      h.deleteAttribute('color');
      const hull = mergeVertices(h, 1e-4);
      hull.computeVertexNormals();
      const ink = new THREE.Mesh(hull, inkMat);
      ink.raycast = () => {};
      this.mesh.add(ink);
    }
  }

  paint(cols: Record<Slot, THREE.Color>) {
    const a = this.mesh.geometry.attributes.color as THREE.BufferAttribute;
    for (const r of this.ranges) {
      const c = cols[r.slot];
      for (let i = r.start; i < r.start + r.count; i++) a.setXYZ(i, c.r, c.g, c.b);
    }
    a.needsUpdate = true;
  }
}

/** Glied von y = 0 bis y = len, damit es per aim() zwischen zwei Gelenke gelegt werden kann. */
function limb(len: number, r0: number, r1: number, slot: Slot, extra: PartDef[] = []) {
  const g = cyl(r1, r0, len, 10);
  g.translate(0, len / 2, 0);
  return new Body([[g, slot], ...extra]);
}

const tAim = new THREE.Vector3();
function aim(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(UPY, tAim.copy(b).sub(a).normalize());
}

export class RiderRig {
  root = new THREE.Group(); // am Drehpunkt (COM)
  inner = new THREE.Group(); // Board-Raum
  boardMesh: THREE.Mesh;
  private bodies: Body[] = [];
  private cols = {} as Record<Slot, THREE.Color>;
  private thighF: Body; private shinF: Body; private thighB: Body; private shinB: Body;
  private upperF: Body; private foreF: Body; private upperB: Body; private foreB: Body;
  private mittF: Body; private mittB: Body;
  private pelvis = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private scarf: THREE.Object3D[] = [];
  private look!: Look;
  private pose = newPose();
  private target = newPose();
  private tmpPose = newPose();
  private t = 0;
  private boardTex: THREE.Texture | null = null;
  private deckMat: THREE.MeshToonMaterial;
  private edgeMat: THREE.MeshToonMaterial;
  // Arbeitsvektoren für apply()
  private vHip = new THREE.Vector3(); private vHipF = new THREE.Vector3(); private vHipB = new THREE.Vector3();
  private vMid = new THREE.Vector3(); private vEnd = new THREE.Vector3();
  private vShF = new THREE.Vector3(); private vShB = new THREE.Vector3();
  wobble = 0;
  celebrate = 0;
  squash = 0;

  constructor(look: LookId = defaultLook) {
    this.root.add(this.inner);
    this.inner.position.y = -COM;
    for (const s of SLOTS) this.cols[s] = new THREE.Color();
    const add = (b: Body, parent: THREE.Object3D = this.inner) => {
      this.bodies.push(b);
      parent.add(b.mesh);
      return b;
    };

    // Board mit aufgebogener Nose und Tail
    const bg = new THREE.BoxGeometry(0.29, 0.03, 1.5, 1, 1, 16);
    const p = bg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      const az = Math.abs(z);
      if (az > 0.58) p.setY(i, p.getY(i) + (az - 0.58) ** 2 * 1.5);
      if (az > 0.66) p.setX(i, p.getX(i) * (1 - ((az - 0.66) / 0.09) ** 2 * 0.35));
    }
    bg.computeVertexNormals();
    this.edgeMat = new THREE.MeshToonMaterial({ color: 0x1c2029, gradientMap: GRAD });
    this.deckMat = new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: GRAD });
    const E = this.edgeMat, D = this.deckMat;
    this.boardMesh = new THREE.Mesh(bg, [E, E, D, D, E, E]);
    this.boardMesh.position.y = 0.02;
    this.boardMesh.castShadow = true;
    const bh = bg.clone();
    bh.deleteAttribute('normal');
    bh.deleteAttribute('uv');
    const boardHull = mergeVertices(bh, 1e-4);
    boardHull.computeVertexNormals();
    this.boardMesh.add(new THREE.Mesh(boardHull, inkMat));
    this.inner.add(this.boardMesh);

    // Bindungen mit Highback, Boots mit Schaft
    const feet: PartDef[] = [];
    for (const z of [0.25, -0.25]) {
      const ry = z > 0 ? 0.15 : -0.15;
      feet.push([at(new THREE.BoxGeometry(0.27, 0.025, 0.15), 0, 0.048, z, 1, 1, 1, 0, ry), 'edge']);
      feet.push([at(new THREE.BoxGeometry(0.03, 0.2, 0.14), 0.115, 0.15, z, 1, 1, 1, 0, ry, 0.22), 'edge']);
      feet.push([at(sph(1, 12, 8), -0.015, 0.11, z, 0.145, 0.075, 0.078, 0, ry), 'boot']);
      feet.push([at(cyl(0.068, 0.075, 0.13, 10), 0.02, 0.18, z, 1, 1, 1, 0, ry), 'boot']);
      feet.push([at(new THREE.BoxGeometry(0.29, 0.022, 0.13), -0.01, 0.068, z, 1, 1, 1, 0, ry), 'sole']);
      // Ratschen-Riemen über dem Fuß
      feet.push([at(new THREE.BoxGeometry(0.06, 0.025, 0.165), -0.04, 0.165, z, 1, 1, 1, 0, ry, 0.5), 'edge']);
      feet.push([at(new THREE.BoxGeometry(0.06, 0.025, 0.165), -0.1, 0.13, z, 1, 1, 1, 0, ry, 0.3), 'edge']);
    }
    add(new Body(feet));

    const L = LOOKS[look];
    this.look = L;
    // Beine: weite Hose, unten über den Boots ausgestellt; Knie sitzt am Ende des Oberschenkels
    const bg2 = L.bag;
    const knee = (): PartDef => [at(sph(0.094 * bg2, 10, 8), 0, 0.36, 0), 'pants'];
    this.thighF = add(limb(0.36, 0.1 * bg2, 0.092 * bg2, 'pants', [knee()]));
    this.thighB = add(limb(0.36, 0.1 * bg2, 0.092 * bg2, 'pants', [knee()]));
    this.shinF = add(limb(0.36, 0.09 * bg2, 0.118 * bg2, 'pants'));
    this.shinB = add(limb(0.36, 0.09 * bg2, 0.118 * bg2, 'pants'));

    // Becken
    this.inner.add(this.pelvis);
    add(new Body([[at(sph(1, 12, 8), 0, -0.01, 0, 0.15 * bg2, 0.13, 0.2 * bg2), 'pants']]), this.pelvis);

    // Oberkörper: weite Jacke mit Bund, Bruststreifen, Kapuze und Halstuch
    const hm = L.hem;
    const prof = [V(0, -0.11 - hm, 0), V(0.19, -0.13 - hm, 0), V(0.218, -0.09 - hm * 0.6, 0), V(0.222, 0.06, 0), V(0.212, 0.22, 0), V(0.192, 0.35, 0), V(0.152, 0.445, 0), V(0.08, 0.5, 0), V(0, 0.51, 0)]
      .map((v) => new THREE.Vector2(v.x, v.y));
    const JX = 0.84 * L.bulk, JZ = 1.12 * L.bulk;
    const torsoParts: PartDef[] = [
      [at(new THREE.LatheGeometry(prof, 14), 0, 0, 0, JX, 1, JZ), 'jacket'],
      [at(cyl(0.226, 0.224, 0.055, 14, true), 0, -0.095 - hm, 0, JX, 1, JZ), 'trim'],
      [at(sph(0.13, 10, 8), 0.13, 0.43, 0, 0.85, 0.72, 1.15), 'jacket'],
      [at(sph(0.078, 10, 8), 0, 0.43, 0.19 * L.bulk), 'jacket'],
      [at(sph(0.078, 10, 8), 0, 0.43, -0.19 * L.bulk), 'jacket'],
      [at(cyl(0.088, 0.1, 0.12, 12), -0.005, 0.53, 0), 'trim'],
    ];
    if (L.puffer) {
      // Steppjacke: Wülste rund um den Körper
      for (const [y, r] of [[-0.02, 0.222], [0.1, 0.22], [0.24, 0.21], [0.35, 0.19]]) {
        torsoParts.push([at(new THREE.TorusGeometry(r, 0.026, 6, 18), 0, y, 0, JX, JZ, 1, Math.PI / 2), 'jacket']);
      }
    } else {
      torsoParts.push([at(cyl(0.217, 0.221, 0.07, 14, true), 0, 0.17, 0, JX, 1, JZ), 'trim']);
    }
    if (L.scarf) torsoParts.push([at(new THREE.TorusGeometry(0.105, 0.045, 8, 16), -0.005, 0.5, 0, 1, 1, 1, Math.PI / 2), 'trim']);
    add(new Body(torsoParts), this.torso);
    this.inner.add(this.torso);
    if (L.scarf) {
      // Schalenden hängen hinten und wehen im Fahrtwind
      for (const z of [0.05, -0.04]) {
        const g = new THREE.BoxGeometry(0.035, 0.26, 0.075);
        g.translate(0, -0.13, 0);
        const tail = add(new Body([[g, 'trim']]), this.torso);
        tail.mesh.position.set(0.12, 0.5, z);
        this.scarf.push(tail.mesh);
      }
    }

    // Kopf
    const headParts: PartDef[] = [[at(sph(0.135, 14, 10), -0.012, -0.02, 0), 'skin']];
    const hemi = (r: number) => new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    if (L.wear === 'helmet') {
      headParts.push([at(new THREE.SphereGeometry(0.168, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), 0.01, -0.005, 0, 1.05, 1, 1), 'helmet']);
      headParts.push([at(new THREE.BoxGeometry(0.24, 0.035, 0.06), 0.02, 0.16, 0, 1, 1, 1, 0, 0, -0.1), 'trim']);
    } else if (L.wear === 'beanie' || L.wear === 'ears') {
      headParts.push([at(hemi(0.152), -0.005, 0.015, 0, 1, 1.12, 1), 'helmet']);
      headParts.push([at(cyl(0.158, 0.16, 0.055, 18), -0.005, 0.03, 0), 'trim']);
      if (L.wear === 'beanie') headParts.push([at(sph(0.058, 10, 8), 0.005, 0.2, 0), 'trim']);
      else {
        for (const z of [0.1, -0.1]) {
          headParts.push([at(sph(1, 10, 8), 0.0, 0.17, z, 0.032, 0.07, 0.058, Math.sign(z) * 0.4), 'helmet']);
          headParts.push([at(sph(1, 8, 6), -0.024, 0.165, z * 1.03, 0.012, 0.045, 0.036, Math.sign(z) * 0.4), 'cheek']);
        }
      }
      // Haare schauen unten am Rand raus
      headParts.push([at(sph(1, 10, 8), 0.07, -0.035, 0.1, 0.075, 0.07, 0.05), 'hair']);
      headParts.push([at(sph(1, 10, 8), 0.07, -0.035, -0.1, 0.075, 0.07, 0.05), 'hair']);
      headParts.push([at(sph(1, 10, 8), 0.115, -0.05, 0, 0.06, 0.09, 0.11), 'hair']);
    } else if (L.wear === 'cap') {
      headParts.push([at(hemi(0.152), 0, 0.0, 0, 1, 0.85, 1), 'helmet']);
      headParts.push([at(new THREE.BoxGeometry(0.16, 0.014, 0.17), 0.2, 0.008, 0, 1, 1, 1, 0, 0, -0.18), 'trim']);
      headParts.push([at(sph(0.022, 8, 6), 0, 0.13, 0), 'trim']);
      headParts.push([at(sph(1, 10, 8), 0.06, -0.03, 0.11, 0.08, 0.06, 0.05), 'hair']);
      headParts.push([at(sph(1, 10, 8), 0.06, -0.03, -0.11, 0.08, 0.06, 0.05), 'hair']);
      headParts.push([at(sph(1, 10, 8), 0.12, -0.05, 0, 0.06, 0.08, 0.11), 'hair']);
    } else {
      // Kapuze vorn offen
      headParts.push([at(new THREE.SphereGeometry(0.2, 18, 12, 0.95, Math.PI * 2 - 1.9, 0, Math.PI * 0.8), 0.025, 0.0, 0, 1, 1.05, 1), 'jacket']);
      headParts.push([at(hemi(0.148), 0.0, 0.0, 0, 1, 1.0, 1), 'hair']);
    }
    if (L.gaiter) headParts.push([at(cyl(0.122, 0.112, 0.09, 16), -0.012, -0.1, 0), 'trim']);
    add(new Body(headParts), this.head);

    // Gesicht ohne Umriss (sonst werden Augen zu Klecksen)
    if (L.face) {
      const face: PartDef[] = [];
      const shades = L.gog === 'shades';
      for (const z of [0.048, -0.048]) {
        if (!shades) {
          face.push([at(sph(1, 10, 8), -0.134, -0.035, z, 0.011, 0.027, 0.018), 'eye']);
          face.push([at(sph(0.0065, 6, 5), -0.144, -0.025, z - 0.004), 'sole']);
        }
        face.push([at(sph(1, 8, 6), -0.113, -0.07, z * 1.6, 0.008, 0.016, 0.024), 'cheek']);
      }
      const smile = new THREE.TorusGeometry(0.028, 0.0065, 4, 12, Math.PI);
      smile.rotateZ(Math.PI);
      face.push([at(smile, -0.129, -0.078, 0, 1, 1, 1, 0, Math.PI / 2, 0), 'eye']);
      add(new Body(face, false), this.head);
    }

    // Brille: im Gesicht, hochgeschoben auf der Mütze oder als Sonnenbrille
    if (L.gog === 'shades') {
      const sh: PartDef[] = [];
      for (const z of [0.05, -0.05]) sh.push([at(sph(1, 10, 8), -0.14, -0.032, z, 0.014, 0.032, 0.042), 'goggles']);
      sh.push([at(new THREE.BoxGeometry(0.012, 0.012, 0.04), -0.148, -0.025, 0), 'goggles']);
      add(new Body(sh), this.head);
    } else {
      const gog = new THREE.Group();
      add(new Body([
        [at(new THREE.TorusGeometry(0.17, 0.02, 5, 18), 0.01, -0.012, 0, 1.05, 1, 1, Math.PI / 2), 'goggles'],
        [at(new THREE.CylinderGeometry(0.176, 0.176, 0.098, 16, 1, true, -Math.PI / 2 - 1.08, 2.16), -0.004, -0.012, 0), 'goggles'],
      ]), gog);
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.182, 0.182, 0.07, 16, 1, true, -Math.PI / 2 - 0.92, 1.84),
        new THREE.MeshBasicMaterial({ map: lensTexture() })
      );
      lens.position.set(-0.004, -0.012, 0);
      gog.add(lens);
      if (L.gog === 'up') {
        gog.position.set(0.012, 0.085, 0);
        gog.rotation.z = -0.38;
        gog.scale.setScalar(1.04);
      }
      this.head.add(gog);
    }
    this.head.scale.setScalar(L.head);
    this.head.position.y = 0.67 + (L.head - 1) * 0.14;
    this.torso.add(this.head);

    // Arme: Ärmel mit Ellbogen, Bündchen am Handgelenk, Fäustlinge
    const ab = Math.sqrt(L.bulk);
    const elbow = (): PartDef => [at(sph(0.07 * ab, 10, 8), 0, 0.27, 0), 'jacket'];
    this.upperF = add(limb(0.27, 0.074 * ab, 0.068 * ab, 'jacket', [elbow()]));
    this.upperB = add(limb(0.27, 0.074 * ab, 0.068 * ab, 'jacket', [elbow()]));
    const cuff = (): PartDef => [at(cyl(0.07 * ab, 0.068 * ab, 0.05, 10), 0, 0.245, 0), 'trim'];
    this.foreF = add(limb(0.27, 0.068 * ab, 0.062 * ab, 'jacket', [cuff()]));
    this.foreB = add(limb(0.27, 0.068 * ab, 0.062 * ab, 'jacket', [cuff()]));
    const mk = L.mitt;
    const mitt = () => new Body([
      [at(sph(1, 10, 8), 0, 0.045 * mk, 0, 0.068 * mk, 0.088 * mk, 0.076 * mk), 'goggles'],
      [at(sph(0.032 * mk, 8, 6), -0.035 * mk, 0.03 * mk, 0.045 * mk), 'goggles'],
    ]);
    this.mittF = add(mitt());
    this.mittB = add(mitt());

    this.setOutfit({ kind: 'outfit', id: '', name: '', rarity: 'common', jacket: 0xff7a3d, pants: 0x2b3a67, helmet: 0xf2f4f8, goggles: 0x2a2f45, trim: 0xffd23f });
    copyPose(this.pose, POSES.stand);
    this.apply();
  }

  setOutfit(o: OutfitSkin) {
    const c = this.cols;
    c.jacket.setHex(o.jacket);
    c.pants.setHex(o.pants);
    c.helmet.setHex(o.helmet);
    c.goggles.setHex(o.goggles);
    c.trim.setHex(o.trim);
    c.skin.setHex(0xf0c19c);
    c.boot.setHex(0x272b38);
    c.edge.setHex(0x1c2029);
    c.sole.setHex(0xe9edf2);
    c.hair.setHex(this.look.hair);
    c.eye.setHex(0x141826);
    c.cheek.setHex(0xff8f9a);
    for (const b of this.bodies) b.paint(c);
  }

  setBoard(b: BoardSkin) {
    this.boardTex?.dispose();
    this.boardTex = boardTexture(b);
    this.deckMat.map = this.boardTex;
    this.deckMat.needsUpdate = true;
  }

  /** Pose wählen und Glieder stellen. */
  update(dt: number, s: { mode: 'stand' | 'ride' | 'crouch' | 'air' | 'grind' | 'bail'; grab: Grab | null; grabW: number; charge: number; lean: number; speed: number }) {
    this.t += dt;
    const base = POSES[s.mode];
    copyPose(this.target, base);
    if (s.mode === 'ride' || s.mode === 'crouch') {
      if (s.charge > 0) lerpPose(this.target, POSES.ride, POSES.crouch, Math.min(1, s.charge * 1.4));
      // in die Kurve legen: Gewicht über die Kante
      this.target.hipX += s.lean * 0.12;
      this.target.pitch += s.lean * 0.25;
      this.target.handF.x += s.lean * 0.25;
      this.target.handB.x += s.lean * 0.25;
      // Fahrtwind: Arme leicht schwingen
      const sw = Math.sin(this.t * 2.2) * 0.04;
      this.target.handF.y += sw;
      this.target.handB.y -= sw;
    }
    if (s.mode === 'stand') {
      // am Start: leicht atmen und wippen
      const br = Math.sin(this.t * 1.6);
      this.target.hipY += br * 0.012;
      this.target.handF.y += br * 0.015;
      this.target.handB.y += br * 0.015;
    }
    if (s.mode === 'air' && s.grab && s.grabW > 0) {
      lerpPose(this.tmpPose, this.target, GRAB_POSES[s.grab], s.grabW);
      copyPose(this.target, this.tmpPose);
    }
    if (this.celebrate > 0) {
      this.celebrate -= dt;
      this.target.handF.set(-0.1, 1.25, 0.25);
      this.target.handB.set(0.05, 1.2, -0.2);
      this.target.pitch = 0.05;
    }
    if (this.wobble > 0) {
      this.wobble -= dt;
      const w = Math.sin(this.t * 22) * this.wobble;
      this.target.roll += w * 0.8;
      this.target.handF.y += w * 0.6;
      this.target.handB.y -= w * 0.6;
      this.target.hipX += w * 0.1;
    }
    // Landung: einfedern
    if (this.squash > 0) {
      this.squash = Math.max(0, this.squash - dt * 3.5);
      this.target.hipY -= this.squash * 0.22;
      this.target.pitch += this.squash * 0.4;
    }
    // Schalenden: hängen im Stand, wehen bei Tempo nach hinten
    const wind = Math.min(1, s.speed / 14);
    for (let i = 0; i < this.scarf.length; i++) {
      const m = this.scarf[i];
      m.rotation.x = 0.15 + wind * 1.05 + Math.sin(this.t * (11 + i * 3) + i) * (0.05 + wind * 0.18);
      m.rotation.z = 0.25 + wind * 0.2;
    }
    const k = Math.min(1, dt * (s.mode === 'air' ? 16 : 11));
    lerpPose(this.pose, this.pose, this.target, k);
    this.apply();
  }

  private apply() {
    const P = this.pose;
    const hip = this.vHip.set(P.hipX, P.hipY, 0);
    this.pelvis.position.copy(hip);
    this.pelvis.rotation.set(0, P.twist * 0.4, 0);
    // Oberkörper: nach vorn (-x) kippen, zur Nose drehen
    this.torso.position.set(hip.x, hip.y + 0.06, hip.z);
    this.torso.rotation.set(P.roll * 0.6, P.twist, P.pitch, 'YXZ');
    this.head.rotation.set(0, -P.twist * 0.6 + 0.4, -P.pitch * 0.5);
    this.torso.updateMatrix();

    // Beine
    const hipF = this.vHipF.set(0, -0.02, 0.1).applyEuler(this.pelvis.rotation).add(hip);
    const hipB = this.vHipB.set(0, -0.02, -0.1).applyEuler(this.pelvis.rotation).add(hip);
    const mid = this.vMid, end = this.vEnd;
    ik(hipF, V0.set(-0.02, 0.15, 0.25), 0.36, 0.36, POLE_KF, mid, end);
    aim(this.thighF.mesh, hipF, mid);
    aim(this.shinF.mesh, mid, end);
    ik(hipB, V0.set(-0.02, 0.15, -0.25), 0.36, 0.36, POLE_KB, mid, end);
    aim(this.thighB.mesh, hipB, mid);
    aim(this.shinB.mesh, mid, end);

    // Arme: Schultern hängen am Oberkörper
    const m = this.torso.matrix;
    const shF = this.vShF.set(0, 0.43, 0.2).applyMatrix4(m);
    const shB = this.vShB.set(0, 0.43, -0.2).applyMatrix4(m);
    ik(shF, P.handF, 0.27, 0.27, POLE_EF, mid, end);
    aim(this.upperF.mesh, shF, mid);
    aim(this.foreF.mesh, mid, end);
    this.mittF.mesh.position.copy(end);
    this.mittF.mesh.quaternion.copy(this.foreF.mesh.quaternion);
    ik(shB, P.handB, 0.27, 0.27, POLE_EB, mid, end);
    aim(this.upperB.mesh, shB, mid);
    aim(this.foreB.mesh, mid, end);
    this.mittB.mesh.position.copy(end);
    this.mittB.mesh.quaternion.copy(this.foreB.mesh.quaternion);
  }
}

const V0 = new THREE.Vector3();
const POLE_KF = new THREE.Vector3(-1, 0.1, 0.35), POLE_KB = new THREE.Vector3(-1, 0.1, -0.15);
const POLE_EF = new THREE.Vector3(0.4, -0.6, 0.6), POLE_EB = new THREE.Vector3(0.4, -0.6, -0.6);
