// Menü oben am Berg: Boards, Kisten (einzeln oder 5/10 auf einmal) und Locker.
import { BOARDS, CRATES, CRATE_MULTI, Crate, RARITIES, Rarity, SKINS, Skin, DUPLICATE_REFUND, rarityIndex, STARTER } from '../config';
import { SaveData } from '../save';

import { skinThumb } from '../rider/boardart';
import { levelOf, levelReward, rewardText, missionText, missionReward, missionProgress, RUN_PRICES, RUN_STEP, RUN_SECS, MISSION_XP } from '../progress';
import { TrophyEntry, TIER_NAME, Tier, dayLabel } from '../trophy';
import type { LbView } from '../leaderboard';
import { SIGS, SIG_FIRST, SIG_AGAIN, recipeHtml } from '../sigs';

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
/** Leiste oben: ab einer Million kurz (1.35M, abgerundet), sonst schiebt die Zahl auf schmalen Handys den Ton-Knopf aus dem Bild */
const short = (n: number) => {
  if (n < 1e6) return fmt(n);
  const d = n >= 1e8 ? 0 : n >= 1e7 ? 1 : 2;
  return `${Math.floor(n / 10 ** (6 - d)) / 10 ** d}M`;
};
const rar = (r: Rarity) => RARITIES[rarityIndex(r)];
const FLAKE = '<svg class="flake-inline" aria-hidden="true"><use href="#i-flake"/></svg>';
const KIND_NAME: Record<Skin['kind'], string> = { board: 'board', outfit: 'outfit', trail: 'trail' };

/** Pisten-Symbol als SVG (grauer Punkt, grüner Kreis, blaues Quadrat, schwarzer Diamant, Doppel, Gold). */
export function mark(r: Rarity, size = 16): string {
  const x = rar(r);
  const a = `class="mark" width="${size}" height="${size}" viewBox="0 0 20 20" aria-label="${x.name}" role="img"`;
  switch (x.shape) {
    case 'dot':
      return `<svg ${a}><circle cx="10" cy="10" r="5.5" fill="${x.mark}"/></svg>`;
    case 'circle':
      return `<svg ${a}><circle cx="10" cy="10" r="8.5" fill="${x.mark}"/></svg>`;
    case 'square':
      return `<svg ${a}><rect x="2.5" y="2.5" width="15" height="15" rx="1.5" fill="${x.mark}"/></svg>`;
    case 'diamond':
      return `<svg ${a}><path d="M10 .8 19.2 10 10 19.2.8 10Z" fill="${x.mark}" stroke="#fff" stroke-width="1.2"/></svg>`;
    case 'double':
      return `<svg ${a}><path d="M6 3.6 11.2 10 6 16.4.8 10ZM14 3.6 19.2 10 14 16.4 8.8 10Z" fill="${x.mark}" stroke="#fff" stroke-width="1.1"/></svg>`;
    case 'peak':
      return `<svg ${a}><path d="M.8 17.5 10 2.5l9.2 15Z" fill="${x.mark}"/><path d="M7.2 7.1 10 2.5l2.8 4.6-1.4 1.2-1.4-1.1-1.4 1.1Z" fill="#fff"/></svg>`;
  }
}

/** Kiste als kleine Illustration (Holzkiste von schräg oben, Band und Emblem in der Kistenfarbe). */
function crateArt(c: Crate): string {
  const look: Record<string, { top: string; left: string; right: string; band: string; emblem: string }> = {
    c_basic: { top: '#f4faff', left: '#d3eafb', right: '#afd3f2', band: '#4fa8f5', emblem: 'flake' },
    c_pro: { top: '#34477a', left: '#22335d', right: '#172748', band: '#ff5b14', emblem: 'bolt' },
    c_summit: { top: '#4a3f25', left: '#2f2817', right: '#211c10', band: '#f5b700', emblem: 'peak' },
  };
  const L = look[c.id] ?? look.c_basic;
  const icon =
    L.emblem === 'flake'
      ? `<path d="M25 18v24M14.6 24l20.8 12M14.6 36l20.8-12" stroke="${L.band}" stroke-width="3.2" stroke-linecap="round"/>`
      : L.emblem === 'bolt'
        ? `<path d="M28 17 18 31h7l-3 12 11-15h-7Z" fill="${L.band}"/>`
        : `<path d="M14 39 25 20l11 19Z" fill="${L.band}"/><path d="M21.7 26 25 20l3.3 6-1.7 1.3-1.6-1.2-1.6 1.2Z" fill="#fff"/>`;
  const ink = '#13254b';
  return `<svg viewBox="0 0 120 112" aria-hidden="true" stroke-linejoin="round">
    <ellipse cx="60" cy="106" rx="46" ry="5" fill="rgba(19,37,75,.16)"/>
    <path d="M60 8 110 30 60 52 10 30Z" fill="${L.top}" stroke="${ink}" stroke-width="2.5"/>
    <path d="M27 22.5 77 45M43 15.5 93 38" stroke="${ink}" stroke-opacity=".22" stroke-width="2"/>
    <path d="M10 30 60 52v52L10 82Z" fill="${L.left}" stroke="${ink}" stroke-width="2.5"/>
    <path d="M60 52 110 30v52L60 104Z" fill="${L.right}" stroke="${ink}" stroke-width="2.5"/>
    <path d="M10 46 60 68v10L10 56ZM60 68l50-22v10L60 78Z" fill="${L.band}" stroke="${ink}" stroke-width="2"/>
    <path d="M85 41v52" stroke="${ink}" stroke-opacity=".25" stroke-width="2"/>
    <g transform="matrix(1 .44 0 1 10 30)"><circle cx="25" cy="30" r="14" fill="#fff" stroke="${ink}" stroke-width="2.2"/>${icon}</g>
  </svg>`;
}

/** Board-Stufe als Bild (hochkant), Farbe je Stufe. */
const TIER_COL = ['#9aa6b5', '#22a54b', '#1f66e0', '#ff5b14', '#8a4dff', '#f5b700'];
const tierCache = new Map<number, string>();
function tierImg(i: number): string {
  const hit = tierCache.get(i);
  if (hit) return hit;
  const W = 96, H = 300;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  const bw = 66, x0 = (W - bw) / 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x0, 6, bw, H - 12, bw / 2);
  ctx.fillStyle = '#1B1446';
  ctx.fill();
  ctx.clip();
  // Stufen-Farbe als Schräge, je höher desto mehr Fläche
  ctx.fillStyle = TIER_COL[i];
  ctx.beginPath();
  const k = 0.25 + i * 0.1;
  ctx.moveTo(x0, H * (1 - k));
  ctx.lineTo(x0 + bw, H * (1 - k) - 60);
  ctx.lineTo(x0 + bw, H);
  ctx.lineTo(x0, H);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  for (let s = 0; s < i + 1; s++) ctx.fillRect(x0, 30 + s * 9, bw, 3);
  // Bindungen
  ctx.fillStyle = 'rgba(255,255,255,.22)';
  ctx.fillRect(x0 + 10, H * 0.33, bw - 20, 18);
  ctx.fillRect(x0 + 10, H * 0.62, bw - 20, 18);
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.font = `400 20px 'Lilita One', sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(BOARDS[i].name.toUpperCase(), 0, 0);
  ctx.restore();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#1B1446';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(x0, 6, bw, H - 12, bw / 2);
  ctx.stroke();
  const url = cv.toDataURL();
  tierCache.set(i, url);
  return url;
}

export interface CrateResult {
  skin: Skin;
  dupe: boolean;
}

export interface MenuHooks {
  save: SaveData;
  onRide(): void;
  onBuyBoard(i: number): boolean;
  onEquipSkin(s: Skin): void;
  /** n Kisten bezahlen und ziehen. null = zu wenig Punkte. free: per Video geschenkt */
  onOpenCrates(c: Crate, n: number, free?: boolean): CrateResult[] | null;
  /** Geschenk-Kiste (Level, Rookie Road, Tagesbonus) aus dem Fach öffnen */
  onOpenGift(id: string): void;
  /** Gratis-Kiste per Belohnungs-Video */
  onFreeCrate(): void;
  /** Upgrade "Longer runs" kaufen */
  onBuyRunLen(): boolean;
  /** Fenster auf/zu: Werbe-Banner neu setzen */
  onLayout(): void;
  click(): void;
  deny(): void;
  tick(p: number): void;
  reveal(r: number): void;
  changed(): void;
}

type PanelKind = 'boards' | 'crates' | 'locker' | 'missions' | 'trophies';

/** Inhalt des Pokal-Regals (7.0) */
export interface ShelfInfo {
  /** Gold, Silber, Bronze */
  counts: number[];
  /** zuletzt gewonnene Pokale, neueste zuerst */
  list: TrophyEntry[];
  /** Pokal-Serie in Tagen (bis gestern) */
  streak: number;
  /** letzter Platz mit Bronze heute */
  bRank: number;
  /** eigener Platz heute (0 = nicht in der Liste) und die Stufe dazu */
  rank: number;
  tier: Tier;
  /** Zeit bis zur Vergabe (leer = unbekannt) */
  left: string;
}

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
  private stage = $('crateStage');
  private foot = $('crateFoot');
  private skipBtn = $('skipBtn') as HTMLButtonElement;
  private againBtn = $('againBtn') as HTMLButtonElement;
  private last: { c: Crate; n: number } | null = null;
  private spinning = false;
  private finish: (() => void) | null = null;
  private returnFocus: HTMLElement | null = null;

  constructor(private h: MenuHooks) {
    // Logo an die Fenstergröße anpassen
    window.addEventListener('resize', () => this.fitLogo());
    // die Zeile über Play erscheint erst nach dem Laden der Bestenliste: dann neu einpassen
    const mb = document.querySelector('.m-bottom');
    if (mb && 'ResizeObserver' in window) new ResizeObserver(() => this.fitLogo()).observe(mb);
    // neue Zeilen in der Bestenliste oder "Show top 10": neu einpassen (einmal pro Bild)
    let fitQ = 0;
    const lbEl = document.getElementById('lb');
    if (lbEl) new MutationObserver(() => { if (!fitQ) fitQ = requestAnimationFrame(() => { fitQ = 0; this.fitLogo(); }); }).observe(lbEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    document.querySelector<HTMLImageElement>('.logo img')?.addEventListener('load', () => this.fitLogo());
    this.ride.addEventListener('click', () => {
      if (this.ride.disabled) return;
      h.click();
      h.onRide();
    });
    document.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach((b) =>
      b.addEventListener('click', () => {
        h.click();
        this.returnFocus = b;
        this.open(b.dataset.panel as PanelKind);
      })
    );
    $('freeCrateBtn').addEventListener('click', () => h.onFreeCrate());
    // Status-Zeile über Play ("Top 20 today wins a trophy"): führt in den Pokal-Raum
    $('menuNext').addEventListener('click', () => {
      if (!this.troOn) return;
      h.click();
      this.returnFocus = $('rideBtn');
      this.open('trophies');
      this.onTrophies?.();
    });
    $('panelClose').addEventListener('click', () => {
      h.click();
      this.close();
    });
    this.panel.addEventListener('click', (e) => {
      if (e.target === this.panel) this.close();
    });
    $('crateClose').addEventListener('click', () => {
      h.click();
      this.closeCrate();
    });
    this.againBtn.addEventListener('click', () => {
      if (this.last) this.openCrates(this.last.c, this.last.n);
    });
    this.skipBtn.addEventListener('click', () => this.finish?.());
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!this.crateEl.classList.contains('hidden')) {
        if (this.spinning) this.finish?.();
        else this.closeCrate();
      } else if (this.current) this.close();
    });
  }

  /** Ist gerade ein Fenster offen (Panel oder Kiste)? */
  get busy() {
    return this.current !== null || !this.crateEl.classList.contains('hidden');
  }

  /** Dreht gerade eine Kiste? Dann startet keine zweite. */
  get rolling() {
    return this.spinning;
  }

  setReady(ready: boolean) {
    this.ride.disabled = !ready;
    $('rideLabel').textContent = ready ? 'Play' : 'Loading…';
  }

  /** Menü wird sichtbar (z. B. Bestenliste neu laden) */
  onShow: () => void = () => {};
  /** Menü ist frei (kein Fenster offen): Tagesbonus und Geschenke dürfen kommen */
  onIdle: () => void = () => {};
  /** Pokal-Regal geöffnet (7.0): das Spiel lädt die eigenen Pokale nach */
  onTrophies?: () => void;
  /** Inhalt des Pokal-Regals (vom Spiel) */
  trophyInfo?: () => ShelfInfo;
  /** Liste der meisten Pokale (vom Spiel) */
  trophyTop?: () => Promise<LbView | null>;
  /** eigener Name für die eigene Zeile unter der Liste */
  myName?: () => string;
  private troView: 'mine' | 'top' = 'mine';
  private troSeq = 0;
  /** Der Server kennt Pokale (das Spiel schaltet es ein): sonst kein Zähler, wie 6.2.3 */
  troOn = false;
  private idleSoon() {
    setTimeout(() => {
      if (!this.root.classList.contains('hidden') && !this.busy) this.onIdle();
    }, 350);
  }

  show(on: boolean) {
    this.root.classList.toggle('hidden', !on);
    if (on) {
      this.refresh();
      this.fitLogo();
      this.onShow();
      this.idleSoon();
    }
    else {
      this.close();
      this.crateEl.classList.add('hidden');
    }
  }

  /** 7.0.1: Menü an jede Fenstergröße anpassen: Logo unter die Anzeigen oben und neben die Bestenliste,
   *  nie über die Zeile über Play; reicht der Platz nicht, wird das Logo kleiner und zuletzt fällt die Liste weg. */
  fitLogo() {
    const logo = document.querySelector<HTMLElement>('.logo');
    const main = document.querySelector<HTMLElement>('.m-main');
    const bottom = document.querySelector<HTMLElement>('.m-bottom');
    const lb = document.getElementById('lb');
    if (!logo || !main || !bottom || !lb || this.root.classList.contains('hidden')) return;
    const img = logo.querySelector('img')!;
    img.style.width = '';
    img.style.height = '';
    logo.style.marginTop = '';
    this.root.classList.remove('lb-off', 'logo-off');
    const list = lb.querySelector<HTMLElement>('.lb-list');
    lb.style.maxHeight = '';
    if (list) list.style.maxHeight = '';
    for (const li of lb.querySelectorAll<HTMLElement>('.lb-list li')) li.style.visibility = '';
    const rect = (e: Element) => e.getBoundingClientRect();
    const hits = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const lbFloat = ['fixed', 'absolute'].includes(getComputedStyle(lb).position);
    const shrink = (k: number) => {
      img.style.width = `${Math.max(40, img.offsetWidth * k)}px`;
      img.style.height = 'auto';
    };
    let l = rect(logo);
    if (!l.height) return;
    // 1. nicht unter den Anzeigen oben (Tablet hochkant, kleine Fenster)
    for (const c of document.querySelectorAll('.m-top > *')) {
      if (!c.getClientRects().length) continue;
      const r = rect(c);
      if (hits(l, r)) {
        logo.style.marginTop = `${parseFloat(getComputedStyle(logo).marginTop) + r.bottom + 8 - l.top}px`;
        l = rect(logo);
      }
    }
    // 2. nicht unter die Bestenliste, wenn sie rechts schwebt
    if (lbFloat && lb.getClientRects().length) {
      const r = rect(lb);
      if (hits(l, r)) shrink((r.left - 12 - l.left) / l.width);
    }
    // 3. senkrecht: Logo (+ Liste hochkant) muss über den Block mit Play passen
    const room = () => {
      const m = rect(main);
      const top = Math.min(rect(bottom).top, m.bottom - bottom.offsetHeight);
      // hochkant liegt die Liste unter dem Logo; ist das Logo weg, zählt allein die Unterkante der Liste
      const inFlow = !lbFloat && !this.root.classList.contains('lb-off') && lb.getClientRects().length;
      if (inFlow && this.root.classList.contains('logo-off')) return top - 12 - rect(lb).bottom;
      const list = inFlow ? lb.offsetHeight + parseFloat(getComputedStyle(lb).marginTop) : 0;
      return top - 12 - list - rect(logo).bottom;
    };
    let gap = room();
    if (gap < 0) {
      l = rect(logo);
      // 7.1: hochkant hat die Bestenliste Vorrang: erst wird das Logo kleiner, dann fällt das Logo weg (nicht die Liste)
      const minH = Math.min(l.height, 70);
      if (lbFloat || l.height + gap >= minH) shrink(Math.max(minH, l.height + gap) / l.height);
      else {
        this.root.classList.add('logo-off');
        gap = room();
        // reicht es auch ohne Logo nicht (Top 10 offen, kleines Handy): die Liste wird scrollbar statt zu verschwinden
        if (gap < 0) {
          const h = lb.offsetHeight + gap;
          if (h >= 90) lb.style.maxHeight = `${h}px`;
          else this.root.classList.add('lb-off');
        }
      }
    }
    // 4. scrollt die Liste, nur ganze Zeilen zeigen (sonst hängt unten eine halbe Zeile)
    if (list && lb.getClientRects().length && list.scrollHeight > list.clientHeight + 2) {
      const row = list.querySelector<HTMLElement>('li:not(.lb-gap)')?.offsetHeight || 28;
      list.style.maxHeight = `${Math.max(row, Math.floor(list.clientHeight / row) * row)}px`;
    }
  }

  refresh() {
    const s = this.h.save;
    $('menuPts').textContent = short(s.points);
    $('menuBest').textContent = short(s.bestRun);
    $('menuBestWrap').classList.toggle('hidden', s.bestRun <= 0);
    // 7.0.1: kein Pokal-Zähler mehr oben (Menü ruhig); in den Pokal-Raum führt die Zeile über Play
    $('panelPts').textContent = fmt(s.points);
    const lv = levelOf(s.xp);
    $('menuLvl').textContent = String(lv.level);
    ($('menuXp') as HTMLElement).style.transform = `scaleX(${lv.into / lv.need})`;
    $('menuLvlWrap').title = `Level ${lv.level}: ${fmt(lv.into)} / ${fmt(lv.need)} XP`;
    const cheapest = Math.min(...CRATES.map((c) => c.price));
    // Geschenk-Kisten zuerst zeigen (pulsierend), sonst wie viele man kaufen kann
    const gifts = s.gifts.length;
    const can = gifts || Math.floor(s.points / cheapest);
    const dot = $('crateDot');
    dot.classList.toggle('on', can > 0);
    dot.classList.toggle('gift', gifts > 0);
    dot.textContent = can > 9 ? '9+' : String(can);
    // Fortschritts-Leiste über dem Play-Knopf: erst die Rookie Road (10 Läufe), danach das Tagesziel (5 Läufe)
    const next = BOARDS[s.board + 1];
    const bdot = $('boardDot');
    bdot.classList.toggle('on', !!next && s.points >= next.price);
    if (this.current) this.render();
  }

  /** Stepper: erledigte Punkte gefüllt, nächster Lauf hervorgehoben, Belohnungen als Symbol */
  open(kind: PanelKind) {
    if (kind === 'trophies' && this.current !== 'trophies') this.troView = 'mine';
    this.current = kind;
    this.panel.classList.remove('hidden');
    document.body.classList.add('panel-open');
    this.render();
    this.body.scrollTop = 0;
    ($('panelClose') as HTMLButtonElement).focus({ preventScroll: true });
    this.h.onLayout();
  }

  close() {
    if (!this.current) return;
    this.current = null;
    this.panel.classList.add('hidden');
    document.body.classList.remove('panel-open');
    this.returnFocus?.focus({ preventScroll: true });
    this.h.onLayout();
    this.idleSoon();
  }

  /** Gratis-Kiste (nach dem Belohnungs-Video) öffnen */
  openFree(c: Crate, label = 'Free ') {
    this.freeLabel = label;
    this.openCrates(c, 1, true);
  }
  private freeLabel = 'Free ';

  private render() {
    const s = this.h.save;
    $('panelPts').textContent = fmt(s.points);
    this.body.innerHTML = '';
    this.tabs.innerHTML = '';
    this.tabs.classList.remove('has-tro');
    if (this.current === 'boards') this.renderBoards(s);
    else if (this.current === 'crates') this.renderCrates(s);
    else if (this.current === 'locker') this.renderLocker(s);
    else if (this.current === 'missions') this.renderMissions(s);
    else if (this.current === 'trophies') this.renderTrophies(s);
  }

  private renderBoards(s: SaveData) {
    this.title.textContent = 'Boards';
    const wall = document.createElement('div');
    wall.className = 'boards';
    const segs = (v: number) => {
      const n = Math.round(1 + v * 4);
      return `<div class="segs">${[0, 1, 2, 3, 4].map((k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</div>`;
    };
    BOARDS.forEach((b, i) => {
      const owned = i <= s.board;
      const el = document.createElement('div');
      el.className = 'bcard' + (i === s.board ? ' riding' : '') + (!owned && i > s.board + 1 ? ' locked' : '');
      el.innerHTML = `${i === s.board ? '<span class="flag">Riding</span>' : ''}<div class="bimg"><img alt="" src="${tierImg(i)}"></div><h3>${b.name}</h3>
        <div class="stats"><span>Speed</span>${segs(b.speed)}<span>Pop</span>${segs(b.pop)}<span>Spin</span>${segs(b.spin)}</div>`;
      const btn = document.createElement('button');
      btn.className = 'btn sm';
      if (owned) {
        btn.textContent = i === s.board ? 'Your board' : 'Owned';
        btn.disabled = true;
      } else if (i === s.board + 1) {
        btn.className = 'btn sm primary';
        btn.innerHTML = `<span class="price">${FLAKE} ${fmt(b.price)}</span>`;
        btn.disabled = s.points < b.price;
        btn.setAttribute('aria-label', `Buy ${b.name} for ${fmt(b.price)} flakes`);
        btn.onclick = () => {
          if (this.h.onBuyBoard(i)) this.render();
          else this.h.deny();
        };
      } else {
        btn.innerHTML = `<span class="price"><svg width="12" height="12" fill="currentColor" aria-hidden="true"><use href="#i-lock"/></svg> ${fmt(b.price)}</span>`;
        btn.title = `Buy ${BOARDS[i - 1].name} first`;
        btn.disabled = true;
      }
      el.appendChild(btn);
      wall.appendChild(el);
    });
    this.body.appendChild(wall);
    const note = document.createElement('p');
    note.className = 'panel-note';
    note.textContent = 'Each board rides faster, pops higher and spins quicker than the one before. Buy them in order.';
    this.body.appendChild(note);
    this.renderRunLen(s);
  }

  /** Upgrade-Karte "Longer runs" unter den Boards */
  private renderRunLen(s: SaveData) {
    const lvl = s.runLen, max = RUN_PRICES.length;
    const el = document.createElement('div');
    el.className = 'upcard';
    const pips = Array.from({ length: max }, (_, k) => `<i class="${k < lvl ? 'on' : ''}"></i>`).join('');
    el.innerHTML = `<div class="up-ic"><svg aria-hidden="true"><use href="#i-flag"/></svg></div>
      <div class="up-txt"><h3>Longer runs</h3><p>${lvl >= max ? 'Maxed out. Every run is as long as it gets.' : `+${RUN_STEP} m to the finish, about ${RUN_SECS} s more to score`}</p><div class="pips" aria-label="Level ${lvl} of ${max}">${pips}</div></div>`;
    const btn = document.createElement('button');
    if (lvl >= max) {
      btn.className = 'btn sm';
      btn.textContent = 'Max';
      btn.disabled = true;
    } else {
      const price = RUN_PRICES[lvl];
      btn.className = 'btn sm primary';
      btn.innerHTML = `<span class="price">${FLAKE} ${fmt(price)}</span>`;
      btn.disabled = s.points < price;
      btn.setAttribute('aria-label', `Make runs longer for ${fmt(price)} flakes`);
      btn.onclick = () => {
        if (this.h.onBuyRunLen()) this.render();
        else this.h.deny();
      };
    }
    el.appendChild(btn);
    this.body.appendChild(el);
  }

  /** Level und drei Missionen */
  private renderMissions(s: SaveData) {
    this.title.textContent = 'Missions';
    const lv = levelOf(s.xp);
    const next = levelReward(lv.level + 1);
    const card = document.createElement('div');
    card.className = 'lvcard';
    card.innerHTML = `<div class="lv-num"><small>Level</small><b>${lv.level}</b></div>
      <div class="lv-txt"><div class="lv-bar"><em style="transform:scaleX(${lv.into / lv.need})"></em></div>
      <p><span>${fmt(lv.into)} / ${fmt(lv.need)} XP</span><span>Level ${lv.level + 1}: <b></b></span></p></div>`;
    card.querySelector('p b')!.textContent = rewardText(next);
    this.body.appendChild(card);
    const list = document.createElement('ol');
    list.className = 'mlist';
    for (const m of s.missions) {
      const li = document.createElement('li');
      const k = Math.min(1, m.n / m.target);
      li.innerHTML = `<div class="m-txt"><h3></h3><div class="m-bar"><em style="transform:scaleX(${k})"></em></div><span>${missionProgress(m)}</span></div>
        <div class="m-rw">${FLAKE}<b>${fmt(missionReward(m))}</b><small>+${MISSION_XP} XP</small></div>`;
      li.querySelector('h3')!.textContent = missionText(m);
      list.appendChild(li);
    }
    this.body.appendChild(list);
    const note = document.createElement('p');
    note.className = 'panel-note';
    note.textContent = 'Missions count across all your runs. Finish one and a harder one takes its place. Every run earns XP, and each new level gives a reward.';
    this.body.appendChild(note);    // 7.2: Signature-Tricks (schalten mit dem Level frei)
    const h = document.createElement('h3');
    h.className = 'sig-head';
    h.textContent = 'Signature tricks';
    this.body.appendChild(h);
    const book = document.createElement('ol');
    book.className = 'sig-book';
    for (const t of SIGS) {
      const open = lv.level >= t.level;
      const done = s.sigs.includes(t.id);
      const li = document.createElement('li');
      li.className = open ? (done ? 'done' : 'open') : 'locked';
      li.innerHTML = `<span class="sb-name"></span>${open ? `<span class="sb-keys">${recipeHtml(t)}</span>` : ''}<span class="sb-st">${!open ? `Level ${t.level}` : done ? `✓ +${SIG_AGAIN}` : `+${SIG_FIRST}`}</span>`;
      li.querySelector('.sb-name')!.textContent = t.name;
      book.appendChild(li);
    }
    this.body.appendChild(book);
    const n2 = document.createElement('p');
    n2.className = 'panel-note';
    n2.textContent = `Land one in a single jump for flakes: +${SIG_FIRST} the first time, then +${SIG_AGAIN} once per run. Arrows are the moves in the air (← or → both spin).`;
    this.body.appendChild(n2);
  }

  private renderCrates(s: SaveData) {
    this.title.textContent = 'Crates';
    for (const c of CRATES) {
      const el = document.createElement('div');
      el.className = 'ccard';
      const total = Object.values(c.weights).reduce((a, b) => a + b, 0);
      const odds = RARITIES.map((r) => {
        const p = (c.weights[r.id] / total) * 100;
        const txt = p === 0 ? '0%' : p < 1 ? p.toFixed(1) + '%' : Math.round(p) + '%';
        return `<span class="${p === 0 ? 'zero' : ''}" title="${r.name}">${mark(r.id, 14)}${txt}</span>`;
      }).join('');
      el.innerHTML = `<div class="art">${crateArt(c)}</div><h3>${c.name}</h3><p>${c.blurb}</p><div class="odds">${odds}</div>`;
      const row = document.createElement('div');
      row.className = 'open-row';
      const mine = s.gifts.filter((g) => g === c.id).length;
      if (mine) {
        el.classList.add('has-gift');
        const g = document.createElement('button');
        g.className = 'btn primary gift-btn';
        g.innerHTML = `<b>Open free</b><small>${mine > 1 ? `${mine} waiting` : 'Your reward'}</small>`;
        g.setAttribute('aria-label', `Open your free ${c.name}`);
        g.onclick = () => this.h.onOpenGift(c.id);
        row.appendChild(g);
      }
      for (const m of CRATE_MULTI) {
        const price = c.price * m.pay;
        const btn = document.createElement('button');
        btn.className = 'btn' + (m.n === 1 && !mine ? ' primary' : '');
        btn.innerHTML = `<b>Open ${m.n}</b><small>${FLAKE} ${fmt(price)}</small>${m.pay < m.n ? `<em>${m.n - m.pay} free</em>` : ''}`;
        btn.disabled = s.points < price;
        btn.setAttribute('aria-label', `Open ${m.n} ${c.name}${m.n > 1 ? 's' : ''} for ${fmt(price)} flakes`);
        btn.onclick = () => this.openCrates(c, m.n);
        row.appendChild(btn);
      }
      el.appendChild(row);
      this.body.appendChild(el);
    }
    const note = document.createElement('p');
    note.className = 'panel-note';
    note.innerHTML = `Crates hold board graphics, outfits and snow trails, from bunny hill to gold peak. Doubles pay flakes back, up to ${fmt(DUPLICATE_REFUND.mythic)}.`;
    this.body.appendChild(note);
  }

  /** Reiter des Lockers; ab 7.0 (Server mit Pokalen, nach dem ersten Lauf) dazu das Pokal-Regal als letzter Reiter */
  private lockerTabs(s: SaveData) {
    const kinds: [Skin['kind'], string][] = [['board', 'Boards'], ['outfit', 'Outfits'], ['trail', 'Trails']];
    for (const [k, label] of kinds) {
      const all = SKINS.filter((x) => x.kind === k);
      const own = all.filter((x) => s.owned.includes(x.id)).length;
      const t = document.createElement('button');
      t.className = 'tab' + (this.current === 'locker' && k === this.lockerTab ? ' on' : '');
      t.innerHTML = `${label}<small>${own}/${all.length}</small>`;
      t.onclick = () => {
        this.h.click();
        this.lockerTab = k;
        this.current = 'locker';
        this.render();
      };
      this.tabs.appendChild(t);
    }
  }

  /** Pokal-Raum (7.1): eigene Pokale (Regal, heutiges Rennen, Verlauf) und die besten Pokal-Sammler */
  private renderTrophies(s: SaveData) {
    this.title.textContent = 'Trophies';
    for (const [k, label] of [['mine', 'My trophies'], ['top', 'Top riders']] as const) {
      const t = document.createElement('button');
      t.className = 'tab' + (this.troView === k ? ' on' : '');
      t.textContent = label;
      t.onclick = () => {
        if (this.troView === k) return;
        this.h.click();
        this.troView = k;
        this.render();
        this.body.scrollTop = 0;
      };
      this.tabs.appendChild(t);
    }
    if (this.troView === 'top') this.renderTopRiders();
    else this.renderMyTrophies(s);
  }

  private renderMyTrophies(s: SaveData) {
    const info = this.trophyInfo?.() ?? { counts: s.trophies, list: [], streak: 0, bRank: 20, rank: 0, tier: 0, left: '' };
    const shelf = document.createElement('div');
    shelf.className = 'tr-shelf';
    ['Gold', 'Silver', 'Bronze'].forEach((name, i) => {
      const n = info.counts[i] || 0;
      const d = document.createElement('div');
      d.className = `tr-slot ${'gsb'[i]}${n ? '' : ' zero'}`;
      d.innerHTML = `<svg class="tr-cup" aria-hidden="true"><use href="#i-cup"/></svg><b>${short(n)}</b><span>${name}</span>`;
      d.setAttribute('aria-label', `${fmt(n)} ${name}`);
      shelf.appendChild(d);
    });
    this.body.appendChild(shelf);

    // heutiges Rennen: eigener Platz und die drei Stufen mit ihrer Belohnung
    const today = document.createElement('section');
    today.className = 'tr-today';
    const now =
      info.rank > 0
        ? info.tier
          ? `You're <b>#${fmt(info.rank)}</b> today: <b class="z${info.tier}">${TIER_NAME[info.tier]}</b> if you hold it!`
          : `You're <b>#${fmt(info.rank)}</b> today. Top ${info.bRank} wins a trophy!`
        : `Finish in today's top ${info.bRank} to win a trophy!`;
    const rows: [string, string, string][] = [
      ['Gold', '#1 – 3', 'Pro Crate'],
      ['Silver', '#4 – 10', 'Powder Crate'],
      ['Bronze', `#11 – ${info.bRank}`, '2,000 flakes'],
    ];
    today.innerHTML =
      `<h3>Today's race</h3><p class="tr-now">${now}</p><ol class="tr-ladder">` +
      rows
        .map(
          ([n, r, w], i) =>
            `<li class="${'gsb'[i]}${info.tier === i + 1 ? ' on' : ''}"><svg aria-hidden="true"><use href="#i-cup"/></svg><span>${n}</span><em>${r}</em><small>${w}</small></li>`
        )
        .join('') +
      `</ol><p class="tr-reset">${info.left ? `Trophies are handed out in <b>${info.left}</b>` : 'Trophies are handed out at 00:00 UTC'}</p>`;
    this.body.appendChild(today);

    if (info.streak >= 1 && info.list.length > 0) {
      const p = document.createElement('p');
      p.className = 'ts-streak';
      p.innerHTML = `Trophy streak: <b>${fmt(info.streak)} ${info.streak > 1 ? 'days' : 'day'}</b>`;
      this.body.appendChild(p);
    }

    const h = document.createElement('h3');
    h.className = 'ts-head';
    h.textContent = 'Your trophies';
    this.body.appendChild(h);
    if (!info.list.length) {
      const p = document.createElement('p');
      p.className = 'ts-empty';
      p.textContent = 'Your trophies will show up here, with the day and your place.';
      this.body.appendChild(p);
      return;
    }
    const ul = document.createElement('ul');
    ul.className = 'ts-list';
    for (const e of info.list) {
      const li = document.createElement('li');
      li.className = 'gsb'[e.tier - 1];
      li.innerHTML = `<svg aria-hidden="true"><use href="#i-cup"/></svg><span>${dayLabel(e.day)}</span><em>${TIER_NAME[e.tier]}</em><b>#${fmt(e.rank)}</b><small>${e.score ? fmt(e.score) + ' pts' : ''}</small>`;
      ul.appendChild(li);
    }
    this.body.appendChild(ul);
  }

  /** Die meisten Pokale (Server-Liste); lädt nach, solange der Reiter offen ist */
  private renderTopRiders() {
    const ol = document.createElement('ol');
    ol.className = 'tr-top';
    ol.innerHTML = '<li class="tr-msg">Loading…</li>';
    this.body.appendChild(ol);
    const seq = ++this.troSeq;
    void (this.trophyTop?.() ?? Promise.resolve(null)).then((v) => {
      if (seq !== this.troSeq || this.current !== 'trophies' || this.troView !== 'top') return;
      if (!v || !v.online) {
        ol.innerHTML = '<li class="tr-msg">Top riders could not load. Try again soon.</li>';
        return;
      }
      if (!v.rows.length) {
        ol.innerHTML = '<li class="tr-msg">No trophies won yet. Be the first!</li>';
        return;
      }
      ol.innerHTML = '';
      const head = document.createElement('li');
      head.className = 'tr-head';
      head.innerHTML = '<i></i><span>Rider</span><em class="g">Gold</em><em class="s">Silver</em><em class="b">Bronze</em>';
      ol.appendChild(head);
      const row = (rank: number, name: string, tr: { g: number; s: number; b: number } | undefined, me: boolean) => {
        const li = document.createElement('li');
        li.className = (rank <= 3 ? 'r' + rank : '') + (me ? ' me' : '');
        const nm = document.createElement('span');
        nm.textContent = name + (me ? ' (you)' : '');
        const rk = document.createElement('i');
        rk.textContent = String(rank);
        li.append(rk, nm);
        for (const k of ['g', 's', 'b'] as const) {
          const c = document.createElement('em');
          const n = tr?.[k] ?? 0;
          c.className = k + (n ? '' : ' zero');
          c.innerHTML = `<svg aria-hidden="true"><use href="#i-cup"/></svg>${short(n)}`;
          li.appendChild(c);
        }
        ol.appendChild(li);
      };
      v.rows.forEach((r, i) => row(i + 1, r.name, r.tr, r.me));
      if (v.me && v.me.rank > v.rows.length) row(v.me.rank, this.myName?.() ?? 'You', v.me.tr, true);
    });
  }

  private renderLocker(s: SaveData) {
    this.title.textContent = 'Locker';
    this.lockerTabs(s);
    const eq = { board: s.eqBoard, outfit: s.eqOutfit, trail: s.eqTrail }[this.lockerTab];
    const grid = document.createElement('div');
    grid.className = 'locker';
    const list = SKINS.filter((x) => x.kind === this.lockerTab).sort((a, b) => rarityIndex(a.rarity) - rarityIndex(b.rarity));
    for (const sk of list) {
      const owned = s.owned.includes(sk.id);
      const el = document.createElement('button');
      el.className = 'lcard' + (owned ? '' : ' locked') + (eq === sk.id ? ' on' : '');
      el.innerHTML = `${mark(sk.rarity, 16)}<img alt="" src="${skinThumb(sk)}"><h4>${owned ? sk.name : rar(sk.rarity).name}</h4>`;
      el.setAttribute('aria-label', owned ? `${sk.name}, ${rar(sk.rarity).name}${eq === sk.id ? ', equipped' : ''}` : `Locked ${rar(sk.rarity).name} ${KIND_NAME[sk.kind]}`);
      if (owned && eq !== sk.id) {
        el.onclick = () => {
          this.h.click();
          this.h.onEquipSkin(sk);
          this.render();
        };
      } else el.disabled = !owned;
      grid.appendChild(el);
    }
    this.body.appendChild(grid);
    const note = document.createElement('p');
    note.className = 'panel-note';
    note.textContent = 'Tap anything you own to wear it. Locked items show which crate tier they come from.';
    this.body.appendChild(note);
  }

  // ---------------------------------------------------------------- Kisten öffnen

  private closeCrate() {
    if (this.spinning) return;
    this.crateEl.classList.add('hidden');
    this.stage.innerHTML = '';
    this.refresh();
    this.h.onLayout();
    this.idleSoon();
  }

  private roll(c: Crate): Skin {
    const total = Object.values(c.weights).reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    let rr: Rarity = 'uncommon';
    for (const x of RARITIES) {
      if (c.weights[x.id] <= 0) continue;
      if ((r -= c.weights[x.id]) <= 0) {
        rr = x.id;
        break;
      }
    }
    const pool = SKINS.filter((s) => s.rarity === rr && !STARTER.includes(s.id));
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private openCrates(c: Crate, n: number, free = false) {
    if (this.spinning) return;
    const res = this.h.onOpenCrates(c, n, free);
    if (!res) {
      this.h.deny();
      return;
    }
    this.h.click();
    this.last = { c, n };
    this.spinning = true;
    this.crateEl.classList.remove('hidden');
    this.h.onLayout();
    this.foot.classList.remove('on');
    this.skipBtn.classList.remove('hidden');
    $('crateTitle').textContent = free ? `${this.freeLabel}${c.name}` : n > 1 ? `${n} × ${c.name}` : c.name;
    if (n === 1) this.spinSingle(c, res[0]);
    else this.spinMulti(c, res);
  }

  private tileHTML(s: Skin, cls: string, size: number) {
    return `<div class="${cls}" style="--rc:${rar(s.rarity).color}">${mark(s.rarity, 16)}<img alt="" src="${skinThumb(s, size)}"><span>${s.name}</span></div>`;
  }

  private spinSingle(c: Crate, res: CrateResult) {
    const WIN = 46;
    const tiles: Skin[] = [];
    for (let i = 0; i < WIN + 6; i++) tiles.push(i === WIN ? res.skin : this.roll(c));
    this.stage.innerHTML = `<div class="reel-wrap"><div class="reel">${tiles.map((s) => this.tileHTML(s, 'tile', 120)).join('')}</div><i class="needle"></i></div>`;
    const reel = this.stage.querySelector('.reel') as HTMLElement;
    const first = reel.firstElementChild!.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(reel).columnGap) || 10;
    const tileW = first.width + gap;
    const wrapW = reel.parentElement!.getBoundingClientRect().width;
    const offset = (Math.random() - 0.5) * (first.width - 24);
    const endX = -(WIN * tileW + first.width / 2 - wrapW / 2 + offset);
    const startX = wrapW / 2 - tileW * 1.5;
    const dur = 5200;
    const t0 = performance.now();
    let lastIdx = -1;
    let stop = false;
    const ease = (t: number) => 1 - Math.pow(1 - t, 4);
    const end = () => {
      if (stop) return;
      stop = true;
      reel.style.transform = `translateX(${endX}px)`;
      this.revealSingle(res);
    };
    this.finish = end;
    const frame = (now: number) => {
      if (stop) return;
      const t = Math.min(1, (now - t0) / dur);
      const x = startX + (endX - startX) * ease(t);
      reel.style.transform = `translateX(${x}px)`;
      const idx = Math.floor((wrapW / 2 - x) / tileW);
      if (idx !== lastIdx) {
        lastIdx = idx;
        this.h.tick(1 + Math.min(0.6, t * 0.3));
      }
      if (t < 1) requestAnimationFrame(frame);
      else end();
    };
    reel.style.transform = `translateX(${startX}px)`;
    requestAnimationFrame(frame);
  }

  private revealSingle(res: CrateResult) {
    const s = res.skin;
    const x = rar(s.rarity);
    this.h.reveal(rarityIndex(s.rarity));
    setTimeout(() => {
      this.stage.innerHTML = `<div class="reveal-card" style="--rc:${x.color}">
        <img alt="" src="${skinThumb(s, 200)}">
        <span class="rrow">${mark(s.rarity, 18)}${x.name} ${KIND_NAME[s.kind]}</span>
        <h3>${s.name}</h3>
        ${res.dupe ? `<span class="status dupe">Double: +${fmt(DUPLICATE_REFUND[s.rarity])} flakes</span>` : '<span class="status">New</span>'}
        ${res.dupe ? '' : '<button class="btn sm primary equip">Wear it</button>'}
      </div>`;
      const eqBtn = this.stage.querySelector('.equip') as HTMLButtonElement | null;
      if (eqBtn)
        eqBtn.onclick = () => {
          this.h.click();
          this.h.onEquipSkin(s);
          eqBtn.textContent = 'Wearing it';
          eqBtn.disabled = true;
        };
      this.done([res]);
    }, 450);
  }

  private spinMulti(c: Crate, res: CrateResult[]) {
    const n = res.length;
    const strips: Skin[][] = res.map((r, i) => {
      const len = 14 + i * 2;
      const arr: Skin[] = [];
      for (let k = 0; k < len; k++) arr.push(k === len - 2 ? r.skin : this.roll(c));
      return arr;
    });
    this.stage.innerHTML = `<div class="multi ${n === 10 ? 'n10' : 'n5'}">${strips
      .map((arr, i) => `<div class="mreel" data-i="${i}"><span class="tag${res[i].dupe ? ' dupe' : ''}">${res[i].dupe ? '+' + fmt(DUPLICATE_REFUND[res[i].skin.rarity]) : 'New'}</span><div class="mstrip">${arr.map((s) => this.tileHTML(s, 'mtile', 100)).join('')}</div></div>`)
      .join('')}</div>`;
    const reels = Array.from(this.stage.querySelectorAll<HTMLElement>('.mreel'));
    // Höhe der Kachel, nicht der Walze: deren Rahmen zählte mit, dann blieb jede Walze ein Stück zu weit unten stehen
    const tileH = reels[0].querySelector<HTMLElement>('.mtile')!.offsetHeight;
    const t0 = performance.now();
    const stopped = new Array(n).fill(false);
    let lastTick = 0;
    let stop = false;
    const ease = (t: number) => 1 - Math.pow(1 - t, 3);
    const land = (i: number) => {
      if (stopped[i]) return;
      stopped[i] = true;
      const el = reels[i];
      const strip = el.querySelector('.mstrip') as HTMLElement;
      strip.style.transform = `translateY(${-(strips[i].length - 2) * tileH}px)`;
      el.style.setProperty('--rc', rar(res[i].skin.rarity).color);
      el.classList.add('done');
      const ri = rarityIndex(res[i].skin.rarity);
      if (ri >= 2 && !stop) this.h.reveal(ri);
      else this.h.tick(1.5);
      el.onclick = () => {
        if (this.spinning) return;
        this.h.click();
        this.h.onEquipSkin(res[i].skin);
        const kind = res[i].skin.kind;
        reels.forEach((r, k) => {
          if (res[k].skin.kind === kind) r.classList.toggle('equipped', res[k].skin.id === res[i].skin.id);
        });
      };
    };
    const end = () => {
      if (stop) return;
      stop = true;
      for (let i = 0; i < n; i++) land(i);
      const best = Math.max(...res.map((r) => rarityIndex(r.skin.rarity)));
      this.h.reveal(best);
      this.done(res);
    };
    this.finish = end;
    const frame = (now: number) => {
      if (stop) return;
      let all = true;
      for (let i = 0; i < n; i++) {
        if (stopped[i]) continue;
        const dur = 1500 + i * 230;
        const t = Math.min(1, (now - t0) / dur);
        const y = -(strips[i].length - 2) * tileH * ease(t);
        (reels[i].querySelector('.mstrip') as HTMLElement).style.transform = `translateY(${y}px)`;
        if (t >= 1) land(i);
        else all = false;
      }
      if (now - lastTick > 70 && !all) {
        lastTick = now;
        this.h.tick(1.1);
      }
      if (all) end();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private done(res: CrateResult[]) {
    this.spinning = false;
    this.finish = null;
    this.skipBtn.classList.add('hidden');
    const fresh = res.filter((r) => !r.dupe).length;
    const dupes = res.filter((r) => r.dupe);
    const back = dupes.reduce((a, r) => a + DUPLICATE_REFUND[r.skin.rarity], 0);
    const sum = $('crateSum');
    if (res.length === 1) sum.innerHTML = res[0].dupe ? 'Already in your locker, so you got flakes back.' : 'Added to your locker.';
    else {
      const parts: string[] = [];
      if (fresh) parts.push(`<b>${fresh} new</b> for your locker`);
      if (dupes.length) parts.push(`<b>${dupes.length} double${dupes.length > 1 ? 's' : ''}</b> paid back ${fmt(back)} flakes`);
      sum.innerHTML = parts.join(', ') + '. Tap an item to wear it.';
    }
    const l = this.last!;
    const price = l.c.price * (CRATE_MULTI.find((m) => m.n === l.n)?.pay ?? l.n);
    this.againBtn.innerHTML = `Open ${l.n} more <span class="price">${FLAKE} ${fmt(price)}</span>`;
    this.againBtn.disabled = this.h.save.points < price;
    this.foot.classList.add('on');
    this.h.changed();
  }
}
