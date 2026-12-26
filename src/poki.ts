// Poki-Fassung (npm run build:poki): übersetzt das Poki SDK v2 auf die Aufrufe, die ads.ts vom CrazyGames SDK kennt.
// So bleibt der Rest des Spiels gleich. Konten, Cloud-Speicher und Banner gibt es dort nicht, und fremde Server
// (Bestenliste, Statistik) sperrt Poki, bis sie genehmigt sind: .env.poki lässt die Adresse darum leer.
import type { CgSdk } from './ads';

interface PokiApi {
  init(): Promise<void>;
  gameLoadingFinished(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  commercialBreak(onStart?: () => void): Promise<void>;
  movePill?(topPercent: number, topPx: number): void;
}

export const POKI = import.meta.env.MODE === 'poki';
/** Video-Pausen erst nach den Tests (VITE_POKI_ADS=1): vorher zeigt Poki nur Platzhalter, die Spielzeit kosten und nichts verdienen */
export const POKI_ADS = POKI && import.meta.env.VITE_POKI_ADS === '1';
/** so lange (ms) auf das SDK warten; danach startet das Spiel ohne (Poki: auch dann laden, wenn init scheitert) */
const INIT_MAX = 4000;

/** null, wenn das Script fehlt (Adblocker, eigener Rechner): dann läuft das Spiel ohne Plattform weiter */
export function pokiSdk(): CgSdk | null {
  const p = (window as unknown as { PokiSDK?: PokiApi }).PokiSDK;
  if (!p) return null;
  return {
    environment: 'poki',
    init: async () => {
      await Promise.race([p.init().catch(() => {}), new Promise<void>((r) => setTimeout(r, INIT_MAX))]);
      try {
        // Poki-Knopf auf dem Handy an den Rand auf halber Höhe: oben stehen Punkte, Pause und Flocken
        p.movePill?.(50, -70);
      } catch {
        /* alte SDK-Fassung */
      }
    },
    ad: {
      initInfo: { adsAllowedByPlacement: { rewarded: { allowed: false }, midroll: { allowed: POKI_ADS }, ingameBanner: { allowed: false } } },
      hasAdblock: async () => false,
      requestAd: (kind, cb) => {
        if (kind !== 'midgame') {
          cb?.adError?.({ code: 'adsDisabled', message: 'not used on Poki' });
          return;
        }
        // Poki entscheidet, ob wirklich ein Video kommt; onStart meldet sich nur dann
        p.commercialBreak(() => cb?.adStarted?.()).then(
          () => cb?.adFinished?.(),
          () => cb?.adError?.({ code: 'other', message: 'commercialBreak failed' }),
        );
      },
    },
    banner: { requestBanner: () => {}, clearBanner: () => {}, clearAllBanners: () => {}, isBannerAdsEnabled: () => false },
    game: {
      gameplayStart: () => p.gameplayStart(),
      gameplayStop: () => p.gameplayStop(),
      happytime: () => {},
      loadingStart: () => {},
      loadingStop: () => p.gameLoadingFinished(),
    },
  };
}

/** Das Mausrad darf die Poki-Seite nicht verschieben; in Fenstern mit eigenem Rollbalken rollt es weiter */
export function lockPageScroll() {
  window.addEventListener(
    'wheel',
    (e) => {
      for (let el = e.target as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
        if (el.scrollHeight <= el.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue;
        // am Anschlag gäbe der Browser das Rollen an die Seite weiter
        const more = e.deltaY < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1;
        if (more) return;
        break;
      }
      e.preventDefault();
    },
    { passive: false },
  );
}
