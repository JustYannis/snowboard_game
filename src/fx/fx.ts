// Effekte: Schnee-Spray, Spur im Schnee, Speed-Linien und Bewegungsunschärfe.
import * as THREE from 'three';

const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3(), tmpC = new THREE.Color();

// ---------------------------------------------------------------- Spray

export class Spray {
  mesh: THREE.InstancedMesh;
  private n = 420;
  private pos = new Float32Array(this.n * 3);
  private vel = new Float32Array(this.n * 3);
  private life = new Float32Array(this.n);
  private max = new Float32Array(this.n);
  private size = new Float32Array(this.n);
  private rot = new Float32Array(this.n);
  private next = 0;
  private origin = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    const g = new THREE.IcosahedronGeometry(0.11, 0);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, emissive: 0x9fb4cc, emissiveIntensity: 0.35 });
    // bunte Teilchen (Konfetti, Funken) leuchten in ihrer Farbe, auch nachts im Stadion; Schnee bleibt vom Licht abhängig
    mat.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float sat = max(vColor.r, max(vColor.g, vColor.b)) - min(vColor.r, min(vColor.g, vColor.b));
      totalEmissiveRadiance = mix(totalEmissiveRadiance, vColor.rgb * 0.9, smoothstep(0.35, 0.75, sat));`);
    };
    this.mesh = new THREE.InstancedMesh(g, mat, this.n);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.n * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = this.n;
    for (let i = 0; i < this.n; i++) {
      tmpM.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(i, tmpM);
    }
    scene.add(this.mesh);
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, spread: number, count: number, size = 1, color = 0xffffff, life = 0.7) {
    tmpC.setHex(color);
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      this.pos[i * 3] = p.x + (Math.random() - 0.5) * 0.3;
      this.pos[i * 3 + 1] = p.y + Math.random() * 0.15;
      this.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.3;
      this.vel[i * 3] = v.x + (Math.random() - 0.5) * spread;
      this.vel[i * 3 + 1] = v.y + Math.random() * spread * 0.8;
      this.vel[i * 3 + 2] = v.z + (Math.random() - 0.5) * spread;
      this.max[i] = this.life[i] = life * (0.6 + Math.random() * 0.6);
      this.size[i] = size * (0.5 + Math.random() * 0.9);
      this.rot[i] = Math.random() * 6;
      this.mesh.instanceColor!.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number, center: THREE.Vector3) {
    this.origin.copy(center).round();
    this.mesh.position.copy(this.origin);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        if (this.life[i] > -1) {
          tmpM.makeScale(0, 0, 0);
          this.mesh.setMatrixAt(i, tmpM);
          this.life[i] = -2;
        }
        continue;
      }
      this.life[i] -= dt;
      const o = i * 3;
      this.vel[o + 1] -= 9 * dt;
      const drag = 1 - 2.2 * dt;
      this.vel[o] *= drag; this.vel[o + 1] *= drag; this.vel[o + 2] *= drag;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      const k = Math.max(0, this.life[i] / this.max[i]);
      const s = this.size[i] * Math.min(1, k * 2.5);
      this.rot[i] += dt * 4;
      tmpQ.setFromAxisAngle(tmpS.set(0.3, 1, 0.2).normalize(), this.rot[i]);
      tmpP.set(this.pos[o] - this.origin.x, this.pos[o + 1] - this.origin.y, this.pos[o + 2] - this.origin.z);
      tmpM.compose(tmpP, tmpQ, tmpS.setScalar(s));
      this.mesh.setMatrixAt(i, tmpM);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- Spur im Schnee

export class Trail {
  mesh: THREE.Mesh;
  private N = 260;
  private pts: { x: number; y: number; z: number; sx: number; sz: number; a: number }[] = [];
  private geo = new THREE.BufferGeometry();
  private posArr: Float32Array;
  private colArr: Float32Array;
  private origin = new THREE.Vector3();
  private colors: THREE.Color[] = [new THREE.Color(0xb9cbe0)];
  private glow = false;

  constructor(scene: THREE.Scene) {
    this.posArr = new Float32Array(this.N * 2 * 3);
    this.colArr = new Float32Array(this.N * 2 * 4);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colArr, 4).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < this.N - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  setColors(cols: number[]) {
    this.glow = cols.length > 1 || cols[0] !== 0xffffff;
    this.colors = cols.map((c) => new THREE.Color(c));
    if (!this.glow) this.colors = [new THREE.Color(0xb9cbe0)];
  }

  clear() {
    this.pts.length = 0;
  }

  /** Neuen Punkt anhängen; side = Querrichtung des Boards. */
  add(p: THREE.Vector3, side: THREE.Vector3, on: boolean) {
    const last = this.pts[this.pts.length - 1];
    if (last && Math.hypot(p.x - last.x, p.z - last.z) < 0.6) return;
    const w = 0.16;
    this.pts.push({ x: p.x, y: p.y + 0.025, z: p.z, sx: side.x * w, sz: side.z * w, a: on ? 1 : 0 });
    if (!on && last && last.a === 0) this.pts.pop();
    if (this.pts.length > this.N) this.pts.shift();
  }

  update(center: THREE.Vector3) {
    this.origin.copy(center).round();
    this.mesh.position.copy(this.origin);
    const n = this.pts.length;
    const o = this.origin;
    for (let i = 0; i < this.N; i++) {
      const p = this.pts[Math.min(i, n - 1)];
      const k = i * 6;
      if (!p) {
        this.posArr.fill(0, k, k + 6);
        continue;
      }
      this.posArr[k] = p.x - p.sx - o.x;
      this.posArr[k + 1] = p.y - o.y;
      this.posArr[k + 2] = p.z - p.sz - o.z;
      this.posArr[k + 3] = p.x + p.sx - o.x;
      this.posArr[k + 4] = p.y - o.y;
      this.posArr[k + 5] = p.z + p.sz - o.z;
      const fade = i < n ? (i / Math.max(1, n - 1)) ** 0.7 : 0;
      const c = this.colors[this.glow ? Math.floor(i / 6) % this.colors.length : 0];
      const a = p.a * fade * (this.glow ? 0.9 : 0.55);
      for (const q of [0, 4]) {
        this.colArr[i * 8 + q] = c.r;
        this.colArr[i * 8 + q + 1] = c.g;
        this.colArr[i * 8 + q + 2] = c.b;
        this.colArr[i * 8 + q + 3] = i < n ? a : 0;
      }
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
}

// ---------------------------------------------------------------- Speed-Linien

export class Streaks {
  lines: THREE.LineSegments;
  private n = 70;
  private p: Float32Array;
  private seed: Float32Array;

  constructor(camera: THREE.Camera) {
    this.p = new Float32Array(this.n * 6);
    this.seed = new Float32Array(this.n * 3);
    for (let i = 0; i < this.n; i++) this.respawn(i, Math.random() * 40);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.lines.frustumCulled = false;
    camera.add(this.lines);
  }

  private respawn(i: number, z = 40) {
    const a = Math.random() * Math.PI * 2;
    const r = 2.2 + Math.random() * 5;
    this.seed[i * 3] = Math.cos(a) * r * 1.4;
    this.seed[i * 3 + 1] = Math.sin(a) * r * 0.8;
    this.seed[i * 3 + 2] = -z;
  }

  update(dt: number, speed: number) {
    const k = Math.max(0, Math.min(1, (speed - 15) / 10));
    (this.lines.material as THREE.LineBasicMaterial).opacity = k * 0.45;
    this.lines.visible = k > 0.01;
    if (!this.lines.visible) return;
    const len = 1.5 + k * 5;
    for (let i = 0; i < this.n; i++) {
      this.seed[i * 3 + 2] += speed * 1.6 * dt;
      if (this.seed[i * 3 + 2] > -1) this.respawn(i);
      const x = this.seed[i * 3], y = this.seed[i * 3 + 1], z = this.seed[i * 3 + 2];
      this.p.set([x, y, z, x, y, z - len], i * 6);
    }
    (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}

// ---------------------------------------------------------------- Radial-Unschärfe

export class SpeedBlur {
  enabled = true;
  private rt: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;

  constructor(private renderer: THREE.WebGLRenderer) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.rt = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 4, type: THREE.HalfFloatType });
    this.rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.rt.texture }, uStrength: { value: 0 }, uCenter: { value: new THREE.Vector2(0.5, 0.55) }, uFlash: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform float uStrength; uniform vec2 uCenter; uniform float uFlash;
        varying vec2 vUv;
        void main(){
          vec2 d = vUv - uCenter;
          float r = length(d);
          float k = uStrength * smoothstep(0.12, 0.75, r);
          vec4 acc = vec4(0.0);
          // leicht versetzte Proben: weiche Unschärfe statt sichtbarer Doppelbilder
          float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          for (int i = 0; i < 8; i++) {
            float t = (float(i) + n) / 8.0;
            acc += texture2D(tDiffuse, vUv - d * k * t * 0.12);
          }
          vec4 col = acc / 8.0;
          col.rgb = mix(col.rgb, vec3(1.0), uFlash);
          float vig = smoothstep(1.05, 0.35, r);
          col.rgb *= mix(1.0, vig, 0.28 + uStrength * 0.25);
          gl_FragColor = col;
          #include <colorspace_fragment>
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  setSize(w: number, h: number) {
    this.rt.setSize(w, h);
  }

  /** wohin die Szene gerade gezeichnet wird (für das Vorab-Übersetzen der Shader im richtigen Farbraum) */
  get target(): THREE.WebGLRenderTarget | null {
    return this.enabled ? this.rt : null;
  }

  render(scene: THREE.Scene, camera: THREE.Camera, strength: number, flash: number) {
    if (!this.enabled) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
      return;
    }
    this.mat.uniforms.uStrength.value = strength;
    this.mat.uniforms.uFlash.value = flash;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.cam);
  }
}
