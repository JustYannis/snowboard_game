// Himmel: Verlauf mit Sonne, Sternen und Polarlicht, Bergketten, Wolken, Wolkenmeer am Gipfel, Schneefall.
// Alle Farben kommen als Uniforms aus der Stimmung (mood.ts), nichts wird zur Laufzeit neu eingefärbt.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../util/noise';
import type { Mood } from './mood';

export const SUN_DIR = new THREE.Vector3(0.62, 0.62, 0.48).normalize();

export interface Sky {
  update(dt: number, camPos: THREE.Vector3): void;
  setMood(m: Mood): void;
  setWorld(snowfall: boolean): void;
}

/**
 * Ring aus Bergen um den Ursprung: Gipfel mit Graten, Fels unten, Schnee oben.
 * Der Fuß liegt näher als der Gipfel, so zeigen die Flanken zum Betrachter und fangen Licht.
 * Farbe je Dreieck: r = Höhe im Berg (0..1, samt Zacken der Schneegrenze), g = hell/dunkel.
 */
function ridgeRing(rand: () => number, R: number, hMin: number, hMax: number, SEG = 150) {
  const ROWS = 6, base = -90;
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
  const pts: THREE.Vector3[] = [], tops: number[] = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2, H = height(a);
    tops.push(H);
    for (let j = 0; j <= ROWS; j++) {
      const f = j / ROWS, jit = j === 0 || j === ROWS || i === SEG ? 0 : (rand() - 0.5) * 0.09;
      const r = R + f * H * 0.55 + (j > 0 && j < ROWS && i < SEG ? (rand() - 0.5) * 26 : 0);
      pts.push(new THREE.Vector3(Math.cos(a) * r, base + (H - base) * Math.min(1, f + jit), Math.sin(a) * r));
    }
  }
  for (let j = 0; j <= ROWS; j++) pts[SEG * (ROWS + 1) + j].copy(pts[j]);
  const pos: number[] = [], col: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, H: number, k: number) => {
    pos.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
    const rel = ((a.y + b.y + c.y) / 3 - base - Math.sin(k * 1.7) * 9 - Math.sin(k * 0.37) * 7) / (H - base);
    for (let q = 0; q < 3; q++) col.push(rel, k % 3 === 0 ? 1 : k % 2 ? 0.45 : 0, 0);
  };
  for (let i = 0; i < SEG; i++) for (let j = 0; j < ROWS; j++) {
    const a = pts[i * (ROWS + 1) + j], b = pts[i * (ROWS + 1) + j + 1], c = pts[(i + 1) * (ROWS + 1) + j], d = pts[(i + 1) * (ROWS + 1) + j + 1];
    const H = (tops[i] + tops[i + 1]) / 2;
    tri(a, b, c, H, i * 7 + j);
    tri(b, d, c, H, i * 7 + j + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export function buildSky(scene: THREE.Scene, lite: boolean): Sky {
  const uni = {
    uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunC: { value: new THREE.Color() },
    uSun: { value: SUN_DIR }, uDisc: { value: 1 }, uStars: { value: 0 }, uTime: { value: 0 },
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: uni,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * (modelViewMatrix * vec4(position, 1.0));
          gl_Position.z = gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uMid, uHorizon, uSun, uSunC;
        uniform float uDisc, uStars, uTime;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.2, h));
          col = mix(col, uTop, smoothstep(0.16, 0.72, h));
          float s = max(dot(d, uSun), 0.0);
          col += uSunC * uDisc * (pow(s, 10.0) * 0.28 + pow(s, 200.0) * 0.6 + smoothstep(0.9988, 0.9994, s) * 1.2);
          // Schein am Horizont rund um die Sonne
          col += uSunC * 0.22 * pow(max(dot(normalize(d.xz + 1e-4), normalize(uSun.xz)), 0.0), 3.0) * (1.0 - smoothstep(0.0, 0.28, h));
          if (uStars > 0.01) {
            vec3 q = d * 130.0, id = floor(q);
            float r = fract(sin(dot(id, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            float tw = 0.7 + 0.3 * sin(uTime * 2.0 + r * 900.0);
            col += vec3(0.9, 0.95, 1.0) * uStars * tw * step(0.988, r) * (1.0 - smoothstep(0.12, 0.42, length(fract(q) - 0.5))) * smoothstep(0.04, 0.3, h);
            ${lite ? '' : `// Polarlicht
            float a = atan(d.x, d.z);
            float w = 0.34 + 0.07 * sin(a * 3.0 + uTime * 0.12) + 0.035 * sin(a * 7.0 - uTime * 0.2);
            float band = smoothstep(w - 0.015, w + 0.03, h) * (1.0 - smoothstep(w + 0.04, w + 0.34, h));
            band *= 0.55 + 0.45 * sin(a * 42.0 + sin(a * 9.0 + uTime * 0.3) * 3.0);
            col += mix(vec3(0.1, 0.85, 0.65), vec3(0.75, 0.2, 0.8), smoothstep(w, w + 0.26, h)) * band * 0.34 * smoothstep(0.55, 1.0, uStars);`}
          }
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    })
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);

  // Gebirgsketten: nah und kräftig, fern und blass. Dunst = Farbe des Horizonts, unten stärker
  const rand = rng(77);
  const mU = { uRock: { value: new THREE.Color() }, uRockD: { value: new THREE.Color() }, uSnowA: { value: new THREE.Color() }, uSnowB: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() } };
  const mtn = (line: number, haze: number) => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, mU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vMy;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vMy = position.y;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uRock, uRockD, uSnowA, uSnowB, uHaze;\nvarying float vMy;')
        .replace('#include <color_fragment>', `diffuseColor.rgb = vColor.r > ${line.toFixed(2)} ? mix(uSnowA, uSnowB, vColor.g) : mix(uRock, uRockD, vColor.g);`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, max(${haze.toFixed(2)}, 1.0 - smoothstep(-70.0, 60.0, vMy)));`);
    };
    m.customProgramCacheKey = () => `mtn${line}${haze}`;
    return m;
  };
  const far = new THREE.Group();
  scene.add(far);
  const r2 = new THREE.Mesh(ridgeRing(rand, 690, 130, 285), mtn(0.34, 0.46)), r1 = new THREE.Mesh(ridgeRing(rand, 480, 60, 160), mtn(0.36, 0.14));
  r2.rotation.y = 1.3;
  r2.renderOrder = -9;
  r1.renderOrder = -8;
  far.add(r2, r1);

  // Wolken
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, fog: false, flatShading: true, emissive: 0x8fa9c9, emissiveIntensity: 0.6 });
  for (let i = 0; i < 14; i++) {
    const parts: THREE.BufferGeometry[] = [];
    const n = 4 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      const s = (10 + rand() * 12) * (1 - Math.abs(k - (n - 1) / 2) / n);
      parts.push(new THREE.IcosahedronGeometry(s, 1).scale(1.5, 0.6, 1).translate((k - n / 2) * 14 + rand() * 6, rand() * 5, rand() * 10 - 5));
    }
    const cloud = new THREE.Mesh(mergeGeometries(parts)!, cloudMat);
    const ang = rand() * Math.PI * 2, d = 340 + rand() * 240;
    cloud.position.set(Math.cos(ang) * d, 90 + rand() * 70, Math.sin(ang) * d);
    cloud.rotation.y = rand() * Math.PI;
    cloud.userData.speed = 1 + rand() * 2;
    cloudGroup.add(cloud);
  }
  far.add(cloudGroup);

  // Wolkenmeer unter dem Gipfel: gewellte Fläche, verschwindet, sobald man in den Wald fährt
  const seaMat = new THREE.MeshLambertMaterial({ color: 0xffffff, fog: false, flatShading: true, emissive: 0x8fa9c9, emissiveIntensity: 0.35, transparent: true });
  const seaG = new THREE.RingGeometry(120, 640, 64, 14).toNonIndexed();
  {
    seaG.rotateX(-Math.PI / 2);
    const p = seaG.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
      p.setY(i, (Math.sin(x * 0.045 + z * 0.02) * 6 + Math.sin(z * 0.06 - x * 0.013) * 5 + Math.sin(x * 0.11) * Math.sin(z * 0.1) * 5) * Math.min(1, (r - 110) / 120) - 8);
    }
    seaG.computeVertexNormals();
  }
  const sea = new THREE.Mesh(seaG, seaMat);
  sea.renderOrder = -7;
  far.add(sea);

  // Schneefall: Flocken liegen fest in der Welt und werden im Shader um die Kamera gekachelt
  const N = lite ? 1100 : 2200, seeds = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) seeds[i] = rand();
  const fallGeo = new THREE.BufferGeometry();
  fallGeo.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const fallMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uK: { value: 1 }, uPx: { value: Math.min(2, window.devicePixelRatio || 1) } },
    vertexShader: /* glsl */ `
      uniform vec3 uCam; uniform float uTime, uPx, uK;
      varying float vA;
      void main() {
        vec3 box = vec3(70.0, 36.0, 70.0);
        vec3 p = position * box;
        p.y -= uTime * (2.2 + position.x * 1.4);
        p.x += sin(uTime * 0.8 + position.z * 30.0) * 1.2;
        vec3 rel = mod(p - uCam, box) - box * 0.5;
        vec4 mv = viewMatrix * vec4(uCam + rel, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        gl_PointSize = clamp(8.0 * uPx * 10.0 / max(d, 1.0), 1.0, 9.0 * uPx);
        vA = (1.0 - smoothstep(22.0, 34.0, d)) * smoothstep(0.8, 2.5, d) * step(fract(position.x * 17.3 + position.z * 5.1), uK);
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(1.0, 1.0, 1.0, vA * 0.85 * (1.0 - smoothstep(0.25, 0.5, r)));
      }`,
  });
  const fall = new THREE.Points(fallGeo, fallMat);
  fall.frustumCulled = false;
  scene.add(fall);
  let time = 0, always = false, seaK = 1;

  return {
    setWorld(snowfall) {
      always = snowfall;
    },
    setMood(m) {
      uni.uTop.value.copy(m.top);
      uni.uMid.value.copy(m.mid);
      uni.uHorizon.value.copy(m.hor);
      uni.uSunC.value.copy(m.sun);
      uni.uDisc.value = m.disc;
      uni.uStars.value = m.stars;
      mU.uRock.value.copy(m.rock);
      mU.uRockD.value.copy(m.rockD);
      mU.uSnowA.value.copy(m.msnow);
      mU.uSnowB.value.copy(m.msnowB);
      mU.uHaze.value.copy(m.fog);
      cloudMat.emissive.copy(m.cloud);
      cloudMat.color.copy(m.hor);
      seaMat.emissive.copy(m.cloud);
      seaMat.color.copy(m.msnow);
      seaK = m.mix.summit;
      seaMat.opacity = Math.min(1, seaK * 1.6);
      sea.visible = seaK > 0.02;
      // im Dorf fällt immer ein wenig Schnee: feine Flocken im Laternenlicht
      const k = always ? 1 : m.mix.village * 0.35 + m.mix.stadium * 0.12;
      fall.visible = k > 0.02;
      fallMat.uniforms.uK.value = k;
    },
    update(dt, camPos) {
      dome.position.copy(camPos);
      time += dt;
      uni.uTime.value = time;
      fallMat.uniforms.uTime.value = time;
      fallMat.uniforms.uCam.value.copy(camPos);
      // Berge und Wolken wandern mit, die Strecke ist endlos
      far.position.set(camPos.x, camPos.y - 40, camPos.z);
      sea.position.y = -14 - (1 - seaK) * 45;
      for (const c of cloudGroup.children) {
        c.position.x += c.userData.speed * dt;
        if (c.position.x > 600) c.position.x = -600;
      }
    },
  };
}
