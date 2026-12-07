import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const buf = fs.readFileSync(path.join(root, "model/Sylvia.vrm"));
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.toString("utf8", 20, 20 + jsonLen));
const textures = json.textures ?? [];

for (let i = 0; i < (json.materials ?? []).length; i++) {
  const m = json.materials[i];
  const name = m.name ?? "";
  if (!/CLOTH|Tops|Bottoms|Onepiece|Shoes|Glasses/i.test(name)) continue;
  const mtoon = m.extensions?.VRMC_materials_mtoon ?? m.extensions?.KHR_materials_unlit;
  const pbr = m.pbrMetallicRoughness ?? {};
  console.log("\n", name);
  console.log("  baseColorTexture tex:", pbr.baseColorTexture?.index, "→ image", textures[pbr.baseColorTexture?.index]?.source);
  const mt = m.extensions?.VRMC_materials_mtoon;
  if (mt) {
    console.log("  shadeMultiply tex:", mt.shadeMultiplyTexture?.index, "→ image", textures[mt.shadeMultiplyTexture?.index]?.source);
    console.log("  matcap tex:", mt.matcapTexture?.index);
  }
}