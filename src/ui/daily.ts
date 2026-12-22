// Tagesbonus: einmal am Tag beim Öffnen des Menüs. Sieben Tage als Reihe, die Serie läuft weiter,
// solange man jeden Tag kommt; ein verpasster Tag fängt wieder bei Tag 1 an.
import { DAILY, dailyIndex, Reward } from '../progress';

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

function rewardHTML(r: Reward) {
  if (r.kind === 'points') return `<i class="ic ic-flake" aria-hidden="true"></i><b>${fmt(r.n)}</b>`;
  return `<i class="ic ic-box" aria-hidden="true"></i><b>${r.name.replace(' Crate', '')}</b>`;
}

export class DailyBox {
  private el = $('daily');
  private claim = $('dailyClaim') as HTMLButtonElement;
  private dbl = $('dailyDouble') as HTMLButtonElement;
  open = false;
  onClaim: (double: boolean) => void = () => {};

  constructor() {
    this.claim.addEventListener('click', () => this.press(false));
    this.dbl.addEventListener('click', () => this.press(true));
    // Eine noch gehaltene Taste drückt hier nichts: ein Enter, das auf der Ergebnis-Karte "Menu" gedrückt hat und noch
    // unten ist, holte sonst den Bonus ab, bevor man das Fenster gesehen hat (der Browser drückt den Knopf bei jeder Wiederholung)
    this.el.addEventListener('keydown', (e) => {
      if (e.repeat && e.key === 'Enter') e.preventDefault();
    });
  }

  private press(double: boolean) {
    if (this.claim.disabled) return;
    this.claim.disabled = this.dbl.disabled = true;
    this.onClaim(double);
  }

  show(streak: number, canAd: boolean) {
    const today = dailyIndex(streak);
    $('dailyStreak').textContent = streak > 1 ? `Day ${streak} in a row` : 'Come back every day for bigger rewards';
    const row = $('dailyRow');
    row.innerHTML = '';
    DAILY.forEach((r, i) => {
      const li = document.createElement('li');
      li.className = i < today ? 'got' : i === today ? 'now' : '';
      li.innerHTML = `<span>Day ${i + 1}</span>${rewardHTML(r)}${i < today ? '<svg class="tick" aria-hidden="true"><use href="#i-check"/></svg>' : ''}`;
      row.appendChild(li);
    });
    const r = DAILY[today];
    this.dbl.querySelector('span')!.textContent = r.kind === 'points' ? `Claim ×2` : `Claim 2 crates`;
    this.dbl.classList.toggle('hidden', !canAd);
    this.claim.disabled = this.dbl.disabled = false;
    this.el.classList.remove('hidden');
    this.open = true;
    this.claim.focus({ preventScroll: true });
  }

  /** Video lief nicht: normal abholen geht weiter */
  adFailed(canAd: boolean) {
    this.claim.disabled = false;
    this.dbl.disabled = false;
    this.dbl.classList.toggle('hidden', !canAd);
  }

  hide() {
    this.el.classList.add('hidden');
    this.open = false;
  }
}
