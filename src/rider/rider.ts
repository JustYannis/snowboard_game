// Fahrer = Physik + Figur + Tricks. Rechnet die sichtbare Ausrichtung (Carven, Spins, Flips, Grinds).
import * as THREE from 'three';
import { Course } from '../world/course';
import { RiderPhysics, InputState, wrapPi } from './physics';
import { RiderRig, COM } from './rig';
import { TrickRunner } from './tricks';

const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), tmpM = new THREE.Matrix4();
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3();

export class Rider {
  phys: RiderPhysics;
  rig = new RiderRig();
  tricks = new TrickRunner();
  quat = new THREE.Quaternion();
  boardUp = new THREE.Vector3(0, 1, 0);
  side = new THREE.Vector3(1, 0, 0);
  lean = 0;
  standing = true;
  private launchYaw = 0;
  private launchQuat = new THREE.Quaternion();
  private switchOff = 0; // Sichtbare 180° nach Switch-Landung, dreht sich zurück
  private grindYaw = 0;
  private bailRoll = 0;
  private bailDir = 1;

  /** Sturz auslösen (Physik + Darstellung). */
  bail() {
    this.phys.bail();
    this.bailDir = Math.random() < 0.5 ? 1 : -1;
    this.switchOff = 0;
    this.tricks.plan = null;
  }

  /**
   * Fehler bei der Landung: yaw = Winkel zwischen Board und Fahrtrichtung in der Landefläche
   * (0..90°, Switch zählt als gerade), tilt = Board nicht waagrecht (Salto nicht fertig).
   */
  landingError() {
    const p = this.phys;
    const n = p.normal;
    const fwd = tmpA.set(0, 0, 1).applyQuaternion(this.quat);
    fwd.addScaledVector(n, -fwd.dot(n));
    const v = tmpC.copy(p.vel).addScaledVector(n, -p.vel.dot(n));
    let yaw = 0;
    if (fwd.lengthSq() > 1e-4 && v.lengthSq() > 1e-2) {
      const c = fwd.normalize().dot(v.normalize());
      yaw = Math.acos(Math.min(1, Math.abs(c)));
    }
    const up = tmpB.set(0, 1, 0).applyQuaternion(this.quat);
    const t = Math.acos(Math.max(-1, Math.min(1, up.y)));
    const tilt = t > Math.PI / 2 ? Math.PI : t * 0.8;
    return { yaw, tilt };
  }

  constructor(course: Course, scene: THREE.Scene) {
    this.phys = new RiderPhysics(course);
    // an der Pipe-Wand umgedreht: sichtbar weich um 180° mitdrehen
    this.phys.onFakie = () => {
      this.switchOff = -Math.PI;
    };
    scene.add(this.rig.root);
  }

  get pos() {
    return this.phys.pos;
  }

  onLaunched(spinRand: () => number) {
    const l = this.phys;
    this.launchYaw = Math.atan2(l.vel.x, l.vel.z);
    this.launchQuat.copy(this.quat);
    void spinRand;
  }

  onLanded(switchLanding: boolean) {
    this.switchOff = switchLanding ? Math.PI : 0;
    this.rig.squash = 1;
  }

  onGrind(name: string) {
    this.grindYaw = name === 'Boardslide' || name === 'Lipslide' || name === 'Rainbow' ? Math.PI / 2 : name === 'Long Box' ? 0.25 : 0;
  }

  update(dt: number, inp: InputState, mode: 'menu' | 'ride') {
    const p = this.phys;
    if (mode === 'ride') p.update(dt, inp);
    const target = tmpQ;
    if (p.mode === 'air' && this.tricks.plan) {
      this.tricks.update(dt, p.airTotal, inp.hold);
      const plan = this.tricks.plan;
      const t = this.tricks;
      // Basis: Fahrtrichtung (folgt der Luftsteuerung; in der Pipe die beim Absprung), Board waagrecht
      const baseYaw = plan.kind === 'pipe' ? this.launchYaw : Math.atan2(p.vel.x, p.vel.z);
      target.setFromAxisAngle(UP, baseYaw + this.switchOff);
      const spin = t.spinAngle();
      if (plan.cork) {
        const fullTurns = Math.floor(Math.abs(plan.spin) / (Math.PI * 2)) * Math.PI * 2 * Math.sign(plan.spin);
        const frac = plan.spin === 0 ? 0 : (spin - t.extra) / plan.spin;
        const rest = (plan.spin - fullTurns) * frac + t.extra;
        target.multiply(tmpQ2.setFromAxisAngle(UP, rest));
        const axis = tmpA.set(0.55, 0.83, 0).normalize();
        target.multiply(tmpQ2.setFromAxisAngle(axis, fullTurns * frac));
      } else {
        target.multiply(tmpQ2.setFromAxisAngle(UP, spin));
      }
      if (plan.flips) target.multiply(tmpQ2.setFromAxisAngle(X, t.flipAngle()));
      // Absprung: kurz aus der Rampen-Neigung herausdrehen
      const blend = Math.min(1, p.airT / 0.22);
      tmpQ2.copy(this.launchQuat).slerp(target, blend);
      this.quat.copy(tmpQ2);
    } else if (p.mode === 'grind') {
      const fwd = tmpA.set(p.vel.x, 0, p.vel.z).normalize();
      const yaw = Math.atan2(fwd.x, fwd.z) + this.grindYaw;
      target.setFromAxisAngle(UP, yaw);
      this.quat.slerp(target, Math.min(1, dt * 18));
    } else {
      // Boden: Board liegt auf der Fläche, zeigt in Board-Richtung (yaw), kippt in die Kurve
      const n = p.normal;
      let fwd = tmpA.copy(p.heading);
      fwd.addScaledVector(n, -fwd.dot(n));
      if (fwd.lengthSq() < 1e-6) fwd.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)).addScaledVector(n, -Math.sin(p.yaw) * n.x - Math.cos(p.yaw) * n.z);
      fwd.normalize();
      const right = tmpB.crossVectors(n, fwd).normalize();
      fwd = tmpC.crossVectors(right, n).normalize();
      tmpM.makeBasis(right, n, fwd);
      target.setFromRotationMatrix(tmpM);
      const sp = p.speed;
      const want = Math.max(-0.7, Math.min(0.7, p.turnRate * sp * 0.035));
      this.lean += (want - this.lean) * Math.min(1, dt * 8);
      target.multiply(tmpQ2.setFromAxisAngle(tmpA.set(0, 0, 1), -this.lean));
      if (this.switchOff !== 0) {
        this.switchOff *= Math.max(0, 1 - dt * 7);
        if (Math.abs(this.switchOff) < 0.02) this.switchOff = 0;
      }
      target.multiply(tmpQ2.setFromAxisAngle(UP, this.switchOff));
      // Sturz: seitlich überschlagen, liegen bleiben, aufstehen
      this.bailRoll = 0;
      if (p.bailT > 0) {
        const el = 1.35 - p.bailT;
        const lieA = Math.PI / 2 * this.bailDir;
        if (el < 0.55) this.bailRoll = (el / 0.55) * (Math.PI * 2 * this.bailDir + lieA);
        else if (p.bailT > 0.35) this.bailRoll = lieA;
        else this.bailRoll = lieA * (p.bailT / 0.35);
        target.multiply(tmpQ2.setFromAxisAngle(tmpB.set(0, 0, 1), this.bailRoll));
        this.quat.copy(target);
      } else this.quat.slerp(target, mode === 'menu' ? 1 : Math.min(1, dt * 16));
    }

    // Figur an den Drehpunkt setzen
    const r = this.rig.root;
    this.boardUp.set(0, 1, 0).applyQuaternion(this.quat);
    this.side.set(1, 0, 0).applyQuaternion(this.quat);
    const comDir = p.mode === 'air' ? UP : this.boardUp;
    if (p.bailT > 0) r.position.copy(p.pos).addScaledVector(UP, 0.22 + 0.4 * Math.abs(Math.cos(this.bailRoll)));
    else r.position.copy(p.pos).addScaledVector(comDir, COM);
    r.quaternion.copy(this.quat);

    const rigMode = mode === 'menu' ? 'stand' : p.bailT > 0.3 ? 'bail' : p.mode === 'air' ? 'air' : p.mode === 'grind' ? 'grind' : p.holding ? 'crouch' : 'ride';
    this.rig.update(dt, {
      mode: rigMode,
      grab: this.tricks.plan?.grab ?? null,
      grabW: this.tricks.grabWeight(),
      charge: p.charge,
      lean: this.lean,
      speed: p.speed,
    });
  }

  /** Landung war "switch" (rückwärts)? */
  isSwitchLanding() {
    const p = this.phys;
    const fwd = tmpA.set(0, 0, 1).applyQuaternion(this.quat);
    const vy = Math.atan2(p.vel.x, p.vel.z);
    const by = Math.atan2(fwd.x, fwd.z);
    return Math.abs(wrapPi(by - vy)) > Math.PI / 2;
  }
}
