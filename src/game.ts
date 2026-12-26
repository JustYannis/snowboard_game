// Spielablauf: oben im Menü starten, 60-Sekunden-Lauf mit Tricks bis zur Ziellinie, Auswertung, nochmal.
import * as THREE from 'three';
import { BOARDS, CRATES, CRATE_MULTI, Crate, Skin, SKINS, Rarity, RARITIES, DUPLICATE_REFUND, STARTER, skinById, BoardSkin, OutfitSkin, TrailSkin } from './config';
import { Course, FINISH_S } from './world/course';
import { STADIUM_LEN } from './world/zones';
import { worldU } from './world/models/mat';
import { RecapRec, Clip, RecapPose } from './recap';
import { SIGS, SIG_FIRST, SIG_AGAIN, sigMatch, sigsAt, sigTodo, recipeHtml, SigTrick } from './sigs';
import { levelOf, runXp, levelReward, Reward, rewardText, bumpMission, refillMissions, missionText, missionReward, Mission, MissionKind, dailyState, dailyIndex, DAILY, courseLength, FIRST_RUNS, localDay, rookieNext, rookieAt, ROOKIE, ROOKIE_LEN, LADDER, LADDER_LEN, ladderAt, ladderNext, rewardShort, isGolden, streakBonus, trophyReward } from './progress';
import { DailyBox } from './ui/daily';
import { TrophyBox } from './ui/trophybox';
import { RunGoals, Goal, goalTier } from './goals';
import { WorldView } from './world/view';
import { buildSky, SUN_DIR, Sky } from './world/sky';
import { WORLDS, moodAt, newMood } from './world/mood';
import { Rider } from './rider/rider';
import { Launch, Landing } from './rider/physics';
import { IMPACT_HARD } from './rider/tricks';
import { CamRig } from './camera';
import { setLoad } from './loading';
import { Spray, Trail, Streaks, SpeedBlur } from './fx/fx';
import { Input, Swipe } from './input';
import { Audio } from './audio';
import { Hud } from './ui/hud';
import { Menu, CrateResult } from './ui/menu';
import { MenuStage } from './menustage';
import { startMenuSnow } from './ui/menufx';
import { load, save, flushCloud, linkCloud, cloudMoved, pauseCloud, accountsHere, neverLinked, SaveData } from './save';
import { clearThumbs, setOutfitRenderer } from './rider/boardart';
import { RiderRig, COM } from './rider/rig';
import { Ads, BannerSize } from './ads';
import { Funnel } from './funnel';
import { POKI_ADS } from './poki';
import { Leaderboard, LbView, MeInfo, dayKey } from './leaderboard';
import { bestOf, claimable, cleanLog, fmtLeft, logEntry, menuLine, parseLog, prevDay, rankLines, resetLeft, Tier, tierOf, TrophyEntry, unseen, utcYesterday } from './trophy';
import { GhostRecorder, GhostView, GhostTrack, GhostPlayer } from './ghosts';
import { LbPanel, ReplayRow } from './ui/lbpanel';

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
const FREE_CRATE_GAP = 10 * 60_000;
/** Punkte für einen Grind: Grundwert plus Dauer, gedeckelt */
const grindPts = (t: number) => Math.round((50 + Math.min(t, 3) * 130) / 10) * 10;

/** Sekunden bis zum automatischen Ride again */
const AUTO_AGAIN = 6;
/** 7.3.1: so lang sind die Highlights eines Replays aus der Bestenliste höchstens (Sekunden) */
const REPLAY_LEN = 15;
/** nach einer Anmeldung mitten im Spiel so lange warten (ms), bis die Plattform den Stand des Kontos sicher geladen hat (sie braucht höchstens 10 s) */
const AUTH_WAIT = 12_000;
/** so lange nach dem Erscheinen der Ergebnis-Karte zählt ein neu aufgesetzter Finger noch nicht (Sekunden; die Karte springt 0,42 s lang auf) */
const END_TAP_WAIT = 0.45;
/** so lange nach dem Erscheinen der Ergebnis-Karte halten Fahrtasten das automatische "Ride again" nicht an (Sekunden) */
const END_KEY_WAIT = 1;
/** Fahrtasten (wie in input.ts): wer sie beim Zieleinlauf noch hält oder gleich nachdrückt, will nicht anhalten */
const RIDE_KEYS = new Set(['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'q', 'w', 's', 'z']);

/** Lauflänge, zu der eine Fahrlinie gehört, die bei lastZ endet */
const LENGTHS = [FINISH_S, ...FIRST_RUNS].sort((a, b) => a - b);
const lengthOf = (lastZ: number) => LENGTHS.find((l) => l >= lastZ - 4);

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
  /** Tagesstrecke dieses Laufs: UTC-Tag + Welt, gleich für alle Spieler */
  private courseKey = '';
  private ghostRec = new GhostRecorder();
  private ghosts!: GhostView;
  /** Simulationszeit des Laufs (Zeitlupe zählt langsamer), Taktgeber für die Ghosts */
  private ghostT = 0;
  /** Trichter-Statistik (wo hören Spieler auf?) */
  private funnel: Funnel | null = null;
  lbPanel = new LbPanel(this.lb);
  menu: Menu;
  save: SaveData;
  state: 'menu' | 'ride' = 'menu';
  ready = false;
  /** Shader fertig übersetzt (bis dahin zeichnet die Hauptschleife beim Laden nicht, siehe main.ts) */
  shadersReady = false;
  private shaderJob: Promise<unknown> = Promise.resolve();
  t = 0;
  timeScale = 1;
  private sun: THREE.DirectionalLight;
  /** 7.4: Bühne im Startmenü (Bild mit dem Fahrer davor) */
  private stage: MenuStage;
  /** die Shader der Piste sind übersetzt (geschieht erst, wenn das Menü schon steht) */
  private worldWarm = false;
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
  /** 7.2: Signature-Tricks in diesem Lauf (je einer bringt nur einmal pro Lauf Flocken) */
  private sigRun = new Set<string>();
  private sigFlakes = 0;
  /** 7.2: Aufnahme für den Recap und der laufende Recap */
  private rec = new RecapRec();
  private recAir = 0;
  private recap: {
    clips: Clip[];
    dur: number[];
    i: number;
    u: number;
    hold: number;
    course: Course;
    landed: boolean;
    shake: number;
    a0: number;
    fov: number;
    rate: number;
    pts: number;
    look: THREE.Vector3;
    camFix: THREE.Vector3;
  } | null = null;
  /** Clips für den Recap, der im nächsten Bild startet (erst wird der Hintergrund als Standbild festgehalten) */
  private recapPend: Clip[] | null = null;
  /** 7.3: Replay aus der Bestenliste (nur im Menü): bestes Stück einer Fahrlinie im Fenster */
  private replay: { pl: GhostPlayer; clips: [number, number][]; ci: number; ct: number; el: number; len: number; full: boolean; course: Course; rig: RiderRig; row: ReplayRow; done: boolean } | null = null;
  private replayPend: ReplayRow | null = null;
  private readyDone: () => void = () => {};
  private readyP = new Promise<void>((z) => (this.readyDone = z));
  private rpRig: RiderRig | null = null;
  private rpV = new THREE.Vector3();
  private rcQa = new THREE.Quaternion();
  private rcQb = new THREE.Quaternion();
  private rcV = new THREE.Vector3();
  private rcV2 = new THREE.Vector2();
  private rcW = new THREE.Vector3();
  /** Läufe direkt hintereinander (Ride again); "Menu" setzt zurück */
  private chain = 0;
  /** Countdown bis zum automatischen "Ride again" (Sekunden), < 0 = aus */
  private autoT = -1;
  /** Sitzungslauf, nach dem zuletzt eine Video-Pause kam */
  private adAtRun = 0;
  /** Luft-Tutorial: Wartezeit im aktuellen Sprung und ignorierte Sprünge */
  private tutWait = 0;
  private tutSkips = 0;
  private fading = false;
  private grindPts = 0;
  private popReq = false;
  /** Wischer auf der Schanze: werden beim Absprung ausgeführt */
  private swipeBuf: { s: Swipe; t: number }[] = [];
  paused = false;
  goals = new RunGoals(0, Math.random);
  run = { pts: 0, goalPts: 0, bestTrick: '', bestTrickPts: 0, bestCombo: 0, topSpeed: 0, bails: 0, t: 0, flakes: 0, tricks: 0 };
  private flakeChain = 0;
  private flakeT = 0;
  finished = false;
  private finishT = 0;
  private endShown = false;
  /** wann der Ergebnis-Bildschirm aufging (performance.now) */
  private endAt = 0;
  /** seit die Karte steht, wurde ein Finger oder die Maus neu aufgesetzt (erst dann zählen Tipps auf ihre Knöpfe) */
  private endDown = false;
  private doubled = false;
  private lastSize: string | undefined;
  private menuTick = 0;
  /** XP beim Start des Laufs (Missionen geben unterwegs schon XP) */
  private xpAtStart = 0;
  private runMissions: Mission[] = [];
  private daily = new DailyBox();
  /** 7.0: Pokal-Moment am Folgetag */
  private tro = new TrophyBox();
  /** die Fanfare kam beim Zeigen noch nicht durch (Ton vor der ersten Geste gesperrt): dann beim Abholen */
  private troLate = false;
  /** 7.0: beste Pokal-Zone heute in dieser Sitzung (für den kurzen Klang auf der Ergebnis-Karte), je UTC-Tag */
  private zoneDay = '';
  private zoneTop: Tier = 0;
  /** der Klang kam in diesem Lauf schon */
  private zoneRung = false;
  /** CrazyGames-Name des Spielers (null = Gast) */
  private user: string | null = null;
  /** An- oder Abmeldung mitten im Spiel (Zeitpunkt): der Spielstand muss neu abgeglichen werden */
  private auth: number | null = null;
  /** die Plattform wird gerade gefragt, wer spielt */
  private asking = false;
  /** Pokal-Teile im Menü sind gerade eingeblendet (Status, Reiter); nur dann muss beim Wechsel etwas weg */
  private troUi = false;

  constructor() {
    this.save = load();
    this.initLvlPaid();
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    document.body.classList.toggle('touch', this.isTouch);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.isTouch ? 1.5 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    $('app').appendChild(this.renderer.domElement);

    this.stage = new MenuStage(this.renderer, this.isTouch);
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
    const w0 = (this.save.runs || 0) % WORLDS.length;
    this.course = new Course(this.dailySeed(w0), courseLength(this.save.runs));
    this.view = new WorldView(this.course, this.scene, this.isTouch);
    this.sky = buildSky(this.scene, this.isTouch);
    this.ghosts = new GhostView(this.scene);
    if (this.isTouch) this.ghosts.max = 3;
    this.applyPalette(w0);
    this.loadGhosts();
    this.rider = new Rider(this.course, this.scene);
    this.camRig = new CamRig(this.course);
    this.scene.add(this.camRig.cam);
    this.view.cam = this.camRig.cam.position;
    worldU.uCam.value = this.camRig.cam.position;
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
      // nicht hinter einem offenen Fenster (Pokal, Tagesbonus): per Tab kann Play den Fokus bekommen
      onRide: () => {
        if (!this.tro.open && !this.daily.open) this.startRide();
      },
      onBuyBoard: (i) => this.buyBoard(i),
      onEquipSkin: (s) => this.equipSkin(s),
      onOpenCrates: (c, n, free) => this.openCrates(c, n, free),
      onOpenGift: (id) => this.openGift(id),
      onFreeCrate: () => this.freeCrate(),
      onLayout: () => this.syncBanners(),
      click: () => this.audio.click(),
      deny: () => this.audio.deny(),
      tick: (p) => this.audio.tick(p),
      reveal: (r) => this.audio.reveal(r),
      changed: () => this.persist(),
    });
    startMenuSnow($('menuSnow') as HTMLCanvasElement, $('menu'));
    this.dayTick();
    setInterval(() => this.dayTick(), 15000);
    this.menu.onShow = () => {
      // 7.0: Pokal-Stand (nur nach dem ersten Lauf); schaltet vorher den Reiter der Bestenliste passend
      this.trophyMenu(true);
      this.lbPanel.refresh();
      this.audio.setMusic('menu');
    };
    // Kennung des Kontos aus dem Spielstand: so kennt ein anderes Gerät die Pokale schon vor seinem ersten Lauf
    this.lb.setSavedPub(() => this.save.trophyPub);
    // Gerät, auf dem noch nie 6.2 oder neuer lief: eine alte pub ohne Besitzer kann die eines damals angemeldeten Kontos sein
    if (neverLinked()) this.lb.distrustOld();
    this.lb.setOnlyMe((name) => name === '' && accountsHere().length === 0);
    this.menu.onIdle = () => this.menuIdle();
    this.daily.onClaim = (double) => this.claimDaily(double);
    // Fahrer im Menü antippen: er macht gleich die nächste Einlage
    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      if (this.state !== 'menu' || !this.ready || this.replay || this.menu.busy || !this.stage.hit(e.clientX, e.clientY)) return;
      this.audio.unlock();
      this.audio.click();
      this.rider.rig.poke();
    });
    this.tro.onCollect = (shelf) => this.claimTrophies(shelf);
    // Pokal-Regal (7.0): Zähler oben, Reiter im Locker, Link im Pokal-Moment. Beim Öffnen die eigenen Pokale nachladen
    this.menu.onTrophies = () => this.trophyMenu(true);
    this.menu.trophyInfo = () => this.shelfInfo();
    this.menu.trophyTop = () => this.lb.trophyView();
    this.menu.myName = () => this.lb.name;

    this.ads.onAdAudio = (on) => this.audio.setAdMute(on);
    this.ads.onPlatformMute = (on) => this.audio.setPlatformMute(on);
    this.ads.onNotice = (t) => this.notice(t);
    this.ads.onBusy = (on) => this.adLock(on);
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
    // wer den Endbildschirm anfasst, will schauen: dann nicht automatisch weiter
    $('runEnd').addEventListener('pointerdown', (e) => {
      if (!(e.target as HTMLElement).closest('#runAgainBtn')) this.stopAuto();
    });
    // Tipps auf die Karte zählen erst, wenn sie steht und der Finger danach aufgesetzt wurde. Vorher drückte ein Daumen,
    // der beim Zieleinlauf noch vom Lenken auf dem Bildschirm lag, beim Loslassen den Knopf darunter ("Menu": Serie weg,
    // quer "Ride again": Karte nie gesehen). Und solange die Karte aufspringt, liegen die Knöpfe noch an anderer Stelle.
    $('runEnd').addEventListener('pointerdown', () => {
      if (performance.now() - this.endAt >= END_TAP_WAIT * 1000) this.endDown = true;
    }, true);
    $('runEnd').addEventListener('click', (e) => {
      // Enter auf dem Knopf und Aufrufe aus dem Code kommen ohne Zeiger (detail 0): die gelten immer
      if (e.detail === 0 || this.endDown) return;
      e.stopPropagation();
      e.preventDefault();
    }, true);
    $('runTopBtn').addEventListener('click', () => {
      if (this.ads.adBusy) return;
      this.audio.click();
      this.backToTop();
    });
    $('doubleBtn').addEventListener('click', () => this.doubleRun());
    $('soundBtn').addEventListener('click', () => this.toggleSound());
    $('menuSound').addEventListener('click', () => this.toggleAllAudio());
    // alte Spielstände: "Sound aus" hieß früher auch Musik aus
    if (this.save.musicOff === undefined) this.save.musicOff = !!this.save.muted;
    $('musicBtn').addEventListener('click', () => {
      this.save.musicOff = !this.save.musicOff;
      this.audio.setMusicOff(this.save.musicOff);
      this.syncSound();
      this.persist();
      this.audio.click();
    });
    // 7.3: Replays in der Bestenliste (Today)
    this.lbPanel.replays = async () => (!this.courseKey || !this.ready ? [] : DEMO_GHOSTS ? await demoGhosts() : [...(await this.lb.replays(this.courseKey))].map(([pub, g]) => ({ pub, ...g })));
    this.lbPanel.onReplay = (r) => this.openReplay(r);
    $('rpClose').addEventListener('click', () => {
      this.audio.click();
      this.closeReplay();
    });
    $('rpAgain').addEventListener('click', () => this.againReplay());
    $('rpHi').addEventListener('click', () => this.replayMode(false));
    $('rpFull').addEventListener('click', () => this.replayMode(true));
    // Klick neben das Fenster schließt es
    $('lbReplay').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeReplay();
    });
    $('ghostsBtn').addEventListener('click', () => {
      this.save.ghostsOff = !this.save.ghostsOff;
      $('ghostsBtn').setAttribute('aria-checked', String(!this.save.ghostsOff));
      this.persist();
      this.audio.click();
      this.loadGhosts();
    });
    $('ghostsBtn').setAttribute('aria-checked', String(!this.save.ghostsOff));
    this.audio.musicOff = !!this.save.musicOff;
    this.syncSound();
    this.audio.muted = this.save.muted;
    // Tab verlassen: beim Fahren automatisch pausieren
    document.addEventListener('visibilitychange', () => {
      this.audio.setHidden(document.hidden);
      if (document.hidden && this.state === 'ride') this.setPaused(true);
      if (document.hidden) flushCloud(this.save);
    });
    window.addEventListener('pagehide', () => flushCloud(this.save));
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'Escape' || e.key === 'p') && this.state === 'ride' && !this.fading && !this.finished) this.setPaused(!this.paused);
      if (this.endShown) this.endKey(e);
      if (this.replay || this.replayPend) {
        if (e.key === 'Escape') this.closeReplay();
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && this.state === 'menu' && this.ready && !this.menu.busy && !this.daily.open && !this.tro.open && !this.ads.adBusy && !(e.target instanceof HTMLButtonElement)) {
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

  /** Lautsprecher im Menü: alles (Geräusche + Musik) aus oder wieder an */
  private toggleAllAudio() {
    const allOff = this.save.muted && !!this.save.musicOff;
    this.save.muted = !allOff;
    this.save.musicOff = !allOff;
    this.audio.setMuted(this.save.muted);
    this.audio.setMusicOff(this.save.musicOff);
    this.syncSound();
    this.persist();
    this.audio.click();
  }

  private syncSound() {
    const allOff = this.save.muted && !!this.save.musicOff;
    $('soundBtn').setAttribute('aria-checked', String(!this.save.muted));
    $('musicBtn').setAttribute('aria-checked', String(!this.save.musicOff));
    $('menuSound').classList.toggle('off', allOff);
    $('menuSound').setAttribute('aria-label', allOff ? 'Sound on' : 'Sound off');
  }

  /**
   * Video angefragt oder läuft: bis es vorbei ist (adFinished oder adError), lässt sich nichts anklicken
   * oder per Taste auslösen. Sonst könnte unter der Werbung schon der nächste Lauf starten.
   * Startet ein Video erst, nachdem die Anfrage schon als gescheitert galt (Ads.adGuard), kann schon wieder
   * gefahren werden: dann hält die Fahrt an, und nach dem Video wartet das Pausenmenü.
   * Nicht während der Blende ins Menü: dort ist die Fahrt schon vorbei, sonst läge die Pause-Karte über dem Menü.
   */
  private adLock(on: boolean) {
    document.body.classList.toggle('ad-wait', on);
    for (const id of ['menu', 'runEnd', 'panel', 'crate', 'daily', 'trophy', 'pause']) $(id).inert = on;
    this.syncBanners();
    if (on) {
      if (!this.fading) this.setPaused(true);
      return;
    }
    if (this.paused) ($('resumeBtn') as HTMLButtonElement).focus({ preventScroll: true });
    else if (this.endShown && !this.fading) ($('runAgainBtn') as HTMLButtonElement).focus({ preventScroll: true });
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
    this.palette = i;
    this.sky.setWorld(!!WORLDS[i].snowfall);
    this.view.setWorld(i);
    this.tickMood(this.rider ? this.rider.pos.z : 0);
  }

  private mood = newMood();
  /** Licht, Nebel und Himmel an der Stelle s der Strecke (Tag am Gipfel, Flutlicht im Stadion) */
  private tickMood(s: number) {
    const m = moodAt(this.palette, this.view.course.spans, s, this.mood);
    this.sky.setMood(m);
    this.view.setMood(m);
    this.hemi.color.copy(m.hs);
    this.hemi.groundColor.copy(m.hg);
    this.hemi.intensity = m.hi;
    this.sun.color.copy(m.sun);
    this.sun.intensity = m.si;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(m.fog);
    fog.near = m.near * this.view.fogK;
    fog.far = m.far * this.view.fogK;
    (this.scene.background as THREE.Color).copy(m.hor);
  }

  /** Eine Tagesstrecke für alle Spieler; die Welt (Farben) wechselt nur optisch */
  private dailySeed(_world: number) {
    // Vorschau-Build mit Testspielern: immer die Strecke, auf der sie aufgenommen wurden
    // ":1" seit 7.4 (vier Zonen): Fahrlinien von 7.3 und älter (":0") passen nicht auf diese Strecke
    this.courseKey = DEMO_GHOSTS ? DEMO_COURSE : `${dayKey(Date.now())}:1`;
    let h = 0x811c9dc5;
    for (let i = 0; i < this.courseKey.length; i++) h = Math.imul(h ^ this.courseKey.charCodeAt(i), 0x01000193) >>> 0;
    return h & 0x7fffffff;
  }

  /** Ghosts für die aktuelle Tagesstrecke: der eigene letzte Lauf hier und die besten anderen */
  private async loadGhosts() {
    const key = this.courseKey;
    const tracks: GhostTrack[] = [];
    const own = ownGhosts()[key];
    if (own) tracks.push({ name: 'You', score: own.s, me: true, data: own.d });
    // Ghosts mit anderer Lauflänge: kurz vor dem früheren Stadion trennen sich die Strecken
    const finish = this.course.finish, stopAt = (z: number) => {
      const l = lengthOf(z);
      return !l || l === finish ? Infinity : Math.min(l, finish) - STADIUM_LEN - 95;
    };
    this.ghosts.set(tracks, stopAt);
    this.hud.setGhostDots(this.ghosts.dots);
    if (this.save.ghostsOff) return;
    // 7.3: die Fahrlinien (bis 250 KB) erst nach dem Laden holen: beim Start zählt jedes Byte fürs Menü
    if (!this.ready) await this.readyP;
    const others = DEMO_GHOSTS ? await demoGhosts() : await this.lb.ghosts(key);
    if (key !== this.courseKey || !others.length || this.save.ghostsOff) return;
    // Pokale am Namensschild (7.0) erst nach dem ersten Lauf: Lauf 1 bleibt wie 6.2.3
    const tro = this.save.runs > 0;
    this.ghosts.set([...tracks, ...others.map((o) => ({ ...o, me: false, ...(tro ? {} : { tr: undefined }) }))], stopAt);
    this.hud.setGhostDots(this.ghosts.dots);
  }

  async boot() {
    // Bis der Spielstand mit dem Konto abgeglichen ist, nimmt das Menü nichts an: ein Kauf in dieser Zeit
    // landete sonst im Stand dessen, der hier zuletzt gespielt hat (Play wartet ohnehin auf "ready")
    $('menu').inert = true;
    let user: string | null = null;
    // 7.0.1: Das SDK wartet aufs Netz; die Welt um den Start und die Shader entstehen in dieser Zeit (vorher danach)
    const sdkInit = this.ads.init();
    this.prebuild();
    setLoad(0.65);
    try {
      await sdkInit;
      user = await this.ads.userName();
      this.user = user;
      // Spielstand am CrazyGames-Konto: wer auf einem anderen Gerät weiter ist, spielt hier dort weiter
      const store = this.ads.data;
      if (store) {
        const s = linkCloud(this.save, store, user);
        if (s) this.adoptSave(s);
        this.persist();
      }
    } finally {
      $('menu').inert = false;
    }
    this.funnel = new Funnel(this.save.runs > 0);
    // CrazyGames-Name für die Bestenliste (Gäste: "Rider" + Ziffern)
    this.lb.setUser(user, () => this.ads.userToken());
    this.ads.onAuth((name) => {
      this.lb.setUser(name);
      this.lbPanel.refresh();
      // Die Plattform tauscht jetzt ihren Speicher gegen den des Kontos aus. Bis zum neuen Abgleich geht nichts
      // dorthin: sonst überschriebe das nächste Speichern den Stand des Kontos mit dem des Gastes.
      this.user = name;
      this.auth = performance.now();
      pauseCloud();
      // ein offenes Pokal-Fenster gehört zum bisherigen Spieler: schließen, ohne abzuholen (es kommt im neuen Stand wieder)
      if (this.tro.open) {
        this.tro.hide();
        this.troLate = false;
        this.syncBanners();
      }
      setTimeout(() => this.relinkIdle(), AUTH_WAIT + 200);
    });
    this.ads.loadingStart();
    try {
      await Promise.race([
        Promise.all([document.fonts.load("400 40px 'Lilita One'"), document.fonts.load("900 20px 'Nunito'"), document.fonts.load("800 20px 'Nunito'")]),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
    } catch {
      /* Schrift fehlt: Ersatzschrift */
    }
    setLoad(0.8);
    clearThumbs();
    this.view.refreshSigns();
    this.applyLoadout();
    const fresh = this.newcomer;
    if (fresh) {
      // ganz neu: es geht gleich an den Start, die Welt dort muss stehen
      this.buildStart();
      // neu dazugekommene Teile (Schilder, Ausrüstung aus dem Konto) anstoßen, dann auf den Bau im Hintergrund warten
      this.shaderJob = this.warmShaders();
    }
    await Promise.race([this.shaderJob, new Promise((z) => setTimeout(z, 3000))]);
    setLoad(0.95);
    this.shadersReady = true;
    this.ready = true;
    this.readyDone();
    // 7.3: Replays in der Bestenliste erst jetzt (die Fahrlinien sollen das Laden nicht bremsen)
    setTimeout(() => this.lbPanel.rescan(), 1200);
    this.ads.loadingStop();
    this.menu.setReady(true);
    // allererster Start: kein Menü, gleich an den Start; ein Tipp oder eine Taste fährt los
    if (fresh) {
      this.introGate();
      // das erste Bild steht: jetzt das Übrige, während er noch am Start wartet
      setTimeout(() => (this.worldWarm = true), 350);
    } else {
      this.menu.show(true);
      // das Menü steht: die Piste entsteht jetzt nebenbei
      setTimeout(() => void this.warmShaders().then(() => (this.worldWarm = true)), 60);
    }
    this.syncBanners();
  }

  /** allererster Start: kein Menü, gleich an den Start */
  private get newcomer() {
    return this.save.runs === 0 && (this.save.tutAir & 7) !== 7;
  }

  /** Welt um den Start fertig bauen (falls das nebenbei noch nicht geschehen ist) */
  private buildStart() {
    let guard = 0;
    while (!this.view.ready(this.rider.pos.z) && guard++ < 80) this.view.update(this.rider.pos.z, 6);
  }

  /** Rechenarbeit vor dem Abgleich mit dem Konto (mit dem Stand auf dem Gerät; danach wird nur noch ergänzt) */
  private prebuild() {
    try {
      this.applyLoadout();
      if (this.newcomer) this.buildStart();
      else this.stage.update(this.rider.rig, 1, COM);
      const job = this.newcomer ? this.warmShaders() : this.warmShaders(this.stage.scene, this.stage.cam);
      this.shaderJob = job;
      void job.then(() => (this.shadersReady = true));
    } catch (e) {
      console.warn(e);
      this.shadersReady = true;
    }
  }

  /**
   * Shader vor dem ersten Bild anstoßen (7.0.1): für dasselbe Ziel, in das die Szene dann wirklich gezeichnet wird.
   * Am PC läuft das Bild über die Unschärfe (eigener Farbraum); bis 7.0 wurde für den Bildschirm übersetzt, und alle
   * Shader entstanden beim ersten Bild ein zweites Mal (46 statt 26 Programme). Kann der Browser parallel übersetzen
   * (KHR_parallel_shader_compile), geschieht das im Hintergrund, während das SDK lädt; sonst beim ersten Bild wie bisher.
   */
  private warmShaders(scene: THREE.Scene = this.scene, cam: THREE.Camera = this.camRig.cam): Promise<unknown> {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.blur.target);
    try {
      if (r.extensions.has('KHR_parallel_shader_compile')) return r.compileAsync(scene, cam).catch(() => undefined);
      r.compile(scene, cam);
      return Promise.resolve();
    } finally {
      r.setRenderTarget(prev);
    }
  }

  private warmed = 0;
  private drawn = false;
  /**
   * Alles, was erst später auf der Strecke vorkommt (Stadion, Ghosts, Schilder, Tempo-Striche), einmal zeichnen, auf
   * einem einzigen Bildpunkt: Handys übersetzen Shader und laden Formen sonst mitten in der Fahrt, und das Bild hakt.
   */
  private warmDraw() {
    const kit = this.view.warmKit(), cam = this.camRig.cam, back: (() => void)[] = [];
    kit.position.copy(cam.position);
    this.scene.add(kit);
    this.scene.traverse((o) => {
      if (o.userData.noWarm) return;
      const { visible, frustumCulled } = o, im = o as THREE.InstancedMesh, n = im.isInstancedMesh ? im.count : 1;
      if (visible && !frustumCulled && n) return;
      o.visible = true;
      o.frustumCulled = false;
      if (!n) im.count = 1;
      back.push(() => {
        o.visible = visible;
        o.frustumCulled = frustumCulled;
        if (!n) im.count = 0;
      });
    });
    const r = this.renderer;
    r.setScissorTest(true);
    r.setScissor(0, 0, 1, 1);
    this.blur.render(this.scene, cam, 0.5, 0);
    r.setScissorTest(false);
    for (const f of back) f();
    this.scene.remove(kit);
    kit.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }

  /**
   * An- oder Abmeldung mitten im Spiel: Spielstand neu mit der Plattform abgleichen (gleiche Regeln wie beim Laden).
   * Nur in ruhigen Momenten: im Menü ohne offenes Fenster oder hinter der Blende, nie während einer Fahrt.
   */
  private relink() {
    const store = this.ads.data;
    if (!store || this.asking) return;
    const moved = cloudMoved();
    if (this.auth === null) {
      if (!moved) return;
      // Speicher getauscht, aber (noch) keine Anmeldung gemeldet: erst fragen, wer jetzt spielt
      pauseCloud();
      this.asking = true;
      void this.ads.userName().then((name) => {
        // wie bei einer gemeldeten Anmeldung: Bestenliste und Pokale gehören ab jetzt diesem Spieler (sonst sähe nach
        // einer Abmeldung der Gast-Stand noch die Pokale des Kontos und bekäme sie ein zweites Mal)
        this.lb.setUser(name);
        this.lbPanel.refresh();
        this.user = name;
        this.auth = -Infinity;
        this.asking = false;
        this.relinkIdle();
      });
      return;
    }
    // die Plattform lädt den Stand des Kontos erst nach (bis zu 10 s): vorher sähe der Abgleich noch den alten
    if (!moved && performance.now() - this.auth < AUTH_WAIT) return;
    this.auth = null;
    // der bisherige Stand bleibt unter seinem bisherigen Namen auf dem Gerät liegen
    this.persist();
    const s = linkCloud(this.save, store, this.user);
    if (s) this.adoptSave(s);
    this.persist();
  }

  private relinkIdle() {
    if (this.state === 'menu' && this.ready && !this.fading && !this.menu.busy && !this.daily.open && !this.tro.open && !this.ads.adBusy) this.relink();
  }

  /**
   * Mit einem anderen Spielstand weitermachen (Stand aus dem Konto: beim Laden vor dem ersten Bild, oder nach einer
   * Anmeldung mitten im Spiel). Das Objekt bleibt dasselbe, weil Menü und Fenster daran hängen.
   */
  private adoptSave(s: SaveData) {
    const cur = this.save as unknown as Record<string, unknown>;
    for (const k of Object.keys(cur)) delete cur[k];
    Object.assign(this.save, s);
    if (this.save.musicOff === undefined) this.save.musicOff = !!this.save.muted;
    this.initLvlPaid();
    refillMissions(this.save);
    // (über die Setter: nach einer Anmeldung mitten im Spiel läuft der Ton schon)
    this.audio.setMusicOff(!!this.save.musicOff);
    this.audio.setMuted(this.save.muted);
    this.syncSound();
    $('ghostsBtn').setAttribute('aria-checked', String(!this.save.ghostsOff));
    // Welt und Streckenlänge hängen an der Zahl der Läufe
    this.applyPalette(this.save.runs % WORLDS.length);
    if (this.course.finish !== courseLength(this.save.runs)) this.rebuildCourse();
    else this.loadGhosts();
    this.applyLoadout();
    this.menu.refresh();
    // anderer Spielstand im Menü: Pokal-Stand passend dazu (ohne Lauf: ausblenden)
    if (this.ready && this.state === 'menu') this.trophyMenu(false);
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
    // Solange ein Video angefragt ist oder läuft, gibt es kein Banner: das SDK lehnt die Anfrage ab (danach bliebe
    // der Platz eine Minute leer) und räumt beim Start des Videos alle Banner selbst weg. Der Platz bleibt reserviert,
    // damit nichts verrutscht; nach dem Video fragt adLock neu an.
    if (this.ads.adBusy) {
      this.ads.clearBanner('menuAd');
      this.ads.clearBanner('endAd');
      return;
    }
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
      if (w >= 800 && h >= 720 && this.endFits(90)) eSize = { w: 728, h: 90 };
      else if (w >= 340 && h >= 660 && this.endFits(50)) eSize = { w: 320, h: 50 };
    }
    document.body.classList.toggle('ad-end', !!eSize);
    this.ads.banner('endAd', eSize);
  }

  /** Passt ein Banner dieser Höhe ganz unter die Ergebnis-Karte? Angeschnittene Banner lehnt das SDK ab ("notVisible"). */
  private endFits(bh: number) {
    const box = $('runEnd');
    const cs = getComputedStyle(box);
    const card = box.querySelector('.e-card') as HTMLElement;
    return card.offsetHeight + parseFloat(cs.rowGap) + bh + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) <= window.innerHeight;
  }

  private freeCrateLeft() {
    return Math.max(0, FREE_CRATE_GAP - (Date.now() - this.save.freeCrateAt));
  }

  /** Gratis-Kiste per Belohnungs-Video (mit Wartezeit, damit es nicht zu oft kommt) */
  private async freeCrate() {
    if (this.ads.adBusy) return;
    if (!this.ads.canReward || this.freeCrateLeft() > 0) {
      this.audio.deny();
      return;
    }
    this.audio.click();
    this.ads.clearBanner('menuAd');
    const ok = await this.ads.rewarded(() => {
      // Video lief erst nach der Wartezeit durch: die Kiste wartet im Kisten-Fach (das Menü kann schon zu sein)
      this.save.freeCrateAt = Date.now();
      this.save.gifts.push(CRATES[0].id);
      this.persist();
      this.menu.refresh();
      this.updateFreeCrate();
      this.notice('Video reward: a free crate waits in the menu');
    });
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
    if (this.doubled || !this.endShown || this.fading || this.ads.adBusy) return;
    const btn = $('doubleBtn') as HTMLButtonElement;
    btn.disabled = true;
    this.stopAuto();
    this.audio.click();
    this.ads.clearBanner('endAd');
    const total = this.run.pts + this.run.goalPts;
    const run = this.save.runs;
    const pay = () => {
      this.save.points += total;
      this.persist();
      this.audio.buy();
      // Video lief erst nach der Wartezeit durch und die Karte dieses Laufs ist schon weg: kurz melden
      if (!this.endShown || this.save.runs !== run || this.doubled) return this.notice(`Video reward: +${fmt(total)} flakes`);
      this.doubled = true;
      this.ads.happytime();
      btn.disabled = true;
      btn.classList.remove('hidden');
      btn.classList.add('used');
      btn.querySelector('span')!.textContent = 'Doubled!';
      btn.querySelector('use')?.setAttribute('href', '#i-check');
      this.countUp($('runTotal'), total, total * 2, 0.9);
    };
    const ok = await this.ads.rewarded(pay);
    this.syncBanners();
    if (!ok) {
      btn.disabled = false;
      btn.classList.toggle('hidden', !this.ads.canReward);
      return;
    }
    pay();
  }

  /** "Ride again": zwischen zwei Läufen darf eine Video-Pause kommen (das SDK begrenzt die Häufigkeit) */
  private async rideAgain() {
    if (this.fading || !this.endShown || this.ads.adBusy) return;
    this.stopAuto();
    this.audio.click();
    this.ads.clearBanner('endAd');
    // wer gerade ein Belohnungs-Video gesehen hat, bekommt nicht gleich noch eine Pause
    if (this.doubled) this.adAtRun = this.sessionRuns;
    // die ersten Läufe ohne Video-Pause: erst einmal ins Spiel finden lassen; danach höchstens jeden 2. Lauf (wie 6.1.1)
    // Bis das Video fertig ist, sind alle Knöpfe gesperrt (adBusy, adLock).
    // Poki: vor jedem weiteren Lauf anfragen, dort entscheidet das SDK allein, wann wirklich ein Video kommt
    if (POKI_ADS || (this.save.runs >= 6 && this.sessionRuns >= 2 && this.sessionRuns - this.adAtRun >= 2)) {
      this.adAtRun = this.sessionRuns;
      await this.ads.midgame();
    }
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

  /**
   * Speichern. Im ersten Lauf, solange gefahren wird, nur auf dem Gerät: das Konto (CrazyGames Data-Modul) bekommt den
   * Stand am Ziel, bei Pause oder Abbruch und wenn die Seite verdeckt oder geschlossen wird (flushCloud). So ruft der
   * erste Lauf das SDK so selten auf wie 6.1.1 (nur gameplayStart/Stop).
   * Ab Lauf 2 geht jeder Stand sofort auch ins Konto (wie 6.2.2): beim Schließen der Seite käme ein zurückgehaltener
   * Stand bei CrazyGames oft nicht mehr an (die Seite speichert dort erst nach einer kurzen Wartezeit).
   */
  private persist() {
    save(this.save, this.save.runs === 0 && this.state === 'ride' && !this.finished && !this.paused && !this.fading);
  }

  /** Neue Strecke (neuer Zufall, aktuelle Länge) und Fahrer an den Start */
  /** Tagesstrecke: Countdown über Play; nach Mitternacht (UTC) im Menü neue Strecke bauen */
  private dayTick() {
    const now = Date.now();
    if (!DEMO_GHOSTS && this.state === 'menu' && this.courseKey && !this.courseKey.startsWith(dayKey(now))) this.rebuildCourse();
    this.dayLabel(now);
    // Status über "Play" nur aus dem Zwischenspeicher nachziehen (Restzeit, neuer Tag), keine eigene Abfrage
    if (this.state === 'menu' && this.save.runs > 0) this.menuStatus(this.lb.peek('day'));
    this.relinkIdle();
  }

  /** Zeile über "Play": Restzeit bis zur neuen Strecke (00:00 UTC); mit Pokalen (neuer Server, nach dem ersten Lauf) auch für sie */
  private dayLabel(now = Date.now()) {
    const t = fmtLeft(resetLeft(now));
    const tro = this.save.runs > 0 && this.lb.trophies;
    $('menuDay').innerHTML = tro ? `New map &amp; trophies in <b>${t}</b>` : `New map in: <b>${t}</b>`;
    $('menuDay').classList.toggle('tro', tro);
    if (tro && this.state === 'menu' && !$('menu').classList.contains('hidden')) this.funnel?.hit('tmr_shown');
  }

  /**
   * Pokal-Stand im Menü: Status über "Play", Zähler oben (menu.refresh), Reiter "Trophies" der Bestenliste.
   * Nie vor dem ersten beendeten Lauf (auch nicht über Pause → Menu in Lauf 1): dann bleibt alles wie 6.2.3.
   * load: Tagesliste (Zwischenspeicher 45 s) und eigene Pokale (5 min) laden; der alte Server antwortet auf /me mit 404,
   * danach fragt diese Sitzung nicht mehr.
   */
  private trophyMenu(load: boolean) {
    if (this.save.runs === 0 || this.state !== 'menu') {
      if (this.troUi) {
        this.troUi = false;
        this.troSwitch(false);
        this.menuStatus(null);
        this.dayLabel();
      }
      return;
    }
    this.troUi = true;
    this.troSwitch(this.lb.trophies);
    this.menuStatus(this.lb.peek('day'));
    if (!load || !this.lb.trophyAsk) return;
    // für wen gefragt wurde: kommt die Antwort für eine andere Kennung an, gehört sie nicht in diesen Spielstand
    const key = this.lb.trophyKey;
    void Promise.all([this.lb.view('day'), this.lb.me()]).then(([v, me]) => {
      if (this.state !== 'menu' || this.save.runs === 0) return;
      // während einer An- oder Abmeldung: Die Antwort kann zur vorigen Kennung gehören, der Spielstand wird gleich ersetzt
      const busy = this.auth !== null || this.asking || this.lb.trophyKey !== key;
      if (me && !busy) this.takeMe(me);
      this.troSwitch(this.lb.trophies);
      // peek: nur eine Liste von heute und mit der aktuellen Kennung
      this.menuStatus(v && this.lb.peek('day'));
      this.dayLabel();
      // ein noch nicht abgeholter Pokal: den Moment zeigen, sobald das Menü frei ist (/me kam nach dem ersten Blick)
      if (me && !busy && unseen(me.list, this.save.trophySeen).length) this.menuIdle();
    });
  }

  /** Pokal-Teile in Menü und Bestenliste ein- oder ausschalten (Zähler oben, Reiter, Zahlen neben den Namen) */
  private troSwitch(on: boolean) {
    this.lbPanel.setTrophies(on);
    if (this.menu.troOn !== on) {
      this.menu.troOn = on;
      this.menu.refresh();
    }
  }

  /** Status-Zeile über "Play" aus der heutigen Liste (ohne Grenzen, also alter Server oder offline: keine Zeile) */
  private menuStatus(v: LbView | null) {
    const el = $('menuNext');
    const cuts = v?.online && this.save.runs > 0 && this.state === 'menu' ? v.cuts : undefined;
    if (!v || !cuts) {
      if (!el.classList.contains('hidden')) {
        el.classList.add('hidden');
        el.textContent = '';
      }
      return;
    }
    // eigener Platz nur, wenn die Liste mit der eigenen Pokal-Kennung geladen ist (nach dem Abmelden nicht die des Kontos)
    const mine = !!this.lb.trophyKey && this.lb.trophyKey === this.lb.pub;
    const idx = mine ? v.rows.findIndex((r) => r.me) : -1;
    // 7.0.1: die Zeile ist die Tür zum Pokal-Raum (Pokal davor, Pfeil dahinter)
    el.innerHTML = '<i class="ic ic-cup-g nx-cup" aria-hidden="true"></i><span class="nx-t">' + menuLine(idx >= 0 ? idx + 1 : mine ? v.me?.rank ?? 0 : 0, cuts) + '</span><svg class="nx-go" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    el.classList.remove('hidden');
    this.lbPanel.bRank = cuts.bRank;
    this.funnel?.hit('trophy_shown');
  }

  /** Pokale vom Server in den Spielstand übernehmen; gespeichert wird nur, wenn sich etwas ändert */
  private takeMe(me: MeInfo) {
    if (this.save.runs === 0 || !this.mergeMe(me)) return;
    this.persist();
    this.menu.refresh();
  }

  /** Zähler und Verlauf vom Server in den Spielstand (ohne Speichern); true, wenn sich etwas geändert hat */
  private mergeMe(me: MeInfo) {
    const s = this.save;
    // nie weniger als gespeichert (Pokale einer früheren Kennung, z. B. vor der Anmeldung): je Stufe das Höhere,
    // Verlauf vereint (bei gleichem Tag zählt der Eintrag des Servers)
    const counts = [Math.max(me.tr.g, s.trophies[0]), Math.max(me.tr.s, s.trophies[1]), Math.max(me.tr.b, s.trophies[2])];
    const log = cleanLog([...me.list.map(logEntry), ...s.trophyLog]);
    if (counts.join() === s.trophies.join() && log.join() === s.trophyLog.join()) return false;
    s.trophies = counts;
    s.trophyLog = log;
    return true;
  }

  /**
   * 7.0: Pokal-Moment am Folgetag. Nur im Menü eines wiederkehrenden Spielers (nach dem ersten Lauf), nur mit den schon
   * geladenen eigenen Pokalen (keine eigene Anfrage) und nicht, solange nach einer Anmeldung der Spielstand des Kontos
   * noch aussteht (sonst gäbe es dieselbe Belohnung auf zwei Geräten). Gezeigt wird der beste noch nicht abgeholte Pokal.
   */
  private trophyMoment() {
    if (this.save.runs === 0 || !this.lb.trophies || this.ads.adBusy || this.auth !== null || this.asking) return false;
    const me = this.lb.meNow;
    const list = me ? claimable(me.list, this.save.trophySeen) : [];
    const best = bestOf(list);
    if (!me || !best) return false;
    const yday = me.day ? prevDay(me.day) : utcYesterday(Date.now());
    this.tro.show({ best, more: list.length - 1, yesterday: best.day === yday, streak: me.streak, rewards: list.map((e) => trophyReward(e.tier)) });
    this.funnel?.hit('trophy_won');
    this.troLate = !this.audio.trophy();
    this.log({ ev: 'trophyMoment', day: best.day, tier: best.tier, n: list.length });
    this.syncBanners();
    return true;
  }

  /**
   * Pokale abholen: jeder noch nicht abgeholte Pokal gibt seine Belohnung genau einmal (trophySeen = neuester Tag),
   * dann gleich speichern. shelf: danach das Pokal-Regal zeigen.
   */
  private claimTrophies(shelf: boolean) {
    const me = this.lb.meNow;
    // während einer An- oder Abmeldung nichts abholen: die Belohnung landete im Stand, der gleich ersetzt wird
    const list = me && this.save.runs > 0 && this.auth === null ? claimable(me.list, this.save.trophySeen) : [];
    let crates = 0;
    for (const e of list) {
      const r = trophyReward(e.tier);
      this.grant(r);
      if (r.kind === 'crate') crates++;
    }
    if (list.length) this.save.trophySeen = list[0].day;
    // Zähler nur übernehmen, wenn die Kennung sicher zu diesem Spielstand gehört (nicht mitten in einer An- oder Abmeldung)
    if (me && this.auth === null) this.mergeMe(me);
    this.persist();
    if (list.length) this.funnel?.hit('trophy_claimed_next_day');
    if (!this.troLate || !this.audio.trophy(true)) this.audio.buy();
    this.troLate = false;
    this.log({ ev: 'trophyClaim', n: list.length, seen: this.save.trophySeen });
    this.tro.hide();
    this.menu.refresh();
    this.syncBanners();
    if (crates) this.notice(crates > 1 ? `${crates} crates added: open them in Crates` : 'Crate added: open it in Crates');
    if (shelf) {
      if (this.state === 'menu') this.menu.open('trophies');
    } else setTimeout(() => this.menuIdle(), 250);
  }

  /** Daten für das Pokal-Regal: Zähler, Verlauf (vom Server mit Punkten, sonst aus dem Spielstand), Serie, Bronze-Grenze */
  private shelfInfo() {
    const me = this.save.runs > 0 ? this.lb.meNow : null;
    const byDay = new Map<string, TrophyEntry>();
    for (const x of this.save.trophyLog) {
      const e = parseLog(x);
      if (e) byDay.set(e.day, e);
    }
    for (const e of me?.list ?? []) byDay.set(e.day, e);
    const list = [...byDay.values()].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)).slice(0, 30);
    const v = this.lb.peek('day');
    const cuts = v?.online ? v.cuts : undefined;
    const mine = !!this.lb.trophyKey && this.lb.trophyKey === this.lb.pub;
    const idx = v && mine ? v.rows.findIndex((r) => r.me) : -1;
    const rank = idx >= 0 ? idx + 1 : mine ? v?.me?.rank ?? 0 : 0;
    const tier = rank && cuts ? tierOf(rank, cuts) : 0;
    return { counts: this.save.trophies.slice(0, 3), list, streak: me?.streak ?? 0, bRank: cuts?.bRank ?? 20, rank, tier, left: fmtLeft(resetLeft(Date.now())) };
  }

  /** eigene Pokal-Zone in einer Tagesliste (0 = keine oder unbekannt) */
  private zoneOf(v: LbView | null): Tier {
    if (!v?.online || !v.cuts) return 0;
    const idx = v.rows.findIndex((x) => x.me);
    const rank = idx >= 0 ? idx + 1 : v.me?.rank ?? 0;
    return rank ? tierOf(rank, v.cuts) : 0;
  }

  private rebuildCourse() {
    this.course = new Course(this.dailySeed(this.palette), courseLength(this.save.runs));
    this.view.reset(this.course);
    this.loadGhosts();
    this.placeAtStart();
    let guard = 0;
    while (!this.view.ready(this.rider.pos.z) && guard++ < 80) this.view.update(this.rider.pos.z, 6);
  }

  // ---------------------------------------------------------------- Level, Missionen, Tagesbonus

  /** Belohnung gutschreiben: Punkte sofort, Kisten kommen in die Geschenk-Warteschlange */
  private grant(r: Reward, times = 1) {
    if (r.kind === 'points') this.save.points += r.n * times;
    else for (let i = 0; i < times; i++) this.save.gifts.push(r.id);
  }

  /**
   * Level-Belohnungen, die noch ausstehen: jedes Level genau einmal. Der Spielstand merkt sich das höchste bezahlte
   * Level (lvlPaid), denn Missionen geben ihre XP sofort und speichern sie: wer danach mitten im Lauf den Tab schließt,
   * hätte das Level, aber nie die Belohnung dazu. Gezahlt wird wie in 6.1.1 auf der Ergebnis-Karte.
   */
  private owedLevels() {
    const ups: { level: number; reward: Reward }[] = [];
    const to = levelOf(this.save.xp).level;
    for (let L = this.save.lvlPaid + 1; L <= to; L++) {
      const rw = levelReward(L);
      this.grant(rw);
      ups.push({ level: L, reward: rw });
    }
    this.save.lvlPaid = Math.max(this.save.lvlPaid, to);
    return ups;
  }

  /** Spielstände von vor 6.2 kennen das Feld nicht: dort gilt alles bis zum heutigen Level als bezahlt */
  private initLvlPaid() {
    if (!(this.save.lvlPaid >= 0)) this.save.lvlPaid = levelOf(this.save.xp).level;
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
    if (this.state !== 'menu' || this.fading || !this.ready || this.menu.busy || this.daily.open || this.tro.open) return;
    // 7.0: erst ein gewonnener Pokal (nach dem ersten Lauf), der Tagesbonus kommt nach dem Abholen
    if (this.trophyMoment()) return;
    // 7.4: das Upgrade "Longer runs" gibt es nicht mehr, die Flocken dafür sind schon gutgeschrieben (save.ts)
    if (this.save.runBack > 0) {
      this.daily.refund(this.save.runBack, () => {
        this.save.runBack = 0;
        this.persist();
        this.audio.buy();
        this.menu.refresh();
        this.syncBanners();
        this.menuIdle();
      });
      this.syncBanners();
      return;
    }
    const d = dailyState(this.save);
    // 5.5: Tagesbonus erst ab dem zweiten Spieltag (am ersten Tag nur fahren)
    if (d.ready && this.rodeOn === d.today && this.save.firstDay !== d.today) {
      this.daily.show(d.streak, this.ads.canReward);
      this.syncBanners();
    }
    // Geschenk-Kisten öffnen sich nicht mehr von selbst: sie warten im Kisten-Fach
  }

  /** Geschenk-Kiste aus dem Kisten-Fach öffnen */
  openGift(id: string) {
    const i = this.save.gifts.indexOf(id);
    const c = CRATES.find((x) => x.id === id);
    // während eine Kiste dreht, nimmt das Menü keine zweite an: dann darf auch kein Geschenk verbraucht werden
    if (i < 0 || !c || this.menu.rolling) return;
    this.save.gifts.splice(i, 1);
    this.persist();
    this.menu.openFree(c, 'Your gift: ');
  }

  private async claimDaily(double: boolean) {
    const d = dailyState(this.save);
    if (!d.ready) return this.daily.hide();
    if (double) {
      this.ads.clearBanner('menuAd');
      const ok = await this.ads.rewarded(() => {
        // Video lief erst nach der Wartezeit durch: doppelt abholen, oder die zweite Hälfte nachreichen
        if (dailyState(this.save).ready) return void this.claimDaily(false).then(() => this.lateDaily());
        this.lateDaily();
      });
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

  /** zweite Hälfte des Tagesbonus für ein Video, das erst nach der Wartezeit durchlief */
  private lateDaily() {
    const r = DAILY[dailyIndex(this.save.dailyStreak)];
    this.grant(r, 1);
    this.persist();
    this.menu.refresh();
    this.notice(`Video reward: ${r.kind === 'points' ? '+' : ''}${rewardText(r)}`);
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
    if (!this.ready || this.state === 'ride' || this.ads.adBusy) return;
    if (!hold) this.audio.unlock();
    // von der Bühne (oder vom Ladebild) auf die Piste: ein kurzer Schneeschleier verdeckt den Schnitt
    if (!document.body.classList.contains('riding')) $('wipe').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 480, easing: 'ease-in' });
    this.stage.leave(this.rider.rig, this.scene);
    this.buildStart();
    this.introHold = hold;
    this.state = 'ride';
    // nur der allererste Lauf fährt mit Hilfe, der zweite und dritte noch mit etwas
    this.rider.phys.help = this.rider.tricks.help = [1, 0.5, 0.25][this.save.runs] ?? 0;
    this.audio.setMusic('ride');
    this.menu.show(false);
    this.syncBanners();
    this.hud.show(true);
    document.body.classList.add('riding');
    this.input.enabled = true;
    this.input.reset();
    this.rider.phys.frozen = false;
    this.camRig.snap();
    if (!hold) this.dropIn();
    this.hud.worldCall(WORLDS[this.palette].name);
    this.ghostT = 0;
    this.ghostRec.reset();
    this.rec.reset();
    this.hud.setGhostDots(this.ghosts.dots);
    // neuer Lauf: Statistik und drei Ziele
    this.run = { pts: 0, goalPts: 0, bestTrick: '', bestTrickPts: 0, bestCombo: 0, topSpeed: 0, bails: 0, t: 0, flakes: 0, tricks: 0 };
    this.combo = { pts: 0, n: 0, timer: 0, names: new Map<string, number>() };
    this.hype = 0;
    this.endFire();
    this.finished = false;
    this.finishT = 0;
    this.endShown = false;
    this.doubled = false;
    this.swipeBuf = [];
    this.popReq = false;
    this.goals = new RunGoals(goalTier(this.save.goalsDone), Math.random);
    this.xpAtStart = this.save.xp;
    this.runMissions = [];
    this.sigRun.clear();
    this.sigFlakes = 0;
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
    } else if (isGolden(this.save.runs + 1)) {
      this.hud.showHint('<b>Golden run!</b> Every point counts twice', 3.5);
      document.body.classList.add('golden');
    } else if (this.save.runs === 1 || this.save.runs === 2) {
      // Lauf 2 und 3: doppelte XP ankündigen
      this.hud.showHint('2× XP this run!', 3);
    } else if (this.save.runs >= ROOKIE_LEN && (this.save.todayDay === localDay() ? ladderAt(this.save.todayRuns + 1) : null)) {
      const r = ladderAt(this.save.todayRuns + 1)!.r;
      this.hud.showHint(`Finish this run for ${r.kind === 'crate' ? `a free <b>${r.name}</b>` : `<b>+${fmt(r.n)}</b> flakes`}!`, 3.5);
    } else {
      // 7.2: freigeschalteter, noch nie gestandener Signature-Trick
      const sg = this.save.runs >= 3 ? sigTodo(levelOf(this.save.xp).level, this.save.sigs) : null;
      if (sg) this.hud.showHint(`Try <b>${sg.name}</b> ${recipeHtml(sg)} in one jump · <b>+${SIG_FIRST}</b>`, 4);
    }
  }

  setPaused(on: boolean) {
    if (on === this.paused || (on && (this.state !== 'ride' || this.finished))) return;
    // unter einer Werbung geht es nicht weiter (Tasten erreichen das Spiel auch dann)
    if (!on && this.ads.adBusy) return;
    if (on) Hud.fillGoals($('pauseGoals'), this.goals.list);
    this.paused = on;
    if (on) flushCloud(this.save);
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
    flushCloud(this.save);
    if (!this.finished) this.bankCombo();
    this.ads.gameplay(false);
    this.audio.whoosh();
    $('fade').classList.add('on');
    this.input.enabled = false;
    this.endShown = false;
    this.stopAuto();
    if (!again) this.chain = 0;
    this.syncBanners();
    setTimeout(() => {
      // hinter der Blende: eine An- oder Abmeldung während der Fahrt jetzt abgleichen
      this.relink();
      // jeder Lauf in der nächsten Welt
      this.stopRecap();
      this.applyPalette((this.palette + 1) % WORLDS.length);
      this.rebuildCourse();
      refillMissions(this.save);
      this.persist();
      this.state = 'menu';
      this.endFire();
      this.finished = false;
      $('runEnd').classList.add('hidden');
      this.hud.show(false);
      document.body.classList.remove('riding', 'golden');
      this.camRig.snap();
      $('fade').classList.remove('on');
      this.fading = false;
      // "Ride again": gleich los, sonst ins Menü
      if (again && !this.ads.adBusy) this.startRide();
      else {
        this.menu.show(true);
        this.syncBanners();
      }
    }, 380);
  }

  private wireRider() {
    const ph = this.rider.phys;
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
      if (this.firstMinute()) return this.saveRider();
      this.doBail('Slammed');
    };
    ph.onBonk = (kind) => {
      this.log({ ev: 'bonk', kind });
      this.audio.bonk();
      if (ph.speed > 7 && ph.bailT <= 0 && !this.firstMinute()) {
        this.doBail(kind === 'wall' ? 'Splat!' : 'Bonk!');
        return;
      }
      this.camRig.shake = 0.6;
      this.rider.rig.wobble = 0.6;
    };
  }
  private stuckT = 0;

  /** Fahrer an eine freie Stelle etwas weiter unten setzen. */
  private unstick() {
    const ph = this.rider.phys, c = this.course;
    const z = ph.pos.z + 12;
    const lim = c.lane(z) - 4;
    const u0 = Math.max(-lim, Math.min(lim, ph.pos.x - c.cx(z)));
    let best = u0;
    for (let i = 0; i < 40; i++) {
      const u = u0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 2;
      if (Math.abs(u) > lim) continue;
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
    // auf der Schanze (oder eben über die Kante, noch am Boden): merken und beim Absprung ausführen
    if (ph.atKicker) {
      if (this.swipeBuf.length < 3) this.swipeBuf.push({ s, t: this.t });
      return;
    }
    if (s === 'up') this.popReq = true;
  }

  private onLaunch(l: Launch) {
    this.log({ ev: 'launch', kind: l.kind, T: +l.T.toFixed(2), big: l.big, speed: +this.rider.phys.speed.toFixed(1) });
    if (this.rider.phys.rail) this.lastRailName = this.rider.phys.rail.name;
    this.rider.onLaunched(Math.random);
    this.rider.tricks.start(l, Math.random);
    this.recAir = this.rec.t;
    this.lastSize = l.size;
    this.input.air = true;
    // auf der Schanze gewischt: gilt jetzt
    const buf = this.swipeBuf;
    this.swipeBuf = [];
    for (const b of buf) if (this.t - b.t < 0.6) this.handleSwipe(b.s);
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
    // nach den ersten Läufen gibt es keine Zeitlupe mehr, nur noch die Tricks selbst
    if (this.save.runs >= 3) {
      this.save.tutAir = 7;
      return;
    }
    this.tutSlow = true;
    this.tutHold = 0;
    this.tutWait = 0;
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
    this.tutWait = 0;
    this.tutSkips = 0;
    this.tutShow();
    if (!this.tutNext()) this.tutEnd(1.1);
  }

  /** Wischer kam nicht: weiterfahren; nach zwei verpassten Sprüngen nur noch ein kurzer Hinweis */
  private tutSkip() {
    this.tutEnd();
    if (++this.tutSkips < 2) return;
    this.save.tutAir = 7;
    this.persist();
    this.hud.showHint(this.isTouch ? 'Tip: <b>swipe</b> in the air for tricks' : 'Tip: <kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> in the air for tricks', 3.5);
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
    const assist = this.firstMinute();
    const res = tr.plan ? tr.finish(l.impact, l.onLandingZone, assist, this.rider.phys.clean) : null;
    this.input.air = false;
    this.input.landed();
    this.hud.setLive('');
    if (this.tutSlow) this.tutEnd();
    else if ($('tutAir').classList.contains('fin')) this.tutEnd(0.4);
    // Board quer oder Salto nicht fertig: Sturz (quer nur, wenn man selbst gedreht hat)
    const le = this.rider.landingError();
    const err = Math.max(le.tilt, tr.usedSpin ? le.yaw : 0);
    if (res && !res.bail && err > 0.85 && !assist) {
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
      if (res.points > 0 && (res.degrees > 0 || res.flips > 0 || res.grabbed) && this.rec.t - this.recAir < 6) this.rec.events.push({ t0: this.recAir, t1: this.rec.t, pts: res.points, name: res.name });
      return;
    }
    if (res.small) return;
    const trick = res.degrees > 0 || res.flips > 0 || res.grabbed;
    this.addTrick(res.name, res.points, { perfect: res.perfect, big: res.degrees >= 720 || res.flips >= 2 || tr.launch?.big === true, small: !trick });
    if (trick && this.state === 'ride' && !this.finished) this.sigLand(res);
    if (this.rec.t - this.recAir < 6) {
      if (trick && res.points > 0) this.rec.events.push({ t0: this.recAir, t1: this.rec.t, pts: res.points, name: res.name });
      // auch ein Sprung ohne Trick kommt in den Recap, wenn er lang genug war (neue Spieler springen meist nur)
      else if (!trick && tr.t >= 0.55) this.rec.events.push({ t0: this.recAir, t1: this.rec.t, pts: res.points, name: tr.t >= 1.6 ? 'Huge Air' : 'Big Air', air: true });
    }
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

  /** 7.2: freigeschalteter Signature-Trick gestanden: Flocken (nicht für die Bestenliste) und ein goldener Ruf */
  private sigLand(r: { degrees: number; flips: number; grabbed: boolean }) {
    const s = sigMatch(levelOf(this.save.xp).level, r);
    if (!s || this.sigRun.has(s.id)) return;
    this.sigRun.add(s.id);
    const first = !this.save.sigs.includes(s.id);
    const n = first ? SIG_FIRST : SIG_AGAIN;
    if (first) this.save.sigs.push(s.id);
    this.save.points += n;
    this.sigFlakes += n;
    this.hud.sigCall(s.name, n, first);
    if (first) this.audio.goal();
    this.log({ ev: 'sig', id: s.id, first });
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

  /** 7.2: die erste Minute des allerersten Laufs kann man nicht verlieren (kein Sturz, Tricks werden zu Ende gedreht) */
  private firstMinute() {
    return this.save.runs === 0 && this.state === 'ride' && !this.finished && this.run.t < 60;
  }

  /** statt Sturz: kurz wackeln, etwas Tempo weg */
  private saveRider() {
    this.camRig.shake = 0.6;
    this.rider.rig.wobble = 1;
    this.rider.phys.vel.multiplyScalar(0.85);
  }

  private doBail(reason: string) {
    if (this.state === 'ride' && !this.finished) {
      const air = this.rec.t - this.recAir;
      this.rec.events.push({ t0: air < 4 ? this.recAir : this.rec.t - 0.9, t1: this.rec.t, pts: 0, name: 'Wipeout!', bail: true });
    }
    this.rider.bail();
    this.input.air = false;
    this.input.landed();
    this.hud.setLive('');
    if (!this.finished) {
      this.goals.bail();
      this.run.bails++;
    }
    // halbe Combo bleibt: ein Sturz kostet etwas, wirft aber nicht alles weg
    const full = this.combo.pts * this.comboMult();
    if (full > 0) {
      this.combo.pts *= 0.5;
      this.bankCombo();
    }
    this.hud.bail(reason, full);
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
    // vor dem Zeichnen: eine andere Auflösung leert die Zeichenfläche, danach schiene für ein Bild das Menübild durch
    this.trackFps(dtRaw);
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
        } else {
          target = 0.05;
          // nicht ewig warten: nach 2 s geht es normal weiter
          this.tutWait += dtReal;
          if (this.tutWait > 2) this.tutSkip();
        }
        // zu knapp vor dem Boden: weiter beim nächsten Sprung
        if (this.tutSlow && this.rider.tricks.left < 0.5) this.tutEnd();
      } else if (this.slow > 0 && p > 0.3 && p < 0.6) target = 0.6;
    }
    this.timeScale += (target - this.timeScale) * Math.min(1, dtReal * 10);
    const dt = dtReal * this.timeScale;
    this.t += dt;

    // Eingabe: Wischer zuerst (Tricks, Ollie), dann Lenken
    if (this.state === 'ride' && !this.finished && !this.paused) {
      this.input.air = ph.mode === 'air';
      // auf der Schanze zählen schnelle seitliche Wischer schon als Drehung (für den Absprung)
      this.input.ramp = ph.atKicker;
      for (const s of this.input.takeSwipes()) this.handleSwipe(s);
      this.rider.tricks.holdGrab(this.input.grabHeld);
    }
    let steer = this.input.steer;
    if (this.state === 'ride' && !this.finished && Math.abs(steer) < 0.05) steer = this.laneAssist();
    const inp = this.finished ? { steer: 0, pop: false, brake: true } : { steer, pop: this.popReq, brake: false };
    this.popReq = false;
    if (this.recap && this.state !== 'ride') this.stopRecap();
    if (this.replay && this.state !== 'menu') this.closeReplay();
    if (this.recap) this.tickRecap(dtReal);
    else this.rider.update(dt, inp, this.state === 'ride' ? 'ride' : 'menu');
    if (this.replay) this.tickReplay(dtReal);
    const onStage = this.state === 'menu' && !this.replay && !this.newcomer;
    if (onStage) this.stage.update(this.rider.rig, dtReal, COM);
    else if (!this.replay) this.stage.leave(this.rider.rig, this.scene);
    // im Recap steht die Figur (und alles um sie herum) an der Stelle des Clips; im Replay die des anderen Fahrers
    const pos = this.replay ? this.replay.rig.root.position : this.recap ? this.rider.rig.root.position : this.rider.pos;
    this.view.idle = this.state !== 'ride' || this.introHold;
    this.view.update(pos.z, 2, dtReal);
    this.tickMood(pos.z);
    // Aufnahme für den Recap (auch kurz nach dem Ziel, damit ein letzter Sprung ganz drauf ist)
    if (this.state === 'ride' && !this.recap && !this.introHold && (!this.finished || this.finishT < 1.2)) {
      const tr = this.rider.tricks;
      const rm = ph.bailT > 0.3 ? 'bail' : ph.mode === 'air' ? 'air' : ph.mode === 'grind' ? 'grind' : 'ride';
      this.rec.sample(dt, this.rider.rig.root, { mode: rm, grab: tr.plan?.grab ?? null, grabW: tr.grabWeight(), charge: ph.charge, lean: this.rider.lean, speed: ph.speed });
    }

    // Fahrgeräusche nur während der Fahrt (sonst liefen Schnee und Grind im Menü weiter)
    // 7.3.1: auch auf der Ergebnis-Karte kein Fahrtwind mehr (der Fahrer rollt dahinter nur noch aus)
    if (this.state !== 'ride' || this.paused || this.endShown) this.audio.quietRide();
    if (this.state === 'ride') {
      if (!this.finished && !this.introHold) {
        this.ghostT += dt;
        const ph = this.rider.phys;
        this.ghostRec.sample(this.ghostT, this.rider.rig.root, ph.bailT > 0.3 ? 'bail' : ph.mode === 'air' ? 'air' : ph.mode === 'grind' ? 'grind' : 'ride');
      }
      // allererster Lauf und "Drop in"-Pause: keine Ghosts, damit Neulinge nur sich selbst sehen
      if (this.finished || this.introHold || this.save.runs === 0) this.ghosts.hide();
      else {
        this.ghosts.update(this.ghostT, dt, this.camRig.cam.position);
        const fin = this.course.finish;
        this.hud.moveGhostDots(this.ghosts.positions().map((z) => z / fin));
      }
      this.rideFrame(dt, dtReal);
    } else {
      this.ghosts.hide();
      this.menuTick -= dtReal;
      if (this.menuTick <= 0 && this.ready) {
        this.menuTick = 0.5;
        this.updateFreeCrate();
      }
    }

    // Kamera, Licht, Himmel
    const fall = Math.atan2(this.course.cx(pos.z + 10) - this.course.cx(pos.z), 10);
    const pipeTag = ph.tag?.kind === 'pipe' || ph.tag?.kind === 'coping' || (ph.mode === 'air' && this.rider.tricks.plan?.kind === 'pipe');
    if (!this.recap && !this.replay) worldU.uRid.value.copy(pos);
    if (!this.recap && !this.replay) this.camRig.update({ pos, vel: ph.vel, mode: ph.mode, speed: ph.speed, fallYaw: fall, hub: this.state === 'menu', dt: dtReal, pipe: !!pipeTag, pipeU: ph.tag?.pc, turn: ph.mode === 'ground' ? ph.turnRate * ph.speed : 0, airTotal: ph.airTotal });
    this.sun.target.position.copy(pos);
    this.sun.position.copy(pos).addScaledVector(SUN_DIR, 70);
    this.sky.update(dtReal, this.camRig.cam.position);
    this.spray.update(dt, pos);
    this.trail.update(pos);
    this.streaks.update(dtReal, this.recap ? this.recap.rate * 14 : this.state === 'ride' ? ph.speed + (ph.boosting ? 8 : 0) : 0);
    this.hud.update(dtReal);
    this.flash = Math.max(0, this.flash - dtReal * 3);
    const blurK = this.state === 'ride' ? Math.max(0, Math.min(1, (ph.speed - 15) / 14)) * 0.85 + (1 - this.timeScale) * 0.4 + (ph.boosting ? 0.3 : 0) : 0;
    // im Menü, beim Warten am Start und im Bild des Losfahrens: Neues einmal unsichtbar zeichnen
    const ep = this.view.epoch + this.ghosts.epoch;
    if (ep !== this.warmed && this.ready && this.worldWarm && !this.recap && !this.replay && (this.state !== 'ride' || this.introHold || this.ghostT < 0.05)) {
      this.warmed = ep;
      this.warmDraw();
    }
    if ((window as unknown as { __noRender?: boolean }).__noRender) {
      /* Tests ohne Bild */
    } else if (this.replay) this.renderRecap($('rpCanvas') as HTMLCanvasElement);
    else if (this.recap) this.renderRecap();
    else {
      if (!onStage) this.blur.render(this.scene, this.camRig.cam, blurK, this.flash * 0.25);
      else if (this.stage.ready) this.blur.render(this.stage.scene, this.stage.cam, 0, 0);
      // bis dahin zeigt die Seite das Bild hinter der Zeichenfläche
      if (!this.drawn && (!onStage || this.stage.ready)) document.body.classList.toggle('drawn', (this.drawn = true));
      if (this.replayPend) this.startReplay(this.replayPend);
      // Recap: dieses Bild (Ziel) wird zum ruhigen Hintergrund, ab dem nächsten läuft das Video im Fenster
      if (this.recapPend) {
        const clips = this.recapPend;
        this.recapPend = null;
        if (this.state === 'ride' && this.endShown) this.startRecap(clips);
      }
    }
    if (import.meta.env.VITE_DEMO === '1' && this.isTouch) this.showFps(dtRaw);
  }

  /**
   * Ohne Finger/Taste fährt man geradeaus weiter, wohin man gelenkt hat. Nur kurz vor dem Waldrand dreht der
   * Fahrer sanft zurück. Im ersten Lauf (help) folgt er noch der Piste.
   */
  private laneAssist() {
    const ph = this.rider.phys;
    if (ph.mode !== 'ground' || ph.bailT > 0 || ph.speed < 4) return 0;
    const kind = ph.tag?.kind;
    if (kind === 'pipe' || kind === 'coping' || kind === 'ramp') return 0;
    const c = this.course;
    const z = ph.pos.z, u = ph.pos.x - c.cx(z);
    const lim = c.lane(z + 14) - (6 + 5 * ph.help);
    const wantU = Math.max(-lim, Math.min(lim, u));
    const over = Math.max(0, Math.abs(u) - lim) / 5;
    const gain = Math.max(ph.help, Math.min(1, over));
    if (gain <= 0) return 0;
    const look = 24;
    const want = Math.atan2(c.cx(z + look) + wantU - ph.pos.x, look);
    let d = want - Math.atan2(ph.vel.x, ph.vel.z);
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const st = Math.max(-0.6, Math.min(0.6, -d * 2.2)) * gain;
    return Math.abs(st) < 0.06 ? 0 : st;
  }

  private rideFrame(dt: number, dtReal: number) {
    // Videowand im Stadion; das Publikum springt bei Tricks höher
    this.view.score(this.run.pts + this.run.goalPts, this.finished ? 1.5 : this.rider.phys.mode === 'air' ? 1.3 : 0.55, dtReal);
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
      if (this.finishT > 0.8 && !this.endShown && !this.fading) this.showRunEnd();
      // automatisch weiterfahren, solange niemand den Endbildschirm anfasst
      if (this.endShown && !this.fading && this.autoT >= 0 && !document.hidden && !this.adOpen()) {
        this.autoT -= dtReal;
        const k = Math.min(1, 1 - this.autoT / AUTO_AGAIN);
        $('runAgainBtn').style.setProperty('--auto', String(k));
        if (this.recap) $('rcRing').style.strokeDashoffset = String(100 - k * 100);
        if (this.autoT <= 0) {
          this.stopAuto();
          this.rideAgain();
        }
      }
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
    const tierUp = this.hud.setCombo(this.combo.pts + grindLive, this.comboMult(this.combo.n + (grindLive ? 1 : 0)), this.combo.timer / COMBO_T);
    if (tierUp) this.audio.comboTier(tierUp);
    this.hud.setSpeed(ph.speed, ph.boosting);
    if (ph.mode === 'air') this.hud.setLive(this.rider.tricks.liveName());
    if (!this.endShown) this.audio.ride(ph.speed, ph.turnRate, grounded, ph.mode === 'grind', 1 - this.timeScale);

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
    for (const n of [1, 2, 3, 5, 7, 10]) if (this.save.runs >= n) this.funnel?.hit('run' + n);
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
    // jedes Level genau einmal bezahlt (lvlPaid), auch eines, das eine Mission in einem abgebrochenen Lauf gebracht hat
    const ups = this.owedLevels();
    // Tagesziel: 5 Abfahrten am Tag = Gratis-Kiste (Grund für noch ein paar Läufe und fürs Wiederkommen)
    const today = localDay();
    if (this.save.todayDay !== today) {
      this.save.todayDay = today;
      this.save.todayRuns = 0;
    }
    // 7.2: Tages-Leiter (3/6/10) erst nach der Rookie Road, damit es keine doppelten Belohnungen gibt
    const onRoad = this.save.runs <= ROOKIE_LEN;
    const runsToday = onRoad ? this.save.todayRuns : ++this.save.todayRuns;
    const lad = onRoad ? null : ladderAt(runsToday);
    if (lad) this.grant(lad.r);
    // Golden Run und Serie: Bonus-Flocken aufs Konto (der Wert für die Bestenliste bleibt gleich)
    const sessionRun = ++this.sessionRuns;
    const golden = isGolden(this.save.runs);
    void sessionRun;
    const streak = streakBonus(++this.chain);
    const goldBonus = golden ? total : 0;
    const streakPts = Math.round(total * streak);
    this.save.points += goldBonus + streakPts;
    // Rookie Road: feste Belohnungen auf dem Weg zu Lauf 10
    const rookie = rookieAt(this.save.runs);
    if (rookie) this.grant(rookie.r);
    this.persist();
    // 5.5: Ergebnis-Bildschirm aufgeräumt. Höchstens eine Belohnungszeile, die wichtigste zuerst.
    let reward: [string, string, string] | null = null;
    // (Rookie Road und Tages-Leiter zeigt die Leiter darunter)
    if (ups.length) {
      const u = ups[ups.length - 1];
      reward = ['', `Level ${u.level}`, rewardText(u.reward) + (u.reward.kind === 'crate' ? ' · open it in Crates' : '')];
    } else if (goldBonus > 0) reward = ['gold', 'Golden run', `+${fmt(goldBonus + streakPts)} bonus flakes`];
    else if (this.sigFlakes > 0) reward = ['sig', this.sigRun.size > 1 ? 'Signatures' : SIGS.find((x) => this.sigRun.has(x.id))!.name, `+${fmt(this.sigFlakes)} flakes`];
    // 7.2: neues Level schaltet einen Signature-Trick frei
    const newSig = ups.map((u) => sigsAt(u.level)[0]).filter(Boolean).pop() ?? null;
    this.showXp(before, after, this.save.xp - this.xpAtStart, ups, xpBoost, reward, newSig);
    // Leiter: Rookie Road (Lauf 1-10), danach jeden Tag 3/6/10
    this.renderLadder(onRoad, onRoad ? this.save.runs : runsToday, onRoad ? rookie : lad);
    $('runRookie').classList.add('hidden');
    if (rookie) {
      this.audio.goal();
      this.log({ ev: 'rookie', run: rookie.run });
    }
    if (lad) this.log({ ev: 'ladder', run: runsToday });
    this.showMissions();
    // knapp verpasst: eigener Rekord und der nächste Platz heute
    const near = $('runNear');
    near.innerHTML = '';
    // knapp am eigenen Rekord vorbei: groß und motivierend, aber nur wenn es wirklich knapp ist
    if (!best && prevBest > 0 && total < prevBest && total > 0 && prevBest - total <= prevBest * 0.35) this.nearLine(`Only <b>${fmt(prevBest - total)}</b> to beat your best!`);
    $('runRank').classList.add('hidden');
    // Ziel für den nächsten Lauf: immer eine konkrete Zahl, die knapp über dem Erreichten liegt
    const goal = this.save.bestRun > total ? this.save.bestRun : Math.ceil((total * 1.15 + 1) / 500) * 500;
    const goldNext = isGolden(this.save.runs + 1);
    this.goalLine(`Next run: beat <b>${fmt(goal)}</b>${goldNext ? ' · <b class="gold">Golden run</b>' : ''}`);
    const ghost = this.ghostRec.encode();
    if (ghost) saveOwnGhost(this.courseKey, total, ghost);
    // 7.0: Zone vor diesem Lauf merken (aus der zuletzt geladenen Tagesliste, ohne Anfrage): zeigt die Karte gleich eine
    // bessere, gibt es einen kurzen Klang
    const zday = dayKey(Date.now());
    if (this.zoneDay !== zday) {
      this.zoneDay = zday;
      this.zoneTop = 0;
    }
    const z0 = this.zoneOf(this.lb.peek('day'));
    if (z0 && (!this.zoneTop || z0 < this.zoneTop)) this.zoneTop = z0;
    this.zoneRung = false;
    this.lb.submit(total, r.t, { course: this.courseKey, ghost }).then(async () => {
      // 7.0: Kennung des Kontos für andere Geräte merken (kommt mit dem nächsten Speichern in den Spielstand des Kontos)
      const acct = this.lb.accountPub;
      if (acct && this.user && this.auth === null && this.save.trophyPub !== acct) this.save.trophyPub = acct;
      this.lbPanel.refresh();
      const v = await this.lb.view('day');
      if (!this.endShown || !v.online) return;
      this.showRank(v);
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
    $('runGoals').innerHTML = '';
    const dbl = $('doubleBtn') as HTMLButtonElement;
    dbl.classList.toggle('hidden', !this.ads.canReward || total <= 0);
    dbl.classList.remove('used');
    dbl.disabled = false;
    dbl.querySelector('span')!.textContent = 'Double it';
    dbl.querySelector('use')?.setAttribute('href', '#i-play');
    $('doubleAmt').textContent = fmt(total * 2);
    const again = $('runAgainBtn') as HTMLButtonElement;
    again.disabled = false;
    // Serie: nächster Lauf direkt hinterher gibt mehr Flocken (höchstens ×1,5)
    const nextMult = 1 + streakBonus(this.chain + 1);
    again.innerHTML = `<span>Ride again</span><small>×${nextMult.toFixed(1)}</small>`;
    if (streakPts > 0) this.streakLine(`Streak <b>×${(1 + streak).toFixed(1)}</b> · +${fmt(streakPts)} flakes`);
    this.autoT = AUTO_AGAIN;
    this.endAt = performance.now();
    this.endDown = false;
    again.style.setProperty('--auto', '0');
    again.classList.add('auto');
    $('runEnd').classList.remove('hidden');
    this.prepRecap(ups.length > 0 ? 1 : 0);
    this.countUp($('runTotal'), 0, total, Math.min(1.4, 0.5 + total / 20000));
    $('runNext').innerHTML = '';
    if (best) this.ads.happytime();
    this.syncBanners();
    ($('runAgainBtn') as HTMLButtonElement).focus({ preventScroll: true });
  }

  /**
   * Tasten auf dem Ergebnis-Bildschirm wie in 6.1.1: R fährt weiter, Enter drückt den Knopf mit dem Fokus, die
   * Leertaste (Sprungtaste) tut nichts, jede andere Taste hält das automatische "Ride again" an.
   * Neu: Liegt die Pause-Karte oder eine Werbung darüber, gehören die Tasten nicht dem Ergebnis.
   */
  private endKey(e: KeyboardEvent) {
    if (this.adOpen()) return;
    const k = e.key;
    if (k === 'r' || k === 'R') {
      if (this.state === 'ride' && !this.fading) this.rideAgain();
      return;
    }
    if (k === 'Enter' || k === ' ') return;
    // 7.0 (S3): eine gehaltene Taste (Wiederholung) und Fahrtasten in der ersten Sekunde nach dem Aufklappen halten den
    // Countdown nicht an: das sind Finger, die vom Zieleinlauf noch auf den Tasten liegen. Jede andere Taste wie bisher.
    if (e.repeat || (performance.now() - this.endAt < END_KEY_WAIT * 1000 && RIDE_KEYS.has(k.toLowerCase()))) return;
    this.stopAuto();
  }

  private streakLine(html: string) {
    const el = document.createElement('span');
    el.className = 'streak';
    el.innerHTML = html;
    // nur die erste Zeile ist zu sehen: knapp verpasst > Serie > nächstes Ziel
    const near = $('runNear');
    near.insertBefore(el, near.querySelector('.goal'));
  }

  // ---------------------------------------------------------------- Recap (7.2)

  /**
   * Recap vorbereiten (beim Erscheinen der Karte): Video-Fenster in die Karte setzen, wenn es Clips gibt und die Karte
   * dann noch ganz auf den Bildschirm passt (extra: Platz für Belohnungen, die erst gleich erscheinen).
   */
  private prepRecap(extra: number) {
    const box = $('rcBox'), card = box.parentElement!, host = $('runEnd');
    const hide = () => {
      box.classList.add('hidden');
      card.classList.remove('has-rc', 'rc-tight');
      box.style.height = '';
      box.style.maxWidth = '';
    };
    hide();
    if ((window as unknown as { __noRender?: boolean }).__noRender) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const clips = this.rec.pick();
    if (!clips.length) return;
    box.classList.remove('hidden', 'no-auto', 'cut');
    card.classList.add('has-rc');
    $('rcRing').style.strokeDashoffset = '100';
    // neben dem Inhalt (PC, quer) macht das Fenster die Karte nicht höher; oben drüber (hochkant) muss es passen:
    // erst die Karte straffen, dann das Fenster flacher machen, nur wenn gar kein Platz ist, ohne Recap
    if (getComputedStyle(box).position !== 'absolute') {
      const cs = getComputedStyle(host);
      const room = host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      // Platz-Plakette und Belohnungs-Zeilen kommen erst nach dem Messen dazu
      const later = () => (innerHeight > 520 ? 58 : 0) + (card.classList.contains('rc-tight') ? Math.ceil(extra / 2) : extra) * 34;
      const free = () => room - later() - (card.offsetHeight - box.offsetHeight);
      const want = box.offsetHeight;
      if (free() < want) card.classList.add('rc-tight');
      const h = Math.floor(Math.min(want, free()));
      if (h < 84) return hide();
      box.style.height = h + 'px';
      // 7.3.1: Video oben über die Karte (PC, Laptop): nicht flacher als etwa 2,3 : 1, dann lieber schmaler und mittig
      if (card.clientWidth > 460 && innerWidth > innerHeight) box.style.maxWidth = Math.round(h * 2.3) + 'px';
    } else if (card.clientWidth < 460) return hide();
    this.recapPend = clips;
  }

  /** Recap der besten Sprünge starten: eigene Kopie der Strecke (die echte ist hinter dem Fahrer schon abgebaut) */
  private startRecap(clips: Clip[]) {
    // Standbild vom Ziel als Hintergrund (direkt nach dem Zeichnen, sonst ist der Puffer leer)
    const gl = this.renderer.domElement;
    const st = $('rcStill') as HTMLCanvasElement;
    st.width = Math.max(2, Math.round(gl.width / 2));
    st.height = Math.max(2, Math.round(gl.height / 2));
    st.getContext('2d')!.drawImage(gl, 0, 0, st.width, st.height);
    st.classList.remove('hidden');
    // alles muss fertig sein, bevor "Ride again" von selbst startet
    const budget = AUTO_AGAIN - 1;
    let dur = clips.map((c) => Math.max(1.1, Math.min(2.3, (c.b - c.a) * 0.9)));
    const sum = dur.reduce((x, y) => x + y, 0);
    if (sum > budget) dur = dur.map((d) => (d * budget) / sum);
    const course = new Course(this.course.seed, this.course.finish);
    this.view.reset(course);
    this.recap = { clips, dur, i: -1, u: 0, hold: 0, course, landed: false, shake: 0, a0: 0, fov: 52, rate: 1, pts: 0, look: new THREE.Vector3(), camFix: new THREE.Vector3() };
    this.cutTo(0);
  }

  /** ein Bild Recap: nur das kleine Fenster wird gezeichnet (unten links im großen Bild) und hinüberkopiert */
  private renderRecap(cv = $('rcCanvas') as HTMLCanvasElement) {
    const ring = cv.id === 'rcCanvas';
    const r = cv.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return;
    const R = this.renderer;
    const pr = R.getPixelRatio();
    const gl = R.domElement;
    const w = Math.min(gl.width, Math.round(r.width * pr)), h = Math.min(gl.height, Math.round(r.height * pr));
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
      // Ring um das Fenster (Attribute statt CSS-Geometrie, das kann nicht jeder Browser)
      if (ring) for (const el of $('rcBox').querySelectorAll('.rc-ring rect')) {
        el.setAttribute('x', '3');
        el.setAttribute('y', '3');
        el.setAttribute('width', String(Math.max(1, r.width - 6)));
        el.setAttribute('height', String(Math.max(1, r.height - 6)));
        el.setAttribute('rx', String(Math.max(4, parseFloat(getComputedStyle($('rcBox')).borderTopLeftRadius) - 3)));
      }
    }
    const cam = this.camRig.cam;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const size = R.getSize(this.rcV2);
    R.setRenderTarget(null);
    R.setScissorTest(true);
    R.setViewport(0, 0, w / pr, h / pr);
    R.setScissor(0, 0, w / pr, h / pr);
    R.render(this.scene, cam);
    R.setScissorTest(false);
    R.setViewport(0, 0, size.x, size.y);
    cv.getContext('2d')!.drawImage(gl, 0, gl.height - h, w, h, 0, 0, w, h);
  }

  /** 7.3: Replay öffnen (Klick in der Bestenliste); gezeichnet wird ab dem nächsten Bild, nach dem Standbild */
  openReplay(r: ReplayRow) {
    if (this.state !== 'menu' || !this.ready || this.replay || this.replayPend || this.menu.busy || this.ads.adBusy) return;
    this.audio.click();
    this.replayPend = r;
  }

  private startReplay(r: ReplayRow) {
    this.replayPend = null;
    const pl = GhostPlayer.from(r.data);
    if (!pl || pl.dur < 3) {
      this.notice('Replay not available');
      return;
    }
    // Standbild vom Menü als Hintergrund (direkt nach dem Zeichnen, sonst ist der Puffer leer)
    const gl = this.renderer.domElement;
    const st = $('rpStill') as HTMLCanvasElement;
    st.width = Math.max(2, Math.round(gl.width / 2));
    st.height = Math.max(2, Math.round(gl.height / 2));
    st.getContext('2d')!.drawImage(gl, 0, 0, st.width, st.height);
    // Strecke wie bei diesem Fahrer: gleiche Tagesstrecke, Länge nach seinem Ziel (nur das Ende hängt davon ab)
    const finish = lengthOf(pl.lastZ) ?? Math.max(this.course.finish, Math.ceil(pl.lastZ));
    const course = new Course(this.course.seed, finish);
    this.view.reset(course);
    this.camRig.setCourse(course);
    const rig = (this.rpRig ??= new RiderRig());
    const col = r.me ? 0xff2e88 : [0xffd21f, 0xdfe7f1, 0xf0a868][r.rank - 1] ?? 0x21d4fd;
    rig.setOutfit({ kind: 'outfit', id: '', name: '', rarity: 'common', jacket: col, pants: 0x1d2440, helmet: col, goggles: 0x1d2440, trim: 0xffffff });
    this.scene.add(rig.root);
    this.rider.rig.root.visible = false;
    this.trail.clear();
    this.replay = { pl, clips: [], ci: 0, ct: 0, el: 0, len: 0, full: false, course, rig, row: r, done: false };
    this.replayMode(false, true);
    // Kopf: Platz, Name, Punkte
    const rk = $('rpRank');
    rk.textContent = String(r.rank);
    rk.className = r.rank <= 3 ? 'r' + r.rank : '';
    $('rpName').textContent = r.me ? `${r.name} (you)` : r.name;
    $('rpScore').textContent = fmt(r.score);
    $('lbReplay').classList.remove('hidden');
    $('menu').inert = true;
    $('rpClose').focus({ preventScroll: true });
  }

  /** 7.3.1: Highlights (bester Zusammenschnitt) oder ganzer Lauf; startet von vorn */
  private replayMode(full: boolean, first = false) {
    const rp = this.replay;
    if (!rp || (!first && rp.full === full)) return;
    if (!first) this.audio.click();
    rp.full = full;
    rp.clips = full ? [[0, Math.max(0.5, rp.pl.dur - 0.05)]] : rp.pl.highlights(REPLAY_LEN, 4);
    rp.len = rp.clips.reduce((n, [a, b]) => n + b - a, 0);
    $('rpHi').setAttribute('aria-pressed', String(!full));
    $('rpFull').setAttribute('aria-pressed', String(full));
    this.restartReplay(!first);
  }

  /** Replay von vorn (neue Kopie der Strecke, wenn sie hinter uns schon abgebaut ist) */
  private restartReplay(fresh: boolean) {
    const rp = this.replay!;
    if (fresh) {
      rp.course = new Course(rp.course.seed, rp.course.finish);
      this.view.reset(rp.course);
      this.camRig.setCourse(rp.course);
    }
    rp.el = 0;
    rp.done = false;
    $('rpAgain').classList.add('hidden');
    ($('rpBar') as HTMLElement).style.width = '0%';
    this.replayClip(0);
  }

  /** zum Anfang von Clip i springen: Strecke dort aufbauen, Kamera neu, kurzer Blitz beim Schnitt */
  private replayClip(i: number) {
    const rp = this.replay!;
    rp.ci = i;
    rp.ct = 0;
    rp.pl.pose(rp.clips[i][0], rp.rig.root);
    const z = rp.rig.root.position.z;
    let guard = 0;
    while (!this.view.ready(z) && guard++ < 80) this.view.update(z, 6);
    this.camRig.snap();
    this.trail.clear();
    const fr = $('rpCanvas').parentElement!;
    fr.classList.remove('cut');
    if (i > 0) {
      void fr.offsetWidth;
      fr.classList.add('cut');
    }
    $('rpTag').textContent = rp.full || rp.clips.length < 2 ? '' : `${i + 1} / ${rp.clips.length}`;
  }

  /** ein Bild Replay: Figur nach der Linie, Kamera wie im Lauf */
  private tickReplay(dt: number) {
    const rp = this.replay!;
    if (!rp.done) {
      rp.ct += dt;
      rp.el = Math.min(rp.len, rp.el + dt);
      const [a, b] = rp.clips[rp.ci];
      if (a + rp.ct >= b) {
        if (rp.ci + 1 < rp.clips.length) this.replayClip(rp.ci + 1);
        else {
          rp.ct = b - a;
          rp.el = rp.len;
          rp.done = true;
          $('rpAgain').classList.remove('hidden');
        }
      }
    }
    const t = rp.clips[rp.ci][0] + rp.ct;
    const root = rp.rig.root;
    const mode = rp.pl.pose(t, root);
    const v = rp.pl.vel(t, this.rpV);
    const speed = v.length();
    rp.rig.update(dt, { mode, grab: null, grabW: 0, charge: 0, lean: 0, speed });
    const p = root.position;
    const tag = rp.course.tag(p.x, p.z);
    const fall = Math.atan2(rp.course.cx(p.z + 10) - rp.course.cx(p.z), 10);
    worldU.uRid.value.copy(p);
    this.camRig.update({ pos: p, vel: v, mode: mode === 'air' ? 'air' : mode === 'grind' ? 'grind' : 'ground', speed, fallYaw: fall, hub: false, dt, pipe: tag?.kind === 'pipe' || tag?.kind === 'coping', pipeU: tag?.pc, turn: 0, airTotal: 0 });
    ($('rpBar') as HTMLElement).style.width = `${((rp.el / rp.len) * 100).toFixed(1)}%`;
    if (rp.full) {
      const mm = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
      $('rpTag').textContent = `${mm(t)} / ${mm(rp.pl.dur)}`;
    }
  }

  private againReplay() {
    if (!this.replay) return;
    this.audio.click();
    this.restartReplay(true);
  }

  closeReplay() {
    this.replayPend = null;
    $('lbReplay').classList.add('hidden');
    $('menu').inert = false;
    const rp = this.replay;
    if (!rp) return;
    this.replay = null;
    this.scene.remove(rp.rig.root);
    this.rider.rig.root.visible = true;
    const cam = this.camRig.cam;
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
    this.view.reset(this.course);
    this.camRig.setCourse(this.course);
    this.trail.clear();
    let guard = 0;
    while (!this.view.ready(this.rider.pos.z) && guard++ < 80) this.view.update(this.rider.pos.z, 6);
  }

  private stopRecap() {
    this.recapPend = null;
    $('rcBox').classList.add('hidden');
    $('rcBox').parentElement!.classList.remove('has-rc');
    $('rcStill').classList.add('hidden');
    if (!this.recap) return;
    this.recap = null;
    const cam = this.camRig.cam;
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
  }

  /** harter Schnitt auf Clip i: Welt dort aufbauen (hinter dem weißen Blitz), Kamera wählen, Titel einknallen */
  private cutTo(i: number) {
    const rc = this.recap!;
    if (i >= rc.clips.length) i = 0;
    // zurück zum ersten Clip: die Kopie der Strecke ist hinter uns schon abgebaut, also neu
    if (i === 0 && rc.i >= 0) {
      rc.course = new Course(this.course.seed, this.course.finish);
      this.view.reset(rc.course);
    }
    rc.i = i;
    rc.u = 0;
    rc.hold = 0;
    rc.landed = false;
    const c = rc.clips[i];
    const root = this.rider.rig.root;
    // Landestelle und Richtung (für die feste Kamera)
    this.rec.pose(c.t1, root, this.rcQa, this.rcQb);
    const land = this.rcW.copy(root.position);
    const dir = this.rec.vel(c.t1, this.rcV).setY(0);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    dir.normalize();
    const side = Math.random() < 0.5 ? 1 : -1;
    rc.camFix.set(land.x + dir.z * 4.6 * side + dir.x * 3, 0, land.z - dir.x * 4.6 * side + dir.z * 3);
    rc.camFix.y = rc.course.ground(rc.camFix.x, rc.camFix.z) + 0.9;
    rc.a0 = Math.atan2(-dir.x, -dir.z) + side * 1.2;
    this.rec.pose(c.a, root, this.rcQa, this.rcQb);
    const z = root.position.z;
    let guard = 0;
    while (!this.view.ready(z) && guard++ < 40) this.view.update(z, 6);
    rc.look.copy(root.position);
    rc.fov = 58;
    // Titel und Zähler
    const box = $('rcBox');
    box.classList.toggle('bail', !!c.bail);
    $('rcN').textContent = rc.clips.length > 1 ? `${i + 1}/${rc.clips.length}` : '';
    $('rcName').textContent = c.name;
    $('rcPts').textContent = c.bail ? '' : c.kmh ? `${c.kmh} km/h` : c.air ? `${(c.t1 - c.t0).toFixed(1)}s air` : '+0';
    rc.pts = -1;
    box.classList.remove('cut');
    void box.offsetWidth;
    box.classList.add('cut');
    this.audio.whoosh();
  }

  /** ein Bild Recap: Zeitrampe (schnell rein, Zeitlupe in der Luft, schnell raus), Kamera je nach Clip */
  private tickRecap(dt: number) {
    const rc = this.recap!;
    if (rc.u >= 1) {
      rc.hold += dt;
      const last = rc.i === rc.clips.length - 1;
      // nach dem letzten Clip: stehen bleiben, bis "Ride again" startet; ohne Countdown von vorn
      if (!last && rc.hold > 0.02) this.cutTo(rc.i + 1);
      else if (last && this.autoT < 0 && rc.hold > 0.9) this.cutTo(0);
    }
    const c = rc.clips[rc.i];
    const D = rc.dur[rc.i];
    const A = 0.75, TAU = Math.PI * 2;
    if (rc.u < 1) rc.u = Math.min(1, rc.u + dt / D);
    const u = rc.u;
    const f = u + (A * Math.sin(TAU * u)) / TAU;
    rc.rate = rc.u >= 1 ? 0 : ((1 + A * Math.cos(TAU * u)) * (c.b - c.a)) / D;
    const t = c.a + (c.b - c.a) * f;
    const root = this.rider.rig.root;
    const pose: RecapPose = this.rec.pose(t, root, this.rcQa, this.rcQb);
    this.rider.rig.update(dt * Math.min(1.6, Math.max(0.15, rc.rate)), pose);
    const p = root.position;
    // Landung im Clip: Stoß, Schnee, Bild-Ruck
    if (!rc.landed && t >= c.t1 && !c.kmh) {
      rc.landed = true;
      rc.shake = c.bail ? 1 : 0.7;
      rc.fov += 10;
      const v = this.rec.vel(t, this.rcV);
      this.spray.emit(p, new THREE.Vector3(v.x * 0.2, 3.5, v.z * 0.2), 5, c.bail ? 30 : 22, 1.1);
      if (c.bail) this.audio.bail();
      else this.audio.land(0.8);
    }
    // Punkte zählen bis zur Landung hoch
    if (!c.bail && !c.kmh && !c.air) {
      const k = Math.min(1, (t - c.a) / Math.max(0.2, c.t1 - c.a));
      const n = Math.round((c.pts * k) / 10) * 10;
      if (n !== rc.pts) {
        rc.pts = n;
        $('rcPts').textContent = '+' + fmt(n);
      }
    }
    // Kamera
    worldU.uRid.value.copy(p);
    const cam = this.camRig.cam;
    const want = this.rcW;
    const dir = this.rec.vel(t, this.rcV).setY(0);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    dir.normalize();
    const first = u < 0.001 && rc.hold === 0;
    let base = 52;
    if (c.cam === 0) {
      // Kreisfahrt um den Fahrer
      const a = rc.a0 + u * 1.3 + rc.hold * 0.25;
      const d = cam.aspect < 1 ? 8.5 : 5.8;
      want.set(p.x + Math.sin(a) * d, p.y + 1.7, p.z + Math.cos(a) * d);
    } else if (c.cam === 1) {
      // feste Kamera neben der Landung: der Fahrer fliegt durchs Bild
      want.copy(rc.camFix);
      // wie eine TV-Kamera: weit weg eng gezoomt, der Fahrer bleibt etwa gleich groß
      base = Math.max(18, Math.min(58, (2 * Math.atan(2.9 / Math.max(1, want.distanceTo(p))) * 180) / Math.PI));
    } else {
      // dicht hinterher
      want.set(p.x - dir.x * 4.4 + dir.z * 1.2, p.y + 2, p.z - dir.z * 4.4 - dir.x * 1.2);
      base = 60;
    }
    const gy = rc.course.ground(want.x, want.z) + 1;
    if (want.y < gy) want.y = gy;
    if (first || c.cam !== 2) cam.position.copy(want);
    else cam.position.lerp(want, Math.min(1, dt * 12));
    if (rc.shake > 0) {
      const s = rc.shake * 0.22;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      rc.shake = Math.max(0, rc.shake - dt * 3.5);
    }
    rc.look.lerp(this.rcV.copy(p).setY(p.y + 0.5), first ? 1 : Math.min(1, dt * 16));
    cam.lookAt(rc.look);
    rc.fov += (base - rc.fov) * Math.min(1, dt * 5);
    cam.fov = rc.fov;
    cam.updateProjectionMatrix();
  }

  /** Countdown fürs automatische Weiterfahren abbrechen */
  private stopAuto() {
    this.autoT = -1;
    $('rcBox').classList.add('no-auto');
    $('runAgainBtn').classList.remove('auto');
  }

  /** läuft gerade eine Werbung oder ein anderes Fenster über dem Endbildschirm? */
  private adOpen() {
    return this.paused || this.ads.adBusy || ['crate', 'panel', 'daily', 'trophy'].some((id) => !$(id).classList.contains('hidden'));
  }

  private goalLine(html: string) {
    const el = document.createElement('span');
    el.className = 'goal';
    el.innerHTML = html;
    $('runNear').appendChild(el);
  }

  /** Platz in der Tages-Bestenliste, groß, mit dem Abstand zum nächsten Platz */
  private showRank(v: LbView) {
    const el = $('runRank');
    const idx = v.rows.findIndex((x) => x.me);
    const rank = idx >= 0 ? idx + 1 : v.me?.rank ?? 0;
    const mine = idx >= 0 ? v.rows[idx].score : v.me?.score ?? 0;
    if (!rank) return el.classList.add('hidden');
    // 7.0: mit Pokal-Grenzen (neuer Server) Zone, nächste Grenze und Restzeit, in denselben zwei Zeilen der Pille
    if (v.cuts && this.save.runs > 0) {
      const l = rankLines(rank, mine, v.cuts, resetLeft(Date.now()));
      el.innerHTML = `<span class="rk-pos"><small>#</small>${rank}</span><span class="rk-txt"><em>${l.em}</em><span>${l.sub}</span></span>`;
      el.classList.toggle('first', rank === 1);
      el.classList.add('tro');
      el.dataset.tier = String(l.tier);
      el.classList.remove('hidden');
      this.lbPanel.bRank = v.cuts.bRank;
      // neue, bessere Zone als vor dem Lauf: kurzer, leiser Klang, einmal je Lauf
      if (l.tier && (!this.zoneTop || l.tier < this.zoneTop)) {
        if (!this.zoneRung && this.zoneDay === dayKey(Date.now())) this.audio.zone();
        this.zoneRung = true;
        this.zoneTop = l.tier;
      }
      this.funnel?.hit('trophy_shown');
      requestAnimationFrame(() => this.refitRecap());
      return;
    }
    if (el.classList.contains('tro')) {
      el.classList.remove('tro');
      delete el.dataset.tier;
    }
    let sub: string;
    if (rank === 1) sub = v.rows.length > 1 ? `<b>${fmt(mine - v.rows[1].score)}</b> ahead of #2` : 'Top of the hill!';
    else if (rank <= 10) sub = `<b>${fmt(v.rows[rank - 2].score - mine + 1)}</b> to pass #${rank - 1}`;
    else if (v.rows.length >= 10) sub = `<b>${fmt(v.rows[9].score - mine + 1)}</b> to reach the top 10`;
    else sub = 'Ride again to climb!';
    el.innerHTML = `<span class="rk-pos"><small>#</small>${rank}</span><span class="rk-txt"><em>${rank === 1 ? 'You lead today!' : 'Today'}</em><span>${sub}</span></span>`;
    el.classList.toggle('first', rank === 1);
    el.classList.remove('hidden');
    requestAnimationFrame(() => this.refitRecap());
  }

  /** kam nachträglich etwas in die Karte (Platz-Plakette) und sie passt hochkant nicht mehr: Recap-Fenster flacher */
  private refitRecap() {
    const box = $('rcBox'), host = $('runEnd');
    if (box.classList.contains('hidden') || getComputedStyle(box).position === 'absolute') return;
    const over = host.scrollHeight - host.clientHeight;
    if (over > 0) {
      const h = Math.max(80, box.offsetHeight - over - 2);
      box.style.height = h + 'px';
      if (box.style.maxWidth) box.style.maxWidth = Math.round(h * 2.3) + 'px';
    }
  }

  private nearLine(html: string) {
    const el = document.createElement('span');
    el.innerHTML = html;
    $('runNear').appendChild(el);
  }

  /** XP-Leiste auf dem Ergebnis-Bildschirm, mit Level-Aufstieg und Belohnung */
  private showXp(before: { level: number; into: number; need: number }, after: { level: number; into: number; need: number }, gain: number, ups: { level: number; reward: Reward }[], boost = false, reward: [string, string, string] | null = null, sig: SigTrick | null = null) {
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
    const addReward = () => {
      if (!reward) return;
      const li = document.createElement('li');
      li.className = reward[0];
      li.innerHTML = `<b></b><span></span>`;
      li.querySelector('b')!.textContent = reward[1];
      li.querySelector('span')!.textContent = reward[2];
      ups$.appendChild(li);
      if (sig) {
        const nl = document.createElement('li');
        nl.className = 'sig new';
        nl.innerHTML = `<b>New trick</b><span>${sig.name}</span><i>${recipeHtml(sig)}</i>`;
        // neuer Trick vor der Level-Belohnung: das Level steht schon im Abzeichen, auf der Karte ist nur eine Zeile
        ups$.prepend(nl);
      }
    };
    if (!ups.length) addReward();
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
          addReward();
        }, 650);
      } else toEnd();
    }, 450);
  }

  /**
   * 7.2: Leiter auf der Ergebnis-Karte. Knoten für jede Belohnung, der Balken füllt sich vom letzten Stand bis heute,
   * ein gerade erreichter Knoten leuchtet auf.
   */
  private renderLadder(road: boolean, n: number, hit: { run: number; r: Reward } | null) {
    const st = road ? ROOKIE : LADDER;
    const len = road ? ROOKIE_LEN : LADDER_LEN;
    const next = st.find((x) => x.run > n) ?? null;
    const el = $('runToday');
    // Knoten gleichmäßig verteilt (sonst kleben 2 und 3 auf der Rookie Road aneinander), dazwischen linear
    const pct = (k: number) => {
      k = Math.max(0, Math.min(k, len));
      let r0 = 0;
      for (let i = 0; i < st.length; i++) {
        const r1 = st[i].run;
        if (k <= r1) return ((i + (k - r0) / (r1 - r0)) / st.length) * 100;
        r0 = r1;
      }
      return 100;
    };
    const ico = (r: Reward) => (r.kind === 'crate' ? '<i class="ic ic-box" aria-hidden="true"></i>' : '');
    let msg: string;
    if (hit) msg = `<b class="got">${rewardText(hit.r)}</b>${hit.r.kind === 'crate' ? ' · open it in Crates' : ''}`;
    else if (next) msg = `${next.run - n} more: <b>${rewardText(next.r)}</b>`;
    else msg = road ? 'Done!' : 'All done · new one tomorrow';
    const nodes = st
      .map((x) => {
        const c = x.run < n || (x.run === n && !hit) ? 'got' : x.run === n ? 'got hit' : x === next ? 'next' : '';
        return `<span class="ld-node ${c}" style="left:${pct(x.run)}%"><i>${c.startsWith('got') ? '<svg aria-hidden="true"><use href="#i-check"/></svg>' : x.run}</i><small>${ico(x.r)}${rewardShort(x.r)}</small></span>`;
      })
      .join('');
    // 7.2.2: auf der Karte nur, wenn dieser Lauf eine Stufe holt (sonst ist die Karte zu voll)
    el.className = 'e-ladder' + (road ? ' road' : '') + (!next && !hit ? ' done' : '') + (hit ? ' hit' : '');
    el.innerHTML = `<div class="ld-top"><b>${road ? 'Rookie road' : "Today's ladder"}</b><span>${msg}</span></div>
      <div class="ld-track"><div class="ld-bar"><em style="transform:scaleX(${pct(n - 1) / 100})"></em></div>${nodes}<span class="ld-you" style="left:${pct(n)}%"></span></div>`;
    const fill = el.querySelector('.ld-bar em') as HTMLElement;
    const you = el.querySelector('.ld-you') as HTMLElement;
    you.style.left = pct(n - 1) + '%';
    setTimeout(() => {
      fill.style.transform = `scaleX(${pct(n) / 100})`;
      you.style.left = pct(n) + '%';
    }, 500);
  }

  /** Missionen, die in diesem Lauf fertig wurden */
  private showMissions() {
    const el = $('runMissions');
    el.innerHTML = '';
    const ms = this.runMissions;
    if (!ms.length) return;
    const li = document.createElement('li');
    li.innerHTML = `<b>✓ Mission${ms.length > 1 ? 's' : ''}</b><span></span><em>+${fmt(ms.reduce((a, m) => a + missionReward(m), 0))}</em>`;
    li.querySelector('span')!.textContent = ms.length > 1 ? `${ms.length} done` : missionText(ms[0]);
    el.appendChild(li);
  }

  private countUp(el: HTMLElement, from: number, to: number, secs: number) {
    const t0 = performance.now();
    let lastTick = 0;
    const step = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - t0) / (secs * 1000)));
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
    const a = this.fpsAcc;
    // beim Warten am Start und in den ersten Sekunden wird noch gebaut und geladen: das zählt nicht
    if (this.state !== 'ride' || this.paused || this.introHold || this.run.t < 1.5) {
      a.t = a.n = 0;
      return;
    }
    if (dt > 0.25) return;
    a.t += dt;
    a.n++;
    if (a.t < 2) return;
    const fps = a.n / a.t;
    this.fpsAcc = { t: 0, n: 0 };
    if (this.fpsLock) return;
    // Schon gesenkt, aber kein Bild mehr pro Sekunde gewonnen, und zwar bei ruhigen 30: das Gerät deckelt selbst
    // (Stromsparmodus). Dann zurück zum schönen Bild und nicht weiter abbauen.
    if (this.fpsWas && Math.abs(fps - 30) < 1.6 && Math.abs(this.fpsWas - 30) < 1.6 && ++this.fpsSame >= 2) {
      this.fpsLock = true;
      this.setQuality(this.isTouch ? 1 : 2, 0);
      return;
    }
    if (fps >= 48) return;
    this.fpsWas = fps;
    // erst die Auflösung in kleinen Schritten, dann Sichtweite, Unschärfe und Schatten
    if (this.resStep < 2 && this.quality > 0 && window.devicePixelRatio > 1.05) this.setQuality(this.quality, this.resStep + 1);
    else if (this.quality > -1) this.setQuality(this.quality - 1, 2);
  }
  /** nur im Vorschau-Artefakt auf dem Handy: Bilder pro Sekunde, tiefster Wert dieser Fahrt, Qualitätsstufe */
  private showFps(dt: number) {
    const f = this.fpsUi;
    if (this.state !== 'ride' || this.introHold) f.low = 999;
    f.t += dt;
    f.n++;
    if (f.t < 1) return;
    const v = Math.round(f.n / f.t);
    f.t = f.n = 0;
    if (this.state === 'ride' && !this.introHold && !this.finished) f.low = Math.min(f.low, v);
    if (!f.el) {
      f.el = document.body.appendChild(document.createElement('div'));
      f.el.style.cssText = 'position:fixed;right:8px;bottom:4px;z-index:9;font:700 11px Nunito,sans-serif;color:#fff;text-shadow:0 1px 2px #1b1446;pointer-events:none';
    }
    f.el.textContent = `${v} fps${f.low < 999 ? `, lowest ${f.low}` : ''}, detail ${this.quality}.${2 - this.resStep}`;
  }
  private fpsUi: { t: number; n: number; low: number; el?: HTMLElement } = { t: 0, n: 0, low: 999 };
  private fpsWas = 0;
  private fpsSame = 0;
  private fpsLock = false;
  private resStep = 0;

  private setQuality(q: number, res: number) {
    const was = this.quality;
    this.quality = q;
    this.resStep = res;
    if (q !== was) this.view.setDetail(q);
    this.blur.enabled = q === 2;
    const full = Math.min(window.devicePixelRatio, this.isTouch ? 1.5 : 2);
    this.renderer.setPixelRatio(q < 0 ? 0.75 : q === 0 ? Math.min(1, full) : Math.max(1, full * [1, 0.86, 0.72][res]));
    const sh = q < 0 ? 512 : q === 0 || this.isTouch ? 1024 : 2048, S = this.sun.shadow;
    if (S.mapSize.x !== sh) {
      S.mapSize.set(sh, sh);
      S.map?.dispose();
      S.map = null;
    }
    this.resize();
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

  /** Grafik verloren (main.ts): eine laufende Fahrt anhalten, die Pause-Karte wartet */
  contextLost() {
    if (this.state === 'ride' && !this.fading) this.setPaused(true);
  }

  private expose() {
    // für automatische Tests: nur im Entwicklungs-Server oder in eigens gebauten Test-Builds
    if (!import.meta.env.DEV && import.meta.env.VITE_EXPOSE !== '1') return;
    (window as unknown as { __game: Game }).__game = this;
  }
}

export { CRATES, RARITIES };

// ---------------------------------------------------------------- eigene Ghosts (lokal, nur heutige Strecken)

const GHOST_KEY = 'shred-park-ghosts' + ((import.meta.env.VITE_SAVE_SUFFIX as string | undefined) || '');

/** nur im Vorschau-Build: 10 aufgezeichnete Testspieler statt echter Ghosts vom Server */
const DEMO_GHOSTS = !!import.meta.env.VITE_DEMO_GHOSTS;
const DEMO_COURSE = '2026-12-22:1';
let demoCache: { name: string; score: number; data: string }[] | null = null;
async function demoGhosts() {
  if (demoCache) return demoCache;
  try {
    const res = await fetch('./demo-ghosts.json');
    demoCache = res.ok ? await res.json() : [];
  } catch {
    demoCache = [];
  }
  return demoCache!;
}

function ownGhosts(): Record<string, { s: number; d: string }> {
  try {
    const d = JSON.parse(localStorage.getItem(GHOST_KEY) || '{}');
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}

/** letzten eigenen Lauf auf dieser Tagesstrecke merken (ältere Tage fallen weg) */
function saveOwnGhost(key: string, score: number, data: string) {
  const day = key.slice(0, 10);
  const all = ownGhosts();
  const keep: Record<string, { s: number; d: string }> = {};
  for (const [k, v] of Object.entries(all)) if (k.startsWith(day)) keep[k] = v;
  keep[key] = { s: score, d: data };
  try {
    localStorage.setItem(GHOST_KEY, JSON.stringify(keep));
  } catch {
    /* Speicher voll oder privat: dann eben ohne */
  }
}
