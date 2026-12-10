import '@fontsource/lilita-one/latin-400.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/latin-800.css';
import '@fontsource/nunito/latin-900.css';
import './style.css';
import { Game } from './game';

const game = new Game();
let last = performance.now();
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  // __manualFrames: Bilder werden von außen einzeln weitergeschaltet (Tests, Video)
  if (!(window as unknown as { __manualFrames?: boolean }).__manualFrames) game.frame(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
game.boot().catch((e) => {
  console.error(e);
  const label = document.getElementById('rideLabel');
  if (label) label.textContent = 'Could not load. Reload the page.';
});
