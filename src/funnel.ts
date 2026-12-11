// Trichter-Statistik: jedes Gerät meldet einmal, wenn es einen Schritt erreicht (geöffnet, gespielt,
// erster Lauf ...) und einmal je Tag, wenn es an einem späteren Tag wiederkommt. Gesendet wird nur
// der Name des Schritts, keine Kennung. Zu sehen auf der Statistik-Seite ("Wo hören die Spieler auf?").

const URL_BASE = ((import.meta.env.VITE_LB_URL as string | undefined) || '').replace(/\/+$/, '');
const KEY = 'shred-park-funnel' + ((import.meta.env.VITE_SAVE_SUFFIX as string | undefined) || '');
/** Spielzeit-Schritte (Sekunden aktiv gespielt) */
const TIME_STEPS: [number, string][] = [
  [300, 't5'],
  [900, 't15'],
  [1800, 't30'],
];

interface Store {
  done: string[];
  /** gespielte Sekunden */
  play: number;
  /** Tag des ersten Starts (lokal), '' = Spielstand von vor der Statistik */
  first: string;
  /** zuletzt gemeldeter Tag für "back" */
  last: string;
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export class Funnel {
  private st: Store;
  private dirty = 0;

  /**
   * @param veteran Spielstand gab es schon vor der Statistik: dann nichts nachmelden, nur noch "back"
   */
  constructor(veteran: boolean) {
    let st: Store | null = null;
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d && Array.isArray(d.done)) st = { done: d.done.filter((x: unknown) => typeof x === 'string'), play: Number(d.play) || 0, first: String(d.first ?? ''), last: String(d.last ?? '') };
    } catch {
      /* kaputt: neu anfangen */
    }
    const day = today();
    if (!st) {
      st = veteran ? { done: ['*'], play: 0, first: '', last: day } : { done: [], play: 0, first: day, last: day };
      this.st = st;
      this.store();
      if (!veteran) this.hit('open');
      return;
    }
    this.st = st;
    // an einem späteren Tag wieder da
    if (st.last !== day && st.first !== day) {
      st.last = day;
      this.store();
      this.send('back');
    }
  }

  /** Schritt erreicht (wird je Gerät nur einmal gemeldet) */
  hit(ev: string) {
    if (this.st.done.includes('*') || this.st.done.includes(ev)) return;
    this.st.done.push(ev);
    this.store();
    this.send(ev);
  }

  /** aktive Spielzeit mitzählen (nur während wirklich gespielt wird aufrufen) */
  tick(dt: number) {
    if (this.st.done.includes('*') || dt <= 0) return;
    this.st.play += Math.min(dt, 1);
    for (const [sec, ev] of TIME_STEPS) if (this.st.play >= sec && !this.st.done.includes(ev)) this.hit(ev);
    if ((this.dirty += dt) > 10) {
      this.dirty = 0;
      this.store();
    }
  }

  private store() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.st));
    } catch {
      /* voll oder gesperrt */
    }
  }

  private send(ev: string) {
    if (!URL_BASE) return;
    try {
      fetch(URL_BASE + '/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ev }), keepalive: true }).catch(() => {});
    } catch {
      /* offline oder gesperrt (Artefakt) */
    }
  }
}
