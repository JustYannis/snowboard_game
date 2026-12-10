// Werbung und Plattform (CrazyGames SDK v3).
// Werbung erscheint nur, wenn es wirklich welche gibt: Im Basic Launch, im Kids-Modus, mit Adblocker
// und auf der eigenen Webseite (ohne SDK) gibt es keine Werbe-Knöpfe und keine Banner.
// Probe-Modus mit Platzhaltern nur über ?ads=demo in der Adresse.
// Regeln von CrazyGames: Banner nie während der Fahrt, Video-Pause nur zwischen Läufen (das SDK begrenzt
// selbst auf etwa alle 3 Minuten), Ton aus, solange eine Werbung läuft, Belohnung nur nach adFinished,
// kein Belohnungs-Knopf ohne Wirkung.

interface CgAdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (e: { code: string; message: string }) => void;
}
interface CgSdk {
  init(): Promise<void>;
  environment: 'local' | 'crazygames' | 'disabled' | 'uninitialized';
  ad: { requestAd(kind: 'midgame' | 'rewarded', cb?: CgAdCallbacks): void; hasAdblock(): Promise<boolean>; initInfo?: unknown };
  banner: {
    requestBanner(o: { id: string; width: number; height: number }): Promise<void> | void;
    clearBanner(id: string): void;
    clearAllBanners(): void;
    isBannerAdsEnabled?(): boolean;
  };
  game: {
    gameplayStart(): void;
    gameplayStop(): void;
    happytime(): void;
    loadingStart(): void;
    loadingStop(): void;
    settings?: { muteAudio?: boolean };
    addSettingsChangeListener?(fn: (s: { muteAudio?: boolean }) => void): void;
  };
  data?: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  user?: {
    isUserAccountAvailable?: boolean;
    getUser(): Promise<{ username: string } | null>;
    getUserToken(o?: { signingKeyType?: string }): Promise<string>;
    addAuthListener?(fn: (u: { username: string } | null) => void): void;
  };
}

export type AdMode = 'sdk' | 'demo' | 'off';
export type BannerSize = { w: number; h: number };

const DEMO_MIDGAME_GAP = 180_000;
/** nach "gerade keine Werbung" den Knopf so lange ausblenden */
const RETRY_MS = 90_000;

type Placement = 'rewarded' | 'midroll' | 'ingameBanner';

/**
 * Darf das SDK in dieser Sitzung Werbung zeigen? Das SDK prüft das selbst erst beim Anfragen
 * (Fehler "adsDisabled"); damit kein Knopf ohne Wirkung erscheint, lesen wir dieselben Angaben vorher.
 * Unbekannt = erlaubt; dann greifen die Fehler beim Anfragen.
 */
function sdkAllows(info: unknown, p: Placement): boolean {
  if (!info || typeof info !== 'object') return true;
  const i = info as Record<string, unknown> & { adsAllowedByPlacement?: Record<string, { allowed?: unknown }> };
  const byPl = i.adsAllowedByPlacement?.[p];
  if (byPl && typeof byPl.allowed === 'boolean') return byPl.allowed;
  if (i.isBot || i.isKids) return false;
  if (i.launchFlow === 'basic') return false;
  if (p === 'rewarded' && i.disableRewardedAds) return false;
  if (p === 'midroll' && i.disableMidgameAds) return false;
  if (p === 'ingameBanner' && (i.disableBanners || i.isApp)) return false;
  return true;
}

export class Ads {
  mode: AdMode = 'off';
  private sdk: CgSdk | null = null;
  private playing = false;
  private busy = false;
  private lastDemoMid = -Infinity;
  private banners = new Map<string, string>();
  private allow = { rewarded: false, midgame: false, banner: false };
  private rewardedPauseUntil = 0;
  private bannerFailUntil = new Map<string, number>();
  /** Werbe-Knöpfe oder Banner sind dazugekommen oder weggefallen */
  onChange: () => void = () => {};
  /** Werbung läuft: Spiel stumm schalten */
  onAdAudio: (adPlaying: boolean) => void = () => {};
  /** Plattform möchte Ton aus (Einstellung bei CrazyGames) */
  onPlatformMute: (muted: boolean) => void = () => {};
  /** kurze Meldung für den Spieler (z. B. "Gerade keine Werbung verfügbar") */
  onNotice: (text: string) => void = () => {};

  async init() {
    const w = window as unknown as { CrazyGames?: { SDK?: CgSdk } };
    const sdk = w.CrazyGames?.SDK;
    if (!sdk) {
      // kein SDK (eigene Webseite): keine Werbung. Probe-Modus nur auf Wunsch
      if (/[?&]ads=demo\b/.test(location.search)) {
        this.mode = 'demo';
        this.allow = { rewarded: true, midgame: true, banner: true };
      }
      return;
    }
    try {
      await sdk.init();
      if (sdk.environment === 'disabled') {
        this.mode = 'off';
        return;
      }
      this.sdk = sdk;
      this.mode = 'sdk';
      const info = sdk.ad.initInfo;
      let bannerOk = sdkAllows(info, 'ingameBanner');
      try {
        if (typeof sdk.banner.isBannerAdsEnabled === 'function') bannerOk = sdk.banner.isBannerAdsEnabled();
      } catch {
        /* alte SDK-Fassung */
      }
      this.allow = { rewarded: sdkAllows(info, 'rewarded'), midgame: sdkAllows(info, 'midroll'), banner: bannerOk };
      // mit Adblocker keine Belohnungs-Knöpfe (sie hätten keine Wirkung)
      if (this.allow.rewarded) {
        sdk.ad
          .hasAdblock()
          .then((blocked) => {
            if (blocked && this.allow.rewarded) {
              this.allow.rewarded = false;
              this.onChange();
            }
          })
          .catch(() => {});
      }
      const s = sdk.game.settings;
      if (s?.muteAudio) this.onPlatformMute(true);
      sdk.game.addSettingsChangeListener?.((st) => this.onPlatformMute(!!st.muteAudio));
    } catch (e) {
      console.warn('CrazyGames SDK nicht verfügbar', e);
      this.mode = 'off';
    }
  }

  /** Belohnungs-Video kann gerade angeboten werden (sonst Knopf ausblenden) */
  get canReward() {
    return this.mode !== 'off' && this.allow.rewarded && performance.now() >= this.rewardedPauseUntil;
  }

  /** Banner in diesem Container möglich */
  canBanner(id: string) {
    return this.mode !== 'off' && this.allow.banner && performance.now() >= (this.bannerFailUntil.get(id) ?? 0);
  }

  /** CrazyGames-Konto: Name des angemeldeten Spielers oder null (Gast, kein SDK) */
  async userName(): Promise<string | null> {
    const u = this.sdk?.user;
    if (this.mode !== 'sdk' || !u || u.isUserAccountAvailable === false) return null;
    try {
      return (await u.getUser())?.username ?? null;
    } catch {
      return null;
    }
  }

  /** Anmelde-Nachweis für den eigenen Server (nur angemeldete Spieler) */
  async userToken(): Promise<string | null> {
    const u = this.sdk?.user;
    if (this.mode !== 'sdk' || !u || u.isUserAccountAvailable === false) return null;
    try {
      return await u.getUserToken({ signingKeyType: 'IN_GAME_AUTH' });
    } catch {
      return null;
    }
  }

  /** Spieler meldet sich bei CrazyGames an oder ab */
  onAuth(fn: (name: string | null) => void) {
    try {
      this.sdk?.user?.addAuthListener?.((u) => fn(u?.username ?? null));
    } catch {
      /* alte SDK-Fassung */
    }
  }

  /** Spielstand-Speicher der Plattform (falls vorhanden) */
  get data() {
    return this.sdk?.data ?? null;
  }

  loadingStart() {
    this.call(() => this.sdk!.game.loadingStart());
  }
  loadingStop() {
    this.call(() => this.sdk!.game.loadingStop());
  }

  gameplay(on: boolean) {
    if (on === this.playing) return;
    this.playing = on;
    this.call(() => (on ? this.sdk!.game.gameplayStart() : this.sdk!.game.gameplayStop()));
  }

  happytime() {
    this.call(() => this.sdk!.game.happytime());
  }

  private call(fn: () => void) {
    if (this.mode !== 'sdk' || !this.sdk) return;
    try {
      fn();
    } catch (e) {
      console.warn(e);
    }
  }

  /** Video zwischen zwei Läufen. Löst immer auf, auch ohne Werbung. */
  midgame(): Promise<void> {
    if (this.busy) return Promise.resolve();
    if (this.mode === 'demo') {
      if (performance.now() - this.lastDemoMid < DEMO_MIDGAME_GAP) return Promise.resolve();
      this.lastDemoMid = performance.now();
      return this.demoVideo('Ad break', 3).then(() => undefined);
    }
    if (this.mode !== 'sdk' || !this.sdk || !this.allow.midgame) return Promise.resolve();
    return new Promise((resolve) => {
      this.busy = true;
      let started = false;
      const done = (e?: { code?: string }) => {
        this.busy = false;
        if (started) this.onAdAudio(false);
        if (e?.code === 'adsDisabled') this.allow.midgame = false;
        resolve();
      };
      try {
        this.sdk!.ad.requestAd('midgame', {
          adStarted: () => {
            started = true;
            this.onAdAudio(true);
          },
          adFinished: () => done(),
          adError: (e) => done(e),
        });
      } catch {
        done();
      }
    });
  }

  /** Belohnungs-Video. true nur, wenn es bis zum Ende lief. */
  rewarded(): Promise<boolean> {
    if (this.busy) return Promise.resolve(false);
    if (this.mode === 'demo') return this.demoVideo('Reward video', 4);
    if (this.mode !== 'sdk' || !this.sdk || !this.canReward) return Promise.resolve(false);
    return new Promise((resolve) => {
      this.busy = true;
      let started = false;
      const end = (ok: boolean) => {
        this.busy = false;
        if (started) this.onAdAudio(false);
        resolve(ok);
      };
      try {
        this.sdk!.ad.requestAd('rewarded', {
          adStarted: () => {
            started = true;
            this.onAdAudio(true);
          },
          adFinished: () => end(true),
          adError: (e) => {
            const code = e?.code;
            if (code === 'adsDisabled' || code === 'adblock') {
              // in dieser Sitzung gibt es keine Belohnungs-Videos: Knöpfe weg
              this.allow.rewarded = false;
              this.onNotice(code === 'adblock' ? 'Ads are blocked, so there is no reward video.' : 'No reward videos right now.');
            } else {
              // kein Video verfügbar: Knopf eine Weile ausblenden, dann wieder anbieten
              this.rewardedPauseUntil = performance.now() + RETRY_MS;
              this.onNotice('No video available right now. Try again later.');
            }
            end(false);
            this.onChange();
          },
        });
      } catch {
        end(false);
      }
    });
  }

  /** Banner in einen Container setzen (Container muss sichtbar sein und genau die Größe haben). */
  banner(id: string, size: BannerSize | null) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!size || !this.canBanner(id)) {
      this.clearBanner(id);
      return;
    }
    const key = `${size.w}x${size.h}`;
    el.style.width = `${size.w}px`;
    el.style.height = `${size.h}px`;
    el.classList.add('on');
    if (this.banners.get(id) === key) return;
    this.banners.set(id, key);
    if (this.mode === 'demo') {
      el.classList.add('demo');
      el.innerHTML = `<span>Ad ${key}</span>`;
      return;
    }
    // erst im nächsten Bild anfragen, wenn der Container sicher sichtbar ist
    requestAnimationFrame(() => {
      if (this.banners.get(id) !== key) return;
      const fail = (e: unknown) => {
        if (this.banners.get(id) !== key) return;
        const code = (e as { code?: string } | null)?.code;
        // keine Banner in dieser Sitzung (Basic Launch, App, ...) oder gerade keins da: Platz freigeben
        if (code === 'bannersDisabled') this.allow.banner = false;
        else this.bannerFailUntil.set(id, performance.now() + (code === 'bannerCooldown' ? 21_000 : 60_000));
        this.clearBanner(id);
        this.onChange();
      };
      try {
        const r = this.sdk!.banner.requestBanner({ id, width: size.w, height: size.h });
        if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(fail);
      } catch (e) {
        fail(e);
      }
    });
  }

  clearBanner(id: string) {
    const el = document.getElementById(id);
    if (el) {
      el.classList.remove('on', 'demo');
      el.innerHTML = '';
    }
    if (!this.banners.has(id)) return;
    this.banners.delete(id);
    this.call(() => this.sdk!.banner.clearBanner(id));
  }

  /** Probe-Modus: Vollbild-Overlay mit Countdown statt echter Werbung. */
  private demoVideo(title: string, secs: number): Promise<boolean> {
    this.busy = true;
    this.onAdAudio(true);
    return new Promise((resolve) => {
      const ov = document.createElement('div');
      ov.className = 'demo-ad';
      ov.innerHTML = `<div class="demo-ad-card"><b>${title}</b><p>On CrazyGames a video ad plays here.</p><i class="demo-ad-n">${secs}</i></div>`;
      document.body.appendChild(ov);
      const n = ov.querySelector('.demo-ad-n') as HTMLElement;
      let left = secs;
      const iv = setInterval(() => {
        left--;
        n.textContent = String(Math.max(0, left));
        if (left <= 0) {
          clearInterval(iv);
          ov.remove();
          this.busy = false;
          this.onAdAudio(false);
          resolve(true);
        }
      }, 1000);
    });
  }
}
