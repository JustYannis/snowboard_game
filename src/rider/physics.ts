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
  /** Kicker-Größe beim Absprung von einer Schanze */
  size?: string;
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
const pL = new THREE.Vector3(), pA = new THREE.Vector3(), pN = new THREE.Vector3(), pT = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpH = new THREE.Vector3();
const yawOf = (v: THREE.Vector3) => Math.atan2(v.x, v.z);
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const NO_INPUT: InputState = { steer: 0, hold: false, brake: false };
export const wrapPi = (a: number) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

export class RiderPhysics {
  pos = new THREE.Vector3(0, 0, -20);
  vel = new THREE.Vector3();
  normal = new THREE.Vector3(0, 1, 0);
  /** Board-Richtung auf der Fläche (für die Darstellung, auch an den Pipe-Wänden eindeutig) */
  heading = new THREE.Vector3(0, 0, 1);
  mode: Mode = 'ground';
  yaw = 0;
  steer = 0;
  charge = 0;
  holding = false;
  airT = 0;
  airTotal = 0;
  turnRate = 0;
  /** Rutschwinkel zwischen Board und Fahrtrichtung (rad) */
  slip = 0;
  /** > 0: gestürzt, keine Kontrolle */
  bailT = 0;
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
  private brakeSide = 0;
  private wasHolding = false;
  private holdTime = 0;
  private slamAcc = 0;

  onLaunch?: (l: Launch) => void;
  onLand?: (l: Landing) => void;
  onGrindStart?: (r: Rail) => void;
  onGrindEnd?: () => void;
  onBonk?: () => void;
  /** am Boden gegen eine steile Wand gefahren */
  onSlam?: () => void;
  onOllie?: () => void;
  /** Fahrt hat sich an der Pipe-Wand umgedreht: Board um 180° mitdrehen */
  onFakie?: (dir: number) => void;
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
    this.bailT = 0;
    this.slip = 0;
    this.heading.set(Math.sin(yaw), 0, Math.cos(yaw));
    this.course.normal(x, z, this.normal);
  }

  /** Sturz: kurz keine Kontrolle, rutscht aus. */
  bail() {
    this.bailT = 1.35;
    this.charge = 0;
    this.popPending = -1;
    this.holding = false;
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
    if (this.bailT > 0) {
      this.bailT -= dt;
      inp = NO_INPUT;
      if (this.bailT <= 0) {
        this.bailT = 0;
        this.wasHolding = false;
        this.yaw = yawOf(this.vel);
      }
    }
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
    const pipeZone = tag?.kind === 'pipe' || tag?.kind === 'coping';
    const inPipe = pipeZone && tag!.pc !== undefined;
    const bailing = this.bailT > 0;
    // In der Pipe zählt die Richtung in der Fläche: entlang der Pipe (pA) und quer über den Querschnitt (pT).
    // yaw = Pipe-Richtung + Winkel in der Fläche; im flachen Boden ist das genau der normale yaw.
    let pipeYaw = 0;
    if (inPipe) {
      this.pipeFrame(tag!.pc!);
      pipeYaw = yawOf(pA);
      pT.crossVectors(nrm, pA).normalize();
    }
    const velY = sp > 0.4 ? (inPipe ? pipeYaw + Math.atan2(this.vel.dot(pT), this.vel.dot(pA)) : yawOf(this.vel)) : this.yaw;

    // Board-Richtung (yaw) lenken: langsam wendig, schnell träger
    const k = clamp((sp - 5) / 20, 0, 1);
    const steering = Math.abs(inp.steer) > 0.05;
    let w = -this.steer * (2.7 - 1.15 * k);
    // ohne Eingabe legt sich das Board in die Fahrtrichtung;
    // fast im Stand dreht es sich hangabwärts, damit man nirgends hängen bleibt
    if (!steering) {
      let aim = velY;
      if (sp < 2.5 && !pipeZone && Math.hypot(nrm.x, nrm.z) > 0.02) aim = Math.atan2(nrm.x, nrm.z);
      w += clamp(wrapPi(aim - this.yaw) * 3.5, -3, 3);
    }
    if (inPipe && sp > 1.5 && !bailing) {
      // Wand hoch, Schwung weg, wieder runter: Board dreht mit (Fakie-Wechsel statt Rutschen)
      const d = wrapPi(velY - this.yaw);
      if (Math.abs(d) > 2.3) {
        this.yaw = wrapPi(this.yaw + Math.PI);
        this.onFakie?.(Math.sign(d));
      }
    }
    // Bremsen: Board quer stellen
    if (inp.brake && sp > 2) {
      if (!this.brakeSide) this.brakeSide = Math.sign(-this.steer) || (wrapPi(this.yaw - velY) >= 0 ? 1 : -1);
      w = clamp(wrapPi(velY + this.brakeSide * 1.3 - this.yaw) * 8, -5, 5);
    } else this.brakeSide = 0;
    this.yaw = wrapPi(this.yaw + w * dt);
    // nie bergauf: Board bleibt innerhalb ±83° der Falllinie (außer in der Halfpipe)
    if (!pipeZone) {
      const fallY = Math.atan2(c.cx(this.pos.z + 6) - c.cx(this.pos.z), 6);
      const dv = wrapPi(this.yaw - fallY);
      const lim = 1.45;
      if (Math.abs(dv) > lim) this.yaw = wrapPi(this.yaw - Math.sign(dv) * Math.min(Math.abs(dv) - lim, 3 * dt));
    }
    this.turnRate = w;

    // Board-Richtung in der Fläche
    const h = tmpH;
    if (inPipe) {
      const a = this.yaw - pipeYaw;
      h.copy(pA).multiplyScalar(Math.cos(a)).addScaledVector(pT, Math.sin(a));
    } else h.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    h.addScaledVector(nrm, -h.dot(nrm));
    if (h.lengthSq() < 1e-6) h.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    h.normalize();
    this.heading.copy(h);

    // Grip: die Fahrt folgt dem Board. Kleiner Rutschwinkel = Carven (kein Tempoverlust),
    // großer Rutschwinkel = Rutschen (bremst, staubt)
    if (sp > 0.3) {
      const side = tmpP.crossVectors(nrm, h).normalize();
      const vf = this.vel.dot(h), vs = this.vel.dot(side);
      this.slip = Math.atan2(Math.abs(vs), Math.abs(vf) + 0.01);
      const grip = bailing ? 1.2 : inPipe ? 10 : 8.5 - 2.5 * k;
      const vsNew = vs * Math.exp(-grip * dt);
      this.vel.addScaledVector(side, vsNew - vs);
      const cur = this.vel.length();
      const keep = bailing ? 0 : clamp(1 - (this.slip - 0.22) / 0.45, 0, 1);
      if (cur > 0.01) this.vel.multiplyScalar((cur + (sp - cur) * keep) / cur);
    } else this.slip = 0;

    // Widerstand, Bremse, Sturz
    const lin = 0.05 + (inp.brake ? 0.6 : 0) + (bailing ? 1.4 : 0);
    let drag = (lin + this.quad * sp) * sp + this.slip * 1.2 * sp * (bailing ? 0 : 1);
    // Hocke beschleunigt minimal (tuck)
    if (this.holding) drag *= 0.85;
    if (sp > 0.01) this.vel.multiplyScalar(Math.max(0, sp - drag * dt) / sp);
    sp = this.vel.length();

    // Anschieben, wenn man fast steht
    if (sp < 8 && !pipeZone && !inp.brake && !bailing) {
      this.vel.addScaledVector(h, 5 * dt);
    }
    // Anlauf-Hilfe: das Tempo an der Kante liegt nahe am Sollwert der Schanze (nur Betrag, keine Richtung)
    if (tag?.kind === 'ramp' && tag.design && !bailing && sp > 3) {
      const want = tag.design;
      if (sp < want - 0.5) this.vel.multiplyScalar((sp + (want - 0.5 - sp) * Math.min(1, dt * 4)) / sp);
      else if (sp > want + 1.2) this.vel.multiplyScalar((sp - (sp - want - 1.2) * Math.min(1, dt * 5)) / sp);
    }
    // Halfpipe: man lenkt selbst. Die Pipe hilft nur beim Schwung (wie Pumpen):
    // wer ziemlich direkt die Wand hochfährt, kommt über die Kante; Halten lädt eine höhere Air
    if (inPipe && !bailing) {
      const along = this.vel.dot(pA);
      if (along > 10.5) this.vel.addScaledVector(pA, (10.5 - along) * Math.min(1, dt * 2.5));
      const u = this.pos.x - c.cx(this.pos.z) - tag!.pc!;
      const { fw, R, th } = PIPE_DIM;
      const dw = Math.abs(u) - fw / 2;
      // im Ein- und Auslauf (Wand noch flach) kein Schwung: sonst fliegt man seitlich raus
      const pf = clamp(((tag!.pf ?? 1) - 0.75) / 0.2, 0, 1);
      if (dw > 0 && dw < R * Math.sin(th)) {
        // Tempo quer über den Querschnitt (in der Fläche); aufwärts, wenn es zur Kante zeigt
        const vt = this.vel.dot(pT);
        const upward = vt * Math.sign(u) > 0;
        const direct = clamp((Math.abs(vt) / Math.max(sp, 0.1) - 0.22) / 0.28, 0, 1) * pf;
        if (upward && Math.abs(vt) > 2.5 && direct > 0) {
          const hh = R - Math.sqrt(R * R - dw * dw);
          const exit = 7 + 2 * (this.holding ? this.charge : 0);
          const need = Math.sqrt(exit * exit + 2 * G * Math.max(0, R * (1 - Math.cos(th)) - hh));
          if (Math.abs(vt) < need) this.vel.addScaledVector(pT, Math.sign(vt) * (need - Math.abs(vt)) * Math.min(1, dt * 8) * direct);
        }
      } else if (sp < 7) this.vel.addScaledVector(h, 4 * dt);
    }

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
        this.launch('pipe', false, false, this.holding ? Math.max(0.3, this.charge) : 0);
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
    this.slamAcc *= Math.exp(-dt / 0.06);
    if (gap <= 0) {
      this.pos.y = hg;
      const n2 = c.normal(this.pos.x, this.pos.z, tmpP);
      const v2 = this.vel.dot(n2);
      if (v2 < 0) {
        const s0 = this.vel.length();
        this.vel.addScaledVector(n2, -v2).setLength(s0 * 0.999);
        // gegen eine steile Wand (Gap-Knuckle, Kicker-Seite) gefahren: Sturz statt Hochfahren
        this.slamAcc -= v2;
        if (this.slamAcc > 8 && !pipeZone && !bailing && n2.y < 0.8) {
          const bx = c.groundBase(this.pos.x + 0.1, this.pos.z) - c.groundBase(this.pos.x - 0.1, this.pos.z);
          const bz = c.groundBase(this.pos.x, this.pos.z + 0.1) - c.groundBase(this.pos.x, this.pos.z - 0.1);
          const bn = tmpB.set(-bx, 0.2, -bz).normalize();
          if (n2.dot(bn) < 0.7) {
            this.slamAcc = 0;
            this.vel.multiplyScalar(0.45);
            this.onSlam?.();
          }
        }
      }
    } else {
      const stick = 0.05 + sp * 0.0035;
      const fromRamp = this.lastRampT < 0.05;
      // Kuppen: biegt der Boden schneller weg, als die Schwerkraft nachzieht, hebt man ab
      const pull = 0.5 * G * Math.max(0.2, nrm.y) * dt * dt;
      this.lift = gap > pull * 1.3 ? this.lift + 1 : 0;
      // fällt der Boden in einem Schritt deutlich weg (Kante, steile Rückseite), sofort abheben
      const crest = (this.lift >= 4 || gap > 0.06) && sp > 6 && !bailing;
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
    this.onLaunch?.({ kind, big, perfect, charged, T: pred.T, dYaw: wrapPi(pred.yaw - yawOf(this.vel)), size: kind === 'kicker' ? this.lastRampTag?.size : undefined });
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
    let lo = 0.5, hi = 1.6;
    for (let i = 0; i < 14; i++) {
      const k = (lo + hi) / 2;
      this.vel.x = hx * k;
      this.vel.z = hz * k;
      if (this.predict().z < targetS) lo = k;
      else hi = k;
    }
    // nur teilweise korrigieren: wer zu viel oder zu wenig Pop gibt, landet etwas kurz oder weit
    const k = clamp(1 + ((lo + hi) / 2 - 1) * 0.72, 0.82, 1.2);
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
      tmpQ.setFromAxisAngle(UP, -inp.steer * 0.35 * dt);
      this.vel.applyQuaternion(tmpQ);
    }
    this.pos.addScaledVector(this.vel, dt);
    const hg = c.ground(this.pos.x, this.pos.z);
    // kurz nach dem Absprung nur landen, wenn man wirklich in den Boden fliegt (z.B. seitlich gegen eine Wand)
    if (this.pos.y <= hg && (this.airT > 0.04 || this.pos.y < hg - 0.03)) {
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
      if (tag?.pc !== undefined) {
        this.pipeFrame(tag.pc);
        pT.crossVectors(n, pA).normalize();
        this.yaw = yawOf(pA) + Math.atan2(this.vel.dot(pT), this.vel.dot(pA));
      }
      this.onLand?.({ impact, onLandingZone: tag?.kind === 'land' || tag?.kind === 'pipe' || tag?.kind === 'coping', speed: this.vel.length() });
    } else if (this.airT % 0.25 < dt) {
      // Vorhersage nachführen (Luftsteuerung)
      this.airTotal = this.airT + this.predict().T;
    }
  }

  // ---------------------------------------------------------------- Rails

  private checkRails() {
    if (this.railCooldown > 0 || this.mode === 'grind' || this.bailT > 0) return;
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
