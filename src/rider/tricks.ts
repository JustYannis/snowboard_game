// Tricks: Planung nach Flugzeit (automatisch, sieht immer gut aus) und Extra-Drehung durch Halten.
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

const PI = Math.PI;
const easeSpin = (x: number) => 0.5 - 0.5 * Math.cos(PI * Math.max(0, Math.min(1, x)));
const sstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface Plan {
  spin: number; // Gesamtdrehung um die Hochachse (rad, Vorzeichen = Richtung)
  flips: number; // ganze Saltos (Vorzeichen: + rückwärts)
  cork: boolean;
  grab: Grab | null;
  T: number;
  big: boolean;
  kind: Launch['kind'];
}

export interface TrickResult {
  name: string;
  points: number;
  /** Sturz: Combo weg */
  bail: boolean;
  bailReason: string;
  /** wackelig gelandet: halbe Punkte, Combo bleibt */
  sketchy: boolean;
  perfect: boolean;
  degrees: number;
  small: boolean;
}

/** Aufprall-Grenzen (m/s senkrecht zur Landefläche) */
export const IMPACT_SKETCHY = 11.5;
export const IMPACT_BAIL = 17;

export class TrickRunner {
  plan: Plan | null = null;
  t = 0;
  extra = 0; // Extra-Drehung durch Halten (rad)
  extraTarget = 0;
  extraDir = 1;
  holdingExtra = false;
  usedHold = false;
  grabTime = 0;
  launch: Launch | null = null;
  /** Taste war schon beim Absprung gedrückt (Pipe-Wand hoch geladen): erst loslassen, dann zählt Halten als Extra-Drehung */
  private latch = false;
  private spinRate = 9;
  private holdRate = 11;

  setSpinStat(s: number) {
    this.spinRate = ((520 + 380 * s) * PI) / 180;
    this.holdRate = ((620 + 320 * s) * PI) / 180;
  }

  start(l: Launch, rand: () => number) {
    this.launch = l;
    this.t = 0;
    this.extra = 0;
    this.extraTarget = 0;
    this.holdingExtra = false;
    this.usedHold = false;
    this.grabTime = 0;
    this.latch = true;
    const T = l.T;
    const dYaw = l.dYaw;
    // große Sprünge (Kicker, Pipe): Drehungen nur mit geladenem Absprung; kleine Sprünge: automatisch
    const bigKind = l.kind === 'kicker' || l.kind === 'pipe';
    const power = l.perfect ? 1 : l.charged >= 0.25 ? 0.45 + 0.45 * l.charged : 0;
    let budget = Math.max(0, T - 0.34) * this.spinRate;
    if (bigKind) budget *= power;
    else budget *= 0.75;
    if (l.big) budget *= 1.2;
    let flips = 0;
    let cork = false;
    const canFlip = ((l.kind === 'kicker' && T > 1.2) || (l.kind === 'pipe' && T > 1.45)) && power >= 0.75;
    if (canFlip && rand() < (l.big ? 0.65 : 0.4)) {
      flips = T > 2.25 && rand() < 0.55 ? 2 : 1;
      if (rand() < 0.5) flips = -flips;
      budget -= Math.abs(flips) * 0.45 * this.spinRate;
    }
    // gültige Drehungen: Richtungswechsel + Vielfache von 180°
    const dir = Math.abs(dYaw) > 0.5 ? Math.sign(dYaw) : rand() < 0.5 ? 1 : -1;
    const base = Math.abs(dYaw) > 0.5 ? Math.abs(dYaw) : 0;
    let spinAbs = base;
    if (T > 0.42) {
      for (let m = 1; m < 12; m++) {
        const cand = base + m * PI;
        if (cand - base <= budget + 0.25) spinAbs = cand;
      }
      // ohne Rampe: lieber normal als switch landen
      const odd = Math.round((spinAbs - base) / PI) % 2 === 1;
      if (odd && l.kind !== 'pipe' && spinAbs - PI >= base && rand() < 0.5) spinAbs -= PI;
    }
    if (flips && spinAbs - base >= PI * 1.5) cork = true;
    const grab: Grab | null = T > 0.45 || l.kind === 'pipe' ? GRABS[Math.floor(rand() * GRABS.length)] : null;
    this.extraDir = dir;
    this.plan = { spin: dir * spinAbs, flips, cork, grab, T, big: l.big, kind: l.kind };
  }

  /** Fortschritt mit aktueller Flugzeit-Schätzung. */
  update(dt: number, T: number, holding: boolean) {
    if (!this.plan) return;
    this.t += dt;
    this.plan.T = Math.max(T, this.t + 0.02);
    const left = this.plan.T - this.t;
    if (!holding) this.latch = false;
    if (holding && !this.latch && left > 0.12 && this.t > 0.08) {
      this.holdingExtra = true;
      this.usedHold = true;
      this.extra += this.holdRate * dt * this.extraDir;
      this.extraTarget = this.extra;
    } else {
      if (this.holdingExtra) {
        // auf die nächste halbe Umdrehung aufrunden
        const a = Math.abs(this.extra);
        this.extraTarget = Math.ceil(a / PI - 0.08) * PI * this.extraDir;
        this.holdingExtra = false;
      }
      const d = this.extraTarget - this.extra;
      const step = 15 * dt;
      this.extra += Math.abs(d) < step ? d : Math.sign(d) * step;
    }
    if (this.grabWeight() > 0.6 || (this.holdingExtra && this.plan.grab)) this.grabTime += dt;
  }

  get p() {
    return this.plan ? Math.min(1, this.t / this.plan.T) : 0;
  }

  spinAngle() {
    if (!this.plan) return 0;
    return this.plan.spin * easeSpin((this.p - 0.06) / 0.8) + this.extra;
  }

  flipAngle() {
    if (!this.plan || !this.plan.flips) return 0;
    return this.plan.flips * 2 * PI * easeSpin((this.p - 0.12) / 0.72);
  }

  grabWeight() {
    if (!this.plan?.grab) return 0;
    const p = this.p;
    const w = sstep(0.12, 0.28, p) * (1 - sstep(0.66, 0.82, p));
    return this.holdingExtra ? Math.max(w, 0.9) : w;
  }

  /** Auswertung bei der Landung. */
  finish(impact: number, onLandingZone: boolean, holdingNow: boolean): TrickResult {
    const plan = this.plan!;
    const l = this.launch!;
    const rest = Math.abs(this.extraTarget - this.extra);
    const T = Math.min(this.t, plan.T + 0.2);
    let bailReason = '';
    if (this.usedHold && holdingNow) bailReason = 'Let go before you land';
    else if (rest > 0.9) bailReason = 'Under-rotated';
    else if (impact > IMPACT_BAIL) bailReason = onLandingZone ? 'Too hard' : 'Flat landing';
    const bail = bailReason !== '';
    const sketchy = !bail && (rest > 0.35 || impact > IMPACT_SKETCHY);
    const total = Math.abs(plan.spin) + Math.abs(this.extraTarget);
    const deg = Math.round((total * 180) / PI / 180) * 180;
    const flips = Math.abs(plan.flips);
    let name = '';
    const fsbs = (plan.spin + this.extraTarget) * (plan.kind === 'pipe' ? 1 : -1) > 0 ? 'Frontside' : 'Backside';
    if (flips === 0) {
      if (deg >= 180) name = plan.kind === 'pipe' && deg === 540 && plan.grab === 'method' ? 'McTwist' : `${fsbs} ${deg}`;
      else name = plan.grab ? '' : plan.kind === 'rail' ? 'Pop Out' : plan.kind === 'kicker' || plan.kind === 'pipe' ? 'Straight Air' : 'Air';
    } else if (plan.cork || deg >= 360) {
      const dbl = flips === 2 ? 'Double ' : flips === 3 ? 'Triple ' : '';
      name = deg >= 360 ? `${fsbs} ${dbl}${plan.cork ? 'Cork' : 'Rodeo'} ${deg}` : `${dbl}${plan.flips > 0 ? 'Backflip' : 'Frontflip'}`;
    } else {
      name = flips === 2 ? (plan.flips > 0 ? 'Double Backflip' : 'Double Frontflip') : plan.flips > 0 ? 'Backflip' : 'Frontflip';
    }
    const grabbed = plan.grab && this.grabTime > 0.12;
    if (grabbed) name = (name ? name + ' ' : '') + GRAB_NAMES[plan.grab!];
    if (!name) name = 'Air';

    // Punkte: Drehungen und Saltos zählen am meisten, Flugzeit und Grab etwas
    let pts = T * 14 + (deg / 180) * 32 + flips * 110 + (plan.cork ? 40 : 0) + (grabbed ? 12 + this.grabTime * 22 : 0);
    if (plan.big) pts *= 1.3;
    if (l.perfect) pts += 25;
    const perfect = !bail && !sketchy && onLandingZone && T > 0.6 && impact < 7 + 2 * T;
    if (perfect) pts *= 1.25;
    if (sketchy) pts *= 0.5;
    if (bail) pts = 0;
    this.plan = null;
    return { name, points: Math.round(pts / 5) * 5, bail, bailReason, sketchy, perfect, degrees: deg, small: T < 0.45 && deg === 0 && !grabbed };
  }
}
