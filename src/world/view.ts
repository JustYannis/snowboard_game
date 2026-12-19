// Baut und verwaltet die sichtbare Welt rund um den Fahrer: Gelände-Stücke, Park-Elemente,
// Rails, Schilder und Bäume. Was weit hinten liegt, wird wieder entfernt.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Course, Section, Rail, HALF_W, ModuleKind, LIFT_U } from './course';
import { Feature, SNOW } from './features';
import { Palette, PALETTES } from './sky';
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

// Sessellift rechts neben der Piste: Stützen alle 40 m (eine je Gelände-Stück), Bergstation am Start
const LIFT_H = 9, LIFT_GAP = 2, LIFT_S0 = 6, LIFT_STEP = 40, STATION_S = -34, WHEEL_H = 4.6;
const CHAIRS = 72, CHAIR_SP = 16, CHAIR_SPEED = 2.6;
const NAVY = 0x13254b, ORANGE = 0xff5b14, STEEL = 0x7d8ca3, STEEL_D = 0x3a4456, CONCRETE = 0xb4bfcc;

/**
 * Schnee-Shader: Glitzern in der Nähe und Pisten-Cord (Rillen der Pistenraupe) auf der präparierten
 * Fläche. aU ist die seitliche Lage; Requisiten im Gelände-Mesh bekommen aU = 999 und bleiben unberührt.
 */
function snowify(mat: THREE.MeshLambertMaterial, cord: boolean) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${cord ? 'attribute float aU;\nvarying float vU;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  ${cord ? 'vU = aU;' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${cord ? 'varying float vU;' : ''}`)
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
  {
    float dCam = distance(vWPos, cameraPosition);
    float isSnow = ${cord ? 'step(abs(vU), 400.0)' : '1.0'};
    ${cord ? `float cordF = step(abs(vU), ${HALF_W.toFixed(1)}) * (1.0 - smoothstep(8.0, 34.0, dCam));
    gl_FragColor.rgb *= 1.0 - 0.05 * cordF * smoothstep(0.25, 0.85, abs(fract(vU * 2.2) - 0.5) * 2.0);` : ''}
    vec3 cell = floor(vWPos * 16.0);
    float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float tw = fract(h * 91.7 + dot(normalize(vWPos - cameraPosition), vec3(3.1, 1.7, 2.3)) * 3.0);
    gl_FragColor.rgb += vec3(0.6) * isSnow * step(0.9965, h) * step(0.55, tw) * (1.0 - smoothstep(4.0, 18.0, dCam));
  }`
      );
  };
  mat.customProgramCacheKey = () => (cord ? 'snow-cord' : 'snow');
}

const tZ = new THREE.Vector3(0, 0, 1);
/** Dünner Balken von a nach b (Seile, Streben). */
function beam(a: THREE.Vector3, b: THREE.Vector3, w: number, hex: number) {
  const d = b.clone().sub(a);
  const g = new THREE.BoxGeometry(w, w, d.length());
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(tZ, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return paint(g, hex);
}

/** Abgerundetes Rechteck (in x/y) als flache Platte mit weichen Kanten, mittig um den Ursprung, Dicke d in z */
function roundSlab(w: number, h: number, r: number, d: number, bevel = 0.08) {
  const sh = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  sh.moveTo(x + r, y);
  sh.lineTo(x + w - r, y);
  sh.quadraticCurveTo(x + w, y, x + w, y + r);
  sh.lineTo(x + w, y + h - r);
  sh.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  sh.lineTo(x + r, y + h);
  sh.quadraticCurveTo(x, y + h, x, y + h - r);
  sh.lineTo(x, y + r);
  sh.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(sh, { depth: d - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 5 });
  g.translate(0, 0, -(d - bevel * 2) / 2);
  return g;
}

const CAB_RED = 0xe8343f, CAB_RED_L = 0xf25a62, GLASS = 0x1b2a4a, CAB_WHITE = 0xf4f6fa, CAB_YELLOW = 0xffc61f;
/** Seil liegt so weit über der Kabinen-Mitte */
const CAB_HANG = 3.15;

/** Gondel-Kabine mit Bügel und Laufwerk; Ursprung = Kabinen-Mitte, Seil in Richtung x */
function gondolaGeo(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  // Kabine: weich gerundeter Körper, unten etwas schmaler (Schürze)
  P.push(paint(place(roundSlab(2.6, 2.15, 0.5, 2.0, 0.12), 0, 0.05, 0), CAB_RED));
  P.push(paint(place(roundSlab(2.3, 0.4, 0.18, 1.75, 0.08), 0, -1.12, 0), 0x2a2f45));
  // umlaufendes Fensterband (dunkles Glas, leicht vorstehend) mit weißen Streben
  P.push(paint(place(roundSlab(2.68, 0.92, 0.3, 2.08, 0.05), 0, 0.42, 0), GLASS));
  for (const x of [-0.66, 0, 0.66]) P.push(paint(place(new THREE.BoxGeometry(0.08, 0.92, 2.12), x, 0.42, 0), CAB_WHITE));
  for (const z of [-0.5, 0.5]) P.push(paint(place(new THREE.BoxGeometry(2.72, 0.92, 0.08), 0, 0.42, z), CAB_WHITE));
  // Lichtreflex oben im Glas
  P.push(paint(place(new THREE.BoxGeometry(2.69, 0.07, 2.09), 0, 0.78, 0), 0x3b5a8f));
  // Zierstreifen gelb + weiß unter den Fenstern
  P.push(paint(place(roundSlab(2.66, 0.13, 0.06, 2.06, 0.03), 0, -0.22, 0), CAB_YELLOW));
  P.push(paint(place(roundSlab(2.66, 0.06, 0.03, 2.06, 0.02), 0, -0.36, 0), CAB_WHITE));
  // Schiebetüren vorn und hinten: hellere Flügel mit Fuge und Griffen
  for (const z of [1.02, -1.02]) {
    P.push(paint(place(new THREE.BoxGeometry(1.1, 0.62, 0.04), 0, -0.68, z), CAB_RED_L));
    P.push(paint(place(new THREE.BoxGeometry(0.03, 0.62, 0.06), 0, -0.68, z), 0x8a1c24));
    for (const x of [-0.12, 0.12]) P.push(paint(place(new THREE.BoxGeometry(0.05, 0.2, 0.08), x, -0.6, z), CAB_WHITE));
  }
  // Dach: weiße Haube mit Lüfter
  P.push(paint(place(roundSlab(2.3, 0.3, 0.14, 1.7, 0.08), 0, 1.22, 0), CAB_WHITE));
  P.push(paint(place(new THREE.BoxGeometry(0.7, 0.14, 0.5), 0.55, 1.42, 0), 0xd6dce6));
  P.push(paint(place(new THREE.CylinderGeometry(0.22, 0.26, 0.12, 10), 0, 1.42, 0), STEEL));
  // Bügel: gebogenes Rohr vom Dach zum Laufwerk
  const arm = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(0, 1.95, 0.28), new THREE.Vector3(0, 2.55, 0.26), new THREE.Vector3(0, 2.95, 0)]);
  P.push(paint(new THREE.TubeGeometry(arm, 10, 0.08, 6, false), STEEL_D));
  P.push(paint(place(new THREE.BoxGeometry(0.5, 0.08, 0.36), 0, 1.4, 0), STEEL_D));
  // Laufwerk: Gehäuse mit zwei Rollen auf dem Seil
  P.push(paint(place(roundSlab(1.5, 0.34, 0.12, 0.42, 0.04), 0, 2.98, 0), STEEL_D));
  P.push(paint(place(new THREE.BoxGeometry(1.2, 0.08, 0.46), 0, 3.17, 0), CAB_YELLOW));
  for (const x of [-0.48, 0.48]) {
    P.push(paint(place(new THREE.CylinderGeometry(0.17, 0.17, 0.16, 12), x, CAB_HANG + 0.17, 0, Math.PI / 2, 0, 0), 0x22283a));
    P.push(paint(place(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 8), x, CAB_HANG + 0.17, 0, Math.PI / 2, 0, 0), STEEL));
  }
  // ohne Normalen: wird mit den Schildern zusammengefügt, die Normalen entstehen dort
  return mergeGeometries(P)!;
}
let GONDOLA: THREE.BufferGeometry | null = null;
let BARREL: THREE.BufferGeometry | null = null;
/** Fass (7.1): rot mit weißen Ringen und dunklem Deckel, Ursprung am Boden */
function barrelGeo() {
  const P: THREE.BufferGeometry[] = [];
  const R = 0.46, H = 1.05;
  P.push(paint(place(new THREE.CylinderGeometry(R, R, H, 14), 0, H / 2, 0), 0xe8402e));
  for (const y of [0.16, H - 0.16]) P.push(paint(place(new THREE.CylinderGeometry(R + 0.025, R + 0.025, 0.09, 14), 0, y, 0), 0xf4f6fa));
  P.push(paint(place(new THREE.CylinderGeometry(R + 0.015, R + 0.015, 0.05, 14), 0, H / 2, 0), 0xb32a1c));
  P.push(paint(place(new THREE.CylinderGeometry(R - 0.03, R - 0.03, 0.03, 14), 0, H + 0.005, 0), 0x2a2f45));
  P.push(paint(place(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 8), R * 0.5, H + 0.02, 0), 0x8a93a8));
  return merge(P);
}

function chairGeo(): THREE.BufferGeometry {
  return merge([
    paint(place(new THREE.BoxGeometry(0.3, 0.24, 0.34), 0, 0, 0), STEEL_D),
    paint(place(new THREE.BoxGeometry(0.08, 1.75, 0.08), 0, -0.9, 0.2), STEEL),
    paint(place(new THREE.BoxGeometry(1.56, 0.08, 0.08), 0, -1.45, 0.3), STEEL),
    paint(place(new THREE.BoxGeometry(1.5, 0.1, 0.58), 0, -1.98, 0), NAVY),
    paint(place(new THREE.BoxGeometry(1.5, 0.52, 0.08), 0, -1.7, 0.3, -0.18, 0, 0), ORANGE),
    paint(place(new THREE.BoxGeometry(0.06, 0.06, 0.62), 0.78, -1.72, 0), STEEL),
    paint(place(new THREE.BoxGeometry(0.06, 0.06, 0.62), -0.78, -1.72, 0), STEEL),
    paint(place(new THREE.BoxGeometry(0.06, 0.5, 0.06), 0.78, -1.97, -0.3), STEEL),
    paint(place(new THREE.BoxGeometry(0.06, 0.5, 0.06), -0.78, -1.97, -0.3), STEEL),
    paint(place(new THREE.BoxGeometry(1.3, 0.05, 0.05), 0, -2.22, -0.32), STEEL),
  ]);
}

// Banner über dem Starttor; nach dem Laden der Schrift neu gezeichnet
const bannerCanvas = document.createElement('canvas');
bannerCanvas.width = 1024;
bannerCanvas.height = 136;
const bannerTex = new THREE.CanvasTexture(bannerCanvas);
bannerTex.colorSpace = THREE.SRGBColorSpace;
bannerTex.anisotropy = 4;
function drawBanner() {
  const ctx = bannerCanvas.getContext('2d')!;
  const W = 1024, H = 136;
  ctx.fillStyle = '#1B1446';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#FF2E88';
  ctx.fillRect(0, H - 12, W, 12);
  ctx.textBaseline = 'middle';
  ctx.font = "400 84px 'Lilita One', system-ui, sans-serif";
  const t1 = 'SHRED', t2 = 'PARK';
  const w1 = ctx.measureText(t1).width;
  ctx.font = "400 64px 'Lilita One', system-ui, sans-serif";
  const w2 = ctx.measureText(t2).width;
  const pill = w2 + 56, gap = 22;
  const x0 = (W - (w1 + gap + pill)) / 2;
  ctx.font = "400 84px 'Lilita One', system-ui, sans-serif";
  // 7.0: "SHRED" gelb wie das Logo im Titelbild
  ctx.fillStyle = '#FFD21F';
  ctx.fillText(t1, x0, H / 2 - 2);
  ctx.save();
  ctx.translate(x0 + w1 + gap + pill / 2, H / 2 - 4);
  ctx.rotate(-0.06);
  ctx.fillStyle = '#FF2E88';
  ctx.beginPath();
  ctx.roundRect(-pill / 2, -38, pill, 76, 38);
  ctx.fill();
  ctx.font = "400 64px 'Lilita One', system-ui, sans-serif";
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(t2, 0, 3);
  ctx.restore();
  // Schwierigkeits-Symbole links und rechts wie auf Pistenschildern
  const marks: [number, string][] = [[70, '#22a54b'], [130, '#1f66e0'], [W - 130, '#0b0f1a'], [W - 70, '#0b0f1a']];
  marks.forEach(([x, c], i) => {
    ctx.fillStyle = c;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    if (i === 0) ctx.arc(x, H / 2 - 6, 22, 0, Math.PI * 2);
    else if (i === 1) ctx.rect(x - 21, H / 2 - 27, 42, 42);
    else {
      ctx.moveTo(x, H / 2 - 34);
      ctx.lineTo(x + 26, H / 2 - 6);
      ctx.lineTo(x, H / 2 + 22);
      ctx.lineTo(x - 26, H / 2 - 6);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
  });
  bannerTex.needsUpdate = true;
}
drawBanner();

// Zielbanner: "FINISH" mit Schachbrett-Enden, wird über die ganze Pistenbreite wiederholt
const finishCanvas = document.createElement('canvas');
finishCanvas.width = 1024;
finishCanvas.height = 160;
const finishTex = new THREE.CanvasTexture(finishCanvas);
finishTex.colorSpace = THREE.SRGBColorSpace;
finishTex.wrapS = THREE.RepeatWrapping;
finishTex.anisotropy = 4;
function drawFinish() {
  const ctx = finishCanvas.getContext('2d')!;
  const W = 1024, H = 160;
  ctx.fillStyle = '#1B1446';
  ctx.fillRect(0, 0, W, H);
  // Schachbrett links und rechts
  const q = 20;
  for (const x0 of [0, W - q * 4]) {
    for (let i = 0; i < 4; i++) for (let j = 0; j < H / q; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#ffffff' : '#1B1446';
      ctx.fillRect(x0 + i * q, j * q, q, q);
    }
  }
  ctx.fillStyle = '#FF2E88';
  ctx.fillRect(0, H - 14, W, 14);
  ctx.fillRect(0, 0, W, 8);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = "400 100px 'Lilita One', system-ui, sans-serif";
  ctx.fillStyle = '#ffffff';
  ctx.fillText('FINISH', W / 2, H / 2 - 2);
  finishTex.needsUpdate = true;
}
drawFinish();

// Tor vor der Finale-Schanze: "FINAL JUMP" mit Punkte-Pille, Stil wie das Starttor
const finalCanvas = document.createElement('canvas');
finalCanvas.width = 1024;
finalCanvas.height = 160;
const finalTex = new THREE.CanvasTexture(finalCanvas);
finalTex.colorSpace = THREE.SRGBColorSpace;
finalTex.anisotropy = 4;
function drawFinal() {
  const ctx = finalCanvas.getContext('2d')!;
  const W = 1024, H = 160;
  ctx.fillStyle = '#1B1446';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#FF2E88';
  ctx.fillRect(0, H - 14, W, 14);
  ctx.textBaseline = 'middle';
  ctx.font = "400 96px 'Lilita One', system-ui, sans-serif";
  const t1 = 'FINAL JUMP', t2 = 'x1.5';
  const w1 = ctx.measureText(t1).width;
  ctx.font = "400 70px 'Lilita One', system-ui, sans-serif";
  const pill = ctx.measureText(t2).width + 56, gap = 26;
  const x0 = (W - (w1 + gap + pill)) / 2;
  ctx.font = "400 96px 'Lilita One', system-ui, sans-serif";
  ctx.fillStyle = '#FFD21F';
  ctx.fillText(t1, x0, H / 2 - 4);
  ctx.save();
  ctx.translate(x0 + w1 + gap + pill / 2, H / 2 - 6);
  ctx.rotate(-0.06);
  ctx.fillStyle = '#FF2E88';
  ctx.beginPath();
  ctx.roundRect(-pill / 2, -42, pill, 84, 42);
  ctx.fill();
  ctx.font = "400 70px 'Lilita One', system-ui, sans-serif";
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(t2, 0, 4);
  ctx.restore();
  finalTex.needsUpdate = true;
}
drawFinal();

// Ziellinie im Schnee
const lineCanvas = document.createElement('canvas');
lineCanvas.width = 64;
lineCanvas.height = 32;
{
  const ctx = lineCanvas.getContext('2d')!;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
    ctx.fillStyle = (i + j) % 2 ? '#f7f9fb' : '#1B1446';
    ctx.fillRect(i * 16, j * 16, 16, 16);
  }
}
const lineTex = new THREE.CanvasTexture(lineCanvas);
lineTex.colorSpace = THREE.SRGBColorSpace;
lineTex.wrapS = THREE.RepeatWrapping;
lineTex.magFilter = THREE.NearestFilter;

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
  private chairs: THREE.InstancedMesh;
  private flakes: THREE.InstancedMesh;
  /** Kameraposition (Referenz), damit Flocken direkt vor der Linse verschwinden */
  cam: THREE.Vector3 | null = null;
  private tmpS = new THREE.Vector3();
  private liftT = 0;
  private tops = new Map<number, THREE.Vector3>();
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpP = new THREE.Vector3();
  private tmpD = new THREE.Vector3();
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();

  constructor(private course: Course, scene: THREE.Scene) {
    scene.add(this.group);
    snowify(this.terrainMat, true);
    snowify(this.featMat, false);
    this.trees = new THREE.InstancedMesh(pineGeo(), vcMat(), 3200);
    this.trees.castShadow = true;
    this.trees.count = 0;
    this.trees.frustumCulled = false;
    this.group.add(this.trees);
    this.chairs = new THREE.InstancedMesh(chairGeo(), vcMat(), CHAIRS);
    this.chairs.count = 0;
    this.chairs.frustumCulled = false;
    this.chairs.castShadow = true;
    this.group.add(this.chairs);
    this.flakes = new THREE.InstancedMesh(flakeGeo(), new THREE.MeshLambertMaterial({ color: 0x5cb6ff, emissive: 0x2a74e0, emissiveIntensity: 0.6 }), 900);
    this.flakes.count = 0;
    this.flakes.frustumCulled = false;
    this.group.add(this.flakes);
    this.hub = this.buildHub();
    this.group.add(this.hub);
  }

  /** Flocken in Sichtweite drehen und wippen lassen; eingesammelte verschwinden. */
  private updateFlakes(sCam: number) {
    const t = this.liftT;
    let n = 0;
    const cap = 900;
    for (const sec of this.course.sections) {
      if (sec.reach < sCam - 30 || sec.s0 > sCam + AHEAD) continue;
      for (const f of sec.flakes) {
        if (f.got || f.z < sCam - 30 || f.z > sCam + AHEAD || n >= cap) continue;
        this.tmpQ.setFromAxisAngle(UP_Y, t * 2.4 + f.z * 0.7);
        this.tmpP.set(f.x, f.y + Math.sin(t * 3 + f.z) * 0.1, f.z);
        let k = 1;
        if (this.cam) {
          const d = this.tmpP.distanceTo(this.cam);
          k = Math.max(0, Math.min(1, (d - 2.5) / 3));
          if (k <= 0) continue;
        }
        this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS.setScalar(k));
        this.flakes.setMatrixAt(n++, this.tmpM);
      }
    }
    this.flakes.count = n;
    this.flakes.instanceMatrix.needsUpdate = true;
  }

  /** Neuer Lauf: alles verwerfen. */
  /** Welt-Look eines Laufs: Schnee-Tönung und Baumart */
  setTheme(p: Palette) {
    this.terrainMat.color.setHex(p.snowTint);
    this.featMat.color.setHex(p.snowTint);
    hubMat.color.setHex(p.snowTint);
    this.trees.geometry = pineGeo(p);
  }

  reset(course: Course) {
    this.course = course;
    this.keep = null;
    for (const m of this.chunks.values()) this.disposeMesh(m);
    for (const m of this.feats.values()) this.disposeMesh(m);
    for (const g of this.secObjs.values()) this.disposeGroup(g);
    this.chunks.clear();
    this.feats.clear();
    this.secObjs.clear();
    this.treesDirty = true;
    this.tops.clear();
    this.group.remove(this.hub);
    this.disposeGroup(this.hub);
    this.hub = this.buildHub();
    this.group.add(this.hub);
  }

  /** Strecken-Stück [von, bis], das nicht abgebaut wird (Replay des besten Sprungs) */
  keep: [number, number] | null = null;
  private visLo = -1e9;

  /** budget: wie viele teure Bauteile in diesem Bild maximal entstehen dürfen. dt bewegt den Lift. */
  update(s: number, budget = 2, dt = 0) {
    const c = this.course;
    this.liftT += dt;
    this.updateChairs(s);
    this.updateFlakes(s);
    const made = c.ensure(s + AHEAD + 60);
    const lo = s - BEHIND - 40, kp = this.keep;
    if (Math.abs(lo - this.visLo) > 30) {
      this.visLo = lo;
      this.treesDirty = true;
    }
    // keep: Stück der Strecke für den Replay des besten Sprungs; alles dazwischen bleibt als Daten, nur ohne Modelle
    const gone = c.prune(kp ? Math.min(lo, kp[0]) : lo);
    const vis = (a: number, b: number) => b >= lo || (!!kp && b >= kp[0] && a <= kp[1]);
    for (const sec of c.sections) {
      if (sec.s0 > s) break;
      if (vis(sec.s0, sec.reach)) continue;
      for (const f of sec.features) {
        const m = this.feats.get(f);
        if (m) this.disposeMesh(m);
        this.feats.delete(f);
      }
      const g = this.secObjs.get(sec.id);
      if (g) this.disposeGroup(g);
      this.secObjs.delete(sec.id);
    }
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
      if (!vis(sec.s0, sec.reach)) continue;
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
        if (!o.userData.shared) o.geometry.dispose();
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
    const uat = new Float32Array(tris * 3);
    const tmp = new THREE.Color();
    let t = 0;
    const put = (a: number, b: number, cc: number, uAvg: number, h: number) => {
      const ids = [a, b, cc];
      for (let q = 0; q < 3; q++) {
        uat[t * 3 + q] = U[ids[q]];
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
    const g0 = new THREE.BufferGeometry();
    g0.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g0.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g0.setAttribute('aU', new THREE.BufferAttribute(uat, 1));
    const props = this.chunkProps(k, ox, oy, oz);
    for (const pg of props) pg.setAttribute('aU', new THREE.BufferAttribute(new Float32Array(pg.attributes.position.count).fill(999), 1));
    const g = props.length ? mergeGeometries([g0, ...props])! : g0;
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.terrainMat);
    m.position.set(ox, oy, oz);
    m.receiveShadow = true;
    return m;
  }

  /** Pistenmarkierungen und die Lift-Stütze dieses Stücks (mit Seil zur nächsten Stütze). */
  private chunkProps(k: number, ox: number, oy: number, oz: number): THREE.BufferGeometry[] {
    const c = this.course;
    const parts: THREE.BufferGeometry[] = [];
    const s0 = k * CH;
    for (let s = s0 + 4; s < s0 + CH; s += 16) {
      for (const side of [-1, 1]) {
        const x = c.cx(s) + side * (HALF_W + 2.5), y = c.groundBase(x, s);
        parts.push(paint(place(new THREE.CylinderGeometry(0.06, 0.07, 1.0, 5), x - ox, y + 0.4 - oy, s - oz), NAVY));
        parts.push(paint(place(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 5), x - ox, y + 1.3 - oy, s - oz), ORANGE));
      }
    }
    if (k >= 0) {
      const o = new THREE.Vector3(ox, oy, oz);
      const top = this.towerTop(k, new THREE.Vector3()).sub(o);
      const next = this.towerTop(k + 1, new THREE.Vector3()).sub(o);
      const by = top.y - LIFT_H;
      parts.push(paint(place(new THREE.BoxGeometry(1.4, 0.7, 1.4), top.x, by + 0.15, top.z), CONCRETE));
      parts.push(paint(place(new THREE.CylinderGeometry(0.28, 0.42, LIFT_H, 7), top.x, by + LIFT_H / 2, top.z), STEEL));
      parts.push(paint(place(new THREE.CylinderGeometry(0.33, 0.33, 0.45, 7), top.x, by + LIFT_H * 0.62, top.z), ORANGE));
      parts.push(paint(place(new THREE.BoxGeometry(LIFT_GAP * 2 + 1, 0.32, 0.42), top.x, top.y + 0.1, top.z), STEEL_D));
      parts.push(paint(place(new THREE.BoxGeometry(0.7, 0.4, 0.7), top.x, top.y + 0.45, top.z), NAVY));
      for (const sx of [-1, 1]) {
        parts.push(paint(place(new THREE.BoxGeometry(0.22, 0.34, 1.8), top.x + sx * LIFT_GAP, top.y - 0.2, top.z), STEEL_D));
        parts.push(beam(this.tmpA.set(top.x + sx * LIFT_GAP, top.y - 0.05, top.z), this.tmpB.set(next.x + sx * LIFT_GAP, next.y - 0.05, next.z), 0.06, 0x252a35));
      }
    }
    return parts;
  }

  /** Oberer Seilpunkt der Stütze k (k = -1: Umlenkrad der Bergstation). */
  private towerTop(k: number, out: THREE.Vector3) {
    let v = this.tops.get(k);
    if (!v) {
      const c = this.course;
      if (k < 0) v = new THREE.Vector3(LIFT_U, c.groundBase(LIFT_U, STATION_S) + WHEEL_H, STATION_S);
      else {
        const s = LIFT_S0 + k * LIFT_STEP, x = c.cx(s) + LIFT_U;
        v = new THREE.Vector3(x, c.groundBase(x, s) + LIFT_H, s);
      }
      this.tops.set(k, v);
    }
    return out.copy(v);
  }

  /** Sessel gleichmäßig auf beiden Seilen verteilen; außen bergauf, innen bergab. */
  private updateChairs(sCam: number) {
    const m = this.tmpM, q = this.tmpQ, p = this.tmpP, d = this.tmpD;
    const sMin = Math.max(STATION_S + 0.5, sCam - 70), sMax = sCam + AHEAD - 30;
    let n = 0;
    for (const dir of [-1, 1]) {
      const side = dir < 0 ? 1 : -1;
      const phase = ((((this.liftT * CHAIR_SPEED * dir) % CHAIR_SP) + CHAIR_SP) % CHAIR_SP) + (dir < 0 ? CHAIR_SP / 2 : 0);
      const i0 = Math.ceil((sMin - phase) / CHAIR_SP), i1 = Math.floor((sMax - phase) / CHAIR_SP);
      for (let i = i0; i <= i1 && n < CHAIRS; i++) {
        const s = i * CHAIR_SP + phase;
        const k = s < LIFT_S0 ? -1 : Math.floor((s - LIFT_S0) / LIFT_STEP);
        const sa = k < 0 ? STATION_S : LIFT_S0 + k * LIFT_STEP, sb = LIFT_S0 + (k + 1) * LIFT_STEP;
        const a = this.towerTop(k, p), b = this.towerTop(k + 1, d);
        const f = (s - sa) / (sb - sa);
        d.sub(a);
        p.addScaledVector(d, f);
        p.x += side * LIFT_GAP;
        p.y -= 0.1;
        q.setFromAxisAngle(UP_Y, Math.atan2(d.x, d.z) + (dir > 0 ? Math.PI : 0));
        m.compose(p, q, ONE);
        this.chairs.setMatrixAt(n++, m);
      }
    }
    this.chairs.count = n;
    this.chairs.instanceMatrix.needsUpdate = true;
    // Speicher der Stützen klein halten
    if (this.tops.size > 40) {
      const kMin = Math.floor((sCam - 200) / LIFT_STEP);
      for (const key of this.tops.keys()) if (key >= 0 && key < kMin) this.tops.delete(key);
    }
  }

  // ---------------------------------------------------------------- Park-Elemente

  private buildFeature(f: Feature): THREE.Mesh {
    const c = this.course;
    const us = f.uSamples(), ss = f.sSamples();
    const nu = us.length, ns = ss.length;
    const ox = c.cx(f.s0), oy = c.baseY(f.s0), oz = f.s0;
    const P = new Float32Array(nu * ns * 3);
    const UU = new Float32Array(nu * ns);
    for (let j = 0; j < ns; j++) {
      const s = ss[j];
      const cx = c.cx(s);
      const row = f.rowU ? f.rowU(s) : us;
      for (let i = 0; i < nu; i++) {
        UU[j * nu + i] = row[i];
        const x = cx + row[i];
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
        const uc = (UU[a] + UU[b] + UU[d] + UU[e]) / 4, sc = (ss[j] + ss[j + 1]) / 2;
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
      signParts.push(paint(place(new THREE.CylinderGeometry(0.11, 0.14, 4.2, 6), sg.x - ox, y + 2.1 - oy, sg.z - oz), 0x39425a));
      signParts.push(paint(place(new THREE.ConeGeometry(0.2, 0.36, 6), sg.x - ox, y + 4.38 - oy, sg.z - oz), 0xffffff));
      const board = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.07), new THREE.MeshBasicMaterial({ map: this.signTexture(sg.label, sg.kind), side: THREE.DoubleSide, transparent: true }));
      board.userData.ownMat = true;
      board.position.set(sg.x - ox, y + 3.45 - oy, sg.z - oz);
      board.rotation.y = Math.PI;
      g.add(board);
    }
    // Finale: Tor über der Anfahrt und Fahnen an der Kante
    for (const f of sec.features) {
      if (f.kind !== 'kicker' || !(f as { finale?: boolean }).finale) continue;
      const k = f as unknown as { s0: number; uc: number; w: number; lipS: number; landAt: number };
      const c = this.course, z = k.s0 - 4, xm = c.cx(z) + k.uc, U = k.w / 2 + 5, TOP = 9.2;
      const yL = c.groundBase(xm - U, z), yR = c.groundBase(xm + U, z);
      const yTop = Math.max(yL, yR) + TOP;
      for (const [side, yb] of [[-1, yL], [1, yR]] as const) {
        const x = xm + side * U - ox, h = yTop - yb + 0.6;
        signParts.push(paint(place(new THREE.BoxGeometry(1.7, 0.5, 1.7), x, yb + 0.1 - oy, z - oz), 0x0c1830));
        signParts.push(paint(place(new THREE.BoxGeometry(1.05, h, 1.05), x, yb + h / 2 - oy, z - oz), NAVY));
        for (let i = 0; i < 3; i++) signParts.push(paint(place(new THREE.BoxGeometry(1.11, 0.32, 1.11), x, yb + 1.3 + i * 0.7 - oy, z - oz), ORANGE));
        signParts.push(paint(place(new THREE.BoxGeometry(1.35, 0.38, 1.35), x, yTop + 0.8 - oy, z - oz), ORANGE));
      }
      signParts.push(paint(place(new THREE.BoxGeometry(2 * U + 1, 0.6, 0.7), xm - ox, yTop + 0.3 - oy, z - oz), NAVY));
      const bw = Math.min(2 * U - 1.6, 17.5);
      const ban = new THREE.Mesh(new THREE.PlaneGeometry(bw, (bw * 160) / 1024), new THREE.MeshBasicMaterial({ map: finalTex, side: THREE.DoubleSide }));
      ban.userData.ownMat = true;
      ban.position.set(xm - ox, yTop - (bw * 80) / 1024 - oy, z - oz - 0.05);
      ban.rotation.y = Math.PI;
      g.add(ban);
      // Fahnen links und rechts der Kante
      const cols = [0xff2e88, 0xffd21f];
      for (const side of [-1, 1]) {
        for (const [i, ss] of [k.lipS - 1, k.s0 + k.landAt].entries()) {
          const x = c.cx(ss) + k.uc + side * (k.w / 2 + 3.2), y = c.ground(x, ss);
          signParts.push(paint(place(new THREE.CylinderGeometry(0.06, 0.08, 5, 6), x - ox, y + 2.5 - oy, ss - oz), 0xdfe6ee));
          signParts.push(paint(place(new THREE.BoxGeometry(0.07, 2.9, 0.95), x - ox, y + 3.4 - oy, ss - oz + 0.5, 0, 0, 0.04 * side), cols[i]));
        }
      }
    }
    // Gondel über dem Gap: zwei durchhängende Seile quer über die Piste, Stützen mit Seilrollen am Rand,
    // die Kabine hängt am vorderen Seil neben der Flugbahn
    for (const gd of sec.gondolas) {
      const cz = gd.z - oz, cxw = gd.x - ox;
      const mid = this.course.cx(gd.z) - ox, half = HALF_W + 10, SAG = 2.4, ROPE2 = 5.2;
      const sag = (x: number) => SAG * (1 - ((x - mid) / half) ** 2);
      const top = gd.y - oy + CAB_HANG + sag(cxw);
      for (const dz of [0, ROPE2]) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 24; i++) {
          const x = mid - half + (2 * half * i) / 24;
          pts.push(new THREE.Vector3(x, top - sag(x), cz + dz));
        }
        signParts.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.06, 5, false), 0x23283a));
      }
      for (const sd of [-1, 1]) {
        const tx = mid + sd * half, tz = cz + ROPE2 / 2;
        const ty = this.course.groundBase(tx + ox, gd.z) - oy;
        const hh = top - ty - 0.55;
        signParts.push(paint(place(new THREE.BoxGeometry(1.9, 0.6, 1.9), tx, ty + 0.2, tz), CONCRETE));
        signParts.push(paint(place(new THREE.CylinderGeometry(0.38, 0.62, hh, 8), tx, ty + hh / 2, tz), STEEL));
        for (let k = 1; k < 5; k++) signParts.push(paint(place(new THREE.TorusGeometry(0.62 - (0.24 * k) / 5, 0.04, 4, 10), tx, ty + (hh * k) / 5, tz, Math.PI / 2, 0, 0), STEEL_D));
        // Querträger und je Seil ein Rollen-Satz
        signParts.push(paint(place(new THREE.BoxGeometry(0.5, 0.42, ROPE2 + 1.6), tx, top - 0.65, tz), STEEL_D));
        for (const dz of [0, ROPE2]) {
          signParts.push(paint(place(new THREE.BoxGeometry(1.7, 0.16, 0.34), tx, top - 0.38, cz + dz), STEEL));
          for (const rx of [-0.55, 0, 0.55]) signParts.push(paint(place(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 10), tx + rx, top - 0.2, cz + dz, Math.PI / 2, 0, 0), 0x22283a));
        }
        // Wartungsbühne mit Geländer und rotem Warnlicht
        signParts.push(paint(place(new THREE.BoxGeometry(1.6, 0.08, ROPE2 + 1.2), tx - sd * 0.9, top - 0.9, tz), STEEL));
        signParts.push(paint(place(new THREE.BoxGeometry(0.05, 0.5, ROPE2 + 1.2), tx - sd * 1.65, top - 0.62, tz), CAB_YELLOW));
        signParts.push(paint(place(new THREE.SphereGeometry(0.16, 8, 6), tx, top + 0.05, tz), 0xff3b3b));
      }
      GONDOLA ??= gondolaGeo();
      signParts.push(place(GONDOLA.clone(), cxw, top - sag(cxw) - CAB_HANG, cz));
    }
    // Fässer: eigene kleine Modelle, damit sie beim Treffen wegfliegen können
    for (const b of sec.barrels) {
      BARREL ??= barrelGeo();
      const m = new THREE.Mesh(BARREL, this.railMat);
      m.userData.shared = true;
      m.castShadow = true;
      m.position.set(b.x - ox, b.y - oy, b.z - oz);
      m.rotation.y = b.z * 1.7;
      m.visible = b.hit === 0;
      g.add(m);
      b.mesh = m;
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
    // Pistenschild: weißer Rand, navy Fläche, Schwierigkeits-Symbol links
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(2, 2, 508, 120, 18);
    ctx.fill();
    ctx.fillStyle = '#1B1446';
    ctx.beginPath();
    ctx.roundRect(10, 10, 492, 104, 12);
    ctx.fill();
    const diff = label.includes('XXL') || label.includes('BIG GAP') ? 'double' : kind === 'bigair' || kind === 'pipe' ? 'diamond' : kind === 'rollers' ? 'circle' : 'square';
    const cx = 66, cy = 62;
    ctx.fillStyle = diff === 'circle' ? '#22a54b' : diff === 'square' ? '#1f66e0' : '#0b0f1a';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    const dia = (x: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(x, cy - r);
      ctx.lineTo(x + r, cy);
      ctx.lineTo(x, cy + r);
      ctx.lineTo(x - r, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    if (diff === 'circle') {
      ctx.beginPath();
      ctx.arc(cx, cy, 30, 0, Math.PI * 2);
      ctx.fill();
    } else if (diff === 'square') ctx.fillRect(cx - 28, cy - 28, 56, 56);
    else if (diff === 'diamond') dia(cx, 36);
    else {
      dia(cx - 18, 26);
      dia(cx + 18, 26);
    }
    let fs = 52;
    ctx.font = `400 ${fs}px 'Lilita One', system-ui, sans-serif`;
    while (ctx.measureText(label).width > 370 && fs > 24) {
      fs -= 2;
      ctx.font = `400 ${fs}px 'Lilita One', system-ui, sans-serif`;
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, 118, 64);
    tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.signTex.set(label, tex);
    return tex;
  }

  /** Nach dem Laden der Schrift die Schilder neu zeichnen. */
  refreshSigns() {
    drawBanner();
    drawFinish();
    drawFinal();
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
    const tint = new THREE.Color();
    let n = 0;
    const add = (x: number, z: number, scale: number, rot: number) => {
      if (n >= 3200) return;
      p.set(x, this.course.groundBase(x, z) - 0.2, z);
      q.setFromAxisAngle(up, rot);
      // etwas schlanker oder breiter, heller oder dunkler: kein Baum gleicht dem anderen
      const h1 = hash2(Math.round(x * 10), Math.round(z * 10)), h2 = hash2(Math.round(z * 7), Math.round(x * 3));
      sc.set(scale * (0.85 + h1 * 0.3), scale * (0.9 + h2 * 0.35), scale * (0.85 + h1 * 0.3));
      m.compose(p, q, sc);
      this.trees.setMatrixAt(n, m);
      const v = 0.78 + h2 * 0.32;
      this.trees.setColorAt(n++, tint.setRGB(v * (0.94 + h1 * 0.08), v, v * (0.96 + h1 * 0.1)));
    };
    const kp = this.keep;
    for (const sec of this.course.sections) {
      // nur sichtbare Stücke (bei einem gehaltenen Replay-Stück liegt viel Strecke dazwischen)
      if (sec.reach < this.visLo && !(kp && sec.reach >= kp[0] && sec.s0 <= kp[1])) continue;
      for (const t of sec.trees) add(t.x, t.z, t.scale, t.rot);
    }
    // Wald am Hang hinter dem Start
    for (let s = -HUB_TREES_FROM; s < -76; s += 4.5) {
      for (let u = -46; u < 46; u += 7) {
        const h = hash2(Math.round(u), Math.round(s));
        if (h < 0.45) continue;
        add(u + (hash2(Math.round(s), Math.round(u)) - 0.5) * 5, s, 0.8 + h * 0.7, h * 6);
      }
    }
    // Start-Bereich
    for (let s = -HUB_TREES_FROM; s < 60; s += 5) {
      for (const side of [-1, 1]) {
        const u = side * (HALF_W + 6 + hash2(s | 0, side + 5) * 36);
        if (Math.abs(u - LIFT_U) < 6 || (s < -20 && s > -48 && Math.abs(u - LIFT_U) < 12)) continue;
        add(this.course.cx(s) + u, s, 0.8 + hash2(s | 0, side) * 0.8, s);
      }
    }
    this.trees.count = n;
    this.trees.instanceMatrix.needsUpdate = true;
    if (this.trees.instanceColor) this.trees.instanceColor.needsUpdate = true;
  }

  // ---------------------------------------------------------------- Start-Bereich

  private buildHub(): THREE.Group {
    const c = this.course;
    const g = new THREE.Group();
    const parts: THREE.BufferGeometry[] = [];
    const gy = (x: number, z: number) => c.groundBase(x, z);
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, ry = 0, rz = 0) =>
      parts.push(paint(place(new THREE.BoxGeometry(w, h, d), x, y, z, 0, ry, rz), hex));

    // Starttor mit Banner
    const z0 = 2;
    for (const x of [-7.6, 7.6]) {
      const y = gy(x, z0);
      box(1.5, 0.5, 1.5, x, y + 0.1, z0, 0x0c1830);
      box(0.9, 6.7, 0.9, x, y + 3.35, z0, NAVY);
      box(0.96, 0.32, 0.96, x, y + 1.3, z0, ORANGE);
      box(0.96, 0.32, 0.96, x, y + 2.0, z0, ORANGE);
      box(1.15, 0.3, 1.15, x, y + 6.8, z0, ORANGE);
      parts.push(paint(place(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 5), x, y + 8, z0), 0xdfe6ee));
      parts.push(paint(place(new THREE.CylinderGeometry(0.62, 0.62, 0.05, 3), x + 0.55 * Math.sign(-x), y + 8.6, z0, Math.PI / 2, 0, Math.PI / 2, [1, 1, 0.8]), ORANGE));
    }
    const banner = new THREE.Mesh(new THREE.BoxGeometry(15.6, 1.95, 0.4), [bannerSide, bannerSide, bannerSide, bannerSide, bannerMat, bannerMat]);
    banner.position.set(0, gy(0, z0) + 5.75, z0);
    banner.castShadow = true;
    g.add(banner);

    // Beachflags neben dem Tor
    const flagCols = [ORANGE, 0xd6eeff, NAVY];
    [-19, -22, -25, 19, 22, 25].forEach((x, i) => {
      const z = z0 - 3 - (i % 3) * 2.5, y = gy(x, z);
      parts.push(paint(place(new THREE.CylinderGeometry(0.05, 0.06, 4, 5), x, y + 2, z), 0xdfe6ee));
      box(0.06, 2.6, 0.8, x, y + 2.55, z + 0.42, flagCols[i % 3], 0, 0.04);
    });

    // Pro-Shop-Hütte links
    const hx = -16, hz = -26, hy = gy(hx, hz);
    box(8.4, 0.4, 6.4, hx, hy + 0.1, hz, 0x5b3a26);
    box(8, 4, 6, hx, hy + 2.2, hz, 0x8f5d3b);
    for (let i = 0; i < 4; i++) box(8.04, 0.08, 6.04, hx, hy + 0.9 + i * 0.9, hz, 0x7a4c2f);
    const roof = new THREE.CylinderGeometry(0.01, 5.3, 2.6, 4, 1);
    roof.rotateY(Math.PI / 4);
    parts.push(paint(place(roof, hx, hy + 5.5, hz, 0, 0, 0, [1.15, 1, 0.85]), 0xf4f8fc));
    box(8.9, 0.22, 6.9, hx, hy + 4.25, hz, NAVY);
    box(0.7, 1.8, 0.7, hx - 2.3, hy + 6.1, hz - 1, 0x6b7280);
    box(2, 2.7, 0.2, hx + 1.8, hy + 1.65, hz + 3.05, NAVY);
    box(2.6, 1.4, 0.18, hx - 1.8, hy + 2.5, hz + 3.05, 0xffd59a);
    box(3.2, 0.14, 1.2, hx - 1.8, hy + 3.45, hz + 3.55, ORANGE, 0, 0);
    box(3.4, 0.6, 0.16, hx - 1.8, hy + 3.75, hz + 3.12, NAVY);

    // Kisten-Stapel rechts in den Farben der Kisten
    const cx = 15, cz = -22, cy = gy(cx, cz);
    const crate = (x: number, y: number, z: number, sz: number, col: number, r: number) => {
      box(sz, sz, sz, x, y + sz / 2, z, col, r);
      box(sz * 1.03, sz * 0.16, sz * 1.03, x, y + sz * 0.62, z, NAVY, r);
      box(sz * 0.16, sz * 1.03, sz * 1.03, x, y + sz / 2, z, NAVY, r);
    };
    crate(cx, cy, cz, 2.2, 0x7cc4ff, 0.3);
    crate(cx + 2.7, cy, cz + 0.6, 1.8, ORANGE, -0.2);
    crate(cx + 1.1, cy + 2.2, cz + 0.2, 1.6, 0xf5b700, 0.6);

    // Pistenmarkierungen am Start
    for (let z = -64; z < 0; z += 8) {
      for (const x of [-22, 22]) {
        const y = gy(x, z);
        parts.push(paint(place(new THREE.CylinderGeometry(0.06, 0.07, 1.0, 5), x, y + 0.4, z), NAVY));
        parts.push(paint(place(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 5), x, y + 1.3, z), ORANGE));
      }
    }

    // Bergstation des Lifts mit Umlenkrad, Dach und Kabine
    const wheel = this.towerTop(-1, new THREE.Vector3());
    const sx = wheel.x, sz = wheel.z, sy = wheel.y - WHEEL_H;
    box(9, 5, 11, sx, sy - 2.1, sz, CONCRETE);
    box(9.2, 0.25, 11.2, sx, sy + 0.45, sz, 0x8d99a8);
    parts.push(paint(place(new THREE.CylinderGeometry(0.5, 0.65, WHEEL_H, 8), sx, sy + WHEEL_H / 2, sz), STEEL));
    parts.push(paint(place(new THREE.CylinderGeometry(LIFT_GAP + 0.12, LIFT_GAP + 0.12, 0.3, 20), sx, wheel.y - 0.05, sz), STEEL_D));
    parts.push(paint(place(new THREE.CylinderGeometry(LIFT_GAP - 0.3, LIFT_GAP - 0.3, 0.32, 20), sx, wheel.y - 0.05, sz), 0x56637a));
    box(1.9, 1.2, 1.9, sx, wheel.y + 1.0, sz, NAVY);
    for (const px of [-3, 3]) for (const pz of [-3.4, 3.4]) box(0.28, WHEEL_H + 2.3, 0.28, sx + px, sy + (WHEEL_H + 2.3) / 2, sz + pz, STEEL);
    box(6.8, 0.36, 7.6, sx, sy + WHEEL_H + 2.4, sz, ORANGE);
    box(7.0, 0.16, 7.8, sx, sy + WHEEL_H + 2.15, sz, NAVY);
    box(2.8, 2.6, 2.8, sx - 3.4, sy + 1.9, sz + 5.4, NAVY);
    box(2.9, 0.9, 2.2, sx - 3.4, sy + 2.3, sz + 5.4, 0xd6eeff);
    box(3.2, 0.3, 3.2, sx - 3.4, sy + 3.3, sz + 5.4, ORANGE);
    const t0 = this.towerTop(0, new THREE.Vector3());
    for (const side of [-1, 1]) {
      parts.push(beam(this.tmpA.set(sx + side * LIFT_GAP, wheel.y - 0.05, sz), this.tmpB.set(t0.x + side * LIFT_GAP, t0.y - 0.05, t0.z), 0.06, 0x252a35));
    }

    this.buildFinish(g, parts, box);

    const m = new THREE.Mesh(merge(parts), hubMat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return g;
  }

  /** Zieltor über die ganze Breite und eine karierte Linie im Schnee. */
  private buildFinish(g: THREE.Group, parts: THREE.BufferGeometry[], box: (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => void) {
    const c = this.course, s = c.finish, x0 = c.cx(s);
    const U = HALF_W + 1.5, TOP = 12.4;
    const yL = c.groundBase(x0 - U, s), yR = c.groundBase(x0 + U, s);
    const yTop = Math.max(yL, yR) + TOP;
    for (const [side, yb] of [[-1, yL], [1, yR]] as const) {
      const x = x0 + side * U, h = yTop - yb + 0.6;
      box(1.8, 0.5, 1.8, x, yb + 0.1, s, 0x0c1830);
      box(1.1, h, 1.1, x, yb + h / 2, s, NAVY);
      for (let k = 0; k < 4; k++) box(1.16, 0.34, 1.16, x, yb + 1.3 + k * 0.75, s, ORANGE);
      box(1.4, 0.4, 1.4, x, yTop + 0.8, s, ORANGE);
    }
    box(2 * U + 1.1, 0.7, 0.8, x0, yTop + 0.25, s, NAVY);
    const bw = 2 * U - 1.6;
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(bw, 2.6), new THREE.MeshBasicMaterial({ map: finishTex, side: THREE.DoubleSide }));
    ban.userData.ownMat = true;
    finishTex.repeat.set(Math.max(1, Math.round(bw / 17)), 1);
    ban.position.set(x0, yTop - 1.4, s - 0.05);
    ban.rotation.y = Math.PI;
    g.add(ban);
    // karierte Linie, folgt dem Gelände
    const n = 48, depth = 1.8;
    const geo = new THREE.PlaneGeometry(2 * HALF_W, depth, n, 2);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = x0 + pos.getX(i), z = s + pos.getZ(i);
      pos.setXYZ(i, x, c.groundBase(x, z) + 0.035, z);
    }
    geo.computeVertexNormals();
    lineTex.repeat.set((2 * HALF_W) / 3.6, 1);
    const line = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: lineTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    line.userData.ownMat = true;
    g.add(line);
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
const UP_Y = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);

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

/** sechszackiger Stern als Schneeflocke */
function flakeGeo(): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.17 : 0.44;
    if (i) sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false });
  g.translate(0, 0, -0.05);
  g.computeVertexNormals();
  return g;
}

const pineCache = new Map<string, THREE.BufferGeometry>();
function pineGeo(p: Palette = PALETTES[0]): THREE.BufferGeometry {
  const key = [p.trunk, ...p.cones, p.cap].join();
  const hit = pineCache.get(key);
  if (hit) return hit;
  const parts = [
    paint(place(new THREE.CylinderGeometry(0.2, 0.28, 1.4, 5), 0, 0.7, 0), p.trunk),
    paint(place(new THREE.ConeGeometry(1.9, 2.6, 7), 0, 2.3, 0), p.cones[0]),
    paint(place(new THREE.ConeGeometry(1.5, 2.2, 7), 0, 3.6, 0, 0, 0.4, 0), p.cones[1]),
    paint(place(new THREE.ConeGeometry(1.0, 1.8, 7), 0, 4.8, 0, 0, 0.9, 0), p.cones[2]),
    // Schnee auf den Ästen
    paint(place(new THREE.ConeGeometry(1.25, 0.7, 7), 0, 3.25, 0, 0, 0.2, 0), p.cap),
    paint(place(new THREE.ConeGeometry(0.85, 0.6, 7), 0, 4.45, 0, 0, 0.7, 0), p.cap),
    paint(place(new THREE.ConeGeometry(0.45, 0.55, 7), 0, 5.5, 0, 0, 1.1, 0), p.cap),
  ];
  const g = merge(parts);
  pineCache.set(key, g);
  return g;
}

const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex });
const bannerSide = new THREE.MeshLambertMaterial({ color: NAVY });
const hubMat = vcMat();
