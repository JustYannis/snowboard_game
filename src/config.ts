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
  { name: 'Park Twin', price: 4000, speed: 0.15, pop: 0.2, spin: 0.2 },
  { name: 'Butter Stick', price: 15000, speed: 0.3, pop: 0.35, spin: 0.45 },
  { name: 'Pipe Slayer', price: 50000, speed: 0.5, pop: 0.55, spin: 0.6 },
  { name: 'Big Air Beast', price: 150000, speed: 0.7, pop: 0.8, spin: 0.75 },
  { name: 'Cloud Nine', price: 500000, speed: 1, pop: 1, spin: 1 },
];

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic';
export const RARITIES: { id: Rarity; name: string; color: string }[] = [
  { id: 'common', name: 'Common', color: '#b8c4d4' },
  { id: 'uncommon', name: 'Uncommon', color: '#4fb3ff' },
  { id: 'rare', name: 'Rare', color: '#3f5cff' },
  { id: 'epic', name: 'Epic', color: '#9b4dff' },
  { id: 'legendary', name: 'Legendary', color: '#ff3fa4' },
  { id: 'mythic', name: 'Mythic', color: '#ffc21a' },
];
export const rarityIndex = (r: Rarity) => RARITIES.findIndex((x) => x.id === r);

export type Pattern = 'solid' | 'stripes' | 'chevron' | 'checker' | 'flame' | 'stars' | 'fade' | 'camo' | 'zigzag' | 'dots' | 'galaxy' | 'gold' | 'split' | 'lightning';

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
  // Uncommon
  b('b_chevron', 'Arrowhead', 'uncommon', 'chevron', '#ffd23f', '#1d2440'),
  b('b_checker', 'Checkmate', 'uncommon', 'checker', '#111522', '#f4f4f4'),
  b('b_zig', 'Zig Zag', 'uncommon', 'zigzag', '#ff7ad9', '#3a1d5c'),
  o('o_lemon', 'Lemon Drop', 'uncommon', 0xffe14d, 0x262a3d, 0x262a3d, 0x4dc3ff, 0xffffff),
  o('o_pink', 'Bubblegum', 'uncommon', 0xff8fc8, 0x7a5cff, 0xffffff, 0x2a2f45, 0xffe14d),
  t('t_mint', 'Mint Spray', 'uncommon', 0x7dffc4),
  // Rare
  b('b_camo', 'Snow Camo', 'rare', 'camo', '#e8eef5', '#a9b8c9', '#6d7f94'),
  b('b_split', 'Split Decision', 'rare', 'split', '#ff4d4d', '#3d7bff'),
  b('b_stars', 'Night Shift', 'rare', 'stars', '#1a1f4a', '#ffe680'),
  o('o_tux', 'Tuxedo Run', 'rare', 0x1b1d26, 0x1b1d26, 0x1b1d26, 0xffd23f, 0xffffff),
  o('o_retro', 'Retro 86', 'rare', 0x00c2b8, 0xff4fa0, 0xffe14d, 0x2a2f45, 0x6b3dff),
  t('t_sky', 'Sky Trail', 'rare', 0x4fb3ff, 0xffffff),
  // Epic
  b('b_flame', 'Hot Lap', 'epic', 'flame', '#1b1b1f', '#ff5a1f', '#ffd23f'),
  b('b_bolt', 'Thunderstruck', 'epic', 'lightning', '#2b1d6b', '#7ff7ff', '#ffffff'),
  o('o_neon', 'Neon Rider', 'epic', 0x16f2b0, 0x16161f, 0x16161f, 0xff3fa4, 0x16f2b0),
  o('o_lava', 'Lava Suit', 'epic', 0xff4d1a, 0x1b1b1f, 0xffb21a, 0x1b1b1f, 0xffe14d),
  t('t_fire', 'Afterburner', 'epic', 0xff5a1f, 0xffd23f),
  // Legendary
  b('b_galaxy', 'Galaxy Brain', 'legendary', 'galaxy', '#0b0a2a', '#7a3dff', '#ff4fd8', '#ffffff'),
  o('o_yeti', 'Yeti Costume', 'legendary', 0xf4f7ff, 0xf4f7ff, 0xbfe3ff, 0x1d2a4a, 0x7cc6ff),
  t('t_rainbow', 'Rainbow Road', 'legendary', 0xff4d4d, 0xffb21a, 0xffe14d, 0x3ddc84, 0x3d7bff, 0x9b4dff),
  // Mythic
  b('b_gold', 'Solid Gold', 'mythic', 'gold', '#ffd23f', '#fff3b0', '#b8860b'),
  o('o_gold', 'Golden Legend', 'mythic', 0xffc21a, 0xffc21a, 0xfff3b0, 0x1b1b1f, 0xffffff),
];

export const skinById = (id: string) => SKINS.find((s) => s.id === id);
export const STARTER = ['b_basic', 'o_basic', 't_basic'];

export interface Crate { id: string; name: string; price: number; color: string; weights: Record<Rarity, number> }
export const CRATES: Crate[] = [
  { id: 'c_basic', name: 'Powder Crate', price: 1500, color: '#4fb3ff', weights: { common: 60, uncommon: 26, rare: 10, epic: 3.2, legendary: 0.7, mythic: 0.1 } },
  { id: 'c_pro', name: 'Pro Crate', price: 6000, color: '#9b4dff', weights: { common: 25, uncommon: 35, rare: 25, epic: 11, legendary: 3.5, mythic: 0.5 } },
];

/** Punkte, die ein doppelter Skin zurückgibt. */
export const DUPLICATE_REFUND: Record<Rarity, number> = { common: 200, uncommon: 500, rare: 1500, epic: 4000, legendary: 12000, mythic: 40000 };
