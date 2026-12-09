// Anzeige beim Fahren: Punkte, Combo, Trick-Namen, Tempo, Hinweise.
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
  private lastCharge = -1;
  private shownPts = -1;
  private hintTimer = 0;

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

  showHint(html: string, secs = 4) {
    this.hint.innerHTML = html;
    this.hint.classList.add('on');
    this.hintTimer = secs;
  }

  update(dt: number) {
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hint.classList.remove('on');
    }
  }
}
