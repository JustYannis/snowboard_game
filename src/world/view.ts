// Baut und verwaltet die sichtbare Welt rund um den Fahrer: Gelände-Stücke, Park-Elemente mit ihrer Verkleidung,
// Landschaft (props.ts), Startbereich, Lift und das Stadion. Was weit hinten liegt, wird wieder entfernt.
import * as THREE from 'three';
import { Course, Section, ModuleKind, LIFT_U, Prop } from './course';
import { Feature, Kicker, Pipe, SNOW } from './features';
import { Mood, WORLDS } from './mood';
import { PropField } from './props';
import { Geo, at, bar, box, C, join, lit, solid } from './models/kit';
import { bakeMat, worldMat, worldU } from './models/mat';
import { LIFT, ZONE_ACC, chair, kickerModel, pipeModel, railModel, signpost, station } from './models/park';
import * as HUB from './models/hub';
import { ROWS, U_WALL, endBowl, fan, fanFar, lightCone, seats, stands, truss, videoWall } from './models/stadium';

const CH = 40; // Länge eines Gelände-Stücks
const ROW = 2;
/** Sichtweite: auf schwachen Geräten etwas kürzer (der Nebel zieht mit, siehe fogK) */
const BEHIND = 70;
const LIT_HOUSES = new Set(['chaletA', 'chaletB', 'chaletC', 'shop', 'cabin', 'church']);

function hash2(a: number, b: number) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return ((h >>> 0) % 100000) / 100000;
}

const U_COLS = (() => {
  const out: number[] = [];
  for (let u = -128; u < -64; u += 8) out.push(u);
  for (let u = -64; u < -40; u += 4) out.push(u);
  for (let u = -40; u < 40; u += 2) out.push(u);
  for (let u = 40; u < 64; u += 4) out.push(u);
  for (let u = 64; u <= 128; u += 8) out.push(u);
  return out;
})();

// Sessellift rechts neben der Piste: Stützen alle 40 m, Bergstation am Start, Talstation vor dem Stadion
const LIFT_S0 = 6, LIFT_STEP = 40, STATION_S = -34, WHEEL_H = 4.6;
const CHAIRS = 72, CHAIR_SP = 16, CHAIR_SPEED = 2.6;

/**
 * Schnee-Shader: Glitzern in der Nähe, Pisten-Cord (Rillen der Pistenraupe) auf der präparierten Fläche und
 * kühle Schatten. aU = seitliche Lage (x) und Anteil präpariert (y).
 */
function snowify(mat: THREE.MeshLambertMaterial, cord: boolean) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${cord ? 'attribute vec2 aU;\nvarying vec2 vU;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  ${cord ? 'vU = aU;' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${cord ? 'varying vec2 vU;' : ''}`)
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
  {
    float dCam = distance(vWPos, cameraPosition);
    ${cord ? `float cordF = smoothstep(0.4, 0.6, vU.y) * (1.0 - smoothstep(8.0, 34.0, dCam));
    gl_FragColor.rgb *= 1.0 - vec3(0.085, 0.05, 0.012) * cordF * smoothstep(0.25, 0.85, abs(fract(vU.x * 2.2) - 0.5) * 2.0);` : ''}
    vec3 cell = floor(vWPos * 16.0);
    float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float tw = fract(h * 91.7 + dot(normalize(vWPos - cameraPosition), vec3(3.1, 1.7, 2.3)) * 3.0);
    gl_FragColor.rgb += vec3(0.6) * step(0.9965, h) * step(0.55, tw) * (1.0 - smoothstep(4.0, 18.0, dCam));
  }`
      );
  };
  mat.customProgramCacheKey = () => (cord ? 'snow-cord' : 'snow');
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

/** LED-Bande: läuft im Stadion rundum */
const ledCanvas = document.createElement('canvas');
ledCanvas.width = 1024;
ledCanvas.height = 48;
const ledTex = new THREE.CanvasTexture(ledCanvas);
ledTex.colorSpace = THREE.SRGBColorSpace;
ledTex.wrapS = THREE.RepeatWrapping;
ledTex.anisotropy = 4;
function drawLed() {
  const ctx = ledCanvas.getContext('2d')!;
  ctx.fillStyle = '#120c33';
  ctx.fillRect(0, 0, 1024, 48);
  ctx.font = "400 34px 'Lilita One', system-ui, sans-serif";
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ([['SHRED PARK', '#ffd21f', 130], ['GO BIG', '#ff4d9a', 350], ['SEND IT', '#4fe0ff', 545], ['STOMP IT', '#ffd21f', 745], ['LAST JUMP', '#ff4d9a', 935]] as const).forEach(([w, c, x]) => {
    ctx.fillStyle = c;
    ctx.fillText(w, x, 26);
  });
  ctx.fillStyle = '#ffffff';
  for (const x of [250, 446, 644, 840, 1022]) {
    ctx.beginPath();
    ctx.moveTo(x, 14); ctx.lineTo(x + 9, 24); ctx.lineTo(x, 34); ctx.lineTo(x - 9, 24);
    ctx.fill();
  }
  ledTex.needsUpdate = true;
}

/** Schrift am Stadion-Tor */
const gateCanvas = document.createElement('canvas');
gateCanvas.width = 1024;
gateCanvas.height = 128;
const gateTex = new THREE.CanvasTexture(gateCanvas);
gateTex.colorSpace = THREE.SRGBColorSpace;
function drawGate() {
  const ctx = gateCanvas.getContext('2d')!;
  ctx.fillStyle = '#1B1446';
  ctx.fillRect(0, 0, 1024, 128);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = "400 104px 'Lilita One', system-ui, sans-serif";
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#FF2E88';
  ctx.lineJoin = 'round';
  ctx.strokeText('THE FINALE', 512, 68);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('THE FINALE', 512, 68);
  gateTex.needsUpdate = true;
}

/** Videowand hinter dem Ziel: Punkte in Echtzeit */
const wallCanvas = document.createElement('canvas');
wallCanvas.width = 512;
wallCanvas.height = 288;
const wallTex = new THREE.CanvasTexture(wallCanvas);
wallTex.colorSpace = THREE.SRGBColorSpace;
function drawWall(score: number) {
  const ctx = wallCanvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 512, 288);
  g.addColorStop(0, '#FF2E88');
  g.addColorStop(1, '#5a2bd0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 288);
  ctx.fillStyle = 'rgba(27,20,70,.55)';
  ctx.beginPath();
  ctx.moveTo(0, 190); ctx.lineTo(512, 110); ctx.lineTo(512, 288); ctx.lineTo(0, 288);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = "400 46px 'Lilita One', system-ui, sans-serif";
  ctx.fillStyle = '#FFD21F';
  ctx.fillText('SHRED PARK', 256, 58);
  const s = Math.round(score).toLocaleString('en-US');
  ctx.font = `400 ${s.length > 6 ? 104 : 128}px 'Lilita One', system-ui, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(s, 256, 172);
  wallTex.needsUpdate = true;
}

// Ein Material je Bildfläche, einmal angelegt und nie verworfen: so übersetzt die Grafikkarte jedes nur ein Mal
// (vor dem Start, siehe warm), nicht mitten in der Fahrt.
const pic = (o: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial(o);
const MATS = {
  wall: pic({ map: wallTex, fog: false }),
  gate: pic({ map: gateTex }),
  led: pic({ map: ledTex, side: THREE.DoubleSide }),
  finish: pic({ map: finishTex, side: THREE.DoubleSide }),
  line: pic({ map: lineTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
  banner: pic({ map: bannerTex }),
  // additiv ohne Tiefe: die Reihenfolge der Seiten ist egal, also ein Durchgang statt zwei
  cone: pic({ color: 0xcfe0ff, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, forceSinglePass: true }),
};
/** Muster für die Schilder (jedes Schild hat sein eigenes Bild, aber denselben Shader) */
const SIGN0 = pic({ map: bannerTex, transparent: true });


export class WorldView {
  group = new THREE.Group();
  private chunks = new Map<number, THREE.Mesh>();
  private feats = new Map<Feature, THREE.Mesh>();
  private secObjs = new Map<number, THREE.Group>();
  private terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private featMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  private field: PropField;
  private signTex = new Map<string, { tex: THREE.CanvasTexture; cv: HTMLCanvasElement; kind: ModuleKind }>();
  private hub: THREE.Group;
  private arena: THREE.Group | null = null;
  /** Bauschritte des Stadions: einer pro Bild */
  private jobs: (() => void)[] = [];
  /** Teile außerhalb des Bildes: erst nach dem Laden, eines pro Bild */
  private lazy: (() => void)[] = [];
  private crowd: { im: THREE.InstancedMesh; s: number; n: number; geo: [THREE.BufferGeometry, THREE.BufferGeometry] }[] = [];
  private cones: THREE.InstancedMesh | null = null;
  private lamps: Prop[] = [];
  private chairs: THREE.InstancedMesh;
  private flakes: THREE.InstancedMesh;
  /** Kameraposition (Referenz), damit Flocken direkt vor der Linse verschwinden */
  cam: THREE.Vector3 | null = null;
  private tmpS = new THREE.Vector3();
  private liftT = 0;
  private liftN = 0;
  private tops = new Map<number, THREE.Vector3>();
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpP = new THREE.Vector3();
  private tmpD = new THREE.Vector3();
  private lite: boolean;
  private ahead = 340;
  /** Faktor für die Nebel-Entfernungen, passend zur Sichtweite */
  fogK = 1;
  private wallShown = 0;
  private wallT = 0;

  constructor(public course: Course, scene: THREE.Scene, lite: boolean) {
    this.lite = lite;
    this.field = new PropField(lite);
    if (lite) this.setDetail(1);
    scene.add(this.group);
    snowify(this.terrainMat, true);
    snowify(this.featMat, false);
    this.group.add(this.field.group);
    this.chairs = new THREE.InstancedMesh(chair(), worldMat, CHAIRS);
    this.chairs.count = 0;
    this.chairs.frustumCulled = false;
    this.group.add(this.chairs);
    this.flakes = new THREE.InstancedMesh(flakeGeo(), new THREE.MeshLambertMaterial({ color: 0x4fc3ff, emissive: 0x1f7bf0, emissiveIntensity: 0.75 }), 900);
    this.flakes.count = 0;
    this.flakes.frustumCulled = false;
    this.group.add(this.flakes);
    this.setupLift();
    this.hub = this.buildHub();
    this.group.add(this.hub);
  }

  /** Detailstufe 2 = alles, 1 = Handy, 0 = schwaches Gerät, -1 = zusätzlich ohne Schatten der Landschaft */
  setDetail(q: number) {
    this.field.shadows(q >= 0);
    if (q < 0) return;
    this.field.near = [26, 40, 60][q];
    this.ahead = [190, 240, 340][q];
    this.fogK = this.ahead / 340;
    this.field.thin = q < 1;
    if (this.cones) this.cones.visible = q > 0 && !this.lite;
    for (const b of this.crowd) b.im.count = q ? b.n : Math.ceil(b.n * 0.6);
  }

  /** Flocken in Sichtweite drehen und wippen lassen; eingesammelte verschwinden. */
  private updateFlakes(sCam: number) {
    const t = this.liftT;
    let n = 0;
    const cap = 900;
    for (const sec of this.course.sections) {
      if (sec.reach < sCam - 30 || sec.s0 > sCam + 240) continue;
      for (const f of sec.flakes) {
        if (f.got || f.z < sCam - 30 || f.z > sCam + 240 || n >= cap) continue;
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

  /** Welt eines Laufs: Baumart */
  setWorld(i: number) {
    const w = WORLDS[i];
    this.field.setTrees({ cones: w.cones, cap: w.cap, trunk: w.trunk });
  }

  setMood(m: Mood) {
    this.terrainMat.color.copy(m.snow);
    this.featMat.color.copy(m.snow);
    worldU.uGlow.value = m.glow;
  }

  /** Punktestand auf der Videowand (höchstens alle 0,25 s neu gezeichnet) */
  score(v: number, cheer: number, dt: number) {
    worldU.uCheer.value += (cheer - worldU.uCheer.value) * Math.min(1, dt * 3);
    this.wallT -= dt;
    if (!this.arena || this.wallT > 0 || v === this.wallShown) return;
    this.wallT = 0.25;
    this.wallShown = v;
    drawWall(v);
  }

  /** Neuer Lauf: alles verwerfen. */
  reset(course: Course) {
    // gleiche Strecke noch einmal (Ride again): Stadion und Gelände-Farben bleiben stehen
    const same = course.seed === this.course.seed && course.finish === this.course.finish;
    this.course = course;
    for (const m of this.chunks.values()) this.disposeMesh(m);
    for (const m of this.feats.values()) this.disposeMesh(m);
    for (const g of this.secObjs.values()) this.disposeGroup(g);
    this.chunks.clear();
    this.feats.clear();
    this.secObjs.clear();
    this.tops.clear();
    this.lazy.length = 0;
    this.field.clear();
    this.work = null;
    if (!same) {
      this.jobs.length = 0;
      if (this.arena) this.disposeGroup(this.arena);
      this.arena = this.cones = null;
      this.crowd = [];
    }
    this.group.remove(this.hub);
    this.disposeGroup(this.hub);
    this.setupLift();
    this.hub = this.buildHub();
    this.group.add(this.hub);
  }

  /** budget: wie viele teure Bauteile in diesem Bild maximal entstehen dürfen. dt bewegt den Lift. */
  update(s: number, budget = 2, dt = 0) {
    const c = this.course, AHEAD = this.ahead;
    this.liftT += dt;
    worldU.uTime.value += dt;
    ledTex.offset.x = (this.liftT * 0.035) % 1;
    this.updateChairs(s);
    this.updateFlakes(s);
    c.ensure(s + AHEAD + 90);
    const gone = c.prune(s - BEHIND - 40);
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

    // beim Laden (großes Budget) nur, was der erste Blick braucht; der Rest entsteht in den Bildern danach
    const far = budget > 3 ? Math.min(AHEAD, 130) : AHEAD;
    // Gelände-Stücke: nächste zuerst
    const k0 = Math.floor((s - BEHIND) / CH), k1 = Math.floor((s + far) / CH), kEnd = Math.floor((s + AHEAD) / CH);
    for (const [k, m] of this.chunks) {
      if (k < k0 - 1 || k > kEnd + 1) {
        this.disposeMesh(m);
        this.chunks.delete(k);
      }
    }
    // Zeitgrenze pro Bild (beim Laden ohne): schwache Geräte bauen lieber über mehr Bilder verteilt
    const t0 = performance.now(), lim = budget > 3 ? 1e9 : (this.lite ? 2 : 3.5) * (this.idle ? 2.5 : 1);
    const spend = () => {
      budget = performance.now() - t0 > lim ? 0 : budget - 1;
    };
    const want: number[] = [];
    for (let k = k0; k <= k1; k++) if (!this.chunks.has(k)) want.push(k);
    want.sort((a, b) => Math.abs(a * CH - s) - Math.abs(b * CH - s));
    for (const k of want) {
      if (budget <= 0) break;
      const m = this.buildChunk(k);
      this.chunks.set(k, m);
      this.group.add(m);
      spend();
    }

    // Elemente, Verkleidung, Rails, Schilder
    for (const sec of c.sections) {
      if (sec.s0 > s + far) break;
      for (const f of sec.features) {
        if (this.feats.has(f) || f.s0 > s + far || budget <= 0) continue;
        const m = this.buildFeature(f);
        this.feats.set(f, m);
        this.group.add(m);
        spend();
      }
      while (budget > 0 && !this.secObjs.has(sec.id)) {
        // Stück für Stück über mehrere Bilder, damit es nie hakt
        if (this.work?.id !== sec.id) this.work = { id: sec.id, it: this.buildSectionObjs(sec) };
        const r = this.work.it.next();
        spend();
        if (!r.done) continue;
        this.work = null;
        this.secObjs.set(sec.id, r.value);
        this.group.add(r.value);
      }
    }
    let bake = this.field.update(s, far - 10);
    while (bake && budget > 0) {
      this.field.step(c);
      spend();
      bake = this.field.update(s, far - 10);
    }
    for (const b of this.crowd) {
      const d = b.s - s;
      b.im.geometry = b.geo[d > (this.lite ? 45 : 85) ? 1 : 0];
      b.im.visible = d < 250;
    }
    if (!this.arena && s + AHEAD > c.stadium - 10) this.planArena();
    // vorgebaut, aber noch weit weg: nicht zeichnen
    if (this.arena) this.arena.visible = s + AHEAD > c.stadium - 30;
    if (budget > 0) {
      // Stadion-Teile im Menü mit kleinen Pausen, während der Fahrt nur, wenn sie noch fehlen
      const j = !this.idle || (this.warmT -= dt || 1 / 60) <= 0 ? this.jobs.shift() : undefined;
      if (j) {
        this.warmT = 0.03;
        j();
        // Stadion fertig: im Menü einmal vorab zur Grafikkarte schicken
        if (!this.jobs.length) this.epoch++;
      } else if (this.jobs.length) {
        /* gleich weiter */
      } else if ((this.idle || dt > 0) && (this.warmT -= dt || 1 / 60) <= 0) {
        this.warmT = this.idle ? 0.03 : 0.2;
        const l = this.lazy.shift();
        if (l) l();
        else if (!this.field.prewarm() && !this.arena && this.idle) this.planArena();
      }
    }
  }
  private warmT = 0.5;
  /** zählt hoch, wenn etwas Neues vorgewärmt werden kann (game.ts, warmDraw) */
  epoch = 1;
  private work: { id: number; it: Generator<void, THREE.Group> } | null = null;
  /** Menü oder Warten am Start: Zeit zum Vorbauen, bevor gefahren wird */
  idle = false;

  /**
   * Winzige Muster aller Materialien, die erst später auf der Strecke vorkommen. Einmal gezeichnet (game.ts, warmDraw),
   * sind alle Shader und Bilder auf der Grafikkarte, bevor die Fahrt losgeht.
   */
  warmKit(): THREE.Group {
    const g = new THREE.Group(), flat = (a: Record<string, number>) => {
      const q = new THREE.BufferGeometry();
      for (const [k, n] of Object.entries(a)) q.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(n * 3), n));
      return q;
    };
    const vc = flat({ position: 3, normal: 3, color: 3, fx: 2 }), uv = flat({ position: 3, normal: 3, uv: 2 }), bk = flat({ position: 3, normal: 3, cg: 4, anw: 4 });
    const add = (m: THREE.Mesh, rs = false, cs = false) => {
      m.receiveShadow = rs;
      m.castShadow = cs;
      m.frustumCulled = false;
      g.add(m);
    };
    for (const m of [this.terrainMat, this.featMat]) add(new THREE.Mesh(vc, m), true, true);
    for (const rs of [true, false]) add(new THREE.Mesh(vc, worldMat), rs, rs);
    add(new THREE.Mesh(bk, bakeMat), true, true);
    for (const m of Object.values(MATS)) if (m !== MATS.cone) add(new THREE.Mesh(uv, m));
    add(new THREE.Mesh(uv, SIGN0));
    for (const s of this.course.sections) for (const q of s.signs) this.signMat(q.label, q.kind);
    for (const m of this.signMats.values()) add(new THREE.Mesh(uv, m));
    const inst = (geo: THREE.BufferGeometry, m: THREE.Material, col: boolean) => {
      const im = new THREE.InstancedMesh(geo, m, 1);
      if (col) im.setColorAt(0, new THREE.Color(1, 1, 1));
      add(im);
    };
    inst(vc, worldMat, true);
    inst(vc, worldMat, false);
    if (!this.lite) inst(uv, MATS.cone, false);
    return g;
  }

  /** Ist um s herum schon alles gebaut? (für Ladebildschirm) */
  ready(s: number) {
    const k0 = Math.floor((s - BEHIND) / CH), k1 = Math.floor((s + 110) / CH);
    for (let k = k0; k <= k1; k++) if (!this.chunks.has(k)) return false;
    for (const sec of this.course.sections) {
      if (sec.s0 > s + 110) break;
      if (!this.secObjs.has(sec.id)) return false;
      for (const f of sec.features) if (f.s0 < s + 110 && !this.feats.has(f)) return false;
    }
    return (!this.jobs.length || !this.arena?.visible) && this.field.ready(s, 110);
  }

  private disposeMesh(m: THREE.Mesh) {
    this.group.remove(m);
    m.geometry.dispose();
  }

  private disposeGroup(g: THREE.Group) {
    this.group.remove(g);
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (o.userData.ownMat) (o.material as THREE.Material).dispose();
        if (o instanceof THREE.InstancedMesh) o.dispose();
      }
    });
  }

  private static mesh(parts: Geo[], shadow = true) {
    const m = new THREE.Mesh(join(parts), worldMat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    return m;
  }

  // ---------------------------------------------------------------- Gelände

  private buildChunk(k: number): THREE.Mesh {
    const c = this.course;
    const s0 = k * CH, rows = CH / ROW;
    const ox = c.cx(s0), oy = c.baseY(s0), oz = s0;
    const nu = U_COLS.length;
    const P = new Float32Array((rows + 1) * nu * 3), U = new Float32Array((rows + 1) * nu), Gd = new Float32Array((rows + 1) * nu);
    for (let j = 0; j <= rows; j++) {
      const gj = k * rows + j;
      for (let i = 0; i < nu; i++) {
        const edge = i === 0 || i === nu - 1, wide = Math.abs(U_COLS[i]) > 40;
        const ju = edge ? 0 : (hash2(i, gj) - 0.5) * (wide ? 2.6 : 1.1);
        const js = (hash2(i + 999, gj) - 0.5) * 1.1;
        const s = s0 + j * ROW + js, u = U_COLS[i] + ju;
        const x = c.cx(s) + u, o = (j * nu + i) * 3;
        // neben der Piste weiche Wechten statt glatter Fläche
        const ln = c.lane(s), soft = Math.max(0, Math.min(1, (Math.abs(u) - ln - 3) / 10)) * (1 - c.zones(s).stadium);
        P[o] = x - ox;
        P[o + 1] = c.groundBase(x, s) - oy + (soft > 0 ? soft * (hash2(i + 31, gj) - 0.5) * 0.9 : 0);
        P[o + 2] = s - oz;
        U[j * nu + i] = u;
        Gd[j * nu + i] = Math.abs(u) < ln ? 1 : 0;
      }
    }
    const tris = rows * (nu - 1) * 2;
    const pos = new Float32Array(tris * 9), col = new Float32Array(tris * 9), uat = new Float32Array(tris * 6);
    const tmp = new THREE.Color();
    // Laternen, Marktstände und Türen werfen warmes Licht auf den Schnee: in die Eckpunkte gebacken, kostet nichts
    const lamps: [number, number, number, number][] = [];
    for (const sec of c.sections) {
      if (sec.s1 < s0 - 12 || sec.s0 > s0 + CH + 12) continue;
      for (const q of sec.props) {
        // im hellen Wald brennt kein Licht
        if (c.zones(q.z).forest > 0.5) continue;
        if (q.m === 'lantern') lamps.push([q.x, q.z, 8.5, 1]);
        else if (q.m.startsWith('stall')) lamps.push([q.x + Math.sin(q.rot) * 2.4, q.z + Math.cos(q.rot) * 2.4, 7, 1.1]);
        else if (LIT_HOUSES.has(q.m) && Math.abs(q.x - c.cx(q.z)) < 60) lamps.push([q.x + Math.sin(q.rot) * 7, q.z + Math.cos(q.rot) * 7, 8, 0.7]);
      }
    }
    let t = 0;
    const put = (a: number, b: number, cc: number, h: number, s: number) => {
      const ids = [a, b, cc];
      let au = 0;
      for (let q = 0; q < 3; q++) {
        const id = ids[q];
        uat[t * 6 + q * 2] = U[id];
        uat[t * 6 + q * 2 + 1] = Gd[id];
        au += Math.abs(U[id]) / 3;
        for (let w = 0; w < 3; w++) pos[t * 9 + q * 3 + w] = P[id * 3 + w];
      }
      const out = au - c.lane(s);
      tmp.setHex(out < 0 ? SNOW : out < 4 ? 0xe9f0fd : out < 22 ? 0xf1f6ff : 0xe6eefc);
      const v = (h - 0.5) * (out < 0 ? 0.03 : 0.06);
      tmp.r += v; tmp.g += v * 0.9; tmp.b += v * 0.4;
      if (lamps.length) {
        const x = (P[a * 3] + P[b * 3] + P[cc * 3]) / 3 + ox, z = (P[a * 3 + 2] + P[b * 3 + 2] + P[cc * 3 + 2]) / 3 + oz;
        let w = 0;
        for (const l of lamps) {
          const d = Math.hypot(x - l[0], z - l[1]) / l[2];
          if (d < 1) w += (1 - d) * (1 - d) * l[3];
        }
        w = Math.min(w, 1.1);
        tmp.r *= 1 + w * 1.5; tmp.g *= 1 + w * 0.75; tmp.b *= 1 + w * 0.05;
      }
      for (let q = 0; q < 3; q++) tmp.toArray(col, t * 9 + q * 3);
      t++;
    };
    for (let j = 0; j < rows; j++) for (let i = 0; i < nu - 1; i++) {
      const a = j * nu + i, b = a + 1, d = a + nu, e = d + 1, h = hash2(i * 7 + 3, k * rows + j), s = s0 + j * ROW;
      if (h < 0.5) {
        put(a, d, b, hash2(i, j + 51), s);
        put(b, d, e, hash2(i + 5, j + 77), s);
      } else {
        put(a, d, e, hash2(i, j + 51), s);
        put(a, e, b, hash2(i + 5, j + 77), s);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aU', new THREE.BufferAttribute(uat, 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.terrainMat);
    m.position.set(ox, oy, oz);
    m.receiveShadow = true;
    return m;
  }

  // ---------------------------------------------------------------- Lift

  /** Stützen als Instanzen, dazu Bäume und Felsen rund um den Start */
  private setupLift() {
    const c = this.course, ex: Prop[] = (this.field.extra = []);
    const put = (m: string, x: number, s: number, rot = 0, k = 1, dy = 0) => ex.push({ m, x, y: c.groundBase(x, s) + dy, z: s, rot, sx: k, sy: k, sz: k, tint: 1 });
    this.liftN = Math.floor((c.stadium - 44 - LIFT_S0) / LIFT_STEP);
    for (let k = 0; k <= this.liftN; k++) {
      const s = LIFT_S0 + k * LIFT_STEP;
      put('pylon', c.cx(s) + LIFT_U, s, Math.atan2(c.cx(s + 20) - c.cx(s - 20), 40));
    }
    // Stadion: Flutlicht und Fahnen
    const S = c.stadium, E = c.finish + 52;
    const stad = (m: string, u: number, s: number, rot: number, dy: number) => ex.push({ m, x: c.cx(s) + u, y: c.baseY(s) + dy, z: s, rot, sx: 1, sy: 1, sz: 1, tint: 1 });
    this.lamps = [];
    for (let i = 0; i < 5; i++) for (const side of [-1, 1]) {
      stad('flood', side * 66, S + 22 + (i * (E - S - 30)) / 4, side > 0 ? 0 : Math.PI, 0.5);
      this.lamps.push(ex[ex.length - 1]);
    }
    for (let s = S + 10, i = 0; s < E; s += 17, i++) for (const side of [-1, 1]) stad(i % 2 ? 'flagP' : 'flagC', side * 62.6, s, 0.4 + side * 0.3, 9.6);
    // Start: lockerer Baumbestand, Felsen am Grat
    for (let s = -108; s < -73; s += 5) for (let u = -78; u < 80; u += 7) {
      const h = hash2(Math.round(u), Math.round(s)), q = hash2(Math.round(s) + 3, Math.round(u));
      // zwei Baumgruppen, dazwischen frei: dort sieht man den Gipfel dahinter
      const dens = 0.12 + 0.62 * Math.abs(Math.sin(u * 0.055 + 0.6));
      if (h > dens) continue;
      const m = q < 0.1 ? 'rockM' : q < 0.18 ? 'spire' : q < 0.5 ? 'spruceA' : q < 0.72 ? 'spruceB' : q < 0.92 ? 'spruceC' : 'sapling';
      put(m, u + (q - 0.5) * 5, s, q * 40, m === 'spire' ? 0.7 : 0.75 + q * 0.6, -0.25);
    }
    for (let s = -70; s < 44; s += 6) for (const side of [-1, 1]) {
      const h = hash2(s | 0, side + 5), u = side * (38 + h * 34);
      if (Math.abs(u - LIFT_U) < 9 && s < -14) continue;
      if (Math.abs(u - LIFT_U) < 5) continue;
      const q = hash2((s | 0) + 7, side);
      put(q < 0.36 ? 'spruceC' : q < 0.6 ? 'sapling' : q < 0.8 ? 'rockM' : 'rockS', c.cx(s) + u, s, h * 20, 0.8 + q * 0.6, -0.2);
    }
    for (const [u, s, m, k] of [[-74, -22, 'spire', 1.5], [-88, 18, 'cliff', 1.9], [94, 26, 'spire', 1.8], [84, -70, 'cliff', 1.7], [-66, 34, 'cliff', 1.2]] as const) put(m, c.cx(s) + u, s, u, k, -1);
    for (let s = -4; s < 36; s += 16) for (const side of [-1, 1]) put('pole', c.cx(s) + side * (c.lane(s) + 1.4), s);
  }

  /** Oberer Seilpunkt der Stütze k (k = -1: Bergstation, k = liftN + 1: Talstation). */
  private towerTop(k: number, out: THREE.Vector3) {
    let v = this.tops.get(k);
    if (!v) {
      const c = this.course;
      if (k < 0) v = new THREE.Vector3(LIFT_U, c.groundBase(LIFT_U, STATION_S) + WHEEL_H + 0.45, STATION_S);
      else {
        const end = k > this.liftN, s = end ? c.stadium - 26 : LIFT_S0 + k * LIFT_STEP, x = c.cx(s) + LIFT_U;
        v = new THREE.Vector3(x, c.groundBase(x, s) + (end ? WHEEL_H + 0.45 : LIFT.H), s);
      }
      this.tops.set(k, v);
    }
    return out.copy(v);
  }

  /** Sessel gleichmäßig auf beiden Seilen verteilen; außen bergauf, innen bergab. */
  private updateChairs(sCam: number) {
    const m = this.tmpM, q = this.tmpQ, p = this.tmpP, d = this.tmpD;
    const sMin = Math.max(STATION_S + 0.5, sCam - 40), sMax = Math.min(this.course.stadium - 27, sCam + this.ahead * 0.7);
    let n = 0;
    for (const dir of [-1, 1]) {
      const side = dir < 0 ? 1 : -1;
      const phase = ((((this.liftT * CHAIR_SPEED * dir) % CHAIR_SP) + CHAIR_SP) % CHAIR_SP) + (dir < 0 ? CHAIR_SP / 2 : 0);
      const i0 = Math.ceil((sMin - phase) / CHAIR_SP), i1 = Math.floor((sMax - phase) / CHAIR_SP);
      for (let i = i0; i <= i1 && n < CHAIRS; i++) {
        const s = i * CHAIR_SP + phase;
        const k = s < LIFT_S0 ? -1 : Math.min(this.liftN, Math.floor((s - LIFT_S0) / LIFT_STEP));
        const a = this.towerTop(k, p), b = this.towerTop(k + 1, d);
        const f = (s - a.z) / (b.z - a.z);
        d.sub(a);
        p.addScaledVector(d, f);
        // Seil hängt zwischen den Stützen etwas durch
        p.y -= 0.06 + 2.2 * f * (1 - f);
        p.x += side * LIFT.gap;
        q.setFromAxisAngle(UP_Y, Math.atan2(d.x, d.z) + (dir > 0 ? Math.PI : 0));
        m.compose(p, q, ONE);
        this.chairs.setMatrixAt(n++, m);
      }
    }
    this.chairs.count = n;
    this.chairs.instanceMatrix.needsUpdate = true;
  }

  /** alle Seile des Lifts als ein Mesh */
  private ropes(): Geo[] {
    const p: Geo[] = [], a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let k = -1; k <= this.liftN; k++) {
      this.towerTop(k, a);
      this.towerTop(k + 1, b);
      for (const s of [-1, 1]) {
        const at3 = (f: number): [number, number, number] => [a.x + (b.x - a.x) * f + s * LIFT.gap, a.y + (b.y - a.y) * f - 2.2 * f * (1 - f), a.z + (b.z - a.z) * f];
        for (let i = 0; i < 4; i++) p.push(bar(at3(i / 4), at3((i + 1) / 4), 0.06, C.iron, 3));
      }
    }
    return p;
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
        P[o + 1] = c.groundBase(x, s) + (f.hm ? f.hm(row[i], s) : f.h(row[i], s)) - oy;
        P[o + 2] = s - oz;
      }
    }
    const tris = (nu - 1) * (ns - 1) * 2;
    const pos = new Float32Array(tris * 9);
    const col = new Float32Array(tris * 9);
    const tmp = new THREE.Color();
    let t = 0;
    const put = (ids: number[], hex: number, shade: number) => {
      for (let q = 0; q < 3; q++) for (let w = 0; w < 3; w++) pos[t * 9 + q * 3 + w] = P[ids[q] * 3 + w];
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

  // ---------------------------------------------------------------- Rails, Verkleidung, Schilder

  private *buildSectionObjs(sec: Section): Generator<void, THREE.Group> {
    const c = this.course, g = new THREE.Group();
    const ox = c.cx(sec.s0), oy = c.baseY(sec.s0), oz = sec.s0;
    g.position.set(ox, oy, oz);
    const parts: Geo[] = [];
    const cx = (s: number) => c.cx(s), gr = (x: number, z: number) => c.groundBase(x, z);
    for (let i = 0; i < sec.rails.length; i++) {
      parts.push(...railModel(sec.rails[i], gr, sec.id + i, ox, oy, oz));
      if (i % 2) yield;
    }
    for (const f of sec.features) {
      yield;
      if (f.kind === 'kicker') parts.push(...yield* kickerModel(f as Kicker, cx, gr, ox, oy, oz, c.slopeOver(f.s0 + 4, f.s1 - 2)));
      else if (f.kind === 'pipe') parts.push(...pipeModel(f as Pipe, cx, gr, ox, oy, oz));
    }
    for (const sg of sec.signs) {
      const y = gr(sg.x, sg.z) - oy, x = sg.x - ox, z = sg.z - oz, stad = c.zoneAt(sg.z) === 'stadium', [a1] = ZONE_ACC[c.zoneAt(sg.z)];
      for (const s of [-1, 1]) parts.push(box(0.22, 4.7, 0.22, x + s * 1.9, y - 0.5, z + 0.1, stad ? C.navyL : C.wood, 0.03));
      parts.push(box(4.9, 1.5, 0.16, x, y + 2.72, z + 0.06, stad ? C.navy : C.woodD, 0.03), box(5.1, 0.14, 0.3, x, y + 4.2, z + 0.04, a1, 0.03));
      if (stad) parts.push(lit(new THREE.BoxGeometry(4.9, 0.08, 0.06).translate(x, y + 2.7, z - 0.05), a1, 2));
      const board = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.115), this.signMat(sg.label, sg.kind));
      board.position.set(x, y + 3.47, z - 0.045);
      board.rotation.y = Math.PI;
      g.add(board);
    }
    // Zonen-Tore: Wimpelketten über der Piste
    for (const sp of c.spans) if (sp.s0 > 0 && sp.zone !== 'stadium' && sp.s0 >= sec.s0 && sp.s0 < sec.s1) g.add(WorldView.mesh(this.bunting(sp.s0, sp.zone === 'village', ox, oy, oz), false));
    yield;
    if (parts.length) g.add(WorldView.mesh(parts));
    return g;
  }

  /** Lichter- oder Wimpelkette quer über die Piste zwischen zwei Masten */
  private bunting(s: number, night: boolean, ox: number, oy: number, oz: number): Geo[] {
    const c = this.course, p: Geo[] = [], w = c.lane(s) + 2.5, cols = night ? [C.glassHot, C.yellow, C.pink, C.cyan] : [C.pink, C.yellow, C.cyan, C.white];
    for (let row = 0; row < 1; row++) {
      const ss = s + row * 5, x0 = c.cx(ss), yl = c.groundBase(x0 - w, ss), yr = c.groundBase(x0 + w, ss), H = 15;
      for (const [x, y] of [[x0 - w, yl], [x0 + w, yr]] as const) {
        p.push(solid(new THREE.CylinderGeometry(0.13, 0.24, H + 2, 7).translate(x - ox, y + H / 2 - 1 - oy, ss - oz), night ? C.iron : C.wood));
        p.push(lit(new THREE.IcosahedronGeometry(0.34, 0).translate(x - ox, y + H + 0.2 - oy, ss - oz), night ? C.glassHot : C.yellow, night ? 1.6 : 0.4));
      }
      const n = 28, P = (t: number): [number, number, number] => [x0 - w + 2 * w * t - ox, yl + (yr - yl) * t + H - 4.6 * 4 * t * (1 - t) * 0.75 - oy, ss - oz];
      for (let i = 0; i < n; i++) {
        p.push(bar(P(i / n), P((i + 1) / n), 0.05, C.iron, 3));
        const [x, y, z] = P((i + 0.5) / n), col = cols[(i + row) % 4];
        if (night) p.push(lit(new THREE.OctahedronGeometry(0.3, 0).translate(x, y - 0.35, z), col, 1.7));
        else {
          const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([x - 0.6, y, z, x, y - 1.25, z, x + 0.6, y, z, x - 0.6, y, z, x + 0.6, y, z, x, y - 1.25, z], 3)) as Geo;
          const f = solid(tri, col, 0), fx = f.attributes.fx.array as Float32Array;
          fx[3] = fx[11] = 0.3;
          p.push(f);
        }
      }
    }
    return p;
  }

  private signMats = new Map<string, THREE.MeshBasicMaterial>();
  private signMat(label: string, kind: ModuleKind) {
    let m = this.signMats.get(label);
    if (!m) this.signMats.set(label, (m = pic({ map: this.signTexture(label, kind), transparent: true })));
    return m;
  }

  private signTexture(label: string, kind: ModuleKind) {
    const have = this.signTex.get(label);
    if (have) return have.tex;
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 124;
    this.drawSign(cv, label, kind);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.signTex.set(label, { tex, cv, kind });
    return tex;
  }

  private drawSign(cv: HTMLCanvasElement, label: string, kind: ModuleKind) {
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 124);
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
  }

  /** Nach dem Laden der Schrift die Schilder neu zeichnen. */
  refreshSigns() {
    drawBanner();
    drawFinish();
    drawLed();
    drawGate();
    drawWall(this.wallShown);
    for (const [label, s] of this.signTex) {
      this.drawSign(s.cv, label, s.kind);
      s.tex.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- Stadion

  private planArena() {
    const c = this.course, g = (this.arena = new THREE.Group()), S = c.stadium, F = c.finish;
    const ox = c.cx(S), oy = c.baseY(S), E = F + 52;
    g.position.set(ox, oy, S);
    this.group.add(g);
    const local = (x: number, y: number, z: number) => [x - ox, y - oy, z - S] as const;
    const half = S + 4 + Math.round((E - S - 4) / 64) * 32;
    for (const side of [-1, 1]) for (const [a, b] of [[S + 4, half], [half, E]]) {
      this.jobs.push(() => {
        // Schatten der Tribünen sieht man nachts nicht: spart die doppelte Zeichenarbeit
        g.add(WorldView.mesh(stands(c, a, b, side), false));
        g.add(this.ledStrip(a, b, side));
      });
    }
    this.jobs.push(() => {
      const p = endBowl(c, E), xe = c.cx(E), ye = c.baseY(E), zw = E + (U_WALL + 2 + ROWS * 1.28) * 0.62 + 3;
      for (const q of videoWall()) p.push(at(q, ...local(xe, ye + 1.5, zw), 0, 0, 0, 1.75));
      g.add(WorldView.mesh(p, false));
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(15.4 * 1.75, 8.66 * 1.75), MATS.wall);
      wall.position.set(...local(xe, ye + 1.5 + 11 * 1.75, zw - 0.02));
      wall.rotation.y = Math.PI;
      g.add(wall);
    });
    // Eingang und Ziel: Fachwerkbrücken
    let p: Geo[] = [];
    const gate = (s: number, H: number, acc: number) => {
      const w = 47.4, x = c.cx(s), y = c.baseY(s), t: [number, number] = [c.groundBase(x - w, s) - y, c.groundBase(x + w, s) - y];
      for (const q of truss(w, H, C.steelL, acc, 1.6, t)) p.push(at(q, ...local(x, y, s)));
      return [x, y] as const;
    };
    this.jobs.push(() => {
      p = [];
      const [gx, gy] = gate(S + 1, 15.5, C.pink);
      for (let i = 0; i < 9; i++) p.push(at(lit(new THREE.BoxGeometry(1.3, 0.5, 0.2), C.glassHot, 2), ...local(gx - 40 + i * 10, gy + 15.1, S + 0.1)));
      g.add(WorldView.mesh(p, false));
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(30, 3.75), MATS.gate);
      sign.position.set(...local(gx, gy + 18.6, S - 0.1));
      sign.rotation.y = Math.PI;
      g.add(sign);
      const fr = [box(31, 4.5, 0.4, 0, 0, 0.24, C.navy, 0.08), lit(new THREE.BoxGeometry(31, 0.2, 0.3).translate(0, 4.5, 0.1), C.pink, 2), lit(new THREE.BoxGeometry(31, 0.2, 0.3).translate(0, 0, 0.1), C.cyan, 2)];
      const fm = WorldView.mesh(fr, false);
      fm.position.set(...local(gx, gy + 16.35, S - 0.02));
      g.add(fm);
    });
    this.jobs.push(() => {
      p = [];
      const [fx, fy] = gate(F, 13.5, C.cyan);
      g.add(WorldView.mesh(p, false));
      this.buildFinish(g, fx, fy + 13.5, local);
    });
    this.jobs.push(() => {
      // Lichtkegel der Flutlichter
      const lamps = this.lamps;
      const cones = (this.cones = new THREE.InstancedMesh(lightCone(), MATS.cone, lamps.length));
      cones.frustumCulled = false;
      lamps.forEach((l, i) => cones.setMatrixAt(i, this.tmpM.compose(this.tmpP.set(...local(l.x, l.y, l.z)), this.tmpQ.setFromAxisAngle(UP_Y, l.rot), ONE)));
      cones.visible = !this.lite;
      g.add(cones);
    });
    this.jobs.push(() => {
      const st = seats(c, S + 4, E, this.lite ? 0.42 : 0.72, this.lite ? 1300 : 2600);
      // in Blöcken von 60 m: was hinter der Kamera liegt, wird nicht gezeichnet
      const geo: [Geo, Geo] = [fan(), fanFar()], blocks = new Map<number, typeof st>();
      for (const q of st) {
        const k = Math.floor((q.z - S) / 60) * 2 + (q.x > c.cx(q.z) ? 1 : 0);
        if (!blocks.has(k)) blocks.set(k, []);
        blocks.get(k)!.push(q);
      }
      const cl = [C.pink, C.yellow, C.cyan, C.orange, 0xffffff, 0x8a5bff, 0x3ccf7a, 0xe8432f, 0x2f6bff], tc = new THREE.Color();
      for (const list of blocks.values()) this.jobs.push(() => {
        const im = new THREE.InstancedMesh(geo[1], worldMat, list.length);
        list.forEach((p, i) => {
          im.setMatrixAt(i, this.tmpM.compose(this.tmpP.set(...local(p.x, p.y, p.z)), this.tmpQ.setFromAxisAngle(UP_Y, p.rot), this.tmpS.set(1, p.h, 1)));
          im.setColorAt(i, tc.setHex(cl[Math.floor(hash2(i, list.length) * cl.length)]));
        });
        im.computeBoundingSphere();
        this.crowd.push({ im, s: list.reduce((a, p) => a + p.z, 0) / list.length, n: list.length, geo });
        g.add(im);
      });
    });
  }

  /** LED-Bande auf der Mauer vor den Tribünen */
  private ledStrip(s0: number, s1: number, side: number) {
    const c = this.course, n = Math.ceil((s1 - s0) / 4), O = this.arena!.position, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n, x = c.cx(s) + side * (U_WALL - 0.03), y = c.baseY(s), t = ((s - s0) / 22) * side;
      pos.push(x - O.x, y + 0.12 - O.y, s - O.z, x - O.x, y + 1.17 - O.y, s - O.z);
      uv.push(t, 0, t, 1);
      if (i < n) idx.push(...(side > 0 ? [i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3] : [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, MATS.led);
    return m;
  }

  /** Zielbanner an der Brücke und karierte Linie im Schnee */
  private buildFinish(g: THREE.Group, x0: number, yTop: number, local: (x: number, y: number, z: number) => readonly [number, number, number]) {
    const c = this.course, s = c.finish, bw = 85;
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(bw, 2.66), MATS.finish);
    finishTex.repeat.set(5, 1);
    ban.position.set(...local(x0, yTop - 1.35, s - 0.9));
    ban.rotation.y = Math.PI;
    g.add(ban);
    const n = 48, W = 2 * (U_WALL - 0.4), geo = new THREE.PlaneGeometry(W, 1.8, n, 2).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = x0 + pos.getX(i), z = s + pos.getZ(i);
      pos.setXYZ(i, ...local(x, c.groundBase(x, z) + 0.035, z));
    }
    geo.computeVertexNormals();
    lineTex.repeat.set(W / 3.6, 1);
    const line = new THREE.Mesh(geo, MATS.line);
    g.add(line);
  }

  // ---------------------------------------------------------------- Start-Bereich

  private buildHub(): THREE.Group {
    const c = this.course, g = new THREE.Group(), p: Geo[] = [];
    const gy = (x: number, z: number) => c.groundBase(x, z);
    const put = (gs: Geo[], x: number, z: number, ry = 0, dy = 0, k = 1) => {
      const y = gy(x, z) + dy;
      for (const q of gs) p.push(at(q, x, y, z, 0, ry, 0, k));
    };
    // Starttor mit Banner
    const z0 = 2;
    for (const q of HUB.startGate(gy(-7.7, z0), gy(7.7, z0))) p.push(at(q, 0, 0, z0));
    const top = Math.max(gy(-7.7, z0), gy(7.7, z0));
    p.push(box(14.0, 1.98, 0.16, 0, top + 4.83, z0 - 0.26, C.navy, 0.03));
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(13.7, 1.82), MATS.banner);
    banner.rotation.y = Math.PI;
    banner.position.set(0, top + 5.82, z0 - 0.36);
    g.add(banner);
    // Beachflags, Shop, Boards, Kisten, Feuerschale, Gipfelzeichen, Wegweiser
    ([[-19, -4, C.pink, C.white], [-22.5, -7, C.cyan, C.navy], [19, -4, C.yellow, C.navy], [22.5, -7, C.pink, C.white]] as const).forEach(([x, z, a, b]) => put(HUB.beachFlag(a, b), x, z, x > 0 ? 0.3 : Math.PI - 0.3));
    put(HUB.crate(2.2, 0x4aa8ff), 15, -22, 0.3);
    put(HUB.crate(1.8, C.orange), 17.7, -21.3, -0.2);
    put(HUB.crate(1.55, C.yellow), 16.1, -21.8, 0.7, 2.2);
    put(HUB.firepit(), 11.5, -11.5);
    put([signpost()], -12.5, 0.5, 0.2);
    // Bergstation und Seile
    const wh = this.towerTop(-1, new THREE.Vector3());
    for (const q of station(WHEEL_H, 1)) p.push(at(q, wh.x, wh.y - WHEEL_H - 0.45, wh.z));
    const mesh = WorldView.mesh(p);
    g.add(mesh);
    g.add(WorldView.mesh(this.ropes(), false));
    // was beim Laden niemand sieht (hinter der Kamera, Talstation), entsteht erst in den Bildern danach
    const later = (q: Geo[], shadow = true) => g.add(WorldView.mesh(q, shadow));
    const put2 = (gs: Geo[], x: number, z: number, ry: number, dy = 0) => gs.map((q) => at(q, x, gy(x, z) + dy, z, 0, ry, 0));
    this.lazy.push(
      () => later(put2([HUB.proShop()], -18, -25, 0.35, 0.05)),
      () => later([...put2(HUB.boardRack(), -11.2, -20.5, 0.3), ...put2(HUB.summitMast(), -33, -8, 0.4)]),
      () => {
        const v = this.towerTop(this.liftN + 1, new THREE.Vector3());
        later(station(WHEEL_H, -1).map((q) => at(q, v.x, v.y - WHEEL_H - 0.45, v.z)), false);
      },
    );
    return g;
  }
}

const UP_Y = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);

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

