// Bestenliste im Startmenü: durchsichtige Tafel mit Reitern Insgesamt / Woche / Heute.
// Ab 7.0 (nur mit neuem Server und erst nach dem ersten Lauf): Pokale neben den Namen und ein vierter Reiter "Trophies".
import { Leaderboard, LbView, Period } from '../leaderboard';
import { POKI } from '../poki';
import { Tr, total } from '../trophy';

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
type Tab = Period | 'trophies';
/** eine Fahrlinie vom Server (pub fehlt nur im Vorschau-Build: dort zählt der Name) */
export interface ReplayLine {
  pub?: string;
  name: string;
  score: number;
  data: string;
}
export interface ReplayRow {
  rank: number;
  name: string;
  score: number;
  me: boolean;
  data: string;
}
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/><path d="M9.5 7.2v9.6l7.6-4.8z"/></svg>';

/** "2 gold · 1 silver" für den Tooltip */
const trTitle = (t: Tr) =>
  [
    [t.g, 'gold'],
    [t.s, 'silver'],
    [t.b, 'bronze'],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, k]) => `${n} ${k}`)
    .join(' · ');

export class LbPanel {
  private period: Tab = 'day';
  private seq = 0;
  private list = $('lbList');
  private root = $('lb');
  private troTab = this.root.querySelector<HTMLButtonElement>('.lb-tabs button[data-p="trophies"]');
  /** Pokale zeigen (das Spiel schaltet sie ein: neuer Server und mindestens ein Lauf) */
  private tro = false;
  /** Platz für Bronze heute (für den leeren Reiter "Trophies") */
  bRank = 20;
  /** 7.3: Replays (nur "Today"): woher die Fahrlinien kommen und was ein Klick tut (setzt das Spiel) */
  replays: (() => Promise<ReplayLine[]>) | null = null;
  onReplay: ((r: ReplayRow) => void) | null = null;

  constructor(private lb: Leaderboard) {
    if (POKI) {
      this.root.setAttribute('aria-label', 'Your best runs');
      this.root.querySelector('.lb-note')!.textContent = 'Your best runs';
    }
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.lb-tabs button')) {
      b.addEventListener('click', () => {
        this.period = b.dataset.p as Tab;
        for (const o of this.root.querySelectorAll<HTMLButtonElement>('.lb-tabs button')) o.setAttribute('aria-selected', String(o === b));
        this.refresh();
      });
    }
    const more = $('lbMore');
    more.addEventListener('click', () => {
      const open = !this.root.classList.contains('open');
      this.root.classList.toggle('open', open);
      more.setAttribute('aria-expanded', String(open));
      more.textContent = open ? 'Show less' : 'Show top 10';
    });
  }

  /** Pokale ein- oder ausblenden (Reiter und Zahlen neben den Namen); ändert sich etwas, wird neu geladen */
  setTrophies(on: boolean) {
    if (on === this.tro) return;
    this.tro = on;
    this.root.classList.toggle('tro', on);
    if (this.troTab) this.troTab.hidden = !on;
    if (!on && this.period === 'trophies') {
      this.period = 'day';
      for (const o of this.root.querySelectorAll<HTMLButtonElement>('.lb-tabs button')) o.setAttribute('aria-selected', String(o.dataset.p === 'day'));
    }
    this.refresh();
  }

  async refresh() {
    const n = ++this.seq;
    this.root.classList.add('loading');
    const p = this.period;
    const v = p === 'trophies' ? await this.lb.trophyView() : await this.lb.view(p);
    if (n !== this.seq) return;
    this.root.classList.remove('loading');
    this.render(v, p);
    if (p === 'day' && v && v.rows.length) this.markReplays(n);
  }

  /** 7.3: Replays nachträglich markieren (die Fahrlinien laden erst, wenn das Spiel bereit ist) */
  rescan() {
    if (this.period === 'day' && !this.list.classList.contains('has-rp')) this.markReplays(this.seq);
  }

  /** 7.3: Zeilen mit Fahrlinie bekommen einen Play-Knopf neben dem Namen; Klick auf die Zeile zeigt das Replay */
  private async markReplays(n: number) {
    if (!this.replays) return;
    let lines: ReplayLine[] = [];
    try {
      lines = await this.replays();
    } catch {
      return;
    }
    if (n !== this.seq || !lines.length) return;
    this.list.classList.add('has-rp');
    for (const li of this.list.querySelectorAll<HTMLLIElement>('li[data-rank]')) {
      const pub = li.dataset.pub || '', name = li.dataset.name || '';
      const line = lines.find((l) => (l.pub ? !!pub && l.pub === pub : l.name === name));
      if (!line) continue;
      const row: ReplayRow = { rank: +li.dataset.rank!, name: line.name, score: Number(li.dataset.score) || line.score, me: li.classList.contains('me'), data: line.data };
      li.classList.add('rp');
      li.tabIndex = 0;
      li.setAttribute('role', 'button');
      li.setAttribute('aria-label', `Watch ${row.me ? 'your' : name + "'s"} best run`);
      li.title = 'Watch replay';
      // eigene Spalte ganz rechts: alle Knöpfe stehen untereinander
      const pl = li.querySelector('.lb-pl');
      if (pl && !pl.firstChild) pl.innerHTML = PLAY;
      const go = () => this.onReplay?.(row);
      li.addEventListener('click', go);
      li.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          go();
        }
      });
    }
  }

  private render(v: LbView | null, p: Tab) {
    const ol = this.list;
    ol.textContent = '';
    ol.classList.remove('has-rp');
    // Pokal-Ansicht: goldener Kopf mit Titel, Erklärung und Spalten (Gold / Silber / Bronze)
    const hall = p === 'trophies';
    this.root.classList.toggle('hall', hall);
    $('lbHall').hidden = !hall;
    if (hall) {
      $('lbHallTip').textContent = `Top 3, top 10 and top ${this.bRank} of each day win a cup`;
      this.root.querySelector('.lh-cols .cup.b')?.setAttribute('title', `Bronze: top ${this.bRank}`);
    }
    this.root.classList.toggle('local', !!v && !v.online);
    if (!v || !v.rows.length) {
      const li = document.createElement('li');
      li.className = 'lb-empty';
      li.textContent =
        p === 'trophies'
          ? v
            ? `No trophies yet. Top ${this.bRank} today wins one!`
            : 'Trophies could not load. Try again soon.'
          : POKI
            ? 'No runs yet. Drop in!'
            : p === 'day'
            ? 'No runs today. Be the first!'
            : p === 'week'
              ? 'No runs this week. Be the first!'
              : 'No runs yet. Be the first!';
      ol.append(li);
      $('lbMore').hidden = true;
      return;
    }
    // Heute mit Pokalen: Platz-Plakette in der Farbe des Pokals, den der Platz heute Nacht bekommt
    const zone = (rank: number) =>
      !this.tro || p !== 'day' || !v.cuts ? '' : rank <= 3 ? 'zg' : rank <= 10 ? 'zs' : rank <= v.cuts.bRank ? 'zb' : '';
    v.rows.forEach((r, i) => ol.append(this.row(i + 1, r.name, r.score, r.me, r.tr, p, zone(i + 1), r.pub)));
    if (v.me && v.me.rank > v.rows.length) {
      const sep = document.createElement('li');
      sep.className = 'lb-gap';
      sep.setAttribute('aria-hidden', 'true');
      ol.append(sep, this.row(v.me.rank, this.lb.name, v.me.score, true, v.me.tr, p, zone(v.me.rank), this.lb.pub));
    }
    $('lbMore').hidden = v.rows.length <= 3 && !v.me;
  }

  private row(rank: number, name: string, score: number, me: boolean, tr: Tr | undefined, p: Tab, zone = '', pub = '') {
    const li = document.createElement('li');
    li.dataset.rank = String(rank);
    li.dataset.name = name;
    li.dataset.score = String(score);
    if (pub) li.dataset.pub = pub;
    if (zone) li.classList.add(zone);
    else if (rank <= 3) li.classList.add('r' + rank);
    if (me) li.classList.add('me');
    const rk = document.createElement('i');
    rk.textContent = String(rank);
    const nm = document.createElement('span');
    nm.textContent = name;
    // Reiter "Trophies": statt der Punkte die Pokale je Stufe
    if (p === 'trophies' && tr) {
      const tc = document.createElement('em');
      tc.className = 'lb-trs';
      tc.title = trTitle(tr);
      for (const [k, n] of [['g', tr.g], ['s', tr.s], ['b', tr.b]] as const) {
        const c = document.createElement('i');
        c.className = 'md ' + k + (n ? '' : ' zero');
        // keine Pokale dieser Stufe: ein leiser Strich statt einer 0
        c.textContent = n ? String(Math.min(999, n)) : '–';
        tc.append(c);
      }
      li.append(rk, nm, tc);
      return li;
    }
    const sc = document.createElement('b');
    sc.textContent = fmt(score);
    li.append(rk, nm);
    // sonst: kleine Plakette mit allen Pokalen, Farbe nach der besten Stufe
    if (this.tro && tr && total(tr) > 0) {
      const t = document.createElement('em');
      t.className = 'lb-tr ' + (tr.g ? 'g' : tr.s ? 's' : 'b');
      t.title = trTitle(tr);
      t.textContent = String(Math.min(999, total(tr)));
      li.append(t);
    }
    li.append(sc);
    // Platz für den Replay-Knopf (nur "Today"; sichtbar, sobald es Replays gibt)
    if (p === 'day') {
      const pl = document.createElement('s');
      pl.className = 'lb-pl';
      li.append(pl);
    }
    return li;
  }
}
