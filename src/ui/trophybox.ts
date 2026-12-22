// Pokal-Moment am Folgetag (7.0): großer Pokal in der Farbe der Stufe, Platz und Punkte, Belohnung, ein Knopf "Collect".
// Vorbild ist der Tagesbonus (daily.ts): gleiche Ebene über dem Menü, ein großer Knopf, eine gehaltene Taste drückt nichts.
// Kommt nur im Menü eines wiederkehrenden Spielers (nach dem ersten Lauf), nie während einer Fahrt (game.ts trophyMoment).
import { Reward } from '../progress';
import { TrophyEntry, TIER_NAME, dayLabel } from '../trophy';

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
/** Konfetti-Farben: die Stufe kommt dazu */
const CONF = ['#ff2e88', '#21d4fd', '#ffd21f', '#7cf05a', '#ffffff'];
const TIER_COL = ['', '#ffd21f', '#dfe7f2', '#f0a060'];

/** Belohnungen zusammengefasst ("2 Powder Crates", "4,000 flakes"), Kisten zuerst */
export function rewardChips(list: Reward[]) {
  const crates = new Map<string, { name: string; n: number }>();
  let pts = 0;
  for (const r of list) {
    if (r.kind === 'points') pts += r.n;
    else {
      const c = crates.get(r.id) ?? { name: r.name, n: 0 };
      c.n++;
      crates.set(r.id, c);
    }
  }
  const out: { crate: boolean; text: string }[] = [];
  // Pro vor Powder: die wertvollere Kiste zuerst
  for (const id of ['c_summit', 'c_pro', 'c_basic']) {
    const c = crates.get(id);
    if (c) out.push({ crate: true, text: c.n > 1 ? `${c.n} ${c.name}s` : c.name });
  }
  if (pts) out.push({ crate: false, text: `${fmt(pts)} flakes` });
  return out;
}

export interface TrophyMoment {
  /** der beste der noch nicht abgeholten Pokale */
  best: TrophyEntry;
  /** weitere noch nicht abgeholte Pokale */
  more: number;
  /** der beste ist von gestern (sonst steht das Datum da) */
  yesterday: boolean;
  /** Pokal-Serie in Tagen (bis gestern) */
  streak: number;
  /** alle Belohnungen zusammen */
  rewards: Reward[];
}

export class TrophyBox {
  private el = $('trophy');
  private card = this.el.querySelector('.tro-card') as HTMLElement;
  private collect = $('trophyCollect') as HTMLButtonElement;
  private shelf = $('trophyShelf') as HTMLButtonElement;
  open = false;
  /** abholen; shelf: danach gleich das Pokal-Regal zeigen */
  onCollect: (shelf: boolean) => void = () => {};

  constructor() {
    this.collect.addEventListener('click', () => this.press(false));
    this.shelf.addEventListener('click', () => this.press(true));
    // Eine noch gehaltene Taste drückt hier nichts (wie beim Tagesbonus): ein Enter von der Ergebnis-Karte holte sonst
    // ab, bevor man den Pokal gesehen hat
    this.el.addEventListener('keydown', (e) => {
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    });
  }

  private press(shelf: boolean) {
    if (this.collect.disabled) return;
    this.collect.disabled = this.shelf.disabled = true;
    this.onCollect(shelf);
  }

  show(m: TrophyMoment) {
    const e = m.best;
    const tier = TIER_NAME[e.tier];
    this.card.dataset.tier = String(e.tier);
    $('trophyTitle').textContent = `You won a ${tier} Trophy ${m.yesterday ? 'yesterday' : 'on ' + dayLabel(e.day)}!`;
    const more = $('trophyMore');
    more.textContent = m.more > 0 ? `+${m.more} more ${m.more > 1 ? 'trophies' : 'trophy'}` : '';
    more.classList.toggle('hidden', m.more <= 0);
    // "#7 of 214 riders · 48,210 points": Teilnehmer nur, wenn der Server sie kennt
    $('trophyLine').innerHTML = `<b>#${e.rank}</b>${e.n ? ` of ${fmt(e.n)} riders` : ''}${e.score ? ` · ${fmt(e.score)} points` : ''}`;
    const st = $('trophyStreak');
    st.innerHTML = m.streak >= 2 ? `Trophy streak: <b>${m.streak} days</b>` : '';
    st.classList.toggle('hidden', m.streak < 2);
    const rw = $('trophyReward');
    rw.innerHTML = '';
    for (const c of rewardChips(m.rewards)) {
      const s = document.createElement('span');
      s.innerHTML = c.crate ? '<i class="ic ic-box" aria-hidden="true"></i>' : '<i class="ic ic-flake" aria-hidden="true"></i>';
      s.append(c.text);
      rw.append(s);
    }
    this.confetti(TIER_COL[e.tier]);
    this.collect.disabled = this.shelf.disabled = false;
    this.el.classList.remove('hidden');
    this.open = true;
    this.collect.focus({ preventScroll: true });
  }

  /** ein paar Schnipsel, die einmal herunterfallen (nur CSS; bei "weniger Bewegung" ausgeblendet) */
  private confetti(tierCol: string) {
    const box = this.el.querySelector('.tro-conf')!;
    box.textContent = '';
    for (let i = 0; i < 18; i++) {
      const c = document.createElement('i');
      const s = c.style;
      s.left = `${4 + Math.random() * 92}%`;
      s.background = i % 3 === 0 ? tierCol : CONF[i % CONF.length];
      s.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 120)}px`);
      s.setProperty('--r', `${Math.round(360 + Math.random() * 540) * (i % 2 ? 1 : -1)}deg`);
      s.animationDelay = `${(0.15 + Math.random() * 0.9).toFixed(2)}s`;
      s.animationDuration = `${(1.8 + Math.random() * 1.2).toFixed(2)}s`;
      box.append(c);
    }
  }

  hide() {
    this.el.classList.add('hidden');
    this.el.querySelector('.tro-conf')!.textContent = '';
    this.open = false;
  }
}
