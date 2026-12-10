// Spielwerte an einer Stelle: Physik, Boards, Skins und Kisten.

export const G = 16; // Schwerkraft (arcade: etwas schwebender als echt)
export const SUBSTEP = 1 / 120;

export interface BoardTier {
  name: string;
  price: number;
  /** 0..1 Werte, werden in physics in echte Zahlen übersetzt */
  speed: number;
  pop: number;
  spin: number;
}

export const BOARDS: BoardTier[] = [
  { name: 'Rental Plank', price: 0, speed: 0, pop: 0, spin: 0 },
  { name: 'Park Twin', price: 10000, speed: 0.15, pop: 0.2, spin: 0.2 },
  { name: 'Butter Stick', price: 35000, speed: 0.3, pop: 0.35, spin: 0.45 },
  { name: 'Pipe Slayer', price: 100000, speed: 0.5, pop: 0.55, spin: 0.6 },
  { name: 'Big Air Beast', price: 250000, speed: 0.7, pop: 0.8, spin: 0.75 },
  { name: 'Cloud Nine', price: 600000, speed: 1, pop: 1, spin: 1 },
];

/** Seltenheit = Pisten-Schwierigkeit. color = Akzent (Leuchten, Balken), mark = Farbe des Symbols */
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic';
export type MarkShape = 'dot' | 'circle' | 'square' | 'diamond' | 'double' | 'peak';
export const RARITIES: { id: Rarity; name: string; color: string; mark: string; shape: MarkShape }[] = [
  { id: 'common', name: 'Bunny Hill', color: '#9AA6B5', mark: '#9AA6B5', shape: 'dot' },
  { id: 'uncommon', name: 'Green Circle', color: '#22A54B', mark: '#22A54B', shape: 'circle' },
  { id: 'rare', name: 'Blue Square', color: '#1F66E0', mark: '#1F66E0', shape: 'square' },
  { id: 'epic', name: 'Black Diamond', color: '#8A4DFF', mark: '#0E1730', shape: 'diamond' },
  { id: 'legendary', name: 'Double Black', color: '#FF5B14', mark: '#0E1730', shape: 'double' },
  { id: 'mythic', name: 'Gold Peak', color: '#F5B700', mark: '#E0A100', shape: 'peak' },
];
export const rarityIndex = (r: Rarity) => RARITIES.findIndex((x) => x.id === r);

export type Pattern = 'solid' | 'stripes' | 'chevron' | 'checker' | 'flame' | 'stars' | 'fade' | 'camo' | 'zigzag' | 'dots' | 'galaxy' | 'gold' | 'split' | 'lightning' | 'topo' | 'peaks' | 'halftone' | 'tape' | 'waves';

export interface BoardSkin { kind: 'board'; id: string; name: string; rarity: Rarity; pattern: Pattern; colors: string[] }
export interface OutfitSkin { kind: 'outfit'; id: string; name: string; rarity: Rarity; jacket: number; pants: number; helmet: number; goggles: number; trim: number }
export interface TrailSkin { kind: 'trail'; id: string; name: string; rarity: Rarity; colors: number[] }
export type Skin = BoardSkin | OutfitSkin | TrailSkin;

const b = (id: string, name: string, rarity: Rarity, pattern: Pattern, ...colors: string[]): BoardSkin => ({ kind: 'board', id, name, rarity, pattern, colors });
const o = (id: string, name: string, rarity: Rarity, jacket: number, pants: number, helmet: number, goggles: number, trim: number): OutfitSkin => ({ kind: 'outfit', id, name, rarity, jacket, pants, helmet, goggles, trim });
const t = (id: string, name: string, rarity: Rarity, ...colors: number[]): TrailSkin => ({ kind: 'trail', id, name, rarity, colors });

export const SKINS: Skin[] = [
  // Startausrüstung
  b('b_basic', 'Plain Jane', 'common', 'solid', '#e9edf2', '#9aa7b8'),
  o('o_basic', 'Rental Fit', 'common', 0xff7a3d, 0x2b3a67, 0xf2f4f8, 0x2a2f45, 0xffd23f),
  t('t_basic', 'Fresh Snow', 'common', 0xffffff),
  // Common
  b('b_mint', 'Mint Condition', 'common', 'stripes', '#8ff0c8', '#ffffff', '#2a6b5a'),
  b('b_sky', 'Blue Bird', 'common', 'fade', '#7fd0ff', '#ffffff'),
  b('b_cherry', 'Cherry Pop', 'common', 'dots', '#ff5d6c', '#ffe0e4'),
  o('o_olive', 'Backcountry', 'common', 0x6b7d3a, 0x3b3226, 0x2b2b2b, 0xff9f1a, 0xd9d2b0),
  o('o_sky', 'Bluebird Day', 'common', 0x5ab8ff, 0xf2f2f2, 0xffffff, 0x2a2f45, 0x1f5fbf),
  t('t_ice', 'Ice Dust', 'common', 0xc9f0ff),
  b('b_slate', 'Slate Grey', 'common', 'tape', '#5d6b7e', '#e9edf2', '#ff5b14'),
  b('b_pine', 'Pine Needle', 'common', 'stripes', '#1f5e46', '#e8f4ee', '#0f3326'),
  o('o_rental2', 'Lift Op', 'common', 0xd8342c, 0x2b2b33, 0x1d1f26, 0x9fd8ff, 0xf2f2f2),
  t('t_dust', 'Corduroy', 'common', 0xe8eef6, 0xc9d6e6),
  // Uncommon
  b('b_chevron', 'Arrowhead', 'uncommon', 'chevron', '#ffd23f', '#1d2440'),
  b('b_checker', 'Checkmate', 'uncommon', 'checker', '#111522', '#f4f4f4'),
  b('b_zig', 'Zig Zag', 'uncommon', 'zigzag', '#ff7ad9', '#3a1d5c'),
  o('o_lemon', 'Lemon Drop', 'uncommon', 0xffe14d, 0x262a3d, 0x262a3d, 0x4dc3ff, 0xffffff),
  o('o_pink', 'Bubblegum', 'uncommon', 0xff8fc8, 0x7a5cff, 0xffffff, 0x2a2f45, 0xffe14d),
  t('t_mint', 'Mint Spray', 'uncommon', 0x7dffc4),
  b('b_topo', 'Topo Map', 'uncommon', 'topo', '#f3efe2', '#c58b4a', '#5c7a4a'),
  b('b_wave', 'Wave Rider', 'uncommon', 'waves', '#0d6efd', '#bfe3ff', '#ffffff'),
  o('o_mint', 'Mint Chip', 'uncommon', 0x8ff0c8, 0x3b2a22, 0xffffff, 0x2a2f45, 0x3b2a22),
  o('o_patrol', 'Ski Patrol', 'uncommon', 0xd92b2b, 0x1d1f26, 0xd92b2b, 0x1d1f26, 0xffffff),
  t('t_lime', 'Lime Spray', 'uncommon', 0xb6ff3d, 0xeaff9e),
  // Rare
  b('b_camo', 'Snow Camo', 'rare', 'camo', '#e8eef5', '#a9b8c9', '#6d7f94'),
  b('b_split', 'Split Decision', 'rare', 'split', '#ff4d4d', '#3d7bff'),
  b('b_stars', 'Night Shift', 'rare', 'stars', '#1a1f4a', '#ffe680'),
  o('o_tux', 'Tuxedo Run', 'rare', 0x1b1d26, 0x1b1d26, 0x1b1d26, 0xffd23f, 0xffffff),
  o('o_retro', 'Retro 86', 'rare', 0x00c2b8, 0xff4fa0, 0xffe14d, 0x2a2f45, 0x6b3dff),
  t('t_sky', 'Sky Trail', 'rare', 0x4fb3ff, 0xffffff),
  b('b_peaks', 'Alpenglow', 'rare', 'peaks', '#ffb38a', '#7a3d6b', '#fff1e6'),
  b('b_half', 'Halftone', 'rare', 'halftone', '#13254b', '#ff5b14'),
  o('o_night', 'Night Groom', 'rare', 0x13254b, 0x0c1326, 0xff5b14, 0x9fd8ff, 0xff5b14),
  o('o_sorbet', 'Sorbet', 'rare', 0xffb38a, 0x9b7bff, 0xffe3d1, 0x2a2f45, 0xffffff),
  t('t_sunset', 'Sunset Line', 'rare', 0xff5b14, 0xffb21a, 0xff7ad9),
  // Epic
  b('b_flame', 'Hot Lap', 'epic', 'flame', '#1b1b1f', '#ff5a1f', '#ffd23f'),
  b('b_bolt', 'Thunderstruck', 'epic', 'lightning', '#2b1d6b', '#7ff7ff', '#ffffff'),
  o('o_neon', 'Neon Rider', 'epic', 0x16f2b0, 0x16161f, 0x16161f, 0xff3fa4, 0x16f2b0),
  o('o_lava', 'Lava Suit', 'epic', 0xff4d1a, 0x1b1b1f, 0xffb21a, 0x1b1b1f, 0xffe14d),
  t('t_fire', 'Afterburner', 'epic', 0xff5a1f, 0xffd23f),
  b('b_aurora', 'Aurora', 'epic', 'fade', '#0b1f3a', '#2bffb0', '#8a4dff'),
  o('o_astro', 'Astronaut', 'epic', 0xf2f4f8, 0xf2f4f8, 0xffffff, 0xffb21a, 0xff5b14),
  t('t_aurora', 'Northern Lights', 'epic', 0x2bffb0, 0x3d7bff, 0x8a4dff),
  // Legendary
  b('b_galaxy', 'Galaxy Brain', 'legendary', 'galaxy', '#0b0a2a', '#7a3dff', '#ff4fd8', '#ffffff'),
  o('o_yeti', 'Whiteout', 'legendary', 0xf4f7ff, 0xf4f7ff, 0xbfe3ff, 0x1d2a4a, 0x7cc6ff),
  t('t_rainbow', 'Rainbow Road', 'legendary', 0xff4d4d, 0xffb21a, 0xffe14d, 0x3ddc84, 0x3d7bff, 0x9b4dff),
  b('b_blackout', 'Blackout', 'legendary', 'topo', '#0e1117', '#2a3140', '#ff5b14'),
  o('o_ice', 'Ice King', 'legendary', 0xbfe9ff, 0x2a6bd6, 0xe8f7ff, 0x0e1730, 0x7cf4ff),
  t('t_comet', 'Comet Tail', 'legendary', 0xffffff, 0x7cf4ff, 0x8a4dff),
  // Mythic
  b('b_gold', 'Solid Gold', 'mythic', 'gold', '#ffd23f', '#fff3b0', '#b8860b'),
  o('o_gold', 'Golden Legend', 'mythic', 0xffc21a, 0xffc21a, 0xfff3b0, 0x1b1b1f, 0xffffff),
  t('t_gold', 'Gold Dust', 'mythic', 0xfff3b0, 0xffc21a, 0xb8860b),
];

export const skinById = (id: string) => SKINS.find((s) => s.id === id);
export const STARTER = ['b_basic', 'o_basic', 't_basic'];

export interface Crate { id: string; name: string; price: number; color: string; blurb: string; weights: Record<Rarity, number> }
export const CRATES: Crate[] = [
  { id: 'c_basic', name: 'Powder Crate', price: 5000, color: '#7CC4FF', blurb: 'Mostly easy runs, now and then a black.', weights: { common: 58, uncommon: 27, rare: 11, epic: 3.2, legendary: 0.7, mythic: 0.1 } },
  { id: 'c_pro', name: 'Pro Crate', price: 15000, color: '#FF5B14', blurb: 'Better odds on blacks and double blacks.', weights: { common: 22, uncommon: 36, rare: 27, epic: 11, legendary: 3.4, mythic: 0.6 } },
  { id: 'c_summit', name: 'Summit Crate', price: 40000, color: '#F5B700', blurb: 'No bunny hills. Best shot at gold.', weights: { common: 0, uncommon: 20, rare: 40, epic: 26, legendary: 11, mythic: 3 } },
];

/** Mehrere auf einmal: Anzahl und Preis-Faktor (10er zahlt 9) */
export const CRATE_MULTI: { n: number; pay: number }[] = [
  { n: 1, pay: 1 },
  { n: 5, pay: 5 },
  { n: 10, pay: 9 },
];

/** Punkte, die ein doppelter Skin zurückgibt. */
export const DUPLICATE_REFUND: Record<Rarity, number> = { common: 150, uncommon: 400, rare: 1000, epic: 3000, legendary: 8000, mythic: 25000 };
