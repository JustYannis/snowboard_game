// Board-Grafiken, Outfit- und Trail-Vorschaubilder, alles per Canvas gezeichnet.
import * as THREE from 'three';
import { BoardSkin, OutfitSkin, Skin } from '../config';
import { rng } from '../util/noise';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

/** Board-Grafik hochkant (Breite = quer zum Board, Höhe = Länge). */
export function drawBoard(ctx: CanvasRenderingContext2D, b: BoardSkin, W: number, H: number) {
  const [c0, c1, c2 = c1, c3 = '#ffffff'] = b.colors;
  const r = rng(b.id.length * 977 + b.id.charCodeAt(2) * 13);
  ctx.save();
  ctx.fillStyle = c0;
  ctx.fillRect(0, 0, W, H);
  switch (b.pattern) {
    case 'solid':
      ctx.fillStyle = c1;
      ctx.fillRect(0, H * 0.46, W, H * 0.08);
      break;
    case 'stripes':
      ctx.fillStyle = c1;
      for (let y = -W; y < H + W; y += W * 0.55) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y - W * 0.6);
        ctx.lineTo(W, y - W * 0.6 + W * 0.22);
        ctx.lineTo(0, y + W * 0.22);
        ctx.fill();
      }
      ctx.fillStyle = c2;
      ctx.fillRect(0, H * 0.48, W, H * 0.04);
      break;
    case 'chevron':
      ctx.strokeStyle = c1;
      ctx.lineWidth = W * 0.16;
      for (let y = H * 0.12; y < H; y += W * 0.55) {
        ctx.beginPath();
        ctx.moveTo(W * 0.05, y + W * 0.3);
        ctx.lineTo(W / 2, y);
        ctx.lineTo(W * 0.95, y + W * 0.3);
        ctx.stroke();
      }
      break;
    case 'checker': {
      const s = W / 4;
      ctx.fillStyle = c1;
      for (let y = 0; y < H / s; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2) ctx.fillRect(x * s, y * s, s, s);
      break;
    }
    case 'flame': {
      const g = ctx.createLinearGradient(0, H, 0, H * 0.3);
      g.addColorStop(0, c2);
      g.addColorStop(0.5, c1);
      g.addColorStop(1, c1 + '00');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let i = 0; i <= 6; i++) {
        const x = (W * i) / 6;
        const tip = H * (0.25 + r() * 0.3);
        ctx.quadraticCurveTo(x - W * 0.08, (H + tip) / 2, x, tip);
        ctx.quadraticCurveTo(x + W * 0.05, (H + tip) / 2 + 20, x + W / 12, H * 0.7);
      }
      ctx.lineTo(W, H);
      ctx.fill();
      break;
    }
    case 'stars':
    case 'galaxy': {
      if (b.pattern === 'galaxy') {
        for (let i = 0; i < 5; i++) {
          const gx = r() * W, gy = r() * H, rad = W * (0.5 + r() * 0.9);
          const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
          g.addColorStop(0, (i % 2 ? c2 : c1) + 'cc');
          g.addColorStop(1, (i % 2 ? c2 : c1) + '00');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W, H);
        }
      }
      ctx.fillStyle = b.pattern === 'galaxy' ? c3 : c1;
      for (let i = 0; i < 40; i++) {
        const x = r() * W, y = r() * H, s = 1 + r() * (i < 6 ? 6 : 2.5);
        star(ctx, x, y, s * 2, s * 0.8);
      }
      break;
    }
    case 'fade': {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, c0);
      g.addColorStop(1, c1);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffffff99';
      for (let i = 0; i < 6; i++) ctx.fillRect(0, H * (0.55 + i * 0.07), W, 3 + i * 1.5);
      break;
    }
    case 'camo':
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = i % 2 ? c1 : c2;
        ctx.beginPath();
        ctx.ellipse(r() * W, r() * H, W * (0.15 + r() * 0.25), W * (0.1 + r() * 0.2), r() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'zigzag':
      ctx.strokeStyle = c1;
      ctx.lineWidth = W * 0.12;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        for (let y = 0, i = 0; y <= H; y += W * 0.25, i++) ctx.lineTo(i % 2 ? W * 0.85 : W * 0.15, y + k * W * 0.6);
        ctx.stroke();
      }
      break;
    case 'dots':
      ctx.fillStyle = c1;
      for (let y = W * 0.2; y < H; y += W * 0.3) for (let x = (y / (W * 0.3)) % 2 ? W * 0.2 : W * 0.45; x < W; x += W * 0.5) {
        ctx.beginPath();
        ctx.arc(x, y, W * 0.09, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'split':
      ctx.fillStyle = c1;
      ctx.beginPath();
      ctx.moveTo(0, H * 0.62);
      ctx.lineTo(W, H * 0.38);
      ctx.lineTo(W, H);
      ctx.lineTo(0, H);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, H * 0.62);
      ctx.lineTo(W, H * 0.38);
      ctx.stroke();
      break;
    case 'lightning':
      ctx.fillStyle = c1;
      ctx.beginPath();
      ctx.moveTo(W * 0.62, H * 0.1);
      ctx.lineTo(W * 0.2, H * 0.52);
      ctx.lineTo(W * 0.55, H * 0.5);
      ctx.lineTo(W * 0.3, H * 0.9);
      ctx.lineTo(W * 0.85, H * 0.42);
      ctx.lineTo(W * 0.5, H * 0.45);
      ctx.closePath();
      ctx.shadowColor = c1;
      ctx.shadowBlur = 18;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = c2;
      ctx.lineWidth = 3;
      ctx.stroke();
      break;
    case 'topo': {
      // Höhenlinien wie auf einer Pistenkarte
      ctx.strokeStyle = c1;
      ctx.lineWidth = Math.max(1.5, W * 0.025);
      for (let k = 0; k < 3; k++) {
        const cx = W * (0.2 + r() * 0.6), cy = H * (0.2 + k * 0.3 + r() * 0.1);
        for (let ring = 1; ring < 9; ring++) {
          ctx.beginPath();
          for (let i = 0; i <= 40; i++) {
            const a = (i / 40) * Math.PI * 2;
            const wob = 1 + 0.18 * Math.sin(a * 3 + ring + k) + 0.08 * Math.sin(a * 5 - k);
            ctx.lineTo(cx + Math.cos(a) * ring * W * 0.11 * wob, cy + Math.sin(a) * ring * W * 0.16 * wob);
          }
          ctx.stroke();
        }
      }
      ctx.fillStyle = c2;
      ctx.fillRect(0, H * 0.47, W, H * 0.06);
      break;
    }
    case 'peaks': {
      // Bergkette mit Schneekappen, unten Abendrot
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, c0);
      g.addColorStop(1, c2);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      for (let band = 0; band < 3; band++) {
        const y0 = H * (0.35 + band * 0.22);
        ctx.fillStyle = band === 1 ? c1 + 'cc' : c1;
        ctx.beginPath();
        ctx.moveTo(0, y0 + W);
        let x = 0;
        while (x < W) {
          const pw = W * (0.25 + r() * 0.3);
          ctx.lineTo(x + pw / 2, y0 - W * (0.2 + r() * 0.35));
          ctx.lineTo(x + pw, y0);
          x += pw;
        }
        ctx.lineTo(W, y0 + W);
        ctx.fill();
      }
      break;
    }
    case 'halftone': {
      ctx.fillStyle = c1;
      const step = W / 7;
      for (let y = 0; y < H + step; y += step)
        for (let x = 0; x < W + step; x += step) {
          const k = Math.max(0, Math.sin((y / H) * Math.PI * 2.2) * 0.5 + 0.5);
          ctx.beginPath();
          ctx.arc(x + ((y / step) % 2) * step * 0.5, y, step * 0.48 * k, 0, Math.PI * 2);
          ctx.fill();
        }
      break;
    }
    case 'tape': {
      // Klebeband-Streifen quer
      for (let i = 0; i < 5; i++) {
        ctx.save();
        ctx.translate(W / 2, H * (0.12 + i * 0.19));
        ctx.rotate((r() - 0.5) * 0.5);
        ctx.fillStyle = i % 2 ? c1 : c2;
        ctx.fillRect(-W, -W * 0.08, W * 2, W * 0.16);
        ctx.restore();
      }
      break;
    }
    case 'waves': {
      ctx.strokeStyle = c1;
      ctx.lineWidth = W * 0.09;
      for (let y = 0; y < H + W; y += W * 0.32) {
        ctx.beginPath();
        for (let x = 0; x <= W; x += 2) ctx.lineTo(x, y + Math.sin((x / W) * Math.PI * 2 + y * 0.05) * W * 0.1);
        ctx.stroke();
      }
      ctx.strokeStyle = c2;
      ctx.lineWidth = W * 0.03;
      for (let y = W * 0.16; y < H + W; y += W * 0.64) {
        ctx.beginPath();
        for (let x = 0; x <= W; x += 2) ctx.lineTo(x, y + Math.sin((x / W) * Math.PI * 2 + y * 0.05) * W * 0.1);
        ctx.stroke();
      }
      break;
    }
    case 'gold': {
      const g = ctx.createLinearGradient(0, 0, W, H);
      for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, i % 2 ? c1 : c0);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = c2;
      ctx.lineWidth = 4;
      ctx.strokeRect(6, 6, W - 12, H - 12);
      ctx.fillStyle = c2;
      star(ctx, W / 2, H / 2, W * 0.3, W * 0.12);
      break;
    }
  }
  // Schrift-Logo in der Mitte
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.font = `400 ${Math.round(W * 0.22)}px 'Lilita One', sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillText('SHRED', 2, 3);
  ctx.fillStyle = b.pattern === 'checker' ? c2 : '#ffffffcc';
  if (b.pattern !== 'solid' && b.pattern !== 'gold') ctx.fillText('SHRED', 0, 0);
  ctx.restore();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, R: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const rr = i % 2 ? r : R;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

export function boardTexture(b: BoardSkin): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 512;
  drawBoard(cv.getContext('2d')!, b, 128, 512);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const thumbCache = new Map<string, string>();
let outfitRenderer: ((o: OutfitSkin, size: number) => string | null) | null = null;
/** Outfits werden als echte 3D-Figur gerendert, sobald das Spiel einen Renderer bereitstellt. */
export function setOutfitRenderer(fn: (o: OutfitSkin, size: number) => string | null) {
  outfitRenderer = fn;
}

/** Vorschaubild für UI (Board quer, Outfit als Figur, Trail als Streifen). */
export function skinThumb(s: Skin, size = 160): string {
  const key = s.id + size;
  const hit = thumbCache.get(key);
  if (hit) return hit;
  if (s.kind === 'outfit' && outfitRenderer) {
    const url = outfitRenderer(s, size);
    if (url) {
      thumbCache.set(key, url);
      return url;
    }
  }
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d')!;
  if (s.kind === 'board') {
    const W = size * 0.26, H = size * 0.92;
    const inner = document.createElement('canvas');
    inner.width = 64;
    inner.height = 256;
    drawBoard(inner.getContext('2d')!, s, 64, 256);
    ctx.translate(size / 2, size / 2);
    ctx.rotate(-Math.PI / 4);
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 4;
    ctx.beginPath();
    ctx.roundRect(-W / 2, -H / 2, W, H, W / 2);
    ctx.fillStyle = '#222';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.save();
    ctx.clip();
    ctx.drawImage(inner, -W / 2, -H / 2, W, H);
    ctx.restore();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.stroke();
  } else if (s.kind === 'outfit') {
    const c = size / 160;
    ctx.scale(c, c);
    ctx.lineJoin = 'round';
    const fillStroke = (col: string) => {
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(20,24,40,0.85)';
      ctx.stroke();
    };
    // Beine
    ctx.beginPath();
    ctx.roundRect(54, 96, 22, 46, 8);
    ctx.roundRect(84, 96, 22, 46, 8);
    fillStroke(hex(s.pants));
    // Jacke
    ctx.beginPath();
    ctx.roundRect(42, 56, 76, 52, 18);
    fillStroke(hex(s.jacket));
    ctx.fillStyle = hex(s.trim);
    ctx.fillRect(77, 60, 6, 44);
    // Arme
    ctx.beginPath();
    ctx.roundRect(24, 60, 22, 40, 10);
    ctx.roundRect(114, 60, 22, 40, 10);
    fillStroke(hex(s.jacket));
    // Kopf
    ctx.beginPath();
    ctx.arc(80, 38, 26, 0, Math.PI * 2);
    fillStroke(hex(s.helmet));
    ctx.beginPath();
    ctx.roundRect(56, 32, 48, 16, 8);
    fillStroke(hex(s.goggles));
    ctx.fillStyle = 'rgba(255,190,60,0.9)';
    ctx.beginPath();
    ctx.roundRect(62, 35, 36, 10, 5);
    ctx.fill();
  } else {
    // Trail auf dunkler Piste, damit auch weiße Spuren gut zu sehen sind
    ctx.fillStyle = '#13254b';
    ctx.beginPath();
    ctx.roundRect(size * 0.04, size * 0.04, size * 0.92, size * 0.92, size * 0.16);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(214,238,255,0.08)';
    ctx.lineWidth = size * 0.02;
    for (let i = -2; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo(i * size * 0.16, 0);
      ctx.lineTo(i * size * 0.16 + size * 0.5, size);
      ctx.stroke();
    }
    ctx.restore();
    const g = ctx.createLinearGradient(size * 0.1, size * 0.8, size * 0.9, size * 0.2);
    s.colors.forEach((c, i) => g.addColorStop(s.colors.length === 1 ? 0.5 : i / (s.colors.length - 1), hex(c)));
    ctx.strokeStyle = g;
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      ctx.lineWidth = size * (0.14 - k * 0.035);
      ctx.globalAlpha = 1 - k * 0.25;
      ctx.beginPath();
      ctx.moveTo(size * 0.12, size * (0.82 - k * 0.04));
      ctx.bezierCurveTo(size * 0.4, size * (0.9 - k * 0.1), size * 0.5, size * 0.3, size * (0.88 - k * 0.05), size * (0.2 + k * 0.05));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.arc(size * (0.2 + i * 0.1), size * (0.75 - i * 0.08) + ((i * 37) % 11) - 5, size * 0.02, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const url = cv.toDataURL();
  thumbCache.set(key, url);
  return url;
}

export function clearThumbs() {
  thumbCache.clear();
}
