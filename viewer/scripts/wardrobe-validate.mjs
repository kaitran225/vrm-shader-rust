import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const wardrobe = JSON.parse(fs.readFileSync(path.join(root, "wardrobe.json"), "utf8"));

const setOutfitUrl = pathToFileURL(
  path.join(root, "viewer/src/setOutfit.js")
).href;
const { normalizeMaterialBase, allWardrobeMaterialBases } = await import(setOutfitUrl);

const buf = fs.readFileSync(path.join(root, "model/Sylvia.vrm"));
const len = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.toString("utf8", 20, 20 + len));
const onModel = new Set(
  (gltf.materials ?? []).map((m) => normalizeMaterialBase(m.name ?? ""))
);

const want = allWardrobeMaterialBases(wardrobe);
const missing = [...want].filter((b) => !onModel.has(b));
const extra = [...onModel].filter(
  (b) =>
    /CLOTH|Shoes|Tops|Bottoms|Onepiece|Accessory_Glasses/i.test(b) &&
    !want.has(b)
);

console.log("Presets:", Object.keys(wardrobe.presets).join(", "));
if (missing.length) {
  console.error("Missing on VRM:", missing);
  process.exitCode = 1;
} else console.log("All wardrobe materials present on VRM.");
if (extra.length) console.log("Cloth on VRM not in wardrobe.json:", extra);