import { Color, Vector3, Vector4 } from "three";
import { SYL_COL, SYL_EMISSION, SYL_FUNCS, SYL_MATCAP, SYL_RIM, SYL_UNIFORMS } from "./syltoon.glsl.js";

const COL_LINE = "vec3 col = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;";
const RIM_LINE = "vec3 rim = parametricRimColorFactor * pow( saturate( 1.0 - dot( viewDir, normal ) + parametricRimLiftFactor ), parametricRimFresnelPowerFactor );";
const MATCAP_LINE = "rim += matcapFactor * matcap;";
const EMISSION_LINE = "col += totalEmissiveRadiance;";

function buildUniforms(mat, options) {
  const face = options.faceSdfMap ?? mat.userData?.sylFaceSdfMap ?? null;
  const glitter = options.glitter === true || mat.userData?.sylGlitter === true;
  const uniforms = {
    sylFormShadowEnabled: { value: 1 },
    sylFormShadowColor: { value: new Vector3(1, 1, 1) },
    sylFormShadowBrightness: { value: 0.8 },
    sylFormShadowBlendOpacity: { value: 1 },
    sylFormShadowMidPoint: { value: 0 },
    sylFormShadowSoftness: { value: 0.3 },
    sylFormShadowFrontLightShift: { value: 0.5 },
    sylFormShadowBackLightShift: { value: 0.5 },
    sylFormShadow2ndEnabled: { value: 0 },
    sylFormShadow2ndColor: { value: new Vector3(1, 1, 1) },
    sylFormShadow2ndBrightness: { value: 0.6 },
    sylFormShadow2ndMidPoint: { value: -0.6 },
    sylFormShadow2ndSoftness: { value: 0.8 },
    sylShadowBorderEnabled: { value: 1 },
    sylShadowBorderColor: { value: new Vector3(1, 0.53, 0.31) },
    sylShadowBorderWidth: { value: 0.5 },
    sylShadowBorderBlur: { value: 0.5 },
    sylShadowBorderStrength: { value: 0.3 },
    sylShadowBorderOpacity: { value: 1 },
    sylShadowBorderBaseMix: { value: 0.5 },
    sylIndirectStrength: { value: 1 },
    sylAdditionalLightIntensity: { value: 1 },
    sylLitBrightness: { value: 1 },
    sylBaseHsvg: { value: new Vector4(0, 1, 1, 1) },
    sylBaseHsvgEnabled: { value: 0 },
    sylEdgeRimEnabled: { value: 1 },
    sylEdgeRimColor: { value: new Color(2, 2, 2) },
    sylEdgeRimStrength: { value: 2 },
    sylEdgeRimBorder: { value: 0.5 },
    sylEdgeRimSoftness: { value: 0.3 },
    sylEdgeRimBlendOpacity: { value: 1 },
    sylEdgeRimViewStrength: { value: 0 },
    sylEdgeRimShadowVisibility: { value: 0.5 },
    sylEdgeRimBaseColorInfluence: { value: 0.5 },
    sylEdgeRimSceneLightInfluence: { value: 1 },
    sylToonSpecularColor: { value: new Color(1, 1, 1) },
    sylToonSpecularStrength: { value: 0 },
    sylToonSpecularSmoothness: { value: 0.5 },
    sylToonSpecularThreshold: { value: 0.5 },
    sylToonSpecularSoftness: { value: 0.05 },
    sylMatcapStrength: { value: 1 },
    sylEmissionIntensity: { value: 1 },
    sylDepthAvailability: { value: 0 },
  };
  if (face) {
    Object.assign(uniforms, {
      sylFaceSdfMap: { value: face },
      sylFaceSdfThresholdOffset: { value: 0 },
      sylFaceSdfSoftness: { value: 0.05 },
      sylFaceSdfShadowAmount: { value: 1 },
      sylFaceSdfHorizontalStrength: { value: 1 },
      sylFaceSdfVerticalStrength: { value: 1 },
      sylFaceSdfAuthoring: { value: 1 },
      sylFaceSdfMode: { value: 1 },
    });
  }
  if (glitter) {
    Object.assign(uniforms, {
      sylGlitterColor: { value: new Color(1, 1, 1) },
      sylGlitterStrength: { value: 0 },
      sylGlitterDensity: { value: 48 },
      sylGlitterSize: { value: 0.08 },
      sylGlitterSpeed: { value: 0 },
      sylGlitterTime: { value: 0 },
    });
  }
  return { uniforms, face: Boolean(face), glitter };
}

/**
 * Patch an MToon material with the SylToon forward pass.
 * Lighting defaults are MingToon BRP's authored defaults. Maps still come from the VRM.
 * @param {import("three").Material} mtoonMaterial
 * @param {{ faceSdfMap?: import("three").Texture, glitter?: boolean, outlineWidth?: number }} [options]
 */
export function createSylToonMaterial(mtoonMaterial, options = {}) {
  if (!mtoonMaterial?.isMToonMaterial || mtoonMaterial.userData?.sylToon) return mtoonMaterial;

  const saved = {
    onBeforeCompile: mtoonMaterial.onBeforeCompile,
    customProgramCacheKey: mtoonMaterial.customProgramCacheKey,
    onBeforeRender: mtoonMaterial.onBeforeRender,
  };
  const { uniforms, face, glitter } = buildUniforms(mtoonMaterial, options);
  const defines = [
    face ? "#define SYL_FACE_SDF 1" : "",
    glitter ? "#define SYL_GLITTER 1" : "",
  ].filter(Boolean).join("\n");

  mtoonMaterial.userData.sylToon = { uniforms, defines };
  mtoonMaterial.customProgramCacheKey = () => `${saved.customProgramCacheKey.call(mtoonMaterial)}|syltoon3|${defines}`;
  mtoonMaterial.onBeforeCompile = (shader, renderer) => {
    saved.onBeforeCompile.call(mtoonMaterial, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    if (defines) shader.fragmentShader = `${defines}\n${shader.fragmentShader}`;
    shader.fragmentShader = shader.fragmentShader
      .replace("uniform float shadingToonyFactor;", `uniform float shadingToonyFactor;\n${SYL_UNIFORMS}`)
      .replace("void main() {", `${SYL_FUNCS}\nvoid main() {`)
      .replace(COL_LINE, SYL_COL)
      .replace(RIM_LINE, SYL_RIM)
      .replace(MATCAP_LINE, SYL_MATCAP)
      .replace(EMISSION_LINE, SYL_EMISSION);
  };

  if (glitter) {
    mtoonMaterial.onBeforeRender = (renderer, scene, camera, geometry, object, group) => {
      saved.onBeforeRender?.call(mtoonMaterial, renderer, scene, camera, geometry, object, group);
      uniforms.sylGlitterTime.value = performance.now() * 0.001;
    };
  }

  if (typeof options.outlineWidth === "number" && options.outlineWidth >= 0 && mtoonMaterial.outlineWidthMode && mtoonMaterial.outlineWidthMode !== "none") {
    mtoonMaterial.outlineWidthFactor = options.outlineWidth;
  }

  mtoonMaterial.needsUpdate = true;
  return mtoonMaterial;
}

export function applySylToon(root, options) {
  root.traverse((obj) => {
    const list = obj.material == null ? [] : [].concat(obj.material);
    for (const mat of list) createSylToonMaterial(mat, options);
  });
}
