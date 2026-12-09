import { defineConfig, Plugin } from 'vite';

// "npm run build:crazygames" baut eine Fassung mit dem CrazyGames SDK nach dist-crazygames/.
// Der normale Build lädt kein fremdes Script.
const SDK_TAG = '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>';

function platformScript(mode: string): Plugin {
  return {
    name: 'platform-script',
    transformIndexHtml(html) {
      return html.replace('<!--crazygames-sdk-->', mode === 'crazygames' ? SDK_TAG : '');
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [platformScript(mode)],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    outDir: mode === 'crazygames' ? 'dist-crazygames' : 'dist',
  },
  server: { host: true },
}));
