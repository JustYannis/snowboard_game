// Tricks per Wischen: seitlich = Drehung (360 je Wisch), hoch = Salto, runter = Grab (so lange man hält).
// Mehrere Wischer in einem Sprung kombinieren sich. Was bis zur Landung nicht fertig gedreht ist, wird ein Sturz.
import { Launch } from './physics';

export type Grab = 'indy' | 'mute' | 'melon' | 'stalefish' | 'nose' | 'tail' | 'method' | 'japan';
const GRAB_NAMES: Record<Grab, string> = {
  indy: 'Indy',
  mute: 'Mute',
  melon: 'Melon',
  stalefish: 'Stalefish',
  nose: 'Nose Grab',
  tail: 'Tail Grab',
  method: 'Method',
  japan: 'Japan',
};
const GRABS = Object.keys(GRAB_NAMES) as Grab[];
export type Move = 'left' | 'right' | 'up' | 'down';

const PI = Math.PI, TAU = PI * 2;
const easeSpin = (x: number) => 0.5 - 0.5 * Math.cos(PI * Math.max(0, Math.min(1, x)));

export interface Plan {
  /** automatische Drehung (Pipe: 180° zurück in die Pipe), rad mit Vorzeichen */
  base: number;
  grab: Grab | null;
  T: number;
  big: boolean;
  kind: Launch['kind'];
}

export interface TrickResult {
  name: string;
  points: number;
  bail: boolean;
  bailReason: string;
  sketchy: boolean;
  perfect: boolean;
  degrees: number;
  flips: number;
  grabbed: boolean;
  /** kleiner Hüpfer ohne Trick: zählt nicht */
  small: boolean;
}

/** Aufprall-Grenzen (m/s senkrecht zur Landefläche) */
export const IMPACT_SKETCHY = 12.5;
/** neben der Landung ist ab hier Schluss: Sturz */
export const IMPACT_BAIL = 14;
/** ab hier landet man schwer: mehr Wackeln und Tempoverlust */
export const IMPACT_HARD = 19;

export class TrickRunner {
  plan: Plan | null = null;
  t = 0;
  launch: Launch | null = null;
  /** Drehung durch Wischen: Ziel und aktueller Stand (rad) */
  spinT = 0;
  spin = 0;
  flipT = 0;
  flip = 0;
  grabW = 0;
  grabTime = 0;
  /** Spieler hat in diesem Sprung selbst gedreht (dann zählt auch ein schräges Board als Fehler) */
  usedSpin = false;
  moves = 0;
  private grabHeld = false;
  private grabMin = 0;
  private grabIdx = Math.floor(Math.random() * GRABS.length);
  /** Fahrhilfe 0..1 (physics.ts): wie sehr knappe Drehungen vor dem Boden beschleunigen */
  help = 0;
  private spinRate = 14;
  private flipRate = 11.5;

  setSpinStat(s: number) {
    this.spinRate = ((780 + 320 * s) * PI) / 180;
    this.flipRate = ((640 + 260 * s) * PI) / 180;
  }

  get left() {
    return this.plan ? this.plan.T - this.t : 0;
  }

  start(l: Launch, rand: () => number) {
    this.launch = l;
    this.t = 0;
    this.spinT = this.spin = 0;
    this.flipT = this.flip = 0;
    this.grabW = 0;
    this.grabTime = 0;
    this.grabHeld = false;
    this.grabMin = 0;
    this.usedSpin = false;
    this.moves = 0;
    // in der Pipe dreht man automatisch zurück; sonst landet man so, wie man abgesprungen ist
    const base = l.kind === 'pipe' && Math.abs(l.dYaw) > 0.5 ? l.dYaw : 0;
    void rand;
    this.plan = { base, grab: null, T: l.T, big: l.big, kind: l.kind };
  }

  /**
   * Ein Wischer in der Luft. Gibt zurück, was dazukam (für die Anzeige), oder null, wenn der Wischer
   * nichts mehr bewirkt (zu knapp vor dem Boden für alles außer einem Grab).
   */
  input(m: Move): string | null {
    const p = this.plan;
    if (!p) return null;
    const left = this.left;
    if (left < 0.12) return null;
    this.moves++;
    if (m === 'left' || m === 'right') {
      const dir = m === 'right' ? -1 : 1;
      // Richtungswechsel: erst fertig drehen lassen, dann in die neue Richtung weiter
      if (this.spinT !== 0 && Math.sign(this.spinT) !== dir) {
        this.spinT = Math.round(this.spin / TAU) * TAU;
        if (Math.abs(this.spinT - this.spin) > PI * 0.75) this.spinT = Math.sign(this.spin) * Math.ceil(Math.abs(this.spin) / TAU) * TAU;
        this.spinT += dir * TAU;
      } else this.spinT += dir * TAU;
      this.usedSpin = true;
      return `${Math.round((Math.abs(this.spinT) * 180) / PI)}`;
    }
    if (m === 'up') {
      this.flipT += TAU;
      const n = Math.round(this.flipT / TAU);
      return n === 1 ? 'Flip' : n === 2 ? 'Double Flip' : `${n}× Flip`;
    }
    // Grab: neuer Griff bei jedem Wischer nach unten
    this.grabIdx = (this.grabIdx + 1 + Math.floor(Math.random() * 3)) % GRABS.length;
    p.grab = GRABS[this.grabIdx];
    this.grabHeld = true;
    this.grabMin = 0.4;
    return GRAB_NAMES[p.grab];
  }

  /** Finger/Taste nach dem Grab-Wischer noch unten? */
  holdGrab(held: boolean) {
    if (!held) this.grabHeld = false;
  }

  /** Fortschritt mit aktueller Flugzeit-Schätzung. */
  update(dt: number, T: number) {
    const p = this.plan;
    if (!p) return;
    this.t += dt;
    p.T = Math.max(T, this.t + 0.02);
    const left = p.T - this.t;
    // Drehung: feste Geschwindigkeit, knapp vor dem Boden etwas schneller. Zu spät gewischt = Sturz
    const rush = 1.35 + 0.55 * this.help;
    const turn = (cur: number, target: number, rate: number) => {
      const d = target - cur;
      if (Math.abs(d) < 1e-4) return target;
      const need = Math.abs(d) / Math.max(0.05, left - 0.06);
      const r = Math.min(rate * rush, Math.max(rate, need));
      const step = r * dt;
      return Math.abs(d) <= step ? target : cur + Math.sign(d) * step;
    };
    this.spin = turn(this.spin, this.spinT, this.spinRate);
    this.flip = turn(this.flip, this.flipT, this.flipRate);
    // Grab: hält, solange der Finger unten ist (mindestens kurz), löst sich knapp vor der Landung
    this.grabMin -= dt;
    const want = p.grab && (this.grabHeld || this.grabMin > 0) && left > 0.16 ? 1 : 0;
    this.grabW += (want - this.grabW) * Math.min(1, dt * (want ? 16 : 10));
    if (this.grabW > 0.6) this.grabTime += dt;
  }

  get p() {
    return this.plan ? Math.min(1, this.t / this.plan.T) : 0;
  }

  spinAngle() {
    if (!this.plan) return 0;
    return this.plan.base * easeSpin((this.p - 0.06) / 0.8) + this.spin;
  }

  flipAngle() {
    return this.plan ? this.flip : 0;
  }

  grabWeight() {
    return this.plan?.grab ? this.grabW : 0;
  }

  /** Was gerade in der Luft läuft, als Text (für die Live-Anzeige). */
  liveName() {
    if (!this.plan || this.moves === 0) return '';
    return this.compose(this.spinT, Math.round(this.flipT / TAU), this.plan.grab, this.plan.kind, false);
  }

  private compose(spinT: number, flips: number, grab: Grab | null, kind: Launch['kind'], grabbed: boolean) {
    const deg = Math.round((Math.abs(spinT) * 180) / PI / 180) * 180;
    const fsbs = spinT * (kind === 'pipe' ? 1 : -1) > 0 ? 'Frontside' : 'Backside';
    let name = '';
    if (flips === 0) {
      if (deg >= 180) name = kind === 'pipe' && deg === 540 && grab === 'method' ? 'McTwist' : `${fsbs} ${deg}`;
    } else {
      const dbl = flips === 2 ? 'Double ' : flips === 3 ? 'Triple ' : flips > 3 ? `${flips}× ` : '';
      if (deg >= 360) name = `${dbl}Cork ${deg}`;
      else name = `${dbl}Backflip`;
    }
    if (grab && (grabbed || this.grabW > 0.3)) name = (name ? name + ' ' : '') + GRAB_NAMES[grab];
    return name;
  }

  /** Auswertung bei der Landung. */
  /** clean: die Schanze war sauber angefahren, dann ist eine harte Landung nie ein Sturz */
  finish(impact: number, onLandingZone: boolean, assist = false, clean = false): TrickResult {
    const plan = this.plan!;
    const l = this.launch!;
    // 7.2: erste Minute des allerersten Laufs: nicht fertig gedrehte Tricks werden sauber zu Ende gedreht
    if (assist) {
      this.spin = this.spinT;
      this.flip = this.flipT;
    }
    const restSpin = Math.abs(this.spinT - this.spin);
    const restFlip = Math.abs(this.flipT - this.flip);
    const T = Math.min(this.t, plan.T + 0.2);
    let bailReason = '';
    // Stürze durch eigene Fehler: zu spät oder zu viel gedreht, oder so schief/langsam angefahren,
    // dass man neben oder vor der Landung hart im Flachen aufkommt.
    if (restFlip > 0.45) bailReason = 'Over-rotated';
    else if (restSpin > 0.5) bailReason = 'Too late!';
    else if (!assist && !(clean && l.kind === 'kicker') && !onLandingZone && impact > IMPACT_BAIL) bailReason = l.kind === 'kicker' ? 'Missed the landing!' : 'Too hard!';
    const bail = bailReason !== '';
    const sketchy = !bail && (restSpin > 0.3 || impact > IMPACT_SKETCHY);
    const flips = Math.round(this.flipT / TAU);
    const deg = Math.round((Math.abs(this.spinT) * 180) / PI / 180) * 180;
    const grabbed = !!plan.grab && this.grabTime > 0.1;
    let name = this.compose(this.spinT, flips, plan.grab, plan.kind, grabbed);
    if (!name) name = plan.kind === 'rail' ? 'Pop Out' : plan.kind === 'kicker' || plan.kind === 'pipe' ? 'Straight Air' : 'Air';

    // Punkte: Drehungen und Saltos zählen am meisten, Grabs nach Haltezeit, dazu Flugzeit.
    // Kombinationen geben einen Bonus (Spin + Flip + Grab in einem Sprung)
    const turns = deg / 360;
    let pts = T * 30 + turns * 150 + turns * turns * 30 + flips * 260 + flips * flips * 40 + (grabbed ? 50 + this.grabTime * 120 : 0);
    const parts = (deg >= 360 ? 1 : 0) + (flips > 0 ? 1 : 0) + (grabbed ? 1 : 0);
    if (parts >= 2) pts *= parts === 3 ? 1.4 : 1.2;
    if (plan.big) pts *= 1.25;
    // Sprung aus dem Stand (flacher Schnee) zählt weniger als Schanze, Pipe oder Rail
    if (plan.kind === 'ollie') pts *= 0.5;
    const perfect = !bail && !sketchy && onLandingZone && T > 0.5 && impact < 9 + 2 * T;
    if (perfect) pts *= 1.2;
    if (sketchy) pts *= 0.5;
    if (bail) pts = 0;
    this.plan = null;
    return {
      name,
      points: Math.round(pts / 10) * 10,
      bail,
      bailReason,
      sketchy,
      perfect,
      degrees: deg,
      flips,
      grabbed,
      small: T < 0.5 && deg === 0 && flips === 0 && !grabbed,
    };
  }
}
