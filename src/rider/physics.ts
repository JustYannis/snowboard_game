// Fahrphysik (arcade): Carven, Absprung an Kanten und Coping, Landung, Grinds.
// Eine Taste: tippen = Ollie, halten = in die Hocke (Kraft laden), an der Kante loslassen = Perfect Pop.
import * as THREE from 'three';
import { G, SUBSTEP, BoardTier } from '../config';
import { Course, Rail, railClosest, railPoint } from '../world/course';
import { PIPE_DIM, SurfTag } from '../world/features';

export type Mode = 'ground' | 'air' | 'grind';
export type LaunchKind = 'kicker' | 'pipe' | 'bump' | 'ollie' | 'rail';

export interface Launch {
  kind: LaunchKind;
  big: boolean;
  perfect: boolean;
  charged: number;
  T: number;
  /** Drehung der Fahrtrichtung von Absprung bis Landung (rad) */
  dYaw: number;
}

export interface Landing {
  impact: number;
  onLandingZone: boolean;
  speed: number;
}

export interface InputState {
  steer: number;
  hold: boolean;
  brake: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpN = new THREE.Vector3(), tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3();
const pL = new THREE.Vector3(), pA = new THREE.Vector3(), pN = new THREE.Vector3();
const yawOf = (v: THREE.Vector3) => Math.atan2(v.x, v.z);
export const wrapPi = (a: number) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

export class RiderPhysics {
  pos = new THREE.Vector3(0, 0, -20);
  vel = new THREE.Vector3();
  normal = new THREE.Vector3(0, 1, 0);
  mode: Mode = 'ground';
  yaw = 0;
  steer = 0;
  charge = 0;
  holding = false;
  airT = 0;
  airTotal = 0;
  turnRate = 0;
  tag: SurfTag | null = null;
  frozen = true;
  /** Grind */
  rail: Rail | null = null;
  railD = 0;
  railDir = new THREE.Vector3(0, 0, 1);
  grindT = 0;
  private railCooldown = 0;
  private lastRail: Rail | null = null;
  private acc = 0;
  private popPending = -1; // Zeit seit Loslassen auf einer Rampe
  private popPower = 0;
  private lastRampT = 9;
  private lastRampTag: SurfTag | null = null;
  private airKind: LaunchKind = 'ollie';
  private lift = 0;
  private wasHolding = false;
  private holdTime = 0;

  onLaunch?: (l: Launch) => void;
  onLand?: (l: Landing) => void;
  onGrindStart?: (r: Rail) => void;
  onGrindEnd?: () => void;
  onBonk?: () => void;
  onOllie?: () => void;
  treeQuery?: (x: number, z: number) => { x: number; z: number; r: number }[];

  // Werte aus dem Board
  private quad = 0.0075;
  private ollie = 5.2;
  private chargePop = 2.6;

  constructor(private course: Course) {}

  setBoard(b: BoardTier) {
    this.quad = 0.0074 - 0.0028 * b.speed;
    this.ollie = 5.4 + 2.2 * b.pop;
    this.chargePop = 2.8 + 1.6 * b.pop;
  }

  setCourse(c: Course) {
    this.course = c;
  }

  get speed() {
    return this.vel.length();
  }

  /** An den Start setzen (steht still). */
  placeAt(x: number, z: number, yaw = 0) {
    this.pos.set(x, this.course.ground(x, z), z);
    this.vel.set(0, 0, 0);
    this.mode = 'ground';
    this.yaw = yaw;
    this.charge = 0;
    this.rail = null;
    this.course.normal(x, z, this.normal);
  }

  push(speed: number) {
    this.vel.set(Math.sin(this.yaw) * speed, 0, Math.cos(this.yaw) * speed);
  }

  update(dt: number, inp: InputState) {
    this.acc += dt;
    let n = 0;
    while (this.acc >= SUBSTEP && n < 12) {
      this.step(SUBSTEP, inp);
      this.acc -= SUBSTEP;
      n++;
    }
    if (n >= 12) this.acc = 0;
  }

  private step(dt: number, inp: InputState) {
    if (this.frozen) return;
    // Lenkung weich nachziehen
    this.steer += (inp.steer - this.steer) * Math.min(1, dt * 10);
    const pressed = inp.hold && !this.wasHolding;
    const released = !inp.hold && this.wasHolding;
    this.wasHolding = inp.hold;
    this.holding = inp.hold;
    if (inp.hold) this.holdTime += dt;
    if (pressed) this.holdTime = 0;
    this.railCooldown -= dt;
    this.lastRampT += dt;
    if (this.popPending >= 0) this.popPending += dt;

    if (this.mode === 'grind') return this.stepGrind(dt, released);
    if (this.mode === 'ground') this.stepGround(dt, inp, released);
    else this.stepAir(dt, inp);
    this.checkRails();
    this.checkTrees();
  }

  // ---------------------------------------------------------------- Boden

  private stepGround(dt: number, inp: InputState, released: boolean) {
    const c = this.course;
    const nrm = c.normal(this.pos.x, this.pos.z, tmpN);
    this.normal.lerp(nrm, Math.min(1, dt * 30)).normalize();
    const tag = c.tag(this.pos.x, this.pos.z);
    this.tag = tag;
    if (tag?.kind === 'ramp') {
      this.lastRampT = 0;
      this.lastRampTag = tag;
    }

    // Schwerkraft entlang der Fläche
    const gx = 0, gy = -G, gz = 0;
    const gn = gx * nrm.x + gy * nrm.y + gz * nrm.z;
    this.vel.x += (gx - nrm.x * gn) * dt;
    this.vel.y += (gy - nrm.y * gn) * dt;
    this.vel.z += (gz - nrm.z * gn) * dt;
    const vn = this.vel.dot(nrm);
    if (vn < 0) this.vel.addScaledVector(nrm, -vn);

    let sp = this.vel.length();
    // Lenken: Geschwindigkeit um die Flächennormale drehen
    const turn = 2.15 * (sp < 6 ? 1.3 : 1);
    let w = -this.steer * turn;
    // in der Halfpipe wählt Lenken nur die Wand; Schwerkraft und Schwung machen den Rest
    if ((tag?.kind === 'pipe' || tag?.kind === 'coping') && tag.pc !== undefined) w *= 0.1;
    if (Math.abs(inp.steer) < 0.05 && !tag) {
      // ohne Eingabe sanft Richtung Falllinie
      const fall = Math.atan2(c.cx(this.pos.z + 6) - c.cx(this.pos.z), 6);
      const d = wrapPi(fall - yawOf(this.vel));
      w += Math.max(-0.5, Math.min(0.5, d * 0.8));
    }
    // nie bergauf drehen: Fahrtrichtung bleibt innerhalb ±77° der Falllinie (außer in der Halfpipe)
    const pipeZone = tag?.kind === 'pipe' || tag?.kind === 'coping';
    if (!pipeZone && sp > 0.5) {
      const fallY = Math.atan2(c.cx(this.pos.z + 6) - c.cx(this.pos.z), 6);
      const dv = wrapPi(yawOf(this.vel) - fallY);
      const lim = 1.35;
      if (Math.abs(dv) > lim) {
        if (Math.sign(w) === Math.sign(dv)) w = 0;
        w -= Math.sign(dv) * Math.min(3, (Math.abs(dv) - lim) * 8 + 0.4);
      }
    }
    // Rail-Magnet: wer grob auf eine Rail zufährt, wird sanft auf die Linie gezogen
    if (!pipeZone && sp > 5) w += this.railMagnet(inp);
    if (sp > 0.5) {
      tmpQ.setFromAxisAngle(nrm, w * dt);
      this.vel.applyQuaternion(tmpQ);
    }
    this.turnRate = w;

    // Widerstand, Carve-Verlust, Bremse
    const lin = 0.05 + (inp.brake ? 1.6 : 0);
    let drag = (lin + this.quad * sp) * sp + Math.abs(this.steer) * 0.06 * sp;
    // Hocke beschleunigt minimal (tuck)
    if (this.holding) drag *= 0.85;
    if (sp > 0.01) this.vel.multiplyScalar(Math.max(0, sp - drag * dt) / sp);
    sp = this.vel.length();

    // Anschieben, wenn man fast steht
    const inPipe = tag?.kind === 'pipe' || tag?.kind === 'coping';
    if (sp < 8 && !inPipe && !inp.brake) {
      const dir = tmpV.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      dir.addScaledVector(nrm, -dir.dot(nrm)).normalize();
      this.vel.addScaledVector(dir, 5 * dt);
    }
    // Schanzen-Hilfe: an der Kante hat man immer die richtige Geschwindigkeit
    if (tag?.kind === 'ramp' && tag.design) {
      const want = tag.design;
      if (sp < want) this.vel.multiplyScalar(Math.min(want, sp + (want - sp) * Math.min(1, dt * 7) + 6 * dt) / Math.max(sp, 0.1));
      else if (sp > want + 0.5) this.vel.multiplyScalar((sp - (sp - want - 0.5) * Math.min(1, dt * 10)) / sp);
      // auf der Rampe gerade ausrichten (verzeiht schräges Anfahren)
      const fall = Math.atan2(c.cx(this.pos.z + 2) - c.cx(this.pos.z), 2);
      const d = wrapPi(fall - yawOf(this.vel));
      tmpQ.setFromAxisAngle(nrm, Math.max(-1, Math.min(1, d * 2.2)) * dt);
      this.vel.applyQuaternion(tmpQ);
    }
    // Halfpipe-Hilfe: wer quer fährt, bekommt genug Schwung bis über die Kante;
    // das Tempo entlang der Pipe bleibt gemäßigt, damit man viele Hits schafft
    if (inPipe && tag!.pc !== undefined) {
      this.pipeFrame(tag!.pc);
      const lat = this.vel.dot(pL);
      const along = this.vel.dot(pA);
      const u = this.pos.x - c.cx(this.pos.z) - tag!.pc;
      let nl = lat;
      if (Math.abs(lat) < 3 && Math.abs(this.steer) > 0.3) nl = -Math.sign(this.steer) * 3;
      else if (Math.abs(u) < 6.2 && Math.abs(lat) > 1.5) nl = lat + (14.5 * Math.sign(lat) - lat) * Math.min(1, dt * 5);
      const na = along > 10 ? along + (10 - along) * Math.min(1, dt * 2.5) : along < 6 ? along + (6 - along) * Math.min(1, dt * 3) : along;
      this.vel.addScaledVector(pL, nl - lat).addScaledVector(pA, na - along);
      const vn2 = this.vel.dot(nrm);
      this.vel.addScaledVector(nrm, -vn2);
      // an der Wand nach oben: genug Schwung, um mit ~8.5 m/s über die Kante zu kommen
      const { fw, R, th } = PIPE_DIM;
      const dw = Math.abs(u) - fw / 2;
      if (dw > 0 && dw < R * Math.sin(th)) {
        const along2 = this.vel.dot(pA);
        const cross = tmpV.copy(this.vel).addScaledVector(pA, -along2);
        const cs = cross.length();
        const outward = this.vel.dot(pL) * Math.sign(u) > 0 && cross.dot(pN) > 0;
        if (outward && cs > 4) {
          const h = R - Math.sqrt(R * R - dw * dw);
          const need = Math.sqrt(8.5 * 8.5 + 2 * G * Math.max(0, R * (1 - Math.cos(th)) - h));
          if (cs < need) {
            const ncs = cs + (need - cs) * Math.min(1, dt * 10);
            this.vel.copy(pA).multiplyScalar(along2).addScaledVector(cross, ncs / cs);
          }
        }
      }
    } else if (inPipe && sp < 14) this.vel.multiplyScalar((sp + 5 * dt) / Math.max(sp, 0.1));

    // Kraft laden
    if (this.holding) this.charge = Math.min(1, this.charge + dt * 1.8);

    // Coping: senkrecht zum Hang raus, leicht nach innen; Tempo entlang der Pipe bleibt
    if (tag?.kind === 'coping' && tag.pc !== undefined && nrm.y < 0.6) {
      this.pipeFrame(tag.pc);
      const out = tag.out ?? 1;
      if (this.vel.dot(pL) * out > 2) {
        const along = this.vel.dot(pA);
        const up = tmpV.copy(this.vel).addScaledVector(pA, -along).length();
        this.vel.copy(pA).multiplyScalar(along).addScaledVector(pN, up).addScaledVector(pL, -out * 0.7);
        this.launch('pipe', false, false, 0);
        return;
      }
    }

    // Loslassen: Ollie, auf der Rampe kurz warten, ob die Kante kommt
    if (released) {
      const power = this.holdTime < 0.18 ? 0.25 : this.charge;
      if (tag?.kind === 'ramp') {
        this.popPending = 0;
        this.popPower = power;
      } else {
        this.doOllie(power, nrm);
        return;
      }
    }
    if (this.popPending > 0.16) {
      // Kante kam nicht: normaler Ollie
      this.popPending = -1;
      this.doOllie(this.popPower, nrm);
      return;
    }

    // Bewegen
    this.pos.addScaledVector(this.vel, dt);
    const hg = c.ground(this.pos.x, this.pos.z);
    const gap = this.pos.y - hg;
    if (gap <= 0) {
      this.pos.y = hg;
      const n2 = c.normal(this.pos.x, this.pos.z, tmpP);
      const v2 = this.vel.dot(n2);
      if (v2 < 0) {
        const s0 = this.vel.length();
        this.vel.addScaledVector(n2, -v2).setLength(s0 * 0.999);
      }
    } else {
      const stick = 0.05 + sp * 0.0035;
      const fromRamp = this.lastRampT < 0.05;
      // Kuppen: biegt der Boden schneller weg, als die Schwerkraft nachzieht, hebt man ab
      const pull = 0.5 * G * Math.max(0.2, nrm.y) * dt * dt;
      this.lift = gap > pull * 1.3 ? this.lift + 1 : 0;
      const crest = this.lift >= 4 && sp > 6;
      if (gap < stick && !(fromRamp && gap > 0.02) && !crest) {
        this.pos.y = hg;
        const n2 = c.normal(this.pos.x, this.pos.z, tmpP);
        const v2 = this.vel.dot(n2);
        if (v2 > 0) {
          const s0 = this.vel.length();
          this.vel.addScaledVector(n2, -v2).setLength(s0);
        }
      } else {
        const kick = fromRamp && this.lastRampTag;
        this.launch(kick ? 'kicker' : 'bump', !!(kick && this.lastRampTag?.big), false, 0);
        return;
      }
    }
    if (sp > 0.5) this.yaw = yawOf(this.vel);
  }

  private doOllie(power: number, nrm: THREE.Vector3) {
    const k = this.ollie * (0.7 + 0.5 * power);
    this.vel.addScaledVector(nrm, k);
    this.pos.addScaledVector(nrm, 0.05);
    this.onOllie?.();
    this.launch('ollie', false, false, power);
  }

  private launch(kind: LaunchKind, big: boolean, perfect: boolean, charged: number) {
    this.airKind = kind;
    this.lift = 0;
    // Absprung an einer Kicker-Kante: Hocke oder Perfect Pop geben Extra-Höhe
    if (kind === 'kicker') {
      const n = this.normal;
      if (this.popPending >= 0 && this.popPending < 0.16) {
        this.vel.addScaledVector(n, this.ollie * (0.75 + 0.35 * this.popPower));
        perfect = true;
        charged = this.popPower;
      } else if (this.holding && this.charge > 0.25) {
        this.vel.addScaledVector(n, this.chargePop * this.charge);
        charged = this.charge;
      }
      const target = this.lastRampTag?.landS;
      if (target) this.aimLanding(target);
    }
    this.popPending = -1;
    this.charge = 0;
    this.mode = 'air';
    this.airT = 0;
    const pred = this.predict();
    this.airTotal = pred.T;
    this.onLaunch?.({ kind, big, perfect, charged, T: pred.T, dYaw: wrapPi(pred.yaw - yawOf(this.vel)) });
  }

  /** Achsen der Halfpipe hier: quer (pL, waagrecht), entlang (pA, mit Gefälle), Hang-Normale (pN). */
  private pipeFrame(pc: number) {
    const c = this.course, z = this.pos.z;
    const x0 = c.cx(z - 1) + pc, x1 = c.cx(z + 1) + pc;
    pA.set(x1 - x0, c.groundBase(x1, z + 1) - c.groundBase(x0, z - 1), 2).normalize();
    pL.set(pA.z, 0, -pA.x).normalize();
    pN.crossVectors(pA, pL);
    if (pN.y < 0) pN.negate();
    pN.normalize();
  }

  /** Landehilfe: Horizontaltempo so wählen, dass man im Sweet Spot der Landung aufkommt. */
  private aimLanding(targetS: number) {
    const hx = this.vel.x, hz = this.vel.z;
    let lo = 0.35, hi = 1.6;
    for (let i = 0; i < 14; i++) {
      const k = (lo + hi) / 2;
      this.vel.x = hx * k;
      this.vel.z = hz * k;
      if (this.predict().z < targetS) lo = k;
      else hi = k;
    }
    const k = (lo + hi) / 2;
    this.vel.x = hx * k;
    this.vel.z = hz * k;
  }

  /** Flugbahn vorausrechnen: Flugzeit und Fahrtrichtung bei der Landung. */
  predict() {
    const c = this.course;
    const p = tmpP.copy(this.pos), v = tmpV.copy(this.vel);
    const dt = 1 / 60;
    let t = 0;
    for (let i = 0; i < 480; i++) {
      v.y -= G * dt;
      v.multiplyScalar(1 - 0.0016 * v.length() * dt);
      p.addScaledVector(v, dt);
      t += dt;
      if (t > 0.05 && p.y <= c.ground(p.x, p.z)) break;
    }
    return { T: t, yaw: yawOf(v), z: p.z };
  }

  // ---------------------------------------------------------------- Luft

  private stepAir(dt: number, inp: InputState) {
    const c = this.course;
    this.airT += dt;
    this.vel.y -= G * dt;
    const sp = this.vel.length();
    this.vel.multiplyScalar(1 - 0.0016 * sp * dt);
    // leichte Luftsteuerung (nicht in der Halfpipe: dort landet man immer an der Wand)
    if (Math.abs(inp.steer) > 0.05 && this.airKind !== 'pipe') {
      tmpQ.setFromAxisAngle(UP, -inp.steer * 0.45 * dt);
      this.vel.applyQuaternion(tmpQ);
    }
    this.pos.addScaledVector(this.vel, dt);
    const hg = c.ground(this.pos.x, this.pos.z);
    if (this.pos.y <= hg && this.airT > 0.04) {
      this.pos.y = hg;
      const n = c.normal(this.pos.x, this.pos.z, tmpN);
      this.normal.copy(n);
      const vn = this.vel.dot(n);
      const impact = Math.max(0, -vn);
      if (vn < 0) this.vel.addScaledVector(n, -vn);
      // Landen kostet kaum Tempo: einen Teil des Aufpralls in Fahrt umwandeln
      const keep = this.vel.length();
      const boost = Math.min(4, impact * 0.25);
      if (keep > 0.5) this.vel.setLength(keep + boost);
      const tag = c.tag(this.pos.x, this.pos.z);
      this.mode = 'ground';
      this.yaw = yawOf(this.vel);
      this.onLand?.({ impact, onLandingZone: tag?.kind === 'land' || tag?.kind === 'pipe' || tag?.kind === 'coping', speed: this.vel.length() });
    } else if (this.airT % 0.25 < dt) {
      // Vorhersage nachführen (Luftsteuerung)
      this.airTotal = this.airT + this.predict().T;
    }
  }

  // ---------------------------------------------------------------- Rails

  private railMagnet(inp: InputState) {
    const vy = yawOf(this.vel);
    for (const r of this.course.railsAhead(this.pos.x, this.pos.z)) {
      const s0 = r.segs[0];
      const dl = Math.hypot(s0.d.x, s0.d.z) || 1;
      const ux = s0.d.x / dl, uz = s0.d.z / dl;
      const px = this.pos.x - s0.a.x, pz = this.pos.z - s0.a.z;
      const along = px * ux + pz * uz;
      if (along < -11 || along > 0.5) continue;
      const lat = px * uz - pz * ux;
      if (Math.abs(lat) > 3) continue;
      const tx = s0.a.x + ux * (along + 5), tz = s0.a.z + uz * (along + 5);
      const d = wrapPi(Math.atan2(tx - this.pos.x, tz - this.pos.z) - vy);
      if (Math.abs(d) > 0.75) continue;
      // Spieler lenkt deutlich weg: in Ruhe lassen
      if (inp.steer * d > 0.35) continue;
      return Math.max(-2.2, Math.min(2.2, d * 4));
    }
    return 0;
  }

  private checkRails() {
    if (this.railCooldown > 0 || this.mode === 'grind') return;
    const sp = this.vel.length();
    if (sp < 4) return;
    const rails = this.course.railsNear(this.pos.x, this.pos.z);
    for (const r of rails) {
      if (r === this.lastRail && this.railCooldown > -0.6) continue;
      const cl = railClosest(r, this.pos.x, this.pos.z);
      const reach = r.kind === 'box' ? 1.15 : 1.0;
      if (cl.dist > reach) continue;
      if (cl.d > r.total - 1.5) continue;
      const dy = this.pos.y - cl.y;
      if (dy < -1.6 || dy > 0.9) continue;
      const vh = Math.hypot(this.vel.x, this.vel.z);
      const al = (this.vel.x * cl.dirX + this.vel.z * cl.dirZ) / Math.max(0.01, vh * Math.hypot(cl.dirX, cl.dirZ));
      if (al < 0.72) continue;
      if (this.mode === 'air' && dy > 0.2 && this.vel.y > 1) continue;
      this.mode = 'grind';
      this.rail = r;
      this.railD = cl.d;
      this.grindT = 0;
      this.vel.setLength(Math.max(10, sp * al));
      this.charge = 0;
      this.popPending = -1;
      this.onGrindStart?.(r);
      return;
    }
  }

  private stepGrind(dt: number, released: boolean) {
    const r = this.rail!;
    this.grindT += dt;
    railPoint(r, this.railD, this.pos, this.railDir);
    let sp = this.vel.length();
    sp += -this.railDir.y * G * dt - 0.6 * dt;
    sp = Math.max(9, Math.min(26, sp));
    this.railD += sp * dt;
    railPoint(r, this.railD, this.pos, this.railDir);
    this.vel.copy(this.railDir).multiplyScalar(sp);
    this.normal.lerp(UP, Math.min(1, dt * 10));
    this.yaw = yawOf(this.vel);
    const end = this.railD >= r.total - 0.02;
    if (released || end) {
      this.vel.y += released ? this.ollie * 0.95 : 3.4;
      this.pos.y += 0.05;
      this.mode = 'air';
      this.onGrindEnd?.();
      this.lastRail = r;
      this.rail = null;
      this.railCooldown = 0.35;
      if (released) this.onOllie?.();
      this.launch('rail', false, false, 0);
    }
  }

  // ---------------------------------------------------------------- Bäume

  private checkTrees() {
    if (!this.treeQuery || this.mode === 'grind') return;
    const trees = this.treeQuery(this.pos.x, this.pos.z);
    for (const t of trees) {
      const dx = this.pos.x - t.x, dz = this.pos.z - t.z;
      const d = Math.hypot(dx, dz);
      const r = t.r + 0.35;
      if (d < r && this.pos.y < this.course.groundBase(t.x, t.z) + 5) {
        const nx = dx / (d || 1), nz = dz / (d || 1);
        this.pos.x = t.x + nx * r;
        this.pos.z = t.z + nz * r;
        const vn = this.vel.x * nx + this.vel.z * nz;
        if (vn < 0) {
          this.vel.x -= 1.6 * vn * nx;
          this.vel.z -= 1.6 * vn * nz;
        }
        this.vel.multiplyScalar(0.6);
        this.onBonk?.();
      }
    }
  }
}
