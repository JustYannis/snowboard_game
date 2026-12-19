// Geräusche mit WebAudio: Aufnahmen (assets/sfx, 7.0.1) und als Ersatz erzeugte Töne; Fahrtwind bleibt erzeugt.
// Dazu Musik: Menü-Stück und leise Fahrmusik (je eine Datei in Schleife, weich überblendet).
import menuUrl from './assets/menu-music.mp3?url';
import rideUrl from './assets/ride-music.mp3?url';

// 7.0.1: echte Geräusche (CC0, freesound.org), klein als MP3; erst nach dem ersten Tippen geladen. Fehlt eine Datei
// (noch nicht da, Netz weg), klingt an der Stelle wie bisher der erzeugte Ton.
const SFX = import.meta.glob('./assets/sfx/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

const MUSIC_VOL = 0.32;
/** Fahrmusik bewusst leise: unter Wind, Landungen und Trick-Sounds */
const RIDE_VOL = 0.26;

type MusicMode = 'menu' | 'ride';
interface Track {
  el: HTMLAudioElement;
  vol: number;
  timer: number;
  /** schon einmal während eines Tippens angespielt */
  primed: boolean;
}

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
  /** geladene Geräusche nach Namen (Dateiname ohne .mp3) */
  private buf = new Map<string, AudioBuffer>();
  /** Schleifen aus Aufnahmen: Schnee unter dem Board und Rail */
  private carveS: { g: GainNode; src: AudioBufferSourceNode } | null = null;
  private grindS: { g: GainNode; src: AudioBufferSourceNode } | null = null;

  // ---------------------------------------------------------------- Musik
  // Zwei Stücke: Menü (wie bisher) und leise Fahrmusik. Beide erst beim Abspielen geladen.
  private tracks: Record<MusicMode, Track | null> = { menu: null, ride: null };
  private musicMode: MusicMode | null = null;
  private hidden = false;
  private paused = false;
  /** Spieler hat Musik im Pause-Menü ausgeschaltet (Geräusche bleiben) */
  musicOff = false;

  /** Welche Musik laufen soll: 'menu', 'ride' oder null (weich ein- und ausblenden) */
  setMusic(mode: MusicMode | null) {
    this.musicMode = mode;
    this.syncMusic();
  }

  setMusicOff(off: boolean) {
    this.musicOff = off;
    this.syncMusic();
  }

  /** Tab im Hintergrund: Musik anhalten */
  setHidden(h: boolean) {
    this.hidden = h;
    this.syncMusic();
    // 7.0.1: Im Hintergrund läuft keine Hauptschleife, die Schleifen (Schnee, Rail, Wind) würden mit dem letzten Stand
    // endlos weiterklingen. Darum alle Geräusche anhalten und die Schleifen leise stellen; das nächste Bild setzt sie neu.
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (h) {
      for (const g of [this.windGain, this.carveGain, this.grindGain, this.carveS?.g, this.grindS?.g]) if (g) g.gain.setValueAtTime(0, t);
      this.ctx.suspend().catch(() => {});
    } else if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  private track(mode: MusicMode): Track {
    let tr = this.tracks[mode];
    if (!tr) {
      const el = new window.Audio(mode === 'menu' ? menuUrl : rideUrl);
      el.loop = true;
      el.preload = 'auto';
      el.volume = 0;
      tr = this.tracks[mode] = { el, vol: 0, timer: 0, primed: false };
    }
    return tr;
  }

  /** Safari/iOS: ein Musikstück darf später nur ohne Tippen starten, wenn es einmal während
   *  eines Tippens gespielt hat. Darum beim ersten Tippen beide kurz stumm anspielen. */
  private primeMusic() {
    if (this.musicOff) return;
    for (const mode of ['menu', 'ride'] as MusicMode[]) {
      const t = this.track(mode);
      if (t.primed) continue;
      t.primed = true;
      if (!t.el.paused) continue;
      const wasMuted = t.el.muted;
      t.el.muted = true;
      t.el.play().then(() => {
        if (this.musicMode !== mode || this.musicOff || this.hidden) t.el.pause();
        t.el.muted = wasMuted || this.musicSilent;
      }).catch(() => { t.primed = false; t.el.muted = this.musicSilent; });
    }
  }

  private syncMusic() {
    for (const mode of ['menu', 'ride'] as MusicMode[]) {
      const play = this.musicMode === mode && !this.musicOff && !this.hidden && !!this.ctx;
      const tr = play ? this.track(mode) : this.tracks[mode];
      if (!tr) continue;
      const t = tr;
      t.el.muted = this.musicSilent;
      const max = mode === 'menu' ? MUSIC_VOL : RIDE_VOL;
      const target = play ? (mode === 'ride' && this.paused ? max * 0.4 : max) : 0;
      if (play && t.el.paused) t.el.play().catch(() => {});
      clearInterval(t.timer);
      t.timer = window.setInterval(() => {
        const step = target > t.vol ? 0.015 : -0.04;
        t.vol = Math.max(0, Math.min(max, t.vol + step));
        if ((step > 0 && t.vol >= target) || (step < 0 && t.vol <= target)) {
          t.vol = target;
          clearInterval(t.timer);
          if (target === 0) t.el.pause();
        }
        t.el.volume = t.vol;
      }, 50);
    }
  }

  unlock() {
    if (this.ctx) {
      // 'suspended' oder (iOS, nach Anruf oder Tab-Wechsel) 'interrupted': innerhalb der Geste wieder starten
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      this.primeMusic();
      if (this.musicMode) this.syncMusic();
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
    this.loadSfx();
    this.primeMusic();
    this.syncMusic();
  }

  /** alle Geräusche im Hintergrund laden (zusammen gut 200 KB) */
  private loadSfx() {
    const ctx = this.ctx!;
    for (const [path, url] of Object.entries(SFX)) {
      const name = path.slice(path.lastIndexOf('/') + 1, -4);
      fetch(url)
        .then((r) => r.arrayBuffer())
        .then((a) => new Promise<AudioBuffer>((ok, bad) => ctx.decodeAudioData(a, ok, bad)))
        .then((b) => {
          this.buf.set(name, b);
          if (name === 'carve') this.carveS = this.sampleLoop(b);
          if (name === 'grind') this.grindS = this.sampleLoop(b);
        })
        .catch(() => {});
    }
  }

  private sampleLoop(b: AudioBuffer) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.loop = true;
    // MP3 hat am Anfang und Ende etwas Stille: die Schleife läuft innen
    src.loopStart = Math.min(0.06, b.duration * 0.1);
    src.loopEnd = b.duration - Math.min(0.06, b.duration * 0.1);
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(g).connect(this.master);
    src.start(0, src.loopStart + Math.random() * (src.loopEnd - src.loopStart));
    return { g, src };
  }

  /** Aufnahme abspielen; false, wenn sie (noch) nicht geladen ist. Stumm zählt als gespielt. */
  private play(name: string, vol: number, rate = 1, delay = 0) {
    const b = this.buf.get(name);
    if (!b || !this.ctx) return false;
    if (this.silent) return true;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(g).connect(this.master);
    src.start(ctx.currentTime + delay);
    return true;
  }

  private adMute = false;
  private platformMute = false;

  /** stumm: Spieler-Schalter, laufende Werbung oder Plattform-Einstellung */
  get silent() {
    return this.muted || this.adMute || this.platformMute;
  }

  /** Musik stumm: nur Werbung oder Plattform. Der Sound-Schalter betrifft die Musik nicht,
   *  dafür gibt es den eigenen Music-Schalter (musicOff). */
  get musicSilent() {
    return this.adMute || this.platformMute;
  }

  private applyGain() {
    if (this.ctx) this.master.gain.setTargetAtTime(this.silent ? 0 : 0.75, this.ctx.currentTime, 0.05);
    for (const t of Object.values(this.tracks)) if (t) t.el.muted = this.musicSilent;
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
    this.paused = on;
    this.syncMusic();
    if (on) this.quietRide();
  }

  private rideOn = false;
  /** Fahrgeräusche (Wind, Schnee, Grind) ausblenden: in der Pause, im Menü, nach dem Lauf. */
  quietRide() {
    if (!this.ctx || !this.rideOn) return;
    this.rideOn = false;
    const t = this.ctx.currentTime;
    for (const g of [this.windGain, this.carveGain, this.grindGain]) g.gain.setTargetAtTime(0, t, 0.05);
    for (const l of [this.carveS, this.grindS]) l?.g.gain.setTargetAtTime(0, t, 0.05);
  }

  /** Jedes Bild: Wind nach Tempo, Scharren nach Kurve, Grind-Geräusch. */
  ride(speed: number, carve: number, grounded: boolean, grinding: boolean, slow: number) {
    if (!this.ctx) return;
    if (this.paused) return this.quietRide();
    this.rideOn = true;
    const t = this.ctx.currentTime;
    const k = Math.min(1, speed / 26);
    this.windGain.gain.setTargetAtTime(0.015 + k * k * 0.09, t, 0.15);
    this.windFilter.frequency.setTargetAtTime((250 + k * 1300) * (1 - slow * 0.6), t, 0.15);
    const cv = grounded && !grinding ? Math.min(1, 0.25 + Math.abs(carve) * 0.9) * k : 0;
    // Schnee: Aufnahme, wenn geladen (lauter und heller in der Kurve, schneller mit dem Tempo); sonst Rauschen wie bisher
    if (this.carveS) {
      this.carveGain.gain.setTargetAtTime(0, t, 0.06);
      this.carveS.g.gain.setTargetAtTime(cv * 0.55, t, 0.06);
      this.carveS.src.playbackRate.setTargetAtTime(0.8 + k * 0.35 + Math.abs(carve) * 0.12, t, 0.1);
    } else {
      this.carveGain.gain.setTargetAtTime(cv * 0.13, t, 0.06);
      this.carveFilter.frequency.setTargetAtTime(900 + k * 900 + Math.abs(carve) * 500, t, 0.08);
    }
    if (this.grindS) {
      this.grindGain.gain.setTargetAtTime(0, t, 0.03);
      this.grindS.g.gain.setTargetAtTime(grinding ? 0.4 : 0, t, 0.03);
      this.grindS.src.playbackRate.setTargetAtTime(0.85 + Math.min(1, speed / 26) * 0.3, t, 0.05);
    } else {
      this.grindGain.gain.setTargetAtTime(grinding ? 0.08 : 0, t, 0.03);
      this.grindFilter.frequency.setTargetAtTime(2600 + speed * 40, t, 0.05);
    }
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
    if (this.play('pop', 0.45, 0.95 + Math.random() * 0.1)) return;
    this.tone(180, 0.09, 'triangle', 0.22, 90);
    this.hiss(0.12, 0.2, 2500, 0, 'highpass');
  }

  launch(big: boolean) {
    if (this.play(big ? 'whoosh_big' : 'whoosh', big ? 0.45 : 0.3, 0.95 + Math.random() * 0.1)) return;
    this.hiss(big ? 0.9 : 0.5, big ? 0.22 : 0.12, 600, 0, 'bandpass', 2400);
  }

  whoosh() {
    if (this.play('swish', 0.35, 0.9 + Math.random() * 0.2)) return;
    this.hiss(0.35, 0.12, 500, 0, 'bandpass', 1800);
  }

  land(strength: number) {
    if (this.play('land', 0.3 + strength * 0.45, 0.88 + Math.random() * 0.16)) {
      if (strength > 0.45) this.play('thud', 0.55 * strength, 0.9);
      return;
    }
    this.hiss(0.2 + strength * 0.25, 0.2 + strength * 0.3, 900, 0, 'lowpass', 200);
    this.tone(95, 0.18, 'sine', 0.25 * strength, 50);
  }

  grindStart() {
    if (this.play('clank', 0.32, 1.05 + Math.random() * 0.1)) return;
    this.tone(1800, 0.06, 'square', 0.05, 2400);
    this.hiss(0.1, 0.2, 4000, 0, 'highpass');
  }

  trick(mult: number) {
    if (this.play('trick', 0.4, Math.min(1.7, 1 + Math.min(12, mult) * 0.055))) return;
    const base = 660 * Math.pow(1.06, Math.min(12, mult));
    this.tone(base, 0.12, 'triangle', 0.1);
    this.tone(base * 1.5, 0.18, 'triangle', 0.08, undefined, 0.06);
  }

  /** Wischer in der Luft: kurzes Zischen, Flip tiefer, Grab mit Klack */
  swish(kind: string, n: number) {
    if (this.play('swish', 0.42, (kind === 'up' ? 0.85 : kind === 'down' ? 1.25 : 1.05) * (1 + Math.min(6, n) * 0.03))) return;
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
    if (this.play('whoosh', 0.35, 1.25)) return;
    this.hiss(0.6, 0.2, 400, 0, 'bandpass', 3200);
    this.tone(220, 0.35, 'sawtooth', 0.04, 660);
  }

  /** Combo-Stufe höher */
  kick(mult: number) {
    if (this.play('bank', 0.2, 1.5 + Math.min(12, mult) * 0.03)) return;
    const f = 523 * Math.pow(1.0595, Math.min(24, mult * 2));
    this.tone(f, 0.08, 'square', 0.045);
    this.tone(f * 1.5, 0.1, 'square', 0.035, undefined, 0.05);
  }

  /** Combo-Stufe erreicht: kurzer Aufwärts-Lauf, je Stufe höher und voller */
  comboTier(tier: number) {
    if (this.play('harp', 0.4, 0.9 + tier * 0.08)) {
      if (tier >= 4) this.play('whoosh_big', 0.3, 1.1);
      return;
    }
    const root = [0, 0, 523, 587, 659][tier] || 523;
    [1, 1.26, 1.5, 2].forEach((m, i) => this.tone(root * m, 0.14, 'square', 0.04 + tier * 0.006, root * m * 1.01, i * 0.04));
    if (tier >= 4) this.hiss(0.5, 0.16, 500, 0, 'bandpass', 3000);
  }

  /** Zähler auf dem Ergebnis-Bildschirm */
  count(p: number) {
    if (this.play('tick', 0.12, 1 + p * 0.8)) return;
    this.tone(900 + p * 900, 0.03, 'square', 0.03);
  }

  /** ON FIRE: Fauchen und schneller Akkord nach oben */
  fire() {
    if (this.play('fire', 0.5)) {
      this.play('harp', 0.32, 1.2, 0.08);
      return;
    }
    this.hiss(0.9, 0.28, 300, 0, 'bandpass', 2400);
    [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'sawtooth', 0.05, f * 1.02, i * 0.045));
  }

  perfect() {
    if (this.play('chime', 0.32, 1.1)) return;
    [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.1, undefined, i * 0.05));
  }

  bank(amount: number) {
    // zwei warme Marimba-Töne (Holz statt Kassen-Klingel)
    if (this.play('bank', 0.38, amount >= 5000 ? 1.12 : 1)) {
      this.play('bank', 0.3, amount >= 5000 ? 1.68 : 1.5, 0.08);
      return;
    }
    const n = Math.min(6, 2 + Math.floor(Math.log10(Math.max(10, amount))));
    for (let i = 0; i < n; i++) this.tone(988 * Math.pow(1.12, i), 0.1, 'square', 0.05, undefined, i * 0.05);
  }

  /** Schneeflocke eingesammelt; in schneller Folge steigt die Tonhöhe */
  flake(chain: number) {
    if (this.play('flake', 0.3, Math.pow(1.0595, Math.min(14, chain)))) return;
    const f = 1175 * Math.pow(1.0595, Math.min(14, chain) * 2);
    this.tone(f, 0.09, 'triangle', 0.08);
    this.tone(f * 2, 0.12, 'sine', 0.035, undefined, 0.03);
  }

  /** Lauf-Ziel geschafft */
  goal() {
    if (this.play('goal', 0.4)) return;
    [1046, 1318, 1568].forEach((f, i) => this.tone(f, 0.28, 'triangle', 0.11, undefined, i * 0.07));
    this.tone(2093, 0.4, 'sine', 0.05, undefined, 0.2);
  }

  /** Ziellinie */
  finish() {
    if (this.play('finish', 0.4)) return;
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, i === 5 ? 0.7 : 0.16, 'triangle', 0.12, undefined, i * 0.11));
    this.hiss(1.4, 0.16, 3000, 0.1, 'highpass');
  }

  bail() {
    if (this.play('crash', 0.55, 0.95 + Math.random() * 0.1)) return;
    this.tone(330, 0.2, 'sawtooth', 0.08, 120);
    this.hiss(0.4, 0.2, 700, 0, 'lowpass', 150);
  }

  bonk() {
    if (this.play('thud', 0.65, 0.8)) return;
    this.tone(140, 0.2, 'sine', 0.3, 60);
    this.hiss(0.3, 0.25, 500, 0, 'lowpass');
  }

  click() {
    if (this.play('click', 0.35)) return;
    this.tone(700, 0.05, 'sine', 0.1, 900);
  }

  buy() {
    if (this.play('buy', 0.4)) return;
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.14, undefined, i * 0.08));
  }

  /**
   * 7.0: Pokal-Fanfare (gut 1 s, hell, nicht lauter als die Kiste). false: nichts gespielt, weil stumm oder der Ton vor
   * der ersten Geste noch gesperrt ist; force spielt auch, während der Ton gerade erst anläuft (direkt nach dem Tippen).
   */
  trophy(force = false) {
    if (!this.ctx || this.silent || (!force && this.ctx.state !== 'running')) return false;
    // Applaus und Glockenspiel statt Spielautomaten-Fanfare
    if (this.play('fanfare', 0.42)) {
      this.play('goal', 0.4, 1, 0.05);
      return true;
    }
    [523, 659, 784].forEach((f, i) => this.tone(f, 0.16, 'square', 0.035, undefined, i * 0.09));
    [1046, 1318, 1568].forEach((f) => this.tone(f, 0.95, 'triangle', 0.07, undefined, 0.3));
    this.tone(2093, 0.7, 'sine', 0.03, undefined, 0.34);
    this.hiss(1.0, 0.05, 6000, 0.3, 'highpass');
    return true;
  }

  /** 7.0: kurzer, leiser Klang auf der Ergebnis-Karte, wenn der Lauf in eine bessere Pokal-Zone bringt */
  zone() {
    if (this.play('chime', 0.22, 1.3)) return;
    [1175, 1568].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.05, undefined, i * 0.08));
    this.tone(2349, 0.3, 'sine', 0.025, undefined, 0.16);
  }

  deny() {
    if (this.play('deny', 0.4, 0.95)) {
      this.play('deny', 0.35, 0.85, 0.11);
      return;
    }
    this.tone(220, 0.12, 'square', 0.07);
    this.tone(180, 0.18, 'square', 0.07, undefined, 0.1);
  }

  tick(pitch = 1) {
    if (this.play('tick', 0.22, pitch)) return;
    this.tone(1300 * pitch, 0.03, 'square', 0.05);
  }

  reveal(rarity: number) {
    if (rarity >= 3 ? this.play('reward', 0.45, 0.95 + (rarity - 3) * 0.05) : this.play('reveal', 0.4, 1 + rarity * 0.1)) return;
    const chords = [[523, 659], [587, 740, 880], [659, 831, 988], [698, 880, 1046, 1318], [784, 988, 1175, 1568], [880, 1108, 1318, 1760, 2217]];
    const ch = chords[Math.max(0, Math.min(5, rarity))];
    ch.forEach((f, i) => this.tone(f, 0.6 + rarity * 0.1, 'triangle', 0.1, undefined, i * 0.07));
    if (rarity >= 3) this.hiss(1.2, 0.1, 5000, 0.1, 'highpass');
  }
}
