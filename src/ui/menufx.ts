/**
 * Schneefall über der Szene im Startmenü: kleine Flocken plus ein paar große,
 * unscharfe vorne. Läuft nur, solange das Menü sichtbar ist.
 */
interface Flake { x: number; y: number; r: number; v: number; ph: number; a: number }

export function startMenuSnow(canvas: HTMLCanvasElement, menu: HTMLElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0, h = 0, dpr = 1;
  const flakes: Flake[] = [];
  const make = (y: number): Flake => {
    const big = Math.random() < 0.08;
    return {
      x: Math.random() * w,
      y,
      r: big ? 5 + Math.random() * 5 : 1.2 + Math.random() * 2.4,
      v: big ? 70 + Math.random() * 40 : 28 + Math.random() * 50,
      ph: Math.random() * Math.PI * 2,
      a: big ? 0.35 : 0.55 + Math.random() * 0.4,
    };
  };
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const want = Math.round(Math.min(140, (w * h) / 9000));
    while (flakes.length < want) flakes.push(make(Math.random() * h));
    flakes.length = want;
  };
  resize();
  window.addEventListener('resize', resize);

  const draw = (dt: number) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    for (const f of flakes) {
      f.y += f.v * dt;
      f.ph += dt * 1.3;
      f.x += Math.sin(f.ph) * 18 * dt - 10 * dt;
      if (f.y > h + 12) Object.assign(f, make(-12));
      if (f.x < -12) f.x += w + 24;
      ctx.globalAlpha = f.a;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  if (still) {
    draw(0);
    return;
  }
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!menu.classList.contains('hidden') && !document.hidden) draw(dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
