import * as THREE from "three";
import { MToonMaterialLoaderPlugin } from "@pixiv/three-vrm";

const HAIR_NAME = /hair/i;
const OUTLINE_CLONE = /\(outline\)/i;
const HAIR_BACK = /hairback/i;

export const hairOutlineDefaults = {
  enabled: true,
  widthPx: 2.5,
  referenceHeight: 1080,
  frontScale: 0.6,
  color: [0.45, 0.35, 0.4],
  lightingMix: 0,
};

function isSurfaceHair(name) {
  if (!name || OUTLINE_CLONE.test(name)) return false;
  return HAIR_NAME.test(name);
}

class HairOutlineMaterialPlugin extends MToonMaterialLoaderPlugin {
  constructor(parser, options = {}) {
    super(parser);
    this.options = { ...hairOutlineDefaults, ...options };
  }

  async extendMaterialParams(materialIndex, materialParams) {
    const def = this.parser?.json?.materials?.[materialIndex];
    const name = def?.name ?? materialParams?.name ?? "";
    const result = await super.extendMaterialParams(materialIndex, materialParams);
    const opts = this.options;
    if (!opts.enabled || !materialParams || !isSurfaceHair(name)) return result;

    const scale = HAIR_BACK.test(name) ? 1 : opts.frontScale;
    const [r, g, b] = opts.color;

    materialParams.outlineWidthMode = "screenCoordinates";
    materialParams.outlineWidthFactor = (2 * opts.widthPx * scale) / opts.referenceHeight;
    materialParams.outlineLightingMixFactor = opts.lightingMix;
    materialParams.outlineColorFactor = new THREE.Color(r, g, b);
    return result;
  }
}

export function createHairOutlinePlugin(parser, options) {
  return new HairOutlineMaterialPlugin(parser, options);
}

export function setHairOutline(vrm, options = {}) {
  const opts = { ...hairOutlineDefaults, ...options };
  const factor = (2 * opts.widthPx) / opts.referenceHeight;
  const [r, g, b] = opts.color;
  let touched = 0;

  vrm.scene.traverse((obj) => {
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of materials) {
      if (!mat?.isMToonMaterial || !isSurfaceHair(mat.name)) continue;
      const scale = HAIR_BACK.test(mat.name) ? 1 : opts.frontScale;
      mat.outlineWidthMode = opts.enabled ? "screenCoordinates" : "none";
      mat.outlineWidthFactor = opts.enabled ? factor * scale : 0;
      mat.outlineLightingMixFactor = opts.lightingMix;
      mat.outlineColorFactor.set(r, g, b);
      touched += 1;
    }
  });

  return touched;
}
