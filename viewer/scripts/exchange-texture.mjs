#!/usr/bin/env node
// Register a generated garment texture as an exchange variant.
//
//   node scripts/exchange-texture.mjs --material N00_002_01_Tops_01_CLOTH_01 \
//     --in out/dress.png --variant ivory-lace-dress --style "evening dress" \
//     --prompt "ivory lace, tiered hem" --author codex
//
// Writes textures/exchange/<imageIndex>/<variant>.png (+ .thumb.png) and appends
// an entry to textures/exchange/index.json. Run with --list to see targets.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const TEXTURES = join(ROOT, "textures");
const EXCHANGE = join(TEXTURES, "exchange");
const INDEX = join(EXCHANGE, "index.json");
const THUMB_SIZE = 128;

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1] ?? fallback;
}
const flag = (name) => process.argv.includes(`--${name}`);

const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback);
const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function load() {
  return {
    images: readJson(join(TEXTURES, "images-manifest.json"), { images: [], layers: [] }),
    index: readJson(INDEX, { version: 1, variants: [] }),
  };
}

function baseColorLayers(images) {
  return (images.layers ?? []).filter((layer) => layer.role === "baseColor");
}

function resolveTarget(layers, query) {
  if (!query) return null;
  const lower = query.toLowerCase();
  const exact = layers.find((layer) => layer.material.toLowerCase() === lower);
  if (exact) return exact;
  const partial = layers.filter((layer) => layer.material.toLowerCase().includes(lower));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    throw new Error(`"${query}" matches ${partial.length} materials:\n  ${partial.map((l) => l.material).join("\n  ")}`);
  }
  throw new Error(`No baseColor layer matches "${query}". Try --list.`);
}

async function embeddedSize(images, imageIndex) {
  const image = (images.images ?? []).find((entry) => entry.imageIndex === imageIndex);
  if (!image?.file) return null;
  const path = join(TEXTURES, image.file);
  if (!existsSync(path)) return null;
  const meta = await sharp(path).metadata();
  return { width: meta.width, height: meta.height, file: image.file };
}

function list() {
  const { images, index } = load();
  const layers = baseColorLayers(images);
  if (!layers.length) {
    console.log("No baseColor layers in textures/images-manifest.json. Run npm run textures first.");
    return;
  }
  const byIndex = new Map();
  for (const layer of layers) {
    if (!byIndex.has(layer.imageIndex)) byIndex.set(layer.imageIndex, []);
    byIndex.get(layer.imageIndex).push(layer.material);
  }
  for (const [imageIndex, materials] of [...byIndex].sort((a, b) => a[0] - b[0])) {
    const variants = (index.variants ?? []).filter((variant) => variant.imageIndex === imageIndex);
    console.log(`#${imageIndex}  ${materials.join(", ")}${variants.length ? `  [${variants.length} variant(s)]` : ""}`);
  }
}

async function register() {
  const material = arg("material");
  const input = arg("in");
  const variant = arg("variant");
  if (!material || !input || !variant) {
    console.error("Usage: node scripts/exchange-texture.mjs --material <name> --in <png> --variant <id> [--style \"free text\"] [--prompt ...] [--author ...] [--force] [--list]");
    process.exit(1);
  }
  if (!existsSync(input)) {
    console.error(`Input not found: ${input}`);
    process.exit(1);
  }

  const { images, index } = load();
  const layer = resolveTarget(baseColorLayers(images), material);
  const expected = await embeddedSize(images, layer.imageIndex);
  const meta = await sharp(input).metadata();

  if (!["png", "webp"].includes(meta.format)) {
    console.error(`Expected PNG or WebP, got ${meta.format}.`);
    process.exit(1);
  }
  if (expected && (meta.width !== expected.width || meta.height !== expected.height)) {
    const message = `Size ${meta.width}x${meta.height} does not match embedded ${expected.width}x${expected.height}.`;
    if (!flag("force")) {
      console.error(`${message} Pass --force to accept it anyway.`);
      process.exit(1);
    }
    console.warn(`Warning: ${message}`);
  }

  const id = slug(variant) || `variant-${Date.now()}`;
  const dir = join(EXCHANGE, String(layer.imageIndex));
  mkdirSync(dir, { recursive: true });
  const file = `${id}.png`;
  const target = join(dir, file);
  const thumb = `${id}.thumb.png`;

  copyFileSync(input, target);
  await sharp(input).resize(THUMB_SIZE, THUMB_SIZE, { fit: "inside" }).png().toFile(join(dir, thumb));

  const entry = {
    id,
    imageIndex: layer.imageIndex,
    materials: [...new Set([...(layer.material ? [layer.material] : []), ...(index.variants ?? []).filter((v) => v.imageIndex === layer.imageIndex).flatMap((v) => v.materials ?? [])])],
    label: arg("label", id.replace(/-/g, " ")),
    style: arg("style", "unspecified"),
    file: `${layer.imageIndex}/${file}`,
    thumb: `${layer.imageIndex}/${thumb}`,
    size: [meta.width, meta.height],
    author: arg("author", "unknown"),
    prompt: arg("prompt", ""),
    notes: arg("notes", ""),
    created: new Date().toISOString().slice(0, 10),
  };

  index.version = index.version ?? 1;
  index.variants = (index.variants ?? []).filter((v) => v.id !== id || v.imageIndex !== layer.imageIndex);
  index.variants.push(entry);

  const temp = `${INDEX}.tmp`;
  writeFileSync(temp, JSON.stringify(index, null, 2) + "\n");
  renameSync(temp, INDEX);

  const affected = (images.images ?? []).find((img) => img.imageIndex === layer.imageIndex)?.baseColorMaterials ?? [layer.material];
  console.log(`Registered ${id} → textures/exchange/${entry.file}`);
  console.log(`  image #${layer.imageIndex}, ${meta.width}x${meta.height}, style "${entry.style}"`);
  console.log(`  affects: ${affected.join(", ")}`);
  console.log(`  open the app and pick it in the Texture list.`);
}

if (flag("list")) {
  list();
} else {
  register().catch((error) => {
    console.error(String(error?.message ?? error));
    process.exit(1);
  });
}
