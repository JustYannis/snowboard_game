import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../util/noise';

export const SUN_DIR = new THREE.Vector3(0.62, 0.62, 0.48).normalize();

export interface Sky {
  update(dt: number, camPos: THREE.Vector3): void;
  setPalette(p: Palette): void;
}

/** Licht-Stimmung eines Laufs: Himmel, Nebel, Licht und Tönung der Berge. */
export interface Palette {
  name: string;
  top: number; mid: number; horizon: number;
  fog: number; fogNear: number; fogFar: number;
  hemiSky: number; hemiGround: number; hemiI: number;
  sun: number; sunI: number;
  near: number; far: number; cloud: number;
}

export const PALETTES: Palette[] = [
  { name: 'Bluebird', top: 0x2f86e8, mid: 0x8ccbff, horizon: 0xe3f3ff, fog: 0xd8ecff, fogNear: 120, fogFar: 330, hemiSky: 0xdfeeff, hemiGround: 0x8aa0c8, hemiI: 1.25, sun: 0xfff3e2, sunI: 2.7, near: 0xffffff, far: 0xe6eef9, cloud: 0x8fa9c9 },
  { name: 'Golden Hour', top: 0x3a6cc8, mid: 0xa9c4e6, horizon: 0xffdcb2, fog: 0xf0e2d6, fogNear: 115, fogFar: 320, hemiSky: 0xdfe6f7, hemiGround: 0x8a90bd, hemiI: 1.2, sun: 0xffdcb4, sunI: 2.75, near: 0xf6e4d6, far: 0xf0e0d6, cloud: 0xd9a27a },
  { name: 'Alpenglow', top: 0x4a56b0, mid: 0xc1a7dc, horizon: 0xffd0c2, fog: 0xeadde8, fogNear: 110, fogFar: 310, hemiSky: 0xe2e2f7, hemiGround: 0x8584c0, hemiI: 1.25, sun: 0xffd2cc, sunI: 2.55, near: 0xf2dce6, far: 0xe8d6e4, cloud: 0xc98aa8 },
  { name: 'Powder Day', top: 0x86a2c8, mid: 0xbccee3, horizon: 0xe6edf5, fog: 0xdce5ef, fogNear: 90, fogFar: 270, hemiSky: 0xf2f6ff, hemiGround: 0xa3b1c9, hemiI: 1.75, sun: 0xf4f7ff, sunI: 1.7, near: 0xeef3fa, far: 0xdfe8f2, cloud: 0xb8c6d8 },
];

/**
 * Ring aus Bergen um den Ursprung: Gipfel mit Graten, Fels unten, Schnee oben.
 * Der Fuß liegt näher als der Gipfel, so zeigen die Flanken zum Betrachter und fangen Licht.
 */
function ridgeRing(rand: () => number, R: number, hMin: number, hMax: number, snowLine: number) {
  const SEG = 150, ROWS = 6, base = -70;
  const peaks: { a: number; h: number; w: number }[] = [];
  const n = 11 + Math.floor(rand() * 5);
  for (let i = 0; i < n; i++) peaks.push({ a: (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.35, h: hMin + rand() * (hMax - hMin), w: 0.18 + rand() * 0.22 });
  const height = (a: number) => {
    let h = hMin * 0.45;
    for (const p of peaks) {
      let d = Math.abs(a - p.a) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      const k = 1 - d / p.w;
      if (k > 0) h = Math.max(h, p.h * Math.pow(k, 1.25));
    }
    return h + Math.sin(a * 23) * 6 + Math.sin(a * 57 + 1.3) * 3;
  };
  const pts: THREE.Vector3[] = [];
  const tops: number[] = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    const H = height(a);
    tops.push(H);
    for (let j = 0; j <= ROWS; j++) {
      const f = j / ROWS;
      const jit = j === 0 || j === ROWS || i === SEG ? 0 : (rand() - 0.5) * 0.09;
      const r = R + f * H * 0.55 + (j > 0 && j < ROWS && i < SEG ? (rand() - 0.5) * 26 : 0);
      const y = base + (H - base) * Math.min(1, f + jit);
      pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
  }
  // Naht schließen
  for (let j = 0; j <= ROWS; j++) pts[SEG * (ROWS + 1) + j].copy(pts[j]);
  const pos: number[] = [], col: number[] = [];
  const rock = new THREE.Color(0x7f93b3), rockD = new THREE.Color(0x6a7fa2), snow = new THREE.Color(0xf5f8fc), snowB = new THREE.Color(0xdde7f3);
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, H: number, k: number) => {
    pos.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
    const cy = (a.y + b.y + c.y) / 3;
    const line = base + (H - base) * snowLine + Math.sin(k * 1.7) * 9 + Math.sin(k * 0.37) * 7;
    const cc = cy > line ? (k % 3 === 0 ? snowB : snow) : k % 2 ? rock : rockD;
    for (let q = 0; q < 3; q++) col.push(cc.r, cc.g, cc.b);
  };
  for (let i = 0; i < SEG; i++) {
    for (let j = 0; j < ROWS; j++) {
      const a = pts[i * (ROWS + 1) + j], b = pts[i * (ROWS + 1) + j + 1];
      const c = pts[(i + 1) * (ROWS + 1) + j], d = pts[(i + 1) * (ROWS + 1) + j + 1];
      const H = (tops[i] + tops[i + 1]) / 2;
      tri(a, b, c, H, i * 7 + j);
      tri(b, d, c, H, i * 7 + j + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export function buildSky(scene: THREE.Scene): Sky {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x2f86e8) },
        uMid: { value: new THREE.Color(0x8ccbff) },
        uHorizon: { value: new THREE.Color(0xe3f3ff) },
        uSun: { value: SUN_DIR },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * p;
          gl_Position.z = gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uMid, uHorizon, uSun;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.18, h));
          col = mix(col, uTop, smoothstep(0.18, 0.75, h));
          float s = max(dot(normalize(vDir), uSun), 0.0);
          col += vec3(1.0, 0.93, 0.8) * (pow(s, 12.0) * 0.25 + pow(s, 220.0) * 0.6 + smoothstep(0.9993, 0.9997, s) * 1.2);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    })
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);

  // Gebirgsketten als Ringe um die Strecke: nah und kräftig, fern und blass
  const rand = rng(77);
  // Eigenleuchten in Himmelsfarbe hellt die Schattenseiten auf: wirkt wie Dunst über der Entfernung
  const near = new THREE.Mesh(ridgeRing(rand, 470, 55, 140, 0.62), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false, emissiveIntensity: 0.22 }));
  const farR = new THREE.Mesh(ridgeRing(rand, 680, 120, 260, 0.56), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false, emissiveIntensity: 0.42 }));
  farR.rotation.y = 1.3;
  const far = new THREE.Group();
  scene.add(far);
  far.add(farR, near);

  // Wolken
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, fog: false, emissive: 0x8fa9c9, emissiveIntensity: 0.6 });
  const uni = (dome.material as THREE.ShaderMaterial).uniforms;
  for (let i = 0; i < 16; i++) {
    const parts: THREE.BufferGeometry[] = [];
    const n = 4 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      const s = 10 + rand() * 12;
      const g = new THREE.IcosahedronGeometry(s, 1);
      g.scale(1.45, 0.55, 1);
      g.translate((k - n / 2) * 14 + rand() * 6, rand() * 5, rand() * 10 - 5);
      parts.push(g);
    }
    const cloud = new THREE.Mesh(mergeGeometries(parts)!, cloudMat);
    const ang = rand() * Math.PI * 2;
    // weit draußen und tief am Horizont: Wolken hängen über den Gipfeln, nicht über dem Kopf
    const d = 340 + rand() * 260;
    cloud.position.set(Math.cos(ang) * d, 85 + rand() * 60, Math.sin(ang) * d);
    cloud.rotation.y = rand() * Math.PI;
    cloud.userData.speed = 1 + rand() * 2;
    cloudGroup.add(cloud);
  }
  far.add(cloudGroup);

  return {
    setPalette(p) {
      uni.uTop.value.setHex(p.top);
      uni.uMid.value.setHex(p.mid);
      uni.uHorizon.value.setHex(p.horizon);
      near.material.color.setHex(p.near);
      farR.material.color.setHex(p.far);
      near.material.emissive.setHex(p.horizon);
      farR.material.emissive.setHex(p.horizon);
      cloudMat.emissive.setHex(p.cloud);
    },
    update(dt, camPos) {
      dome.position.copy(camPos);
      // Berge und Wolken wandern mit, die Strecke ist endlos
      far.position.set(camPos.x, camPos.y - 40, camPos.z);
      for (const c of cloudGroup.children) {
        c.position.x += c.userData.speed * dt;
        if (c.position.x > 600) c.position.x = -600;
      }
    },
  };
}
