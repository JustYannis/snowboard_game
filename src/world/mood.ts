// Stimmung: Tageszeit wandert mit der Abfahrt. Start = Sonnenaufgang wie im Titelbild, Gipfel = klarer Tag, Wald = goldenes Licht, Dorf = Abend mit
// Lichtern, Stadion = Nacht unter Flutlicht. Jeder Lauf bekommt dazu eine von fünf Welten mit eigenen Farben.
import * as THREE from 'three';
import { Zone, ZoneSpan, zoneMix } from './zones';

const KEYS = ['top', 'mid', 'hor', 'fog', 'hs', 'hg', 'sun', 'snow', 'cloud', 'rock', 'rockD', 'msnow', 'msnowB'] as const;
const NUMS = ['hi', 'si', 'near', 'far', 'glow', 'stars', 'disc'] as const;
type CK = (typeof KEYS)[number];
type NK = (typeof NUMS)[number];
type Spec = Record<CK, number> & Record<NK, number>;
export type Mood = Record<CK, THREE.Color> & Record<NK, number> & { mix: Record<Zone, number> };

/** Die ersten Meter: dieselben Farben wie im Titelbild des Menüs, danach wird es Tag */
const DAWN: Spec = {
  top: 0x3f86ff, mid: 0xc79df6, hor: 0xffb9b4, fog: 0xe4c6ee, hs: 0xb4c8ff, hg: 0xccb8ff, hi: 2, sun: 0xffe0bd, si: 3.5, near: 120, far: 335,
  snow: 0xffffff, cloud: 0xf3b6cf, rock: 0x9c86d8, rockD: 0x8371c4, msnow: 0xfff6f4, msnowB: 0xdccdfb, glow: 0.4, stars: 0, disc: 0.8,
};
const DAWN_END = [70, 250];
const DAY: Spec = {
  top: 0x1c7bf0, mid: 0x62b6ff, hor: 0xcdeaff, fog: 0xc6e2ff, hs: 0x8cc2ff, hg: 0xa4b6ff, hi: 1.95, sun: 0xfff0d2, si: 3.85, near: 130, far: 335,
  snow: 0xffffff, cloud: 0x9fc4ee, rock: 0x7c96d2, rockD: 0x657fc0, msnow: 0xfbfdff, msnowB: 0xcfe2ff, glow: 0.12, stars: 0, disc: 1,
};
const GOLD: Spec = {
  top: 0x1f78ee, mid: 0x63b4ff, hor: 0xc4e6ff, fog: 0xd6e6fb, hs: 0x9dbcff, hg: 0xa9a6ee, hi: 1.9, sun: 0xffe0ac, si: 3.8, near: 95, far: 310,
  snow: 0xffffff, cloud: 0xc4dcf6, rock: 0x8b98d0, rockD: 0x7382bd, msnow: 0xfff6e6, msnowB: 0xead6ea, glow: 0.45, stars: 0, disc: 1,
};
const DUSK: Spec = {
  top: 0x3444b4, mid: 0x9a68d6, hor: 0xffa592, fog: 0xbb9adb, hs: 0x8cabff, hg: 0x7c7ce0, hi: 2.1, sun: 0xffd6bc, si: 2.35, near: 80, far: 305,
  snow: 0xffffff, cloud: 0x8a5f9e, rock: 0x7a66bc, rockD: 0x6553a4, msnow: 0xffcfdc, msnowB: 0xb09adf, glow: 1, stars: 0.35, disc: 0.25,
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
    summit: { top: 0x2474e8, mid: 0x74b8fb, hor: 0xd2eaff, fog: 0xdde8f6, sun: 0xffe2b0, rock: 0x9a7f78, rockD: 0x7f665f, msnow: 0xfff4e4, msnowB: 0xf0d6c6, cloud: 0xe0b48e },
    forest: { top: 0x2f78e4, mid: 0x7cbafa, hor: 0xd8ebff, fog: 0xeadfe4, sun: 0xffd08a },
    village: { top: 0x4a3aa6, mid: 0xb863b8, hor: 0xffab70, fog: 0xcf98b4, sun: 0xffa878, rock: 0x6d4a72, rockD: 0x573a5f, msnow: 0xffc7a8 },
    stadium: { top: 0x120a38, mid: 0x3a1c66, hor: 0x8a3f86, fog: 0x4c2f78 },
  },
  {
    name: 'Glacier', cones: [0x1f5f74, 0x2f7f92, 0x55a8b8], cap: 0xf2fcff, trunk: 0x4b4e5c,
    summit: { top: 0x0f74b8, mid: 0x5fd0ea, hor: 0xd9fbfa, fog: 0xc6eff6, hs: 0x86d2ff, hg: 0x9ec0ff, rock: 0x4f7da6, rockD: 0x3d668d, msnow: 0xf2fdff, msnowB: 0xb2e6f6, cloud: 0x8fd3e6 },
    forest: { top: 0x1f86d8, mid: 0x62cdf0, hor: 0xccf4f8, fog: 0xd2eff6, sun: 0xffe5b4 },
    village: { top: 0x1f4aa8, mid: 0x7a84dc, hor: 0xffb4a8, fog: 0x9fb0e2, rock: 0x4f74b4, rockD: 0x40629c },
    stadium: { top: 0x04122f, mid: 0x0f3a66, hor: 0x2b7c94, fog: 0x1f4d78, hs: 0x8cc4ff, hg: 0x5a6fd0 },
  },
  {
    name: 'Alpenglow', cones: [0x1b5157, 0x23685f, 0x318472], cap: 0xfff1f6, trunk: 0x5a3a35,
    summit: { top: 0x4b5cc4, mid: 0xb9a4ea, hor: 0xffd3cb, fog: 0xefd9ea, hs: 0xaab4ff, hg: 0xc4a4f0, sun: 0xffd9c4, rock: 0x77639c, rockD: 0x604f86, msnow: 0xffe6ee, msnowB: 0xe9c4e2, cloud: 0xdc9fc0 },
    forest: { top: 0x4b55b4, mid: 0xc79bd0, hor: 0xffc79a, fog: 0xf4cfc0, sun: 0xffc49a },
    village: { top: 0x3f2fa0, mid: 0xb052c4, hor: 0xff8c9c, fog: 0xc07cc0, sun: 0xff9f9a },
    stadium: { top: 0x14082f, mid: 0x3c1660, hor: 0xa0397e, fog: 0x502a72 },
  },
  {
    name: 'Powder Day', cones: [0x27564f, 0x2f6b5e, 0x44876f], cap: 0xffffff, trunk: 0x5d4636, snowfall: true,
    summit: { top: 0x5f9be8, mid: 0x9ccaf8, hor: 0xdcedff, fog: 0xd6e7fa, hi: 2.2, si: 2.8, near: 80, far: 285, disc: 0.35, rock: 0x8596b4, rockD: 0x7083a4, cloud: 0xb9cae0 },
    forest: { top: 0x5f98e2, mid: 0xa4caf4, hor: 0xe0edff, fog: 0xdfe8f8, hi: 2.1, si: 2.9, near: 75, far: 280, disc: 0.4 },
    village: { top: 0x4450b0, mid: 0x9384d2, hor: 0xffb0bc, fog: 0xb0a4d8, near: 70, far: 280 },
    stadium: { top: 0x10143c, mid: 0x262b70, hor: 0x5550a4, fog: 0x3f3d88, near: 80, far: 300 },
  },
];

const ZN = ['dawn', 'summit', 'forest', 'village', 'stadium'] as const;
type Lin = Record<CK, THREE.Color> & Record<NK, number>;
const lin = (sp: Spec): Lin => {
  const o = {} as Lin;
  for (const k of KEYS) o[k] = new THREE.Color(sp[k]);
  for (const k of NUMS) o[k] = sp[k];
  return o;
};
const TABLE = WORLDS.map((w) => ({
  dawn: lin(DAWN),
  summit: lin({ ...DAY, ...w.summit }), forest: lin({ ...GOLD, ...w.forest }), village: lin({ ...DUSK, ...w.village }), stadium: lin({ ...NIGHT, ...w.stadium }),
}));

export const newMood = (): Mood => ({ ...lin(DAY), mix: { summit: 1, forest: 0, village: 0, stadium: 0 } });

/** Stimmung an der Stelle s (Übergänge 110 m lang) */
export function moodAt(world: number, spans: ZoneSpan[], s: number, out: Mood) {
  zoneMix(spans, s, 110, out.mix);
  const t = TABLE[world];
  for (const k of KEYS) out[k].setRGB(0, 0, 0, THREE.LinearSRGBColorSpace);
  for (const k of NUMS) out[k] = 0;
  const u = Math.min(1, Math.max(0, (s - DAWN_END[0]) / (DAWN_END[1] - DAWN_END[0]))), dawn = out.mix.summit * (1 - u * u * (3 - 2 * u));
  for (const z of ZN) {
    const w = z === 'dawn' ? dawn : z === 'summit' ? out.mix.summit - dawn : out.mix[z];
    if (w <= 0) continue;
    for (const k of KEYS) {
      const c = t[z][k], o = out[k];
      o.r += c.r * w; o.g += c.g * w; o.b += c.b * w;
    }
    for (const k of NUMS) out[k] += t[z][k] * w;
  }
  return out;
}
