// Ghosts: Fahrlinien anderer Läufe auf derselben Tagesstrecke, halbtransparent mit Namensschild.
// Aufgenommen wird die Figur (Position, Drehung, Haltung) 10× pro Sekunde, gespeichert kompakt als Base64.
import * as THREE from 'three';
import { RiderRig } from './rider/rig';
import { Tr } from './trophy';

export const GHOST_HZ = 10;
/** höchstens so viele Sekunden (längster Lauf mit allen Upgrades bleibt darunter) */
const MAX_SECS = 200;
const BYTES = 22; // 3 × float32 Position, 4 × int16 Drehung, 1 × uint16 Haltung
const MODES = ['ride', 'air', 'grind', 'bail'] as const;
type GhostMode = (typeof MODES)[number];

export interface GhostTrack {
  name: string;
  score: number;
  me: boolean;
  data: string;
  /** Platz in der heutigen Bestenliste (0 = keiner, z. B. der eigene letzte Lauf) */
  rank?: number;
  /** Pokale des Fahrers (7.0, nur wenn der Server sie schickt und nach dem ersten Lauf) */
  tr?: Tr;
}

/** Fahrlinie eines Laufs aufzeichnen */
export class GhostRecorder {
  private buf = new ArrayBuffer(BYTES * GHOST_HZ * MAX_SECS);
  private dv = new DataView(this.buf);
  private n = 0;

  reset() {
    this.n = 0;
  }

  /** Stand zur Laufzeit t aufnehmen (wird nur alle 1/GHOST_HZ s gespeichert) */
  sample(t: number, root: THREE.Object3D, mode: GhostMode) {
    const want = Math.floor(t * GHOST_HZ);
    while (this.n <= want && (this.n + 1) * BYTES <= this.buf.byteLength) {
      const o = this.n * BYTES, q = root.quaternion, p = root.position, dv = this.dv;
      dv.setFloat32(o, p.x, true);
      dv.setFloat32(o + 4, p.y, true);
      dv.setFloat32(o + 8, p.z, true);
      dv.setInt16(o + 12, Math.round(q.x * 32767), true);
      dv.setInt16(o + 14, Math.round(q.y * 32767), true);
      dv.setInt16(o + 16, Math.round(q.z * 32767), true);
      dv.setInt16(o + 18, Math.round(q.w * 32767), true);
      dv.setUint16(o + 20, Math.max(0, MODES.indexOf(mode)), true);
      this.n++;
    }
  }

  get samples() {
    return this.n;
  }

  /** als Base64 (leer, wenn zu kurz) */
  encode() {
    if (this.n < GHOST_HZ * 5) return '';
    const bytes = new Uint8Array(this.buf, 0, this.n * BYTES);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
}

interface Decoded {
  n: number;
  dv: DataView;
}

function decode(b64: string): Decoded | null {
  try {
    const s = atob(b64);
    if (s.length < BYTES * 10 || s.length % BYTES) return null;
    const a = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return { n: s.length / BYTES, dv: new DataView(a.buffer) };
  } catch {
    return null;
  }
}

/** [0] = eigener letzter Lauf, danach je ein Spieler */
export const COLORS = ['#ffd21f', '#21d4fd', '#ff2e88', '#7cff6b', '#b388ff', '#ff9f1c', '#2ee6c8', '#ff6b6b', '#9ad0ff', '#f7a8ff', '#c6ff3d'];

/** Platz 1 bis 3 in Gold, Silber, Bronze, alle anderen weiß */
const MEDAL = ['#ffd21f', '#dfe7f1', '#f0a868'];

/** Pokal-Symbol (wie #i-trophy in index.html, 24 × 24) für die Namensschilder */
const CUP = 'M6 2h12v2h4v3a5 5 0 0 1-4.6 5A6 6 0 0 1 13 15.9V19h4v3H7v-3h4v-3.1A6 6 0 0 1 6.6 12 5 5 0 0 1 2 7V4h4Zm-2 4v1a3 3 0 0 0 2 2.8V6Zm16 0h-2v3.8A3 3 0 0 0 20 7Z';
let cupPath: Path2D | null = null;

/** Pokale am Namensschild (7.0): Zahl aller Pokale, das Symbol in der Farbe der besten Stufe; 0 = keins */
function cupCount(tr?: Tr) {
  return tr ? tr.g + tr.s + tr.b : 0;
}

/**
 * Namensschild: links der Platz in der Tagesliste ("#3"), dann (7.0) ein kleiner Pokal mit der Zahl der Pokale,
 * daneben der Name in der Farbe des Ghosts
 */
function nameTag(text: string, color: string, rank = 0, tr?: Tr) {
  const r = rank > 0 ? `#${rank}` : '';
  const cups = cupCount(tr);
  const ct = cups > 999 ? '999+' : String(cups);
  // mit Platz oder Pokalen wird das Schild breiter (nicht der Name schmaler): der Name steht so groß da wie in 6.1.1
  const W = (r ? 352 : 256) + (cups ? 96 : 0);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '900 27px Nunito, system-ui, sans-serif';
  const rw = r ? g.measureText(r).width + 16 : 0;
  const cw = cups ? 30 + g.measureText(ct).width : 0;
  const lead = (r ? rw + 6 : 0) + (cups ? cw + 10 : 0);
  g.font = '800 30px Nunito, system-ui, sans-serif';
  // sehr lange Namen werden schmaler gesetzt (wie bisher höchstens 230 px)
  const tw = Math.min(230, g.measureText(text).width);
  const w = tw + 28 + lead;
  const x0 = (W - w) / 2;
  g.fillStyle = 'rgba(19, 22, 48, 0.72)';
  g.beginPath();
  g.roundRect(x0, 10, w, 44, 22);
  g.fill();
  g.textBaseline = 'middle';
  if (r) {
    g.fillStyle = MEDAL[rank - 1] ?? '#ffffff';
    g.beginPath();
    g.roundRect(x0 + 6, 15, rw, 34, 17);
    g.fill();
    g.fillStyle = '#131630';
    g.font = '900 27px Nunito, system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(r, x0 + 6 + rw / 2, 33);
    g.font = '800 30px Nunito, system-ui, sans-serif';
  }
  if (cups && tr) {
    const cx = x0 + 12 + (r ? rw + 6 : 0);
    cupPath ??= new Path2D(CUP);
    g.save();
    g.translate(cx, 19);
    g.scale(26 / 24, 26 / 24);
    g.fillStyle = MEDAL[tr.g ? 0 : tr.s ? 1 : 2];
    g.fill(cupPath);
    g.restore();
    g.fillStyle = '#ffffff';
    g.font = '900 27px Nunito, system-ui, sans-serif';
    g.textAlign = 'left';
    g.fillText(ct, cx + 30, 33);
    g.font = '800 30px Nunito, system-ui, sans-serif';
  }
  g.fillStyle = color;
  g.textAlign = 'left';
  g.fillText(text, x0 + 14 + lead, 33, tw);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false, sizeAttenuation: false }));
  sp.scale.set(0.36 * (W / 256), 0.09, 1);
  sp.renderOrder = 5;
  return sp;
}

/** 7.0: Ghosts als bunte Mitfahrer, so deckend wie in der Vorschau */
const GHOST_OP = 0.68;

class Ghost {
  rig = new RiderRig();
  tag: THREE.Sprite;
  private mats: THREE.Material[] = [];
  private qa = new THREE.Quaternion();
  private qb = new THREE.Quaternion();
  /** aktuelle Position entlang der Strecke (z), Infinity = im Ziel */
  z = 0;
  /** Abstand zur Kamera beim letzten Update */
  dist = 99;
  /** wird gerade gezeichnet (Handy: nur die nächsten) */
  lod = true;
  /** ab hier (z) fährt er auf einer anderen Strecke als der Spieler (andere Lauflänge): vorher ausblenden */
  stop = Infinity;

  constructor(
    readonly track: Decoded,
    /** Fahrlinie, wie sie ankam: daran wird ein Ghost im nächsten Lauf wiedererkannt */
    readonly src: string,
    readonly label: string,
    readonly color: string,
    readonly me: boolean,
    scene: THREE.Scene,
    readonly rank = 0,
    /** Zahl der Pokale am Namensschild (0 = keine) */
    readonly cups = 0,
    tr?: Tr,
  ) {
    // 7.0: Jacke, Mütze und Board in der Farbe des Ghosts (wie die bunten Mitfahrer im Titelbild)
    const col = new THREE.Color(color).getHex();
    this.rig.setOutfit({ kind: 'outfit', id: '', name: '', rarity: 'common', jacket: col, pants: 0x1d2440, helmet: col, goggles: 0x1d2440, trim: 0xffffff });
    const deck = this.rig.deck;
    // halbtransparent, ohne dunklen Umriss
    this.rig.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const src = Array.isArray(m.material) ? m.material : [m.material];
      // dunkle Umrisse (Rückseiten) weglassen
      if (src.every((x) => x.side === THREE.BackSide)) {
        m.visible = false;
        m.userData.noWarm = true;
        return;
      }
      const out = src.map((x) => {
        const mat = x.clone();
        mat.transparent = true;
        mat.depthWrite = false;
        mat.opacity = GHOST_OP;
        const em = (mat as THREE.MeshToonMaterial).emissive;
        if (em) em.set(color).multiplyScalar(0.25);
        if (x === deck) (mat as THREE.MeshToonMaterial).color.set(color);
        this.mats.push(mat);
        return mat;
      });
      m.material = Array.isArray(m.material) ? out : out[0];
      m.castShadow = false;
      m.receiveShadow = false;
    });
    this.tag = nameTag(label, color, rank, cups ? tr : undefined);
    scene.add(this.rig.root, this.tag);
  }

  /** Stand zur Laufzeit t; false, wenn der Lauf vorbei ist */
  update(t: number, dt: number, cam: THREE.Vector3 | null, far = 90) {
    const { n, dv } = this.track;
    const f = t * GHOST_HZ;
    const i = Math.floor(f);
    if (i >= n - 1) {
      this.z = Infinity;
      this.rig.root.visible = this.tag.visible = false;
      return false;
    }
    const k = f - i, a = i * BYTES, b = a + BYTES;
    const p = this.rig.root.position;
    p.set(
      dv.getFloat32(a, true) + (dv.getFloat32(b, true) - dv.getFloat32(a, true)) * k,
      dv.getFloat32(a + 4, true) + (dv.getFloat32(b + 4, true) - dv.getFloat32(a + 4, true)) * k,
      dv.getFloat32(a + 8, true) + (dv.getFloat32(b + 8, true) - dv.getFloat32(a + 8, true)) * k,
    );
    this.qa.set(dv.getInt16(a + 12, true), dv.getInt16(a + 14, true), dv.getInt16(a + 16, true), dv.getInt16(a + 18, true)).normalize();
    this.qb.set(dv.getInt16(b + 12, true), dv.getInt16(b + 14, true), dv.getInt16(b + 16, true), dv.getInt16(b + 18, true)).normalize();
    this.z = p.z;
    // weit weg: nur die Position mitführen (für die Leiste), Figur nicht zeichnen
    const d = cam ? cam.distanceTo(p) : 99;
    this.dist = d;
    if (d > far || p.z > this.stop) {
      this.rig.root.visible = this.tag.visible = false;
      return true;
    }
    this.rig.root.quaternion.copy(this.qa).slerp(this.qb, k);
    this.tag.position.set(p.x, p.y + 1.6, p.z);
    const mode = MODES[dv.getUint16(a + 20, true)] ?? 'ride';
    this.rig.update(dt, { mode, grab: null, grabW: 0, charge: 0, lean: 0, speed: 20 });
    // direkt vor der Kamera fast unsichtbar, damit nichts die Sicht verdeckt
    const op = GHOST_OP * Math.min(1, Math.max(0.15, (d - 2) / 6)) * Math.min(1, (this.stop - p.z) / 25);
    for (const m of this.mats) m.opacity = op;
    (this.tag.material as THREE.SpriteMaterial).opacity = Math.min(1, Math.max(0, (d - 3) / 5), (this.stop - p.z) / 25);
    this.rig.root.visible = this.tag.visible = true;
    return true;
  }

  dispose(scene: THREE.Scene) {
    scene.remove(this.rig.root, this.tag);
    // jede Figur hat eigene Formen und eigene Bilder (Brille, Board): ohne das hier bleibt mit jedem Lauf mehr im Grafikspeicher
    this.rig.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.mats) {
      (m as THREE.MeshBasicMaterial).map?.dispose();
      m.dispose();
    }
    (this.tag.material as THREE.SpriteMaterial).map?.dispose();
    this.tag.material.dispose();
  }
}

/** Alle Ghosts eines Laufs */
export class GhostView {
  private list: Ghost[] = [];
  /** zählt neu gebaute Figuren (game.ts, warmDraw) */
  epoch = 0;
  /** so viele Figuren höchstens gleichzeitig zeichnen */
  max = 99;
  constructor(private scene: THREE.Scene) {}

  /** Ghosts für den nächsten Lauf. Wer schon da ist (gleiche Linie, gleicher Name), bleibt: nur Neue werden gebaut. */
  set(tracks: GhostTrack[], stopAt: (lastZ: number) => number = () => Infinity) {
    const old = this.list;
    this.list = [];
    let ci = 1;
    for (const tr of tracks) {
      const label = tr.me ? 'You (last run)' : tr.name;
      // Farbe wie 6.2.2: nur Ghosts, die wirklich fahren, zählen weiter (eine kaputte Linie verschiebt die Farben nicht)
      const color = tr.me ? COLORS[0] : COLORS[1 + ((ci - 1) % (COLORS.length - 1))];
      const rank = tr.me ? 0 : tr.rank ?? 0;
      const cups = tr.me ? 0 : cupCount(tr.tr);
      const i = old.findIndex((g) => g.me === tr.me && g.label === label && g.color === color && g.rank === rank && g.cups === cups && g.src === tr.data);
      let g: Ghost | null = null;
      if (i >= 0) g = old.splice(i, 1)[0];
      else {
        const d = decode(tr.data);
        if (d) this.epoch++;
        if (d) g = new Ghost(d, tr.data, label, color, tr.me, this.scene, rank, cups, tr.tr);
      }
      if (!g) continue;
      g.stop = stopAt(g.track.dv.getFloat32((g.track.n - 1) * BYTES + 8, true));
      this.list.push(g);
      if (!tr.me) ci++;
    }
    for (const g of old) g.dispose(this.scene);
    this.hide();
  }

  /** Punkte für die Fortschrittsleiste */
  get dots() {
    return this.list.map((g) => ({ color: g.color, me: g.me }));
  }

  /** Stand je Ghost entlang der Strecke (z), Infinity = im Ziel */
  positions() {
    return this.list.map((g) => g.z);
  }

  get count() {
    return this.list.length;
  }

  update(t: number, dt: number, cam: THREE.Vector3 | null) {
    if (this.max < 9) {
      // Handy: nur die nächsten Figuren zeichnen (jede besteht aus rund 20 Teilen), der eigene Lauf zuerst
      const near = this.list.filter((g) => g.z < Infinity).sort((a, b) => Number(b.me) - Number(a.me) || a.dist - b.dist);
      near.forEach((g, i) => (g.lod = i < this.max));
    }
    for (const g of this.list) g.update(t, dt, cam, g.lod ? (this.max < 9 ? 60 : 90) : 0);
    // Namensschilder: am Start (alle auf einem Haufen) keine, danach nur die 4 nächsten, der eigene Lauf zuerst
    const shown = this.list.filter((g) => g.tag.visible);
    if (t < 3) {
      for (const g of shown) g.tag.visible = false;
      return;
    }
    shown.sort((a, b) => Number(b.me) - Number(a.me) || a.dist - b.dist);
    for (let i = 4; i < shown.length; i++) shown[i].tag.visible = false;
  }

  hide() {
    for (const g of this.list) g.rig.root.visible = g.tag.visible = false;
  }

  clear() {
    for (const g of this.list) g.dispose(this.scene);
    this.list = [];
  }
}

/** 7.3: eine Fahrlinie abspielen (Replay aus der Bestenliste): Stand und Tempo zu jeder Zeit, bestes Stück */
export class GhostPlayer {
  readonly n: number;
  private dv: DataView;
  private qa = new THREE.Quaternion();
  private qb = new THREE.Quaternion();
  private v0 = new THREE.Vector3();
  private v1 = new THREE.Vector3();

  private constructor(d: Decoded) {
    this.n = d.n;
    this.dv = d.dv;
  }

  static from(b64: string) {
    const d = decode(b64);
    return d ? new GhostPlayer(d) : null;
  }

  /** Länge in Sekunden */
  get dur() {
    return (this.n - 1) / GHOST_HZ;
  }

  /** z der letzten Aufnahme (etwa das Ziel) */
  get lastZ() {
    return this.dv.getFloat32((this.n - 1) * BYTES + 8, true);
  }

  mode(i: number): GhostMode {
    i = Math.max(0, Math.min(this.n - 1, i));
    return MODES[this.dv.getUint16(i * BYTES + 20, true)] ?? 'ride';
  }

  private at(i: number, out: THREE.Vector3) {
    const a = Math.max(0, Math.min(this.n - 1, i)) * BYTES, dv = this.dv;
    return out.set(dv.getFloat32(a, true), dv.getFloat32(a + 4, true), dv.getFloat32(a + 8, true));
  }

  /** Figur auf den Stand zur Zeit t setzen; gibt die Haltung zurück */
  pose(t: number, root: THREE.Object3D): GhostMode {
    const f = Math.max(0, Math.min(this.n - 1.001, t * GHOST_HZ));
    const i = Math.floor(f), k = f - i, a = i * BYTES, b = a + BYTES, dv = this.dv;
    root.position.copy(this.at(i, this.v0)).lerp(this.at(i + 1, this.v1), k);
    this.qa.set(dv.getInt16(a + 12, true), dv.getInt16(a + 14, true), dv.getInt16(a + 16, true), dv.getInt16(a + 18, true)).normalize();
    this.qb.set(dv.getInt16(b + 12, true), dv.getInt16(b + 14, true), dv.getInt16(b + 16, true), dv.getInt16(b + 18, true)).normalize();
    root.quaternion.copy(this.qa).slerp(this.qb, k);
    return this.mode(k < 0.5 ? i : i + 1);
  }

  /** Tempo (m/s) zur Zeit t */
  vel(t: number, out: THREE.Vector3) {
    const i = Math.round(t * GHOST_HZ);
    return out.copy(this.at(i + 1, this.v1)).sub(this.at(i - 1, this.v0)).multiplyScalar(GHOST_HZ / 2);
  }

  /** Drehung zwischen zwei Aufnahmen (Grad) */
  private turn(i: number) {
    const a = i * BYTES, b = a - BYTES, dv = this.dv;
    this.qa.set(dv.getInt16(a + 12, true), dv.getInt16(a + 14, true), dv.getInt16(a + 16, true), dv.getInt16(a + 18, true)).normalize();
    this.qb.set(dv.getInt16(b + 12, true), dv.getInt16(b + 14, true), dv.getInt16(b + 16, true), dv.getInt16(b + 18, true)).normalize();
    return (this.qa.angleTo(this.qb) * 180) / Math.PI;
  }

  /**
   * 7.3.1: Highlights: die besten Sprünge und Grinds (Flugzeit, Drehung), je mit etwas Anlauf und Landung,
   * zusammen höchstens maxTotal Sekunden, in der Reihenfolge des Laufs. Ohne Sprünge: das beste Stück.
   */
  highlights(maxTotal = 15, maxN = 4): [number, number][] {
    const segs: { a: number; b: number; v: number }[] = [];
    for (let i = 0; i < this.n; ) {
      const m = this.mode(i);
      if (m !== 'air' && m !== 'grind') {
        i++;
        continue;
      }
      let j = i, rot = 0;
      while (j < this.n && this.mode(j) === m) {
        if (j > i) rot += this.turn(j);
        j++;
      }
      const T = (j - i) / GHOST_HZ;
      // gestürzt kurz nach der Landung: zählt kaum
      let bail = false;
      for (let k = j; k < Math.min(this.n, j + GHOST_HZ * 0.6); k++) if (this.mode(k) === 'bail') bail = true;
      const v = (m === 'air' ? T + rot / 540 : T * 1.4 + 0.3) * (bail ? 0.25 : 1);
      if (T >= 0.4) segs.push({ a: i / GHOST_HZ, b: j / GHOST_HZ, v });
      i = j;
    }
    const PRE = 1.1, POST = 0.9, end = this.dur;
    const pick: [number, number][] = [];
    let total = 0;
    for (const s of segs.sort((x, y) => y.v - x.v)) {
      if (pick.length >= maxN) break;
      const a = Math.max(0, s.a - PRE), b = Math.min(end, s.b + POST);
      // überlappt oder fast: an einen schon gewählten Clip anhängen
      const near = pick.find(([pa, pb]) => a < pb + 0.6 && b > pa - 0.6);
      const add = near ? Math.max(0, Math.max(b, near[1]) - Math.min(a, near[0]) - (near[1] - near[0])) : b - a;
      if (total + add > maxTotal) continue;
      total += add;
      if (near) {
        near[0] = Math.min(a, near[0]);
        near[1] = Math.max(b, near[1]);
      } else pick.push([a, b]);
    }
    if (!pick.length) {
      const len = Math.min(12, end - 0.2), t0 = this.highlight(len);
      return [[t0, t0 + len]];
    }
    // nach Zeit ordnen; was sich (nach dem Zusammenlegen) überlappt, wird ein Clip
    const out: [number, number][] = [];
    for (const c of pick.sort((x, y) => x[0] - y[0])) {
      const last = out[out.length - 1];
      if (last && c[0] < last[1] + 0.6) last[1] = Math.max(last[1], c[1]);
      else out.push([c[0], c[1]]);
    }
    return out;
  }

  /** Start des besten Stücks von len Sekunden: möglichst viel Luft und Grinds, kein Sturz */
  highlight(len: number) {
    const W = Math.round(len * GHOST_HZ);
    if (this.n <= W + GHOST_HZ) return 0;
    const val = (i: number) => {
      const m = this.mode(i);
      return m === 'air' ? 1 : m === 'grind' ? 1.2 : m === 'bail' ? -0.6 : 0;
    };
    // nicht ganz am Anfang (Startrampe) und nicht über das Ziel hinaus
    const i0 = GHOST_HZ * 2, i1 = this.n - W - 1;
    if (i1 <= i0) return Math.max(0, i1) / GHOST_HZ;
    let sum = 0;
    for (let i = i0; i < i0 + W; i++) sum += val(i);
    let best = sum, at = i0;
    for (let i = i0 + 1; i <= i1; i++) {
      sum += val(i + W - 1) - val(i - 1);
      // bei Gleichstand das frühere Stück: Schanzen am Anfang des Ausschnitts, Anlauf sichtbar
      if (sum > best + 0.01) {
        best = sum;
        at = i;
      }
    }
    // etwas Anlauf vor dem ersten Sprung im Ausschnitt
    let first = at;
    while (first < at + W && val(first) <= 0) first++;
    const lead = Math.min(first - at, GHOST_HZ * 1.5);
    return Math.min(i1, Math.max(i0, first - lead)) / GHOST_HZ;
  }
}
