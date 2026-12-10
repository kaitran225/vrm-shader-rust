import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("../node_modules/sharp");

const ROOT = path.resolve(import.meta.dirname, "../..");
const VRM_PATH = path.join(ROOT, "model/Sylvia.vrm");
const WARDROBE = JSON.parse(fs.readFileSync(path.join(ROOT, "wardrobe.json"), "utf8"));
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "textures/manifest.json"), "utf8"));

const presetId = process.argv[2] || "street_varsity";
const preset = WARDROBE.presets[presetId];
if (!preset) {
  throw new Error(`Unknown preset "${presetId}". Available: ${Object.keys(WARDROBE.presets).join(", ")}`);
}

const activeMaterials = new Set(["N00_000_00_Body_00_SKIN"]);
for (const [slotKey, slotDef] of Object.entries(WARDROBE.slots)) {
  const itemKey = preset[slotKey];
  if (!itemKey) continue;
  const item = slotDef.items[itemKey];
  if (!item) continue;
  for (const m of item.materials) activeMaterials.add(m);
}

const vrmBuf = fs.readFileSync(VRM_PATH);
const jsonLen = vrmBuf.readUInt32LE(12);
const gltf = JSON.parse(vrmBuf.subarray(20, 20 + jsonLen).toString("utf8"));
const bin = vrmBuf.subarray(20 + jsonLen + 8);

function readAccessor(idx) {
  const acc = gltf.accessors[idx];
  const bv = gltf.bufferViews[acc.bufferView];
  const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const compSizes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const numComps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[acc.type];
  const cs = compSizes[acc.componentType];
  const stride = bv.byteStride || cs * numComps;
  const out = new Float32Array(acc.count * numComps);
  for (let i = 0; i < acc.count; i++) {
    const off = byteOffset + i * stride;
    for (let c = 0; c < numComps; c++) {
      if (acc.componentType === 5126) out[i * numComps + c] = bin.readFloatLE(off + c * 4);
      else if (acc.componentType === 5123) out[i * numComps + c] = bin.readUInt16LE(off + c * 2);
      else if (acc.componentType === 5125) out[i * numComps + c] = bin.readUInt32LE(off + c * 4);
    }
  }
  return out;
}

const textures = {};
for (const mat of activeMaterials) {
  const rel = MANIFEST.materials[mat]?.map;
  if (!rel) continue;
  const full = path.join(ROOT, "textures", rel);
  if (!fs.existsSync(full)) continue;
  const { data, info } = await sharp(full).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  textures[mat] = { data, w: info.width, h: info.height };
}

const W = 900, H = 600;
const out = Buffer.alloc(W * H * 4, 0);
const zbuf = new Float32Array(W * H).fill(-1e9);
for (let i = 0; i < W * H; i++) {
  out[i * 4] = 30;
  out[i * 4 + 1] = 32;
  out[i * 4 + 2] = 38;
  out[i * 4 + 3] = 255;
}

const views = [
  { ox: 0, proj: (x, y, z) => [150 + x * 340, 580 - y * 340, z] },
  { ox: 300, proj: (x, y, z) => [450 - x * 340, 580 - y * 340, -z] },
  { ox: 600, proj: (x, y, z) => [750 + z * 340, 580 - y * 340, x] },
];
const edge = (ax, ay, bx, by, px, py) => (px - ax) * (by - ay) - (py - ay) * (bx - ax);

for (const mesh of gltf.meshes) {
  for (const prim of mesh.primitives) {
    const base = gltf.materials[prim.material].name.replace(/\s*\(Instance\)\s*$/i, "");
    const tex = textures[base];
    if (!tex) continue;
    const pos = readAccessor(prim.attributes.POSITION);
    const nrm = readAccessor(prim.attributes.NORMAL);
    const uv = readAccessor(prim.attributes.TEXCOORD_0);
    const idx = readAccessor(prim.indices);

    for (const vw of views) {
      for (let t = 0; t < idx.length; t += 3) {
        const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
        const p0 = vw.proj(pos[i0 * 3], pos[i0 * 3 + 1], pos[i0 * 3 + 2]);
        const p1 = vw.proj(pos[i1 * 3], pos[i1 * 3 + 1], pos[i1 * 3 + 2]);
        const p2 = vw.proj(pos[i2 * 3], pos[i2 * 3 + 1], pos[i2 * 3 + 2]);
        const area = edge(p0[0], p0[1], p1[0], p1[1], p2[0], p2[1]);
        if (Math.abs(area) < 1e-4) continue;
        const x0 = Math.max(vw.ox, Math.floor(Math.min(p0[0], p1[0], p2[0])));
        const x1 = Math.min(vw.ox + 299, Math.ceil(Math.max(p0[0], p1[0], p2[0])));
        const y0 = Math.max(0, Math.floor(Math.min(p0[1], p1[1], p2[1])));
        const y1 = Math.min(H - 1, Math.ceil(Math.max(p0[1], p1[1], p2[1])));
        for (let py = y0; py <= y1; py++) {
          for (let px = x0; px <= x1; px++) {
            const w0 = edge(p1[0], p1[1], p2[0], p2[1], px + 0.5, py + 0.5) / area;
            const w1 = edge(p2[0], p2[1], p0[0], p0[1], px + 0.5, py + 0.5) / area;
            const w2 = edge(p0[0], p0[1], p1[0], p1[1], px + 0.5, py + 0.5) / area;
            if (w0 >= -0.01 && w1 >= -0.01 && w2 >= -0.01) {
              const depth = w0 * p0[2] + w1 * p1[2] + w2 * p2[2];
              const pIdx = py * W + px;
              if (depth <= zbuf[pIdx]) continue;
              const uu = w0 * uv[i0 * 2] + w1 * uv[i1 * 2] + w2 * uv[i2 * 2];
              const vv = w0 * uv[i0 * 2 + 1] + w1 * uv[i1 * 2 + 1] + w2 * uv[i2 * 2 + 1];
              const tx = Math.max(0, Math.min(tex.w - 1, Math.floor(uu * tex.w)));
              const ty = Math.max(0, Math.min(tex.h - 1, Math.floor(vv * tex.h)));
              const tp = (ty * tex.w + tx) * 4;
              if (tex.data[tp + 3] < 128) continue;
              zbuf[pIdx] = depth;
              const ny = w0 * nrm[i0 * 3 + 1] + w1 * nrm[i1 * 3 + 1] + w2 * nrm[i2 * 3 + 1];
              const shade = 0.85 + 0.15 * ny;
              out[pIdx * 4] = Math.min(255, Math.round(tex.data[tp] * shade));
              out[pIdx * 4 + 1] = Math.min(255, Math.round(tex.data[tp + 1] * shade));
              out[pIdx * 4 + 2] = Math.min(255, Math.round(tex.data[tp + 2] * shade));
            }
          }
        }
      }
    }
  }
}

const outDir = path.join(ROOT, "viewer/out");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `preview-${presetId}.png`);
await sharp(out, { raw: { width: W, height: H, channels: 4 } }).png().toFile(outFile);
console.log(`Saved ${path.relative(ROOT, outFile)}`);
