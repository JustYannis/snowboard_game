import '@fontsource/lilita-one/latin-400.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '@fontsource/nunito/latin-900.css';
import './style.css';
import './demo';
import { Game } from './game';
import { sendEvent } from './funnel';
import { endLoad, setLoad } from './loading';
import { POKI, lockPageScroll } from './poki';

if (POKI) lockPageScroll();
setLoad(0.5);

/** Start gescheitert: statt ewig "Loading…" sagen, woran es liegt */
function fail(label: string, text: string) {
  endLoad();
  const l = document.getElementById('rideLabel');
  if (l) l.textContent = label;
  const n = document.getElementById('notice');
  if (n) {
    n.textContent = text;
    n.style.opacity = '1';
    n.style.transform = 'translate(-50%, 0)';
  }
}

let game: Game;
try {
  game = new Game();
} catch (e) {
  // ohne WebGL (Grafik gesperrt, sehr alter Browser) gibt es kein Bild
  fail('No 3D', 'Sorry, this browser cannot show 3D games. Try another browser or device.');
  throw e;
}
let last = performance.now();
/** schon ein Fehler in einem Bild gemeldet (einmal je Sitzung) */
let broke = false;
/** letztes Bild während des Ladens */
let loadFrame = -Infinity;
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  // 7.0.1: Bis das Spiel bereit ist, höchstens 30 Bilder pro Sekunde. Das SDK, die Welt und die Shader haben Vorrang.
  // Übersetzt der Browser die Shader noch im Hintergrund, gar nicht (das erste Bild würde sonst darauf warten).
  if (!game.ready && (!game.shadersReady || now - loadFrame < 30)) {
    requestAnimationFrame(loop);
    return;
  }
  loadFrame = now;
  // __manualFrames: Bilder werden von außen einzeln weitergeschaltet (Tests, Video)
  // 7.0: Ein Fehler in einem Bild hält das Spiel nicht mehr an. Einmal in die Konsole und einmal "err" an die Statistik
  // (nur der Name, kein Text und kein Stack), dann geht es mit dem nächsten Bild weiter.
  if (!(window as unknown as { __manualFrames?: boolean }).__manualFrames) {
    try {
      game.frame(dt);
      // das erste fertige Bild steht: Ladebildschirm weg
      if (game.ready) endLoad();
    } catch (e) {
      if (!broke) {
        broke = true;
        endLoad();
        console.error(e);
        sendEvent('err');
      }
    }
  }
  requestAnimationFrame(loop);
}
// Grafik verloren (Treiber, zu viele Tabs): die Fahrt anhalten, nach der Rückkehr wartet die Pause-Karte
game.renderer.domElement.addEventListener('webglcontextlost', () => game.contextLost());
requestAnimationFrame(loop);
game.boot().catch((e) => {
  console.error(e);
  fail('Error', 'Could not load. Reload the page.');
});

// Versionsnummer unten links im Menü
const ver = document.getElementById('menuVer');
if (ver) ver.textContent = 'v' + __APP_VERSION__.replace(/\.0$/, '');
