import { readFileSync } from 'node:fs';
import { defineConfig, Plugin } from 'vite';
import pkg from './package.json';

// "npm run build:crazygames" baut eine Fassung mit dem CrazyGames SDK nach dist-crazygames/.
// Der normale Build lädt kein fremdes Script.
const SDK_TAG = '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>';

// "npm run build:poki" baut die Fassung für Poki nach dist-poki/.
const POKI_TAG = '<script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>';

function platformScript(mode: string): Plugin {
  return {
    name: 'platform-script',
    transformIndexHtml(html) {
      if (mode === 'poki') html = html.replace('<body>', () => '<body>\n' + readFileSync('src/ui/loading.html', 'utf8'));
      return html.replace('<!--crazygames-sdk-->', mode === 'crazygames' ? SDK_TAG : mode === 'poki' ? POKI_TAG : '');
    },
  };
}

// Ladezeit (7.0.1): die Schriften des Menüs gleich mit dem HTML anfordern, nicht erst wenn das CSS da ist
const PRELOAD_FONTS = [/lilita-one-latin-400-normal-.*\.woff2$/, /nunito-latin-900-normal-.*\.woff2$/, /nunito-latin-800-normal-.*\.woff2$/];

function preloadFonts(): Plugin {
  return {
    name: 'preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {}).filter((f) => PRELOAD_FONTS.some((re) => re.test(f)));
        return files.map((f) => ({ tag: 'link', attrs: { rel: 'preload', href: './' + f, as: 'font', type: 'font/woff2', crossorigin: '' }, injectTo: 'head' as const }));
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  // Versionsnummer aus package.json, unten links im Menü sichtbar (bei jedem Release hochzählen)
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [platformScript(mode), preloadFonts()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    outDir: mode === 'crazygames' ? 'dist-crazygames' : mode === 'poki' ? 'dist-poki' : 'dist',
  },
  server: { host: true },
}));
