// Verfolger-Kamera: tief hinter dem Fahrer, wird mit dem Tempo weiter (FOV) und wackelt bei harten Landungen.
import * as THREE from 'three';
import { Course } from './world/course';

const lerpAngle = (a: number, b: number, t: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

export interface CamInput {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  mode: 'ground' | 'air' | 'grind';
  speed: number;
  fallYaw: number;
  hub: boolean;
  dt: number;
  /** in der Halfpipe: Kamera folgt der Pipe statt der Fahrt von Wand zu Wand */
  pipe?: boolean;
  /** Mitte der Pipe (seitlich zur Pistenmitte), solange man drin ist */
  pipeU?: number;
  /** Kurvenstärke (Drehrate mal Tempo) für leichtes Neigen */
  turn?: number;
  /** vorhergesagte Flugzeit des aktuellen Sprungs */
  airTotal?: number;
}

export class CamRig {
  cam: THREE.PerspectiveCamera;
  yaw = 0;
  shake = 0;
  punch = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private t = 0;
  private airYaw = 0;
  private first = true;
  private height = 3.4;
  private bigK = 0;
  private pipeK = 0;
  private pipeU = 0;
  private roll = 0;
  private dip = 0;
  private dipV = 0;

  /** Landung: Kamera federt kurz ein. */
  land(strength: number) {
    this.dipV -= 2.2 + strength * 3.5;
  }

  constructor(private course: Course) {
    this.cam = new THREE.PerspectiveCamera(62, 1, 0.2, 1400);
  }

  setCourse(c: Course) {
    this.course = c;
    this.first = true;
  }

  snap() {
    this.first = true;
  }

  update(r: CamInput) {
    const dt = r.dt;
    this.t += dt;
    const c = this.cam;
    if (r.hub) {
      // langsame Fahrt um den Fahrer am Start, von vorn mit Blick aufs Gesicht; breit steht er rechts
      // neben der Menü-Diagonale, hochkant kleiner zwischen Logo und Knöpfen
      const tall = c.aspect < 0.85;
      const side = c.aspect > 1.2 && window.innerHeight <= 520;
      const a = (side ? -0.95 : -1.2) + Math.sin(this.t * 0.16) * 0.28;
      const d = tall ? 8.2 : 5.4;
      const want = new THREE.Vector3(r.pos.x + Math.sin(a) * d, r.pos.y + (tall ? 2.4 : 1.9), r.pos.z + Math.cos(a) * d);
      this.pos.lerp(want, this.first ? 1 : Math.min(1, dt * 2));
      // Panel (Locker, Boards, Kisten) rechts offen: Fahrer nach links, damit man das Outfit sieht
      const panel = c.aspect > 1.2 && document.body.classList.contains('panel-open');
      // Breit: pinke Menü-Diagonale links, der Fahrer steht rechts frei
      // (mit Werbebanner rechts unten etwas weiter links, zwischen Diagonale und Banner)
      const wide = c.aspect > 1.2;
      const ad = wide && window.innerWidth < 1500 && document.body.classList.contains('ad-menu');
      const off = side ? 1.25 : panel ? -1.5 : ad ? 0.6 : wide ? 1.35 : 0;
      const lookWant = new THREE.Vector3(r.pos.x - Math.cos(a) * off, r.pos.y + (tall ? 0.55 : off > 0 ? 0.95 : 0.5), r.pos.z + Math.sin(a) * off);
      this.look.lerp(lookWant, this.first ? 1 : Math.min(1, dt * 3));
      this.first = false;
      this.yaw = 0;
      c.position.copy(this.pos);
      c.lookAt(this.look);
      c.fov += (55 - c.fov) * Math.min(1, dt * 3);
      c.updateProjectionMatrix();
      return;
    }
    const velYaw = Math.atan2(r.vel.x, r.vel.z);
    let target: number;
    if (r.mode === 'air') target = this.airYaw;
    else {
      target = r.pipe ? r.fallYaw : r.speed > 2 ? lerpAngle(r.fallYaw, velYaw, 0.6) : r.fallYaw;
      this.airYaw = target;
    }
    this.yaw = this.first ? target : lerpAngle(this.yaw, target, Math.min(1, dt * (r.pipe ? 1.6 : 2.6)));
    const sp = r.speed;
    const k = Math.max(0, Math.min(1, (sp - 8) / 18));
    // große Sprünge: weiter raus und höher, damit man die ganze Flugbahn sieht
    const big = r.mode === 'air' ? Math.max(0, Math.min(1, ((r.airTotal ?? 0) - 0.9) / 1.4)) : 0;
    this.bigK += (big - this.bigK) * Math.min(1, dt * (big > this.bigK ? 2.5 : 1.2));
    this.pipeK += ((r.pipe ? 1 : 0) - this.pipeK) * Math.min(1, dt * 1.5);
    if (r.pipeU !== undefined) this.pipeU = r.pipeU;
    // Hochformat sieht seitlich wenig: in der Pipe weiter zurück, höher und zur Pipe-Mitte hin,
    // sonst sitzt die Kamera auf der Wand, auf der man fährt, und die Pipe wirkt dort abgeschnitten
    const narrow = this.pipeK * Math.max(0, Math.min(1, (1.25 - c.aspect) / 0.6));
    const dist = 6.2 + k * 2.3 + (r.mode === 'air' ? 0.8 : 0) + this.bigK * 2.4 + this.pipeK * 1.8 + narrow * 3.5;
    const wantH = 3.3 + k * 1.0 + (r.mode === 'air' ? 0.4 : 0) + this.bigK * 1.2 + this.pipeK * 1.5 + narrow * 1.6;
    this.height += (wantH - this.height) * Math.min(1, dt * 2);
    const bx = -Math.sin(this.yaw), bz = -Math.cos(this.yaw);
    const want = new THREE.Vector3(r.pos.x + bx * dist, r.pos.y + this.height, r.pos.z + bz * dist);
    if (narrow > 0.001) want.x += (this.course.cx(want.z) + this.pipeU - want.x) * 0.65 * narrow;
    // nicht in den Boden
    const gy = this.course.ground(want.x, want.z) + 1.4;
    if (want.y < gy) want.y = gy;
    if (this.first) this.pos.copy(want);
    else {
      const kx = Math.min(1, dt * 7);
      this.pos.x += (want.x - this.pos.x) * kx;
      this.pos.z += (want.z - this.pos.z) * kx;
      this.pos.y += (want.y - this.pos.y) * Math.min(1, dt * (r.mode === 'air' ? 3.5 : 6));
      if (this.pos.y < gy - 0.4) this.pos.y = gy - 0.4;
    }
    const lookWant = new THREE.Vector3(r.pos.x - bx * 5.5, r.pos.y + 0.5 + this.pipeK * 0.6, r.pos.z - bz * 5.5);
    if (this.first) this.look.copy(lookWant);
    else this.look.lerp(lookWant, Math.min(1, dt * 8));
    this.first = false;

    // Federung nach Landungen
    this.dipV += (-70 * this.dip - 11 * this.dipV) * Math.min(dt, 0.05);
    this.dip += this.dipV * Math.min(dt, 0.05);

    c.position.copy(this.pos);
    c.position.y += this.dip * 0.7;
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const s = this.shake * this.shake * 0.35;
      c.position.x += (Math.random() - 0.5) * s;
      c.position.y += (Math.random() - 0.5) * s;
    }
    // bei hohem Tempo zittert das Bild ganz leicht
    if (r.mode !== 'air' && sp > 17) {
      const j = (sp - 17) * 0.0022;
      c.position.x += (Math.random() - 0.5) * j;
      c.position.y += (Math.random() - 0.5) * j;
    }
    this.look.y += this.dip * 0.3;
    c.lookAt(this.look);
    this.look.y -= this.dip * 0.3;
    // in Kurven leicht mitneigen
    const rollT = r.mode === 'ground' ? Math.max(-0.055, Math.min(0.055, (r.turn ?? 0) * 0.0028)) : 0;
    this.roll += (rollT - this.roll) * Math.min(1, dt * 4);
    c.rotateZ(this.roll);
    this.punch = Math.max(0, this.punch - dt * 2);
    const fov = 60 + k * 17 + this.punch * 8 + narrow * 8;
    c.fov += (fov - c.fov) * Math.min(1, dt * 4);
    c.updateProjectionMatrix();
  }
}
