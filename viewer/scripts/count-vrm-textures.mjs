import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseGlb } from "./lib/vrm-editor-parser.mjs";
import { loadAllImages, textureSourceImageIndex } from "./lib/vrm-editor-parser.mjs";
import { materialBase } from "./lib/glb-parse.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const buf = fs.readFileSync(path.join(root, "model/Sylvia.vrm"));
const { json, binChunk } = parseGlb(buf);
const embedded = loadAllImages(json, binChunk);

console.log("images (VRMEditor Images tab):", json.images?.length);
console.log("textures:", json.textures?.length);
console.log("materials:", json.materials?.length);

/** @type {Array<{ material: string, role: string, textureIndex: number, imageIndex: number, imageName?: string }>} */
const layers = [];

const add = (matName, role, texIdx) => {
  if (texIdx == null || texIdx < 0) return;
  const imgIdx = textureSourceImageIndex(json, texIdx);
  const img = imgIdx != null ? json.images[imgIdx] : null;
  layers.push({
    material: materialBase(matName),
    role,
    textureIndex: texIdx,
    imageIndex: imgIdx,
    imageName: img?.name,
  });
};

for (let mi = 0; mi < (json.materials ?? []).length; mi++) {
  const mat = json.materials[mi];
  const name = mat.name ?? `mat_${mi}`;
  const pbr = mat.pbrMetallicRoughness ?? {};
  const mtoon = mat.extensions?.VRMC_materials_mtoon;
  add(name, "baseColor", pbr.baseColorTexture?.index);
  add(name, "normal", mat.normalTexture?.index);
  add(name, "emissive", mat.emissiveTexture?.index);
  if (mtoon) {
    add(name, "shadeMultiply", mtoon.shadeMultiplyTexture?.index);
    add(name, "matcap", mtoon.matcapTexture?.index);
    add(name, "rimMultiply", mtoon.rimMultiplyTexture?.index);
    add(name, "outlineWidthMultiply", mtoon.outlineWidthMultiplyTexture?.index);
    add(name, "shadingShift", mtoon.shadingShiftTexture?.index);
    add(name, "uvAnimationMask", mtoon.uvAnimationMaskTexture?.index);
  }
}

console.log("\nMaterial texture slots (layers):", layers.length);
const byMat = new Map();
for (const l of layers) {
  const k = l.material;
  if (!byMat.has(k)) byMat.set(k, []);
  byMat.get(k).push(l.role);
}
console.log("Materials with at least one texture:", byMat.size);
console.log("\nSample layers:");
for (const l of layers.slice(0, 15)) {
  console.log(`  ${l.material} · ${l.role} → tex ${l.textureIndex} → img ${l.imageIndex} (${l.imageName})`);
}

console.log("\nEmbedded image list (like VRMEditor):");
embedded.forEach((e) => {
  console.log(`  [${e.imageIndex}] ${e.name ?? "(no name)"} ${e.bytes.length} bytes`);
});