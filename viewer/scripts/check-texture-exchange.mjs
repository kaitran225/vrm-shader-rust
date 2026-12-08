#!/usr/bin/env node
// Round-trips the texture exchange CLI: register a generated PNG, assert the index,
// reject a wrong-size PNG, then clean up after itself.
import { readFileSync, writeFileSync, existsSync, rmSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import sharp from "sharp";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const TEXTURES = join(ROOT, "textures");
const CLI = join(ROOT, "viewer", "scripts", "exchange-texture.mjs");
const INDEX = join(TEXTURES, "exchange", "index.json");
const TEMP = join(tmpdir(), "syltoon-exchange-check");
const VARIANT = "check-roundtrip";

const images = JSON.parse(readFileSync(join(TEXTURES, "images-manifest.json"), "utf8"));
const layer = (images.layers ?? []).find((entry) => entry.role === "baseColor" && /Tops/i.test(entry.material)) ?? (images.layers ?? [])[0];
if (!layer) throw new Error("No baseColor layer in textures/images-manifest.json");
const image = (images.images ?? []).find((entry) => entry.imageIndex === layer.imageIndex);
const embedded = join(TEXTURES, image.file);
const meta = await sharp(embedded).metadata();
const width = meta.width ?? 2048;
const height = meta.height ?? 2048;

mkdirSync(TEMP, { recursive: true });
const goodPng = join(TEMP, "good.png");
const badPng = join(TEMP, "bad.png");
const svg = (w, h) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#e8d8c8"/><rect x="${w / 4}" y="0" width="${w / 8}" height="${h}" fill="#b07a5a"/></svg>`;
await sharp(Buffer.from(svg(width, height))).png().toFile(goodPng);
await sharp(Buffer.from(svg(256, 256))).png().toFile(badPng);

const before = JSON.parse(readFileSync(INDEX, "utf8"));
const dir = join(TEXTURES, "exchange", String(layer.imageIndex));
const png = join(dir, `${VARIANT}.png`);
const thumb = join(dir, `${VARIANT}.thumb.png`);
let failures = 0;
const check = (condition, message) => {
  if (condition) return;
  failures += 1;
  console.error(`FAIL ${message}`);
};

try {
  execFileSync(process.execPath, [CLI, "--material", layer.material, "--in", goodPng, "--variant", VARIANT, "--style", "check style", "--author", "check"], { stdio: "pipe" });
  const after = JSON.parse(readFileSync(INDEX, "utf8"));
  const entry = (after.variants ?? []).find((variant) => variant.id === VARIANT && variant.imageIndex === layer.imageIndex);
  check(Boolean(entry), "index entry written");
  check(Boolean(entry && existsSync(png)), "texture file copied");
  check(Boolean(entry && existsSync(thumb)), "thumbnail written");
  check(Boolean(entry && entry.size[0] === width && entry.size[1] === height), "size recorded");
  check(Boolean(entry && entry.style === "check style"), "free-text style stored");

  let rejected = false;
  try {
    execFileSync(process.execPath, [CLI, "--material", layer.material, "--in", badPng, "--variant", "check-bad", "--style", "bad"], { stdio: "pipe" });
  } catch {
    rejected = true;
  }
  check(rejected, "wrong-size PNG rejected without --force");
} finally {
  for (const path of [png, thumb]) if (existsSync(path)) rmSync(path);
  writeFileSync(INDEX, JSON.stringify(before, null, 2) + "\n");
  rmSync(TEMP, { recursive: true, force: true });
}

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log(`texture exchange OK · ${layer.material} · image #${layer.imageIndex} · ${width}x${height}`);
