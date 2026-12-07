import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const buf = fs.readFileSync(path.join(root, "model/Sylvia.vrm"));

const json = (() => {
  if (buf.toString("ascii", 0, 4) !== "glTF") return null;
  const len = buf.readUInt32LE(12);
  return JSON.parse(buf.toString("utf8", 20, 20 + len));
})();

const materials = (json?.materials ?? []).map((m, i) => m.name ?? `mat_${i}`);
const cloth = materials.filter((n) =>
  /CLOTH|Shoes|Tops|Bottoms|Onepiece|Dress|Skirt|Accessory|Wear/i.test(n)
);

const byMesh = [];
for (const mesh of json?.meshes ?? []) {
  const prims = (mesh.primitives ?? []).map((p, i) => {
    const mat = materials[p.material] ?? `?${p.material}`;
    return { i, mat };
  });
  const clothPrims = prims.filter((p) =>
    /CLOTH|Shoes|Tops|Bottoms|Onepiece|Dress|Skirt/i.test(p.mat)
  );
  if (clothPrims.length) {
    byMesh.push({ mesh: mesh.name, clothPrims, total: prims.length });
  }
}

console.log("File size MB:", (buf.length / (1024 * 1024)).toFixed(2));
console.log("Mesh count:", json?.meshes?.length ?? 0);
console.log("Material count:", materials.length);
console.log("\nAll cloth-related materials:");
for (const n of cloth) console.log(" ", n);

console.log("\nBody/cloth primitives by mesh:");
for (const row of byMesh) {
  console.log(`\n${row.mesh} (${row.total} primitives):`);
  for (const p of row.clothPrims) console.log(`  [${p.i}] ${p.mat}`);
}

const tops = cloth.filter((n) => /Tops/i.test(n));
const bottoms = cloth.filter((n) => /Bottoms/i.test(n));
const shoes = cloth.filter((n) => /Shoes/i.test(n));
const onepiece = cloth.filter((n) => /Onepiece|Dress/i.test(n));
console.log("\n--- Slot counts ---");
console.log("Tops:", tops.length, tops);
console.log("Bottoms:", bottoms.length, bottoms);
console.log("Shoes:", shoes.length, shoes);
console.log("Onepiece/Dress:", onepiece.length, onepiece);