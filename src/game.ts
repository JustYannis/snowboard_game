// Spielablauf: Start oben, endlos fahren, Tricks sammeln, zurück nach oben zu Shop und Kisten.
import * as THREE from 'three';
import { BOARDS, CRATES, CRATE_MULTI, Crate, Skin, SKINS, Rarity, RARITIES, DUPLICATE_REFUND, STARTER, skinById, BoardSkin, OutfitSkin, TrailSkin } from './config';
import { Course, HALF_W, FINISH_S } from './world/course';
import { RunGoals, Goal, goalTier } from './goals';
import { WorldView } from './world/view';
import { buildSky, SUN_DIR, Sky, PALETTES } from './world/sky';
import { Rider } from './rider/rider';
import { Launch, Landing } from './rider/physics';
import { IMPACT_BAIL } from './rider/tricks';
import { CamRig } from './camera';
import { Spray, Trail, Streaks, SpeedBlur } from './fx/fx';
import { Input } from './input';
import { Audio } from './audio';
import { Hud } from './ui/hud';
import { Menu, CrateResult } from './ui/menu';
import { load, save, SaveData } from './save';
import { clearThumbs, setOutfitRenderer } from './rider/boardart';
import { RiderRig } from './rider/rig';

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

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
  menu: Menu;
  save: SaveData;
  state: 'menu' | 'ride' = 'menu';
  ready = false;
  t = 0;
  timeScale = 1;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private palette = 0;
  private combo = { pts: 0, mult: 0, timer: 0 };
  private slow = 0;
  private flash = 0;
  private quality = 2;
  private fpsAcc = { t: 0, n: 0 };
  private isTouch: boolean;
  private tut = { steer: false, ramp: false, hold: false, top: false, pipe: false };
  private fading = false;
  private grindPts = 0;
  paused = false;
  goals = new RunGoals(0, Math.random);
  run = { pts: 0, goalPts: 0, bestTrick: '', bestTrickPts: 0, bestCombo: 0, topSpeed: 0, bails: 0, t: 0, flakes: 0 };
  private flakeChain = 0;
  private flakeT = 0;
  finished = false;
  private finishT = 0;
  private endShown = false;
  private lastSize: string | undefined;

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

    this.course = new Course(this.newSeed());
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

    this.input = new Input($('touch-layer'), $('pad'), $('padKnob'), $('jumpBtn'));
    setOutfitRenderer((o, size) => this.outfitThumb(o, size));
    this.menu = new Menu({
      save: this.save,
      onRide: () => this.startRide(),
      onBuyBoard: (i) => this.buyBoard(i),
      onEquipSkin: (s) => this.equipSkin(s),
      onOpenCrates: (c, n) => this.openCrates(c, n),
      click: () => this.audio.click(),
      deny: () => this.audio.deny(),
      tick: (p) => this.audio.tick(p),
      reveal: (r) => this.audio.reveal(r),
      changed: () => this.persist(),
    });

    this.wireRider();
    this.applyLoadout();
    this.placeAtStart();

    $('pauseBtn').addEventListener('click', () => this.setPaused(true));
    $('resumeBtn').addEventListener('click', () => this.setPaused(false));
    $('liftBtn').addEventListener('click', () => {
      this.audio.click();
      this.setPaused(false);
      this.backToTop();
    });
    $('runAgainBtn').addEventListener('click', () => {
      this.audio.click();
      this.backToTop(true);
    });
    $('runTopBtn').addEventListener('click', () => {
      this.audio.click();
      this.backToTop();
    });
    $('soundBtn').addEventListener('click', () => {
      this.save.muted = !this.save.muted;
      this.audio.setMuted(this.save.muted);
      $('soundBtn').setAttribute('aria-checked', String(!this.save.muted));
      this.persist();
    });
    $('soundBtn').setAttribute('aria-checked', String(!this.save.muted));
    this.audio.muted = this.save.muted;
    // Tab verlassen: beim Fahren automatisch pausieren
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'ride') this.setPaused(true);
    });
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'Escape' || e.key === 'p') && this.state === 'ride' && !this.fading) this.setPaused(!this.paused);
      if ((e.key === 'Enter' || e.key === ' ') && this.state === 'menu' && this.ready && !this.menu.busy && !(e.target instanceof HTMLButtonElement)) {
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

    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.expose();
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
        const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
        cam.position.set(-3.4, 0.75, 1.9);
        cam.lookAt(0, 0.12, 0);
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
    try {
      await Promise.race([
        Promise.all([document.fonts.load("900 40px 'Unbounded'"), document.fonts.load("800 40px 'Unbounded'"), document.fonts.load("600 20px 'Archivo'"), document.fonts.load("700 20px 'Archivo'")]),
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
    this.menu.setReady(true);
    this.menu.show(true);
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
    if (t) this.trail.setColors(t.colors);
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

  /** n Kisten bezahlen (10er zahlt 9) und ziehen. Doppelte geben Punkte zurück. */
  private openCrates(c: Crate, n: number): CrateResult[] | null {
    const pay = CRATE_MULTI.find((m) => m.n === n)?.pay ?? n;
    const price = c.price * pay;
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
    this.log({ ev: 'crate', id: c.id, n, got: out.map((o) => o.skin.rarity) });
    this.persist();
    return out;
  }

  private persist() {
    save(this.save);
  }

  // ---------------------------------------------------------------- Ablauf

  private placeAtStart() {
    this.rider.phys.setCourse(this.course);
    this.rider.phys.placeAt(0, -12, 0);
    this.rider.phys.frozen = true;
    this.rider.update(0.016, { steer: 0, hold: false, brake: false }, 'menu');
    this.camRig.setCourse(this.course);
    this.trail.clear();
  }

  startRide() {
    if (!this.ready || this.state === 'ride') return;
    this.audio.unlock();
    this.state = 'ride';
    this.menu.show(false);
    this.hud.show(true);
    this.hud.setPoints(this.save.points);
    document.body.classList.add('riding');
    this.input.enabled = true;
    this.input.reset();
    this.rider.phys.frozen = false;
    this.rider.phys.push(7);
    this.camRig.snap();
    // neuer Lauf: Statistik und drei Ziele
    this.run = { pts: 0, goalPts: 0, bestTrick: '', bestTrickPts: 0, bestCombo: 0, topSpeed: 0, bails: 0, t: 0, flakes: 0 };
    this.finished = false;
    this.finishT = 0;
    this.endShown = false;
    this.goals = new RunGoals(goalTier(this.save.goalsDone), Math.random);
    this.goals.onDone = (g) => this.onGoal(g);
    this.hud.setGoals(this.goals.list);
    this.hud.setProgress(0);
    if (!this.tut.steer && this.save.tutorial < 3) {
      this.tut.steer = true;
      this.hud.showHint(this.isTouch ? 'Drag your left thumb to steer. Pick any line you like.' : 'Steer with <kbd>A</kbd> <kbd>D</kbd>. Pick any line you like.', 5, true);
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
    if (on) ($('resumeBtn') as HTMLButtonElement).focus({ preventScroll: true });
  }

  backToTop(again = false) {
    if (this.state !== 'ride' || this.fading) return;
    this.fading = true;
    this.bankCombo();
    this.audio.whoosh();
    $('fade').classList.add('on');
    this.input.enabled = false;
    setTimeout(() => {
      this.course = new Course(this.newSeed());
      // jeder Lauf mit neuer Licht-Stimmung
      this.applyPalette((this.palette + 1 + Math.floor(Math.random() * (PALETTES.length - 1))) % PALETTES.length);
      this.view.reset(this.course);
      this.placeAtStart();
      let guard = 0;
      while (!this.view.ready(this.rider.pos.z) && guard++ < 80) this.view.update(this.rider.pos.z, 6);
      this.state = 'menu';
      this.finished = false;
      $('runEnd').classList.add('hidden');
      this.hud.show(false);
      document.body.classList.remove('riding');
      this.camRig.snap();
      $('fade').classList.remove('on');
      this.fading = false;
      // "Drop in again": gleich los, sonst oben ins Menü
      if (again) this.startRide();
      else this.menu.show(true);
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
      this.combo.timer = 3;
    };
    ph.onGrindEnd = () => {
      const r = this.rider.phys;
      const name = this.rider.phys.rail?.name ?? this.lastRailName;
      const pts = Math.round((15 + r.grindT * 40) / 5) * 5;
      this.goals.grind(r.grindT);
      this.hud.refreshGoals(this.goals.list);
      this.addTrick(name, pts, false, false);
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
    ph.push(9);
    this.log({ ev: 'unstick' });
  }
  private lastRailName = '50-50';

  private log(e: Record<string, unknown>) {
    const w = window as unknown as { __events?: Record<string, unknown>[]; __where?: () => unknown };
    w.__events?.push({ t: +this.t.toFixed(2), z: +this.rider.pos.z.toFixed(1), at: w.__where?.(), ...e });
  }

  private onLaunch(l: Launch) {
    this.log({ ev: 'launch', kind: l.kind, T: +l.T.toFixed(2), big: l.big, perfect: l.perfect, charged: +l.charged.toFixed(2), speed: +this.rider.phys.speed.toFixed(1) });
    if (this.rider.phys.rail) this.lastRailName = this.rider.phys.rail.name;
    this.rider.onLaunched(Math.random);
    this.rider.tricks.start(l, Math.random);
    this.lastSize = l.size;
    if (this.state === 'ride' && !this.finished) {
      this.goals.launch(l.kind);
      if (l.kind === 'pipe') {
        this.hud.refreshGoals(this.goals.list);
        this.save.pipeAirs++;
      }
    }
    this.audio.launch(l.big || l.T > 1.4);
    if (l.perfect) {
      this.hud.trick('Perfect pop!', '', 'pop');
      this.camRig.punch = 1;
    }
    if (l.T > 1.5) this.slow = 1;
    if (!this.tut.hold && l.T > 0.9 && this.tut.ramp && this.save.tutorial < 3) {
      this.tut.hold = true;
      this.hud.showHint(this.isTouch ? 'Press again in the air to spin more. Let go before you land!' : 'Hold <kbd class="wide">Space</kbd> in the air to spin more. Let go before you land!', 4.5);
      this.save.tutorial = Math.max(this.save.tutorial, 2);
    }
  }

  private onLand(l: Landing) {
    const res = this.rider.tricks.plan ? this.rider.tricks.finish(l.impact, l.onLandingZone, this.input.hold) : null;
    // Board quer oder Salto nicht fertig: Sturz
    // (quer nur, wenn man selbst gedreht hat; ohne Eingabe landet die Automatik immer gerade)
    const le = this.rider.landingError();
    const err = Math.max(le.tilt, this.rider.tricks.usedHold ? le.yaw : 0);
    if (res && !res.bail && err > 0.95) {
      res.bail = true;
      res.bailReason = 'Under-rotated';
      res.points = 0;
    }
    if (!res && l.impact > IMPACT_BAIL) this.doBail('Too hard');
    this.log({ ev: 'land', impact: +l.impact.toFixed(1), zone: l.onLandingZone, trick: res?.name, pts: res?.points, bail: res?.bail ? res.bailReason : undefined, sketchy: res?.sketchy, perfect: res?.perfect, err: +err.toFixed(2) });
    if (res?.bail) {
      this.doBail(res.bailReason);
      return;
    }
    this.rider.onLanded(this.rider.isSwitchLanding());
    const strength = Math.min(1, l.impact / 14);
    this.audio.land(strength);
    const p = this.rider.pos;
    this.spray.emit(p, new THREE.Vector3(this.rider.phys.vel.x * 0.25, 2 + strength * 3, this.rider.phys.vel.z * 0.25), 4 + strength * 4, 10 + Math.round(strength * 26), 1 + strength * 0.6);
    if (l.impact > 9) this.camRig.shake = Math.min(1.2, l.impact / 14);
    this.camRig.land(strength);
    this.slow = 0;
    if (!res) return;
    if (this.state === 'ride' && !this.finished) {
      this.goals.land({ degrees: res.degrees, air: this.rider.tricks.t, kind: res.name, xxl: this.lastSize === 'XXL', perfect: res.perfect && !res.sketchy });
      if (res.perfect && !res.sketchy) this.hud.refreshGoals(this.goals.list);
    }
    if (res.sketchy) {
      this.rider.rig.wobble = 0.9;
      this.rider.phys.vel.multiplyScalar(0.85);
      this.audio.bail();
      if (res.points > 0) this.addTrick(res.name, res.points, false, false, true);
      return;
    }
    if (res.small) return;
    // saubere Landung: der Schwung bleibt, bei "clean" gibt es sogar etwas dazu
    if (res.perfect) {
      const v = this.rider.phys.vel, sp = v.length();
      if (sp > 1 && sp < 24) v.multiplyScalar(Math.min(1.07, 24 / sp));
    }
    this.addTrick(res.name, res.points, res.perfect, res.degrees >= 720 || this.rider.tricks.launch?.big === true);
    if (res.perfect) {
      this.audio.perfect();
      if (res.points > 600) this.rider.rig.celebrate = 0.55;
      this.camRig.punch = 0.6;
    }
  }

  private addTrick(name: string, pts: number, perfect: boolean, big: boolean, sketchy = false) {
    this.combo.pts += pts;
    // Multiplikator: x1, x1.5, x2 ... bis x5; wackelige Landungen erhöhen ihn nicht
    if (!sketchy) this.combo.mult = Math.min(9, this.combo.mult + 1);
    else this.combo.mult = Math.max(1, this.combo.mult);
    this.combo.timer = 3;
    this.save.totalTricks++;
    if (pts > this.run.bestTrickPts) {
      this.run.bestTrickPts = pts;
      this.run.bestTrick = sketchy ? 'Sketchy ' + name : name;
    }
    this.goals.mult(this.comboMult());
    this.audio.trick(this.combo.mult);
    this.hud.trick(sketchy ? 'Sketchy ' + name : name, `+${fmt(pts)}${perfect ? '  CLEAN' : ''}`, sketchy ? 'sketchy' : (big ? 'big ' : '') + (perfect ? 'perfect' : ''));
  }

  /** Combo-Multiplikator aus der Anzahl Tricks. */
  comboMult(n = this.combo.mult) {
    return n <= 1 ? 1 : Math.min(5, 1 + (n - 1) * 0.5);
  }

  private doBail(reason: string) {
    this.rider.bail();
    if (!this.finished) {
      this.goals.bail();
      this.run.bails++;
    }
    const lost = this.combo.pts > 0;
    this.hud.trick('Bail!', lost ? `${reason}  combo lost` : reason, 'bail');
    this.combo.pts = 0;
    this.combo.mult = 0;
    this.audio.bail();
    this.camRig.shake = 1;
    const ph = this.rider.phys;
    this.spray.emit(ph.pos, new THREE.Vector3(ph.vel.x * 0.3, 3, ph.vel.z * 0.3), 5, 30, 1.4);
    this.log({ ev: 'bail', reason });
  }

  private bankCombo() {
    if (this.combo.pts <= 0) return;
    const gain = Math.round(this.combo.pts * this.comboMult());
    this.log({ ev: 'bank', gain });
    this.save.points += gain;
    this.save.best = Math.max(this.save.best, gain);
    this.run.pts += gain;
    this.run.bestCombo = Math.max(this.run.bestCombo, gain);
    this.goals.bank(gain, this.run.pts);
    this.combo.pts = 0;
    this.combo.mult = 0;
    this.hud.bankFlash();
    this.hud.setPoints(this.save.points, true);
    this.audio.bank(gain);
    this.persist();
    if (!this.tut.top && this.save.points >= CRATES[0].price && this.save.tutorial < 3) {
      this.tut.top = true;
      this.save.tutorial = 3;
      this.hud.showHint('Enough points for a crate! Open one at the top after this run.', 5);
    }
  }

  // ---------------------------------------------------------------- Bild

  frame(dtRaw: number) {
    const dtReal = this.paused ? 0 : Math.min(dtRaw, 0.05);
    // Zeitlupe am höchsten Punkt großer Sprünge
    const ph = this.rider.phys;
    let target = 1;
    if (this.slow > 0 && ph.mode === 'air') {
      const p = ph.airT / Math.max(0.1, ph.airTotal);
      if (p > 0.28 && p < 0.62) target = 0.45;
    }
    this.timeScale += (target - this.timeScale) * Math.min(1, dtReal * 10);
    const dt = dtReal * this.timeScale;
    this.t += dt;

    // hinter der Ziellinie bremst der Fahrer von selbst ab
    const inp = this.finished ? { steer: 0, hold: false, brake: true } : { steer: this.input.steer, hold: this.input.hold, brake: this.input.brake };
    this.rider.update(dt, inp, this.state === 'ride' ? 'ride' : 'menu');
    const pos = this.rider.pos;
    this.view.update(pos.z, 2, dtReal);

    if (this.state === 'ride') this.rideFrame(dt, dtReal);

    // Kamera, Licht, Himmel
    const fall = Math.atan2(this.course.cx(pos.z + 10) - this.course.cx(pos.z), 10);
    const pipeTag = ph.tag?.kind === 'pipe' || ph.tag?.kind === 'coping' || (ph.mode === 'air' && this.rider.tricks.plan?.kind === 'pipe');
    this.camRig.update({ pos, vel: ph.vel, mode: ph.mode, speed: ph.speed, fallYaw: fall, hub: this.state === 'menu', dt: dtReal, pipe: !!pipeTag, turn: ph.mode === 'ground' ? ph.turnRate * ph.speed : 0, airTotal: ph.airTotal });
    this.sun.target.position.copy(pos);
    this.sun.position.copy(pos).addScaledVector(SUN_DIR, 70);
    this.sky.update(dtReal, this.camRig.cam.position);
    this.spray.update(dt, pos);
    this.trail.update(pos);
    this.streaks.update(dtReal, this.state === 'ride' ? ph.speed : 0);
    this.hud.update(dtReal);
    this.flash = Math.max(0, this.flash - dtReal * 3);
    const blurK = this.state === 'ride' ? Math.max(0, Math.min(1, (ph.speed - 13) / 14)) * 0.85 + (1 - this.timeScale) * 0.4 : 0;
    if (!(window as unknown as { __noRender?: boolean }).__noRender) this.blur.render(this.scene, this.camRig.cam, blurK, this.flash * 0.25);
    this.trackFps(dtRaw);
  }

  private rideFrame(dt: number, dtReal: number) {
    const ph = this.rider.phys;
    const pos = ph.pos;
    // Spur und Spray
    const grounded = ph.mode === 'ground';
    this.trail.add(pos, this.rider.side, grounded);
    if (grounded) {
      const carve = Math.abs(ph.turnRate) * ph.speed;
      const rate = Math.max(0, carve - 8) * 0.9 + (this.input.brake ? 30 : 0);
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

    // Lauf: Zeit, Tempo, Pistenplan, Ziellinie
    if (!this.finished) {
      this.run.t += dtReal;
      const kmh = ph.speed * 3.6;
      if (ph.mode !== 'air' && kmh > this.run.topSpeed) {
        this.run.topSpeed = kmh;
        this.goals.speed(kmh);
      }
      this.hud.setProgress(pos.z / FINISH_S);
      if (pos.z >= FINISH_S) this.crossFinish();
    } else {
      this.finishT += dtReal;
      if (this.finishT > 1.6 && !this.endShown) this.showRunEnd();
    }

    // Sicherheitsnetz: wer irgendwo festhängt, wird ein Stück weiter unten wieder abgesetzt
    if (grounded && ph.speed < 1.2 && !this.input.brake && !this.finished && ph.bailT <= 0) this.stuckT += dtReal;
    else this.stuckT = 0;
    if (this.stuckT > 3) {
      this.stuckT = 0;
      this.unstick();
    }

    // Combo-Zeit läuft nur am Boden ab
    if (this.combo.pts > 0) {
      if (grounded) this.combo.timer -= dtReal;
      if (this.combo.timer <= 0) this.bankCombo();
    }
    const grindLive = ph.mode === 'grind' ? Math.round((15 + ph.grindT * 40) / 5) * 5 : 0;
    this.hud.setCombo(this.combo.pts + grindLive, this.comboMult(Math.max(1, this.combo.mult + (grindLive ? 1 : 0))), this.combo.timer / 3);
    this.hud.setSpeed(ph.speed);
    this.hud.setCharge(ph.charge, grounded && ph.holding && ph.charge > 0.08);
    this.audio.ride(ph.speed, ph.turnRate, grounded, ph.mode === 'grind', 1 - this.timeScale);

    // Hinweis in der ersten Halfpipe (bis man ein paar Airs geschafft hat)
    if (!this.tut.pipe && ph.tag?.kind === 'pipe' && (ph.tag.pf ?? 0) > 0.5 && this.save.pipeAirs < 3) {
      this.tut.pipe = true;
      this.hud.showHint(this.isTouch ? 'Halfpipe! Steer up a wall. Hold the orange button for a bigger air.' : 'Halfpipe! Carve up a wall with <kbd>A</kbd> <kbd>D</kbd>. Hold <kbd class="wide">Space</kbd> for a bigger air.', 4.5);
    }
    // Tutorial: erste Rampe
    if (!this.tut.ramp && ph.tag?.kind === 'ramp' && this.save.tutorial < 3) {
      this.tut.ramp = true;
      this.hud.showHint(this.isTouch ? 'Hold the orange button on the ramp, let go at the lip!' : 'Hold <kbd class="wide">Space</kbd> on the ramp, let go at the lip!', 3.5);
      this.save.tutorial = Math.max(this.save.tutorial, 1);
    }
  }

  private collectFlakes() {
    const ph = this.rider.phys, p = ph.pos;
    const cx = p.x, cy = p.y + 0.9, cz = p.z;
    for (const sec of this.course.sections) {
      if (sec.s0 > cz + 3) break;
      if (sec.reach < cz - 3) continue;
      for (const f of sec.flakes) {
        if (f.got || Math.abs(f.z - cz) > 2) continue;
        const dx = f.x - cx, dy = f.y - cy, dz = f.z - cz;
        if (dx * dx + dy * dy * 0.7 + dz * dz > 1.75 * 1.75) continue;
        f.got = true;
        this.flakeChain = this.flakeT < 1.3 ? this.flakeChain + 1 : 0;
        this.flakeT = 0;
        this.run.flakes++;
        this.run.pts += 10;
        this.save.points += 10;
        this.hud.setPoints(this.save.points, true);
        this.audio.flake(this.flakeChain);
        this.spray.emit(new THREE.Vector3(f.x, f.y, f.z), new THREE.Vector3(ph.vel.x * 0.4, 1.5, ph.vel.z * 0.4), 2.2, 7, 0.55, 0x7cc4ff, 0.5);
        this.goals.flake();
        this.hud.refreshGoals(this.goals.list);
      }
    }
  }

  private onGoal(g: Goal) {
    this.save.points += g.reward;
    this.save.goalsDone++;
    this.run.goalPts += g.reward;
    this.hud.goalDone(this.goals.list, g);
    this.hud.setPoints(this.save.points, true);
    this.audio.goal();
    this.log({ ev: 'goal', kind: g.kind, reward: g.reward });
    this.persist();
  }

  /** Über die Ziellinie: Combo sichern, abbremsen, kurz danach die Auswertung. */
  private crossFinish() {
    this.finished = true;
    this.finishT = 0;
    this.bankCombo();
    this.goals.finish();
    this.save.runs++;
    this.input.enabled = false;
    this.input.reset();
    this.audio.finish();
    this.hud.trick('Finish!', '', 'big');
    this.camRig.punch = 0.8;
    this.log({ ev: 'finish', t: +this.run.t.toFixed(1), pts: this.run.pts, goals: this.goals.list.filter((g) => g.done).length });
    this.persist();
  }

  private showRunEnd() {
    this.endShown = true;
    const r = this.run;
    const total = r.pts + r.goalPts;
    const best = total > this.save.bestRun && this.save.runs > 1;
    this.save.bestRun = Math.max(this.save.bestRun, total);
    this.persist();
    const m = Math.floor(r.t / 60), sec = Math.floor(r.t % 60);
    $('runTime').textContent = `${m}:${String(sec).padStart(2, '0')}`;
    $('runTotal').textContent = fmt(total);
    $('runBest').classList.toggle('hidden', !best);
    const tr = $('runTrick');
    tr.textContent = '';
    if (r.bestTrick) {
      tr.append('Best trick: ');
      const b = document.createElement('b');
      b.textContent = r.bestTrick;
      tr.append(b, ` +${fmt(r.bestTrickPts)}`);
    }
    $('runCombo').textContent = fmt(r.bestCombo);
    $('runSpeed').textContent = `${Math.round(r.topSpeed)} km/h`;
    $('runBails').textContent = String(r.bails);
    $('runFlakes').textContent = String(r.flakes);
    Hud.fillGoals($('runGoals'), this.goals.list);
    $('runEnd').classList.remove('hidden');
    ($('runAgainBtn') as HTMLButtonElement).focus({ preventScroll: true });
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
