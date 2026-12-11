// Tooltip für die Säulen und stilles Neuladen jede Minute, solange die Seite sichtbar ist.
(() => {
  // "?refresh=1" nach dem Laden aus der Adresse nehmen, damit Neuladen nicht jedes Mal erzwingt
  const u = new URL(location.href);
  if (u.searchParams.has('refresh')) {
    u.searchParams.delete('refresh');
    history.replaceState(null, '', u.pathname + u.search);
  }
  const tip = document.getElementById('tip');
  if (tip) {
    const show = (el, x, y) => {
      const parts = (el.dataset.tip || '').split(' · ');
      tip.textContent = '';
      const b = document.createElement('b');
      b.textContent = parts.shift() || '';
      tip.append(b, parts.join('\n'));
      tip.style.whiteSpace = 'pre-line';
      tip.hidden = false;
      const r = tip.getBoundingClientRect();
      const left = Math.min(window.innerWidth - r.width - 8, Math.max(8, x - r.width / 2));
      const top = y - r.height - 12 < 8 ? y + 16 : y - r.height - 12;
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    };
    const hide = () => { tip.hidden = true; };
    document.querySelectorAll('.bar').forEach((el) => {
      el.addEventListener('pointermove', (ev) => show(el, ev.clientX, ev.clientY));
      el.addEventListener('pointerleave', hide);
      el.addEventListener('focus', () => {
        const r = el.getBoundingClientRect();
        show(el, r.left + r.width / 2, r.top + r.height - (el.firstElementChild?.getBoundingClientRect().height || 0));
      });
      el.addEventListener('blur', hide);
    });
    window.addEventListener('scroll', hide, { passive: true });
  }

  // jede Minute neu laden (nur wenn sichtbar und keine Tabelle aufgeklappt ist)
  let last = Date.now();
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (document.querySelector('details[open]')) return;
    if (Date.now() - last >= 60_000) location.reload();
  }, 5_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - last > 120_000) location.reload();
  });
})();
