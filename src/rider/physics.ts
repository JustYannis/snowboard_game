// Fahrphysik (arcade): Carven, Absprung an Kanten und Coping, Landung, Grinds.
// Schanzen springen von selbst ab, Wischen nach oben ist ein Ollie (auch von der Rail).
// Ein Tempomat hält das Grundtempo hoch, damit zwischen den Hindernissen nie Leerlauf entsteht.
import * as THREE from 'three';
import { G, SUBSTEP, BoardTier } from '../config';
import { Course, Rail, railClosest, railPoint } from '../world/course';
import { PIPE_DIM, PIPE_OUT, SurfTag } from '../world/features';

/** so lange nach dem Verlassen der Schanzenfläche gilt man noch als "an der Kante" (s) */
const RAMP_GRACE = 0.15;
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
  /** einmalig: Ollie (am Boden) bzw. von der Rail abspringen */
  pop: boolean;
  brake: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpN = new THREE.Vector3(), tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3();
const pL = new THREE.Vector3(), pA = new THREE.Vector3(), pN = new THREE.Vector3(), pT = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpH = new THREE.Vector3();
const yawOf = (v: THREE.Vector3) => Math.atan2(v.x, v.z);
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const NO_INPUT: InputState = { steer: 0, pop: false, brake: false };
/** Halfpipe-Tempo: entlang der Pipe höchstens max, darunter schiebt sie sanft bis min an; exit = Tempo über die Kante */
/** ab dieser Güte des Anlaufs trägt eine Schanze sicher bis in die Landung */
const CLEAN = 0.55;
export const PIPE_TUNE = { max: 17, min: 12.5, push: 6, exit: 9, air: 12, inward: 1, up: 10 };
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
  private lastRampT = 9;
  /** gerade auf einer Schanze oder eben erst über die Kante (Wischer dann für den Absprung aufheben) */
  get atKicker() {
    return this.mode === 'ground' && (this.tag?.kind === 'ramp' || this.lastRampT < RAMP_GRACE);
  }
  private lastRampTag: SurfTag | null = null;
  private airKind: LaunchKind = 'ollie';
  /** letzte Air der Pipe: trägt über das Ende hinaus auf die freie Piste */
  private exitAir = false;
  private lift = 0;
  private brakeSide = 0;
  private slamAcc = 0;
  /**
   * Fahrhilfe 0..1. 1 = allererster Lauf (Schanzen bringen einen immer in die Landung, Rails greifen weit),
   * 0 = man fährt selbst: wer schief oder zu langsam anfährt, kommt zu kurz.
   */
  help = 0;
  /** wie sauber die letzte Schanze angefahren wurde (0 = schief oder zu langsam, 1 = gerade und mit Tempo) */
  approach = 1;
  private rampIn = false;
  /** sauber genug angefahren: dann reicht der Flug sicher bis in die Landung */
  get clean() {
    return this.approach >= CLEAN;
  }
  /** Tempomat: Grundtempo (m/s) und kurzer Schub nach sauberen Landungen */
  cruise = 20;
  private boostT = 0;
  private boostV = 0;

  onLaunch?: (l: Launch) => void;
  onLand?: (l: Landing) => void;
  onGrindStart?: (r: Rail) => void;
  onGrindEnd?: () => void;
  /** gegen etwas Hartes: 'post' = Baum, Fels, Laterne, 'wall' = Haus */
  onBonk?: (kind: 'post' | 'wall') => void;
  /** am Boden gegen eine steile Wand gefahren */
  onSlam?: () => void;
  onOllie?: () => void;
  /** Fahrt hat sich an der Pipe-Wand umgedreht: Board um 180° mitdrehen */
  onFakie?: (dir: number) => void;

  // Werte aus dem Board
  private quad = 0.0045;
  private ollie = 5.6;
  private kickPop = 2.2;

  constructor(private course: Course) {}

  setBoard(b: BoardTier) {
    this.quad = 0.0045 - 0.0015 * b.speed;
    this.ollie = 5.8 + 1.8 * b.pop;
    this.kickPop = 1.8 + 1.4 * b.pop;
    this.cruise = 20 + 4.5 * b.speed;
  }

  /** Schub: für ein paar Sekunden schneller als der Tempomat. */
  boost(extra: number, secs: number) {
    this.boostV = Math.max(this.boostV, Math.max(this.speed, this.cruise) + extra);
    this.boostT = Math.max(this.boostT, secs);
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
    this.bailT = 1.1;
    this.charge = 0;
    this.holding = false;
    this.boostT = 0;
  }

  push(speed: number) {
    this.vel.set(Math.sin(this.yaw) * speed, 0, Math.cos(this.yaw) * speed);
  }

  /** Ollie-Wunsch, bis der nächste Physik-Schritt ihn verarbeitet */
  private popReq = false;

  get boosting() {
    return this.boostT > 0;
  }

  update(dt: number, inp: InputState) {
    if (inp.pop) this.popReq = true;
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
        this.yaw = yawOf(this.vel);
      }
    }
    // Lenkung weich nachziehen
    this.steer += (inp.steer - this.steer) * Math.min(1, dt * 12);
    this.holding = false;
    this.railCooldown -= dt;
    this.lastRampT += dt;
    if (this.boostT > 0) this.boostT -= dt;
    // Pop gilt nur für einen Schritt
    const pop = this.popReq && this.bailT <= 0;
    this.popReq = false;

    if (this.mode === 'grind') return this.stepGrind(dt, pop);
    if (this.mode === 'ground') this.stepGround(dt, inp, pop);
    else this.stepAir(dt, inp);
    this.checkRails();
  }

  // ---------------------------------------------------------------- Boden

  private stepGround(dt: number, inp: InputState, pop: boolean) {
    const c = this.course;
    const tag = c.tag(this.pos.x, this.pos.z);
    this.tag = tag;
    // auf der Schanze die Neigung nur von hinten messen (an der Kante sonst halb Rückseite: Absprung knickt ein)
    // (auch noch ein, zwei Schritte nach der Kante: dort beginnt sofort die Rückseite)
    const nrm = tag?.kind === 'ramp' || this.lastRampT < 0.03 ? c.normalBack(this.pos.x, this.pos.z, tmpN) : c.normal(this.pos.x, this.pos.z, tmpN);
    this.normal.lerp(nrm, Math.min(1, dt * 30)).normalize();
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
    // einmal quer, bleibt quer bis zum Stillstand (sonst kippt es um 2 m/s zwischen Bremsen und Anfahren hin und her)
    if (inp.brake && (sp > 2 || this.brakeSide) && !pipeZone) {
      if (!this.brakeSide) this.brakeSide = Math.sign(-this.steer) || (wrapPi(this.yaw - velY) >= 0 ? 1 : -1);
      const ref = sp > 4 ? velY : Math.atan2(c.cx(this.pos.z + 6) - c.cx(this.pos.z), 6);
      w = clamp(wrapPi(ref + this.brakeSide * 1.3 - this.yaw) * 8, -5, 5);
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
    const drag = (lin + this.quad * sp) * sp + this.slip * 0.8 * sp * (bailing ? 0 : 1);
    if (sp > 0.01) this.vel.multiplyScalar(Math.max(0, sp - drag * dt) / sp);
    // Bremsen kurz vor dem Stand: Kante greift, man rutscht nur noch ganz langsam aus
    if (inp.brake && sp < 5 && !bailing) this.vel.multiplyScalar(Math.exp(-5 * dt));
    sp = this.vel.length();

    // Tempomat: unter dem Grundtempo schiebt das Board kräftig an (nicht in der Pipe, nicht beim Sturz)
    const onRamp = tag?.kind === 'ramp';
    if (!pipeZone && !inp.brake && !bailing && !onRamp) {
      const want = this.boostT > 0 ? Math.max(this.cruise, this.boostV) : this.cruise;
      if (sp < want) {
        const acc = this.boostT > 0 ? 16 : sp < want - 6 ? 11 : 7;
        this.vel.addScaledVector(h, Math.min(acc * dt, want - sp));
      }
    }
    // Anlauf-Hilfe: das Tempo an der Kante liegt nahe am Sollwert der Schanze (nur Betrag, keine Richtung)
    // Den Schwung bekommt nur, wer die Schanze gerade und mit Tempo anfährt.
    if (onRamp && tag?.design && !bailing && sp > 3) {
      const axis = Math.atan2(c.cx(this.pos.z + 3) - c.cx(this.pos.z - 3), 6);
      const straight = clamp(1 - (Math.abs(wrapPi(yawOf(this.vel) - axis)) - 0.2) / 0.3, 0, 1);
      if (!this.rampIn) this.approach = clamp((sp / Math.min(this.cruise, 22) - 0.55) / 0.25, 0, 1);
      this.rampIn = true;
      this.approach = Math.max(this.help, Math.min(this.approach, straight));
      const want = tag.design;
      const low = want - 0.5 - (1 - this.approach) * want * 0.22;
      if (sp < low) this.vel.multiplyScalar((sp + (low - sp) * Math.min(1, dt * 5)) / sp);
      else if (sp > want + 1.5) this.vel.multiplyScalar((sp - (sp - want - 1.5) * Math.min(1, dt * 5)) / sp);
    }
    if (!onRamp) this.rampIn = false;
    // Halfpipe: man lenkt selbst. Die Pipe hilft nur beim Schwung (wie Pumpen):
    // wer ziemlich direkt die Wand hochfährt, kommt über die Kante; Halten lädt eine höhere Air
    if (inPipe && !bailing) {
      const along = this.vel.dot(pA);
      if (along > PIPE_TUNE.max) this.vel.addScaledVector(pA, (PIPE_TUNE.max - along) * Math.min(1, dt * 2.5));
      else if (along < PIPE_TUNE.min) this.vel.addScaledVector(pA, Math.min(PIPE_TUNE.push * dt, PIPE_TUNE.min - along));
      const u = this.pos.x - c.cx(this.pos.z) - tag!.pc!;
      const { fw, R, th } = PIPE_DIM;
      const dw = Math.abs(u) - fw / 2;
      // im Ein- und Auslauf (Wand noch flach) kein Schwung: sonst fliegt man seitlich raus
      // (am Ende länger als am Anfang: dort fängt die letzte Air jeden auf, siehe unten)
      const pf = clamp(((tag!.pf ?? 1) - (tag!.rem! < 30 ? 0.3 : 0.75)) / 0.2, 0, 1);
      if (dw > 0 && dw < R * Math.sin(th)) {
        // Tempo quer über den Querschnitt (in der Fläche); aufwärts, wenn es zur Kante zeigt
        const vt = this.vel.dot(pT);
        const upward = vt * Math.sign(u) > 0;
        const direct = clamp((Math.abs(vt) / Math.max(sp, 0.1) - 0.22) / 0.28, 0, 1) * pf;
        if (upward && Math.abs(vt) > 2.5 && direct > 0) {
          const hh = R - Math.sqrt(R * R - dw * dw);
          // schräg angefahren gibt es nur eine kleine Air, steil hoch eine große
          const exit = PIPE_TUNE.exit * (0.7 + 0.3 * direct);
          const need = Math.sqrt(exit * exit + 2 * G * Math.max(0, R * (1 - Math.cos(th)) - hh));
          if (Math.abs(vt) < need) this.vel.addScaledVector(pT, Math.sign(vt) * (need - Math.abs(vt)) * Math.min(1, dt * 8) * direct);
        }
      } else if (sp < 7) this.vel.addScaledVector(h, 4 * dt);
    }

    // Coping: senkrecht zum Hang raus, leicht nach innen; Tempo entlang der Pipe bleibt
    if (tag?.kind === 'coping' && tag.pc !== undefined && nrm.y < 0.6) {
      this.pipeFrame(tag.pc);
      const out = tag.out ?? 1;
      if (this.vel.dot(pL) * out > 2) {
        // jede Air trägt ein Stück die Pipe hinunter (auch wer gerade die Wand hochfährt)
        const along = Math.max(this.vel.dot(pA), PIPE_TUNE.air);
        // Höhe der Air begrenzt: gleichmäßige, faire Airs (sonst landet man nach zu hohen Airs hart auf der Rundung)
        let up = Math.min(PIPE_TUNE.up, tmpV.copy(this.vel).addScaledVector(pA, -this.vel.dot(pA)).length());
        const aim = (inward: number) => this.vel.copy(pA).multiplyScalar(along).addScaledVector(pN, up).addScaledVector(pL, -out * inward);
        aim(PIPE_TUNE.inward);
        let exit = false;
        // Die Wände laufen vor der Landung aus: letzte Air mit voller Höhe, schräg nach innen und hinaus auf die Piste
        if (tag.rem !== undefined && this.predict().z - this.pos.z > tag.rem - PIPE_OUT - 2) {
          exit = true;
          up = PIPE_TUNE.up;
          const u = Math.abs(this.pos.x - c.cx(this.pos.z) - tag.pc);
          let inward = 5;
          for (let i = 0; i < 3; i++) {
            aim(inward);
            inward = clamp((u - 4) / this.predict().T, 2, 7);
          }
          aim(inward);
        }
        this.launch('pipe', false, false, 1);
        this.exitAir = exit;
        return;
      }
    }

    // Wischen nach oben: Ollie (auf der Schanze nicht nötig, die springt von selbst ab).
    // Kurz hinter der Kante auch nicht: sonst ersetzt ein kleiner Ollie den großen Schanzen-Absprung
    if (pop && !onRamp && !bailing && !pipeZone && this.lastRampT >= RAMP_GRACE) {
      this.doOllie(1, nrm);
      return;
    }

    // Bewegen
    this.pos.addScaledVector(this.vel, dt);
    this.obstacles();
    const hg = c.ground(this.pos.x, this.pos.z);
    const gap = this.pos.y - hg;
    this.slamAcc *= Math.exp(-dt / 0.06);
    if (gap <= 0) {
      this.pos.y = hg;
      const n2 = c.tag(this.pos.x, this.pos.z)?.kind === 'ramp' ? c.normalBack(this.pos.x, this.pos.z, tmpP) : c.normal(this.pos.x, this.pos.z, tmpP);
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
      // direkt hinter der Schanzenkante: schon ein winziger Spalt ist der Absprung (nicht an die Rückseite kleben)
      const pastLip = fromRamp && c.tag(this.pos.x, this.pos.z)?.kind !== 'ramp';
      if (gap < stick && !(fromRamp && gap > 0.005) && !pastLip && !crest) {
        this.pos.y = hg;
        const n2 = c.normal(this.pos.x, this.pos.z, tmpP);
        const v2 = this.vel.dot(n2);
        if (v2 > 0) {
          const s0 = this.vel.length();
          this.vel.addScaledVector(n2, -v2).setLength(s0);
        }
      } else {
        const kick = fromRamp && this.lastRampTag;
        // wo die Pipe-Wand ausläuft, wirft sie niemanden seitlich hinaus
        if (inPipe && tag!.rem! < PIPE_OUT + 2) {
          const o = this.vel.dot(pL), s = Math.sign(this.pos.x - c.cx(this.pos.z) - tag!.pc!);
          if (o * s > 0) this.vel.addScaledVector(pL, -o * 0.9);
        }
        this.launch(kick ? 'kicker' : 'bump', !!(kick && this.lastRampTag?.big), false, 0);
        return;
      }
    }
  }

  private doOllie(power: number, nrm: THREE.Vector3) {
    const k = this.ollie * (0.75 + 0.25 * power);
    this.vel.addScaledVector(nrm, k);
    this.pos.addScaledVector(nrm, 0.05);
    this.onOllie?.();
    this.launch('ollie', false, false, power);
  }

  private launch(kind: LaunchKind, big: boolean, perfect: boolean, charged: number) {
    this.airKind = kind;
    this.exitAir = false;
    this.lift = 0;
    // Absprung an einer Kicker-Kante: automatischer Pop, dann genau in den Sweet Spot der Landung zielen
    if (kind === 'kicker') {
      this.vel.addScaledVector(this.normal, this.kickPop);
      charged = 1;
      const target = this.lastRampTag?.landS;
      if (target) this.aimLanding(target);
    }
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
    // zu weit fliegt man nie, zu kurz schon: das liegt am Anlauf
    const k = clamp((lo + hi) / 2, 0.7, this.clean ? 1.35 : 1.03 + 0.4 * this.approach);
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
    this.obstacles();
    const hg = c.ground(this.pos.x, this.pos.z);
    // kurz nach dem Absprung nur landen, wenn man wirklich in den Boden fliegt (z.B. seitlich gegen eine Wand)
    if (this.pos.y <= hg && (this.airT > 0.04 || this.pos.y < hg - 0.03)) {
      this.pos.y = hg;
      const n = c.normal(this.pos.x, this.pos.z, tmpN);
      this.normal.copy(n);
      const vn = this.vel.dot(n);
      // die letzte Air der Pipe landet weich im Auslauf (dort ist keine Schräge, die den Aufprall schluckt)
      const impact = Math.max(0, -vn) * (this.exitAir ? 0.55 : 1);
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
      this.onLand?.({ impact, onLandingZone: this.exitAir || tag?.kind === 'land' || tag?.kind === 'pipe' || tag?.kind === 'coping', speed: this.vel.length() });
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
      const reach = r.kind === 'box' ? 0.85 + 0.3 * this.help : 0.7 + 0.3 * this.help;
      if (cl.dist > reach) continue;
      if (cl.d > r.total - 1.5) continue;
      const dy = this.pos.y - cl.y;
      if (dy < -1.6 || dy > 0.9) continue;
      const vh = Math.hypot(this.vel.x, this.vel.z);
      const al = (this.vel.x * cl.dirX + this.vel.z * cl.dirZ) / Math.max(0.01, vh * Math.hypot(cl.dirX, cl.dirZ));
      if (al < 0.8 - 0.08 * this.help) continue;
      if (this.mode === 'air' && dy > 0.2 && this.vel.y > 1) continue;
      this.mode = 'grind';
      this.rail = r;
      this.railD = cl.d;
      this.grindT = 0;
      this.vel.setLength(Math.max(10, sp * al));
      this.charge = 0;
      this.onGrindStart?.(r);
      return;
    }
  }

  private stepGrind(dt: number, released: boolean) {
    // released = Wischen nach oben: abspringen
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

  // ---------------------------------------------------------------- Bäume, Felsen, Häuser

  private hitBuf = { nx: 0, nz: 0, d: 0 };

  /** Nach jeder Bewegung: aus allem Harten herausschieben. Frontal gegen eine Wand ist ein Aufprall, streifen nur Rutschen. */
  private obstacles() {
    const c = this.course, p = this.pos;
    // Rand der Strecke
    const u = p.x - c.cx(p.z), w = c.wall(p.z);
    if (Math.abs(u) > w) {
      const sg = Math.sign(u);
      p.x = c.cx(p.z) + sg * w;
      const dir = (c.cx(p.z + 1) - c.cx(p.z - 1)) / 2;
      const out = (this.vel.x - this.vel.z * dir) * sg;
      if (out > 0) this.vel.x -= out * sg * 1.15;
    }
    const h = this.hitBuf;
    const kind = c.collide(p.x, p.z, p.y, h);
    if (!kind) return;
    p.x += h.nx * h.d;
    p.z += h.nz * h.d;
    const vn = this.vel.x * h.nx + this.vel.z * h.nz;
    if (vn >= 0) return;
    if (kind === 'post' || vn < -7) {
      this.vel.x -= 1.6 * vn * h.nx;
      this.vel.z -= 1.6 * vn * h.nz;
      this.vel.multiplyScalar(0.6);
      this.onBonk?.(kind);
    } else {
      this.vel.x -= 1.05 * vn * h.nx;
      this.vel.z -= 1.05 * vn * h.nz;
      if (this.mode === 'ground') this.yaw = yawOf(this.vel);
    }
  }
}
