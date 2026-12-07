import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  materialBase,
  parseGlb,
  readImageBytes,
} from "./lib/glb-parse.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const vrmPath = path.join(root, "model/Sylvia.vrm");
const texDir = path.join(root, "textures");

const buf = fs.readFileSync(vrmPath);
const { json, binStart } = parseGlb(buf);

function extractImageBytes(imageIndex) {
  const bytes = readImageBytes(buf, binStart, json, imageIndex);
  return { bytes };
}

const materials = json.materials ?? [];
const textures = json.textures ?? [];

console.log("GLB binStart:", binStart, "images:", json.images?.length, "materials:", materials.length);

/** imageIndex -> { embeddedSize, fileOnDisk?, match? } */
const imageReport = [];
for (let i = 0; i < (json.images ?? []).length; i++) {
  const ex = extractImageBytes(i);
  if (ex.external) {
    imageReport.push({ i, external: ex.external });
    continue;
  }
  let decoded = null;
  try {
    decoded = await sharp(ex.bytes).metadata();
  } catch (e) {
    decoded = { error: String(e) };
  }
  imageReport.push({
    i,
    bvPad: ex.padding,
    embeddedLen: ex.bytes.length,
    width: decoded?.width,
    height: decoded?.height,
    error: decoded?.error,
  });
}

console.log("\n=== Image decode check (first failures) ===");
for (const r of imageReport.filter((x) => x.error).slice(0, 5)) {
  console.log(" image", r.i, r.error);
}
const ok = imageReport.filter((x) => x.width).length;
console.log(`Decoded ${ok}/${imageReport.length} images from BIN`);

console.log("\n=== Cloth materials → texture → embedded vs disk ===\n");
for (let mi = 0; mi < materials.length; mi++) {
  const name = materials[mi].name ?? "";
  if (!/CLOTH|Tops|Bottoms|Onepiece|Shoes|Accessory_Glasses/i.test(name)) continue;
  const base = materialBase(name);
  const mapTex = materials[mi].pbrMetallicRoughness?.baseColorTexture?.index;
  const imgIdx = mapTex != null ? textures[mapTex]?.source : null;
  const ex = imgIdx != null ? extractImageBytes(imgIdx) : null;
  const manifestPath = path.join(texDir, `${base.replace(/[^\w.-]+/g, "_")}_map.png`);
  const altManifest = fs.existsSync(manifestPath);
  let diskMeta = null;
  if (fs.existsSync(manifestPath)) {
    try {
      diskMeta = await sharp(manifestPath).metadata();
    } catch (e) {
      diskMeta = { error: String(e) };
    }
  }
  const embW = imgIdx != null ? imageReport[imgIdx]?.width : null;
  const match =
    diskMeta?.width && embW && diskMeta.width === embW && diskMeta.height === imageReport[imgIdx]?.height;
  console.log(base);
  console.log("  map tex", mapTex, "image", imgIdx, "embedded", embW ? `${embW}x${imageReport[imgIdx]?.height}` : "?");
  console.log("  disk", altManifest ? `${diskMeta?.width}x${diskMeta?.height}` : "MISSING", match ? "OK" : "MISMATCH/MISSING");
}