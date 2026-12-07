import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { materialBase, parseGlb } from "./lib/glb-parse.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const buf = fs.readFileSync(path.join(root, "model/Sylvia.vrm"));
const { json } = parseGlb(buf);
const textures = json.textures ?? [];

for (let i = 0; i < (json.materials ?? []).length; i++) {
  const m = json.materials[i];
  const mt = m.extensions?.VRMC_materials_mtoon;
  if (!mt) continue;
  const base = materialBase(m.name);
  const keys = Object.keys(mt).filter((k) => k.includes("Texture") || k.includes("Factor") || k.includes("Color"));
  console.log("\n", base);
  for (const k of keys.sort()) {
    const v = mt[k];
    if (v && typeof v === "object" && "index" in v) {
      console.log(" ", k, "tex", v.index, "→ img", textures[v.index]?.source);
    } else {
      console.log(" ", k, JSON.stringify(v));
    }
  }
  const pbr = m.pbrMetallicRoughness ?? {};
  console.log("  pbr baseColorFactor", JSON.stringify(pbr.baseColorFactor));
  console.log("  pbr baseColorTexture", pbr.baseColorTexture?.index);
}