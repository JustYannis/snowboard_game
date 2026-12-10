// Kleine Helfer, um Low-Poly-Modelle aus Grundformen mit Vertex-Farben zu bauen.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Part = THREE.BufferGeometry;

export function paint(geo: THREE.BufferGeometry, hex: number): Part {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

export function merge(parts: Part[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

export const vcMat = (opts: THREE.MeshLambertMaterialParameters = {}) =>
  new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...opts });

export const flat = (color: number, opts: THREE.MeshLambertMaterialParameters = {}) =>
  new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts });

/** Geometrie verschieben/drehen/skalieren in einem Schritt. */
export function place(geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    Array.isArray(s) ? new THREE.Vector3(...s) : new THREE.Vector3(s, s, s)
  );
  geo.applyMatrix4(m);
  return geo;
}

export function textCanvas(text: string, w: number, h: number, opts: { bg?: string; fg?: string; stroke?: string; font?: number; radius?: number } = {}) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  if (opts.bg) {
    const r = opts.radius ?? h * 0.25;
    ctx.fillStyle = opts.bg;
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, r);
    ctx.fill();
  }
  ctx.font = `400 ${opts.font ?? Math.floor(h * 0.5)}px 'Lilita One', system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (opts.stroke) {
    ctx.lineWidth = Math.max(4, h * 0.11);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = opts.stroke;
    ctx.strokeText(text, w / 2, h / 2 + h * 0.04);
  }
  ctx.fillStyle = opts.fg ?? '#fff';
  ctx.fillText(text, w / 2, h / 2 + h * 0.04);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function labelSprite(text: string, color = '#2e1a0e', scale = 1): THREE.Sprite {
  const tex = textCanvas(text, 512, 128, { fg: '#ffffff', stroke: color, font: 70 });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(4 * scale, 1 * scale, 1);
  return s;
}
