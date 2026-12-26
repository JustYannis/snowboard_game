// Bestenliste: Top 10 insgesamt, diese Woche und heute (Zeiten in UTC, Woche ab Montag).
// Mit Server (VITE_LB_URL beim Bauen gesetzt) gilt die weltweite Liste, sonst die eigenen Läufe
// auf diesem Gerät. Namen: CrazyGames-Name, wenn angemeldet (der Server prüft den Anmelde-Nachweis),
// sonst "Rider" + 4 Ziffern. Freie Namen gibt es nicht.
// Ab 7.0 liefert der Server Pokale mit (tr, cuts, /me, Liste "trophies"). Der alte Server kennt nichts davon:
// dann bleiben alle Felder leer, und das Spiel zeigt keinen Pokal (wie 6.2.3).
import { POKI } from './poki';
import { Cuts, Tr, TrophyEntry, cutsOf, entryOf, trOf, PUB_RE } from './trophy';

export type Period = 'all' | 'week' | 'day';
export interface LbRow {
  name: string;
  score: number;
  me: boolean;
  /** Kennung des Spielers (nur intern, um Ghosts ihrem Platz zuzuordnen) */
  pub?: string;
  /** Pokale des Spielers (ab 7.0, nur wenn der Server sie schickt) */
  tr?: Tr;
}
export interface LbView {
  rows: LbRow[];
  /** eigener Platz, wenn nicht in den Top 10 */
  me: { rank: number; score: number; tr?: Tr } | null;
  online: boolean;
  /** nur "day" mit neuem Server: Pokal-Grenzen der heutigen Liste */
  cuts?: Cuts;
}

/** Antwort von /me: eigene Pokale (Server ab 7.0) */
export interface MeInfo {
  tr: Tr;
  /** neueste zuerst, höchstens 30 */
  list: TrophyEntry[];
  yesterday: TrophyEntry | null;
  streak: number;
  /** letzter abgeschlossener Tag ('' = noch keiner) */
  closed: string;
  /** heute beim Server (UTC) */
  day: string;
  /** Sekunden bis 00:00 UTC */
  resetIn: number;
}

const URL_BASE = ((import.meta.env.VITE_LB_URL as string | undefined) || '').replace(/\/+$/, '');
const KEY = 'shred-park-lb' + ((import.meta.env.VITE_SAVE_SUFFIX as string | undefined) || '');
const CACHE_MS = 45_000;
/** eigene Pokale (/me) höchstens alle 5 Minuten neu laden */
const ME_MS = 5 * 60_000;

interface Store {
  pid: string;
  pub: string;
  runs: { s: number; ts: number }[];
  /**
   * 7.0: wem pub gehört: '' = Gast dieses Geräts, sonst der Name des Kontos, das zuletzt eingetragen hat.
   * Fehlt bei Speichern aus 6.2.3 (dann unbekannt, bis zum nächsten Lauf).
   */
  who?: string;
}

/** gleiche Rechnung wie auf dem Server (server/src/worker.ts) */
export function guestName(pid: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < pid.length; i++) h = Math.imul(h ^ pid.charCodeAt(i), 0x01000193) >>> 0;
  return 'Rider' + (1000 + (h % 9000));
}

export function dayKey(ts: number) {
  return new Date(ts).toISOString().slice(0, 10);
}
/** Name eines eigenen Laufs in der Liste: heute die Uhrzeit, sonst Tag und Uhrzeit (Ortszeit) */
function runLabel(ts: number, p: Period) {
  const d = new Date(ts);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return p === 'day' ? time : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`;
}
export function weekKey(ts: number) {
  const d = new Date(ts);
  const back = (d.getUTCDay() + 6) % 7;
  return dayKey(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back));
}

/** ein Ghost mit seinem Platz in der heutigen Bestenliste */
export interface GhostInfo {
  name: string;
  score: number;
  data: string;
  rank: number;
  /** Pokale des Fahrers (ab 7.0, wenn der Server sie schickt) */
  tr?: Tr;
}

/**
 * Platz jedes Ghosts wie in der Tafel "Today". Die Ghosts sind die Besten der heutigen Strecke, nach Punkten geordnet
 * (der eigene mitgezählt); die Tafel zählt aber auch Läufe ohne Fahrlinie mit. Deshalb dort nachsehen; wer nicht unter
 * ihren Top 10 steht, kommt in Ghost-Reihenfolge danach. Ohne Tafel (Server antwortet nicht) gilt die Reihenfolge der Ghosts.
 */
function rankAll<T extends { pub: string; order: number }>(day: LbView | null, list: T[]): (T & { rank: number })[] {
  let next = day?.online ? day.rows.length : 0;
  return list.map((g) => {
    if (!day?.online) return { ...g, rank: g.order };
    const i = day.rows.findIndex((r) => r.pub === g.pub);
    next = i >= 0 ? next : Math.max(next + 1, g.order);
    return { ...g, rank: i >= 0 ? i + 1 : next };
  });
}

function newPid() {
  const a = new Uint8Array(15);
  crypto.getRandomValues(a);
  return 'g:' + Array.from(a, (b) => (b % 36).toString(36)).join('');
}

export class Leaderboard {
  readonly online = !!URL_BASE;
  private st: Store;
  private cgName: string | null = null;
  /** day: UTC-Tag beim Laden; pub: mit welcher Kennung geladen (die "me"-Markierung gilt nur für sie) */
  private cache = new Map<Period, { at: number; v: LbView; day: string; pub: string }>();
  private tokenFn: () => Promise<string | null> = async () => null;
  /** Kennung des Kontos aus dem Spielstand (save.trophyPub): gilt, solange dieses Gerät noch keine eigene hat */
  private savedPub: () => string = () => '';
  /** 7.0: Hat auf dem Gerät nur dieser Spieler gespielt (Name, '' = Gast)? Dann gehört dem Gast auch ein pub ohne who (aus 6.2.3). */
  private onlyMe: (name: string) => boolean = () => false;
  /** Kennung aus der letzten Eintragung, wenn der Server sie dem angemeldeten Konto zugeordnet hat (nur diese Sitzung) */
  private acct = '';
  /** Der Server kennt Pokale (Grenzen in der Tagesliste oder /me mit Daten gesehen) */
  private v7 = false;
  /** /me gibt es nicht (alter Server) oder Pokale sind dort aus: in dieser Sitzung nicht mehr fragen */
  private meOff = false;
  private meMemo: { pub: string; at: number; day: string; v: MeInfo } | null = null;
  private meJob: { pub: string; job: Promise<MeInfo | null> } | null = null;
  private troMemo: { pub: string; at: number; v: LbView } | null = null;
  private troJob: { pub: string; job: Promise<LbView | null> } | null = null;
  /**
   * zählt Eintragungen, die Pokale verschoben haben können: eine Antwort von /me oder der Pokal-Liste, die vorher losging,
   * gilt nicht mehr (sie kann einen Pokal zeigen, der inzwischen beim Konto liegt)
   */
  private gen = 0;

  constructor() {
    let st: Store | null = null;
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d && typeof d.pid === 'string' && /^g:[a-z0-9]{12,32}$/.test(d.pid) && Array.isArray(d.runs)) st = d;
    } catch {
      /* kein Speicher */
    }
    this.st = st ?? { pid: newPid(), pub: '', runs: [] };
    this.store();
  }

  /** CrazyGames-Konto verbinden (Name + Nachweis für den Server) */
  setUser(name: string | null, tokenFn?: () => Promise<string | null>) {
    if (name !== this.cgName) {
      this.cache.clear();
      // die Kennung des Kontos aus dieser Sitzung gilt nur für dieses Konto
      this.acct = '';
    }
    this.cgName = name;
    if (tokenFn) this.tokenFn = tokenFn;
  }

  get name() {
    return this.cgName || guestName(this.st.pid);
  }

  /** Prüfung für pub ohne who (das Spiel gibt sie: es kennt die Spielstände auf dem Gerät) */
  setOnlyMe(fn: (name: string) => boolean) {
    this.onlyMe = fn;
  }

  /** Kennung des Kontos aus dem Spielstand nachreichen (das Spiel gibt sie, der Spielstand kann wechseln) */
  setSavedPub(fn: () => string) {
    this.savedPub = fn;
  }

  /**
   * 7.0: pub ohne who von einem Gerät, auf dem noch nie 6.2 oder neuer lief (aus 6.1 oder älter): Sie kann die eines
   * damals angemeldeten Kontos sein. Als "gehört jemand Unbekanntem" merken; der nächste Lauf setzt who neu.
   */
  distrustOld() {
    if (this.st.pub && this.st.who === undefined) {
      this.st.who = '?';
      this.store();
    }
  }

  /**
   * Welche Kennung zählt: angemeldet die des Kontos aus dem Spielstand (ein anderes Gerät kennt sie vor dem ersten Lauf),
   * sonst die dieses Geräts aus der letzten Eintragung (wie 6.2.3), sonst die aus dem Spielstand.
   */
  get pub() {
    const saved = this.savedPub();
    const ok = PUB_RE.test(saved);
    if (this.cgName && ok) return saved;
    return this.st.pub || (ok ? saved : '');
  }

  /** Kennung des angemeldeten Kontos, wie der Server sie bei der letzten Eintragung bestätigt hat ('' = keine) */
  get accountPub() {
    return this.acct;
  }

  /**
   * Kennung für die eigenen Pokale (/me, Pokal-Liste, Status-Zeile im Menü): nur eine, die sicher diesem Spieler gehört.
   * Angemeldet: die des Kontos (Spielstand, Eintragung dieser Sitzung oder letzte Eintragung dieses Kontos auf dem Gerät).
   * Gast: nur die aus einer Gast-Eintragung. Nach dem Abmelden steht in pub noch die des Kontos; mit ihr bekäme der
   * Gast-Spielstand die Pokale des Kontos (und ihre Belohnungen) ein zweites Mal. '' = keine (dann keine Pokale abfragen).
   * pub aus 6.2.3 (ohne who): gilt nur für Gäste und nur, wenn auf dem Gerät kein Konto einen Spielstand hat (die
   * meisten Gäste). Angemeldet nie: die pub kann auch die des Gastes auf diesem Gerät sein, das Konto bekäme dann dessen
   * Pokale (und der Gast sie später ein zweites Mal). Sonst erst nach dem nächsten Lauf (der setzt who).
   */
  get trophyKey() {
    const s = this.st;
    const name = this.cgName || '';
    const ok = PUB_RE.test(s.pub) && (s.who === name || (s.who === undefined && !this.cgName && this.onlyMe('')));
    if (this.cgName) {
      const saved = this.savedPub();
      if (PUB_RE.test(saved)) return saved;
      if (this.acct) return this.acct;
    }
    return ok ? s.pub : '';
  }

  /** Der Server zeigt Pokale (sonst bleibt alles wie 6.2.3) */
  get trophies() {
    return this.v7;
  }

  /** Lohnt sich die Frage nach Pokalen? (offline oder alter Server: nein) */
  get trophyAsk() {
    return this.online && !this.meOff;
  }

  /** Lauf eintragen (Gesamtpunkte und Laufzeit in Sekunden) */
  async submit(score: number, secs: number, extra?: { course: string; ghost: string }) {
    score = Math.max(0, Math.round(score));
    if (score <= 0) return;
    const runs = this.st.runs;
    runs.push({ s: score, ts: Date.now() });
    // nur das Nötige behalten: die 10 besten insgesamt und die 10 besten dieser Woche und von heute
    runs.sort((a, b) => b.s - a.s);
    const wk = weekKey(Date.now()), dy = dayKey(Date.now());
    const keep = new Set([...runs.slice(0, 10), ...runs.filter((r) => weekKey(r.ts) === wk).slice(0, 10), ...runs.filter((r) => dayKey(r.ts) === dy).slice(0, 10)]);
    this.st.runs = runs.filter((r) => keep.has(r));
    this.store();
    this.cache.clear();
    if (!this.online) return;
    // wie in 6.1.1: die Ergebnis-Karte wartet auf die Antwort
    await this.send(score, secs, extra);
  }

  private async send(score: number, secs: number, extra?: { course: string; ghost: string }) {
    // angemeldet beim Absenden (die Antwort kann nach einem Wechsel kommen)
    const who = this.cgName;
    try {
      const token = this.cgName ? await this.tokenFn() : null;
      const res = await fetch(URL_BASE + '/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pid: this.st.pid, token, score, secs: Math.round(secs * 10) / 10, v: 4, ...(extra?.ghost ? extra : {}) }),
      });
      if (!res.ok) return;
      const d = await res.json();
      // angemeldete Eintragung von einer anderen Kennung aus (z. B. erster Lauf nach dem Anmelden): Der Server hat dabei die
      // Pokale des Gastes ins Konto verschoben. Gemerkte und laufende Pokal-Abfragen sind damit veraltet (nach Gast → Konto
      // → Gast sähe der Gast sonst bis zu 5 Minuten einen Pokal, der schon beim Konto liegt)
      if (token && typeof d.pub === 'string' && d.pub !== this.st.pub) {
        this.gen++;
        this.meMemo = null;
        this.meJob = null;
        this.troJob = null;
      }
      if (typeof d.pub === 'string' && d.pub !== this.st.pub) {
        this.st.pub = d.pub;
        this.store();
      }
      // als Konto eingetragen (der Server gab nicht den Gast-Namen zurück): das ist die Kennung des Kontos
      const guest = typeof d.name === 'string' && d.name === guestName(this.st.pid);
      const acct = who && who === this.cgName && typeof d.pub === 'string' && PUB_RE.test(d.pub) && typeof d.name === 'string' && !guest ? d.pub : '';
      if (who === this.cgName) this.acct = acct;
      // 7.0: merken, wem pub gehört (Gast oder welches Konto), für die Pokale nach einem Abmelden
      if (typeof d.pub === 'string' && d.pub === this.st.pub) {
        // '?': Besitzer unbekannt (z. B. während der Antwort abgemeldet); passt zu keinem Spieler, anders als ein fehlendes who
        const owner = guest ? '' : acct ? (who as string) : '?';
        if (owner !== this.st.who) {
          this.st.who = owner;
          this.store();
        }
      }
    } catch {
      /* offline: bleibt lokal */
    }
    this.cache.clear();
    this.pending.clear();
    this.troMemo = null;
  }

  /** zuletzt geladene Fahrlinien (pub und Reihenfolge bleiben dabei, damit der Platz später neu gezählt werden kann) */
  private ghostMemo: { course: string; at: number; list: (GhostInfo & { pub: string; order: number })[] } | null = null;

  /**
   * Platz jedes Ghosts aus der Tagesliste. Liegt eine frischere Liste im Zwischenspeicher (nach jedem eigenen Lauf wird sie
   * für die Ergebnis-Karte neu geladen), gilt die: wer gerade jemanden überholt hat, sieht den Ghost gleich mit seinem neuen Platz.
   */
  private ranked(course: string, list: (GhostInfo & { pub: string; order: number })[]): GhostInfo[] {
    const hit = course.slice(0, 10) === dayKey(Date.now()) ? this.cache.get('day') : undefined;
    const v = hit && performance.now() - hit.at < CACHE_MS && hit.v.online ? hit.v : null;
    return (v ? rankAll(v, list) : list).map(({ name, score, data, rank, tr }) => ({ name, score, data, rank, ...(tr ? { tr } : {}) }));
  }

  /** schon geladene Fahrlinien dieser Strecke, solange sie frisch sind; sonst null (dann ghosts() fragen) */
  ghostsNow(course: string) {
    const m = this.ghostMemo;
    return m && m.course === course && Date.now() - m.at < 180000 ? this.ranked(course, this.others(m.list)) : null;
  }

  /** ohne die eigene Linie, höchstens 10 (die Mitfahrer im Lauf) */
  private others<T extends { pub: string }>(list: T[]) {
    return list.filter((g) => !this.st.pub || g.pub !== this.st.pub).slice(0, 10);
  }

  /** 7.3: alle geladenen Fahrlinien der Strecke (auch die eigene) für die Replays in der Bestenliste, nach pub */
  async replays(course: string): Promise<Map<string, { name: string; score: number; data: string }>> {
    const m = this.ghostMemo;
    if (!(m && m.course === course && Date.now() - m.at < 180000)) await this.ghosts(course);
    const out = new Map<string, { name: string; score: number; data: string }>();
    const list = this.ghostMemo && this.ghostMemo.course === course ? this.ghostMemo.list : [];
    for (const g of list) if (g.pub && !out.has(g.pub)) out.set(g.pub, { name: g.name, score: g.score, data: g.data });
    return out;
  }

  /** die besten Fahrlinien anderer Spieler auf dieser Tagesstrecke (ohne die eigene), mit ihrem Platz in der Tagesliste */
  async ghosts(course: string): Promise<GhostInfo[]> {
    if (!this.online) return [];
    // nicht vor jedem Lauf alles neu laden: höchstens alle 3 Minuten je Strecke
    const now = this.ghostsNow(course);
    if (now) return now;
    // 7.3: läuft die Abfrage schon (Ghosts und Replays fragen gleichzeitig), auf dieselbe warten
    if (this.ghostJob && this.ghostJob.course === course) return this.ghostJob.job;
    const job = this.loadGhosts(course);
    this.ghostJob = { course, job };
    try {
      return await job;
    } finally {
      if (this.ghostJob?.job === job) this.ghostJob = null;
    }
  }

  private ghostJob: { course: string; job: Promise<GhostInfo[]> } | null = null;

  private async loadGhosts(course: string): Promise<GhostInfo[]> {
    try {
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 8000);
      // die Tagesliste gleich mit anfragen (meist liegt sie schon im Zwischenspeicher): daraus kommt der Platz jedes Ghosts
      const today = course.slice(0, 10) === dayKey(Date.now());
      const [res, day] = await Promise.all([fetch(`${URL_BASE}/ghosts?course=${encodeURIComponent(course)}`, { signal: ctl.signal }), today ? this.view('day') : null]);
      clearTimeout(to);
      if (!res.ok) return [];
      const d = await res.json();
      const all = (d.ghosts as { name: string; score: number; pub: string; data: string; tr?: unknown }[]).map((g, i) => ({
        name: String(g.name).slice(0, 24),
        score: Number(g.score) || 0,
        pub: String(g.pub),
        data: String(g.data),
        order: i + 1,
        tr: trOf(g.tr),
      }));
      const list = rankAll(day, all);
      this.ghostMemo = { course, at: Date.now(), list };
      return this.ranked(course, this.others(list));
    } catch {
      return [];
    }
  }

  /** laufende Abfragen je Zeitraum: wer gleichzeitig dieselbe Liste will, teilt sich eine Anfrage */
  private pending = new Map<Period, { pub: string; job: Promise<LbView> }>();

  view(p: Period): Promise<LbView> {
    // 7.0: Zwischenspeicher und laufende Abfrage nur für dieselbe Kennung (sie kann mit dem Spielstand des Kontos
    // wechseln, sonst stünde "me" an der falschen Zeile). Ohne Wechsel genau wie 6.2.3.
    const pub = this.pub;
    const hit = this.cache.get(p);
    // "Today" von gestern (kurz nach 00:00 UTC) nicht mehr aus dem Zwischenspeicher
    if (hit && hit.pub === pub && performance.now() - hit.at < CACHE_MS && (p !== 'day' || hit.day === dayKey(Date.now()))) return Promise.resolve(hit.v);
    const run = this.pending.get(p);
    if (run && run.pub === pub) return run.job;
    const job = this.fetchView(p, pub).finally(() => this.pending.get(p)?.job === job && this.pending.delete(p));
    this.pending.set(p, { pub, job });
    return job;
  }

  private async fetchView(p: Period, mine: string): Promise<LbView> {
    let v: LbView | null = null;
    if (this.online) {
      try {
        const q = new URLSearchParams({ period: p });
        if (mine) q.set('me', mine);
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 6000);
        const res = await fetch(`${URL_BASE}/top?${q}`, { signal: ctl.signal });
        clearTimeout(to);
        if (res.ok) {
          const d = await res.json();
          v = {
            online: true,
            rows: (d.top as { name: string; score: number; pub: string; tr?: unknown }[]).slice(0, 10).map((r) => {
              const tr = trOf(r.tr);
              return { name: String(r.name).slice(0, 24), score: Number(r.score) || 0, me: !!mine && r.pub === mine, pub: String(r.pub), ...(tr ? { tr } : {}) };
            }),
            me: d.me && typeof d.me.rank === 'number' ? { rank: d.me.rank, score: d.me.score } : null,
          };
          const mt = d.me && trOf(d.me.tr);
          if (v.me && mt) v.me.tr = mt;
          // Grenzen gibt es nur beim neuen Server, und nur für "Today"
          const cuts = p === 'day' ? cutsOf(d.cuts) : undefined;
          if (cuts) {
            v.cuts = cuts;
            this.v7 = true;
          }
        }
      } catch {
        /* Server nicht erreichbar: eigene Läufe zeigen */
      }
    }
    v ??= this.local(p);
    this.cache.set(p, { at: performance.now(), v, day: dayKey(Date.now()), pub: mine });
    return v;
  }

  /** zuletzt geladene Liste dieses Zeitraums ohne neue Anfrage (null = noch keine, oder sie ist von einem anderen UTC-Tag) */
  peek(p: Period): LbView | null {
    const hit = this.cache.get(p);
    return hit && hit.day === dayKey(Date.now()) && hit.pub === this.pub ? hit.v : null;
  }

  /**
   * Eigene Pokale vom Server (/me), höchstens alle 5 Minuten neu, nach 00:00 UTC sofort (der Pokal von gestern ist dann da).
   * null bei jedem Fehler, offline, ohne Kennung oder beim alten Server (der antwortet 404: dann fragt diese Sitzung nicht mehr).
   */
  me(): Promise<MeInfo | null> {
    const pub = this.trophyKey;
    if (!this.trophyAsk || !PUB_RE.test(pub)) return Promise.resolve(null);
    const m = this.meMemo;
    if (m && m.pub === pub && m.day === dayKey(Date.now()) && performance.now() - m.at < ME_MS) return Promise.resolve(m.v);
    if (this.meJob?.pub !== pub) {
      const job = this.fetchMe(pub).finally(() => this.meJob?.job === job && (this.meJob = null));
      this.meJob = { pub, job };
    }
    return this.meJob.job;
  }

  /** zuletzt geladene eigene Pokale (ohne Anfrage) */
  get meNow() {
    const m = this.meMemo;
    return m && m.pub === this.trophyKey ? m.v : null;
  }

  private async fetchMe(pub: string): Promise<MeInfo | null> {
    // Tag beim Absenden: eine Antwort, die kurz vor Mitternacht losging, gilt nicht für den neuen Tag. Der Tag steht auch in
    // der Adresse, damit der Browser keine Antwort von gestern aus seinem Zwischenspeicher gibt (der Server liest nur pub)
    const day = dayKey(Date.now());
    const gen = this.gen;
    try {
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 6000);
      const res = await fetch(`${URL_BASE}/me?pub=${pub}&d=${day}`, { signal: ctl.signal });
      clearTimeout(to);
      if (res.status === 404) {
        this.meOff = true;
        return null;
      }
      if (!res.ok) return null;
      const d = await res.json();
      const tr = trOf(d?.tr);
      if (!tr || !Array.isArray(d.list)) return null;
      const closed = typeof d.closed === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.closed) ? d.closed : '';
      // Pokale beim Server aus (neuer Code, Datenbank noch nicht umgestellt): wie der alte Server behandeln
      if (!(Number(d.api) >= 7 || closed)) {
        this.meOff = true;
        return null;
      }
      this.v7 = true;
      const v: MeInfo = {
        tr,
        list: (d.list as unknown[]).map(entryOf).filter((e): e is TrophyEntry => !!e).slice(0, 30),
        yesterday: entryOf(d.yesterday),
        streak: Math.max(0, Math.floor(Number(d.streak) || 0)),
        closed,
        day: typeof d.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.day) ? d.day : '',
        resetIn: Math.max(0, Number(d.resetIn) || 0),
      };
      // inzwischen ein anderer Spieler: die Antwort gehört dem vorigen
      if (gen !== this.gen) return null;
      // gemerkt für den älteren Tag von Gerät und Server: geht die Uhr des Geräts vor, gilt eine Antwort von vor dem
      // Tagesabschluss nicht für den neuen Tag
      this.meMemo = { pub, at: performance.now(), day: v.day && v.day < day ? v.day : day, v };
      return v;
    } catch {
      return null;
    }
  }

  /**
   * Ewige Pokal-Liste (Reiter "Trophies"): eigener Zwischenspeicher, gehört nicht zu Period (submit, local und rankAll
   * kennen sie nicht). null: nicht zu laden oder der Server kennt sie nicht.
   */
  trophyView(): Promise<LbView | null> {
    if (!this.online || !this.v7) return Promise.resolve(null);
    const pub = this.trophyKey;
    const m = this.troMemo;
    if (m && m.pub === pub && performance.now() - m.at < CACHE_MS) return Promise.resolve(m.v);
    if (this.troJob?.pub !== pub) {
      const job = this.fetchTrophies(pub).finally(() => this.troJob?.job === job && (this.troJob = null));
      this.troJob = { pub, job };
    }
    return this.troJob.job;
  }

  private async fetchTrophies(pub: string): Promise<LbView | null> {
    const gen = this.gen;
    try {
      const q = new URLSearchParams({ period: 'trophies' });
      if (pub) q.set('me', pub);
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 6000);
      const res = await fetch(`${URL_BASE}/top?${q}`, { signal: ctl.signal });
      clearTimeout(to);
      if (!res.ok) return null;
      const d = await res.json();
      if (!Array.isArray(d?.top)) return null;
      const top = d.top as { name: string; pub: string; tr?: unknown }[];
      // alter Server: liefert die normale Liste ohne Pokale
      if (top.some((r) => !trOf(r?.tr))) return null;
      const rows: LbRow[] = top.slice(0, 10).map((r) => {
        const tr = trOf(r.tr)!;
        return { name: String(r.name).slice(0, 24), score: tr.g + tr.s + tr.b, me: !!pub && r.pub === pub, pub: String(r.pub), tr };
      });
      const mt = d.me && typeof d.me.rank === 'number' ? trOf(d.me.tr) : undefined;
      const v: LbView = { online: true, rows, me: mt ? { rank: d.me.rank, score: mt.g + mt.s + mt.b, tr: mt } : null };
      if (gen !== this.gen) return null;
      this.troMemo = { pub, at: performance.now(), v };
      return v;
    } catch {
      return null;
    }
  }

  private local(p: Period): LbView {
    const now = Date.now();
    const ok = (ts: number) => (p === 'all' ? true : p === 'week' ? weekKey(ts) === weekKey(now) : dayKey(ts) === dayKey(now));
    // Poki (ohne Bestenlisten-Server): die eigenen besten Läufe mit Uhrzeit oder Datum statt einer einzelnen Zeile
    if (POKI) {
      const rows = this.st.runs.filter((r) => ok(r.ts)).slice(0, 10).map((r) => ({ name: runLabel(r.ts, p), score: r.s, me: false }));
      return { rows, me: null, online: false };
    }
    // ein Spieler = ein Eintrag (sein bester Lauf im Zeitraum), wie auf dem Server
    const best = this.st.runs.filter((r) => ok(r.ts)).reduce((m, r) => Math.max(m, r.s), 0);
    const rows = best > 0 ? [{ name: this.name, score: best, me: true }] : [];
    return { rows, me: null, online: false };
  }

  private store() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.st));
    } catch {
      /* privater Modus */
    }
  }
}
