// Anzeige beim Fahren: Punkte, Combo, Trick-Namen, Tempo, Hinweise, Lauf-Ziele, Pistenplan.
import { Goal, RunGoals } from '../goals';
const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export class Hud {
  root = $('hud');
  private pts = $('pts');
  private ptsBox = $('ptsBox');
  private combo = $('combo');
  private comboPts = $('comboPts');
  private comboMult = $('comboMult');
  private comboBar = $('comboBar');
  private feed = $('feed');
  private speed = $('speed');
  private hint = $('hint');
  private charge = $('charge');
  private chargeBar = this.charge.querySelector('i') as HTMLElement;
  private ring = document.getElementById('jumpRing') as unknown as SVGCircleElement;
  private goalsEl = $('goals');
  private tmFill = $('tmFill');
  private tmDot = $('tmDot');
  private toast = $('goalToast');
  private toastTimer = 0;
  private goalsOpen = 0;
  private lastProg = -1;
  private lastCharge = -1;
  private shownPts = -1;
  private hintTimer = 0;
  private pendingHint: { html: string; secs: number } | null = null;

  show(on: boolean) {
    this.root.classList.toggle('hidden', !on);
  }

  setPoints(n: number, bump = false) {
    if (Math.round(n) === this.shownPts) return;
    this.shownPts = Math.round(n);
    this.pts.textContent = fmt(n);
    if (bump) {
      this.ptsBox.classList.remove('bump');
      void this.ptsBox.offsetWidth;
      this.ptsBox.classList.add('bump');
    }
  }

  setCombo(points: number, mult: number, timeLeft: number) {
    const on = points > 0;
    this.combo.classList.toggle('on', on);
    if (!on) return;
    this.comboPts.textContent = fmt(points);
    this.comboMult.textContent = Number.isInteger(mult) ? String(mult) : mult.toFixed(1);
    this.comboBar.style.transform = `scaleX(${Math.max(0, Math.min(1, timeLeft))})`;
  }

  bankFlash() {
    this.combo.classList.remove('bank');
    void this.combo.offsetWidth;
    this.combo.classList.add('bank');
  }

  trick(name: string, sub: string, cls = '') {
    const el = document.createElement('div');
    el.className = 'trick ' + cls;
    el.textContent = name;
    if (sub) {
      const s = document.createElement('small');
      s.textContent = sub;
      el.appendChild(s);
    }
    for (const old of Array.from(this.feed.children)) {
      if (old.classList.contains('old')) continue;
      old.classList.add('old');
      setTimeout(() => old.remove(), 260);
    }
    this.feed.prepend(el);
    setTimeout(() => el.remove(), 2200);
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

  setGoals(list: Goal[], open = 6) {
    Hud.fillGoals(this.goalsEl, list);
    this.pendingHint = null;
    this.hintTimer = 0;
    this.hint.classList.remove('on');
    this.goalsOpen = open;
    this.goalsEl.classList.remove('compact');
  }

  /** Ziel geschafft: Zeile grün, kurze Meldung in der Mitte. */
  goalDone(list: Goal[], g: Goal) {
    Hud.fillGoals(this.goalsEl, list);
    const i = list.indexOf(g);
    const li = this.goalsEl.children[i] as HTMLElement | undefined;
    li?.classList.add('flash');
    if (!this.hintCovers()) {
      this.goalsOpen = Math.max(this.goalsOpen, 3);
      this.goalsEl.classList.remove('compact');
    }
    this.toast.innerHTML = '';
    const top = document.createElement('span');
    top.textContent = 'Goal done';
    const b = document.createElement('b');
    b.textContent = `+${fmt(g.reward)}`;
    const sm = document.createElement('small');
    sm.textContent = g.text;
    this.toast.append(top, b, sm);
    this.toast.classList.add('on');
    this.toastTimer = 2.4;
  }

  /** Zähl-Ziele (2/3) aktualisieren, ohne aufzuklappen. */
  refreshGoals(list: Goal[]) {
    Hud.fillGoals(this.goalsEl, list);
  }

  setProgress(f: number) {
    const k = Math.max(0, Math.min(1, f));
    if (Math.abs(k - this.lastProg) < 0.002) return;
    this.lastProg = k;
    this.tmFill.style.height = `${k * 100}%`;
    this.tmDot.style.top = `${k * 100}%`;
  }

  setSpeed(ms: number) {
    this.speed.textContent = String(Math.round(ms * 3.6));
  }

  setCharge(v: number, on: boolean) {
    const k = on ? v : 0;
    if (Math.abs(k - this.lastCharge) < 0.01) return;
    this.lastCharge = k;
    this.charge.classList.toggle('on', on);
    this.chargeBar.style.transform = `scaleX(${k})`;
    if (this.ring) this.ring.style.strokeDashoffset = String(289 * (1 - k));
  }

  /** Auf dem Handy teilen sich Hinweis und Ziel-Liste den Platz oben: kein Überlappen. */
  private small() {
    return document.body.classList.contains('touch') && window.innerWidth < 1000;
  }

  private hintCovers() {
    return this.small() && this.hintTimer > 0;
  }

  /** waitGoals: auf dem Handy erst zeigen, wenn die Ziel-Liste eingeklappt ist */
  showHint(html: string, secs = 4, waitGoals = false) {
    if (waitGoals && this.small() && this.goalsOpen > 0) {
      this.pendingHint = { html, secs };
      return;
    }
    this.pendingHint = null;
    this.hint.innerHTML = html;
    this.hint.classList.add('on');
    this.hintTimer = secs;
    if (this.small()) {
      this.goalsOpen = 0;
      this.goalsEl.classList.add('compact');
    }
  }

  update(dt: number) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove('on');
    }
    // auf großen Bildschirmen bleiben die Ziele stehen, sonst klappen sie nach ein paar Sekunden weg
    if (this.goalsOpen > 0) {
      this.goalsOpen -= dt;
      if (this.goalsOpen <= 0 && window.innerWidth < 1000) this.goalsEl.classList.add('compact');
    } else if (this.pendingHint) {
      const h = this.pendingHint;
      this.showHint(h.html, h.secs);
    }
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hint.classList.remove('on');
    }
  }
}
