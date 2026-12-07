import { normalizeMaterialBase } from "./setOutfit.js";

const SKIN = new Set(["N00_000_00_Face_00_SKIN", "N00_000_00_Body_00_SKIN"]);

const MARK = "col += rimMix * rim;";

const GLOSS = `
  col += rimMix * rim;
  if (uSkinGloss > 0.5) {
    vec3 n = normalize(normal);
    vec3 v = normalize(viewDir);
    float ndv = saturate(dot(n, v));
    float fres = pow(1.0 - ndv, 3.0);
    vec3 specL = normalize(vec3(0.22, 0.72, 1.0));
    float spec = pow(saturate(dot(n, normalize(specL + v))), 56.0);
    col += vec3(1.0, 0.62, 0.58) * fres * 0.34 + vec3(1.0, 0.94, 0.9) * spec * 0.62;
  }
`;

function isSkin(mat) {
  if (!mat?.isMToonMaterial) return false;
  if (/outline/i.test(mat.name ?? "")) return false;
  return SKIN.has(normalizeMaterialBase(mat.name));
}

function snapshot(mat) {
  const rim = mat.parametricRimColorFactor;
  const matcap = mat.matcapFactor;
  return {
    onBeforeCompile: mat.onBeforeCompile,
    customProgramCacheKey: mat.customProgramCacheKey,
    rim: [rim.r, rim.g, rim.b],
    fresnel: mat.parametricRimFresnelPowerFactor,
    lift: mat.parametricRimLiftFactor,
    matcap: matcap ? [matcap.r, matcap.g, matcap.b] : null,
  };
}

function apply(mat) {
  if (mat.userData.skinGloss) return;
  const saved = snapshot(mat);
  mat.userData.skinGloss = saved;
  mat.parametricRimColorFactor.set(1, 0.45, 0.42);
  mat.parametricRimFresnelPowerFactor = 3.5;
  mat.parametricRimLiftFactor = 0.08;
  if (mat.matcapFactor) mat.matcapFactor.set(1.35, 1.2, 1.15);
  mat.customProgramCacheKey = () => `${saved.customProgramCacheKey.call(mat)}|skinGloss|${mat.name}`;
  mat.onBeforeCompile = (shader, renderer) => {
    saved.onBeforeCompile.call(mat, shader, renderer);
    shader.uniforms.uSkinGloss = { value: 1 };
    shader.fragmentShader = shader.fragmentShader.replace(
      "uniform float parametricRimLiftFactor;",
      "uniform float parametricRimLiftFactor;\nuniform float uSkinGloss;"
    );
    shader.fragmentShader = shader.fragmentShader.replace(MARK, GLOSS);
  };
  mat.needsUpdate = true;
}

function clear(mat) {
  const saved = mat.userData.skinGloss;
  if (!saved) return;
  mat.parametricRimColorFactor.set(saved.rim[0], saved.rim[1], saved.rim[2]);
  mat.parametricRimFresnelPowerFactor = saved.fresnel;
  mat.parametricRimLiftFactor = saved.lift;
  if (saved.matcap && mat.matcapFactor) {
    mat.matcapFactor.set(saved.matcap[0], saved.matcap[1], saved.matcap[2]);
  }
  mat.onBeforeCompile = saved.onBeforeCompile;
  mat.customProgramCacheKey = saved.customProgramCacheKey;
  delete mat.userData.skinGloss;
  mat.needsUpdate = true;
}

export function setSkinGloss(root, enabled) {
  if (!root) return;
  root.traverse((obj) => {
    if (!obj.isMesh && !obj.isSkinnedMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!isSkin(mat)) continue;
      if (enabled) apply(mat);
      else clear(mat);
    }
  });
}
