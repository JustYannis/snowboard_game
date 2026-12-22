// Was der Fahrer im Startmenü so treibt: kurze Einlagen in zufälliger Reihenfolge, dazwischen wippt er im Takt.
// Jede Einlage stellt nur die Zielhaltung (Hände, Hüfte, Neigung) und ein paar Werte für den ganzen Körper; rig.ts
// zieht die Figur weich dorthin, menustage.ts bewegt sie auf der Bühne.
import * as THREE from 'three';
import type { Pose } from './rig';

/** was eine Einlage verändern darf */
export interface Show {
  /** Zielhaltung, anfangs die lässige Grundhaltung */
  T: Pose;
  /** Sprunghöhe (1 = normal), Drehung, Salto und Kippen des ganzen Körpers (Bogenmaß) */
  hop: number; spin: number; flip: number; fall: number;
  /** Hüfte zur Seite (m), Kopf drehen, neigen, nicken */
  sway: number; look: number; tilt: number; nod: number;
  /** Einfedern anstoßen */
  squash: number;
  /** kurzes Wort neben dem Kopf */
  say: string;
  /** Schneeball: 0 = in der Hand, 1 = auf der Scheibe, danach rutscht er ab; -1 = keiner */
  ball: number;
  /** harte Bewegungen ohne Weichzeichnen */
  snap: boolean;
}
interface Emote { name: string; dur: number; /** auch bei "weniger Bewegung" */ calm?: boolean; run: (s: Show, t: number, f: number) => void }

const S = Math.sin, PI = Math.PI;
const ss = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** an ab a, aus ab b (mit weichen Kanten w) */
const bump = (a: number, b: number, w: number, x: number) => ss(a, a + w, x) * (1 - ss(b - w, b, x));
const F = (s: Show, x: number, y: number, z: number) => s.T.handF.set(x, y, z);
const B = (s: Show, x: number, y: number, z: number) => s.T.handB.set(x, y, z);
const body = (s: Show, hipY: number, pitch = 0, twist = 0.3, roll = 0, hipX = 0.02) => Object.assign(s.T, { hipY, hipX, pitch, twist, roll });
const crouch = (s: Show) => (body(s, 0.46, 0.55, 0.45), F(s, -0.4, 0.5, 0.38), B(s, -0.2, 0.46, -0.38));

export const EMOTES: Emote[] = [
  { name: 'wave', dur: 2.4, calm: true, run: (s, t) => {
    body(s, 0.74, -0.02, 0.34, -0.1); F(s, -0.16, 1.62, 0.6 + S(t * 12) * 0.13); B(s, -0.12, 0.89, -0.3);
    s.tilt = 0.14; s.say = 'Hey!';
  } },
  { name: 'spin', dur: 1.35, run: (s, t) => {
    const f = Math.max(0, Math.min(1, (t - 0.4) / 0.85)), g = S(f * PI);
    if (t < 0.4) return crouch(s);
    body(s, 0.4, 0.35, 0.2, 0.1); F(s, 0.12, 0.2, 0.05); B(s, 0.1, 0.95, -0.55);
    s.hop = g; s.spin = ss(0, 1, f) * PI * 2;
    if (f > 0.94) s.squash = 0.8;
  } },
  { name: 'backflip', dur: 1.6, run: (s, t) => {
    if (t < 0.45) return crouch(s);
    const f = Math.min(1, (t - 0.45) / 1), g = S(f * PI);
    body(s, 0.38, 0.75, 0.3); F(s, -0.25, 0.3, 0.3); B(s, -0.15, 0.3, -0.25);
    s.hop = g * 1.55; s.flip = -ss(0.04, 0.96, f) * PI * 2;
    if (f > 0.95) s.squash = 1;
    if (f > 0.3) s.say = 'Woohoo!';
  } },
  { name: 'cheer', dur: 1.7, run: (s, t) => {
    const b = Math.abs(S(t * 8));
    body(s, 0.77, -0.05, 0.36); F(s, -0.12, 1.7 - b * 0.16, 0.5); B(s, 0, 1.7 - b * 0.16, -0.5);
    s.hop = b * 0.16; s.nod = -0.1; s.say = 'Yeah!';
  } },
  { name: 'dab', dur: 2, run: (s, t) => {
    // zweimal, einmal je Seite
    const a = t < 1 ? 1 : -1, u = t % 1, k = ss(0, 0.16, u);
    body(s, 0.68 - k * 0.04, 0.12 + k * 0.12, 0.3 + a * 0.2, a * 0.32);
    if (a > 0) (F(s, -0.22, 1.62, 0.66), B(s, -0.42, 1.42, 0.14));
    else (B(s, -0.2, 1.62, -0.66), F(s, -0.42, 1.42, -0.12));
    s.nod = -0.42; s.look = a * 0.45; s.tilt = a * 0.2;
  } },
  { name: 'floss', dur: 3.4, run: (s, t) => {
    // Arme gestreckt zur einen Seite, Hüfte zur anderen, mal vor und mal hinter dem Körper
    const p = Math.floor(t / 0.27), side = p % 2 ? 1 : -1, front = Math.floor(p / 2) % 2 ? 1 : -1;
    body(s, 0.68, 0.02, 0.1, side * -0.16);
    F(s, -0.24 * front, 0.78, side * 0.46 + 0.1); B(s, 0.24 * front, 0.78, side * 0.46 - 0.1);
    s.sway = side * -0.09; s.tilt = side * 0.1;
  } },
  { name: 'guitar', dur: 3.2, run: (s, t) => {
    const b = S(t * 15);
    body(s, 0.64, -0.16, 0.45, -0.12); F(s, -0.36, 1.16, 0.5 + S(t * 3.1) * 0.07); B(s, -0.34, 0.86 + b * 0.09, -0.02);
    s.nod = -0.2 + S(t * 10) * 0.24; s.sway = S(t * 2.5) * 0.05; s.say = t < 1.7 ? 'Shred!' : '';
    s.spin = ss(1.9, 2.7, t) * PI * 2; s.hop = bump(1.9, 2.7, 0.3, t) * 0.35;
  } },
  { name: 'robot', dur: 3.2, run: (s, t) => {
    const p = Math.floor(t / 0.4) % 8, u = p % 2;
    s.snap = true;
    body(s, 0.7, 0.04, [0.3, 0.3, 0.75, 0.75, -0.2, -0.2, 0.3, 0.3][p], 0);
    F(s, -0.34, p < 4 === !u ? 1.5 : 0.95, 0.4); B(s, -0.34, p < 4 === !u ? 0.95 : 1.5, -0.4);
    s.look = [0.5, 0, -0.5, 0, 0.5, 0, -0.5, 0][p]; s.tilt = u ? 0.16 : -0.16; s.say = t < 1.8 ? 'Beep boop' : '';
  } },
  { name: 'sleep', dur: 4.4, run: (s, t) => {
    // nickt ein, sackt weg, schreckt hoch
    const k = ss(0.1, 1.5, t), wake = t > 3.5;
    if (!wake) {
      const br = S(t * 2.6) * 0.03;
      body(s, 0.74 - k * 0.1 + br * 0.5, k * 0.42, 0.3, k * 0.18); F(s, -0.3 * k - 0.08, 0.72 - k * 0.1, 0.3); B(s, -0.25 * k, 0.72 - k * 0.12, -0.28);
      s.nod = -0.5 * k + br; s.tilt = 0.34 * k; s.fall = k * 0.1; s.say = t > 1.3 ? 'Zzz' : '';
    } else {
      body(s, 0.78, -0.16, 0.36); F(s, -0.1, 1.5, 0.62); B(s, 0, 1.5, -0.62);
      s.hop = bump(3.5, 3.85, 0.12, t) * 0.5; s.nod = 0.2; s.say = 'Huh?!'; s.look = S(t * 9) * 0.5;
    }
  } },
  { name: 'wobble', dur: 2.9, run: (s, t) => {
    // verliert fast das Gleichgewicht, rudert mit den Armen, wischt sich dann die Stirn
    if (t < 1.8) {
      const k = 1 - t / 2.3;
      body(s, 0.58, 0.1, 0.3, S(t * 7) * 0.3 * k);
      F(s, -0.1 + Math.cos(t * 17) * 0.3, 1.24 + S(t * 17) * 0.34, 0.6); B(s, 0.05 + Math.cos(t * 17 + 2) * 0.3, 1.24 + S(t * 17 + 2) * 0.34, -0.6);
      s.fall = S(t * 5.5) * 0.24 * k; s.flip = S(t * 7.7) * 0.12 * k; s.say = t > 0.2 ? 'Whoa!' : '';
    } else {
      body(s, 0.7, 0.1, 0.32); F(s, -0.3, 1.52, 0.12 + (t - 1.8) * 0.42); B(s, -0.1, 0.88, -0.32); s.nod = -0.12; s.tilt = -0.12; s.say = 'Phew';
    }
  } },
  { name: 'butter', dur: 2.3, run: (s, t) => {
    // auf dem Ende des Boards einmal herum
    const k = bump(0.15, 2.2, 0.4, t);
    body(s, 0.6, 0.12, 0.2, -0.2 * k); F(s, -0.1, 1.42, 0.62); B(s, 0.1, 1.05, -0.64);
    s.flip = 0.36 * k; s.spin = ss(0.35, 2, t) * PI * 2; s.hop = 0.34 * k;
  } },
  { name: 'snowball', dur: 3.5, run: (s, t) => {
    // bückt sich, formt einen Ball, wirft ihn an die Scheibe
    if (t < 0.7) (body(s, 0.4, 0.95, 0.4), F(s, -0.42, 0.14, 0.18), B(s, -0.42, 0.14, -0.02), (s.nod = -0.2));
    else if (t < 1.5) (body(s, 0.68, 0.1, 0.35), F(s, -0.42, 1.06 + S(t * 22) * 0.03, 0.12), B(s, -0.42, 1.0 - S(t * 22) * 0.03, 0.06), (s.nod = -0.25), (s.ball = 0));
    else if (t < 1.8) (body(s, 0.66, -0.12, -0.5), F(s, -0.35, 1.2, 0.4), B(s, 0.3, 1.55, -0.45), (s.ball = 0));
    else {
      body(s, 0.68, 0.34, 0.9); F(s, 0, 0.9, 0.4); B(s, -0.52, 1.25, 0.1);
      if (t > 2.35) (body(s, 0.7, 0.05, 0.32), F(s, -0.3, 1.32, 0.14), B(s, -0.3, 1.32, -0.06), (s.nod = -0.12 + S(t * 24) * 0.05), (s.tilt = 0.12));
      s.ball = (t - 1.86) / 0.34; s.say = t > 2.3 ? 'Hehe' : 'Catch!';
    }
  } },
  { name: 'flex', dur: 2.6, calm: true, run: (s, t) => {
    const a = t % 1.3 < 0.65 ? 1 : -1, p = Math.abs(S(t * 9.6)) * 0.04;
    body(s, 0.72 - p, -0.1, 0.3 + a * 0.35, a * 0.12); F(s, -0.12, 1.5 + p, 0.5); B(s, -0.02, 1.5 + p, -0.5);
    s.look = a * 0.55; s.say = 'Boom!';
  } },
  { name: 'chicken', dur: 3, run: (s, t) => {
    const w = Math.abs(S(t * 13)), step = S(t * 6.5);
    body(s, 0.56 + w * 0.05, 0.42, 0.3, step * 0.1); F(s, -0.16, 1.06 + w * 0.16, 0.4 + w * 0.12); B(s, 0, 1.06 + w * 0.16, -0.36 - w * 0.12);
    s.nod = S(t * 13) * 0.3; s.sway = step * 0.07; s.hop = w * 0.14; s.look = step * 0.35; s.say = t < 2 ? 'Bawk!' : '';
  } },
  { name: 'disco', dur: 3.2, run: (s, t) => {
    const up = Math.floor(t / 0.4) % 2 === 0;
    if (up) (body(s, 0.75, -0.08, 0.05, -0.18), F(s, -0.08, 1.72, 0.55));
    else (body(s, 0.66, 0.14, 0.6, 0.14), F(s, -0.42, 0.74, -0.28));
    B(s, -0.08, 0.9, -0.32); s.sway = up ? 0.08 : -0.07; s.look = up ? 0.35 : -0.3; s.nod = up ? 0.12 : -0.1;
  } },
  { name: 'surf', dur: 2.8, run: (s, t) => {
    const w = S(t * 3.6);
    body(s, 0.48 + w * 0.05, 0.3, 0.75, w * 0.12); F(s, -0.2, 1.05 + w * 0.12, 0.72); B(s, 0.05, 1.12 - w * 0.12, -0.66);
    s.flip = w * 0.13; s.fall = Math.cos(t * 3.6) * 0.09; s.hop = 0.12 + S(t * 3.6 + 1) * 0.12; s.say = t < 1.8 ? 'Surf’s up!' : '';
  } },
  { name: 'shrug', dur: 1.7, calm: true, run: (s, t, f) => {
    const k = bump(0, 1, 0.22, f);
    body(s, 0.74 + k * 0.03, -0.03, 0.32); F(s, -0.34, 1.0 + k * 0.16, 0.52); B(s, -0.28, 1.0 + k * 0.16, -0.5); s.tilt = 0.3 * k; s.say = '...?';
  } },
  { name: 'sneeze', dur: 2.7, run: (s, t) => {
    if (t < 1.25) {
      const k = ss(0.1, 1.2, t);
      body(s, 0.74, -0.24 * k, 0.32); F(s, -0.32, 1.1 + k * 0.28, 0.16); B(s, -0.3, 1.1 + k * 0.28, -0.08); s.nod = 0.42 * k; s.say = t > 0.4 ? 'Ah... ah...' : '';
    } else {
      const k = 1 - ss(1.75, 2.5, t);
      body(s, 0.72 - 0.16 * k, 0.95 * k, 0.32); F(s, -0.42, 0.95 + (1 - k) * 0.4, 0.14); B(s, -0.4, 0.95 - (1 - k) * 0.1, -0.1);
      s.nod = -0.35 * k; s.hop = bump(1.25, 1.55, 0.1, t) * 0.35; s.snap = t < 1.4; s.say = t < 2.3 ? 'CHOO!' : '';
    }
  } },
  { name: 'faceplant', dur: 4, run: (s, t) => {
    // fällt steif wie ein Brett in den Schnee, bleibt liegen, springt wieder auf
    if (t < 0.5) return void (body(s, 0.76, -0.06, 0.3), F(s, -0.02, 0.72, 0.34), B(s, 0, 0.72, -0.34), (s.tilt = 0.1), (s.spin = -ss(0, 0.5, t) * 0.8));
    if (t < 2.7) {
      s.spin = -0.8;
      const k = Math.min(1, Math.pow((t - 0.5) / 0.55, 2.4)), tap = t > 1.6 ? Math.max(0, S(t * 16)) * 0.09 : 0;
      body(s, 0.78, -0.03, 0.02); F(s, 0.02, 0.7, 0.3 + tap); B(s, 0.02, 0.7, -0.3);
      s.fall = k * 1.5; s.snap = true; s.look = -0.36; s.say = t > 1.15 ? (t > 1.9 ? 'I’m ok' : 'Oof') : '';
      return;
    }
    const f = Math.min(1, (t - 2.7) / 0.5);
    s.spin = (ss(0, 1, f) - 1) * 0.8; s.fall = (1 - ss(0, 1, f)) * 1.5; s.hop = S(f * PI) * 0.8;
    body(s, 0.77, -0.05, 0.36); F(s, -0.12, 1.7, 0.5); B(s, 0, 1.7, -0.5);
    if (f > 0.9 && t < 3.3) s.squash = 0.6;
    if (t > 3.1) s.say = 'Ta-da!';
  } },
  { name: 'headspin', dur: 3.6, run: (s, t) => {
    // Kopfstand und auf der Mütze kreiseln
    const k = bump(0.4, 3.3, 0.55, t);
    if (t < 0.35) return crouch(s);
    body(s, 0.6, 0.02, 0.1); F(s, -0.1, 1.28, 0.62); B(s, 0.02, 1.28, -0.62);
    s.flip = k * PI; s.spin = ss(0.7, 3.1, t) * PI * 8; s.hop = (bump(0.35, 0.95, 0.25, t) + bump(2.75, 3.35, 0.25, t)) * 0.7;
    if (t > 3.3) s.squash = 0.7;
    if (t > 0.9 && t < 2.6) s.say = 'Wheee!';
  } },
  { name: 'twirl', dur: 2.2, run: (s, t) => {
    // Pirouette
    const k = bump(0.1, 2.1, 0.35, t);
    body(s, 0.74, 0, 0.3); F(s, -0.14 * k, 1.3 + 0.45 * k, 0.12); B(s, 0.02, 1.3 + 0.45 * k, -0.12);
    s.spin = ss(0.15, 2, t) * PI * 6; s.hop = k * 0.1; s.nod = 0.1 * k;
  } },
  { name: 'look', dur: 2.3, calm: true, run: (s, t) => {
    // Hand über die Augen und umschauen
    body(s, 0.72, 0.1, 0.35 + S(t * 2.6) * 0.3); F(s, -0.36, 1.46, 0.16); B(s, -0.1, 0.9, -0.33); s.look = S(t * 2.6) * 0.6; s.nod = -0.04;
  } },
];
export const EMOTE = Object.fromEntries(EMOTES.map((e) => [e.name, e])) as Record<string, Emote>;

/** Zufall ohne Wiederholung: erst alle einmal, dann neu gemischt */
export class Playlist {
  private bag: Emote[] = [];
  private last = '';
  next(calm: boolean): Emote {
    if (!this.bag.length) {
      this.bag = EMOTES.filter((e) => !calm || e.calm);
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
      if (this.bag.length > 1 && this.bag[this.bag.length - 1].name === this.last) this.bag.unshift(this.bag.pop()!);
    }
    const e = this.bag.pop()!;
    this.last = e.name;
    return e;
  }
}
export const emptyPose = (): Pose => ({ hipY: 0, hipX: 0, pitch: 0, twist: 0, roll: 0, handF: new THREE.Vector3(), handB: new THREE.Vector3() });
