// Tagespokal (ab 7.0): reine Hilfen ohne DOM und ohne Netz, damit sie sich einzeln prüfen lassen.
// Tag = UTC-Tag wie bei der Tagesstrecke und der Liste "Today"; Reset um 00:00 UTC.
// Stufen: 1 Gold (Platz 1-3), 2 Silber (4-10), 3 Bronze (11 bis bRank), 0 = kein Pokal.

/** Pokale je Stufe (Summen) */
export interface Tr {
  g: number;
  s: number;
  b: number;
}

/** Grenzen der heutigen Liste: Punkte auf Platz 3, 10 und bRank (null = so viele Teilnehmer gibt es noch nicht) */
export interface Cuts {
  g: number | null;
  s: number | null;
  b: number | null;
  /** letzter Platz mit Bronze (ab 7.1 fest 20; 7.0-Server: max(25, 10 % der Teilnehmer)) */
  bRank: number;
  /** Teilnehmer heute */
  n: number;
}

export type Tier = 0 | 1 | 2 | 3;

/** ein gewonnener Pokal */
export interface TrophyEntry {
  day: string;
  tier: Tier;
  rank: number;
  score: number;
  /** Teilnehmer an diesem Tag (nur wenn der Server sie mitschickt) */
  n?: number;
}

export const TIER_NAME = ['', 'Gold', 'Silver', 'Bronze'] as const;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOG_RE = /^(\d{4}-\d{2}-\d{2}):([123]):(\d{1,4})$/;
export const PUB_RE = /^[0-9a-f]{12}$/;

const int = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const cut = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

/** Pokal-Summen aus der Server-Antwort (fehlt oder kaputt: undefined) */
export function trOf(x: unknown): Tr | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const o = x as Record<string, unknown>;
  return { g: int(o.g), s: int(o.s), b: int(o.b) };
}

/** Grenzen aus der Server-Antwort; der alte Server schickt keine (dann undefined) */
export function cutsOf(x: unknown): Cuts | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const o = x as Record<string, unknown>;
  const bRank = int(o.bRank);
  if (bRank < 11) return undefined;
  return { g: cut(o.g), s: cut(o.s), b: cut(o.b), bRank: Math.min(100, bRank), n: int(o.n) };
}

/** Pokale insgesamt */
export function total(t: Tr | number[] | null | undefined) {
  if (!t) return 0;
  return Array.isArray(t) ? int(t[0]) + int(t[1]) + int(t[2]) : t.g + t.s + t.b;
}

/** Stufe für einen Platz in der heutigen Liste */
export function tierOf(rank: number, cuts: Cuts): Tier {
  if (!(rank >= 1)) return 0;
  if (rank <= 3) return 1;
  if (rank <= 10) return 2;
  return rank <= cuts.bRank ? 3 : 0;
}

/** "Gold zone", "Silver zone", "Bronze zone" oder '' (noch kein Pokal) */
export function zoneLabel(tier: Tier) {
  return tier ? `${TIER_NAME[tier]} zone` : '';
}

/**
 * Nächste Grenze von diesem Platz aus: wie viele Punkte bis dorthin (einer mehr als der Platz dort, bei Gleichstand
 * zählt, wer früher da war) und welcher Platz das ist. null: schon Gold (halten) oder die Grenze ist unbekannt.
 */
export function nextTarget(rank: number, score: number, cuts: Cuts): { gap: number; top: number; tier: Tier } | null {
  const t = tierOf(rank, cuts);
  if (t === 1) return null;
  const [c, top, tier]: [number | null, number, Tier] = t === 2 ? [cuts.g, 3, 1] : t === 3 ? [cuts.s, 10, 2] : [cuts.b, cuts.bRank, 3];
  if (c === null) return null;
  const gap = c - score + 1;
  return gap > 0 ? { gap, top, tier } : null;
}

/** Millisekunden bis zum nächsten Tageswechsel (00:00 UTC) */
export function resetLeft(now: number) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - now;
}

/** Restzeit wie über dem Play-Knopf: "5h 12m", unter einer Stunde "48m" (mindestens 1m) */
export function fmtLeft(ms: number) {
  const m = Math.max(1, Math.ceil(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

/** UTC-Tag (YYYY-MM-DD) */
export function utcDay(ts: number) {
  return new Date(ts).toISOString().slice(0, 10);
}

/** UTC-Vortag: "gestern" für Pokale ist immer der UTC-Tag davor, nie das lokale Datum */
export function utcYesterday(ts: number) {
  const d = new Date(ts);
  return utcDay(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - 1));
}

/** Pokal-Eintrag aus der Server-Antwort (kaputt: null) */
export function entryOf(x: unknown): TrophyEntry | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const tier = Number(o.tier);
  if (typeof o.day !== 'string' || !DAY_RE.test(o.day) || !(tier === 1 || tier === 2 || tier === 3)) return null;
  const n = int(o.n);
  return { day: o.day, tier: tier as Tier, rank: int(o.rank), score: int(o.score), ...(n ? { n } : {}) };
}

/** UTC-Tag vor dem gegebenen Tag (YYYY-MM-DD) */
export function prevDay(day: string) {
  return utcDay(Date.parse(day + 'T00:00:00Z') - 86_400_000);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec 15" (Englisch, ohne Jahr, unabhängig von der Sprache des Browsers) */
export function dayLabel(day: string) {
  const m = Number(day.slice(5, 7)), d = Number(day.slice(8, 10));
  return MONTHS[m - 1] ? `${MONTHS[m - 1]} ${d}` : day;
}

/** der beste von mehreren Pokalen: höchste Stufe, bei gleicher Stufe der neueste */
export function bestOf(list: TrophyEntry[]): TrophyEntry | null {
  let best: TrophyEntry | null = null;
  for (const e of list) if (!best || e.tier < best.tier || (e.tier === best.tier && e.day > best.day)) best = e;
  return best;
}

/** noch nicht gefeierte Pokale: Tag nach dem zuletzt gezeigten (seen), neueste zuerst */
export function unseen(list: TrophyEntry[], seen: string) {
  return list.filter((e) => e.day > seen).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

/** Höchstens so viele Pokale geben beim Abholen eine Belohnung (die neuesten); ältere zählen nur im Regal */
export const MAX_CLAIM = 7;

/** Noch nicht abgeholte Pokale, die eine Belohnung geben: die neuesten MAX_CLAIM, neuester zuerst */
export function claimable(list: TrophyEntry[], seen: string) {
  return unseen(list, seen).slice(0, MAX_CLAIM);
}

/** Eintrag für den Spielstand (trophyLog): "YYYY-MM-DD:Stufe:Platz" */
export function logEntry(e: TrophyEntry) {
  return `${e.day}:${e.tier}:${Math.min(9999, e.rank)}`;
}

/** Eintrag aus dem Spielstand lesen (kaputt: null) */
export function parseLog(s: string): TrophyEntry | null {
  const m = LOG_RE.exec(s);
  return m ? { day: m[1], tier: Number(m[2]) as Tier, rank: Number(m[3]), score: 0 } : null;
}

/** trophyLog säubern: nur gültige Einträge, je Tag einer (der erste gewinnt), neueste zuerst, höchstens 30 */
export function cleanLog(list: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of list) {
    if (typeof x !== 'string' || !LOG_RE.test(x)) continue;
    const day = x.slice(0, 10);
    if (seen.has(day)) continue;
    seen.add(day);
    out.push(x);
  }
  return out.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)).slice(0, 30);
}

/** gültiger UTC-Tag oder '' */
export function cleanDay(s: unknown) {
  return typeof s === 'string' && DAY_RE.test(s) ? s : '';
}

/** [Gold, Silber, Bronze] als ganze Zahlen >= 0 */
export function cleanCounts(a: unknown): number[] {
  const v = Array.isArray(a) ? a : [];
  return [int(v[0]), int(v[1]), int(v[2])];
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/**
 * Text für die Rang-Pille auf der Ergebnis-Karte (zwei Zeilen wie in 6.2.3: em oben, span darunter).
 * Teile in <i class="lg"> zeigt nur der große Bildschirm, Teile in <i class="sm"> nur der kleine (style.css).
 */
export function rankLines(rank: number, score: number, cuts: Cuts, leftMs: number): { tier: Tier; em: string; sub: string } {
  const tier = tierOf(rank, cuts);
  const left = fmtLeft(leftMs);
  // Teile für schmale Karten: lg nur breit, sm nur schmal, xo fällt auf den kleinsten (Handy quer unter 700 px) weg
  const reset = `<i class="xo"> · <i class="lg">resets in </i>${left}<i class="sm"> left</i></i>`;
  const only = '<i class="xo">Only </i>';
  if (tier === 1) {
    return { tier, em: rank === 1 ? 'You lead · Gold zone' : 'Gold zone', sub: `<i class="xo">Hold it! </i>Gold<i class="lg"> at reset</i> in <b>${left}</b>` };
  }
  const em = `${tier ? zoneLabel(tier) : 'Today'}${reset}`;
  const nx = nextTarget(rank, score, cuts);
  if (!nx) return { tier, em, sub: 'Ride again to climb!' };
  const sub = nx.tier === 3 ? `${only}<b>${fmt(nx.gap)}</b> to <i class="lg">Top ${nx.top} = </i><i class="sm">a </i>trophy!` : `${only}<b>${fmt(nx.gap)}</b> to Top ${nx.top}!`;
  return { tier, em, sub };
}

/** Status-Zeile im Menü über "Play" (Platz 0 = heute noch nicht in der Liste) */
export function menuLine(rank: number, cuts: Cuts) {
  const tier = rank > 0 ? tierOf(rank, cuts) : 0;
  const top = tier === 1 ? 3 : tier === 2 ? 10 : cuts.bRank;
  // lg nur auf breiten Spalten, sm nur auf schmalen (Handy quer): "#7 today · Top 10 = Silver"
  if (rank <= 0) return `Top ${cuts.bRank} today wins a trophy`;
  if (!tier) return `<i class="lg">You're </i><b>#${rank}</b> today · Top ${top} <i class="lg">wins a</i><i class="sm">=</i> trophy`;
  return `<i class="lg">You're </i><b>#${rank}</b> today · <i class="lg">hold </i>Top ${top}<i class="lg"> for</i><i class="sm"> =</i> ${TIER_NAME[tier]}`;
}
