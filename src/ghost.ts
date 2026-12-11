// Ghost: der eigene Bestlauf fährt halbdurchsichtig mit. Jeder Lauf hat eine neue Strecke, deshalb
// wird der Bestlauf relativ zur Piste gespeichert (Abstand zur Mitte, Höhe über dem Schnee, Drehung
// relativ zur Falllinie) und auf der aktuellen Strecke nachgefahren: Tempo, Sprünge und Tricks
// stimmen, die Linie passt sich an. Dazu der Punktestand des Bestlaufs an jeder Stelle.
import * as THREE from 'three';
import { Course } from './world/course';
import { RiderRig } from './rider/rig';

const KEY = 'shred-park-ghost';
const VER = 1;
/** Abtastrate der Aufnahme (Sekunden) */
const STEP = 0.1;
const MODES = ['ride', 'air', 'grind', 'bail'] as const;
type Mode = (typeof MODES)[number];

/** Ein Abtastpunkt: s, u, h, qx, qy, qz, qw, Modus, Punkte */
type Sample = [number, number, number, number, number, number, number, number, number];

interface Stored {
  v: number;
  score: number;
  step: number;
  s: Sample[];
}

const tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion(), ty = new THREE.Vector3(0, 1, 0);
const fallYaw = (c: Course, s: number) => Math.atan2(c.cx(s + 10) - c.cx(s), 10);

export class Ghost {
  /** gespeicherter Bestlauf (null = noch keiner) */
  best: Stored | null = null;
  private rec: Sample[] = [];
  private recT = 0;
  private rig: RiderRig;
  private mat: THREE.MeshBasicMaterial;
  private cur = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d && d.v === VER && Array.isArray(d.s) && d.s.length > 10) this.best = d;
    } catch {
      /* kein Speicher */
    }
    this.rig = new RiderRig();
    this.mat = new THREE.MeshBasicMaterial({ color: 0xbff2ff, transparent: true, opacity: 0.38, depthWrite: false, fog: true });
    // alle Teile in einer hellen, durchsichtigen Farbe; Umrisse aus
    this.rig.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = false;
      m.receiveShadow = false;
      if (!m.geometry.attributes.color && m !== this.rig.boardMesh) m.visible = false;
      else m.material = this.mat;
    });
    this.rig.root.visible = false;
    this.rig.root.renderOrder = 2;
    scene.add(this.rig.root);
  }

  get has() {
    return !!this.best;
  }

  /** neuer Lauf: Aufnahme leeren */
  start() {
    this.rec = [];
    this.recT = STEP;
  }

  /** Aufnahme: Fahrer-Figur (Wurzel) relativ zur Piste speichern */
  record(dt: number, c: Course, root: THREE.Object3D, mode: string, score: number) {
    this.recT += dt;
    if (this.recT < STEP) return;
    this.recT -= STEP;
    if (this.recT > STEP) this.recT = 0;
    const p = root.position;
    const u = p.x - c.cx(p.z);
    const h = p.y - c.ground(p.x, p.z);
    tq.setFromAxisAngle(ty, -fallYaw(c, p.z)).multiply(root.quaternion);
    const mi = Math.max(0, MODES.indexOf(mode as Mode));
    const r = (v: number, k = 100) => Math.round(v * k) / k;
    this.rec.push([r(p.z), r(u), r(h), r(tq.x, 1000), r(tq.y, 1000), r(tq.z, 1000), r(tq.w, 1000), mi, Math.round(score)]);
  }

  /** Lauf vorbei: war er besser als der gespeicherte, wird er der neue Ghost */
  commit(total: number) {
    if (this.rec.length < 10) return false;
    if (this.best && total <= this.best.score) return false;
    this.best = { v: VER, score: Math.round(total), step: STEP, s: this.rec };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.best));
    } catch {
      /* voll oder gesperrt: nur für diese Sitzung */
    }
    return true;
  }

  /** Bestwert-Wertung geändert: alter Ghost passt nicht mehr */
  clear() {
    this.best = null;
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* egal */
    }
  }

  /** Ghost zur Laufzeit t auf der Strecke c zeigen. Gibt seine Position s zurück (oder -1). */
  show(on: boolean, t: number, dt: number, c: Course): number {
    const b = this.best;
    if (!on || !b) {
      this.rig.root.visible = false;
      return -1;
    }
    const f = t / b.step;
    const i = Math.floor(f);
    if (i >= b.s.length - 1) {
      this.rig.root.visible = false;
      return b.s[b.s.length - 1][0];
    }
    const a = b.s[i], n = b.s[i + 1], k = f - i;
    const s = a[0] + (n[0] - a[0]) * k;
    const u = a[1] + (n[1] - a[1]) * k;
    const h = a[2] + (n[2] - a[2]) * k;
    const x = c.cx(s) + u;
    this.cur.set(x, c.ground(x, s) + h, s);
    const root = this.rig.root;
    root.position.copy(this.cur);
    tq.set(a[3], a[4], a[5], a[6]).normalize();
    tq2.set(n[3], n[4], n[5], n[6]).normalize();
    tq.slerp(tq2, k);
    root.quaternion.setFromAxisAngle(ty, fallYaw(c, s)).multiply(tq);
    root.visible = true;
    this.rig.update(dt, { mode: MODES[a[7]] ?? 'ride', grab: null, grabW: 0, charge: 0, lean: 0, speed: 15 });
    return s;
  }

  /** Punkte des Bestlaufs, als er die Stelle s erreicht hatte */
  scoreAt(s: number): number | null {
    const b = this.best;
    if (!b) return null;
    const arr = b.s;
    if (s <= arr[0][0]) return 0;
    let lo = 0, hi = arr.length - 1;
    if (s >= arr[hi][0]) return arr[hi][8];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (arr[mid][0] <= s) lo = mid;
      else hi = mid;
    }
    return arr[lo][8];
  }
}
