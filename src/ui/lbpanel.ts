// Bestenliste im Startmenü: durchsichtige Tafel mit Reitern Insgesamt / Woche / Heute.
// Ab 7.0 (nur mit neuem Server und erst nach dem ersten Lauf): Pokale neben den Namen und ein vierter Reiter "Trophies".
import { Leaderboard, LbView, Period } from '../leaderboard';
import { Tr, total } from '../trophy';

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
type Tab = Period | 'trophies';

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

  constructor(private lb: Leaderboard) {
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
  }

  private render(v: LbView | null, p: Tab) {
    const ol = this.list;
    ol.textContent = '';
    this.root.classList.toggle('local', !!v && !v.online);
    if (!v || !v.rows.length) {
      const li = document.createElement('li');
      li.className = 'lb-empty';
      li.textContent =
        p === 'trophies'
          ? v
            ? `No trophies yet. Top ${this.bRank} today wins one!`
            : 'Trophies could not load. Try again soon.'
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
    // Pokal-Liste: Kopfzeile mit den drei Spalten (Gold Top 3, Silber Top 10, Bronze Top 20)
    if (p === 'trophies') ol.append(this.head());
    v.rows.forEach((r, i) => ol.append(this.row(i + 1, r.name, r.score, r.me, r.tr, p, zone(i + 1))));
    if (v.me && v.me.rank > v.rows.length) {
      const sep = document.createElement('li');
      sep.className = 'lb-gap';
      sep.setAttribute('aria-hidden', 'true');
      ol.append(sep, this.row(v.me.rank, this.lb.name, v.me.score, true, v.me.tr, p, zone(v.me.rank)));
    }
    $('lbMore').hidden = v.rows.length <= 3 && !v.me;
  }

  private head() {
    const li = document.createElement('li');
    li.className = 'lb-head';
    li.setAttribute('aria-hidden', 'true');
    const rk = document.createElement('i');
    const nm = document.createElement('span');
    nm.textContent = 'Most trophies';
    const tc = document.createElement('em');
    tc.className = 'lb-trs';
    for (const [k, t] of [['g', 'Top 3'], ['s', 'Top 10'], ['b', `Top ${this.bRank}`]] as const) {
      const c = document.createElement('i');
      c.className = 'md ' + k;
      c.title = t;
      tc.append(c);
    }
    li.append(rk, nm, tc);
    return li;
  }

  private row(rank: number, name: string, score: number, me: boolean, tr: Tr | undefined, p: Tab, zone = '') {
    const li = document.createElement('li');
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
        c.textContent = String(n);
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
    return li;
  }
}
