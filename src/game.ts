// Spielablauf: oben im Menü starten, 60-Sekunden-Lauf mit Tricks bis zur Ziellinie, Auswertung, nochmal.
import * as THREE from 'three';
import { BOARDS, CRATES, CRATE_MULTI, Crate, Skin, SKINS, Rarity, RARITIES, DUPLICATE_REFUND, STARTER, skinById, BoardSkin, OutfitSkin, TrailSkin } from './config';
import { Course, HALF_W } from './world/course';
import { levelOf, runXp, levelReward, Reward, rewardText, bumpMission, refillMissions, missionText, missionReward, Mission, MissionKind, dailyState, dailyIndex, DAILY, RUN_PRICES, runLength, localDay } from './progress';
import { DailyBox } from './ui/daily';
import { RunGoals, Goal, goalTier } from './goals';
import { WorldView } from './world/view';
import { buildSky, SUN_DIR, Sky, PALETTES } from './world/sky';
import { Rider } from './rider/rider';
import { Launch, Landing } from './rider/physics';
import { IMPACT_HARD } from './rider/tricks';
import { CamRig } from './camera';
import { Spray, Trail, Streaks, SpeedBlur } from './fx/fx';
import { Input, Swipe } from './input';
import { Audio } from './audio';
import { Hud } from './ui/hud';
import { Menu, CrateResult } from './ui/menu';
import { startMenuSnow } from './ui/menufx';
import { load, save, SaveData } from './save';
import { clearThumbs, setOutfitRenderer } from './rider/boardart';
import { RiderRig } from './rider/rig';
import { Ads, BannerSize } from './ads';
import { Funnel } from './funnel';
import { Leaderboard } from './leaderboard';
import { LbPanel } from './ui/lbpanel';

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
/** Combo läuft am Boden so lange, bis der nächste Trick kommen muss */
const COMBO_T = 2.0;
/** Multiplikator: +0,3 pro neuem Trick in der Combo, höchstens ×3 */
const MULT_STEP = 0.3;
const MULT_MAX = 3;
/** Nach so vielen Tricks wird die Combo automatisch gesichert (MAX COMBO) */
const COMBO_MAX = 8;
/** Derselbe Trick nochmal in einer Combo: weniger Punkte, zählt nicht für den Multiplikator */
const REPEAT = [1, 0.5, 0.25, 0.1];
/** Hype: gesicherte Combo-Punkte füllen die Leiste, voll = ON FIRE */
const HYPE_FILL = 7000;
const FIRE_T = 8;
const FIRE_MULT = 1.5;
const FIRE_TRAIL = [0xffd21f, 0xff8a1f, 0xff3d2e];
/** Gratis-Kiste per Werbe-Video höchstens alle 4 Minuten */
const FREE_CRATE_GAP = 4 * 60_000;
/** Punkte für einen Grind: Grundwert plus Dauer, gedeckelt */
const grindPts = (t: number) => Math.round((50 + Math.min(t, 3) * 130) / 10) * 10;

/** Abfahrten pro Tag für die Gratis-Kiste */
const RUN_GOAL = 5;

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  course: Course;
  view: WorldView;
  sky: Sky;
  rider: Rider;
  camRig: CamRig;
  spray: Spray;
  trail: Trail;
  streaks: Streaks;
  blur: SpeedBlur;
  input: Input;
  audio = new Audio();
  hud = new Hud();
  ads = new Ads();
  lb = new Leaderboard();
  /** Trichter-Statistik (wo hören Spieler auf?) */
  private funnel: Funnel | null = null;
  lbPanel = new LbPanel(this.lb);
  menu: Menu;
  save: SaveData;
  state: 'menu' | 'ride' = 'menu';
  ready = false;
  t = 0;
  timeScale = 1;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private palette = 0;
  private combo = { pts: 0, n: 0, timer: 0, names: new Map<string, number>() };
  private slow = 0;
  private flash = 0;
  /** Hype-Leiste 0..1 und Restzeit ON FIRE */
  private hype = 0;
  private fireT = 0;
  private trailCols: number[] = [0xb9cbe0];
  private quality = 2;
  private fpsAcc = { t: 0, n: 0 };
  private isTouch: boolean;
  private tut = { steer: false, pipe: false, ollie: false, crate: false };
  /** Luft-Tutorial: Zeitlupe, bis der gezeigte Schritt (Spin, Flip, Grab) gemacht ist; hold = kurz zuschauen */
  private introHold = false;
  private tutSlow = false;
  private tutHold = 0;
  /** Tag (lokal), an dem in dieser Sitzung zuletzt gefahren wurde: erst dann kommt der Tagesbonus */
  private rodeOn = '';
  /** Läufe in dieser Sitzung (für Werbepause und Tagesbonus-Hinweis) */
  private sessionRuns = 0;
  private fading = false;
  private grindPts = 0;
  private popReq = false;
  private swipeBuf: { s: Swipe; t: number } | null = null;
  paused = false;
  goals = new RunGoals(0, Math.random);
  run = { pts: 0, goalPts: 0, bestTrick: '', bestTrickPts: 0, bestCombo: 0, topSpeed: 0, bails: 0, t: 0, flakes: 0, tricks: 0 };
  private flakeChain = 0;
  private flakeT = 0;
  finished = false;
  private finishT = 0;
  private endShown = false;
  private doubled = false;
  private lastSize: string | undefined;
  private menuTick = 0;
  /** XP beim Start des Laufs (Missionen geben unterwegs schon XP) */
  private xpAtStart = 0;
  private runMissions: Mission[] = [];
  private daily = new DailyBox();

  constructor() {
    this.save = load();
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    document.body.classList.toggle('touch', this.isTouch);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.isTouch ? 1.5 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    $('app').appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x9ed6ff);
    this.scene.fog = new THREE.Fog(0xd8ecff, 120, 330);
    this.hemi = new THREE.HemisphereLight(0xdfeeff, 0x8aa0c8, 1.25);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff3e2, 2.7);
    this.sun.castShadow = true;
    const sz = 26;
    Object.assign(this.sun.shadow.camera, { left: -sz, right: sz, top: sz, bottom: -sz, near: 1, far: 160 });
    this.sun.shadow.mapSize.set(this.isTouch ? 1024 : 2048, this.isTouch ? 1024 : 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);

    refillMissions(this.save);
    this.course = new Course(this.newSeed(), runLength(this.save.runLen));
    this.view = new WorldView(this.course, this.scene);
    this.sky = buildSky(this.scene);
    this.applyPalette(0);
    this.rider = new Rider(this.course, this.scene);
    this.camRig = new CamRig(this.course);
    this.scene.add(this.camRig.cam);
    this.view.cam = this.camRig.cam.position;
    this.spray = new Spray(this.scene);
    this.trail = new Trail(this.scene);
    this.streaks = new Streaks(this.camRig.cam);
    this.blur = new SpeedBlur(this.renderer);
    this.blur.enabled = !this.isTouch;
    if (this.isTouch) this.quality = 1;

    this.input = new Input($('touch-layer'));
    this.input.onThumb = (x, y, st, on) => this.hud.thumb(x, y, st, on && this.state === 'ride');
    this.input.onSwipeFx = (s, x, y) => this.hud.swipe(s, x, y);
    setOutfitRenderer((o, size) => this.outfitThumb(o, size));
    this.menu = new Menu({
      save: this.save,
      onRide: () => this.startRide(),
      onBuyBoard: (i) => this.buyBoard(i),
      onEquipSkin: (s) => this.equipSkin(s),
      onOpenCrates: (c, n, free) => this.openCrates(c, n, free),
      onFreeCrate: () => this.freeCrate(),
      onBuyRunLen: () => this.buyRunLen(),
      onLayout: () => this.syncBanners(),
      click: () => this.audio.click(),
      deny: () => this.audio.deny(),
      tick: (p) => this.audio.tick(p),
      reveal: (r) => this.audio.reveal(r),
      changed: () => this.persist(),
    });
    startMenuSnow($('menuSnow') as HTMLCanvasElement, $('menu'));
    this.menu.onShow = () => {
      this.lbPanel.refresh();
      this.audio.setMusic(true);
    };
    this.menu.onIdle = () => this.menuIdle();
    this.daily.onClaim = (double) => this.claimDaily(double);

    this.ads.onAdAudio = (on) => this.audio.setAdMute(on);
    this.ads.onPlatformMute = (on) => this.audio.setPlatformMute(on);
    this.ads.onNotice = (t) => this.notice(t);
    // Werbung kam dazu oder fiel weg (Adblocker erkannt, kein Video, keine Banner): Knöpfe und Banner anpassen
    this.ads.onChange = () => {
      this.syncBanners();
      if (this.ready) this.updateFreeCrate();
      const dbl = $('doubleBtn');
      if (this.endShown && !this.doubled && !this.ads.canReward) dbl.classList.add('hidden');
    };

    this.wireRider();
    this.applyLoadout();
    this.placeAtStart();

    $('pauseBtn').addEventListener('click', () => this.setPaused(true));
    $('resumeBtn').addEventListener('click', () => this.setPaused(false));
    $('restartBtn').addEventListener('click', () => {
      this.audio.click();
      this.setPaused(false);
      this.backToTop(true);
    });
    $('liftBtn').addEventListener('click', () => {
      this.audio.click();
      this.setPaused(false);
      this.backToTop();
    });
    $('runAgainBtn').addEventListener('click', () => this.rideAgain());
    $('runTopBtn').addEventListener('click', () => {
      this.audio.click();
      this.backToTop();
    });
    $('doubleBtn').addEventListener('click', () => this.doubleRun());
    for (const id of ['soundBtn', 'menuSound']) $(id).addEventListener('click', () => this.toggleSound());
    this.syncSound();
    this.audio.muted = this.save.muted;
    // Tab verlassen: beim Fahren automatisch pausieren
    document.addEventListener('visibilitychange', () => {
      this.audio.setHidden(document.hidden);
      if (document.hidden && this.state === 'ride') this.setPaused(true);
    });
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'Escape' || e.key === 'p') && this.state === 'ride' && !this.fading && !this.finished) this.setPaused(!this.paused);
      if ((e.key === 'Enter' || e.key === ' ') && this.state === 'menu' && this.ready && !this.menu.busy && !this.daily.open && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        this.startRide();
      }
    });
    $('touch-layer').addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' && !this.isTouch) {
        this.isTouch = true;
        document.body.classList.add('touch');
      }
    });

    window.addEventListener('resize', () => {
      this.resize();
      this.syncBanners();
    });
    this.resize();
    this.expose();
  }

  private toggleSound() {
    this.save.muted = !this.save.muted;
    this.audio.setMuted(this.save.muted);
    this.syncSound();
    this.persist();
    this.audio.click();
  }

  private syncSound() {
    $('soundBtn').setAttribute('aria-checked', String(!this.save.muted));
    $('menuSound').classList.toggle('off', this.save.muted);
    $('menuSound').setAttribute('aria-label', this.save.muted ? 'Sound on' : 'Sound off');
  }

  /** kurze Meldung unten in der Mitte */
  notice(text: string) {
    const n = $('notice');
    n.textContent = text;
    n.classList.remove('on');
    void n.offsetWidth;
    n.classList.add('on');
  }

  private thumb: { scene: THREE.Scene; cam: THREE.PerspectiveCamera; rig: RiderRig; rt: THREE.WebGLRenderTarget } | null = null;

  /** Outfit-Vorschau: die echte Figur, schräg von vorn, mit durchsichtigem Hintergrund. */
  private outfitThumb(o: OutfitSkin, size: number): string | null {
    try {
      const S = size * 2;
      if (!this.thumb) {
        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xf2f6ff, 0x8a96bd, 1.5));
        const key = new THREE.DirectionalLight(0xffffff, 2.6);
        key.position.set(-2, 3, 2.5);
        scene.add(key);
        const rig = new RiderRig();
        rig.update(1, { mode: 'stand', grab: null, grabW: 0, charge: 0, lean: 0, speed: 0 });
        rig.root.rotation.y = 0.35;
        scene.add(rig.root);
        const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
        cam.position.set(-3.4, 0.85, 1.9);
        cam.lookAt(0, 0.22, 0);
        const rt = new THREE.WebGLRenderTarget(S, S);
        rt.texture.colorSpace = THREE.SRGBColorSpace;
        this.thumb = { scene, cam, rig, rt };
      }
      const t = this.thumb;
      if (t.rt.width !== S) t.rt.setSize(S, S);
      t.rig.setOutfit(o);
      const r = this.renderer;
      const prevTarget = r.getRenderTarget();
      const prevColor = r.getClearColor(new THREE.Color());
      const prevAlpha = r.getClearAlpha();
      r.setRenderTarget(t.rt);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.render(t.scene, t.cam);
      const buf = new Uint8Array(S * S * 4);
      r.readRenderTargetPixels(t.rt, 0, 0, S, S, buf);
      r.setRenderTarget(prevTarget);
      r.setClearColor(prevColor, prevAlpha);
      const big = document.createElement('canvas');
      big.width = big.height = S;
      const img = big.getContext('2d')!.createImageData(S, S);
      for (let y = 0; y < S; y++) img.data.set(buf.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
      big.getContext('2d')!.putImageData(img, 0, 0);
      const cv = document.createElement('canvas');
      cv.width = cv.height = size;
      const ctx = cv.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(big, 0, 0, size, size);
      return cv.toDataURL();
    } catch {
      return null;
    }
  }

  private applyPalette(i: number) {
    const p = PALETTES[i];
    this.palette = i;
    this.sky.setPalette(p);
    this.hemi.color.setHex(p.hemiSky);
    this.hemi.groundColor.setHex(p.hemiGround);
    this.hemi.intensity = p.hemiI;
    this.sun.color.setHex(p.sun);
    this.sun.intensity = p.sunI;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.setHex(p.fog);
    fog.near = p.fogNear;
    fog.far = p.fogFar;
    (this.scene.background as THREE.Color).setHex(p.horizon);
  }

  private newSeed() {
    return (Math.random() * 2 ** 31) | 0;
  }

  async boot() {
    await this.ads.init();
    this.funnel = new Funnel(this.save.runs > 0);
    // CrazyGames-Name für die Bestenliste (Gäste: "Rider" + Ziffern)
    this.lb.setUser(await this.ads.userName(), () => this.ads.userToken());
    this.ads.onAuth((name) => {
      this.lb.setUser(name);
      this.lbPanel.refresh();
    });
    this.ads.loadingStart();
    try {
      await Promise.race([
        Promise.all([document.fonts.load("400 40px 'Lilita One'"), document.fonts.load("900 20px 'Nunito'"), document.fonts.load("800 20px 'Nunito'")]),
        new Promise((r) => setTimeout(r, 2500)),
      ]);
    } catch {
      /* Schrift fehlt: Ersatzschrift */
    }
    clearThumbs();
    this.view.refreshSigns();
    this.applyLoadout();
    // Welt um den Start fertig bauen
    let guard = 0;
    while (!this.view.ready(this.rider.pos.z) && guard++ < 80) this.view.update(this.rider.pos.z, 6);
    this.renderer.compile(this.scene, this.camRig.cam);
    this.ready = true;
    this.ads.loadingStop();
    this.menu.setReady(true);
    // allererster Start: kein Menü, gleich an den Start; ein Tipp oder eine Taste fährt los
    if (this.save.runs === 0 && (this.save.tutAir & 7) !== 7) this.introGate();
    else this.menu.show(true);
    this.syncBanners();
  }

  /** Erststart: schon in der Fahr-Ansicht am Start, eingefroren, bis getippt oder eine Taste gedrückt wird. */
  private introGate() {
    const el = $('introTap');
    this.startRide(true);
    el.classList.remove('hidden');
    const go = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.key === 'Escape' || e.key === 'Tab' || e.key === 'p' || e.key === 'P')) return;
      if (this.paused) return;
      window.removeEventListener('pointerdown', go, true);
      window.removeEventListener('keydown', go, true);
      el.classList.add('hidden');
      this.audio.unlock();
      this.introHold = false;
      this.dropIn();
    };
    window.addEventListener('pointerdown', go, true);
    window.addEventListener('keydown', go, true);
  }

  // ---------------------------------------------------------------- Werbung

  /** Banner nur im Menü und auf dem Ergebnis-Bildschirm, nie während der Fahrt. */
  syncBanners() {
    const w = window.innerWidth, h = window.innerHeight;
    const menuOn = this.ready && this.state === 'menu' && !this.menu.busy && !this.fading;
    let mSize: BannerSize | null = null;
    if (menuOn && this.ads.canBanner('menuAd')) {
      if (w >= 1000 && h >= 620) mSize = { w: 300, h: 250 };
      else if (h < 520 && w >= 760) mSize = { w: 320, h: 50 };
      else if (w >= 340 && h >= 600) mSize = { w: 320, h: 50 };
    }
    document.body.classList.toggle('ad-menu', !!mSize);
    this.ads.banner('menuAd', mSize);
    const endOn = this.endShown && this.state === 'ride' && !this.fading;
    let eSize: BannerSize | null = null;
    if (endOn && this.ads.canBanner('endAd')) {
      if (w >= 800 && h >= 720) eSize = { w: 728, h: 90 };
      else if (w >= 340 && h >= 660) eSize = { w: 320, h: 50 };
    }
    document.body.classList.toggle('ad-end', !!eSize);
    this.ads.banner('endAd', eSize);
  }

  private freeCrateLeft() {
    return Math.max(0, FREE_CRATE_GAP - (Date.now() - this.save.freeCrateAt));
  }

  /** Gratis-Kiste per Belohnungs-Video (mit Wartezeit, damit es nicht zu oft kommt) */
  private async freeCrate() {
    if (!this.ads.canReward || this.freeCrateLeft() > 0) {
      this.audio.deny();
      return;
    }
    this.audio.click();
    this.ads.clearBanner('menuAd');
    const ok = await this.ads.rewarded();
    this.syncBanners();
    if (!ok) return;
    this.save.freeCrateAt = Date.now();
    this.persist();
    this.menu.openFree(CRATES[0]);
    this.updateFreeCrate();
  }

  private updateFreeCrate() {
    const btn = $('freeCrateBtn') as HTMLButtonElement;
    btn.classList.toggle('hidden', !this.ads.canReward);
    const left = this.freeCrateLeft();
    const label = btn.querySelector('span')!;
    if (left > 0) {
      const sec = Math.ceil(left / 1000);
      label.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      btn.title = 'Next free crate soon';
      btn.disabled = true;
    } else {
      label.textContent = 'Free';
      btn.title = 'Watch an ad for a free crate';
      btn.disabled = false;
    }
    btn.setAttribute('aria-label', btn.title);
  }

  /** Ergebnis verdoppeln per Belohnungs-Video */
  private async doubleRun() {
    if (this.doubled || !this.endShown) return;
    const btn = $('doubleBtn') as HTMLButtonElement;
    btn.disabled = true;
    this.audio.click();
    this.ads.clearBanner('endAd');
    const ok = await this.ads.rewarded();
    this.syncBanners();
    if (!ok) {
      btn.disabled = false;
      btn.classList.toggle('hidden', !this.ads.canReward);
      return;
    }
    const total = this.run.pts + this.run.goalPts;
    this.doubled = true;
    this.save.points += total;
    this.persist();
    this.audio.buy();
    this.ads.happytime();
    btn.classList.add('used');
    btn.querySelector('span')!.textContent = 'Doubled!';
    btn.querySelector('use')?.setAttribute('href', '#i-check');
    this.countUp($('runTotal'), total, total * 2, 0.9);
    this.fillNext();
  }

  /** "Ride again": zwischen zwei Läufen darf eine Video-Pause kommen (das SDK begrenzt die Häufigkeit) */
  private async rideAgain() {
    if (this.fading) return;
    this.audio.click();
    ($('runAgainBtn') as HTMLButtonElement).disabled = true;
    this.ads.clearBanner('endAd');
    // die ersten Läufe ohne Video-Pause: erst einmal ins Spiel finden lassen
    if (this.sessionRuns >= 2 && this.save.runs > 3) await this.ads.midgame();
    ($('runAgainBtn') as HTMLButtonElement).disabled = false;
    this.backToTop(true);
  }

  // ---------------------------------------------------------------- Ausrüstung

  private applyLoadout() {
    const s = this.save;
    this.rider.phys.setBoard(BOARDS[s.board]);
    this.rider.tricks.setSpinStat(BOARDS[s.board].spin);
    const b = skinById(s.eqBoard) as BoardSkin | undefined;
    const o = skinById(s.eqOutfit) as OutfitSkin | undefined;
    const t = skinById(s.eqTrail) as TrailSkin | undefined;
    if (b) this.rider.rig.setBoard(b);
    if (o) this.rider.rig.setOutfit(o);
    if (t) this.trailCols = t.colors;
    this.trail.setColors(this.fireT > 0 ? FIRE_TRAIL : this.trailCols);
  }

  private buyBoard(i: number) {
    const b = BOARDS[i];
    if (i !== this.save.board + 1 || this.save.points < b.price) return false;
    this.save.points -= b.price;
    this.save.board = i;
    this.audio.buy();
    this.applyLoadout();
    this.persist();
    this.menu.refresh();
    return true;
  }

  private equipSkin(s: Skin) {
    if (!this.save.owned.includes(s.id)) return;
    if (s.kind === 'board') this.save.eqBoard = s.id;
    if (s.kind === 'outfit') this.save.eqOutfit = s.id;
    if (s.kind === 'trail') this.save.eqTrail = s.id;
    this.applyLoadout();
    this.persist();
  }

  /** n Kisten bezahlen (10er zahlt 9) und ziehen. Doppelte geben Punkte zurück. free: per Video geschenkt */
  private openCrates(c: Crate, n: number, free = false): CrateResult[] | null {
    const pay = CRATE_MULTI.find((m) => m.n === n)?.pay ?? n;
    const price = free ? 0 : c.price * pay;
    if (this.save.points < price) return null;
    this.save.points -= price;
    const total = Object.values(c.weights).reduce((a, b) => a + b, 0);
    const out: CrateResult[] = [];
    for (let k = 0; k < n; k++) {
      let r = Math.random() * total;
      let rar: Rarity = 'uncommon';
      for (const x of RARITIES) {
        if (c.weights[x.id] <= 0) continue;
        r -= c.weights[x.id];
        if (r <= 0) {
          rar = x.id;
          break;
        }
      }
      const pool = SKINS.filter((s) => s.rarity === rar && !STARTER.includes(s.id));
      const skin = pool[Math.floor(Math.random() * pool.length)];
      const dupe = this.save.owned.includes(skin.id);
      if (dupe) this.save.points += DUPLICATE_REFUND[skin.rarity];
      else this.save.owned.push(skin.id);
      out.push({ skin, dupe });
    }
    this.log({ ev: 'crate', id: c.id, n, free, got: out.map((o) => o.skin.rarity) });
    this.persist();
    return out;
  }

  private persist() {
    save(this.save);
  }

  /** Neue Strecke (neuer Zufall, aktuelle Länge) und Fahrer an den Start */
  private rebuildCourse() {
    this.course = new Course(this.newSeed(), runLength(this.save.runLen));
    this.view.reset(this.course);
    this.placeAtStart();
    let guard = 0;
    while (!this.view.ready(this.rider.pos.z) && guard++ < 80) this.view.update(this.rider.pos.z, 6);
  }

  /** Upgrade "Longer runs": nächste Stufe kaufen, Strecke gleich neu bauen */
  private buyRunLen() {
    const lvl = this.save.runLen;
    const price = RUN_PRICES[lvl];
    if (price === undefined || this.save.points < price || this.state !== 'menu') return false;
    this.save.points -= price;
    this.save.runLen = lvl + 1;
    this.audio.buy();
    this.rebuildCourse();
    this.persist();
    this.menu.refresh();
    return true;
  }

  // ---------------------------------------------------------------- Level, Missionen, Tagesbonus

  /** Belohnung gutschreiben: Punkte sofort, Kisten kommen in die Geschenk-Warteschlange */
  private grant(r: Reward, times = 1) {
    if (r.kind === 'points') this.save.points += r.n * times;
    else for (let i = 0; i < times; i++) this.save.gifts.push(r.id);
  }

  /** Missions-Fortschritt; fertige Missionen zeigen einen Hinweis */
  private mission(k: MissionKind, v = 1) {
    const done = bumpMission(this.save, k, v);
    for (const m of done) {
      this.runMissions.push(m);
      if (!this.endShown) this.hud.missionDone(missionText(m), missionReward(m));
      this.audio.goal();
      this.log({ ev: 'mission', k: m.k, target: m.target });
    }
    if (done.length) this.persist();
  }

  /** Menü ist frei: erst Tagesbonus, dann wartende Geschenk-Kisten */
  private menuIdle() {
    if (this.state !== 'menu' || this.fading || !this.ready || this.menu.busy || this.daily.open) return;
    const d = dailyState(this.save);
    if (d.ready && this.rodeOn === d.today) {
      this.daily.show(d.streak, this.ads.canReward);
      this.syncBanners();
      return;
    }
    const id = this.save.gifts.shift();
    if (!id) return;
    const c = CRATES.find((x) => x.id === id);
    this.persist();
    if (c) this.menu.openFree(c, 'Your gift: ');
  }

  private async claimDaily(double: boolean) {
    const d = dailyState(this.save);
    if (!d.ready) return this.daily.hide();
    if (double) {
      this.ads.clearBanner('menuAd');
      const ok = await this.ads.rewarded();
      if (!ok) {
        this.daily.adFailed(this.ads.canReward);
        this.syncBanners();
        return;
      }
    }
    this.save.dailyDay = d.today;
    this.save.dailyStreak = d.streak;
    const r = DAILY[dailyIndex(d.streak)];
    this.grant(r, double ? 2 : 1);
    this.persist();
    this.audio.buy();
    this.log({ ev: 'daily', streak: d.streak, double });
    this.daily.hide();
    this.menu.refresh();
    this.syncBanners();
    setTimeout(() => this.menuIdle(), 250);
  }

  // ---------------------------------------------------------------- Ablauf

  private placeAtStart() {
    this.rider.phys.setCourse(this.course);
    this.rider.phys.placeAt(0, -12, 0);
    this.rider.phys.frozen = true;
    this.rider.update(0.016, { steer: 0, pop: false, brake: false }, 'menu');
    this.camRig.setCourse(this.course);
    this.trail.clear();
  }

  startRide(hold = false) {
    if (!this.ready || this.state === 'ride') return;
    if (!hold) this.audio.unlock();
    this.introHold = hold;
    this.state = 'ride';
    this.audio.setMusic(false);
    this.menu.show(false);
    this.syncBanners();
    this.hud.show(true);
    document.body.classList.add('riding');
    this.input.enabled = true;
    this.input.reset();
    this.rider.phys.frozen = false;
    this.camRig.snap();
    if (!hold) this.dropIn();
    // neuer Lauf: Statistik und drei Ziele
    this.run = { pts: 0, goalPts: 0, bestTrick: '', bestTrickPts: 0, bestCombo: 0, topSpeed: 0, bails: 0, t: 0, flakes: 0, tricks: 0 };
    this.combo = { pts: 0, n: 0, timer: 0, names: new Map<string, number>() };
    this.hype = 0;
    this.endFire();
    this.finished = false;
    this.finishT = 0;
    this.endShown = false;
    this.doubled = false;
    this.swipeBuf = null;
    this.popReq = false;
    this.goals = new RunGoals(goalTier(this.save.goalsDone), Math.random);
    this.xpAtStart = this.save.xp;
    this.runMissions = [];
    this.goals.onDone = (g) => this.onGoal(g);
    this.hud.setScore(0, false, true);
    this.hud.setProgress(0);
    this.hud.setLive('');
    this.hud.showGoals(this.goals.list);
  }

  /** Drop-in: gleich mit Schwung los */
  private dropIn() {
    const ph = this.rider.phys;
    ph.push(ph.cruise * 0.8);
    this.audio.whoosh();
    this.funnel?.hit('play');
    this.ads.gameplay(true);
    if (!this.tut.steer && this.save.runs < 2) {
      this.tut.steer = true;
      this.hud.showHint(this.isTouch ? 'Drag anywhere to steer' : '<kbd>←</kbd><kbd>→</kbd> steer &nbsp; in the air: <kbd>←</kbd><kbd>→</kbd> spin <kbd>↑</kbd> flip <kbd>↓</kbd> grab', 5);
    } else if (this.save.runs === 1 || this.save.runs === 2) {
      // Lauf 2 und 3: doppelte XP ankündigen
      this.hud.showHint('2× XP this run!', 3);
    } else if (this.save.todayDay === localDay() && this.save.todayRuns === RUN_GOAL - 1) {
      this.hud.showHint(`Finish this run for a free <b>${CRATES[0].name}</b>!`, 3.5);
    }
  }

  setPaused(on: boolean) {
    if (on === this.paused || (on && (this.state !== 'ride' || this.finished))) return;
    if (on) Hud.fillGoals($('pauseGoals'), this.goals.list);
    this.paused = on;
    $('pause').classList.toggle('hidden', !on);
    this.input.enabled = !on && this.state === 'ride';
    this.input.reset();
    this.audio.click();
    this.audio.setPaused(on);
    this.ads.gameplay(!on);
    if (on) ($('resumeBtn') as HTMLButtonElement).focus({ preventScroll: true });
  }

  backToTop(again = false) {
    if (this.state !== 'ride' || this.fading) return;
    this.fading = true;
    if (!this.finished) this.bankCombo();
    this.ads.gameplay(false);
    this.audio.whoosh();
    $('fade').classList.add('on');
    this.input.enabled = false;
    this.endShown = false;
    this.syncBanners();
    setTimeout(() => {
      // jeder Lauf mit neuer Licht-Stimmung
      this.applyPalette((this.palette + 1 + Math.floor(Math.random() * (PALETTES.length - 1))) % PALETTES.length);
      this.rebuildCourse();
      refillMissions(this.save);
      this.persist();
      this.state = 'menu';
      this.endFire();
      this.finished = false;
      $('runEnd').classList.add('hidden');
      this.hud.show(false);
      document.body.classList.remove('riding');
      this.camRig.snap();
      $('fade').classList.remove('on');
      this.fading = false;
      // "Ride again": gleich los, sonst ins Menü
      if (again) this.startRide();
      else {
        this.menu.show(true);
        this.syncBanners();
      }
    }, 380);
  }

  private wireRider() {
    const ph = this.rider.phys;
    ph.treeQuery = (x, z) => this.view.treesNear(x, z, this.treeBuf);
    ph.onLaunch = (l) => this.onLaunch(l);
    ph.onLand = (l) => this.onLand(l);
    ph.onOllie = () => {
      this.audio.pop();
      this.spray.emit(ph.pos, new THREE.Vector3(0, 1.5, 0), 3, 8, 0.8);
    };
    ph.onGrindStart = (r) => {
      this.log({ ev: 'grind', name: r.name });
      this.rider.onGrind(r.name);
      this.grindPts = 0;
      this.audio.grindStart();
      this.combo.timer = COMBO_T;
    };
    ph.onGrindEnd = () => {
      const r = this.rider.phys;
      const name = this.rider.phys.rail?.name ?? this.lastRailName;
      const pts = grindPts(r.grindT);
      this.goals.grind(r.grindT);
      this.hud.refreshGoals(this.goals.list);
      if (this.state === 'ride' && !this.finished) this.mission('grinds');
      this.addTrick(name, pts, { small: true });
    };
    ph.onSlam = () => {
      this.audio.bonk();
      this.doBail('Slammed');
    };
    ph.onBonk = () => {
      this.log({ ev: 'bonk' });
      this.audio.bonk();
      if (ph.speed > 7 && ph.bailT <= 0) {
        this.doBail('Tree!');
        return;
      }
      this.camRig.shake = 0.6;
      this.rider.rig.wobble = 0.6;
    };
  }
  private treeBuf: { x: number; z: number; r: number }[] = [];
  private stuckT = 0;

  /** Fahrer an eine freie Stelle etwas weiter unten setzen. */
  private unstick() {
    const ph = this.rider.phys, c = this.course;
    const z = ph.pos.z + 12;
    const u0 = Math.max(-HALF_W + 4, Math.min(HALF_W - 4, ph.pos.x - c.cx(z)));
    let best = u0;
    for (let i = 0; i < 40; i++) {
      const u = u0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 2;
      if (Math.abs(u) > HALF_W - 4) continue;
      const x = c.cx(z) + u;
      if (Math.abs(c.ground(x, z) - c.groundBase(x, z)) < 0.05 && Math.abs(c.ground(x, z + 6) - c.groundBase(x, z + 6)) < 0.05) {
        best = u;
        break;
      }
    }
    const x = c.cx(z) + best;
    ph.placeAt(x, z, Math.atan2(c.cx(z + 6) - c.cx(z), 6));
    ph.push(ph.cruise * 0.7);
    this.log({ ev: 'unstick' });
  }
  private lastRailName = '50-50';

  private log(e: Record<string, unknown>) {
    const w = window as unknown as { __events?: Record<string, unknown>[]; __where?: () => unknown };
    w.__events?.push({ t: +this.t.toFixed(2), z: +this.rider.pos.z.toFixed(1), at: w.__where?.(), ...e });
  }

  // ---------------------------------------------------------------- Wischen und Tricks

  private handleSwipe(s: Swipe) {
    const ph = this.rider.phys, tr = this.rider.tricks;
    if (ph.bailT > 0) return;
    if (ph.mode === 'air' && tr.plan) {
      const got = tr.input(s);
      if (!got) return;
      this.audio.swish(s, tr.moves);
      this.hud.setLive(tr.liveName());
      if (s !== 'down') this.camRig.punch = Math.max(this.camRig.punch, 0.35);
      if (!this.save.swiped) {
        this.save.swiped = 1;
        this.persist();
      }
      if (this.tutSlow) this.tutStep(s);
      return;
    }
    if (ph.mode === 'grind') {
      if (s === 'up') this.popReq = true;
      return;
    }
    // auf der Schanze: merken und beim Absprung ausführen
    if (ph.tag?.kind === 'ramp') {
      this.swipeBuf = { s, t: this.t };
      return;
    }
    if (s === 'up') this.popReq = true;
  }

  private onLaunch(l: Launch) {
    this.log({ ev: 'launch', kind: l.kind, T: +l.T.toFixed(2), big: l.big, speed: +this.rider.phys.speed.toFixed(1) });
    if (this.rider.phys.rail) this.lastRailName = this.rider.phys.rail.name;
    this.rider.onLaunched(Math.random);
    this.rider.tricks.start(l, Math.random);
    this.lastSize = l.size;
    this.input.air = true;
    // auf der Schanze gewischt: gilt jetzt
    if (this.swipeBuf && this.t - this.swipeBuf.t < 0.5) this.handleSwipe(this.swipeBuf.s);
    this.swipeBuf = null;
    if (this.state === 'ride' && !this.finished) {
      this.goals.launch(l.kind);
      if (l.kind === 'pipe') {
        this.hud.refreshGoals(this.goals.list);
        this.save.pipeAirs++;
        this.mission('pipeAirs');
      }
    }
    this.audio.launch(l.big || l.T > 1.4);
    if (l.T > 1.7) this.slow = 1;
    // Luft-Tutorial: beim ersten großen Sprung (und den nächsten, bis alles gezeigt ist)
    if ((this.save.tutAir & 7) !== 7 && l.T > 0.9 && l.kind !== 'ollie' && this.state === 'ride' && !this.finished) this.tutStart();
  }

  /** nächster offener Tutorial-Schritt (1 Spin, 2 Flip, 4 Grab) oder 0 */
  private tutNext() {
    for (const k of [1, 2, 4]) if (!(this.save.tutAir & k)) return k;
    return 0;
  }

  private tutStart() {
    this.tutSlow = true;
    this.tutHold = 0;
    this.hud.hideHint();
    this.tutShow();
    $('tutAir').classList.add('on');
  }

  private tutShow() {
    const k = this.tutNext();
    for (const li of Array.from($('tutAir').querySelectorAll<HTMLElement>('li'))) {
      const b = Number(li.dataset.k);
      li.classList.toggle('done', !!(this.save.tutAir & b));
      li.classList.toggle('now', b === k);
    }
    const t = this.isTouch;
    const say: Record<number, string> = {
      1: t ? 'Swipe <b>left or right</b> to spin' : 'Press <kbd>←</kbd> or <kbd>→</kbd> to spin',
      2: t ? 'Swipe <b>up</b> to flip' : 'Press <kbd>↑</kbd> to flip',
      4: t ? 'Swipe <b>down</b> to grab' : 'Press <kbd>↓</kbd> to grab',
      0: 'Land it!',
    };
    $('tutSay').innerHTML = say[k];
    $('tutAir').classList.toggle('fin', k === 0);
  }

  /** Wischer im Tutorial: passt er zum Schritt, ist der Schritt erledigt */
  private tutStep(s: Swipe) {
    const k = this.tutNext();
    const ok = (k === 1 && (s === 'left' || s === 'right')) || (k === 2 && s === 'up') || (k === 4 && s === 'down');
    if (!ok) return;
    this.save.tutAir |= k;
    this.persist();
    this.audio.perfect();
    this.tutHold = 0.55;
    this.tutShow();
    if (!this.tutNext()) this.tutEnd(1.1);
  }

  /** Tutorial-Zeitlupe beenden; Hinweis nach delay Sekunden ausblenden */
  private tutEnd(delay = 0) {
    this.tutSlow = false;
    this.tutHold = 0;
    const el = $('tutAir');
    if (delay > 0) setTimeout(() => !this.tutSlow && el.classList.remove('on'), delay * 1000);
    else el.classList.remove('on');
  }

  private onLand(l: Landing) {
    const tr = this.rider.tricks;
    const res = tr.plan ? tr.finish(l.impact, l.onLandingZone) : null;
    this.input.air = false;
    this.input.landed();
    this.hud.setLive('');
    if (this.tutSlow) this.tutEnd();
    else if ($('tutAir').classList.contains('fin')) this.tutEnd(0.4);
    // Board quer oder Salto nicht fertig: Sturz (quer nur, wenn man selbst gedreht hat)
    const le = this.rider.landingError();
    const err = Math.max(le.tilt, tr.usedSpin ? le.yaw : 0);
    if (res && !res.bail && err > 0.95) {
      res.bail = true;
      res.bailReason = 'Under-rotated';
      res.points = 0;
    }
    this.log({ ev: 'land', impact: +l.impact.toFixed(1), zone: l.onLandingZone, trick: res?.name, pts: res?.points, bail: res?.bail ? res.bailReason : undefined, sketchy: res?.sketchy, perfect: res?.perfect, err: +err.toFixed(2) });
    if (res?.bail) {
      this.doBail(res.bailReason);
      return;
    }
    this.rider.onLanded(this.rider.isSwitchLanding());
    const strength = Math.min(1, l.impact / 14);
    this.audio.land(strength);
    const p = this.rider.pos;
    const ph = this.rider.phys;
    this.spray.emit(p, new THREE.Vector3(ph.vel.x * 0.25, 2 + strength * 3, ph.vel.z * 0.25), 4 + strength * 4, 10 + Math.round(strength * 26), 1 + strength * 0.6);
    if (l.impact > 9) this.camRig.shake = Math.min(1.2, l.impact / 14);
    this.camRig.land(strength);
    this.slow = 0;
    if (!res) return;
    if (this.state === 'ride' && !this.finished) {
      this.goals.land({ degrees: res.degrees, air: tr.t, kind: res.name, xxl: this.lastSize === 'XXL', perfect: res.perfect && !res.sketchy });
      if (res.perfect && !res.sketchy) this.hud.refreshGoals(this.goals.list);
      if (res.degrees >= 720) this.mission('spins');
      if (res.flips > 0) this.mission('flips');
      if (res.perfect && !res.sketchy) this.mission('perfect');
    }
    if (res.sketchy) {
      this.rider.rig.wobble = l.impact > IMPACT_HARD ? 1.2 : 0.9;
      ph.vel.multiplyScalar(l.impact > IMPACT_HARD ? 0.82 : 0.9);
      this.audio.bail();
      if (res.points > 0) this.addTrick(res.name, res.points, { sketchy: true });
      return;
    }
    if (res.small) return;
    const trick = res.degrees > 0 || res.flips > 0 || res.grabbed;
    this.addTrick(res.name, res.points, { perfect: res.perfect, big: res.degrees >= 720 || res.flips >= 2 || tr.launch?.big === true, small: !trick });
    // saubere Landung: Schub nach vorn, Blitz, Konfetti-Schnee
    if (res.perfect) {
      if (this.fireT <= 0) this.addHype(trick ? 0.06 : 0.02);
      ph.boost(trick ? 6 : 3, trick ? 1.6 : 0.9);
      this.audio.perfect();
      if (trick) this.audio.boost();
      this.camRig.punch = 1;
      this.flash = trick ? 1 : 0.5;
      this.spray.emit(p, new THREE.Vector3(ph.vel.x * 0.15, 4, ph.vel.z * 0.15), 6, trick ? 26 : 10, 0.8, 0x7cc4ff, 0.8);
      if (res.points > 600) this.rider.rig.celebrate = 0.55;
    }
  }

  private addTrick(name: string, pts: number, o: { perfect?: boolean; big?: boolean; sketchy?: boolean; small?: boolean } = {}) {
    // Wiederholung in derselben Combo: halbe, dann viertel Punkte
    const key = name.replace(/^Sketchy /, '');
    const rep = this.combo.names.get(key) ?? 0;
    this.combo.names.set(key, rep + 1);
    const repeat = rep > 0;
    const fire = this.fireT > 0;
    pts = Math.round((pts * REPEAT[Math.min(rep, REPEAT.length - 1)] * (fire ? FIRE_MULT : 1)) / 10) * 10;
    this.combo.pts += pts;
    // Multiplikator nur für neue, saubere Tricks
    if (!o.sketchy && !repeat) this.combo.n = Math.min(COMBO_MAX, this.combo.n + 1);
    else this.combo.n = Math.max(1, this.combo.n);
    this.combo.timer = COMBO_T;
    this.save.totalTricks++;
    this.run.tricks++;
    if (pts > this.run.bestTrickPts) {
      this.run.bestTrickPts = pts;
      this.run.bestTrick = o.sketchy ? 'Sketchy ' + name : name;
    }
    const mult = this.comboMult();
    this.goals.mult(mult);
    this.audio.trick(this.combo.n);
    if (mult >= 2) this.audio.kick(mult);
    this.hud.trick(o.sketchy ? 'Sketchy ' + name : name, `+${fmt(pts)}`, { perfect: o.perfect, big: o.big, sketchy: o.sketchy, small: o.small, mult, repeat, fire });
    // Tipp nach dem ersten Trick: auch auf flachem Schnee springen
    if (!this.tut.ollie && this.save.runs < 3 && this.run.tricks === 2) {
      this.tut.ollie = true;
      this.hud.showHint(this.isTouch ? 'Swipe up to jump anywhere. Land different tricks back to back for a big combo!' : '<kbd>↑</kbd> jumps anywhere. Land different tricks back to back for a big combo!', 4.5);
    }
    // volle Combo: sofort sichern und feiern
    if (this.combo.n >= COMBO_MAX) this.bankCombo(true);
  }

  private addHype(v: number) {
    if (this.state !== 'ride' || this.finished) return;
    this.hype = Math.min(1, this.hype + v);
    if (this.hype >= 1) this.startFire();
  }

  /** ON FIRE: ein paar Sekunden doppelte Punkte, Flammen-Spur, alles glüht */
  private startFire() {
    this.hype = 0;
    this.fireT = FIRE_T;
    document.body.classList.add('on-fire');
    this.trail.setColors(FIRE_TRAIL);
    this.hud.fire(true);
    this.audio.fire();
    this.camRig.punch = 1;
    this.flash = 1;
    this.log({ ev: 'fire' });
    this.mission('fire');
  }

  private endFire() {
    if (this.fireT <= 0 && !document.body.classList.contains('on-fire')) return;
    this.fireT = 0;
    document.body.classList.remove('on-fire');
    this.trail.setColors(this.trailCols);
    this.hud.fire(false);
  }

  /** Combo-Multiplikator: ×1, ×1.3, ×1.6 … bis ×3 */
  comboMult(n = this.combo.n) {
    return Math.round(Math.max(1, Math.min(MULT_MAX, 1 + (n - 1) * MULT_STEP)) * 10) / 10;
  }

  private doBail(reason: string) {
    this.rider.bail();
    this.input.air = false;
    this.input.landed();
    this.hud.setLive('');
    if (!this.finished) {
      this.goals.bail();
      this.run.bails++;
    }
    const lost = this.combo.pts * this.comboMult();
    this.hud.bail(reason, lost);
    this.combo.pts = 0;
    this.combo.n = 0;
    this.combo.names.clear();
    if (this.fireT > 0) this.endFire();
    this.hype *= 0.5;
    this.audio.bail();
    this.camRig.shake = 1;
    const ph = this.rider.phys;
    this.spray.emit(ph.pos, new THREE.Vector3(ph.vel.x * 0.3, 3, ph.vel.z * 0.3), 5, 30, 1.4);
    this.log({ ev: 'bail', reason });
  }

  private bankCombo(max = false) {
    if (this.combo.pts <= 0) return;
    const gain = Math.round(this.combo.pts * this.comboMult());
    if (max) this.hud.maxCombo(gain);
    this.log({ ev: 'bank', gain, n: this.combo.n });
    this.save.points += gain;
    this.save.best = Math.max(this.save.best, gain);
    this.run.pts += gain;
    this.run.bestCombo = Math.max(this.run.bestCombo, gain);
    this.goals.bank(gain, this.run.pts);
    if (this.state === 'ride') this.mission('combo', gain);
    this.combo.pts = 0;
    this.combo.n = 0;
    this.combo.names.clear();
    this.hud.bank(gain);
    if (this.fireT <= 0 && !this.finished) this.addHype(gain / HYPE_FILL);
    this.hud.setScore(this.run.pts + this.run.goalPts);
    this.audio.bank(gain);
    this.persist();
    if (!this.tut.crate && this.save.points >= CRATES[0].price && this.save.tutorial < 3) {
      this.tut.crate = true;
      this.save.tutorial = 3;
      this.hud.showHint('Enough points for a crate! Open one after this run.', 4);
    }
  }

  // ---------------------------------------------------------------- Bild

  frame(dtRaw: number) {
    const dtReal = this.paused || this.introHold ? 0 : Math.min(dtRaw, 0.05);
    const ph = this.rider.phys;
    // Zeitlupe am höchsten Punkt großer Sprünge; im Tutorial fast Stillstand, bis gewischt wird
    let target = 1;
    if (ph.mode === 'air') {
      const p = ph.airT / Math.max(0.1, ph.airTotal);
      if (this.tutSlow && p > 0.12) {
        // warten auf den Wischer fast im Stillstand, nach einem Schritt kurz zuschauen
        if (this.tutHold > 0) {
          this.tutHold -= dtReal;
          target = 0.4;
        } else target = 0.05;
        // zu knapp vor dem Boden: weiter beim nächsten Sprung
        if (this.rider.tricks.left < 0.5) this.tutEnd();
      } else if (this.slow > 0 && p > 0.3 && p < 0.6) target = 0.6;
    }
    this.timeScale += (target - this.timeScale) * Math.min(1, dtReal * 10);
    const dt = dtReal * this.timeScale;
    this.t += dt;

    // Eingabe: Wischer zuerst (Tricks, Ollie), dann Lenken
    if (this.state === 'ride' && !this.finished && !this.paused) {
      this.input.air = ph.mode === 'air';
      for (const s of this.input.takeSwipes()) this.handleSwipe(s);
      this.rider.tricks.holdGrab(this.input.grabHeld);
    }
    let steer = this.input.steer;
    if (this.state === 'ride' && !this.finished && Math.abs(steer) < 0.05) steer = this.laneAssist();
    const inp = this.finished ? { steer: 0, pop: false, brake: true } : { steer, pop: this.popReq, brake: false };
    this.popReq = false;
    this.rider.update(dt, inp, this.state === 'ride' ? 'ride' : 'menu');
    const pos = this.rider.pos;
    this.view.update(pos.z, 2, dtReal);

    if (this.state === 'ride') this.rideFrame(dt, dtReal);
    else {
      this.menuTick -= dtReal;
      if (this.menuTick <= 0 && this.ready) {
        this.menuTick = 0.5;
        this.updateFreeCrate();
      }
    }

    // Kamera, Licht, Himmel
    const fall = Math.atan2(this.course.cx(pos.z + 10) - this.course.cx(pos.z), 10);
    const pipeTag = ph.tag?.kind === 'pipe' || ph.tag?.kind === 'coping' || (ph.mode === 'air' && this.rider.tricks.plan?.kind === 'pipe');
    this.camRig.update({ pos, vel: ph.vel, mode: ph.mode, speed: ph.speed, fallYaw: fall, hub: this.state === 'menu', dt: dtReal, pipe: !!pipeTag, turn: ph.mode === 'ground' ? ph.turnRate * ph.speed : 0, airTotal: ph.airTotal });
    this.sun.target.position.copy(pos);
    this.sun.position.copy(pos).addScaledVector(SUN_DIR, 70);
    this.sky.update(dtReal, this.camRig.cam.position);
    this.spray.update(dt, pos);
    this.trail.update(pos);
    this.streaks.update(dtReal, this.state === 'ride' ? ph.speed + (ph.boosting ? 8 : 0) : 0);
    this.hud.update(dtReal);
    this.flash = Math.max(0, this.flash - dtReal * 3);
    const blurK = this.state === 'ride' ? Math.max(0, Math.min(1, (ph.speed - 15) / 14)) * 0.85 + (1 - this.timeScale) * 0.4 + (ph.boosting ? 0.3 : 0) : 0;
    if (!(window as unknown as { __noRender?: boolean }).__noRender) this.blur.render(this.scene, this.camRig.cam, blurK, this.flash * 0.25);
    this.trackFps(dtRaw);
  }

  /**
   * Spurhilfe ohne Finger/Taste: der Fahrer folgt sanft der Piste und hält Abstand zum Waldrand.
   * Sobald man selbst lenkt, ist sie aus.
   */
  private laneAssist() {
    const ph = this.rider.phys;
    if (ph.mode !== 'ground' || ph.bailT > 0 || ph.speed < 4) return 0;
    const kind = ph.tag?.kind;
    if (kind === 'pipe' || kind === 'coping' || kind === 'ramp') return 0;
    const c = this.course;
    const z = ph.pos.z, u = ph.pos.x - c.cx(z);
    const lim = HALF_W - 12;
    const wantU = Math.max(-lim, Math.min(lim, u));
    const look = 24;
    const want = Math.atan2(c.cx(z + look) + wantU - ph.pos.x, look);
    let d = want - Math.atan2(ph.vel.x, ph.vel.z);
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const st = Math.max(-0.6, Math.min(0.6, -d * 2.2));
    return Math.abs(st) < 0.06 ? 0 : st;
  }

  private rideFrame(dt: number, dtReal: number) {
    if (!this.finished) this.funnel?.tick(dtReal);
    const ph = this.rider.phys;
    const pos = ph.pos;
    // Spur und Spray
    const grounded = ph.mode === 'ground';
    this.trail.add(pos, this.rider.side, grounded);
    if (grounded) {
      const carve = Math.abs(ph.turnRate) * ph.speed;
      const rate = Math.max(0, carve - 8) * 0.9;
      const n = Math.floor(rate * dt + Math.random());
      if (n > 0 && ph.speed > 5) {
        const side = Math.sign(ph.turnRate) || 1;
        const v = new THREE.Vector3().copy(this.rider.side).multiplyScalar(side * 3.5).addScaledVector(ph.vel, 0.25);
        v.y += 1.8;
        const at = pos.clone().addScaledVector(this.rider.side, -side * 0.25);
        this.spray.emit(at, v, 2.4, Math.min(n, 4), 0.9);
      }
    } else if (ph.mode === 'grind') {
      if (Math.random() < 0.5) this.spray.emit(pos, new THREE.Vector3(0, 1.2, 0).addScaledVector(ph.vel, -0.1), 2.5, 1, 0.5, 0xbfe6ff, 0.4);
    }

    // Schneeflocken einsammeln
    this.flakeT += dtReal;
    if (!this.finished) this.collectFlakes();

    // Lauf: Zeit, Tempo, Fortschritt, Ziellinie
    if (!this.finished) {
      this.run.t += dtReal;
      const kmh = ph.speed * 3.6;
      if (ph.mode !== 'air' && kmh > this.run.topSpeed) {
        this.run.topSpeed = kmh;
        this.goals.speed(kmh);
      }
      this.hud.setProgress(pos.z / this.course.finish);
      if (pos.z >= this.course.finish) this.crossFinish();
    } else {
      this.finishT += dtReal;
      if (this.finishT > 1.3 && !this.endShown && !this.fading) this.showRunEnd();
    }

    // Sicherheitsnetz: wer irgendwo festhängt, wird ein Stück weiter unten wieder abgesetzt
    if (grounded && ph.speed < 1.2 && !this.finished && ph.bailT <= 0) this.stuckT += dtReal;
    else this.stuckT = 0;
    if (this.stuckT > 2) {
      this.stuckT = 0;
      this.unstick();
    }

    // Combo-Zeit läuft nur am Boden ab
    if (this.combo.pts > 0) {
      if (grounded) this.combo.timer -= dtReal;
      if (this.combo.timer <= 0) this.bankCombo();
    }
    // ON FIRE läuft ab; Funken am Board
    if (this.fireT > 0) {
      this.fireT -= dtReal;
      if (this.fireT <= 0) this.endFire();
      else if (Math.random() < 0.7) {
        const fp = this.rider.pos;
        this.spray.emit(fp, new THREE.Vector3(ph.vel.x * 0.1, 1.6, ph.vel.z * 0.1), 0.6, 2, 0.55, Math.random() < 0.5 ? 0xff8a1f : 0xffd21f, 0.45);
      }
    }
    this.hud.setHype(this.fireT > 0 ? this.fireT / FIRE_T : this.hype, this.fireT > 0);
    const grindLive = ph.mode === 'grind' ? grindPts(ph.grindT) : 0;
    this.hud.setCombo(this.combo.pts + grindLive, this.comboMult(this.combo.n + (grindLive ? 1 : 0)), this.combo.timer / COMBO_T);
    this.hud.setSpeed(ph.speed, ph.boosting);
    if (ph.mode === 'air') this.hud.setLive(this.rider.tricks.liveName());
    this.audio.ride(ph.speed, ph.turnRate, grounded, ph.mode === 'grind', 1 - this.timeScale);

    // Hinweis in der ersten Halfpipe
    if (!this.tut.pipe && ph.tag?.kind === 'pipe' && (ph.tag.pf ?? 0) > 0.5 && this.save.pipeAirs < 3) {
      this.tut.pipe = true;
      this.hud.showHint(this.isTouch ? 'Halfpipe! Steer up a wall to fly out.' : 'Halfpipe! Steer up a wall with <kbd>←</kbd> <kbd>→</kbd> to fly out.', 4);
    }
  }

  private collectFlakes() {
    const ph = this.rider.phys, p = ph.pos;
    const cx = p.x, cy = p.y + 0.9, cz = p.z;
    for (const sec of this.course.sections) {
      if (sec.s0 > cz + 3) break;
      if (sec.reach < cz - 3) continue;
      for (const f of sec.flakes) {
        if (f.got || Math.abs(f.z - cz) > 2.4) continue;
        const dx = f.x - cx, dy = f.y - cy, dz = f.z - cz;
        if (dx * dx + dy * dy * 0.6 + dz * dz > 2.2 * 2.2) continue;
        f.got = true;
        this.flakeChain = this.flakeT < 1.3 ? this.flakeChain + 1 : 0;
        this.flakeT = 0;
        this.run.flakes++;
        const v = Math.round((5 + Math.min(10, this.flakeChain)) * (this.fireT > 0 ? FIRE_MULT : 1));
        this.run.pts += v;
        this.save.points += v;
        this.hud.setScore(this.run.pts + this.run.goalPts);
        this.audio.flake(this.flakeChain);
        this.spray.emit(new THREE.Vector3(f.x, f.y, f.z), new THREE.Vector3(ph.vel.x * 0.4, 1.5, ph.vel.z * 0.4), 2.2, 7, 0.55, 0x7cc4ff, 0.5);
        this.goals.flake();
        this.mission('flakes');
        this.hud.refreshGoals(this.goals.list);
      }
    }
  }

  private onGoal(g: Goal) {
    this.save.points += g.reward;
    this.save.goalsDone++;
    this.run.goalPts += g.reward;
    this.mission('goals');
    this.hud.goalDone(g);
    this.hud.setScore(this.run.pts + this.run.goalPts, true);
    this.audio.goal();
    this.log({ ev: 'goal', kind: g.kind, reward: g.reward });
    this.persist();
  }

  /** Über die Ziellinie: Combo sichern, abbremsen, kurz danach die Auswertung. */
  private crossFinish() {
    this.finished = true;
    this.finishT = 0;
    this.bankCombo();
    this.endFire();
    this.goals.finish();
    this.save.runs++;
    for (const n of [1, 3, 10]) if (this.save.runs >= n) this.funnel?.hit('run' + n);
    this.rodeOn = localDay();
    this.mission('runs');
    this.mission('runScore', this.run.pts + this.run.goalPts);
    this.input.enabled = false;
    this.input.reset();
    this.hud.hideHint();
    this.hud.setLive('');
    this.audio.finish();
    this.hud.trick('Finish!', '', { big: true });
    this.tutEnd();
    this.camRig.punch = 0.8;
    this.ads.gameplay(false);
    const ph = this.rider.phys;
    for (let i = 0; i < 3; i++) this.spray.emit(ph.pos.clone().add(new THREE.Vector3((i - 1) * 2, 1.5, 4)), new THREE.Vector3(0, 5, ph.vel.z * 0.3), 6, 24, 0.9, [0xffd21f, 0xff2e88, 0x21d4fd][i], 1.1);
    this.log({ ev: 'finish', t: +this.run.t.toFixed(1), pts: this.run.pts, goals: this.goals.list.filter((g) => g.done).length });
    this.persist();
  }

  private showRunEnd() {
    this.endShown = true;
    const r = this.run;
    const total = r.pts + r.goalPts;
    const prevBest = this.save.bestRun;
    const best = total > prevBest && this.save.runs > 1;
    this.save.bestRun = Math.max(prevBest, total);
    // XP und Level-Belohnungen
    const goalsDone = this.goals.list.filter((g) => g.done).length;
    // Lauf 2 und 3 geben doppelte XP: schneller zum nächsten Level, Grund für noch eine Abfahrt
    const xpBoost = this.save.runs === 2 || this.save.runs === 3;
    const gain = runXp(total, goalsDone) * (xpBoost ? 2 : 1);
    const before = levelOf(this.xpAtStart);
    this.save.xp += gain;
    const after = levelOf(this.save.xp);
    const ups: { level: number; reward: Reward }[] = [];
    for (let L = before.level + 1; L <= after.level; L++) {
      const rw = levelReward(L);
      this.grant(rw);
      ups.push({ level: L, reward: rw });
    }
    // Tagesziel: 5 Abfahrten am Tag = Gratis-Kiste (Grund für noch ein paar Läufe und fürs Wiederkommen)
    const today = localDay();
    if (this.save.todayDay !== today) {
      this.save.todayDay = today;
      this.save.todayRuns = 0;
    }
    const runsToday = ++this.save.todayRuns;
    const todayGift = runsToday === RUN_GOAL;
    if (todayGift) this.grant({ kind: 'crate', id: CRATES[0].id, name: CRATES[0].name });
    this.persist();
    this.showXp(before, after, this.save.xp - this.xpAtStart, ups, xpBoost);
    if (runsToday <= RUN_GOAL) {
      const li = document.createElement('li');
      li.className = todayGift ? 'today got' : 'today';
      li.innerHTML = todayGift
        ? `<b>${RUN_GOAL} runs today!</b><span>Free crate in the menu</span>`
        : `<b>Today ${runsToday}/${RUN_GOAL}</b><span>${RUN_GOAL - runsToday} more run${RUN_GOAL - runsToday > 1 ? 's' : ''}: free crate</span>`;
      $('runUps').appendChild(li);
      if (todayGift) {
        this.audio.goal();
        this.log({ ev: 'todayGoal' });
      }
    }
    this.showMissions();
    // knapp verpasst: eigener Rekord und der nächste Platz heute
    const near = $('runNear');
    near.innerHTML = '';
    if (!best && prevBest > 0 && total < prevBest && total > 0) this.nearLine(`<b>${fmt(prevBest - total)}</b> short of your best`);
    // Ziel für den nächsten Lauf: immer eine konkrete Zahl, die knapp über dem Erreichten liegt
    const goal = this.save.bestRun > total ? this.save.bestRun : Math.ceil((total * 1.15 + 1) / 500) * 500;
    const boostNext = this.save.runs === 1 || this.save.runs === 2;
    this.goalLine(`Next run: beat <b>${fmt(goal)}</b>${boostNext ? ' · <b>2× XP</b>' : ''}`);
    // einmal pro Sitzung: morgen wartet der nächste Tagesbonus
    if (++this.sessionRuns === 3) {
      if (this.save.dailyDay === localDay()) {
        const next = DAILY[dailyIndex(this.save.dailyStreak + 1)];
        this.goalLine(`Tomorrow: <b>Day ${this.save.dailyStreak + 1}</b> bonus · ${rewardText(next)}`);
      } else this.goalLine('<b>Daily bonus</b> waiting in the menu');
    }
    this.lb.submit(total, r.t).then(async () => {
      this.lbPanel.refresh();
      const v = await this.lb.view('day');
      if (!this.endShown || !v.online) return;
      const above = v.rows.filter((x) => !x.me && x.score > total);
      if (above.length === 0 && v.rows.length > 0) this.nearLine('<b>#1</b> today!');
      else if (above.length < 10) this.nearLine(`<b>${fmt(above[above.length - 1].score - total)}</b> short of <b>#${above.length}</b> today`);
      else if (above[9].score - total <= Math.max(1500, total * 0.25)) this.nearLine(`<b>${fmt(above[9].score - total)}</b> short of the top 10 today`);
      // weit weg von den Top 10: lieber den eigenen Platz zeigen als einen entmutigenden Abstand
      else if (v.me) this.nearLine(`You're <b>#${v.me.rank}</b> today. Ride again to climb!`);
    });
    $('runTitle').textContent = best ? 'New best!' : 'Finish!';
    $('runTitle').classList.toggle('best', best);
    this.hud.show(false);
    const tr = $('runTrick');
    tr.textContent = '';
    if (r.bestTrick) {
      tr.append('Best trick ');
      const b = document.createElement('b');
      b.textContent = r.bestTrick;
      tr.append(b);
    }
    Hud.fillGoals($('runGoals'), this.goals.list);
    const dbl = $('doubleBtn') as HTMLButtonElement;
    dbl.classList.toggle('hidden', !this.ads.canReward || total <= 0);
    dbl.classList.remove('used');
    dbl.disabled = false;
    dbl.querySelector('span')!.textContent = 'Double it';
    dbl.querySelector('use')?.setAttribute('href', '#i-play');
    $('doubleAmt').textContent = fmt(total * 2);
    ($('runAgainBtn') as HTMLButtonElement).disabled = false;
    $('runEnd').classList.remove('hidden');
    this.countUp($('runTotal'), 0, total, Math.min(1.4, 0.5 + total / 20000));
    this.fillNext();
    if (best) this.ads.happytime();
    this.syncBanners();
    ($('runAgainBtn') as HTMLButtonElement).focus({ preventScroll: true });
  }

  private goalLine(html: string) {
    const el = document.createElement('span');
    el.className = 'goal';
    el.innerHTML = html;
    $('runNear').appendChild(el);
  }

  private nearLine(html: string) {
    const el = document.createElement('span');
    el.innerHTML = html;
    $('runNear').appendChild(el);
  }

  /** XP-Leiste auf dem Ergebnis-Bildschirm, mit Level-Aufstieg und Belohnung */
  private showXp(before: { level: number; into: number; need: number }, after: { level: number; into: number; need: number }, gain: number, ups: { level: number; reward: Reward }[], boost = false) {
    const el = $('runXp');
    const lvl = el.querySelector('.x-lvl') as HTMLElement;
    const fill = el.querySelector('.x-bar em') as HTMLElement;
    el.querySelector('.x-gain')!.textContent = `+${fmt(gain)} XP${boost ? ' ×2' : ''}`;
    el.classList.toggle('boost', boost);
    el.classList.remove('up');
    lvl.textContent = String(before.level);
    fill.style.transition = 'none';
    fill.style.transform = `scaleX(${before.into / before.need})`;
    const ups$ = $('runUps');
    ups$.innerHTML = '';
    const toEnd = () => {
      fill.style.transition = '';
      fill.style.transform = `scaleX(${after.into / after.need})`;
    };
    setTimeout(() => {
      if (ups.length) {
        fill.style.transition = '';
        fill.style.transform = 'scaleX(1)';
        setTimeout(() => {
          lvl.textContent = String(after.level);
          el.classList.add('up');
          this.audio.goal();
          fill.style.transition = 'none';
          fill.style.transform = 'scaleX(0)';
          void fill.offsetWidth;
          toEnd();
          for (const u of ups) {
            const li = document.createElement('li');
            li.innerHTML = `<b>Level ${u.level}</b><span></span>`;
            li.querySelector('span')!.textContent = rewardText(u.reward) + (u.reward.kind === 'crate' ? ' waiting in the menu' : '');
            ups$.appendChild(li);
          }
        }, 650);
      } else toEnd();
    }, 450);
  }

  /** Missionen, die in diesem Lauf fertig wurden */
  private showMissions() {
    const el = $('runMissions');
    el.innerHTML = '';
    for (const m of this.runMissions) {
      const li = document.createElement('li');
      li.innerHTML = `<b>Mission</b><span></span><em>+${fmt(missionReward(m))}</em>`;
      li.querySelector('span')!.textContent = missionText(m);
      el.appendChild(li);
    }
  }

  /** Fortschritt zur nächsten Kiste bzw. zum nächsten Board */
  private fillNext() {
    const s = this.save;
    const crate = CRATES[0];
    const next = BOARDS[s.board + 1];
    const el = $('runNext');
    let label: string, have: number, need: number;
    if (s.points < crate.price || !next) {
      label = s.points >= crate.price ? `${crate.name} ready to open` : `Next ${crate.name}`;
      have = s.points;
      need = crate.price;
    } else {
      label = s.points >= next.price ? `${next.name} ready to buy` : `${next.name}: ${fmt(next.price - s.points)} to go`;
      have = s.points;
      need = next.price;
    }
    const k = Math.min(1, have / need);
    el.innerHTML = `<span>${label}</span><b>${fmt(Math.min(have, need))} / ${fmt(need)}</b><i><em style="transform:scaleX(${k})"></em></i>`;
    el.classList.toggle('ready', k >= 1);
  }

  private countUp(el: HTMLElement, from: number, to: number, secs: number) {
    const t0 = performance.now();
    let lastTick = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / (secs * 1000));
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (now - lastTick > 55 && k < 1) {
        lastTick = now;
        this.audio.count(k);
      }
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  private trackFps(dt: number) {
    if (this.state !== 'ride') return;
    this.fpsAcc.t += dt;
    this.fpsAcc.n++;
    if (this.fpsAcc.t > 4) {
      const fps = this.fpsAcc.n / this.fpsAcc.t;
      this.fpsAcc = { t: 0, n: 0 };
      if (fps < 42 && this.quality > 0) {
        this.quality--;
        if (this.quality === 1) this.blur.enabled = false;
        if (this.quality === 0) {
          this.renderer.setPixelRatio(1);
          this.sun.shadow.mapSize.set(1024, 1024);
          this.sun.shadow.map?.dispose();
          this.sun.shadow.map = null;
          this.resize();
        }
      }
    }
  }

  private resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    const cam = this.camRig.cam;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.blur.setSize(s.x, s.y);
  }

  private expose() {
    // für automatische Tests
    (window as unknown as { __game: Game }).__game = this;
  }
}

export { CRATES, RARITIES };
