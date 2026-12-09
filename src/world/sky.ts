import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from '../util/noise';

export const SUN_DIR = new THREE.Vector3(0.62, 0.62, 0.48).normalize();

export interface Sky {
  update(dt: number, camPos: THREE.Vector3): void;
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

  // ferne Gipfel als Kulisse
  const rand = rng(77);
  const peakParts: THREE.BufferGeometry[] = [];
  const addColored = (g: THREE.BufferGeometry, hex: number) => {
    const ng = g.toNonIndexed();
    const c = new THREE.Color(hex);
    const arr = new Float32Array(ng.attributes.position.count * 3);
    for (let i = 0; i < ng.attributes.position.count; i++) c.toArray(arr, i * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    ng.deleteAttribute('uv');
    ng.deleteAttribute('normal');
    peakParts.push(ng);
  };
  for (let i = 0; i < 26; i++) {
    const ang = (i / 26) * Math.PI * 2 + rand() * 0.2;
    const d = 480 + rand() * 90;
    const h = 120 + rand() * 140;
    const r = 70 + rand() * 60;
    const segs = 5 + Math.floor(rand() * 3);
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    const base = new THREE.ConeGeometry(r, h, segs, 1).translate(x, h / 2 - 20, z);
    base.rotateY(0); // Kanten bleiben zufällig durch segs
    addColored(base, 0xa9bfdc);
    const capH = h * 0.32;
    const cap = new THREE.ConeGeometry(r * 0.33, capH, segs, 1).translate(x, h - 20 - capH / 2 + 0.5, z);
    addColored(cap, 0xf4f8fc);
  }
  const far = new THREE.Group();
  scene.add(far);
  const peaks = new THREE.Mesh(
    mergeGeometries(peakParts)!,
    new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false })
  );
  peaks.material.color.setScalar(1);
  far.add(peaks);

  // Wolken
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, fog: false, emissive: 0x8fa9c9, emissiveIntensity: 0.35 });
  for (let i = 0; i < 16; i++) {
    const parts: THREE.BufferGeometry[] = [];
    const n = 4 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      const s = 10 + rand() * 12;
      const g = new THREE.IcosahedronGeometry(s, 0);
      g.scale(1.3, 0.6, 1);
      g.translate((k - n / 2) * 14 + rand() * 6, rand() * 5, rand() * 10 - 5);
      parts.push(g);
    }
    const cloud = new THREE.Mesh(mergeGeometries(parts)!, cloudMat);
    const ang = rand() * Math.PI * 2;
    const d = 220 + rand() * 300;
    cloud.position.set(Math.cos(ang) * d, 110 + rand() * 70, Math.sin(ang) * d);
    cloud.rotation.y = rand() * Math.PI;
    cloud.userData.speed = 1 + rand() * 2;
    cloudGroup.add(cloud);
  }
  far.add(cloudGroup);

  return {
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
