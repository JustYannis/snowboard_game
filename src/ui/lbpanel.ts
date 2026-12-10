// Bestenliste im Startmenü: durchsichtige Tafel mit Reitern Insgesamt / Woche / Heute.
import { Leaderboard, LbView, Period } from '../leaderboard';

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export class LbPanel {
  private period: Period = 'all';
  private seq = 0;
  private list = $('lbList');
  private root = $('lb');

  constructor(private lb: Leaderboard) {
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.lb-tabs button')) {
      b.addEventListener('click', () => {
        this.period = b.dataset.p as Period;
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

  async refresh() {
    const n = ++this.seq;
    this.root.classList.add('loading');
    const v = await this.lb.view(this.period);
    if (n !== this.seq) return;
    this.root.classList.remove('loading');
    this.render(v);
  }

  private render(v: LbView) {
    const ol = this.list;
    ol.textContent = '';
    this.root.classList.toggle('local', !v.online);
    if (!v.rows.length) {
      const li = document.createElement('li');
      li.className = 'lb-empty';
      li.textContent = this.period === 'day' ? 'No runs today. Be the first!' : this.period === 'week' ? 'No runs this week. Be the first!' : 'No runs yet. Be the first!';
      ol.append(li);
      $('lbMore').hidden = true;
      return;
    }
    v.rows.forEach((r, i) => ol.append(this.row(i + 1, r.name, r.score, r.me)));
    if (v.me && v.me.rank > v.rows.length) {
      const sep = document.createElement('li');
      sep.className = 'lb-gap';
      sep.setAttribute('aria-hidden', 'true');
      ol.append(sep, this.row(v.me.rank, this.lb.name, v.me.score, true));
    }
    $('lbMore').hidden = v.rows.length <= 3 && !v.me;
  }

  private row(rank: number, name: string, score: number, me: boolean) {
    const li = document.createElement('li');
    if (rank <= 3) li.classList.add('r' + rank);
    if (me) li.classList.add('me');
    const rk = document.createElement('i');
    rk.textContent = String(rank);
    const nm = document.createElement('span');
    nm.textContent = name;
    const sc = document.createElement('b');
    sc.textContent = fmt(score);
    li.append(rk, nm, sc);
    return li;
  }
}
