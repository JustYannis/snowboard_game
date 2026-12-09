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
      // langsame Fahrt um den Fahrer am Start, schräg von vorn; auf breiten Bildschirmen steht
      // der Fahrer rechts, damit links Platz fürs Menü bleibt
      const a = -0.95 + Math.sin(this.t * 0.16) * 0.28;
      const want = new THREE.Vector3(r.pos.x + Math.sin(a) * 5.4, r.pos.y + 1.9, r.pos.z + Math.cos(a) * 5.4);
      this.pos.lerp(want, this.first ? 1 : Math.min(1, dt * 2));
      const off = c.aspect > 1.2 ? 1.25 : 0;
      const lookWant = new THREE.Vector3(r.pos.x - Math.cos(a) * off, r.pos.y + 0.95, r.pos.z + Math.sin(a) * off);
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
      target = r.speed > 2 ? lerpAngle(r.fallYaw, velYaw, 0.6) : r.fallYaw;
      this.airYaw = target;
    }
    this.yaw = this.first ? target : lerpAngle(this.yaw, target, Math.min(1, dt * 2.6));
    const sp = r.speed;
    const k = Math.max(0, Math.min(1, (sp - 8) / 18));
    const dist = 6.2 + k * 2.3 + (r.mode === 'air' ? 1.2 : 0);
    const wantH = 3.3 + k * 1.0 + (r.mode === 'air' ? 0.6 : 0);
    this.height += (wantH - this.height) * Math.min(1, dt * 2);
    const bx = -Math.sin(this.yaw), bz = -Math.cos(this.yaw);
    const want = new THREE.Vector3(r.pos.x + bx * dist, r.pos.y + this.height, r.pos.z + bz * dist);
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
    const lookWant = new THREE.Vector3(r.pos.x - bx * 5.5, r.pos.y + 0.5, r.pos.z - bz * 5.5);
    if (this.first) this.look.copy(lookWant);
    else this.look.lerp(lookWant, Math.min(1, dt * 8));
    this.first = false;

    c.position.copy(this.pos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const s = this.shake * this.shake * 0.35;
      c.position.x += (Math.random() - 0.5) * s;
      c.position.y += (Math.random() - 0.5) * s;
    }
    c.lookAt(this.look);
    this.punch = Math.max(0, this.punch - dt * 2);
    const fov = 60 + k * 17 + this.punch * 8;
    c.fov += (fov - c.fov) * Math.min(1, dt * 4);
    c.updateProjectionMatrix();
  }
}
