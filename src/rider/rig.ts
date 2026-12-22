// Der Fahrer: Low-Poly-Figur mit Cel-Shading und dunklem Umriss. Beine und Arme werden per IK
// gestellt, so greifen die Hände bei Grabs wirklich ans Board.
// Jeder starre Körperteil ist ein einziges Mesh mit Vertex-Farben; das Outfit färbt nur die Farben um.
// Board-Raum: +z = Nose, +y = oben, Fahrer schaut nach -x (Zehenkante).
import * as THREE from 'three';
import { EMOTE, EMOTES, Playlist, Show, emptyPose } from './emotes';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BoardSkin, OutfitSkin } from '../config';
import { Grab } from './tricks';
import { boardTexture } from './boardart';

const UPY = new THREE.Vector3(0, 1, 0);
export const COM = 0.62; // Drehpunkt über dem Board

export interface Pose {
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
  stand: { hipY: 0.6, hipX: 0.02, pitch: 0.2, twist: 0.5, roll: 0, handF: V(-0.3, 0.7, 0.46), handB: V(0.0, 0.62, -0.46) },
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
/** Startmenü: lässig, eine Hand in der Hüfte (alles andere in emotes.ts) */
const COOL: Pose = { hipY: 0.74, hipX: 0.03, pitch: -0.04, twist: 0.3, roll: 0, handF: V(-0.17, 0.92, 0.35), handB: V(-0.1, 0.9, -0.33) };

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
/** Startmenü: weiches Licht wie im gerenderten Bild, ohne Umriss, mit einem Hauch Himmel an den Rändern */
const soften = (m: THREE.MeshLambertMaterial) => {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `float rim = pow(1.0 - saturate(dot(normalize(vViewPosition), normalize(vNormal))), 3.0);
  outgoingLight += (diffuseColor.rgb * 0.6 + 0.14) * vec3(0.92, 0.86, 1.0) * rim * (0.45 + 0.55 * saturate(vNormal.y + 0.4));
  #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'rider-soft';
  return m;
};
const softMat = soften(new THREE.MeshLambertMaterial({ vertexColors: true }));

/** Spiegelglas der Brille: fester Verlauf, unabhängig vom Licht. */
function lensTexture() {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 64;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 40, 64);
  g.addColorStop(0, '#35e0ff');
  g.addColorStop(0.35, '#3f7bff');
  g.addColorStop(0.68, '#a63dff');
  g.addColorStop(1, '#ff4fa0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (const [x, w] of [[24, 15], [46, 6]]) {
    ctx.beginPath();
    ctx.moveTo(x + 14, 0);
    ctx.lineTo(x + 14 + w, 0);
    ctx.lineTo(x + w - 14, 64);
    ctx.lineTo(x - 14, 64);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Slot = 'jacket' | 'pants' | 'helmet' | 'goggles' | 'trim' | 'skin' | 'boot' | 'edge' | 'sole' | 'hair' | 'eye' | 'cheek' | 'mouth';
const SLOTS: Slot[] = ['jacket', 'pants', 'helmet', 'goggles', 'trim', 'skin', 'boot', 'edge', 'sole', 'hair', 'eye', 'cheek', 'mouth'];

/** Wie der Fahrer aussieht: Kopfgröße, Kopfbedeckung, Gesicht, Schnitt der Kleidung. */
export type LookId = 'pro' | 'beanie' | 'hood' | 'cap' | 'critter';
interface Look {
  head: number; // Kopf-Skalierung (größer = mehr Charakter, besser lesbar)
  wear: 'helmet' | 'beanie' | 'cap' | 'hood' | 'ears';
  face: boolean; // Augen, Mund, Wangen sichtbar
  gog: 'face' | 'up' | 'shades';
  gaiter: boolean; // Halstuch über dem Kinn
  scarf: boolean; // Schal mit wehenden Enden
  puffer: boolean; // Steppjacke mit Wülsten: Körper, Ärmel und Hose
  bag: number; // Hosenweite
  bulk: number; // Jackenweite
  hem: number; // Jacke länger
  hair: number;
  mitt: number;
}
export const LOOKS: Record<LookId, Look> = {
  pro: { head: 1.18, wear: 'helmet', face: false, gog: 'face', gaiter: true, scarf: false, puffer: true, bag: 1.12, bulk: 1.06, hem: 0.02, hair: 0x3a2618, mitt: 1.2 },
  beanie: { head: 1.54, wear: 'beanie', face: true, gog: 'up', gaiter: false, scarf: true, puffer: true, bag: 1.18, bulk: 1.02, hem: 0.0, hair: 0x6b3f22, mitt: 1.32 },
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

/** Wülste wie bei einer Daunenjacke: Drehkörper von y = 0 bis y = len, n Kammern, Radius von r0 nach r1 */
function quilt(len: number, r0: number, r1: number, n: number, puff: number, seg = 10, cap = false, from = 0, arc = Math.PI * 2) {
  const pts: THREE.Vector2[] = [];
  const k = 4;
  for (let i = 0; i <= n * k; i++) {
    const f = i / (n * k);
    pts.push(new THREE.Vector2(r0 + (r1 - r0) * f - puff * (1 - Math.sin(((i % k) / k) * Math.PI)), len * f));
  }
  if (cap) pts.push(new THREE.Vector2(0, len));
  return new THREE.LatheGeometry(pts, seg, from, arc);
}
/** Flache Form (z, y) auf die Gesichtskugel legen; hoch = Abstand zur Haut */
const FACE = 0.135, FX = -0.012, FY = -0.02;
function onFace(s: THREE.Shape, lift: number) {
  const g = new THREE.ShapeGeometry(s, 10).toNonIndexed();
  const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const z = p.getX(i), y = p.getY(i), r = FACE + lift;
    const x = -Math.sqrt(Math.max(1e-4, r * r - (y - FY) ** 2 - z * z));
    p.setXYZ(i, x + FX, y, z);
    n.setXYZ(i, x / r, (y - FY) / r, z / r);
  }
  return g;
}

/** Skibrille: gewölbtes Kissen mit runden Ecken und Nasenausschnitt, um den Kopf gebogen (Radius R, Dicke T) */
function goggle(w: number, h: number, R: number, T: number, back = false) {
  const N = 22, M = 9, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const u = Math.sin(((i / N) * 2 - 1) * Math.PI * 0.5), x = u * w; // an den Enden dichter
    const top = h * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 5)), 0.42);
    const bot = -top + 0.42 * h * Math.exp(-((x / 0.021) ** 2));
    for (let k = 0; k <= M; k++) {
      const v = Math.sin(((k / M) * 2 - 1) * Math.PI * 0.5), y = bot + (top - bot) * (v * 0.5 + 0.5);
      const e = Math.max(Math.abs(v), Math.abs(u)), d = R + T * Math.pow(Math.max(0, 1 - Math.pow(e, 9)), 0.4), a = x / R;
      pos.push(-Math.cos(a) * d, y, Math.sin(a) * d);
      uv.push(0.5 + u / 2, 0.5 + y / (2 * h));
      if (i < N && k < M) {
        const q = i * (M + 1) + k, n = q + M + 1;
        idx.push(q, n, q + 1, n, n + 1, q + 1);
      }
    }
  }
  if (back) {
    const c = pos.length / 3, n = idx.length;
    for (let i = 0; i < c; i++) {
      const x = pos[i * 3], z = pos[i * 3 + 2], s = (R - 0.004) / Math.hypot(x, z);
      pos.push(x * s, pos[i * 3 + 1], z * s);
      uv.push(0, 0);
    }
    for (let i = 0; i < n; i += 3) idx.push(c + idx[i], c + idx[i + 2], c + idx[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Ein starrer Körperteil: ein Mesh, Farben je Slot, plus Umriss-Hülle. */
class Body {
  mesh: THREE.Mesh;
  ink: THREE.Mesh | null = null;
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
      this.mesh.add((this.ink = ink));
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
function limb(len: number, r0: number, r1: number, slot: Slot, extra: PartDef[] = [], puffs = 0) {
  const g = puffs ? quilt(len, r0, r1, puffs, 0.012) : cyl(r1, r0, len, 10);
  if (!puffs) g.translate(0, len / 2, 0);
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
  private pose = emptyPose();
  private target = emptyPose();
  private tmpPose = emptyPose();
  private t = 0;
  private boardTex: THREE.Texture | null = null;
  private boardInk: THREE.Mesh;
  private boardMats: THREE.Material[];
  private softBoard: THREE.MeshLambertMaterial[] | null = null;
  private isSoft = false;
  private deckMat: THREE.MeshToonMaterial;
  private edgeMat: THREE.MeshToonMaterial;
  // Arbeitsvektoren für apply()
  private vHip = new THREE.Vector3(); private vHipF = new THREE.Vector3(); private vHipB = new THREE.Vector3();
  private vMid = new THREE.Vector3(); private vEnd = new THREE.Vector3();
  private vShF = new THREE.Vector3(); private vShB = new THREE.Vector3();
  wobble = 0;
  celebrate = 0;
  squash = 0;
  /** Startmenü: die laufende Einlage; die Bühne hebt, dreht und kippt damit die ganze Figur */
  act: Show = { T: emptyPose(), hop: 0, spin: 0, flip: 0, fall: 0, sway: 0, look: 0, tilt: 0, nod: 0, squash: 0, say: '', ball: -1, snap: false };
  private list = new Playlist();
  private emote: (typeof EMOTES)[number] | null = null;
  private emoteT = 0;
  private idle = 1;
  private sway = 0;
  private turnH = 0;
  private tilt = 0;
  private nod = 0;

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
    const bg = new THREE.BoxGeometry(0.29, 0.03, 1.5, 1, 1, 26);
    const p = bg.attributes.position as THREE.BufferAttribute, buv = bg.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      // an den Enden dichter geteilt, damit die Spitzen rund sind; das Bild auf dem Board bleibt unverzerrt
      const f = Math.abs(p.getZ(i)) / 0.75, az = 0.75 * (1 - (1 - f) ** 1.7), sg = Math.sign(p.getZ(i));
      const w = az > 0.6 ? Math.sqrt(Math.max(0.03, 1 - ((az - 0.6) / 0.151) ** 2.4)) : 1;
      if (Math.abs(bg.attributes.normal.getY(i)) > 0.5) buv.setXY(i, 0.5 + (buv.getX(i) - 0.5) * w, 0.5 + Math.sign(buv.getY(i) - 0.5) * (az / 1.5));
      p.setZ(i, sg * az);
      p.setX(i, p.getX(i) * w);
      if (az > 0.56) p.setY(i, p.getY(i) + (az - 0.56) ** 2 * 1.7);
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
    this.boardInk = new THREE.Mesh(boardHull, inkMat);
    this.boardMesh.add(this.boardInk);
    this.boardMats = this.boardMesh.material as THREE.Material[];
    this.inner.add(this.boardMesh);

    // Bindungen mit Highback, Boots mit Schaft
    const feet: PartDef[] = [];
    for (const z of [0.25, -0.25]) {
      const ry = z > 0 ? 0.15 : -0.15;
      feet.push([at(new THREE.BoxGeometry(0.27, 0.025, 0.15), 0, 0.048, z, 1, 1, 1, 0, ry), 'edge']);
      feet.push([at(sph(1, 10, 8), 0.115, 0.145, z, 0.024, 0.125, 0.078, 0, ry, -0.2), 'edge']);
      feet.push([at(sph(1, 12, 8), -0.035, 0.115, z, 0.175, 0.09, 0.098, 0, ry), 'boot']);
      feet.push([at(cyl(0.078, 0.084, 0.13, 10), 0.02, 0.18, z, 1, 1, 1, 0, ry), 'boot']);
      feet.push([at(sph(1, 14, 8), -0.035, 0.074, z, 0.186, 0.034, 0.104, 0, ry), 'sole']);
      // Ratschen-Riemen über den Zehen
      feet.push([at(new THREE.BoxGeometry(0.045, 0.03, 0.15), -0.181, 0.151, z, 1, 1, 1, 0, ry, 0.85), 'trim']);
    }
    add(new Body(feet));

    const L = LOOKS[look];
    this.look = L;
    // Beine: weite Hose, unten über den Boots ausgestellt; Knie sitzt am Ende des Oberschenkels
    const bg2 = L.bag;
    const knee = (): PartDef => [at(sph(0.094 * bg2, 10, 8), 0, 0.36, 0), 'pants'];
    this.thighF = add(limb(0.36, 0.078 * bg2, 0.094 * bg2, 'pants', [knee()]));
    this.thighB = add(limb(0.36, 0.078 * bg2, 0.094 * bg2, 'pants', [knee()]));
    this.shinF = add(limb(0.36, 0.094 * bg2, 0.108 * bg2, 'pants', [], L.puffer ? 2 : 0));
    this.shinB = add(limb(0.36, 0.094 * bg2, 0.108 * bg2, 'pants', [], L.puffer ? 2 : 0));

    // Becken
    this.inner.add(this.pelvis);
    add(new Body([[at(sph(1, 12, 8), 0.01, -0.03, 0, 0.14 * bg2, 0.12, 0.185 * bg2), 'pants']]), this.pelvis);

    // Oberkörper: weite Jacke mit Bund, Bruststreifen, Kapuze und Halstuch
    const hm = L.hem;
    const prof = [V(0, -0.11 - hm, 0), V(0.19, -0.13 - hm, 0), V(0.218, -0.09 - hm * 0.6, 0), V(0.222, 0.06, 0), V(0.212, 0.22, 0), V(0.192, 0.35, 0), V(0.152, 0.445, 0), V(0.08, 0.5, 0), V(0, 0.51, 0)]
      .map((v) => new THREE.Vector2(v.x, v.y));
    const JX = 0.84 * L.bulk, JZ = 1.12 * L.bulk;
    const torsoParts: PartDef[] = [
      [at(quilt(0.07, 0.222, 0.216, 1, 0.014, 18), -0.012, -0.135 - hm, 0, JX * 1.24, 1, JZ * 1.05), 'trim'],
      [at(sph(0.14, 10, 8), 0.13, 0.43, 0, 0.85, 0.74, 1.15), 'jacket'],
    ];
    if (L.puffer) {
      // Steppjacke: vier Kammern mit Reißverschluss, Gurt in der Kontrastfarbe, runde Schultern
      const y0 = -0.12 - hm, step = (0.42 - y0) / 4, R = [0.232, 0.218, 0.22, 0.222, 0.15];
      const row = (i: number, more: number, from = 0, len = Math.PI * 2) => quilt(step, R[i] + more, R[i + 1] + more, 1, 0.024, len < 1 ? 2 : 18, false, from, len);
      for (let i = 0; i < 4; i++) {
        torsoParts.push([at(row(i, 0), 0, y0 + step * i, 0, JX, 1, JZ), 'jacket']);
        if (i < 3) torsoParts.push([at(row(i, 0.006, -Math.PI / 2 - 0.045, 0.09), 0, y0 + step * i, 0, JX, 1, JZ), 'sole']);
      }
      torsoParts.push([at(sph(1, 14, 8), 0, 0.4, 0, 0.2 * JX, 0.11, 0.2 * JZ), 'jacket']);
      const stripe = [0.2, 0.216, 0.221, 0.221, 0.216, 0.2].map((r, i) => new THREE.Vector2(r, (i - 2.5) * 0.012));
      torsoParts.push([at(new THREE.LatheGeometry(stripe, 20), 0, y0 + step * 2, 0, JX * 1.03, 1, JZ * 1.03), 'trim']);
      for (const s of [1, -1]) torsoParts.push([at(sph(0.096, 10, 8), 0, 0.415, s * 0.178 * L.bulk), 'jacket']);
    } else {
      torsoParts.push([at(new THREE.LatheGeometry(prof, 14), 0, 0, 0, JX, 1, JZ), 'jacket']);
      for (const s of [1, -1]) torsoParts.push([at(sph(0.078, 10, 8), 0, 0.43, s * 0.19 * L.bulk), 'jacket']);
      torsoParts.push([at(cyl(0.217, 0.221, 0.07, 14, true), 0, 0.17, 0, JX, 1, JZ), 'trim']);
    }
    torsoParts.push([at(cyl(0.088, 0.1, 0.12, 12), -0.005, 0.53, 0), 'trim']);
    if (L.scarf) torsoParts.push([at(new THREE.TorusGeometry(0.112, 0.052, 8, 16), -0.012, 0.485, 0, 1.08, 1.1, 1, Math.PI / 2, 0.12), 'trim']);
    add(new Body(torsoParts), this.torso);
    this.inner.add(this.torso);
    if (L.scarf) {
      // Schalenden hängen hinten und wehen im Fahrtwind
      for (const z of [0.055, -0.045]) {
        const l = z > 0 ? 0.56 : 0.42;
        const g = new THREE.BoxGeometry(0.03, l, 0.095, 1, 5, 1).translate(0, -l / 2, 0);
        const q = g.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < q.count; i++) {
          const f = -q.getY(i) / l;
          q.setX(i, q.getX(i) + Math.sin(f * 5) * 0.028);
          q.setZ(i, q.getZ(i) * (0.72 + f * 0.5));
        }
        g.computeVertexNormals();
        const band = at(g.clone(), 0, -l * 0.7, 0, 1.12, 0.14, 1.04), band2 = at(g.clone(), 0.012, -l * 0.5, 0, 1.12, 0.07, 0.98);
        const tail = add(new Body([[g, 'trim'], [band, 'sole'], [band2, 'sole']]), this.torso);
        tail.mesh.position.set(0.1, 0.53, z);
        this.scarf.push(tail.mesh);
      }
    }

    // Kopf
    const headParts: PartDef[] = [[at(sph(0.135, 20, 14), -0.012, -0.02, 0), 'skin']];
    const hemi = (r: number) => new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    if (L.wear === 'helmet') {
      headParts.push([at(new THREE.SphereGeometry(0.168, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), 0.01, -0.005, 0, 1.05, 1, 1), 'helmet']);
      headParts.push([at(new THREE.BoxGeometry(0.24, 0.035, 0.06), 0.02, 0.16, 0, 1, 1, 1, 0, 0, -0.1), 'trim']);
    } else if (L.wear === 'beanie' || L.wear === 'ears') {
      const brim = [0.146, 0.164, 0.171, 0.171, 0.163, 0.146].map((r, i) => new THREE.Vector2(r, i * 0.0135));
      headParts.push([at(hemi(0.154), 0, 0.035, 0, 1, 1.12, 1), 'helmet']);
      headParts.push([at(new THREE.LatheGeometry(brim, 20), -0.003, 0.014, 0, 1, 1, 1, 0, 0, -0.05), 'trim']);
      if (L.wear === 'beanie') {
        // Bommel aus kleinen Büscheln
        headParts.push([at(sph(0.06, 10, 8), 0.02, 0.236, 0), 'sole']);
        for (let i = 0; i < 16; i++) {
          const y = 1 - ((i + 0.5) / 16) * 2, r = Math.sqrt(1 - y * y), a = i * 2.4;
          headParts.push([at(sph(0.023, 6, 5), 0.02 + Math.cos(a) * r * 0.052, 0.236 + y * 0.052, Math.sin(a) * r * 0.052), 'sole']);
        }
      }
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
      for (const s of [1, -1]) headParts.push([at(sph(1, 8, 6), -0.03, -0.022, s * 0.122, 0.04, 0.056, 0.022, 0, 0, 0.3), 'hair']);
      if (L.wear === 'beanie') for (const [z, r, a] of [[0.066, 0.034, 0.5], [0.03, 0.036, 0.25], [-0.012, 0.03, -0.1]]) headParts.push([at(sph(1, 8, 6), -0.139 + Math.abs(z) * 0.42, 0.006, z, 0.016, r, 0.024, a), 'hair']);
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
      const dot = (z: number, y: number, rz: number, ry: number) => new THREE.Shape().absellipse(z, y, rz, ry, 0, Math.PI * 2) as THREE.Shape;
      for (const s of [1, -1]) {
        if (!shades) {
          // große Augen mit zwei Glanzpunkten, Brauen: eine frech hochgezogen
          face.push([at(sph(1, 12, 10), -0.133, -0.038, s * 0.05, 0.012, 0.0365, 0.025, 0, s * -0.3), 'eye']);
          face.push([at(sph(0.0098, 8, 6), -0.1435, -0.023, s * 0.049 + 0.007), 'sole']);
          face.push([at(sph(0.0045, 6, 5), -0.1425, -0.05, s * 0.049 - 0.008), 'sole']);
          face.push([at(new THREE.CapsuleGeometry(0.0062, 0.03, 3, 6), -0.1375, s > 0 ? 0.014 : 0.006, s * 0.053, 1, 1, 1, Math.PI / 2 + (s > 0 ? -0.22 : 0.12), s * -0.4), 'hair']);
        }
        face.push([onFace(dot(s * 0.083, -0.072, 0.02, 0.014), 0.0016), 'cheek']);
      }
      // offenes Lachen: Mund, Zähne, Zunge
      const w = 0.044, top = -0.074;
      const mouth = new THREE.Shape().moveTo(-w, top) as THREE.Shape;
      mouth.quadraticCurveTo(0, top - 0.012, w, top).bezierCurveTo(w * 0.9, top - 0.05, -w * 0.9, top - 0.05, -w, top);
      const teeth = new THREE.Shape().moveTo(-w * 0.9, top - 0.0015) as THREE.Shape;
      teeth.quadraticCurveTo(0, top - 0.012, w * 0.9, top - 0.0015).lineTo(w * 0.78, top - 0.013).quadraticCurveTo(0, top - 0.023, -w * 0.78, top - 0.013).closePath();
      face.push([onFace(mouth, 0.002), 'mouth'], [onFace(teeth, 0.0036), 'sole'], [onFace(dot(0, top - 0.0325, 0.019, 0.0062), 0.0032), 'cheek']);
      face.push([at(sph(1, 8, 6), -0.147, -0.058, 0, 0.011, 0.011, 0.015), 'skin']);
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
      const up = L.gog === 'up', R = up ? 0.158 : 0.172;
      // Band rund um den Kopf, Rahmen und Glas
      const band = new THREE.CylinderGeometry(R + 0.004, R + 0.004, 0.042, 20, 1, true, -Math.PI / 2 + 0.8, Math.PI * 2 - 1.6);
      add(new Body([[at(band), 'goggles'], [at(goggle(0.15, 0.062, R, 0.026, true)), 'edge']]), gog);
      const lens = new THREE.Mesh(goggle(0.13, 0.047, R + 0.017, 0.015), new THREE.MeshBasicMaterial({ map: lensTexture() }));
      gog.add(lens);
      if (up) {
        gog.position.set(0.012, 0.108, 0);
        gog.rotation.z = -0.2;
      } else gog.position.set(-0.002, -0.012, 0);
      this.head.add(gog);
    }
    this.head.scale.setScalar(L.head);
    this.head.position.y = 0.67 + (L.head - 1) * 0.14;
    this.torso.add(this.head);

    // Arme: Ärmel mit Ellbogen, Bündchen am Handgelenk, Fäustlinge
    const ab = Math.sqrt(L.bulk);
    const elbow = (): PartDef => [at(sph((L.puffer ? 0.081 : 0.07) * ab, 10, 8), 0, 0.27, 0), 'jacket'];
    const pf = L.puffer ? 2 : 0, ar = L.puffer ? 1.2 : 1;
    this.upperF = add(limb(0.27, 0.076 * ab * ar, 0.07 * ab * ar, 'jacket', [elbow()], pf));
    this.upperB = add(limb(0.27, 0.076 * ab * ar, 0.07 * ab * ar, 'jacket', [elbow()], pf));
    const cuff = (): PartDef => [at(cyl(0.076 * ab, 0.074 * ab, 0.055, 10), 0, 0.245, 0), 'trim'];
    this.foreF = add(limb(0.27, 0.07 * ab * ar, 0.063 * ab * ar, 'jacket', [cuff()], pf));
    this.foreB = add(limb(0.27, 0.07 * ab * ar, 0.063 * ab * ar, 'jacket', [cuff()], pf));
    const mk = L.mitt;
    const mitt = () => new Body([
      [at(sph(1, 16, 11), 0, 0.045 * mk, 0, 0.062 * mk, 0.086 * mk, 0.072 * mk), 'goggles'],
      [at(sph(1, 10, 8), -0.03 * mk, 0.036 * mk, 0.062 * mk, 0.026 * mk, 0.046 * mk, 0.028 * mk, 0.5), 'goggles'],
    ]);
    this.mittF = add(mitt());
    this.mittB = add(mitt());

    this.setOutfit({ kind: 'outfit', id: '', name: '', rarity: 'common', jacket: 0xff7a3d, pants: 0x2b3a67, helmet: 0xffd23f, goggles: 0x2a2f45, trim: 0xffd23f });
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
    c.mouth.setHex(0x7d1f3c);
    for (const b of this.bodies) b.paint(c);
  }

  /** Bühne im Startmenü: weiche Schattierung statt Comic-Stufen und Umriss */
  soft(on: boolean) {
    if (this.isSoft === on) return;
    this.isSoft = on;
    for (const b of this.bodies) {
      b.mesh.material = on ? softMat : bodyMat;
      if (b.ink) b.ink.visible = !on;
    }
    this.boardInk.visible = !on;
    if (on && !this.softBoard) this.softBoard = [soften(new THREE.MeshLambertMaterial({ color: 0x1c2029 })), soften(new THREE.MeshLambertMaterial())];
    if (on) this.softBoard![1].map = this.boardTex;
    const [e, d] = this.softBoard ?? [];
    this.boardMesh.material = on ? [e, e, d, d, e, e] : this.boardMats;
  }

  /** Material der Board-Oberseite (Ghosts färben es in ihrer Farbe) */
  get deck() {
    return this.deckMat;
  }

  setBoard(b: BoardSkin) {
    this.boardTex?.dispose();
    this.boardTex = boardTexture(b);
    this.deckMat.map = this.boardTex;
    this.deckMat.needsUpdate = true;
    if (this.softBoard) this.softBoard[1].map = this.boardTex;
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
    this.turnH = this.tilt = this.nod = this.sway = 0;
    this.act.snap = false;
    if (s.mode === 'stand') {
      if (this.isSoft) this.show(dt);
      else {
        // am Start: leicht atmen und wippen
        const br = Math.sin(this.t * 1.6);
        this.target.hipY += br * 0.012;
        this.target.handF.y += br * 0.015;
        this.target.handB.y += br * 0.015;
      }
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
    // Schalenden: hängen im Stand, wehen bei Tempo nach hinten (im Startmenü weht ein frischer Wind)
    const wind = this.isSoft ? 1.02 : Math.min(1, s.speed / 14);
    for (let i = 0; i < this.scarf.length; i++) {
      const m = this.scarf[i];
      m.rotation.x = 0.15 + wind * 1.05 + Math.sin(this.t * (this.isSoft ? 5 : 11 + i * 3) + i) * (0.05 + wind * 0.18);
      m.rotation.z = 0.25 + wind * 0.2;
    }
    const k = Math.min(1, dt * (this.isSoft ? (this.act.snap ? 34 : 15) : s.mode === 'air' ? 16 : 11));
    lerpPose(this.pose, this.pose, this.target, k);
    this.apply();
  }

  /** Startmenü: im Takt wippen und immer wieder eine zufällige Einlage (emotes.ts) */
  private show(dt: number) {
    const a = this.act, T = a.T, t = this.t;
    const b = Math.sin(t * 5.2), side = Math.sin(t * 2.6);
    a.hop = a.spin = a.flip = a.fall = a.sway = a.squash = 0;
    a.say = '';
    a.ball = -1;
    copyPose(T, COOL);
    if (!this.emote && (this.idle -= dt) <= 0) this.play(this.greeted ? this.list.next(CALM.matches) : EMOTE.wave);
    const e = this.emote;
    if (e) {
      a.look = a.tilt = a.nod = 0;
      this.emoteT += dt;
      e.run(a, this.emoteT, this.emoteT / e.dur);
      if (a.squash) this.squash = a.squash;
      if (this.emoteT >= e.dur) {
        this.emote = null;
        this.idle = 1.1 + Math.random() * 1.7;
      }
    } else {
      T.roll += side * 0.09;
      T.twist += side * 0.07;
      T.handF.y += b * 0.03;
      T.handF.z += side * 0.03;
      a.look = 0;
      a.tilt = side * 0.07;
      a.nod = b * 0.035;
    }
    T.hipY += b * 0.013;
    copyPose(this.target, T);
    // Kopf und Hüfte weich nachziehen
    const k = Math.min(1, dt * (a.snap ? 30 : 13)), h = this.headS;
    h.x += (a.look - h.x) * k;
    h.y += (a.tilt - h.y) * k;
    h.z += (a.nod - h.z) * k;
    h.w += (a.sway - h.w) * k;
    this.turnH = h.x;
    this.tilt = h.y;
    this.nod = h.z;
    this.sway = h.w;
  }
  private headS = new THREE.Vector4();
  private greeted = false;

  /** wo die hintere Hand gerade ist (Welt) */
  handB(out: THREE.Vector3) {
    return this.mittB.mesh.getWorldPosition(out);
  }

  /** eine Einlage sofort starten (ohne Angabe: die nächste zufällige) */
  play(e = this.list.next(CALM.matches)) {
    this.greeted = true;
    this.emote = e;
    this.emoteT = 0;
  }
  /** angetippt: gleich die nächste, außer es läuft gerade eine */
  poke() {
    if (!this.emote) this.play();
  }

  private apply() {
    const P = this.pose;
    const hip = this.vHip.set(P.hipX, P.hipY, this.sway);
    this.pelvis.position.copy(hip);
    this.pelvis.rotation.set(0, P.twist * 0.4, 0);
    // Oberkörper: nach vorn (-x) kippen, zur Nose drehen
    this.torso.position.set(hip.x, hip.y + 0.06, hip.z);
    this.torso.rotation.set(P.roll * 0.6, P.twist, P.pitch, 'YXZ');
    this.head.rotation.set(this.tilt, -P.twist * 0.6 + 0.4 + this.turnH, -P.pitch * 0.5 + this.nod - (this.isSoft ? 0.16 : 0));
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

const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const V0 = new THREE.Vector3();
const POLE_KF = new THREE.Vector3(-1, 0.1, 0.35), POLE_KB = new THREE.Vector3(-1, 0.1, -0.15);
const POLE_EF = new THREE.Vector3(0.4, -0.6, 0.6), POLE_EB = new THREE.Vector3(0.4, -0.6, -0.6);
