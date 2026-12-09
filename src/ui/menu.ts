// Start-Menü, Board-Shop, Locker und Kisten mit Walze.
import { BOARDS, CRATES, Crate, RARITIES, Rarity, SKINS, Skin, DUPLICATE_REFUND, rarityIndex, skinById } from '../config';
import { SaveData } from '../save';
import { skinThumb } from '../rider/boardart';

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const rc = (r: Rarity) => RARITIES[rarityIndex(r)].color;
const rname = (r: Rarity) => RARITIES[rarityIndex(r)].name;

export interface MenuHooks {
  save: SaveData;
  onRide(): void;
  onBuyBoard(i: number): boolean;
  onEquipBoard(i: number): void;
  onEquipSkin(s: Skin): void;
  /** Kiste bezahlen, Ergebnis ziehen. null = zu wenig Punkte */
  onOpenCrate(c: Crate): { skin: Skin; dupe: boolean } | null;
  click(): void;
  deny(): void;
  tick(p: number): void;
  reveal(r: number): void;
  changed(): void;
}

type PanelKind = 'boards' | 'crates' | 'locker';

export class Menu {
  root = $('menu');
  private panel = $('panel');
  private body = $('panelBody');
  private tabs = $('panelTabs');
  private title = $('panelTitle');
  private ride = $('rideBtn') as HTMLButtonElement;
  private current: PanelKind | null = null;
  private lockerTab: Skin['kind'] = 'board';
  private crateEl = $('crate');
  private reel = $('reel');
  private reveal = $('reveal');
  private revealCard = $('revealCard');
  private lastCrate: Crate | null = null;
  private lastSkin: Skin | null = null;
  private spinning = false;

  constructor(private h: MenuHooks) {
    this.ride.addEventListener('click', () => {
      if (this.ride.disabled) return;
      h.click();
      h.onRide();
    });
    document.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach((b) =>
      b.addEventListener('click', () => {
        h.click();
        this.open(b.dataset.panel as PanelKind);
      })
    );
    $('panelClose').addEventListener('click', () => {
      h.click();
      this.close();
    });
    this.panel.addEventListener('click', (e) => {
      if (e.target === this.panel) this.close();
    });
    $('crateClose').addEventListener('click', () => {
      h.click();
      this.crateEl.classList.add('hidden');
      this.refresh();
    });
    $('againBtn').addEventListener('click', () => {
      if (this.lastCrate) this.openCrate(this.lastCrate);
    });
    $('equipBtn').addEventListener('click', () => {
      if (!this.lastSkin) return;
      h.click();
      h.onEquipSkin(this.lastSkin);
      ($('equipBtn') as HTMLButtonElement).textContent = 'Equipped!';
    });
  }

  setReady(ready: boolean) {
    this.ride.disabled = !ready;
    $('rideLabel').textContent = ready ? 'Ride' : 'Loading…';
  }

  show(on: boolean) {
    this.root.classList.toggle('hidden', !on);
    if (on) this.refresh();
    else this.close();
  }

  refresh() {
    $('menuPts').textContent = fmt(this.h.save.points);
    const cheapest = Math.min(...CRATES.map((c) => c.price));
    $('crateDot').classList.toggle('on', this.h.save.points >= cheapest);
    if (this.current) this.render();
  }

  open(kind: PanelKind) {
    this.current = kind;
    this.panel.classList.remove('hidden');
    this.render();
  }

  close() {
    this.current = null;
    this.panel.classList.add('hidden');
  }

  private render() {
    const s = this.h.save;
    this.body.innerHTML = '';
    this.tabs.innerHTML = '';
    if (this.current === 'boards') {
      this.title.textContent = `Boards  ★ ${fmt(s.points)}`;
      BOARDS.forEach((b, i) => {
        const owned = i <= s.board;
        const el = document.createElement('div');
        el.className = 'item' + (i === s.board ? ' equipped' : '');
        el.innerHTML = `
          <h3>${b.name}</h3>
          <div class="stats">
            <span>Speed</span><div class="bar"><i style="width:${20 + b.speed * 80}%"></i></div>
            <span>Pop</span><div class="bar"><i style="width:${20 + b.pop * 80}%;background:var(--pink)"></i></div>
            <span>Spin</span><div class="bar"><i style="width:${20 + b.spin * 80}%;background:var(--mint)"></i></div>
          </div>`;
        const btn = document.createElement('button');
        btn.className = 'btn sm' + (!owned ? ' go' : '');
        if (i === s.board) {
          btn.textContent = 'Riding';
          btn.disabled = true;
        } else if (owned) {
          btn.textContent = 'Ride this';
          btn.onclick = () => {
            this.h.click();
            this.h.onEquipBoard(i);
            this.render();
          };
        } else if (i === s.board + 1) {
          btn.innerHTML = `<span class="price">★ ${fmt(b.price)}</span>`;
          if (s.points < b.price) btn.disabled = true;
          btn.onclick = () => {
            if (this.h.onBuyBoard(i)) this.render();
            else this.h.deny();
          };
        } else {
          btn.className = 'btn sm locked';
          btn.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7zm2 0h4V5a2 2 0 0 0-4 0z" fill="currentColor"/></svg> ★ ${fmt(b.price)}`;
          btn.title = `Buy ${BOARDS[i - 1].name} first`;
          btn.disabled = true;
        }
        el.appendChild(btn);
        this.body.appendChild(el);
      });
    } else if (this.current === 'crates') {
      this.title.textContent = `Crates  ★ ${fmt(s.points)}`;
      for (const c of CRATES) {
        const el = document.createElement('div');
        el.className = 'item crate-card';
        const total = Object.values(c.weights).reduce((a, b) => a + b, 0);
        const odds = RARITIES.map((r) => `<span style="background:${r.color}">${((c.weights[r.id] / total) * 100).toFixed(c.weights[r.id] < 1 ? 1 : 0)}%</span>`).join('');
        el.innerHTML = `<div class="crate-art" style="--c:${c.color}"><i></i><b></b><em></em></div><h3>${c.name}</h3><div class="odds">${odds}</div>`;
        const btn = document.createElement('button');
        btn.className = 'btn sm go';
        btn.innerHTML = `Open  ★ ${fmt(c.price)}`;
        if (s.points < c.price) btn.disabled = true;
        btn.onclick = () => this.openCrate(c);
        el.appendChild(btn);
        this.body.appendChild(el);
      }
      const note = document.createElement('p');
      note.style.cssText = 'grid-column:1/-1;margin:0;font-weight:700;font-size:16px;opacity:.75';
      note.textContent = 'Crates hold board designs, outfits and snow trails. Doubles turn back into points.';
      this.body.appendChild(note);
    } else if (this.current === 'locker') {
      this.title.textContent = 'Locker';
      const kinds: [Skin['kind'], string][] = [['board', 'Boards'], ['outfit', 'Outfits'], ['trail', 'Trails']];
      for (const [k, label] of kinds) {
        const t = document.createElement('button');
        t.className = 'tab' + (k === this.lockerTab ? ' on' : '');
        t.textContent = label;
        t.onclick = () => {
          this.h.click();
          this.lockerTab = k;
          this.render();
        };
        this.tabs.appendChild(t);
      }
      const eq = { board: s.eqBoard, outfit: s.eqOutfit, trail: s.eqTrail }[this.lockerTab];
      const list = SKINS.filter((x) => x.kind === this.lockerTab).sort((a, b) => rarityIndex(a.rarity) - rarityIndex(b.rarity));
      for (const sk of list) {
        const owned = s.owned.includes(sk.id);
        const el = document.createElement('div');
        el.className = 'item' + (owned ? '' : ' locked') + (eq === sk.id ? ' equipped' : '');
        el.innerHTML = `<span class="rar" style="background:${rc(sk.rarity)}">${rname(sk.rarity)}</span><img alt="" src="${skinThumb(sk)}"><h3>${owned ? sk.name : '???'}</h3>`;
        if (owned) {
          const btn = document.createElement('button');
          btn.className = 'btn sm';
          btn.textContent = eq === sk.id ? 'Equipped' : 'Equip';
          btn.disabled = eq === sk.id;
          btn.onclick = () => {
            this.h.click();
            this.h.onEquipSkin(sk);
            this.render();
          };
          el.appendChild(btn);
        }
        this.body.appendChild(el);
      }
    }
  }

  // ---------------------------------------------------------------- Kiste

  private openCrate(c: Crate) {
    if (this.spinning) return;
    const res = this.h.onOpenCrate(c);
    if (!res) {
      this.h.deny();
      return;
    }
    this.lastCrate = c;
    this.lastSkin = res.skin;
    this.spinning = true;
    this.crateEl.classList.remove('hidden');
    this.reveal.classList.remove('on');
    $('crateTitle').textContent = c.name;
    ($('equipBtn') as HTMLButtonElement).textContent = 'Equip';
    // Walze füllen: zufällige Skins nach Gewicht, Gewinn an Position WIN
    const WIN = 46;
    const tiles: Skin[] = [];
    const total = Object.values(c.weights).reduce((a, b) => a + b, 0);
    const roll = (): Skin => {
      let r = Math.random() * total;
      let rar: Rarity = 'common';
      for (const x of RARITIES) if ((r -= c.weights[x.id]) <= 0) { rar = x.id; break; }
      const pool = SKINS.filter((s) => s.rarity === rar && !['b_basic', 'o_basic', 't_basic'].includes(s.id));
      return pool[Math.floor(Math.random() * pool.length)];
    };
    for (let i = 0; i < WIN + 6; i++) tiles.push(i === WIN ? res.skin : roll());
    this.reel.innerHTML = tiles
      .map((s) => `<div class="tile" style="--rc:${rc(s.rarity)}"><img alt="" src="${skinThumb(s, 120)}"><span>${s.name}</span></div>`)
      .join('');
    const tileW = this.reel.firstElementChild!.getBoundingClientRect().width + 10;
    const wrapW = this.reel.parentElement!.getBoundingClientRect().width;
    const offset = (Math.random() - 0.5) * (tileW - 30);
    const endX = -(WIN * tileW + tileW / 2 - wrapW / 2 + offset);
    const startX = wrapW / 2 - tileW * 1.5;
    const dur = 5600;
    const t0 = performance.now();
    let lastIdx = -1;
    const ease = (t: number) => 1 - Math.pow(1 - t, 4);
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / dur);
      const x = startX + (endX - startX) * ease(t);
      this.reel.style.transform = `translateX(${x}px)`;
      const idx = Math.floor((wrapW / 2 - x) / tileW);
      if (idx !== lastIdx) {
        lastIdx = idx;
        this.h.tick(1 + Math.min(0.6, t * 0.3));
      }
      if (t < 1) requestAnimationFrame(frame);
      else this.done(res.skin, res.dupe);
    };
    this.reel.style.transform = `translateX(${startX}px)`;
    requestAnimationFrame(frame);
  }

  private done(skin: Skin, dupe: boolean) {
    this.spinning = false;
    const ri = rarityIndex(skin.rarity);
    this.h.reveal(ri);
    this.revealCard.style.setProperty('--rc', rc(skin.rarity));
    this.revealCard.innerHTML = `<img alt="" src="${skinThumb(skin, 200)}"><h3>${skin.name}</h3><p>${rname(skin.rarity)} ${skin.kind}</p>${dupe ? `<div class="dupe">Already owned: +${fmt(DUPLICATE_REFUND[skin.rarity])} ★</div>` : ''}`;
    ($('equipBtn') as HTMLButtonElement).style.display = dupe ? 'none' : '';
    const again = $('againBtn') as HTMLButtonElement;
    again.disabled = !this.lastCrate || this.h.save.points < this.lastCrate.price;
    again.textContent = this.lastCrate ? `Again  ★ ${fmt(this.lastCrate.price)}` : 'Again';
    this.reveal.classList.add('on');
    this.h.changed();
  }
}

export { skinById };
