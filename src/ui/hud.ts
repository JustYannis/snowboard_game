// Anzeige beim Fahren (Arcade Pop): Punkte, Fortschritt bis zum Ziel, Combo, Trick-Popups, Tempo,
// Tipps, Ziel-Meldungen, Daumen-Kreis und Wisch-Spuren.
import { Goal, RunGoals } from '../goals';
const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export interface PopOpts {
  perfect?: boolean;
  big?: boolean;
  sketchy?: boolean;
  mult?: number;
  /** kleine Meldung ohne Strahlenkranz (Grinds, kleine Sprünge) */
  small?: boolean;
}

export class Hud {
  root = $('hud');
  private score = $('score');
  private scoreBox = $('scoreBox');
  private combo = $('combo');
  private comboPts = $('comboPts');
  private comboMult = $('comboMult');
  private comboBar = $('comboBar');
  private pops = $('pops');
  private live = $('live');
  private speed = $('speed');
  private speedBox = $('speedBox');
  private hint = $('hint');
  private goalsEl = $('goals');
  private progFill = $('progFill');
  private progDot = $('progDot');
  private toast = $('goalToast');
  private thumbEl = $('thumb');
  private thumbKnob = this.thumbEl.querySelector('i') as HTMLElement;
  private swipes = $('swipes');
  private toastTimer = 0;
  private goalsTimer = 0;
  private hintTimer = 0;
  private lastProg = -1;
  private shown = 0;
  private target = 0;
  private lastSpeed = -1;
  private liveText = '';
  private comboOn = false;

  show(on: boolean) {
    this.root.classList.toggle('hidden', !on);
    if (!on) this.thumb(0, 0, 0, false);
  }

  /** Punkte dieses Laufs; zählt sichtbar hoch */
  setScore(n: number, bump = false, instant = false) {
    this.target = n;
    if (instant) {
      this.shown = n;
      this.score.textContent = fmt(n);
    }
    if (bump) this.bump(this.scoreBox);
  }

  private bump(el: HTMLElement, cls = 'bump') {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  setCombo(points: number, mult: number, timeLeft: number) {
    const on = points > 0;
    if (on !== this.comboOn) {
      this.comboOn = on;
      this.combo.classList.toggle('on', on);
    }
    if (!on) return;
    const m = String(mult);
    if (this.comboMult.textContent !== m) {
      this.comboMult.textContent = m;
      this.bump(this.combo, 'kick');
    }
    this.comboPts.textContent = fmt(points);
    this.comboBar.style.transform = `scaleX(${Math.max(0, Math.min(1, timeLeft))})`;
  }

  /** Combo gesichert: Betrag fliegt zu den Punkten */
  bank(gain: number) {
    const el = document.createElement('div');
    el.className = 'fly';
    el.textContent = `+${fmt(gain)}`;
    this.root.appendChild(el);
    setTimeout(() => el.remove(), 900);
    setTimeout(() => this.bump(this.scoreBox), 520);
  }

  /** Großes Trick-Popup in der Mitte. */
  trick(name: string, pts: string, o: PopOpts = {}) {
    this.live.classList.remove('on');
    this.liveText = '';
    this.clearPops();
    // Ziele vom Start machen Platz für den ersten Trick
    if (this.goalsTimer > 0) {
      this.goalsTimer = 0;
      this.goalsEl.classList.remove('on');
    }
    const el = document.createElement('div');
    el.className = 'pop' + (o.small ? ' small' : '') + (o.big ? ' big' : '') + (o.perfect ? ' perfect' : '') + (o.sketchy ? ' sketchy' : '');
    if (o.mult && o.mult >= 2) {
      const m = document.createElement('div');
      m.className = 'p-mult';
      m.innerHTML = `<b>×${o.mult}</b><span>combo</span>`;
      el.appendChild(m);
    }
    const n = document.createElement('div');
    n.className = 'p-name';
    n.textContent = name;
    el.appendChild(n);
    if (pts) {
      const p = document.createElement('div');
      p.className = 'p-pts';
      p.textContent = pts;
      el.appendChild(p);
    }
    if (o.perfect || o.sketchy) {
      const f = document.createElement('div');
      f.className = 'p-perf';
      f.textContent = o.perfect ? 'Perfect!' : 'Sketchy';
      el.appendChild(f);
    }
    this.pops.appendChild(el);
    setTimeout(() => el.remove(), o.small ? 1300 : 1900);
  }

  bail(reason: string, lost: number) {
    this.trick('Bail!', lost > 0 ? `-${fmt(lost)}` : '', { sketchy: false, small: false });
    const el = this.pops.lastElementChild as HTMLElement | null;
    if (el) {
      el.classList.add('bail');
      const r = document.createElement('div');
      r.className = 'p-perf';
      r.textContent = reason;
      el.appendChild(r);
    }
  }

  private clearPops() {
    for (const old of Array.from(this.pops.children)) {
      if (old.classList.contains('out')) continue;
      old.classList.add('out');
      setTimeout(() => old.remove(), 260);
    }
  }

  /** Trick, der gerade in der Luft entsteht (wächst mit jedem Wischer). */
  setLive(text: string) {
    if (text === this.liveText) return;
    this.liveText = text;
    this.live.textContent = text;
    this.live.classList.toggle('on', !!text);
    if (text) {
      this.clearPops();
      this.bump(this.live, 'grow');
    }
  }

  /** Ziele zu Beginn kurz zeigen */
  showGoals(list: Goal[], secs = 4.5) {
    Hud.fillGoals(this.goalsEl, list);
    this.goalsEl.classList.add('on');
    this.goalsTimer = secs;
  }

  refreshGoals(list: Goal[]) {
    if (this.goalsTimer > 0) Hud.fillGoals(this.goalsEl, list);
  }

  /** Ziel-Liste in ein <ol> schreiben (HUD, Pause, Auswertung). */
  static fillGoals(el: HTMLElement, list: Goal[], withReward = true) {
    el.textContent = '';
    for (const g of list) {
      const li = document.createElement('li');
      li.className = g.done ? 'done' : '';
      const m = document.createElement('i');
      m.className = 'gmark';
      const t = document.createElement('span');
      t.textContent = g.text;
      const e = document.createElement('em');
      e.textContent = g.done ? (withReward ? `+${fmt(g.reward)}` : '') : RunGoals.progress(g) || (withReward ? `+${fmt(g.reward)}` : '');
      li.append(m, t, e);
      el.appendChild(li);
    }
  }

  goalDone(g: Goal) {
    this.toast.innerHTML = '';
    const top = document.createElement('b');
    top.textContent = 'Goal!';
    const t = document.createElement('span');
    t.textContent = g.text;
    const r = document.createElement('em');
    r.textContent = `+${fmt(g.reward)}`;
    this.toast.append(top, t, r);
    this.toast.classList.remove('on');
    void this.toast.offsetWidth;
    this.toast.classList.add('on');
    this.toastTimer = 2.6;
  }

  setProgress(f: number) {
    const k = Math.max(0, Math.min(1, f));
    if (Math.abs(k - this.lastProg) < 0.002) return;
    this.lastProg = k;
    this.progFill.style.transform = `scaleX(${k})`;
    this.progDot.style.left = `${k * 100}%`;
  }

  setSpeed(ms: number, boost: boolean) {
    const v = Math.round(ms * 3.6);
    if (v !== this.lastSpeed) {
      this.lastSpeed = v;
      this.speed.textContent = String(v);
    }
    this.speedBox.classList.toggle('boost', boost);
  }

  showHint(html: string, secs = 4) {
    this.hint.innerHTML = html;
    this.hint.classList.add('on');
    this.hintTimer = secs;
  }

  hideHint() {
    this.hintTimer = 0;
    this.hint.classList.remove('on');
  }

  /** Daumen-Kreis: wo der Finger liegt und wie weit gelenkt wird */
  thumb(x: number, y: number, steer: number, on: boolean) {
    this.thumbEl.classList.toggle('on', on);
    if (!on) return;
    this.thumbEl.style.transform = `translate(${x}px, ${y}px)`;
    this.thumbKnob.style.transform = `translateX(${steer * 22}px)`;
  }

  swipe(dir: string, x: number, y: number) {
    const el = document.createElement('i');
    el.className = `sw sw-${dir}`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    this.swipes.appendChild(el);
    setTimeout(() => el.remove(), 420);
  }

  update(dt: number) {
    // Zähler läuft hoch
    if (this.shown !== this.target) {
      const d = this.target - this.shown;
      const step = Math.max(1, Math.abs(d) * Math.min(1, dt * 9));
      this.shown = Math.abs(d) <= step ? this.target : this.shown + Math.sign(d) * step;
      this.score.textContent = fmt(this.shown);
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove('on');
    }
    if (this.goalsTimer > 0) {
      this.goalsTimer -= dt;
      if (this.goalsTimer <= 0) this.goalsEl.classList.remove('on');
    }
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hint.classList.remove('on');
    }
  }
}
