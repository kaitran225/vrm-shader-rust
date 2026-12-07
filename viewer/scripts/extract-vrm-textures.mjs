import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { materialBase, parseGlb, safeFileStem } from "./lib/glb-parse.mjs";
import {
  getMaterialsUsingImage,
  listVRMEditorMaterialTextureUi,
  loadAllImages,
} from "./lib/vrm-editor-parser.mjs";
import {
  collectMtoonParams,
  extractMaterialTextures,
  writeEmbeddedImage,
} from "./lib/extract-material-textures.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const vrmPath = path.join(root, "model/Sylvia.vrm");
const outDir = path.join(root, "textures");
const manifestPath = path.join(outDir, "manifest.json");
const paramsPath = path.join(outDir, "material-params.json");
const imagesManifestPath = path.join(outDir, "images-manifest.json");

const buf = fs.readFileSync(vrmPath);
const { json, binChunk } = parseGlb(buf);
const embeddedImages = loadAllImages(json, binChunk);
const materials = json.materials ?? [];

fs.mkdirSync(path.join(outDir, "embedded"), { recursive: true });

/** @type {Map<number, string>} */
const imageCache = new Map();

for (const img of embeddedImages) {
  if (!img.bytes?.length) continue;
  writeEmbeddedImage(embeddedImages, img.imageIndex, outDir, imageCache, `img_${img.imageIndex}`);
}

/** @type {Record<string, object>} */
const manifestMaterials = {};
/** @type {Record<string, object>} */
const materialParams = {};

function categoryOf(base) {
  if (/Tops/i.test(base) && /^N00_001_/i.test(base)) return "innerTop";
  if (/Tops/i.test(base)) return "outerTop";
  if (/Bottoms/i.test(base) && /^N00_001_/i.test(base)) return "innerBottom";
  if (/Bottoms/i.test(base)) return "outerBottom";
  if (/Onepiece/i.test(base)) return "onepiece";
  if (/Shoes/i.test(base)) return "shoes";
  if (/Glasses|Accessory_Glasses/i.test(base)) return "glasses";
  if (/FACE|Face|EYE|Eye/i.test(base)) return "face";
  if (/SKIN/i.test(base) && /Body/i.test(base)) return "body";
  if (/HAIR|Hair/i.test(base)) return "hair";
  return "other";
}

/** @type {Record<string, string[]>} */
const byCategory = {};

for (let mi = 0; mi < materials.length; mi++) {
  const mat = materials[mi];
  const base = materialBase(mat.name);
  const stem = safeFileStem(base);
  const { textureFiles, textureIndices } = extractMaterialTextures(
    json,
    embeddedImages,
    mat,
    mi,
    outDir,
    imageCache,
    stem
  );

  if (!textureFiles.map && Object.keys(textureFiles).length === 0) continue;

  const cat = categoryOf(base);
  if (!byCategory[cat]) byCategory[cat] = [];
  byCategory[cat].push(base);

  manifestMaterials[base] = { ...textureFiles };
  materialParams[base] = {
    category: cat,
    params: collectMtoonParams(mat),
    textureImageIndices: textureIndices,
  };
}

const manifest = {
  version: 4,
  model: "model/Sylvia.vrm",
  extractor: "VRMEditorTools-style (BIN chunk bufferView slice)",
  categories: byCategory,
  materials: manifestMaterials,
};

const layers = listVRMEditorMaterialTextureUi(json);
/** @type {Record<number, { roles: Set<string>, materials: Set<string> }>} */
const imageUsage = {};
for (const layer of layers) {
  if (layer.imageIndex == null) continue;
  if (!imageUsage[layer.imageIndex]) {
    imageUsage[layer.imageIndex] = { roles: new Set(), materials: new Set() };
  }
  imageUsage[layer.imageIndex].roles.add(layer.role);
  imageUsage[layer.imageIndex].materials.add(materialBase(layer.materialName));
}

const layerManifest = layers.map((layer, i) => ({
  id: `${layer.imageIndex}:${layer.role}:${materialBase(layer.materialName)}`,
  material: materialBase(layer.materialName),
  role: layer.role,
  imageIndex: layer.imageIndex,
  imageName: layer.imageName ?? null,
  label: `${materialBase(layer.materialName)} · ${layer.role}${layer.imageName ? ` (${layer.imageName})` : ""}`,
}));

const imagesManifest = {
  version: 3,
  imageCount: embeddedImages.length,
  layerCount: layers.length,
  layers: layerManifest,
  images: embeddedImages.map((img) => {
    const matIdxs = getMaterialsUsingImage(json, img.imageIndex);
    const baseColorMaterials = matIdxs.map((i) => materialBase(json.materials[i].name));
    const usage = imageUsage[img.imageIndex];
    return {
      imageIndex: img.imageIndex,
      name: img.name ?? null,
      mimeType: img.mimeType ?? null,
      bytes: img.bytes.length,
      file: imageCache.get(img.imageIndex) ?? null,
      baseColorMaterials,
      roles: usage ? [...usage.roles].sort() : [],
      materials: usage ? [...usage.materials].sort() : [],
    };
  }),
};

fs.writeFileSync(imagesManifestPath, JSON.stringify(imagesManifest, null, 2));
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
fs.writeFileSync(
  paramsPath,
  JSON.stringify(
    { version: 1, model: "model/Sylvia.vrm", materials: materialParams },
    null,
    2
  )
);

const clothCount = Object.keys(manifestMaterials).filter((k) =>
  /CLOTH|Glasses|Shoes|Tops|Bottoms|Onepiece/i.test(k)
).length;

console.log(
  "Extracted",
  embeddedImages.filter((i) => i.bytes?.length).length,
  "embedded images (VRMEditorTools method),",
  Object.keys(manifestMaterials).length,
  "materials,",
  clothCount,
  "wardrobe-related"
);
console.log("Unique embedded files:", imageCache.size);
console.log("Materials UI texture rows:", layers.length, "(VRMEditor TabMaterials)");
console.log("Images manifest:", imagesManifestPath);
console.log("Manifest:", manifestPath);