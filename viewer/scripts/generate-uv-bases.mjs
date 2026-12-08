import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { parseGlb } from "./lib/vrm-editor-parser.mjs";
import { bakeUvBendMap } from "./lib/gltf-mesh-bake.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const texDir = path.join(root, "textures");
const imagesManifestPath = path.join(texDir, "images-manifest.json");
const outManifestPath = path.join(texDir, "uv-bases-manifest.json");
const uvRoot = path.join(texDir, "uv-bases");

const MIN_BYTES = 200;
const ALPHA_CUT = 24;

/**
 * @param {Buffer} data
 * @param {number} channels
 * @param {number} w
 * @param {number} x
 * @param {number} y
 */
function islandPixel(data, channels, w, x, y) {
  if (x < 0 || y < 0) return false;
  const i = (y * w + x) * channels;
  return (data[i + 3] ?? 255) >= ALPHA_CUT;
}

/**
 * @param {Buffer} data
 * @param {number} channels
 * @param {number} w
 * @param {number} h
 * @param {number} x
 * @param {number} y
 */
function isEdge(data, channels, w, h, x, y) {
  if (!islandPixel(data, channels, w, x, y)) return false;
  return (
    !islandPixel(data, channels, w, x - 1, y) ||
    !islandPixel(data, channels, w, x + 1, y) ||
    !islandPixel(data, channels, w, x, y - 1) ||
    !islandPixel(data, channels, w, x, y + 1)
  );
}

/**
 * @param {Buffer} data
 * @param {number} channels
 * @param {number} width
 * @param {number} height
 * @param {'template' | 'mask' | 'paint'} mode
 */
function buildUvBase(data, channels, width, height, mode) {
  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      const o = i;
      const on = islandPixel(data, channels, width, x, y);

      if (mode === "mask") {
        if (!on) {
          out[o + 3] = 0;
          continue;
        }
        out[o] = 255;
        out[o + 1] = 255;
        out[o + 2] = 255;
        out[o + 3] = 255;
        continue;
      }

      if (mode === "paint") {
        if (!on) {
          out[o + 3] = 0;
          continue;
        }
        out[o] = 245;
        out[o + 1] = 245;
        out[o + 2] = 248;
        out[o + 3] = 255;
        continue;
      }

      const checker = (Math.floor(x / 16) + Math.floor(y / 16)) % 2 === 0;
      if (!on) {
        const c = checker ? 36 : 52;
        out[o] = c;
        out[o + 1] = c;
        out[o + 2] = c + 4;
        out[o + 3] = 255;
      } else if (isEdge(data, channels, width, height, x, y)) {
        out[o] = 0;
        out[o + 1] = 220;
        out[o + 2] = 100;
        out[o + 3] = 255;
      } else {
        out[o] = 190;
        out[o + 1] = 190;
        out[o + 2] = 198;
        out[o + 3] = 255;
      }
    }
  }
  return out;
}

if (!fs.existsSync(imagesManifestPath)) {
  console.error("Missing images-manifest.json — run: npm run textures");
  process.exit(1);
}

const imagesManifest = JSON.parse(fs.readFileSync(imagesManifestPath, "utf8"));
const { json: gltfJson, binChunk } = parseGlb(fs.readFileSync(path.join(root, "model/Sylvia.vrm")));

/** @type {Record<string, string[]>} */
const materialsByImage = {};
for (const layer of imagesManifest.layers ?? []) {
  if (layer.role !== "baseColor" || layer.imageIndex == null) continue;
  const key = String(layer.imageIndex);
  if (!materialsByImage[key]) materialsByImage[key] = [];
  materialsByImage[key].push(layer.material);
}

/** @type {Record<string, object>} */
const outImages = {};
/** @type {Record<string, object>} */
const byMaterial = {};

let built = 0;

for (const img of imagesManifest.images ?? []) {
  const key = String(img.imageIndex);
  if (!materialsByImage[key]) continue;
  if (!img.file || img.bytes < MIN_BYTES) continue;

  const srcPath = path.join(texDir, img.file.replace(/\//g, path.sep));
  if (!fs.existsSync(srcPath)) continue;

  const { data, info } = await sharp(srcPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;

  const dir = path.join(uvRoot, "by_image", key);
  fs.mkdirSync(dir, { recursive: true });

  /** @type {Record<string, string>} */
  const files = {};

  for (const mode of ["template", "mask", "paint"]) {
    const pixels = buildUvBase(data, channels, width, height, mode);
    const name = mode === "paint" ? "paint-base.png" : `${mode}.png`;
    const outPath = path.join(dir, name);
    await sharp(pixels, { raw: { width, height, channels: 4 } })
      .png({ compressionLevel: 6 })
      .toFile(outPath);
    files[mode === "paint" ? "paintBase" : mode] = path.relative(texDir, outPath).replace(/\\/g, "/");
  }

  const bend = bakeUvBendMap(gltfJson, binChunk, img.imageIndex, width, height);
  for (let i = 0; i < width * height; i++) {
    if ((data[i * channels + 3] ?? 255) < ALPHA_CUT) bend[i * 4 + 3] = 0;
  }
  const bendPath = path.join(dir, "bend.png");
  await sharp(bend, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 6 }).toFile(bendPath);
  files.bend = path.relative(texDir, bendPath).replace(/\\/g, "/");

  const entry = {
    imageIndex: img.imageIndex,
    imageName: img.name ?? null,
    width,
    height,
    sourceFile: img.file,
    materials: materialsByImage[key],
    ...files,
  };
  outImages[key] = entry;
  for (const mat of materialsByImage[key]) {
    byMaterial[mat] = entry;
  }
  built++;
  console.log("uv-base:", img.name ?? key, `${width}×${height}`);
}

const manifest = {
  version: 1,
  imageCount: built,
  images: outImages,
  byMaterial,
};

fs.writeFileSync(outManifestPath, JSON.stringify(manifest, null, 2));
console.log("\nWrote", outManifestPath, `(${built} maps)`);