// Alle Geräusche live mit WebAudio: Fahrtwind, Kanten-Scharren, Landung, Grind, Kisten-Ticks.
// Dazu Musik im Menü (eine Datei, in Schleife, blendet beim Losfahren aus).
import musicUrl from './assets/menu-music.mp3?url';

const MUSIC_VOL = 0.32;

export class Audio {
  ctx: AudioContext | null = null;
  muted = false;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private carveGain!: GainNode;
  private carveFilter!: BiquadFilterNode;
  private grindGain!: GainNode;
  private grindFilter!: BiquadFilterNode;

  // ---------------------------------------------------------------- Musik
  private music: HTMLAudioElement | null = null;
  private musicWant = false;
  private musicVol = 0;
  private musicTimer = 0;
  private hidden = false;

  /** Menü-Musik an/aus (weich ein- und ausblenden) */
  setMusic(on: boolean) {
    this.musicWant = on;
    this.syncMusic();
  }

  /** Tab im Hintergrund: Musik anhalten */
  setHidden(h: boolean) {
    this.hidden = h;
    this.syncMusic();
  }

  private syncMusic() {
    const play = this.musicWant && !this.hidden && !!this.ctx;
    if (play && !this.music) {
      const el = new window.Audio(musicUrl);
      el.loop = true;
      el.preload = 'auto';
      el.volume = 0;
      this.music = el;
    }
    const el = this.music;
    if (!el) return;
    el.muted = this.silent;
    const target = play ? MUSIC_VOL : 0;
    if (play && el.paused) el.play().catch(() => {});
    clearInterval(this.musicTimer);
    this.musicTimer = window.setInterval(() => {
      const step = target > this.musicVol ? 0.02 : -0.04;
      this.musicVol = Math.max(0, Math.min(MUSIC_VOL, this.musicVol + step));
      if ((step > 0 && this.musicVol >= target) || (step < 0 && this.musicVol <= target)) {
        this.musicVol = target;
        clearInterval(this.musicTimer);
        if (target === 0) el.pause();
      }
      el.volume = this.musicVol;
    }, 50);
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      if (this.musicWant && this.music?.paused) this.syncMusic();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.silent ? 0 : 0.75;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const loop = (type: BiquadFilterType, f: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = type;
      filt.frequency.value = f;
      filt.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(filt).connect(g).connect(this.master);
      src.start(0, Math.random());
      return { g, filt };
    };
    ({ g: this.windGain, filt: this.windFilter } = loop('lowpass', 400, 0.7));
    ({ g: this.carveGain, filt: this.carveFilter } = loop('bandpass', 1400, 0.9));
    ({ g: this.grindGain, filt: this.grindFilter } = loop('bandpass', 3200, 6));
    this.syncMusic();
  }

  private adMute = false;
  private platformMute = false;

  /** stumm: Spieler-Schalter, laufende Werbung oder Plattform-Einstellung */
  get silent() {
    return this.muted || this.adMute || this.platformMute;
  }

  private applyGain() {
    if (this.ctx) this.master.gain.setTargetAtTime(this.silent ? 0 : 0.75, this.ctx.currentTime, 0.05);
    if (this.music) this.music.muted = this.silent;
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.applyGain();
  }

  setAdMute(on: boolean) {
    this.adMute = on;
    this.applyGain();
  }

  setPlatformMute(on: boolean) {
    this.platformMute = on;
    this.applyGain();
  }

  /** Pause: Fahrgeräusche aus (sie werden im nächsten Bild beim Weiterfahren wieder gesetzt). */
  setPaused(on: boolean) {
    if (!this.ctx || !on) return;
    const t = this.ctx.currentTime;
    for (const g of [this.windGain, this.carveGain, this.grindGain]) g.gain.setTargetAtTime(0, t, 0.05);
  }

  /** Jedes Bild: Wind nach Tempo, Scharren nach Kurve, Grind-Geräusch. */
  ride(speed: number, carve: number, grounded: boolean, grinding: boolean, slow: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const k = Math.min(1, speed / 26);
    this.windGain.gain.setTargetAtTime(0.03 + k * k * 0.22, t, 0.15);
    this.windFilter.frequency.setTargetAtTime((250 + k * 1300) * (1 - slow * 0.6), t, 0.15);
    const cv = grounded && !grinding ? Math.min(1, 0.25 + Math.abs(carve) * 0.9) * k : 0;
    this.carveGain.gain.setTargetAtTime(cv * 0.32, t, 0.06);
    this.carveFilter.frequency.setTargetAtTime(900 + k * 900 + Math.abs(carve) * 500, t, 0.08);
    this.grindGain.gain.setTargetAtTime(grinding ? 0.16 : 0, t, 0.03);
    this.grindFilter.frequency.setTargetAtTime(2600 + speed * 40, t, 0.05);
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
    if (!this.ctx || this.silent) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hiss(dur: number, vol: number, freq: number, delay = 0, type: BiquadFilterType = 'bandpass', sweepTo?: number) {
    if (!this.ctx || this.silent) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0008, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.05, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }

  pop() {
    this.tone(180, 0.09, 'triangle', 0.22, 90);
    this.hiss(0.12, 0.2, 2500, 0, 'highpass');
  }

  launch(big: boolean) {
    this.hiss(big ? 0.9 : 0.5, big ? 0.22 : 0.12, 600, 0, 'bandpass', 2400);
  }

  whoosh() {
    this.hiss(0.35, 0.12, 500, 0, 'bandpass', 1800);
  }

  land(strength: number) {
    this.hiss(0.2 + strength * 0.25, 0.2 + strength * 0.3, 900, 0, 'lowpass', 200);
    this.tone(95, 0.18, 'sine', 0.25 * strength, 50);
  }

  grindStart() {
    this.tone(1800, 0.06, 'square', 0.05, 2400);
    this.hiss(0.1, 0.2, 4000, 0, 'highpass');
  }

  trick(mult: number) {
    const base = 660 * Math.pow(1.06, Math.min(12, mult));
    this.tone(base, 0.12, 'triangle', 0.1);
    this.tone(base * 1.5, 0.18, 'triangle', 0.08, undefined, 0.06);
  }

  /** Wischer in der Luft: kurzes Zischen, Flip tiefer, Grab mit Klack */
  swish(kind: string, n: number) {
    const up = Math.min(6, n) * 0.08;
    if (kind === 'down') {
      this.tone(520, 0.06, 'square', 0.05, 380);
      this.hiss(0.12, 0.12, 1800, 0, 'bandpass', 900);
      return;
    }
    this.hiss(0.22, 0.16, kind === 'up' ? 700 : 1200, 0, 'bandpass', kind === 'up' ? 2600 : 3600);
    this.tone((kind === 'up' ? 330 : 440) * (1 + up), 0.12, 'triangle', 0.06, (kind === 'up' ? 660 : 880) * (1 + up));
  }

  /** Schub nach sauberer Landung */
  boost() {
    this.hiss(0.6, 0.2, 400, 0, 'bandpass', 3200);
    this.tone(220, 0.35, 'sawtooth', 0.04, 660);
  }

  /** Combo-Stufe höher */
  kick(mult: number) {
    const f = 523 * Math.pow(1.0595, Math.min(24, mult * 2));
    this.tone(f, 0.08, 'square', 0.045);
    this.tone(f * 1.5, 0.1, 'square', 0.035, undefined, 0.05);
  }

  /** Zähler auf dem Ergebnis-Bildschirm */
  count(p: number) {
    this.tone(900 + p * 900, 0.03, 'square', 0.03);
  }

  /** ON FIRE: Fauchen und schneller Akkord nach oben */
  fire() {
    this.hiss(0.9, 0.28, 300, 0, 'bandpass', 2400);
    [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'sawtooth', 0.05, f * 1.02, i * 0.045));
  }

  perfect() {
    [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.1, undefined, i * 0.05));
  }

  bank(amount: number) {
    const n = Math.min(6, 2 + Math.floor(Math.log10(Math.max(10, amount))));
    for (let i = 0; i < n; i++) this.tone(988 * Math.pow(1.12, i), 0.1, 'square', 0.05, undefined, i * 0.05);
  }

  /** Schneeflocke eingesammelt; in schneller Folge steigt die Tonhöhe */
  flake(chain: number) {
    const f = 1175 * Math.pow(1.0595, Math.min(14, chain) * 2);
    this.tone(f, 0.09, 'triangle', 0.08);
    this.tone(f * 2, 0.12, 'sine', 0.035, undefined, 0.03);
  }

  /** Lauf-Ziel geschafft */
  goal() {
    [1046, 1318, 1568].forEach((f, i) => this.tone(f, 0.28, 'triangle', 0.11, undefined, i * 0.07));
    this.tone(2093, 0.4, 'sine', 0.05, undefined, 0.2);
  }

  /** Ziellinie */
  finish() {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, i === 5 ? 0.7 : 0.16, 'triangle', 0.12, undefined, i * 0.11));
    this.hiss(1.4, 0.16, 3000, 0.1, 'highpass');
  }

  bail() {
    this.tone(330, 0.2, 'sawtooth', 0.08, 120);
    this.hiss(0.4, 0.2, 700, 0, 'lowpass', 150);
  }

  bonk() {
    this.tone(140, 0.2, 'sine', 0.3, 60);
    this.hiss(0.3, 0.25, 500, 0, 'lowpass');
  }

  click() {
    this.tone(700, 0.05, 'sine', 0.1, 900);
  }

  buy() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.14, undefined, i * 0.08));
  }

  deny() {
    this.tone(220, 0.12, 'square', 0.07);
    this.tone(180, 0.18, 'square', 0.07, undefined, 0.1);
  }

  tick(pitch = 1) {
    this.tone(1300 * pitch, 0.03, 'square', 0.05);
  }

  reveal(rarity: number) {
    const chords = [[523, 659], [587, 740, 880], [659, 831, 988], [698, 880, 1046, 1318], [784, 988, 1175, 1568], [880, 1108, 1318, 1760, 2217]];
    const ch = chords[Math.max(0, Math.min(5, rarity))];
    ch.forEach((f, i) => this.tone(f, 0.6 + rarity * 0.1, 'triangle', 0.1, undefined, i * 0.07));
    if (rarity >= 3) this.hiss(1.2, 0.1, 5000, 0.1, 'highpass');
  }
}
