// 7.2: Lauf-Recap auf der Ergebnis-Karte. Während der Fahrt wird die Figur 30-mal pro Sekunde aufgenommen
// (Lage, Haltung, Grab), dazu jeder gestandene Trick. Am Ende laufen die besten Sprünge als kurze, hart
// geschnittene Clips, bis "Ride again" von selbst startet.
import * as THREE from 'three';
import type { Grab } from './rider/tricks';

export const REC_HZ = 30;
const MAX_SECS = 300;
const F = 14; // Werte pro Bild
export type RigMode = 'stand' | 'ride' | 'air' | 'grind' | 'bail';
const MODES: RigMode[] = ['stand', 'ride', 'air', 'grind', 'bail'];
const GRABS: (Grab | null)[] = [null, 'indy', 'mute', 'melon', 'stalefish', 'nose', 'tail', 'method', 'japan'];

export interface RecapPose {
  mode: RigMode;
  grab: Grab | null;
  grabW: number;
  charge: number;
  lean: number;
  speed: number;
}

export interface RecapEvent {
  /** Absprung und Landung (Aufnahme-Zeit) */
  t0: number;
  t1: number;
  pts: number;
  name: string;
  bail?: boolean;
  /** Sprung ohne Trick (nur gezeigt, wenn es zu wenig Tricks gibt) */
  air?: boolean;
  /** kein Sprung: schnellste Stelle des Laufs (km/h), wenn es gar nichts anderes gibt */
  kmh?: number;
}

export interface Clip extends RecapEvent {
  /** Ausschnitt, der gezeigt wird */
  a: number;
  b: number;
  cam: number;
}

export class RecapRec {
  private buf = new Float32Array(F * REC_HZ * MAX_SECS);
  n = 0;
  t = 0;
  events: RecapEvent[] = [];

  reset() {
    this.n = 0;
    this.t = 0;
    this.events = [];
  }

  /** Fahrzeit weiterzählen und, wenn fällig, ein Bild aufnehmen */
  sample(dt: number, root: THREE.Object3D, p: RecapPose) {
    this.t += dt;
    const want = Math.floor(this.t * REC_HZ);
    while (this.n <= want && (this.n + 1) * F <= this.buf.length) {
      const o = this.n * F, b = this.buf, q = root.quaternion, x = root.position;
      b[o] = x.x;
      b[o + 1] = x.y;
      b[o + 2] = x.z;
      b[o + 3] = q.x;
      b[o + 4] = q.y;
      b[o + 5] = q.z;
      b[o + 6] = q.w;
      b[o + 7] = MODES.indexOf(p.mode);
      b[o + 8] = Math.max(0, GRABS.indexOf(p.grab));
      b[o + 9] = p.grabW;
      b[o + 10] = p.charge;
      b[o + 11] = p.lean;
      b[o + 12] = p.speed;
      this.n++;
    }
  }

  get dur() {
    return Math.max(0, (this.n - 1) / REC_HZ);
  }

  /** Stand zur Zeit t auf root übertragen; Haltung zurück */
  pose(t: number, root: THREE.Object3D, qa: THREE.Quaternion, qb: THREE.Quaternion): RecapPose {
    const f = Math.max(0, Math.min(this.n - 1.001, t * REC_HZ));
    const i = Math.floor(f), k = f - i, b = this.buf;
    const a = i * F, c = a + F;
    root.position.set(b[a] + (b[c] - b[a]) * k, b[a + 1] + (b[c + 1] - b[a + 1]) * k, b[a + 2] + (b[c + 2] - b[a + 2]) * k);
    qa.set(b[a + 3], b[a + 4], b[a + 5], b[a + 6]);
    qb.set(b[c + 3], b[c + 4], b[c + 5], b[c + 6]);
    root.quaternion.copy(qa).slerp(qb, k);
    const n = k < 0.5 ? a : c;
    return {
      mode: MODES[b[n + 7]] ?? 'ride',
      grab: GRABS[b[n + 8]] ?? null,
      grabW: b[a + 9] + (b[c + 9] - b[a + 9]) * k,
      charge: b[a + 10],
      lean: b[a + 11] + (b[c + 11] - b[a + 11]) * k,
      speed: b[a + 12],
    };
  }

  /** Geschwindigkeit (Welt) zur Zeit t aus der Aufnahme */
  vel(t: number, out: THREE.Vector3) {
    const i = Math.max(0, Math.min(this.n - 2, Math.floor(t * REC_HZ)));
    const a = i * F, c = a + F, b = this.buf;
    return out.set(b[c] - b[a], b[c + 1] - b[a + 1], b[c + 2] - b[a + 2]).multiplyScalar(REC_HZ);
  }

  /**
   * Die besten Momente: bis zu 3 Sprünge nach Punkten, in Fahr-Reihenfolge. Gibt es kaum Tricks, darf ein Sturz
   * dazu (die sind auch sehenswert). Jeder Clip: kurz vor dem Absprung bis kurz nach der Landung.
   */
  pick(): Clip[] {
    const end = this.dur - 0.1;
    const ok = this.events.filter((e) => e.t1 + 0.3 < end && e.t0 > 0.2);
    const tricks = ok.filter((e) => !e.bail && !e.air && e.pts > 0).sort((a, b) => b.pts - a.pts);
    const out: RecapEvent[] = tricks.slice(0, 3);
    // wenig Tricks (neue Spieler springen meist nur): die weitesten Sprünge auffüllen
    if (out.length < 3) {
      const airs = ok.filter((e) => e.air).sort((a, b) => b.t1 - b.t0 - (a.t1 - a.t0));
      out.push(...airs.slice(0, 3 - out.length));
    }
    if (out.length < 2) {
      const bail = ok.filter((e) => e.bail).pop();
      if (bail) out.push(bail);
    }
    // gar nichts: die schnellste Stelle des Laufs
    if (!out.length && end > 4) {
      let best = 0, bi = -1;
      for (let i = REC_HZ * 2; i < Math.floor((end - 1) * REC_HZ); i++) {
        const v = this.buf[i * F + 12];
        if (v > best) (best = v), (bi = i);
      }
      if (bi > 0) {
        const t = bi / REC_HZ;
        out.push({ t0: t - 0.6, t1: t + 0.6, pts: 0, name: 'Full speed', kmh: Math.round(best * 3.6) });
      }
    }
    out.sort((a, b) => a.t0 - b.t0);
    let cam = Math.floor(Math.random() * 3);
    return out.map((e) => {
      if (e.kmh) return { ...e, a: e.t0 - 0.8, b: Math.min(end, e.t1 + 0.6), cam: 2 };
      const air = e.t1 - e.t0;
      // lange Flüge: der Anfang fällt weg, damit der Clip kurz bleibt
      const a = Math.max(e.t0 - 0.3, e.t1 - Math.min(air, 1.7) - 0.25);
      const b = Math.min(end, e.t1 + (e.bail ? 0.9 : 0.4));
      return { ...e, a, b, cam: cam++ % 3 };
    });
  }
}
