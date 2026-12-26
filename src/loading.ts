// Ladebildschirm der Poki-Fassung (ui/loading.html). In den anderen Fassungen fehlt er, dann tut das hier nichts.
const el = document.getElementById('lpLoad');
let at = 0;

/** Ladebalken auf p (0..1) schieben, nie zurück; der Bär schaut der Spitze nach */
export function setLoad(p: number) {
  if (!el || p <= at) return;
  const bar = el.querySelector<HTMLElement>('.t i')!;
  if (!at) {
    // bis hierher lief der Balken von selbst (CSS): an dieser Stelle übernehmen, damit er nicht springt
    at = new DOMMatrix(getComputedStyle(bar).transform).a;
    bar.style.animation = 'none';
    bar.style.transform = `scaleX(${at})`;
    void bar.offsetWidth;
    if (p <= at) return;
  }
  at = p;
  bar.style.transform = `scaleX(${p})`;
  el.querySelector<HTMLElement>('.e')!.style.transform = `translateX(${p * 12 - 6}px)`;
  el.setAttribute('aria-valuenow', String(Math.round(p * 100)));
}

/** Spiel steht (oder ist gescheitert): sofort ausblenden */
export function endLoad() {
  if (!el || el.classList.contains('out')) return;
  setLoad(1);
  el.classList.add('out');
  setTimeout(() => el.remove(), 300);
}
