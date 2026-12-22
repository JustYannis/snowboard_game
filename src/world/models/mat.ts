// Gemeinsames Material für alle Modelle der Welt: Farben und Leuchten stecken in den Eckpunkten,
// deshalb braucht die ganze Landschaft nur ein Programm und kaum Materialwechsel.
import * as THREE from 'three';

export const worldU = {
  /** wie stark Fenster und Laternen leuchten (0 = Mittag, 1 = Nacht) */
  uGlow: { value: 0.2 },
  uTime: { value: 0 },
  /** wie wild das Publikum springt */
  uCheer: { value: 1 },
  /** Kamera und Fahrer: was genau dazwischen steht (Bäume, Laternen), schrumpft weg, damit man den Fahrer immer sieht */
  uCam: { value: new THREE.Vector3(0, 0, -1e4) },
  uRid: { value: new THREE.Vector3(0, 0, -1e4) },
};

export function withFx(m: THREE.MeshLambertMaterial, key = 'fx') {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = worldU.uGlow;
    sh.uniforms.uTime = worldU.uTime;
    sh.uniforms.uCheer = worldU.uCheer;
    sh.uniforms.uCam = worldU.uCam;
    sh.uniforms.uRid = worldU.uRid;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 fx;\nvarying float vGlow;\nuniform float uTime, uCheer;\nuniform vec3 uCam, uRid;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vGlow = fx.x;
  if (fx.y > 0.0) {
    #ifdef USE_INSTANCING
      float phs = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.9;
    #else
      float phs = 0.0;
    #endif
    transformed.x += sin(uTime * 3.1 + position.y * 1.4 + position.z * 1.7 + phs) * fx.y;
    transformed.z += sin(uTime * 4.3 + position.y * 2.1 + position.x * 2.3 + phs) * fx.y * 0.6;
  }
  #ifdef USE_INSTANCING
  // Publikum hüpft (fx.y < 0), jeder in seinem Takt
  if (fx.y < 0.0) transformed.y -= abs(sin(uTime * 3.4 + instanceMatrix[3].z * 1.3 + instanceMatrix[3].x * 2.1)) * fx.y * uCheer;
  vec2 io = (modelMatrix * instanceMatrix[3]).xz - uCam.xz, ab = uRid.xz - uCam.xz;
  float it = dot(io, ab) / max(0.01, dot(ab, ab));
  transformed *= 1.0 - (1.0 - smoothstep(2.0, 3.8, length(io - ab * clamp(it, -0.3, 0.9)))) * (1.0 - smoothstep(0.7, 0.95, it));
  #endif`);
    sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n  if (fx.y < -0.1 && fx.y > -0.195) vColor.rgb = color.rgb;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;\nuniform float uGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * (vGlow > 1.9 ? 1.15 : vGlow * uGlow);');
  };
  m.customProgramCacheKey = () => key;
  return m;
}

export const worldMat = withFx(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
