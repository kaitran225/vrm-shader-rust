import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const buf = fs.readFileSync(path.join(root, "model/Sylvia.vrm"));
const len = buf.readUInt32LE(12);
const json = JSON.parse(buf.toString("utf8", 20, 20 + len));

const materials = json.materials ?? [];
const textures = json.textures ?? [];
const images = json.images ?? [];

function texInfo(mat, ...keys) {
  for (const k of keys) {
    const ext = mat.extensions?.VRMC_materials_mtoon;
    const idx =
      mat[k] ??
      ext?.[k] ??
      (k === "map" ? mat.pbrMetallicRoughness?.baseColorTexture?.index : undefined);
    if (idx != null) return textures[idx]?.source;
  }
  return null;
}

const cloth = materials
  .map((m, i) => ({ i, name: m.name ?? `mat_${i}`, m }))
  .filter(({ name }) => /CLOTH|Shoes|Tops|Bottoms|Onepiece|Accessory_Glasses/i.test(name));

console.log("images:", images.length, "textures:", textures.length, "materials:", materials.length);
console.log("\nCloth materials texture indices (image index):");
for (const { i, name, m } of cloth) {
  const base = texInfo(m, "map", "baseColorTexture");
  const shade = m.extensions?.VRMC_materials_mtoon?.shadeMultiplyTexture?.index;
  const shTex = shade != null ? textures[shade]?.source : null;
  console.log(
    `\n${name}`,
    "\n  base/map image:",
    base ?? "MISSING",
    shTex != null ? `shade image: ${shTex}` : ""
  );
}