// Stimmung: Tageszeit wandert mit der Abfahrt. Gipfel = klarer Tag, Wald = goldenes Licht, Dorf = Abend mit
// Lichtern, Stadion = Nacht unter Flutlicht. Jeder Lauf bekommt dazu eine von fünf Welten mit eigenen Farben.
import * as THREE from 'three';
import { Zone, ZoneSpan, zoneMix } from './zones';

const KEYS = ['top', 'mid', 'hor', 'fog', 'hs', 'hg', 'sun', 'snow', 'cloud', 'rock', 'rockD', 'msnow', 'msnowB'] as const;
const NUMS = ['hi', 'si', 'near', 'far', 'glow', 'stars', 'disc'] as const;
type CK = (typeof KEYS)[number];
type NK = (typeof NUMS)[number];
type Spec = Record<CK, number> & Record<NK, number>;
export type Mood = Record<CK, THREE.Color> & Record<NK, number> & { mix: Record<Zone, number> };

const DAY: Spec = {
  top: 0x1c7be6, mid: 0x6fbcff, hor: 0xdff2ff, fog: 0xcfe6ff, hs: 0x8fc0ff, hg: 0xa8b2ff, hi: 1.55, sun: 0xffeccb, si: 2.55, near: 130, far: 335,
  snow: 0xffffff, cloud: 0x9fc4ee, rock: 0x7288b4, rockD: 0x5a6f9e, msnow: 0xf7fbff, msnowB: 0xcfe0fa, glow: 0.12, stars: 0, disc: 1,
};
const GOLD: Spec = {
  top: 0x2f73cf, mid: 0x93c0ea, hor: 0xffe2ae, fog: 0xf3e2c6, hs: 0x9db4ff, hg: 0xb79ee2, hi: 1.45, sun: 0xffd592, si: 2.75, near: 95, far: 310,
  snow: 0xffffff, cloud: 0xe8b98c, rock: 0x8a7f9e, rockD: 0x6f6788, msnow: 0xfff3df, msnowB: 0xe6cfe0, glow: 0.45, stars: 0, disc: 1,
};
const DUSK: Spec = {
  top: 0x1b2573, mid: 0x6d56b6, hor: 0xff9d86, fog: 0x9a7fbe, hs: 0x8fa2ff, hg: 0x7d74d6, hi: 1.6, sun: 0xffcdb0, si: 1.6, near: 80, far: 305,
  snow: 0xffffff, cloud: 0x8a5f9e, rock: 0x5b4d8f, rockD: 0x483c78, msnow: 0xf3c3d6, msnowB: 0xa48fd2, glow: 1, stars: 0.35, disc: 0.25,
};
const NIGHT: Spec = {
  top: 0x090b33, mid: 0x1b1f68, hor: 0x51419f, fog: 0x37327f, hs: 0x8ea2ff, hg: 0x6a62d6, hi: 1.45, sun: 0xeef3ff, si: 2.35, near: 90, far: 320,
  snow: 0xffffff, cloud: 0x2f2b72, rock: 0x2f2d6b, rockD: 0x262457, msnow: 0x7f86d6, msnowB: 0x575cb0, glow: 1.15, stars: 1, disc: 0,
};

/** Welten: je Zone nur das, was vom Grundton abweicht */
interface World { name: string; cones: [number, number, number]; cap: number; trunk: number; snowfall?: boolean; summit: Partial<Spec>; forest: Partial<Spec>; village: Partial<Spec>; stadium: Partial<Spec> }
export const WORLDS: World[] = [
  { name: 'Bluebird Alps', cones: [0x17594f, 0x1f7457, 0x359664], cap: 0xf6f9ff, trunk: 0x5d4034, summit: {}, forest: {}, village: {}, stadium: {} },
  {
    name: 'Golden Larches', cones: [0xb5561a, 0xd97f22, 0xf0a93a], cap: 0xfff6e8, trunk: 0x4e2f1d,
    summit: { top: 0x2b6fd0, mid: 0x95c1ee, hor: 0xffe9c8, fog: 0xf0e4d4, sun: 0xffe2b0, rock: 0x9a7f78, rockD: 0x7f665f, msnow: 0xfff4e4, msnowB: 0xf0d6c6, cloud: 0xe0b48e },
    forest: { top: 0x3b66b8, mid: 0xb7b9d8, hor: 0xffcf8c, fog: 0xf6d9b2, sun: 0xffc878 },
    village: { top: 0x2a2468, mid: 0x8d5298, hor: 0xffa25e, fog: 0xb07c98, sun: 0xffa878, rock: 0x6d4a72, rockD: 0x573a5f, msnow: 0xffc7a8 },
    stadium: { top: 0x120a38, mid: 0x3a1c66, hor: 0x8a3f86, fog: 0x4c2f78 },
  },
  {
    name: 'Glacier', cones: [0x1f5f74, 0x2f7f92, 0x55a8b8], cap: 0xf2fcff, trunk: 0x4b4e5c,
    summit: { top: 0x0f74b8, mid: 0x5fd0ea, hor: 0xd9fbfa, fog: 0xc6eff6, hs: 0x86d2ff, hg: 0x9ec0ff, rock: 0x4f7da6, rockD: 0x3d668d, msnow: 0xf2fdff, msnowB: 0xb2e6f6, cloud: 0x8fd3e6 },
    forest: { top: 0x2470b4, mid: 0x82cfe0, hor: 0xf4f0c4, fog: 0xdfeed8, sun: 0xffe5a8 },
    village: { top: 0x123269, mid: 0x3f6fb8, hor: 0xffb09a, fog: 0x7f94c8, rock: 0x3f5f95, rockD: 0x324d7d },
    stadium: { top: 0x04122f, mid: 0x0f3a66, hor: 0x2b7c94, fog: 0x1f4d78, hs: 0x8cc4ff, hg: 0x5a6fd0 },
  },
  {
    name: 'Alpenglow', cones: [0x1b5157, 0x23685f, 0x318472], cap: 0xfff1f6, trunk: 0x5a3a35,
    summit: { top: 0x4b5cc4, mid: 0xb9a4ea, hor: 0xffd3cb, fog: 0xefd9ea, hs: 0xaab4ff, hg: 0xc4a4f0, sun: 0xffd9c4, rock: 0x77639c, rockD: 0x604f86, msnow: 0xffe6ee, msnowB: 0xe9c4e2, cloud: 0xdc9fc0 },
    forest: { top: 0x4b55b4, mid: 0xc79bd0, hor: 0xffc79a, fog: 0xf4cfc0, sun: 0xffc49a },
    village: { top: 0x24195f, mid: 0x86409c, hor: 0xff7f8e, fog: 0x9c5f9e, sun: 0xff9f9a },
    stadium: { top: 0x14082f, mid: 0x3c1660, hor: 0xa0397e, fog: 0x502a72 },
  },
  {
    name: 'Powder Day', cones: [0x27564f, 0x2f6b5e, 0x44876f], cap: 0xffffff, trunk: 0x5d4636, snowfall: true,
    summit: { top: 0x7fa2cf, mid: 0xb2cdea, hor: 0xe6f0fb, fog: 0xdbe8f6, hi: 1.95, si: 1.75, near: 80, far: 285, disc: 0.35, rock: 0x8596b4, rockD: 0x7083a4, cloud: 0xb9cae0 },
    forest: { top: 0x7b95c4, mid: 0xc0cbe0, hor: 0xf6e6d2, fog: 0xe9e0da, hi: 1.8, si: 1.9, near: 75, far: 280, disc: 0.4 },
    village: { top: 0x2b3478, mid: 0x6b68b0, hor: 0xd99ab0, fog: 0x8d86bd, near: 70, far: 280 },
    stadium: { top: 0x10143c, mid: 0x262b70, hor: 0x5550a4, fog: 0x3f3d88, near: 80, far: 300 },
  },
];

const ZN: Zone[] = ['summit', 'forest', 'village', 'stadium'];
type Lin = Record<CK, THREE.Color> & Record<NK, number>;
const lin = (sp: Spec): Lin => {
  const o = {} as Lin;
  for (const k of KEYS) o[k] = new THREE.Color(sp[k]);
  for (const k of NUMS) o[k] = sp[k];
  return o;
};
const TABLE = WORLDS.map((w) => ({
  summit: lin({ ...DAY, ...w.summit }), forest: lin({ ...GOLD, ...w.forest }), village: lin({ ...DUSK, ...w.village }), stadium: lin({ ...NIGHT, ...w.stadium }),
}));

export const newMood = (): Mood => ({ ...lin(DAY), mix: { summit: 1, forest: 0, village: 0, stadium: 0 } });

/** Stimmung an der Stelle s (Übergänge 110 m lang) */
export function moodAt(world: number, spans: ZoneSpan[], s: number, out: Mood) {
  zoneMix(spans, s, 110, out.mix);
  const t = TABLE[world];
  for (const k of KEYS) out[k].setRGB(0, 0, 0, THREE.LinearSRGBColorSpace);
  for (const k of NUMS) out[k] = 0;
  for (const z of ZN) {
    const w = out.mix[z];
    if (w <= 0) continue;
    for (const k of KEYS) {
      const c = t[z][k], o = out[k];
      o.r += c.r * w; o.g += c.g * w; o.b += c.b * w;
    }
    for (const k of NUMS) out[k] += t[z][k] * w;
  }
  return out;
}
