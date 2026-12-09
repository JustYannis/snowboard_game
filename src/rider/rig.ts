// Der Fahrer: kleines Low-Poly-Männchen auf dem Board. Beine und Arme werden per IK gestellt,
// so greifen die Hände bei Grabs wirklich ans Board.
// Board-Raum: +z = Nose, +y = oben, Fahrer schaut nach -x (Zehenkante).
import * as THREE from 'three';
import { BoardSkin, OutfitSkin } from '../config';
import { Grab } from './tricks';
import { boardTexture } from './boardart';

const UPY = new THREE.Vector3(0, 1, 0);
export const COM = 0.62; // Drehpunkt über dem Board

interface Pose {
  hipY: number;
  hipX: number;
  pitch: number; // Oberkörper nach vorn (Richtung -x)
  twist: number; // Schultern zur Nose drehen
  roll: number;
  handF: THREE.Vector3;
  handB: THREE.Vector3;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const POSES: Record<string, Pose> = {
  stand: { hipY: 0.7, hipX: 0.02, pitch: 0.08, twist: 0.35, roll: 0, handF: V(-0.12, 0.42, 0.28), handB: V(0.02, 0.42, -0.28) },
  ride: { hipY: 0.6, hipX: 0.03, pitch: 0.3, twist: 0.55, roll: 0, handF: V(-0.32, 0.72, 0.5), handB: V(0.02, 0.6, -0.48) },
  crouch: { hipY: 0.44, hipX: 0.0, pitch: 0.62, twist: 0.45, roll: 0, handF: V(-0.42, 0.45, 0.36), handB: V(-0.2, 0.42, -0.36) },
  air: { hipY: 0.5, hipX: 0.02, pitch: 0.35, twist: 0.4, roll: 0, handF: V(-0.32, 0.88, 0.58), handB: V(0.12, 0.84, -0.56) },
  grind: { hipY: 0.55, hipX: 0.02, pitch: 0.35, twist: 0.2, roll: 0, handF: V(-0.15, 0.85, 0.62), handB: V(0.1, 0.8, -0.62) },
};
const GRAB_POSES: Record<Grab, Pose> = {
  indy: { hipY: 0.36, hipX: -0.04, pitch: 0.78, twist: 0.25, roll: 0, handF: V(-0.3, 0.92, 0.55), handB: V(-0.15, 0.06, -0.02) },
  mute: { hipY: 0.36, hipX: -0.04, pitch: 0.84, twist: 0.45, roll: 0, handF: V(-0.15, 0.06, 0.07), handB: V(0.15, 0.9, -0.6) },
  melon: { hipY: 0.37, hipX: 0.06, pitch: 0.35, twist: 0.1, roll: 0.1, handF: V(0.15, 0.06, 0.03), handB: V(0.1, 0.95, -0.55) },
  stalefish: { hipY: 0.37, hipX: 0.06, pitch: 0.3, twist: -0.25, roll: -0.1, handF: V(-0.3, 0.95, 0.55), handB: V(0.15, 0.06, -0.08) },
  nose: { hipY: 0.38, hipX: -0.02, pitch: 0.7, twist: 1.0, roll: 0.35, handF: V(0.0, 0.08, 0.6), handB: V(0.2, 0.95, -0.45) },
  tail: { hipY: 0.38, hipX: -0.02, pitch: 0.65, twist: -0.5, roll: -0.35, handF: V(-0.25, 0.95, 0.5), handB: V(0.0, 0.08, -0.6) },
  method: { hipY: 0.4, hipX: 0.14, pitch: 0.05, twist: 0.0, roll: 0.25, handF: V(0.15, 0.06, 0.05), handB: V(-0.2, 1.0, -0.4) },
  japan: { hipY: 0.34, hipX: -0.06, pitch: 1.0, twist: 0.6, roll: 0.25, handF: V(-0.15, 0.06, 0.12), handB: V(0.2, 0.95, -0.55) },
};

function copyPose(a: Pose, b: Pose) {
  a.hipY = b.hipY; a.hipX = b.hipX; a.pitch = b.pitch; a.twist = b.twist; a.roll = b.roll;
  a.handF.copy(b.handF);
  a.handB.copy(b.handB);
}
function lerpPose(out: Pose, a: Pose, b: Pose, t: number) {
  out.hipY = a.hipY + (b.hipY - a.hipY) * t;
  out.hipX = a.hipX + (b.hipX - a.hipX) * t;
  out.pitch = a.pitch + (b.pitch - a.pitch) * t;
  out.twist = a.twist + (b.twist - a.twist) * t;
  out.roll = a.roll + (b.roll - a.roll) * t;
  out.handF.lerpVectors(a.handF, b.handF, t);
  out.handB.lerpVectors(a.handB, b.handB, t);
}
const newPose = (): Pose => ({ hipY: 0, hipX: 0, pitch: 0, twist: 0, roll: 0, handF: new THREE.Vector3(), handB: new THREE.Vector3() });

/** Zwei-Knochen-IK: liefert Ellbogen/Knie. */
function ik(a: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, outMid: THREE.Vector3, outEnd: THREE.Vector3) {
  const dir = outEnd.copy(target).sub(a);
  let d = dir.length();
  const maxD = l1 + l2 - 0.001;
  if (d > maxD) d = maxD;
  if (d < 0.05) d = 0.05;
  dir.normalize();
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const b = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (b.lengthSq() < 1e-6) b.set(0, 0, 1).addScaledVector(dir, -dir.z);
  b.normalize();
  outMid.copy(a).addScaledVector(dir, l1 * cosA).addScaledVector(b, l1 * sinA);
  outEnd.copy(a).addScaledVector(dir, d);
}

function seg(len: number, r0: number, r1: number, mat: THREE.Material) {
  const g = new THREE.CylinderGeometry(r1, r0, len, 7, 1);
  g.translate(0, len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}
function ball(r: number, mat: THREE.Material, detail = 1) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, detail), mat);
  m.castShadow = true;
  return m;
}
function aim(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  m.position.copy(a);
  const d = b.clone().sub(a).normalize();
  m.quaternion.setFromUnitVectors(UPY, d);
}

export class RiderRig {
  root = new THREE.Group(); // am Drehpunkt (COM)
  inner = new THREE.Group(); // Board-Raum
  boardMesh: THREE.Mesh;
  private mats: Record<string, THREE.MeshLambertMaterial>;
  private thighF: THREE.Mesh; private shinF: THREE.Mesh; private thighB: THREE.Mesh; private shinB: THREE.Mesh;
  private upperF: THREE.Mesh; private foreF: THREE.Mesh; private upperB: THREE.Mesh; private foreB: THREE.Mesh;
  private gloveF: THREE.Mesh; private gloveB: THREE.Mesh; private kneeF: THREE.Mesh; private kneeB: THREE.Mesh;
  private pelvis = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private pose = newPose();
  private target = newPose();
  private tmpPose = newPose();
  private t = 0;
  private boardTex: THREE.Texture | null = null;
  wobble = 0;
  celebrate = 0;
  squash = 0;

  constructor() {
    this.root.add(this.inner);
    this.inner.position.y = -COM;
    const L = (c: number) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    this.mats = {
      jacket: L(0xff7a3d), pants: L(0x2b3a67), helmet: L(0xf2f4f8), goggles: L(0x2a2f45), trim: L(0xffd23f),
      skin: L(0xffd3b0), boot: L(0x30344a), lens: new THREE.MeshLambertMaterial({ color: 0xffb21a, emissive: 0x553300, flatShading: true }),
      edge: L(0x22262f),
    };
    const M = this.mats;

    // Board mit aufgebogener Nose und Tail
    const bg = new THREE.BoxGeometry(0.29, 0.03, 1.5, 1, 1, 16);
    const p = bg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      const az = Math.abs(z);
      if (az > 0.58) p.setY(i, p.getY(i) + (az - 0.58) ** 2 * 1.5);
      if (az > 0.66) p.setX(i, p.getX(i) * (1 - ((az - 0.66) / 0.09) ** 2 * 0.35));
    }
    bg.computeVertexNormals();
    const deck = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.boardMesh = new THREE.Mesh(bg, [M.edge, M.edge, deck, deck, M.edge, M.edge]);
    this.boardMesh.position.y = 0.02;
    this.boardMesh.castShadow = true;
    this.inner.add(this.boardMesh);
    // Bindungen + Schuhe
    for (const z of [0.25, -0.25]) {
      const bind = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.06, 0.16), M.edge);
      bind.position.set(0, 0.06, z);
      this.inner.add(bind);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.13, 0.13), M.boot);
      boot.position.set(-0.01, 0.12, z);
      boot.rotation.y = z > 0 ? 0.15 : -0.15;
      boot.castShadow = true;
      this.inner.add(boot);
    }
    // Beine
    this.thighF = seg(0.36, 0.085, 0.075, M.pants);
    this.shinF = seg(0.36, 0.075, 0.065, M.pants);
    this.thighB = seg(0.36, 0.085, 0.075, M.pants);
    this.shinB = seg(0.36, 0.075, 0.065, M.pants);
    this.kneeF = ball(0.08, M.pants, 0);
    this.kneeB = ball(0.08, M.pants, 0);
    this.inner.add(this.thighF, this.shinF, this.thighB, this.shinB, this.kneeF, this.kneeB);

    // Becken + Oberkörper
    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.3), M.pants);
    hips.castShadow = true;
    this.pelvis.add(hips);
    this.inner.add(this.pelvis);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.26, 3, 8), M.jacket);
    body.scale.set(0.92, 1, 1.12);
    body.position.y = 0.24;
    body.castShadow = true;
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.03), M.trim);
    zip.position.set(-0.16, 0.26, 0);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.08, 8), M.trim);
    collar.position.y = 0.49;
    this.torso.add(body, zip, collar);
    this.inner.add(this.torso);
    // Kopf mit Helm und Brille
    const helmet = new THREE.Mesh(new THREE.IcosahedronGeometry(0.175, 1), M.helmet);
    helmet.scale.set(1, 0.95, 1);
    helmet.castShadow = true;
    const face = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 1), M.skin);
    face.position.set(-0.04, -0.05, 0);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.028, 4, 12), M.goggles);
    strap.rotation.x = Math.PI / 2;
    strap.position.y = 0.0;
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.22), M.lens);
    lens.position.set(-0.155, 0.0, 0);
    this.head.add(helmet, face, strap, lens);
    this.head.position.y = 0.66;
    this.torso.add(this.head);
    // Arme
    this.upperF = seg(0.27, 0.06, 0.055, M.jacket);
    this.foreF = seg(0.27, 0.055, 0.05, M.jacket);
    this.upperB = seg(0.27, 0.06, 0.055, M.jacket);
    this.foreB = seg(0.27, 0.055, 0.05, M.jacket);
    this.gloveF = ball(0.065, M.trim, 0);
    this.gloveB = ball(0.065, M.trim, 0);
    this.inner.add(this.upperF, this.foreF, this.upperB, this.foreB, this.gloveF, this.gloveB);

    copyPose(this.pose, POSES.stand);
  }

  setOutfit(o: OutfitSkin) {
    this.mats.jacket.color.setHex(o.jacket);
    this.mats.pants.color.setHex(o.pants);
    this.mats.helmet.color.setHex(o.helmet);
    this.mats.goggles.color.setHex(o.goggles);
    this.mats.trim.color.setHex(o.trim);
  }

  setBoard(b: BoardSkin) {
    this.boardTex?.dispose();
    this.boardTex = boardTexture(b);
    const mats = this.boardMesh.material as THREE.MeshLambertMaterial[];
    mats[2].map = this.boardTex;
    mats[3].map = this.boardTex;
    mats[2].needsUpdate = mats[3].needsUpdate = true;
  }

  /** Pose wählen und Glieder stellen. */
  update(dt: number, s: { mode: 'stand' | 'ride' | 'crouch' | 'air' | 'grind'; grab: Grab | null; grabW: number; charge: number; lean: number; speed: number }) {
    this.t += dt;
    const base = POSES[s.mode];
    copyPose(this.target, base);
    if (s.mode === 'ride' || s.mode === 'crouch') {
      if (s.charge > 0) lerpPose(this.target, POSES.ride, POSES.crouch, Math.min(1, s.charge * 1.4));
      // in die Kurve legen: Gewicht über die Kante
      this.target.hipX += s.lean * 0.12;
      this.target.pitch += s.lean * 0.25;
      this.target.handF.x += s.lean * 0.25;
      this.target.handB.x += s.lean * 0.25;
      // Fahrtwind: Arme leicht schwingen
      const sw = Math.sin(this.t * 2.2) * 0.04;
      this.target.handF.y += sw;
      this.target.handB.y -= sw;
    }
    if (s.mode === 'air' && s.grab && s.grabW > 0) {
      lerpPose(this.tmpPose, this.target, GRAB_POSES[s.grab], s.grabW);
      copyPose(this.target, this.tmpPose);
    }
    if (this.celebrate > 0) {
      this.celebrate -= dt;
      this.target.handF.set(-0.1, 1.25, 0.25);
      this.target.handB.set(0.05, 1.2, -0.2);
      this.target.pitch = 0.05;
    }
    if (this.wobble > 0) {
      this.wobble -= dt;
      const w = Math.sin(this.t * 22) * this.wobble;
      this.target.roll += w * 0.8;
      this.target.handF.y += w * 0.6;
      this.target.handB.y -= w * 0.6;
      this.target.hipX += w * 0.1;
    }
    // Landung: einfedern
    if (this.squash > 0) {
      this.squash = Math.max(0, this.squash - dt * 3.5);
      this.target.hipY -= this.squash * 0.22;
      this.target.pitch += this.squash * 0.4;
    }
    const k = Math.min(1, dt * (s.mode === 'air' ? 16 : 11));
    lerpPose(this.pose, this.pose, this.target, k);
    this.apply();
  }

  private apply() {
    const P = this.pose;
    const hip = new THREE.Vector3(P.hipX, P.hipY, 0);
    this.pelvis.position.copy(hip);
    this.pelvis.rotation.set(0, P.twist * 0.4, 0);
    // Oberkörper: nach vorn (-x) kippen, zur Nose drehen
    this.torso.position.copy(hip).add(new THREE.Vector3(0, 0.06, 0));
    this.torso.rotation.set(P.roll * 0.6, P.twist, P.pitch, 'YXZ');
    this.head.rotation.set(0, -P.twist * 0.6 + 0.4, -P.pitch * 0.5);
    this.torso.updateMatrix();

    // Beine
    const hipF = new THREE.Vector3(0, -0.02, 0.1).applyEuler(this.pelvis.rotation).add(hip);
    const hipB = new THREE.Vector3(0, -0.02, -0.1).applyEuler(this.pelvis.rotation).add(hip);
    const ankF = new THREE.Vector3(-0.02, 0.15, 0.25), ankB = new THREE.Vector3(-0.02, 0.15, -0.25);
    const kneeM = new THREE.Vector3(), end = new THREE.Vector3();
    ik(hipF, ankF, 0.36, 0.36, new THREE.Vector3(-1, 0.1, 0.35), kneeM, end);
    aim(this.thighF, hipF, kneeM);
    aim(this.shinF, kneeM, end);
    this.kneeF.position.copy(kneeM);
    ik(hipB, ankB, 0.36, 0.36, new THREE.Vector3(-1, 0.1, -0.15), kneeM, end);
    aim(this.thighB, hipB, kneeM);
    aim(this.shinB, kneeM, end);
    this.kneeB.position.copy(kneeM);

    // Arme: Schultern hängen am Oberkörper
    const m = this.torso.matrix;
    const shF = new THREE.Vector3(0, 0.44, 0.19).applyMatrix4(m);
    const shB = new THREE.Vector3(0, 0.44, -0.19).applyMatrix4(m);
    const elbow = new THREE.Vector3(), hand = new THREE.Vector3();
    ik(shF, P.handF, 0.27, 0.27, new THREE.Vector3(0.4, -0.6, 0.6), elbow, hand);
    aim(this.upperF, shF, elbow);
    aim(this.foreF, elbow, hand);
    this.gloveF.position.copy(hand);
    ik(shB, P.handB, 0.27, 0.27, new THREE.Vector3(0.4, -0.6, -0.6), elbow, hand);
    aim(this.upperB, shB, elbow);
    aim(this.foreB, elbow, hand);
    this.gloveB.position.copy(hand);
  }
}
