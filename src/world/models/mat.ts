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
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 fx;\nvarying float vGlow;\nuniform float uTime, uCheer;')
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

/**
 * Material für die gebackenen Landschafts-Blöcke (props.ts), mit gepackten Daten:
 * cg = Farbe (Wurzel) und Leuchten, anw = Fußpunkt des Modells (xyz / 160 m) und Bewegung im Wind.
 */
export const bakeMat = new THREE.MeshLambertMaterial({ flatShading: true });
bakeMat.onBeforeCompile = (sh) => {
  for (const k of ['uGlow', 'uTime', 'uCam', 'uRid'] as const) sh.uniforms[k] = worldU[k];
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 cg, anw;\nvarying float vGlow;\nvarying vec3 vCol;\nuniform float uTime;\nuniform vec3 uCam, uRid;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
  vGlow = cg.a * 2.0;
  vCol = cg.rgb * cg.rgb;
  vec3 foot = anw.xyz * 160.0;
  if (anw.w > 0.0) {
    vec3 rel = position - foot;
    float phs = foot.x * 0.7 + foot.z * 0.9;
    transformed.x += sin(uTime * 3.1 + rel.y * 1.4 + rel.z * 1.7 + phs) * anw.w;
    transformed.z += sin(uTime * 4.3 + rel.y * 2.1 + rel.x * 2.3 + phs) * anw.w * 0.6;
  }
  // was genau zwischen Kamera und Fahrer steht, schrumpft weg
  vec2 io = (modelMatrix * vec4(foot, 1.0)).xz - uCam.xz, ab = uRid.xz - uCam.xz;
  float it = dot(io, ab) / max(0.01, dot(ab, ab));
  transformed = foot + (transformed - foot) * (1.0 - (1.0 - smoothstep(2.0, 3.8, length(io - ab * clamp(it, -0.3, 0.9)))) * (1.0 - smoothstep(0.7, 0.95, it)));`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vGlow;\nvarying vec3 vCol;\nuniform float uGlow;')
    .replace('#include <color_fragment>', 'diffuseColor.rgb *= vCol;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * (vGlow > 1.9 ? 1.15 : vGlow * uGlow);');
};
bakeMat.customProgramCacheKey = () => 'bake';
