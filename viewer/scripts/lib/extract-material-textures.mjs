import fs from "node:fs";
import path from "node:path";
import {
  imageExtension,
  textureSourceImageIndex,
  vrm0MainTextureIndex,
} from "./vrm-editor-parser.mjs";
import { safeFileStem } from "./glb-parse.mjs";

/** @typedef {Record<string, string>} TextureFiles */

/**
 * @param {ReturnType<import('./vrm-editor-parser.mjs').loadAllImages>} embeddedImages
 * @param {string} outDir
 * @param {Map<number, string>} imageCache imageIndex -> relative path under outDir
 */
export function writeEmbeddedImage(embeddedImages, imageIndex, outDir, imageCache, fileLabel) {
  if (imageCache.has(imageIndex)) return imageCache.get(imageIndex);
  const entry = embeddedImages[imageIndex];
  if (!entry?.bytes?.length) throw new Error(`images[${imageIndex}] has no embedded bytes`);
  const ext = imageExtension(entry.bytes, entry.mimeType);
  const safeName = (entry.name ?? `img_${imageIndex}`).replace(/[^\w.-]+/g, "_") || `img_${imageIndex}`;
  const rel = `embedded/${String(imageIndex).padStart(2, "0")}_${safeName}.${ext}`;
  const full = path.join(outDir, rel.replace(/\//g, path.sep));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  if (!fs.existsSync(full)) fs.writeFileSync(full, entry.bytes);
  imageCache.set(imageIndex, rel);
  return rel;
}

/**
 * @param {object} mat gltf material
 */
export function collectMtoonParams(mat) {
  const mt = mat.extensions?.VRMC_materials_mtoon ?? {};
  const pbr = mat.pbrMetallicRoughness ?? {};
  /** @type {Record<string, unknown>} */
  const params = {
    baseColorFactor: pbr.baseColorFactor ?? [1, 1, 1, 1],
    shadeColorFactor: mt.shadeColorFactor ?? [1, 1, 1],
    outlineColorFactor: mt.outlineColorFactor,
    outlineWidthMode: mt.outlineWidthMode,
    outlineWidthFactor: mt.outlineWidthFactor,
    shadingShiftFactor: mt.shadingShiftFactor,
    shadingToonyFactor: mt.shadingToonyFactor,
    giEqualizationFactor: mt.giEqualizationFactor,
    matcapFactor: mt.matcapFactor,
    rimLightingMixFactor: mt.rimLightingMixFactor,
    parametricRimColorFactor: mt.parametricRimColorFactor,
    parametricRimFresnelPowerFactor: mt.parametricRimFresnelPowerFactor,
    parametricRimLiftFactor: mt.parametricRimLiftFactor,
  };
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined));
}

/**
 * @param {object} json
 * @param {ReturnType<import('./vrm-editor-parser.mjs').loadAllImages>} embeddedImages
 * @param {object} mat
 * @param {number} materialIndex
 * @param {string} outDir
 * @param {Map<number, string>} imageCache
 * @param {string} materialStem
 */
export function extractMaterialTextures(
  json,
  embeddedImages,
  mat,
  materialIndex,
  outDir,
  imageCache,
  materialStem
) {
  const mtoon = mat.extensions?.VRMC_materials_mtoon;
  const pbr = mat.pbrMetallicRoughness ?? {};
  /** @type {TextureFiles} */
  const textureFiles = {};
  /** @type {Record<string, number>} */
  const textureIndices = {};

  const add = (role, texIndex) => {
    if (texIndex == null || texIndex < 0) return;
    const imgIdx = textureSourceImageIndex(json, texIndex);
    if (imgIdx == null) return;
    textureIndices[role] = imgIdx;
    textureIndices[`${role}Texture`] = texIndex;
    textureFiles[role] = writeEmbeddedImage(
      embeddedImages,
      imgIdx,
      outDir,
      imageCache,
      `${materialStem}_${role}`
    );
  };

  let mapTex = pbr.baseColorTexture?.index;
  if (mapTex == null) {
    mapTex = vrm0MainTextureIndex(json, mat, materialIndex);
  }
  add("map", mapTex);

  const recordIndex = (role, texIndex) => {
    if (texIndex == null || texIndex < 0) return;
    const imgIdx = textureSourceImageIndex(json, texIndex);
    if (imgIdx == null) return;
    textureIndices[role] = imgIdx;
    textureIndices[`${role}Texture`] = texIndex;
  };

  recordIndex("shadeMultiply", mtoon?.shadeMultiplyTexture?.index);
  recordIndex("matcap", mtoon?.matcapTexture?.index);
  recordIndex("rimMultiply", mtoon?.rimMultiplyTexture?.index);
  recordIndex("outlineWidthMultiply", mtoon?.outlineWidthMultiplyTexture?.index);
  recordIndex("emissive", mat.emissiveTexture?.index);

  if (mat.normalTexture?.index != null) {
    recordIndex("normalMap", mat.normalTexture.index);
  }

  /** @type {TextureFiles} */
  const uiTextureFiles = {};
  if (textureFiles.map) uiTextureFiles.map = textureFiles.map;

  if (uiTextureFiles.map) {
    const srcPath = path.join(outDir, uiTextureFiles.map.replace(/\//g, path.sep));
    const bytes = fs.readFileSync(srcPath);
    const mapPerMat = `${materialStem}_map.${imageExtension(bytes)}`;
    const mapFull = path.join(outDir, mapPerMat);
    if (!fs.existsSync(mapFull)) fs.copyFileSync(srcPath, mapFull);
    uiTextureFiles.map = mapPerMat;
  }
  return { textureFiles: uiTextureFiles, textureIndices };
}