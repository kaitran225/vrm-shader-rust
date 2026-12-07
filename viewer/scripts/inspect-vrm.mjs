import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const buf = fs.readFileSync(path.join(root, "model/Sylvia.vrm"));

let json = null;
if (buf.toString("ascii", 0, 4) === "glTF") {
  const len = buf.readUInt32LE(12);
  json = JSON.parse(buf.toString("utf8", 20, 20 + len));
}

const meshNames = (json?.meshes ?? []).map((m, i) => m.name ?? `mesh_${i}`);
const matNames = (json?.materials ?? []).map((m, i) => m.name ?? `mat_${i}`);
const nodes = (json?.nodes ?? []).map((n, i) => n.name ?? `node_${i}`);

console.log("Meshes:", meshNames.join(", "));
console.log("Materials:", matNames.join(", "));
console.log("Nodes (sample):", nodes.slice(0, 40).join(", "));

const vrm1 = json?.extensions?.VRMC_vrm;
const vrm0 = json?.extensions?.VRM;
if (vrm1) {
  console.log("VRM version: 1.0");
  console.log("Expressions:", Object.keys(vrm1.expressions?.preset ?? {}), Object.keys(vrm1.expressions?.custom ?? {}));
}
if (vrm0) {
  console.log("VRM version: 0.x");
  console.log("BlendShape groups:", (vrm0.blendShapeMaster?.blendShapeGroups ?? []).map((g) => g.name));
}

const clothMats = matNames.filter((n) => /CLOTH|Shoes|Tops|Bottoms|Accessory/i.test(n));
console.log("Cloth-related materials:", clothMats.join("\n  "));

const texNames = (json?.images ?? []).map((img, i) => {
  const uri = img.uri ?? `(bufferView ${img.bufferView})`;
  return `image_${i}: ${typeof uri === "string" && uri.length > 60 ? uri.slice(0, 60) + "…" : uri}`;
});
console.log("Image count:", texNames.length);
console.log(texNames.filter((t) => /CLOTH|Tops|Bottoms|Shoes/i.test(t)).join("\n") || "(names in buffers)");

for (const mesh of json?.meshes ?? []) {
  const prims = mesh.primitives?.map((p, i) => {
    const m = json.materials?.[p.material]?.name ?? p.material;
    return `${i}:${m}`;
  });
  if (mesh.name?.includes("Body")) console.log(mesh.name, "primitives:", prims?.join(", "));
}