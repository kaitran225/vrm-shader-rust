import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { parseGlb } from "./lib/vrm-editor-parser.mjs";
import { bakeSurfaceMapsForImage, triplanarCheckerRgb } from "./lib/gltf-mesh-bake.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const vrmPath = path.join(root, "model/Sylvia.vrm");
const { json: gltfJson, binChunk } = parseGlb(fs.readFileSync(vrmPath));
/** @type {Map<string, ReturnType<typeof bakeSurfaceMapsForImage>>} */
const surfaceCache = new Map();

function getSurfaceMaps(imageIndex, w, h) {
  const key = `${imageIndex}:${w}x${h}`;
  if (!surfaceCache.has(key)) {
    surfaceCache.set(key, bakeSurfaceMapsForImage(gltfJson, binChunk, imageIndex, w, h));
  }
  return surfaceCache.get(key);
}
const texDir = path.join(root, "textures");
const imagesManifestPath = path.join(texDir, "images-manifest.json");
const outManifestPath = path.join(texDir, "swaps-manifest.json");
const swapsRoot = path.join(texDir, "swaps");

const MIN_BYTES = 200;
const ALPHA_CUT = 24;

/** @type {{ id: string, label: string, rgb: (x: number, y: number, w: number, h: number) => [number, number, number] }[]} */
const SWAP_PATTERNS = [
  {
    id: "original",
    label: "VRoid original",
    rgb: () => [0, 0, 0],
  },
  {
    id: "denim",
    label: "Denim weave",
    rgb: (x, y) => {
      const t = (Math.floor(x / 3) ^ Math.floor(y / 3)) & 1;
      const u = ((x + y * 2) % 7) / 7;
      const base = t ? 72 : 98;
      const v = base + Math.floor(u * 28);
      return [v - 6, v, v + 10];
    },
  },
  {
    id: "stripes",
    label: "Candy stripes",
    rgb: (x, y, w) => {
      const band = Math.floor((x / Math.max(8, w / 32)) % 2);
      return band ? [220, 60, 110] : [245, 245, 250];
    },
  },
  {
    id: "checker",
    label: "Checker (fitted)",
    rgb: (x, y) => {
      const c = (Math.floor(x / 18) + Math.floor(y / 18)) % 2;
      return c ? [30, 30, 40] : [240, 230, 210];
    },
  },
  {
    id: "stars",
    label: "Star field",
    rgb: (x, y) => {
      const h = ((x * 374761 + y * 668265) >>> 0) % 997;
      const star = h < 8;
      const bg = 18 + (h % 40);
      return star ? [255, 252, 200] : [bg, bg + 10, bg + 25];
    },
  },
  {
    id: "leopard",
    label: "Spots",
    rgb: (x, y) => {
      const gx = x % 48;
      const gy = y % 48;
      const cx = gx - 24;
      const cy = gy - 24;
      const d = Math.sqrt(cx * cx + cy * cy);
      const spot = d < 10 + ((x * 13 + y * 7) % 5);
      return spot ? [45, 35, 30] : [210, 165, 95];
    },
  },
  {
    id: "knit",
    label: "Knit cable",
    rgb: (x, y) => {
      const wave = Math.sin((x + Math.sin(y / 12) * 8) / 14) * 0.5 + 0.5;
      const v = 90 + Math.floor(wave * 70);
      return [v + 8, v, v - 5];
    },
  },
  {
    id: "hex",
    label: "Honeycomb",
    rgb: (x, y) => {
      const sx = x / 14;
      const sy = y / (14 * 0.866);
      const q = Math.round(sx);
      const r = Math.round(sy - (q & 1 ? 0.5 : 0));
      const dx = sx - q;
      const dy = sy - r - (q & 1 ? 0.5 : 0);
      const edge = Math.abs(dx) + Math.abs(dy) > 0.55;
      return edge ? [200, 140, 40] : [255, 210, 120];
    },
  },
];

if (!fs.existsSync(imagesManifestPath)) {
  console.error("Missing images-manifest.json — run: npm run textures");
  process.exit(1);
}

const imagesManifest = JSON.parse(fs.readFileSync(imagesManifestPath, "utf8"));
const baseColorImageIndices = new Set(
  (imagesManifest.layers ?? []).map((l) => l.imageIndex).filter((i) => i != null)
);

/** @type {Record<string, { label: string, sourceFile: string, options: { id: string, label: string, file: string }[] }>} */
const outImages = {};

let built = 0;
let skipped = 0;

for (const img of imagesManifest.images ?? []) {
  if (!baseColorImageIndices.has(img.imageIndex)) continue;
  if (!img.file || img.bytes < MIN_BYTES) {
    skipped++;
    continue;
  }
  const srcPath = path.join(texDir, img.file.replace(/\//g, path.sep));
  if (!fs.existsSync(srcPath)) continue;

  const { data, info } = await sharp(srcPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const out = Buffer.from(data);

  const dir = path.join(swapsRoot, "by_image", String(img.imageIndex));
  fs.mkdirSync(dir, { recursive: true });

  const surface =
    width <= 2048 ? getSurfaceMaps(img.imageIndex, width, height) : null;

  /** @type {{ id: string, label: string, file: string }[]} */
  const options = [
    {
      id: "original",
      label: "VRoid original",
      file: img.file,
    },
  ];

  for (const pattern of SWAP_PATTERNS) {
    if (pattern.id === "original") continue;

    for (let i = 0; i < width * height; i++) {
      const o = i * channels;
      const a = data[o + 3] ?? 255;
      if (a < ALPHA_CUT) {
        out[o + 3] = 0;
        continue;
      }
      const x = i % width;
      const y = Math.floor(i / width);
      let r;
      let g;
      let b;
      if (pattern.id === "checker" && surface) {
        const fitted = triplanarCheckerRgb(surface.position, surface.normal, width, x, y, 40);
        if (fitted) [r, g, b] = fitted;
        else [r, g, b] = pattern.rgb(x, y, width, height);
      } else {
        [r, g, b] = pattern.rgb(x, y, width, height);
      }
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a;
    }

    const outName = `${pattern.id}.png`;
    const outPath = path.join(dir, outName);
    await sharp(out, { raw: { width, height, channels } }).png({ compressionLevel: 6 }).toFile(outPath);
    const rel = path.relative(texDir, outPath).replace(/\\/g, "/");
    options.push({ id: pattern.id, label: pattern.label, file: rel });
  }

  const label = img.name ? `${img.name} [#${img.imageIndex}]` : `Image ${img.imageIndex}`;
  outImages[String(img.imageIndex)] = { label, sourceFile: img.file, options };
  built++;
  console.log("swaps:", label, "→", options.length, "maps");
}

const swapsManifest = {
  version: 1,
  patternCount: SWAP_PATTERNS.length - 1,
  imageCount: built,
  skippedShaderStubs: skipped,
  patterns: SWAP_PATTERNS.filter((p) => p.id !== "original").map((p) => ({
    id: p.id,
    label: p.label,
  })),
  images: outImages,
};

fs.writeFileSync(outManifestPath, JSON.stringify(swapsManifest, null, 2));
console.log("\nWrote", outManifestPath, `(${built} baseColor images)`);