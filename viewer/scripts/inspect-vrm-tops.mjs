import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const buf = fs.readFileSync(path.join(root, "model/Sylvia.vrm"));
const jsonChunkLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.toString("utf8", 20, 20 + jsonChunkLen));

const materials = (json.materials ?? []).map((m, i) => ({
  index: i,
  name: m.name ?? `mat_${i}`,
}));

function base(name) {
  return name
    .replace(/\s*\(Instance\)\s*$/i, "")
    .replace(/\s*\(Outline\)\s*$/i, "");
}

const tops = materials.filter((m) => /Tops/i.test(m.name));
const allCloth = materials.filter((m) =>
  /CLOTH|Tops|Bottoms|Onepiece|Shoes|Inner/i.test(m.name)
);

console.log("=== All Tops materials (in materials[] order) ===\n");
for (const m of tops) {
  console.log(`  [${m.index}] ${m.name}`);
  console.log(`       base: ${base(m.name)}`);
}

console.log("\n=== Body mesh primitives (tops / cloth only) ===\n");
for (const mesh of json.meshes ?? []) {
  if (!mesh.name?.includes("Body")) continue;
  (mesh.primitives ?? []).forEach((p, pi) => {
    const matName = materials[p.material]?.name ?? "?";
    if (!/Tops|Bottoms|Onepiece|Shoes|CLOTH/i.test(matName)) return;
    console.log(`  primitive [${pi}] material [${p.material}] ${matName}`);
  });
}

console.log("\n=== VRoid-style catalog codes (N00_XXX) for tops ===\n");
for (const m of tops) {
  const code = base(m.name).match(/N00_(\d{3})/);
  console.log(`  ${code ? code[1] : "?"} → ${base(m.name)}`);
}

console.log("\n=== All cloth-related materials ===\n");
for (const m of allCloth) {
  console.log(`  [${m.index}] ${base(m.name)}`);
}

console.log(
  "\nNote: VRoid UI Top_1…Top_5 are studio slots; export uses N00_XXX codes, not Top_1 labels."
);