// Steuerung mit einem Daumen (oder der Maus): irgendwo hinlegen und seitlich ziehen = lenken.
// Schnell wischen = Trick bzw. Sprung: seitlich = Drehung, hoch = Salto (am Boden: Ollie), runter = Grab.
// Tastatur: Pfeile/A-D lenken; in der Luft ist jeder Tastendruck ein Trick (← → Spin, ↑ Flip, ↓ Grab),
// am Boden springt ↑ / W / Leertaste.

export type Swipe = 'left' | 'right' | 'up' | 'down';

interface Track {
  id: number;
  /** Ankerpunkt fürs Lenken (wandert mit, wenn man weit zieht) */
  anchorX: number;
  x: number;
  y: number;
  /** letzte Positionen für die Wisch-Erkennung */
  samples: { t: number; x: number; y: number }[];
  lastSwipe: Swipe | null;
  lastSwipeT: number;
  startT: number;
  /** dieser Finger hat einen Grab ausgelöst und hält ihn */
  grabbing: boolean;
}

const STEER_PX = 46;
const WINDOW = 170; // ms
const SWIPE_PX = 38;

export class Input {
  enabled = false;
  touchUsed = false;
  /** Wird vom Spiel gesetzt: in der Luft lenkt man nicht, seitliche Wischer sind dann Drehungen */
  air = false;
  private keys = new Set<string>();
  private queue: Swipe[] = [];
  private tracks = new Map<number, Track>();
  private steerId: number | null = null;
  private steerTouch = 0;
  private keyGrab = false;
  /** sichtbarer Daumen-Kreis und Wisch-Spur */
  onThumb?: (x: number, y: number, steer: number, on: boolean) => void;
  onSwipeFx?: (s: Swipe, x: number, y: number) => void;

  constructor(layer: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(k);
      if (!this.enabled) return;
      const s: Swipe | null = k === 'arrowleft' || k === 'a' || k === 'q' ? 'left' : k === 'arrowright' || k === 'd' ? 'right' : k === 'arrowup' || k === 'w' || k === ' ' || k === 'z' ? 'up' : k === 'arrowdown' || k === 's' ? 'down' : null;
      if (s) {
        // seitliche Tasten lenken am Boden; nur in der Luft sind sie ein Trick
        if (s === 'left' || s === 'right') {
          if (this.air) this.queue.push(s);
        } else {
          this.queue.push(s);
          if (s === 'down') this.keyGrab = true;
        }
      }
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      if (k === 'arrowdown' || k === 's') this.keyGrab = false;
    });
    window.addEventListener('blur', () => this.reset());

    layer.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.pointerType !== 'mouse') this.touchUsed = true;
      e.preventDefault();
      try {
        layer.setPointerCapture(e.pointerId);
      } catch {
        /* egal */
      }
      const now = performance.now();
      const tr: Track = { id: e.pointerId, anchorX: e.clientX, x: e.clientX, y: e.clientY, samples: [{ t: now, x: e.clientX, y: e.clientY }], lastSwipe: null, lastSwipeT: 0, startT: now, grabbing: false };
      this.tracks.set(e.pointerId, tr);
      if (this.steerId === null) {
        this.steerId = e.pointerId;
        this.steerTouch = 0;
        this.onThumb?.(e.clientX, e.clientY, 0, true);
      }
    });
    layer.addEventListener('pointermove', (e) => {
      const tr = this.tracks.get(e.pointerId);
      if (!tr) return;
      // zusammengefasste Bewegungen einzeln auswerten (schnelle Wischer auf dem Handy)
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const ev of evs.length ? evs : [e]) this.move(tr, ev.clientX, ev.clientY, performance.now());
    });
    const end = (e: PointerEvent) => {
      const tr = this.tracks.get(e.pointerId);
      if (!tr) return;
      this.move(tr, e.clientX, e.clientY, performance.now(), true);
      this.tracks.delete(e.pointerId);
      if (e.pointerId === this.steerId) {
        this.steerId = null;
        this.steerTouch = 0;
        this.onThumb?.(e.clientX, e.clientY, 0, false);
        // ein anderer Finger übernimmt das Lenken
        const next = this.tracks.values().next().value as Track | undefined;
        if (next) {
          this.steerId = next.id;
          next.anchorX = next.x;
        }
      }
    };
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);
  }

  private move(tr: Track, x: number, y: number, now: number, release = false) {
    tr.x = x;
    tr.y = y;
    if (tr.id === this.steerId) {
      const dx = x - tr.anchorX;
      const c = Math.max(-STEER_PX, Math.min(STEER_PX, dx));
      this.steerTouch = c / STEER_PX;
      if (Math.abs(dx) > STEER_PX) tr.anchorX = x - Math.sign(dx) * STEER_PX;
      this.onThumb?.(x, y, this.steerTouch, true);
    }
    tr.samples.push({ t: now, x, y });
    while (tr.samples.length > 2 && now - tr.samples[0].t > WINDOW) tr.samples.shift();
    const o = tr.samples[0];
    const dx = x - o.x, dy = y - o.y;
    const dist = Math.hypot(dx, dy);
    // in der Luft etwas mehr Weg verlangen, damit normales Lenken nicht dreht
    const need = this.air ? SWIPE_PX + 6 : SWIPE_PX;
    if (dist < (release ? need * 0.8 : need)) return;
    const horiz = Math.abs(dx) > Math.abs(dy) * 1.15;
    const vert = Math.abs(dy) > Math.abs(dx) * 0.9;
    let s: Swipe | null = null;
    if (horiz) s = dx > 0 ? 'right' : 'left';
    else if (vert) s = dy < 0 ? 'up' : 'down';
    if (!s) return;
    // gleiche Richtung erst nach kurzer Pause noch einmal (sonst zählt ein langer Wischer mehrfach)
    if (s === tr.lastSwipe && now - tr.lastSwipeT < 210) {
      tr.samples = [{ t: now, x, y }];
      return;
    }
    tr.lastSwipe = s;
    tr.lastSwipeT = now;
    tr.samples = [{ t: now, x, y }];
    // am Boden sind seitliche Bewegungen Lenken, kein Trick
    if ((s === 'left' || s === 'right') && !this.air) return;
    if (s === 'down') tr.grabbing = true;
    if (tr.id === this.steerId) tr.anchorX = x - this.steerTouch * STEER_PX;
    this.queue.push(s);
    this.onSwipeFx?.(s, x, y);
  }

  /** Alle Wischer/Tasten seit dem letzten Bild. */
  takeSwipes(): Swipe[] {
    if (!this.queue.length) return this.queue;
    const q = this.queue;
    this.queue = [];
    return this.enabled ? q : [];
  }

  /** Grab halten: Finger nach dem Runter-Wischer noch auf dem Bildschirm, oder ↓ gedrückt */
  get grabHeld() {
    if (this.keyGrab) return true;
    for (const t of this.tracks.values()) if (t.grabbing) return true;
    return false;
  }

  /** Nach der Landung: Lenken neu vom aktuellen Fingerpunkt aus (kein Ruck durch die Wischer) */
  landed() {
    for (const t of this.tracks.values()) {
      t.grabbing = false;
      if (t.id === this.steerId) {
        t.anchorX = t.x;
        this.steerTouch = 0;
      }
    }
  }

  get steer() {
    if (!this.enabled || this.air) return 0;
    return Math.max(-1, Math.min(1, this.steerTouch + this.keySteer()));
  }

  private keySteer() {
    const k = this.keys;
    let s = 0;
    if (k.has('a') || k.has('arrowleft') || k.has('q')) s -= 1;
    if (k.has('d') || k.has('arrowright')) s += 1;
    return s;
  }

  get brake() {
    return false;
  }

  reset() {
    this.keys.clear();
    this.queue = [];
    this.tracks.clear();
    this.steerId = null;
    this.steerTouch = 0;
    this.keyGrab = false;
    this.onThumb?.(0, 0, 0, false);
  }
}
