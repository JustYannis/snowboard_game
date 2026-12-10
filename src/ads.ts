// Werbung und Plattform (CrazyGames SDK v3). Ohne SDK (eigene Vorschau) läuft ein Probe-Modus:
// Platzhalter-Banner und ein kurzes "Werbung"-Overlay, damit man den Ablauf sieht.
// Regeln von CrazyGames: Banner nie während der Fahrt, Video-Pause nur zwischen Läufen (das SDK begrenzt
// selbst auf etwa alle 3 Minuten), Ton aus, solange eine Werbung läuft, Belohnung nur nach adFinished.

interface CgAdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (e: { code: string; message: string }) => void;
}
interface CgSdk {
  init(): Promise<void>;
  environment: 'local' | 'crazygames' | 'disabled' | 'uninitialized';
  ad: { requestAd(kind: 'midgame' | 'rewarded', cb?: CgAdCallbacks): void; hasAdblock(): Promise<boolean> };
  banner: {
    requestBanner(o: { id: string; width: number; height: number }): Promise<void> | void;
    clearBanner(id: string): void;
    clearAllBanners(): void;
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
}

export type AdMode = 'sdk' | 'demo' | 'off';
export type BannerSize = { w: number; h: number };

const DEMO_MIDGAME_GAP = 180_000;

export class Ads {
  mode: AdMode = 'off';
  private sdk: CgSdk | null = null;
  private playing = false;
  private busy = false;
  private lastDemoMid = -Infinity;
  private banners = new Map<string, string>();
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
      // kein SDK eingebunden: eigene Vorschau mit Platzhaltern
      this.mode = 'demo';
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
      const s = sdk.game.settings;
      if (s?.muteAudio) this.onPlatformMute(true);
      sdk.game.addSettingsChangeListener?.((st) => this.onPlatformMute(!!st.muteAudio));
    } catch (e) {
      console.warn('CrazyGames SDK nicht verfügbar', e);
      this.mode = 'off';
    }
  }

  get available() {
    return this.mode !== 'off';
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
    if (this.mode !== 'sdk' || !this.sdk) return Promise.resolve();
    return new Promise((resolve) => {
      this.busy = true;
      let started = false;
      const done = () => {
        this.busy = false;
        if (started) this.onAdAudio(false);
        resolve();
      };
      try {
        this.sdk!.ad.requestAd('midgame', {
          adStarted: () => {
            started = true;
            this.onAdAudio(true);
          },
          adFinished: done,
          adError: done,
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
    if (this.mode !== 'sdk' || !this.sdk) return Promise.resolve(false);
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
            this.onNotice(e?.code === 'adblock' ? 'Ads are blocked, so there is no reward video.' : 'No video available right now. Try again in a bit.');
            end(false);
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
    if (!size || this.mode === 'off') {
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
      try {
        const r = this.sdk!.banner.requestBanner({ id, width: size.w, height: size.h });
        if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => {});
      } catch {
        /* kein Banner: Platz bleibt leer */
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
