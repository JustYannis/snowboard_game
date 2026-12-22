import * as THREE from 'three';
import type { RiderRig } from './rider/rig';
import wide from './assets/menu-wide.webp';
import tall from './assets/menu-tall.webp';

/**
 * Bühne im Startmenü (7.4): ein gerendertes Bild der eigenen Welt (Gipfel, Dorf, Stadion), davor steht der echte Fahrer
 * mit seinem Outfit und Board. Bild und Fahrer haben dieselbe Kamera, der Ausschnitt richtet sich nach dem Fenster:
 * so steht der Fahrer immer auf der Schneekante, zwischen den Knöpfen und der Bestenliste.
 */
interface Shot { url: string; w: number; h: number; fov: number; x: number; pitch: number; yaw: number }
const WIDE: Shot = { url: wide, w: 1920, h: 1200, fov: 42, x: -0.55, pitch: 9.5, yaw: 1.5 };
const TALL: Shot = { url: tall, w: 1080, h: 2160, fov: 66, x: 0, pitch: 13.6, yaw: 0 };
const RAD = Math.PI / 180;
/** Höhe des Schnees auf der Kante, Platz des Fahrers (Tiefe) und seine Drehung */
const GROUND = 0.016, DEPTH = 0.2, BACK = -1.2, TURN = 1.02;
/** quer ist mehr Platz: Fahrer größer */
const BIG = 1.2;
const UP = new THREE.Vector3(0, 1, 0);

export class MenuStage {
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(42, 1.6, 0.1, 60);
  /** Bild geladen und auf der Grafikkarte (bis dahin zeigt die Seite dasselbe Bild hinter der Zeichenfläche) */
  ready = false;
  private shot: Shot | null = null;
  private tex: THREE.Texture | null = null;
  private view = new THREE.Vector4(0, 0, 1, 1);
  private bg: THREE.Mesh;
  private pivot = new THREE.Group();
  private x = 0;
  private depth = DEPTH;
  private tx: number | null = null;
  private wait = 0;
  private key = '';
  private v = new THREE.Vector3();

  constructor(private renderer: THREE.WebGLRenderer, touch: boolean) {
    // gleiche Lichter und Nebel wie auf der Piste, damit der Fahrer dieselben Shader benutzt
    this.scene.fog = new THREE.Fog(0xcdb8f6, 500, 900);
    // Sonne wie im Bild: 25° hoch, von rechts vorn; der Himmel füllt die Schatten blau-violett, der Schnee hellt von unten auf
    this.scene.add(new THREE.HemisphereLight(0xb9c8ff, 0xd9ccff, 1.75));
    const key = new THREE.DirectionalLight(0xffcf9e, 3.1);
    key.position.set(0.751, 0.423, 0.507).multiplyScalar(8);
    key.castShadow = true;
    Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 2, bottom: -1.6, near: 1, far: 16 });
    key.shadow.mapSize.setScalar(touch ? 512 : 1024);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    this.pivot.add(key, key.target);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 8).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: 0x4a78f0, opacity: 0.78 }));
    floor.receiveShadow = true;
    this.pivot.add(floor);
    this.scene.add(this.pivot);
    this.bg = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: { map: { value: null }, r: { value: this.view } },
        vertexShader: 'uniform vec4 r; varying vec2 v; void main() { v = r.xy + (position.xy * 0.5 + 0.5) * r.zw; gl_Position = vec4(position.xy, 1.0, 1.0); }',
        fragmentShader: 'uniform sampler2D map; varying vec2 v; void main() { gl_FragColor = vec4(texture2D(map, v).rgb, 1.0);\n#include <colorspace_fragment>\n}',
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.bg.frustumCulled = false;
    this.bg.renderOrder = -10;
    this.scene.add(this.bg);
  }

  /** Bild für dieses Fenster holen (quer oder hochkant) */
  private load(s: Shot) {
    this.shot = s;
    this.ready = false;
    const img = new Image();
    img.src = s.url;
    void img.decode().then(() => {
      if (this.shot !== s) return;
      this.tex?.dispose();
      const t = (this.tex = new THREE.Texture(img));
      t.colorSpace = THREE.SRGBColorSpace;
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      this.renderer.initTexture(t);
      (this.bg.material as THREE.ShaderMaterial).uniforms.map.value = t;
      this.ready = true;
    }, () => undefined);
  }

  /** Ausschnitt und Platz des Fahrers passend zum Fenster und zu den Knöpfen */
  layout() {
    const w = innerWidth, h = innerHeight, s = w / h < 0.85 ? TALL : WIDE;
    if (this.shot !== s) this.load(s);
    const box = (id: string) => {
      const e = document.querySelector(id), r = e?.getClientRects().length ? e.getBoundingClientRect() : null;
      return r && r.width && r.height ? r : null;
    };
    const c = this.cam;
    c.fov = s.fov;
    c.aspect = s.w / s.h;
    c.position.set(s.x, 3.3, 7.2);
    c.rotation.set(-s.pitch * RAD, s.yaw * RAD, 0, 'YXZ');
    c.clearViewOffset();
    c.updateMatrixWorld();
    // wo die Füße im ganzen Bild sind (0 oben, 1 unten)
    const footAt = (z: number) => 0.5 - this.v.set(0, GROUND, z).project(c).y / 2;
    const k = Math.max(w / s.w, h / s.h), W = s.w * k, H = s.h * k;
    const top = box('.m-bottom')?.top ?? h * 0.7;
    const low = s === TALL ? top - 10 - H * 0.016 : h * 0.94;
    const ox = (W - w) / 2, oy = Math.max(0, Math.min(H - h, footAt(DEPTH) * H - low));
    // reicht das Bild unten nicht weiter, geht er auf der Kante ein Stück zurück (steht höher und ist kleiner)
    this.depth = DEPTH;
    while (this.depth > BACK && footAt(this.depth) * H - oy > low + 1) this.depth -= 0.05;
    c.setViewOffset(W, H, ox, oy, w, h);
    this.view.set(ox / W, 1 - (oy + h) / H, w / W, h / H);
    // dasselbe Bild hinter der Zeichenfläche (beim Laden) genau deckungsgleich
    const st = document.getElementById('app')!.style;
    st.backgroundSize = `${W}px ${H}px`;
    st.backgroundPosition = `${-ox}px ${-oy}px`;
    // kleines Handy hochkant oder Bestenliste offen: kein Platz für ihn zwischen Liste und Knöpfen
    const tall = (footAt(this.depth) - 0.5 + this.v.set(0, GROUND + 1.6, this.depth).project(c).y / 2) * H;
    this.pivot.scale.setScalar(s === WIDE ? BIG : 1);
    this.pivot.visible = s === WIDE || top - (box('#lb')?.bottom ?? 0) > tall * 0.86;
    // Fahrer: Mitte der freien Fläche zwischen Spalte links und Bestenliste, neben einem offenen Fenster die freie Seite
    let px = w * 0.5;
    if (s === WIDE) {
      const sheet = document.body.classList.contains('panel-open') ? box('#panel .sheet') : null;
      if (sheet && sheet.left > 120) px = sheet.left / 2;
      else if (!sheet) {
        const l = box('.m-bottom'), r = Math.min(box('#lb')?.left ?? w, box('#menuAd')?.left ?? w);
        px = l ? (l.right + r) / 2 : px;
      }
    }
    const a = this.v.set(0, GROUND, this.depth).project(c).x, b = this.v.set(1, GROUND, this.depth).project(c).x;
    this.tx = ((px / w) * 2 - 1 - a) / (b - a);
  }

  /** ein Bild: Fahrer auf die Kante stellen (die Figur hat ihre Haltung schon) */
  update(rig: RiderRig, dt: number, com: number) {
    const root = rig.root;
    rig.soft(true);
    this.wait -= dt;
    const key = `${innerWidth}x${innerHeight}${document.body.className}`;
    if (this.wait <= 0 || key !== this.key) {
      this.wait = 0.4;
      this.key = key;
      const first = this.tx === null;
      this.layout();
      if (first) this.x = this.tx!;
    }
    const d = this.tx! - this.x;
    this.x += d * Math.min(1, dt * 7);
    this.pivot.position.set(this.x, GROUND, this.depth);
    if (root.parent !== this.pivot) this.pivot.add(root);
    // rutscht er zur Seite (Fenster geht auf), kippt er leicht mit
    root.position.set(0, com + rig.hop * 0.42, 0);
    root.quaternion.setFromAxisAngle(UP, TURN + rig.spin);
    root.rotateZ(Math.max(-0.16, Math.min(0.16, d * 0.12)));
  }

  /** zurück auf die Piste */
  leave(rig: RiderRig, scene: THREE.Scene) {
    rig.soft(false);
    if (rig.root.parent === this.pivot) scene.add(rig.root);
  }
}
