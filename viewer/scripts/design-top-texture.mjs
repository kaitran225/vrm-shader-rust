import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const srcPath = path.join(root, "textures/embedded/23__27.png");
const { data, info } = await sharp(srcPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width, height, channels } = info;
const n = width * height;
const INF = 65535;
const dist = new Uint16Array(n);
const opaque = new Uint8Array(n);

for (let i = 0; i < n; i++) {
  const on = (data[i * channels + 3] ?? 0) >= 24;
  opaque[i] = on ? 1 : 0;
  dist[i] = on ? INF : 0;
}

for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!opaque[i]) continue;
    let d = dist[i];
    if (x > 0) d = Math.min(d, dist[i - 1] + 1);
    if (y > 0) d = Math.min(d, dist[i - width] + 1);
    dist[i] = d;
  }
}
for (let y = height - 1; y >= 0; y--) {
  for (let x = width - 1; x >= 0; x--) {
    const i = y * width + x;
    if (!opaque[i]) continue;
    let d = dist[i];
    if (x + 1 < width) d = Math.min(d, dist[i + 1] + 1);
    if (y + 1 < height) d = Math.min(d, dist[i + width] + 1);
    dist[i] = d;
  }
}

const colBottom = new Int32Array(width).fill(-1);
const colSpan = new Int32Array(width);
for (let x = 0; x < width; x++) {
  let top = -1;
  let bot = -1;
  for (let y = 0; y < height; y++) {
    if (!opaque[y * width + x]) continue;
    if (top < 0) top = y;
    bot = y;
  }
  colBottom[x] = bot;
  colSpan[x] = top < 0 ? 0 : bot - top;
}

const out = Buffer.alloc(n * 4);
const ink = [32, 28, 34];
const rib = [214, 196, 176];
const seam = [168, 132, 86];
const cable = [92, 84, 90];

function mix(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = y * width + x;
    const o = i * 4;
    if (!opaque[i]) continue;
    const edge = dist[i];
    const sleeve = x < width * 0.34 || x > width * 0.66;
    const axis = sleeve ? (x < width * 0.5 ? width * 0.17 : width * 0.83) : width * 0.5;
    const along = Math.sin((y + Math.sin(x / 18) * 10) / 22);
    const fromAxis = Math.abs(x - axis);
    let rgb = ink;
    if (sleeve && fromAxis < 26 + along * 10) rgb = cable;
    else if (!sleeve && Math.abs(x - width * 0.5) < 18) rgb = mix(ink, cable, 0.55);
    else {
      const ribLine = (x + y * 2) % 7 < 2;
      rgb = ribLine ? mix(ink, [48, 44, 50], 1) : ink;
    }
    const hem = colBottom[x] >= 0 && colSpan[x] > 180 && colBottom[x] - y < 64 && colBottom[x] - y >= 0;
    if (hem) {
      const band = Math.floor((colBottom[x] - y) / 8) % 2;
      rgb = band ? rib : mix(rib, ink, 0.35);
    }
    if (edge < 22) rgb = mix(rgb, seam, edge < 8 ? 0.15 : 0.85);
    if (edge < 7) rgb = [22, 18, 24];
    out[o] = rgb[0];
    out[o + 1] = rgb[1];
    out[o + 2] = rgb[2];
    out[o + 3] = data[i * channels + 3];
  }
}

const png = await sharp(out, { raw: { width, height, channels: 4 } }).png().toBuffer();
for (const rel of [
  "textures/custom/by_image/23.png",
  "textures/N00_002_01_Tops_01_CLOTH_01_map.png",
]) {
  const dest = path.join(root, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, png);
}

const paramsPath = path.join(root, "textures/material-params.json");
const params = JSON.parse(fs.readFileSync(paramsPath, "utf8"));
params.materials.N00_002_01_Tops_01_CLOTH_01.params.baseColorFactor = [1, 1, 1, 1];
fs.writeFileSync(paramsPath, JSON.stringify(params, null, 2));
console.log("top texture", width, height);
