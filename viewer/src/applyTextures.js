import * as THREE from "three";
import { normalizeMaterialBase } from "./setOutfit.js";
import { formatLoadError } from "./loadError.js";

/**
 * @param {import('three').Object3D} root
 * @param {(mat: import('three').Material) => void} fn
 */
export function forEachModelMaterial(root, fn) {
  root.traverse((obj) => {
    if (!obj.isSkinnedMesh && !obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat) fn(mat);
    }
  });
}

/**
 * @param {import('three').Texture} tex
 */
function configureClothTexture(tex) {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 4;
}

/**
 * @param {{ baseUrl?: string, manifest: import('../../textures/manifest.json') }} config
 */
/** @param {Record<string, unknown>} params */
function applyMtoonParams(mat, params) {
  if (!mat.isMToonMaterial || !params) return;
  const p = params;
  if (p.baseColorFactor && mat.color?.set) {
    const [r, g, b] = /** @type {number[]} */ (p.baseColorFactor);
    mat.color.set(r, g, b);
  }
  if (p.shadeColorFactor && mat.shadeColorFactor?.set) {
    const [r, g, b] = /** @type {number[]} */ (p.shadeColorFactor);
    mat.shadeColorFactor.set(r, g, b);
  }
  if (p.outlineColorFactor && mat.outlineColorFactor?.set) {
    const [r, g, b] = /** @type {number[]} */ (p.outlineColorFactor);
    mat.outlineColorFactor.set(r, g, b);
  }
  if (typeof p.shadingToonyFactor === "number") mat.shadingToonyFactor = p.shadingToonyFactor;
  if (typeof p.shadingShiftFactor === "number") mat.shadingShiftFactor = p.shadingShiftFactor;
  if (typeof p.outlineWidthFactor === "number") mat.outlineWidthFactor = p.outlineWidthFactor;
  if (p.matcapFactor && mat.matcapFactor?.set) {
    const [r, g, b] = /** @type {number[]} */ (p.matcapFactor);
    mat.matcapFactor.set(r, g, b);
  }
}

export function createTextureManager(config) {
  const baseUrl = config.baseUrl ?? "/textures/";
  const loader = new THREE.TextureLoader();
  /** @type {Map<string, THREE.Texture>} */
  const cache = new Map();
  let manifest = config.manifest;
  /** @type {Record<string, { params?: Record<string, unknown> }> | null} */
  let materialParams = config.materialParams ?? null;
  let revision = 0;

  async function loadFile(relativePath) {
    const key = `${revision}:${relativePath}`;
    if (cache.has(key)) return cache.get(key);
    const url = `${String(baseUrl).replace(/\/?$/, "/")}${encodeURI(relativePath)}?v=${revision}`;
    try {
      const tex = await loader.loadAsync(url);
      configureClothTexture(tex);
      cache.set(key, tex);
      return tex;
    } catch (err) {
      throw new Error(`${relativePath}: ${formatLoadError(err)}`);
    }
  }

  /**
   * @param {import('three').Material} mat
   * @param {{ map?: string, shadeMultiply?: string, matcap?: string, rimMultiply?: string, outlineWidthMultiply?: string, emissive?: string, normalMap?: string }} def
   * @param {Record<string, unknown>} [params]
   */
  async function applyDefToMaterial(mat, def, params) {
    if (def.map) {
      const map = await loadFile(def.map);
      mat.map = map;
      if (mat.uniforms?.map) mat.uniforms.map.value = map;
    }
    if (def.shadeMultiply && mat.isMToonMaterial) {
      const shade = await loadFile(def.shadeMultiply);
      mat.shadeMultiplyTexture = shade;
      if (mat.uniforms?.shadeMultiplyTexture) {
        mat.uniforms.shadeMultiplyTexture.value = shade;
      }
    }
    if (def.matcap && mat.isMToonMaterial) {
      const mc = await loadFile(def.matcap);
      mat.matcapTexture = mc;
      if (mat.uniforms?.matcapTexture) mat.uniforms.matcapTexture.value = mc;
    }
    if (def.rimMultiply && mat.isMToonMaterial) {
      const t = await loadFile(def.rimMultiply);
      mat.rimMultiplyTexture = t;
      if (mat.uniforms?.rimMultiplyTexture) mat.uniforms.rimMultiplyTexture.value = t;
    }
    if (def.outlineWidthMultiply && mat.isMToonMaterial) {
      const t = await loadFile(def.outlineWidthMultiply);
      mat.outlineWidthMultiplyTexture = t;
      if (mat.uniforms?.outlineWidthMultiplyTexture) {
        mat.uniforms.outlineWidthMultiplyTexture.value = t;
      }
    }
    if (def.emissive) {
      const t = await loadFile(def.emissive);
      mat.emissiveMap = t;
      if (mat.uniforms?.emissiveMap) mat.uniforms.emissiveMap.value = t;
    }
    if (def.normalMap) {
      const nm = await loadFile(def.normalMap);
      mat.normalMap = nm;
      if (mat.uniforms?.normalMap) mat.uniforms.normalMap.value = nm;
    }
    applyMtoonParams(mat, params);
    if (mat.map && !params?.baseColorFactor && mat.color?.set) {
      mat.color.set(1, 1, 1);
    }
    mat.needsUpdate = true;
  }

  /**
   * Re-apply manifest PNGs to every matching material (including hidden wardrobe pieces).
   * @param {import('three').Object3D} root
   * @param {{ bases?: string[] }} [opts]
   */
  async function applyAll(root, opts = {}) {
    const only = opts.bases ? new Set(opts.bases) : null;
    const jobs = [];
    forEachModelMaterial(root, (mat) => {
      const base = normalizeMaterialBase(mat.name);
      if (only && !only.has(base)) return;
      const def = manifest.materials[base];
      if (!def) return;
      if (mat.name?.includes("(Outline)") && jobs.some((j) => j.base === base)) return;
      const paramEntry = materialParams?.[base];
      jobs.push({ base, mat, def, params: paramEntry?.params });
    });
    const results = await Promise.allSettled(
      jobs.map(({ mat, def, params }) => applyDefToMaterial(mat, def, params))
    );
    /** @type {string[]} */
    const failed = [];
    results.forEach((r, i) => {
      if (r.status === "rejected") {
        failed.push(`${jobs[i].base}: ${formatLoadError(r.reason)}`);
      }
    });
    return { applied: results.filter((r) => r.status === "fulfilled").length, failed };
  }

  function clearCache() {
    for (const tex of cache.values()) tex.dispose();
    cache.clear();
    revision += 1;
  }

  function setManifest(next) {
    manifest = next;
    clearCache();
  }

  function setMaterialParams(next) {
    materialParams = next?.materials ?? next;
  }

  function audit(root) {
    const report = [];
    forEachModelMaterial(root, (mat) => {
      const base = normalizeMaterialBase(mat.name);
      if (!manifest.materials[base]) return;
      if (report.some((r) => r.base === base && !mat.name.includes("Outline"))) return;
      report.push({
        base,
        name: mat.name,
        hasMap: !!mat.map,
        hasShade: !!(mat.isMToonMaterial && mat.shadeMultiplyTexture),
        visible: mat.visible,
        inManifest: true,
      });
    });
    return report;
  }

  return {
    applyAll,
    setManifest,
    audit,
    setMaterialParams,
  };
}
