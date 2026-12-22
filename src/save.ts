// Spielstand im localStorage (mit Absicherung, falls Speicher gesperrt ist).
// Auf CrazyGames zusätzlich im Data-Modul des SDK: dort hängt er am Konto und wandert auf andere Geräte mit.
import { STARTER } from './config';
import type { Mission } from './progress';
import { cleanCounts, cleanDay, cleanLog, PUB_RE } from './trophy';

export interface SaveData {
  points: number;
  board: number;
  owned: string[];
  eqBoard: string;
  eqOutfit: string;
  eqTrail: string;
  best: number;
  totalTricks: number;
  muted: boolean;
  /** Musik aus (Pause-Menü), Geräusche bleiben */
  musicOff?: boolean;
  /** Ghosts der besten Spieler aus (der eigene letzte Lauf bleibt) */
  ghostsOff?: boolean;
  tutorial: number;
  /** geschaffte Lauf-Ziele insgesamt (bestimmt die Schwierigkeit neuer Ziele) */
  goalsDone: number;
  runs: number;
  bestRun: number;
  /** Airs aus der Halfpipe insgesamt (Hinweis nur für Neulinge) */
  pipeAirs: number;
  /** Zeitpunkt der letzten Gratis-Kiste per Werbe-Video (ms) */
  freeCrateAt: number;
  /** schon einmal per Wischen in der Luft getrickst (Tutorial) */
  swiped: number;
  /** Luft-Tutorial: erledigte Schritte als Bits (1 Spin, 2 Flip, 4 Grab) */
  tutAir: number;
  /** Fassung der Punktewertung; neue Wertung = Bestwert neu */
  scoreVer: number;
  /** Fahrer-XP insgesamt (Level wird daraus berechnet) */
  xp: number;
  /** drei laufende Missionen und wie viele schon geschafft sind (bestimmt die Stufe) */
  missions: Mission[];
  missionsDone: number;
  /** Tagesbonus: zuletzt abgeholt (lokales Datum) und Serie */
  dailyDay: string;
  dailyStreak: number;
  /** Flocken, die es für das Upgrade "Longer runs" (bis 7.3) zurückgab und die das Menü noch zeigen soll */
  runBack: number;
  /** noch zu öffnende Geschenk-Kisten (Level, Tagesbonus) */
  gifts: string[];
  /** Tagesziel: Abfahrten heute (lokales Datum), bei 5 gibt es eine Gratis-Kiste */
  todayDay: string;
  todayRuns: number;
  /** erster Spieltag (lokales Datum); leer = Spielstand von vor 5.5 */
  firstDay: string;
  /** Zähler: so oft wurde gespeichert. Bei gleichem Fortschritt gilt der Stand mit dem höheren Zähler als neuer */
  rev: number;
  /** Kennung dieses Spielstands (zufällig, einmal vergeben): zwei Stände mit verschiedener Kennung stammen nicht voneinander ab */
  sid: string;
  /** höchstes Level, dessen Belohnung schon bezahlt ist; -1 = unbekannt (Spielstand von vor 6.2): dann gilt das heutige Level */
  lvlPaid: number;
  /**
   * Läufe nach der Rookie Road (ab Lauf 11) ganz ohne Eingabe: offener Tab, der Countdown fährt weiter. Sie zählen wie
   * in 6.1.1 überall mit, schieben aber die Belohnungs-Straße nicht weiter (Station = Läufe minus diese).
   */
  roadIdle: number;
  /** Tagespokale (ab 7.0), Kopie vom Server (der ist maßgeblich): Summen [Gold, Silber, Bronze] */
  trophies: number[];
  /** UTC-Tag des neuesten Pokals, der schon gefeiert bzw. abgeholt ist ('' = noch keiner) */
  trophySeen: string;
  /** Kennung (pub) des angemeldeten Kontos in der Bestenliste: so fragt ein anderes Gerät schon vor dem ersten Lauf nach den Pokalen */
  trophyPub: string;
  /** die letzten 30 Pokale, neueste zuerst: "YYYY-MM-DD:Stufe:Platz" */
  trophyLog: string[];
  /** 7.2: Signature-Tricks, die schon einmal gestanden wurden (ids aus sigs.ts) */
  sigs: string[];
}

// Web-Fassung (Artefakt) kann per .env.production einen eigenen Spielstand bekommen; CrazyGames bleibt bei v1
export const SAVE_KEY = 'shred-park-v1' + ((import.meta.env.VITE_SAVE_SUFFIX as string | undefined) || '');
export const SCORE_VER = 3;
/** ab diesem Tag (lokal) war die Wertung v3 sicher überall live: Spielstände, die später begonnen wurden, kennen nur sie */
const V3_SINCE = '2026-12-14';

let remote: ((json: string, d: SaveData) => void) | null = null;
/** Speicher der Plattform und was dort zuletzt lag, als wir gelesen oder geschrieben haben */
let cloudStore: CloudStore | null = null;
let cloudSeen: string | null = null;

/** Speicher der Plattform (CrazyGames Data-Modul): gleiche Aufrufe wie localStorage, kann Fehler werfen */
export interface CloudStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** wem der lokale Stand gehört: Gäste (und alles vor 6.2) liegen unter SAVE_KEY, ein CrazyGames-Konto unter SAVE_KEY@Name */
const keyFor = (user: string | null) => (user ? SAVE_KEY + '@' + user : SAVE_KEY);
/** hierhin wird lokal gespeichert, und von hier stammt der beim Start geladene Stand */
let localKey = SAVE_KEY;
let loadedFrom = SAVE_KEY;
/** wer hier zuletzt gespielt hat (Kontoname, leer = Gast); fehlt = der Stand wurde noch nie mit der Plattform abgeglichen */
const LINKED_KEY = 'shred-park-linked' + ((import.meta.env.VITE_SAVE_SUFFIX as string | undefined) || '');
/** wie der Merker beim Start dieser Sitzung stand: null heißt, auf diesem Gerät lief noch nie 6.2 oder neuer */
let linkedAtStart: string | null | undefined;
function noteLinked() {
  if (linkedAtStart !== undefined) return;
  try {
    linkedAtStart = localStorage.getItem(LINKED_KEY);
  } catch {
    linkedAtStart = '';
  }
}
/** true, wenn auf diesem Gerät vor dieser Sitzung noch nie 6.2 oder neuer lief (dann weiß das Spiel nicht, wem alte Pokal-Daten gehören) */
export const neverLinked = () => {
  noteLinked();
  return linkedAtStart === null;
};
/** in welches Konto der Stand von vor 6.2 auf diesem Gerät eingezogen ist */
const OLD_KEY = 'shred-park-old' + ((import.meta.env.VITE_SAVE_SUFFIX as string | undefined) || '');
/** welcher Gast-Stand im Speicher der Plattform lag, als sich mitten im Spiel jemand anmeldete (siehe seedMark) */
const SEED_KEY = 'shred-park-seed' + ((import.meta.env.VITE_SAVE_SUFFIX as string | undefined) || '');

/** noch nie gefahren und nichts verdient: so ein Stand entsteht schon beim ersten Öffnen und zählt wie "kein Stand" */
const blank = (s: SaveData) => !s.runs && !s.xp && !s.points;

/** Welcher Stand ist weiter? > 0: a. XP und Läufe sinken nie; bei Gleichstand zählt, was zuletzt gespeichert wurde */
export function ahead(a: SaveData, b: SaveData) {
  return a.xp - b.xp || a.runs - b.runs || a.rev - b.rev;
}

/** unter diesem Namen bleibt ein verdrängter Stand liegen: SAVE_KEY~Kennung@Name (Gast: ohne Namen) */
const parkKey = (user: string | null, sid: string) => SAVE_KEY + '~' + sid + '@' + (user ?? '');

/** Ein Stand weicht einem Stand anderer Herkunft: unter seiner Kennung ablegen, statt ihn zu überschreiben. Liegt dort schon ein weiterer, bleibt der. */
function park(user: string | null, s: SaveData) {
  if (!s.sid || blank(s)) return;
  try {
    const k = parkKey(user, s.sid);
    const old = localStorage.getItem(k);
    if (!old || ahead(s, parseSave(old)) > 0) localStorage.setItem(k, JSON.stringify(s));
  } catch {
    /* privater Modus oder Speicher voll */
  }
}

/** woran sich genau dieser Stand eines Spielstands wiedererkennen lässt (jedes Speichern zählt rev hoch) */
const seedMark = (s: SaveData) => [s.sid, s.rev, s.xp, s.runs].join(':');

/** zwei Stände mit verschiedener Kennung stammen nicht voneinander ab */
const stranger = (a: SaveData, b: SaveData) => !!a.sid && !!b.sid && a.sid !== b.sid;

/**
 * Spielstand mit dem CrazyGames-Konto verbinden (einmal beim Laden, nach dem Start des SDK).
 * Ab dann geht jedes Speichern auch an die Plattform. Rückgabe: der Stand, mit dem weitergespielt wird,
 * wenn es nicht der schon geladene ist; sonst null.
 *
 * Regeln:
 * - Jeder hat seinen eigenen lokalen Stand: Gäste unter SAVE_KEY, ein Konto unter SAVE_KEY@Name.
 *   Es gewinnt der weitere aus lokalem Stand und Plattform (anderes Gerät, oder die Plattform kam nicht mehr zum Speichern).
 *   Zwei Zweige desselben Stands (gleiche Kennung, getrennt weitergespielt) werden nicht zusammengeführt: der weitere bleibt.
 * - Ausnahme: Der Stand eines Kontos auf dem Gerät und der bei der Plattform haben verschiedene Kennungen (sid), stammen
 *   also nicht voneinander ab. Das passiert, wenn die Plattform beim ersten Anmelden hier nichts lieferte (Zeitüberschreitung)
 *   und der Gast-Stand zum Konto-Stand wurde. Dann gilt die Plattform, wie bei jeder Anmeldung. Der verdrängte Stand bleibt
 *   unter seiner Kennung liegen (parkKey) und kommt zurück, sobald die Plattform wieder einen Stand seiner Herkunft liefert.
 *   Auf dem Gerät wird dabei nichts überschrieben, auch der Gast-Stand nicht.
 *   Nicht die Plattform gilt in drei Fällen:
 *   1. Zweiter Abgleich nach einer Anmeldung mitten im Spiel, und im Speicher liegt noch, was vorher dort lag (er ist
 *      vielleicht noch der des Gastes): der Stand des Kontos auf dem Gerät bleibt, hochgeladen wird er erst nach dem
 *      nächsten Abgleich. Ist der Gast-Stand dort weiter, gilt Fall 2.
 *   2. Die Plattform liefert den Gast-Stand dieses Geräts (sie hat ihn in ein Konto ohne Stand übernommen): der weitere gewinnt.
 *   3. Der Gast-Stand ist noch von vor 6.2 (ohne Kennung) und in dieses Konto eingezogen (OLD_KEY): der weitere gewinnt.
 * - Erstes Mal mit einem Konto auf diesem Gerät: Hat das Konto noch nichts (oder nur einen leeren Stand, mit dem
 *   nie gefahren wurde), zieht der Gast-Stand ins Konto um (so macht es auch das SDK). Ein Stand von vor 6.2 (da gab es nur das Gerät) wird einmalig auch mit einem
 *   vorhandenen Konto-Stand verglichen; der weitere gewinnt. Der Stand unter SAVE_KEY bleibt dabei liegen.
 *   Meldet sich ein Gast mitten im Spiel an und schließt es vor dem nächsten Abgleich, steht im Konto nur, was die Plattform
 *   beim Anmelden übernommen hat. Liegt beim nächsten Start noch genau das dort (SEED_KEY), zieht der Gast-Stand nach.
 * - Grenze: Scheitert das Laden bei der Plattform, liefert das SDK seinen Zwischenspeicher, und der gilt pro Spiel, nicht
 *   pro Konto. Nach einem anderen Konto im selben Browser kann das dessen Stand sein; erkennen lässt sich das hier nicht.
 */
export function linkCloud(cur: SaveData, store: CloudStore, user: string | null): SaveData | null {
  let raw: string | null;
  try {
    raw = peek(store);
  } catch {
    // Data-Modul nicht eingeschaltet: weiter nur lokal, wie bisher
    return null;
  }
  const cloud = raw ? parseSave(raw) : null;
  // Zweiter Abgleich in dieser Sitzung (nach einer Anmeldung mitten im Spiel), und im Speicher liegt noch, was vorher
  // dort lag: Die Plattform hat den Gast-Stand ins (bis dahin leere) Konto übernommen, oder sie hat ihren Speicher noch
  // nicht gegen den des Kontos getauscht. Unterscheiden lässt sich das nicht.
  const same = cloudStore !== null && raw === cloudSeen;
  const ours = same && raw !== null;
  cloudStore = store;
  cloudSeen = raw;
  const key = keyFor(user);
  const read = (k: string) => {
    if (k === loadedFrom) return cur;
    const json = localStorage.getItem(k);
    return json ? withSid(parseSave(json)) : null;
  };
  let local: SaveData | null = key === loadedFrom ? cur : null;
  // der eigene Stand dieses Kontos auf dem Gerät (nicht der übernommene Gast-Stand)
  let own = user ? local : null;
  // was bisher unter diesem Schlüssel lag, und der Gast-Stand, wie er gespeichert ist
  let had: SaveData | null = null;
  let guest: SaveData | null = null;
  // der Gast-Stand ist noch von vor 6.2, und er ist in dieses Konto eingezogen
  let old = false;
  noteLinked();
  try {
    const legacy = localStorage.getItem(LINKED_KEY) === null;
    local = read(key);
    had = local && !blank(local) ? local : null;
    // ein leerer eigener Stand (einmal angemeldet geöffnet, nie gefahren) zählt wie keiner
    own = user ? had : null;
    if (user) {
      const json = localStorage.getItem(SAVE_KEY);
      guest = json ? parseSave(json) : null;
      // Die Plattform liefert eine Herkunft, zu der hier noch ein früher verdrängter Stand dieses Kontos liegt: der kommt zurück
      if (!ours && cloud && cloud.sid && !blank(cloud) && (!own || own.sid !== cloud.sid)) {
        const pj = localStorage.getItem(parkKey(user, cloud.sid));
        const parked = pj ? parseSave(pj) : null;
        if (parked && parked.sid === cloud.sid && !blank(parked)) own = local = parked;
      }
    }
    // Anmeldung mitten im Spiel, und das Spiel wurde vor dem nächsten Abgleich geschlossen: Liegt bei der Plattform noch
    // genau der Gast-Stand, den sie damals ins Konto übernommen hat, zählt mit, was seither im Gast-Stand dazukam
    const seeded = !!cloud && !!cloud.sid && !!guest && guest.sid === cloud.sid && localStorage.getItem(SEED_KEY) === seedMark(cloud);
    if (!own && user && (!cloud || blank(cloud) || legacy || ours || seeded)) {
      const moved = read(SAVE_KEY);
      if (moved) {
        local = moved;
        // ein Stand von vor 6.2 zieht in ein Konto ein: das merkt sich das Gerät (Ausnahme 3 gilt nur für dieses Konto)
        if (guest && !guest.sid && !blank(guest) && localStorage.getItem(OLD_KEY) === null) localStorage.setItem(OLD_KEY, user);
      }
    }
    old = !!guest && !guest.sid && localStorage.getItem(OLD_KEY) === user;
    localStorage.setItem(LINKED_KEY, user ?? '');
  } catch {
    /* privater Modus: dann gibt es nur den Stand der Plattform */
  }
  localKey = key;
  remote = (json, d) => {
    try {
      // Meldet sich jemand mitten im Spiel an, tauscht die Plattform ihren Speicher gegen den des Kontos aus.
      // Liegt dort nicht mehr, was wir zuletzt gesehen haben: nicht überschreiben, erst neu abgleichen (cloudMoved).
      if (peek(store) !== cloudSeen) return;
    } catch {
      // Speicher der Plattform nicht mehr lesbar: lokal läuft es weiter
      remote = null;
      return;
    }
    // Ein leerer Stand legt im Konto nichts an: sonst gälte das Konto als bespielt, und der Gast-Stand
    // eines anderen Geräts zöge dort nicht mehr ein.
    if (cloudSeen === null && blank(d)) return;
    try {
      store.setItem(SAVE_KEY, json);
      cloudSeen = json;
    } catch {
      // Schreiben schlug fehl (etwa: Browser-Speicher voll; die Plattform kann den Stand trotzdem bekommen haben).
      // Merken, was jetzt dort liegt, und beim nächsten Speichern wieder versuchen.
      try {
        cloudSeen = peek(store);
      } catch {
        remote = null;
      }
    }
  };
  let best: SaveData;
  if (local && cloud) {
    const foreign = !!own && !blank(cloud) && stranger(own, cloud);
    // bei der Plattform liegt der Gast-Stand dieses Geräts
    const fromHere = !!guest && !!guest.sid && guest.sid === cloud.sid;
    // Ausnahme 1: der Speicher ist vielleicht noch nicht der des Kontos. Der Stand des Kontos bleibt, außer der Gast-Stand
    // dort ist weiter (dann entscheidet Ausnahme 2, so wie beim nächsten Start auch).
    if (foreign && ours && !(fromHere && ahead(cloud, local) > 0)) best = local;
    // Ausnahmen 2 und 3 (siehe oben): sonst gilt bei fremder Herkunft die Plattform
    else if (foreign && !(fromHere || old)) best = cloud;
    else best = ahead(cloud, local) > 0 ? cloud : local;
  } else best = local ?? cloud ?? parseSave(null);
  // 7.0: Pokale, die der andere Stand derselben Herkunft schon kennt, gehen nicht verloren (die Entscheidung oben bleibt)
  const other = best === cloud ? local : best === local ? cloud : null;
  if (other && other !== best && !stranger(best, other)) mergeTrophies(best, other);
  // 7.0: Der Server verschiebt die Pokale des Gastes dieses Geräts beim ersten angemeldeten Lauf ins Konto. Was der Gast
  // davon schon abgeholt hat, gilt dann auch im Konto als abgeholt (sonst gäbe es die Belohnung ein zweites Mal).
  // Preis: Ein noch nicht abgeholter Pokal des Kontos aus derselben Zeit gibt keine Belohnung mehr, er bleibt im Regal.
  if (guest && guest.trophySeen > best.trophySeen) best.trophySeen = guest.trophySeen;
  // ... und solange das so ist, kommt der eigene Stand des Kontos nicht in einen Speicher, in dem nichts oder ein Stand
  // anderer Herkunft liegt: er landete sonst im Speicher des Gastes. Das Hochladen holt der nächste Abgleich nach.
  if (same && own && best === own && (!cloud || stranger(own, cloud))) remote = null;
  // Wer einem Stand anderer Herkunft weicht, bleibt unter seiner Kennung auf dem Gerät liegen
  if (had && best !== had && stranger(had, best)) park(user, had);
  // ... und ebenso, was gleich bei der Plattform überschrieben wird
  if (cloud && remote && best !== cloud && stranger(cloud, best)) park(user, cloud);
  // ab jetzt gehört der Stand im Speicher zu diesem Schlüssel (wichtig für einen späteren, zweiten Abgleich)
  loadedFrom = key;
  return best === cur ? null : best;
}

/** 7.0: Namen der Konten, von denen ein Spielstand auf diesem Gerät liegt (Schlüssel SAVE_KEY@Name) */
export function accountsHere(): string[] {
  const pre = SAVE_KEY + '@';
  const out: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(pre) && k.length > pre.length) out.push(k.slice(pre.length));
    }
  } catch {
    /* privater Modus */
  }
  return out;
}

/**
 * Pokal-Felder des unterlegenen Stands in den gewählten übernehmen: "gesehen" und Summen als Maximum, Liste je Tag
 * vereinigt (bei gleichem Tag gilt der gewählte Stand), Kennung nur, wenn der gewählte keine hat. Sonst nichts.
 * Nur bei gleicher Herkunft (sid): ein fremder Stand kann einem anderen Spieler gehören, dann gilt allein der Server (/me).
 */
const cleanSigs = (a: unknown[]) => [...new Set(a.filter((v): v is string => typeof v === 'string' && /^[a-z0-9]{2,8}$/.test(v)))].slice(0, 32);

function mergeTrophies(to: SaveData, from: SaveData) {
  const n = [0, 1, 2].map((i) => Math.max(to.trophies[i] || 0, from.trophies[i] || 0));
  if (n.some((v, i) => v !== to.trophies[i])) to.trophies = n;
  if (from.trophySeen > to.trophySeen) to.trophySeen = from.trophySeen;
  if (!to.trophyPub && from.trophyPub) to.trophyPub = from.trophyPub;
  // 7.2: gestandene Signature-Tricks gehen nicht verloren
  const sg = cleanSigs([...to.sigs, ...from.sigs]);
  if (sg.length !== to.sigs.length) to.sigs = sg;
  if (from.trophyLog.length) {
    const log = cleanLog([...to.trophyLog, ...from.trophyLog]);
    if (log.join() !== to.trophyLog.join()) to.trophyLog = log;
  }
}

const peek = (store: CloudStore) => {
  const v = store.getItem(SAVE_KEY);
  return typeof v === 'string' && v ? v : null;
};

/** Liegt bei der Plattform ein anderer Stand als der, den wir dort zuletzt gesehen haben? Dann ist ein neuer Abgleich fällig. */
export function cloudMoved() {
  if (!cloudStore) return false;
  try {
    return peek(cloudStore) !== cloudSeen;
  } catch {
    return false;
  }
}

/** An- oder Abmeldung mitten im Spiel: bis zum neuen Abgleich (linkCloud) geht nichts mehr an die Plattform */
export function pauseCloud() {
  // Meldet sich ein Gast an, übernimmt die Plattform seinen Stand, wie er jetzt bei ihr liegt, in ein Konto ohne Stand.
  // Was bis zum neuen Abgleich dazukommt, liegt nur im Gast-Stand auf dem Gerät: die Stelle merken (seeded in linkCloud).
  if (remote && localKey === SAVE_KEY && cloudSeen) {
    try {
      localStorage.setItem(SEED_KEY, seedMark(parseSave(cloudSeen)));
    } catch {
      /* privater Modus */
    }
  }
  remote = null;
}

export const DEFAULT_SAVE: SaveData = {
  points: 0,
  board: 0,
  owned: [...STARTER],
  eqBoard: 'b_basic',
  eqOutfit: 'o_basic',
  eqTrail: 't_basic',
  best: 0,
  totalTricks: 0,
  muted: false,
  tutorial: 0,
  goalsDone: 0,
  runs: 0,
  bestRun: 0,
  pipeAirs: 0,
  freeCrateAt: 0,
  swiped: 0,
  tutAir: 0,
  scoreVer: 0,
  xp: 0,
  missions: [],
  missionsDone: 0,
  dailyDay: '',
  dailyStreak: 0,
  runBack: 0,
  gifts: [],
  todayDay: '',
  todayRuns: 0,
  firstDay: '',
  rev: 0,
  sid: '',
  lvlPaid: -1,
  roadIdle: 0,
  trophies: [0, 0, 0],
  trophySeen: '',
  trophyPub: '',
  trophyLog: [],
  sigs: [],
};

const newSid = () => Math.random().toString(36).slice(2, 12);

export function load(): SaveData {
  noteLinked();
  try {
    // zuletzt hat hier ein Konto gespielt: mit dessen Stand anfangen (meist stimmt das, dann muss nach dem SDK-Start nichts umgebaut werden)
    const last = localStorage.getItem(LINKED_KEY);
    const mine = last ? localStorage.getItem(keyFor(last)) : null;
    if (mine) {
      loadedFrom = localKey = keyFor(last);
      return withSid(parseSave(mine));
    }
    return withSid(parseSave(localStorage.getItem(SAVE_KEY)));
  } catch {
    return structuredClone(DEFAULT_SAVE);
  }
}

/** Stände von vor 6.2 haben noch keine Kennung: beim Laden vom Gerät bekommen sie eine */
function withSid(s: SaveData) {
  if (!s.sid) s.sid = newSid();
  return s;
}

/** was die fünf Stufen von "Longer runs" bis 7.3 gekostet haben */
const RUN_PRICES = [4000, 10000, 22000, 45000, 90000];

export function parseSave(raw: string | null): SaveData {
  const out = structuredClone(DEFAULT_SAVE);
  try {
    if (!raw) {
      const d = new Date();
      out.firstDay = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      // neuer Spielstand: seine Bestwerte entstehen schon mit der aktuellen Wertung
      out.scoreVer = SCORE_VER;
      out.sid = newSid();
      return out;
    }
    const d = JSON.parse(raw);
    for (const k of Object.keys(out) as (keyof SaveData)[]) {
      const v = d[k];
      if (Array.isArray(out[k]) ? Array.isArray(v) : typeof v === typeof out[k]) (out as unknown as Record<string, unknown>)[k] = v;
    }
    // Schalter ohne Vorgabe (fehlen in DEFAULT_SAVE): nur übernehmen, wenn sie gespeichert sind.
    // Fehlt musicOff, leitet game.ts es einmalig aus "muted" ab (alte Spielstände).
    for (const k of ['musicOff', 'ghostsOff'] as const) if (typeof d[k] === 'boolean') out[k] = d[k];
    for (const s of STARTER) if (!out.owned.includes(s)) out.owned.push(s);
    if (d.tutAir === undefined && (out.swiped || out.runs > 2)) out.tutAir = 7;
    // neue Punktewertung (v3): alte Bestwerte sind nicht vergleichbar.
    // Bis 6.1.1 wurde ein neuer Spielstand mit Stand 0 angelegt und verlor so beim ersten Wiederkommen seinen Bestwert.
    // Wer erst seit V3_SINCE spielt, ist nie mit der alten Wertung gefahren und behält ihn.
    if (out.scoreVer < SCORE_VER) {
      if (!(d.scoreVer === 0 && out.firstDay >= V3_SINCE)) out.bestRun = 0;
      out.scoreVer = SCORE_VER;
    }
    // 7.4: Alle Läufe sind gleich lang. Wer "Longer runs" hatte, bekommt alles zurück, was er bezahlt hat. Das Feld runLen
    // wird nicht mehr gespeichert, also passiert das genau einmal; Stand vom Gerät und von der Plattform rechnen es
    // beide gleich, und nur einer von beiden gilt.
    const back = RUN_PRICES.slice(0, typeof d.runLen === 'number' ? Math.max(0, d.runLen) : 0).reduce((a, b) => a + b, 0);
    out.points += back;
    out.runBack += back;
    // ... und der eigene Bestwert zählt ab jetzt auf der festen Strecke (wie die Bestenliste, server/tools/scale74.mjs)
    if (back) out.bestRun = Math.round((out.bestRun * 1060) / (1060 + 150 * Math.min(5, d.runLen)));
    // Pokal-Felder (7.0): der Typ-Abgleich oben prüft den Inhalt von Listen nicht
    out.trophies = cleanCounts(out.trophies);
    out.trophySeen = cleanDay(out.trophySeen);
    if (!PUB_RE.test(out.trophyPub)) out.trophyPub = '';
    out.trophyLog = cleanLog(out.trophyLog);
    out.sigs = cleanSigs(out.sigs);
    return out;
  } catch {
    return out;
  }
}

/** der Stand auf dem Gerät ist weiter als der bei der Plattform (während der Fahrt zurückgehalten, siehe save) */
let cloudBehind = false;

/**
 * Speichern. holdCloud: nur auf dem Gerät, die Plattform bekommt den Stand erst mit flushCloud oder dem nächsten
 * normalen Speichern (während der Fahrt: dort ruft 6.1.1 das SDK nie auf, und so bleibt es auch mit Konto).
 */
export function save(d: SaveData, holdCloud = false) {
  d.rev++;
  const json = JSON.stringify(d);
  try {
    localStorage.setItem(localKey, json);
  } catch {
    // privater Modus o. ä.: einfach weiterspielen
  }
  if (holdCloud && remote) {
    cloudBehind = true;
    return;
  }
  cloudBehind = false;
  remote?.(json, d);
}

/** Zurückgehaltenen Stand jetzt an die Plattform geben (Ziel, Pause, Abbruch, Seite verdeckt oder geschlossen) */
export function flushCloud(d: SaveData) {
  if (cloudBehind) save(d);
}
