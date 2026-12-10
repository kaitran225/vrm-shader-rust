import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("../node_modules/sharp");

const ROOT = path.resolve(import.meta.dirname, "../..");
const VRM_PATH = path.join(ROOT, "model/Sylvia.vrm");
const OUT_DIR = path.join(ROOT, "textures/custom");
fs.mkdirSync(OUT_DIR, { recursive: true });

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

function getPrimitive(matName) {
  for (const mesh of gltf.meshes) {
    for (const prim of mesh.primitives) {
      const name = gltf.materials[prim.material].name.replace(/\s*\(Instance\)\s*$/i, "");
      if (name === matName) {
        return {
          pos: readAccessor(prim.attributes.POSITION),
          nrm: readAccessor(prim.attributes.NORMAL),
          uv: readAccessor(prim.attributes.TEXCOORD_0),
          idx: readAccessor(prim.indices),
        };
      }
    }
  }
  throw new Error(`Material primitive not found: ${matName}`);
}

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const mulRgb = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const hash2 = (x, y) => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
};
const edgeFn = (ax, ay, bx, by, px, py) => (px - ax) * (by - ay) - (py - ay) * (bx - ax);

function boundarySegments(prim, filterFn) {
  const counts = new Map();
  const { pos, uv, idx } = prim;
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [idx[t], idx[t + 1], idx[t + 2]];
    for (let k = 0; k < 3; k++) {
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const segs = [];
  for (const [k, c] of counts) {
    if (c !== 1) continue;
    const [a, b] = k.split("_").map(Number);
    const pa = {
      x: pos[a * 3],
      y: pos[a * 3 + 1],
      z: pos[a * 3 + 2],
      u: uv[a * 2],
      v: uv[a * 2 + 1],
    };
    const pb = {
      x: pos[b * 3],
      y: pos[b * 3 + 1],
      z: pos[b * 3 + 2],
      u: uv[b * 2],
      v: uv[b * 2 + 1],
    };
    if (filterFn(pa) && filterFn(pb)) {
      segs.push([pa, pb]);
    }
  }
  return segs;
}

function minDistToSegments3D(x, y, z, segs) {
  let best = 1e9;
  for (let i = 0; i < segs.length; i++) {
    const [a, b] = segs[i];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abz = b.z - a.z;
    const len2 = abx * abx + aby * aby + abz * abz;
    let t = len2 > 1e-9 ? ((x - a.x) * abx + (y - a.y) * aby + (z - a.z) * abz) / len2 : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const dx = x - (a.x + abx * t);
    const dy = y - (a.y + aby * t);
    const dz = z - (a.z + abz * t);
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

function dilateAndSave(buf, size, outPath, paddingPx = 6) {
  let mask = new Uint8Array(size * size);
  for (let i = 0; i < size * size; i++) {
    if (buf[i * 4 + 3] > 0) mask[i] = 1;
  }
  for (let pass = 0; pass < paddingPx; pass++) {
    const nextMask = new Uint8Array(mask);
    const snap = Buffer.from(buf);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        if (mask[idx]) continue;
        let r = 0, g = 0, b = 0, cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= size) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= size) continue;
            const nIdx = ny * size + nx;
            if (mask[nIdx]) {
              r += snap[nIdx * 4];
              g += snap[nIdx * 4 + 1];
              b += snap[nIdx * 4 + 2];
              cnt++;
            }
          }
        }
        if (cnt > 0) {
          buf[idx * 4] = Math.round(r / cnt);
          buf[idx * 4 + 1] = Math.round(g / cnt);
          buf[idx * 4 + 2] = Math.round(b / cnt);
          nextMask[idx] = 1;
        }
      }
    }
    mask = nextMask;
  }
  return sharp(buf, { raw: { width: size, height: size, channels: 4 } }).png().toFile(outPath);
}

function rasterizeMesh(size, prim, shaderFn, triFilter = null) {
  const buf = Buffer.alloc(size * size * 4, 0);
  const { pos, nrm, uv, idx } = prim;
  const covered = new Uint8Array(size * size);

  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t];
    const i1 = idx[t + 1];
    const i2 = idx[t + 2];
    if (triFilter && !triFilter(i0, i1, i2, pos, uv)) continue;

    const u0 = uv[i0 * 2] * size, v0 = uv[i0 * 2 + 1] * size;
    const u1 = uv[i1 * 2] * size, v1 = uv[i1 * 2 + 1] * size;
    const u2 = uv[i2 * 2] * size, v2 = uv[i2 * 2 + 1] * size;
    const area = edgeFn(u0, v0, u1, v1, u2, v2);
    if (Math.abs(area) < 1e-5) continue;

    const x0 = Math.max(0, Math.floor(Math.min(u0, u1, u2)) - 1);
    const x1 = Math.min(size - 1, Math.ceil(Math.max(u0, u1, u2)) + 1);
    const y0 = Math.max(0, Math.floor(Math.min(v0, v1, v2)) - 1);
    const y1 = Math.min(size - 1, Math.ceil(Math.max(v0, v1, v2)) + 1);

    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const w0 = edgeFn(u1, v1, u2, v2, px + 0.5, py + 0.5) / area;
        const w1 = edgeFn(u2, v2, u0, v0, px + 0.5, py + 0.5) / area;
        const w2 = edgeFn(u0, v0, u1, v1, px + 0.5, py + 0.5) / area;
        if (w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02) {
          const idxPix = py * size + px;
          const strict = w0 >= 0 && w1 >= 0 && w2 >= 0;
          if (covered[idxPix] && !strict) continue;

          const cw0 = clamp(w0, 0, 1);
          const cw1 = clamp(w1, 0, 1);
          const cw2 = clamp(w2, 0, 1);
          const ws = cw0 + cw1 + cw2 || 1;
          const b0 = cw0 / ws, b1 = cw1 / ws, b2 = cw2 / ws;

          const wx = b0 * pos[i0 * 3] + b1 * pos[i1 * 3] + b2 * pos[i2 * 3];
          const wy = b0 * pos[i0 * 3 + 1] + b1 * pos[i1 * 3 + 1] + b2 * pos[i2 * 3 + 1];
          const wz = b0 * pos[i0 * 3 + 2] + b1 * pos[i1 * 3 + 2] + b2 * pos[i2 * 3 + 2];
          const nx = b0 * nrm[i0 * 3] + b1 * nrm[i1 * 3] + b2 * nrm[i2 * 3];
          const ny = b0 * nrm[i0 * 3 + 1] + b1 * nrm[i1 * 3 + 1] + b2 * nrm[i2 * 3 + 1];
          const nz = b0 * nrm[i0 * 3 + 2] + b1 * nrm[i1 * 3 + 2] + b2 * nrm[i2 * 3 + 2];

          const [r, g, b, a] = shaderFn({
            x: wx,
            y: wy,
            z: wz,
            nx,
            ny,
            nz,
            u: (px + 0.5) / size,
            v: (py + 0.5) / size,
            px,
            py,
          });
          buf[idxPix * 4] = Math.round(clamp(r, 0, 255));
          buf[idxPix * 4 + 1] = Math.round(clamp(g, 0, 255));
          buf[idxPix * 4 + 2] = Math.round(clamp(b, 0, 255));
          buf[idxPix * 4 + 3] = Math.round(clamp(a, 0, 255));
          if (strict) covered[idxPix] = 1;
        }
      }
    }
  }
  return buf;
}

const PAL = {
  cream: [243, 236, 224],
  creamWarm: [232, 221, 205],
  claret: [118, 26, 46],
  claretDark: [78, 16, 32],
  claretBright: [148, 36, 58],
  charcoal: [31, 33, 41],
  charcoalSoft: [48, 51, 63],
  gold: [223, 184, 107],
  goldDark: [152, 114, 52],
  soleWhite: [242, 239, 232],
  soleShadow: [212, 207, 198],
  rubberDark: [26, 28, 34],
};

function sdSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const wx = px - ax, wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const b = c1 / c2;
  return Math.hypot(px - (ax + b * vx), py - (ay + b * vy));
}

function sdBox(px, py, cx, cy, hw, hh) {
  const dx = Math.abs(px - cx) - hw;
  const dy = Math.abs(py - cy) - hh;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
}

function drawDigit0(px, py, cx, cy, w, h, t) {
  const rx = w * 0.5, ry = h * 0.5;
  const outer = sdBox(px, py, cx, cy, rx, ry);
  const inner = sdBox(px, py, cx, cy, rx - t, ry - t);
  return Math.max(outer, -inner);
}

function drawDigit4(px, py, cx, cy, w, h, t) {
  const l = cx - w * 0.45, r = cx + w * 0.45;
  const top = cy + h * 0.5, bot = cy - h * 0.5;
  const midY = cy - h * 0.08;
  const vx = cx + w * 0.18;
  const dVert = sdSegment(px, py, vx, top, vx, bot) - t * 0.5;
  const dHoriz = sdSegment(px, py, l, midY, r, midY) - t * 0.5;
  const dDiag = sdSegment(px, py, l + t * 0.25, midY, vx, top) - t * 0.5;
  return Math.min(dVert, dHoriz, dDiag);
}

async function bakeTop() {
  const prim = getPrimitive("N00_004_01_Tops_01_CLOTH");
  const neckSegs = boundarySegments(prim, (p) => Math.abs(p.x) < 0.13 && p.y > 1.55);
  const sleeveSegs = boundarySegments(prim, (p) => Math.abs(p.x) > 0.225 && p.y > 1.47);

  const S = 1024;
  const buf = rasterizeMesh(S, prim, ({ x, y, z, ny, u, v }) => {
    const cropY = 1.135;
    if (y < cropY - 0.004) return [0, 0, 0, 0];
    const alpha = y >= cropY ? 255 : 0;

    const dNeck = minDistToSegments3D(x, y, z, neckSegs);
    const dSleeve = minDistToSegments3D(x, y, z, sleeveSegs);
    const dHem = y - cropY;

    // Clean raglan sleeve curve above underarm (y >= 1.465), tapering smoothly toward collar
    const absX = Math.abs(x);
    const tRag = clamp((y - 1.465) / (1.625 - 1.465));
    const raglanX = lerp(0.145, 0.070, Math.pow(tRag, 0.85));
    const raglanDist = y >= 1.465 ? absX - raglanX : Math.min(absX - 0.145, (y - 1.465) * 1.4);
    const isSleeve = raglanDist > 0;
    const dRaglan = Math.abs(raglanDist);

    const knit = Math.sin(x * 260 + z * 80) * 0.015 + (hash2(Math.floor(u * S), Math.floor(v * S)) - 0.5) * 0.024;
    const foldAo = 0.94 + 0.06 * clamp(ny * 0.5 + 0.5);

    let col = isSleeve ? [...PAL.claret] : [...PAL.cream];

    // Smooth ribbed crew neckline (claret + cream + gold stripe)
    if (dNeck < 0.022) {
      const rib = Math.sin(Math.atan2(x, z - 0.01) * 52) * 0.045;
      if (dNeck < 0.010) col = mulRgb(PAL.claret, 1 + rib);
      else if (dNeck < 0.015) col = mulRgb(PAL.cream, 1 + rib * 0.4);
      else if (dNeck < 0.020) col = mulRgb(PAL.charcoal, 1 + rib);
    }

    // Raglan flatlock stitch along shoulder-to-armpit seam
    if (dRaglan < 0.0036 && (y >= 1.462 || absX > 0.140)) {
      const stitch = Math.sin((x + y) * 320) > 0 ? 1 : 0;
      const seamCol = stitch ? PAL.gold : PAL.claretDark;
      col = mixRgb(col, seamCol, 0.72);
    }

    // Smooth sleeve cuff trim (charcoal + cream + claret + gold)
    if (dSleeve < 0.030) {
      const rib = Math.sin(Math.atan2(y - 1.56, z + 0.01) * 44) * 0.04;
      if (dSleeve < 0.009) col = mulRgb(PAL.charcoal, 1 + rib);
      else if (dSleeve < 0.015) col = mulRgb(PAL.cream, 1 + rib * 0.4);
      else if (dSleeve < 0.021) col = mulRgb(PAL.claretDark, 1 + rib);
      else if (dSleeve < 0.026) col = mulRgb(PAL.gold, 0.96);
    }

    // Ribbed bottom hem band (y in [1.135 .. 1.178])
    if (dHem < 0.042) {
      const rib = Math.sin(Math.atan2(x, z) * 90) * 0.045;
      if (dHem < 0.012) col = mulRgb(PAL.claret, 1 + rib);
      else if (dHem < 0.018) col = mulRgb(PAL.cream, 1 + rib * 0.4);
      else if (dHem < 0.026) col = mulRgb(PAL.charcoal, 1 + rib);
      else if (dHem < 0.031) col = mulRgb(PAL.gold, 0.96);
      else if (dHem < 0.040) col = mulRgb(PAL.claret, 1 + rib);
    }

    // Subtle side seam fold shading near z ~ 0
    if (!isSleeve && Math.abs(z) < 0.012 && y < 1.47 && dHem >= 0.042) {
      col = mixRgb(col, PAL.creamWarm, 0.42);
    }

    // Front chest graphic (centered cleanly in 3D X, Y, strictly z > 0.04)
    if (z > 0.04 && !isSleeve) {
      if (Math.abs(y - 1.385) < 0.011 && absX < 0.095) {
        col = mixRgb(col, PAL.claret, smoothstep(0.011, 0.007, Math.abs(y - 1.385)));
      }
      if (Math.abs(y - 1.367) < 0.0038 && absX < 0.088) {
        col = mixRgb(col, PAL.gold, 0.95);
      }
      const ex = 0.052, ey = 1.430;
      const dShield = sdBox(x, y, ex, ey, 0.025, 0.023);
      if (dShield < 0.003) {
        if (dShield > -0.0022) col = [...PAL.gold];
        else col = [...PAL.charcoal];
        const d0 = drawDigit0(x, y, ex - 0.009, ey, 0.012, 0.022, 0.0040);
        const d4 = drawDigit4(x, y, ex + 0.009, ey, 0.012, 0.022, 0.0040);
        if (Math.min(d0, d4) < 0.0008) col = [...PAL.cream];
      }
    }

    // Back graphic (bold "04" + varsity stripe, strictly z < -0.02)
    if (z < -0.02 && !isSleeve) {
      if (Math.abs(y - 1.505) < 0.008 && absX < 0.082) {
        col = [...PAL.claret];
      }
      if (Math.abs(y - 1.491) < 0.0035 && absX < 0.078) {
        col = [...PAL.gold];
      }
      const d0b = drawDigit0(-x, y, -0.032, 1.395, 0.048, 0.082, 0.014);
      const d4b = drawDigit4(-x, y, 0.032, 1.395, 0.048, 0.082, 0.014);
      const dNum = Math.min(d0b, d4b);
      if (dNum < 0.0045) {
        col = dNum < 0.0005 ? [...PAL.claret] : [...PAL.charcoal];
      }
    }

    col = mulRgb(col, foldAo * (1 + knit));
    return [col[0], col[1], col[2], alpha];
  });

  await dilateAndSave(buf, S, path.join(OUT_DIR, "varsity_tee_top.png"), 6);
  console.log("Saved textures/custom/varsity_tee_top.png");
}

async function bakeBottom() {
  const prim = getPrimitive("N00_003_01_Bottoms_01_CLOTH");
  const S = 1024;
  const buf = rasterizeMesh(S, prim, ({ x, y, z, u, v }) => {
    const hemY = 0.805;
    const topY = 1.24;
    if (y < hemY || y > topY) return [0, 0, 0, 0];

    // Seamless cylindrical angle around waist/skirt (front = 0, back = +/- PI)
    const theta = Math.atan2(x, z * 1.45);
    const numPleats = 24;
    const pScaled = ((theta / (2 * Math.PI) + 0.5) * numPleats) % numPleats;
    const pPhase = pScaled - Math.floor(pScaled);

    const pleatAO = lerp(0.56, 1.05, Math.pow(pPhase, 0.55));
    const sharpCrease = smoothstep(0.06, 0.0, Math.min(pPhase, 1 - pPhase)) * 0.24;

    // Tartan plaid pattern in (theta, y) with smooth fold refraction
    const foldShift = smoothstep(0.0, 0.22, pPhase) * 0.14;
    const uPlaid = theta * 3.8 + foldShift;
    const vPlaid = (y - hemY) * 15.5;
    const cellU = ((uPlaid % 1) + 1) % 1;
    const cellV = ((vPlaid % 1) + 1) % 1;

    let col = [...PAL.charcoal];
    const bandU1 = Math.abs(cellU - 0.5) < 0.22;
    const bandV1 = Math.abs(cellV - 0.5) < 0.22;
    if (bandU1 && bandV1) col = [...PAL.claret];
    else if (bandU1 || bandV1) col = mixRgb(PAL.charcoal, PAL.claret, 0.58);

    const creamLineU = Math.abs(cellU - 0.5) < 0.025;
    const creamLineV = Math.abs(cellV - 0.5) < 0.025;
    const goldLineU = Math.abs(cellU - 0.14) < 0.018 || Math.abs(cellU - 0.86) < 0.018;
    const goldLineV = Math.abs(cellV - 0.14) < 0.018 || Math.abs(cellV - 0.86) < 0.018;
    if (creamLineU || creamLineV) col = mixRgb(col, PAL.cream, 0.65);
    if (goldLineU || goldLineV) col = mixRgb(col, PAL.gold, 0.55);

    const twill = Math.sin((uPlaid + vPlaid) * 140) * 0.025;
    col = mulRgb(col, (pleatAO - sharpCrease) * (1 + twill));

    // Twin varsity hem stripes right above the bottom hem
    const dHem = y - hemY;
    if (dHem < 0.044) {
      if (dHem > 0.028 && dHem < 0.036) col = mixRgb(col, mulRgb(PAL.cream, pleatAO), 0.92);
      else if (dHem > 0.015 && dHem < 0.021) col = mixRgb(col, mulRgb(PAL.gold, pleatAO), 0.9);
      else if (dHem < 0.006) col = mulRgb(col, 0.72);
    }

    // Structured dark waistband + belt
    if (y >= 1.080) {
      const grain = (hash2(Math.floor(u * S), Math.floor(v * S)) - 0.5) * 0.03;
      col = mulRgb(PAL.charcoal, 1.02 + grain);
      if (y < 1.085) col = mixRgb(col, PAL.goldDark, 0.55);

      if (y >= 1.092 && y <= 1.132) {
        col = mulRgb([24, 24, 29], 1 + grain * 1.4);
        if (y < 1.096 || y > 1.128) col = mixRgb(col, PAL.charcoalSoft, 0.6);

        const loopAng = Math.abs((((theta - 0.45) / (Math.PI / 3)) % 1 + 1.5) % 1 - 0.5);
        if (loopAng < 0.075 && Math.abs(theta) > 0.3) {
          col = mulRgb(PAL.charcoalSoft, 0.95);
        }

        if (z > 0.08) {
          const bx = 0.012, by = 1.112;
          const dOuter = sdBox(x, y, bx, by, 0.019, 0.022);
          const dInner = sdBox(x, y, bx, by, 0.012, 0.014);
          if (dOuter < 0.001 && dInner > -0.001) {
            const spec = 0.88 + 0.18 * Math.sin((x - y) * 180);
            col = mulRgb(PAL.gold, spec);
          } else if (Math.abs(y - by) < 0.0022 && x > bx - 0.016 && x < bx + 0.002) {
            col = [...PAL.gold];
          }
          for (const gx of [-0.026, -0.044, -0.062]) {
            const dg = Math.hypot(x - gx, y - by);
            if (dg < 0.0045 && dg > 0.0022) col = [...PAL.gold];
            else if (dg <= 0.0022) col = [14, 14, 18];
          }
        }
      }
    }

    return [col[0], col[1], col[2], 255];
  });

  await dilateAndSave(buf, S, path.join(OUT_DIR, "tartan_pleat_skirt.png"), 6);
  console.log("Saved textures/custom/tartan_pleat_skirt.png");
}

async function bakeShoes() {
  const prim = getPrimitive("N00_008_01_Shoes_01_CLOTH");
  const S = 1024;
  const buf = rasterizeMesh(
    S,
    prim,
    ({ x, y, z, u, v }) => {
      const collarY = 0.194 + 0.020 * smoothstep(-0.02, 0.03, z) - 0.010 * smoothstep(-0.03, -0.08, z);

      // Outsole bottom oval strictly sits at u > 0.80, v in [0.675..0.895], y < 0.075
      const isOutsoleBottom = u > 0.80 && v > 0.675 && v < 0.898 && y < 0.075;
      const isInsoleOval = u < 0.21 && v > 0.675 && v < 0.898 && y < 0.075;
      const isSoleStrip = v >= 0.90;

      if (!isOutsoleBottom && !isInsoleOval && !isSoleStrip && y > collarY) {
        return [0, 0, 0, 0];
      }

      if (isOutsoleBottom) {
        const tread = (Math.sin(z * 260) > 0.25 && Math.abs(x - 0.075) < 0.022) ? 1.25 : 0.95;
        const c = mulRgb(PAL.rubberDark, tread);
        return [c[0], c[1], c[2], 255];
      }

      if (isInsoleOval) {
        const c = mulRgb(PAL.claretDark, 0.95);
        return [c[0], c[1], c[2], 255];
      }

      if (isSoleStrip || y < 0.044) {
        let col = [...PAL.soleWhite];
        if (y < 0.015) {
          col = [...PAL.rubberDark];
        } else if (y > 0.038 && y < 0.0425) {
          col = [...PAL.charcoal];
        }
        if (z < -0.074 && y >= 0.016 && y < 0.037 && (u < 0.09 || u > 0.91)) {
          col = [...PAL.claret];
        }
        const grain = (hash2(Math.floor(u * S), Math.floor(v * S)) - 0.5) * 0.025;
        col = mulRgb(col, 1 + grain);
        return [col[0], col[1], col[2], 255];
      }

      let col = [...PAL.cream];
      const grain = (hash2(Math.floor(u * S), Math.floor(v * S)) - 0.5) * 0.03;

      const toeCurve = 0.045 + 0.022 * Math.pow(Math.abs(u - 0.5) * 2.2, 2);
      if (z > toeCurve && y < 0.095) {
        col = [...PAL.claret];
        if (Math.abs(z - toeCurve) < 0.003) col = mixRgb(col, PAL.cream, 0.6);
      }

      if (z < -0.048 && y < 0.145) {
        col = [...PAL.claret];
        if (Math.abs(z + 0.048) < 0.0028) col = mixRgb(col, PAL.cream, 0.55);
      }

      const dCollar = collarY - y;
      if (dCollar < 0.026) {
        col = [...PAL.charcoal];
        if (dCollar > 0.021) col = mixRgb(col, PAL.gold, 0.75);
      }

      if (z >= -0.048 && z <= 0.035 && dCollar >= 0.026) {
        const stripeDiag = (y - 0.055) - (z + 0.035) * 0.65;
        if (Math.abs(stripeDiag - 0.035) < 0.009) col = [...PAL.claret];
        else if (Math.abs(stripeDiag - 0.018) < 0.004) col = [...PAL.gold];
      }

      const du = Math.abs(u - 0.5);
      if (v > 0.50 && v < 0.77 && du < 0.115) {
        if (du < 0.068) {
          col = [...PAL.charcoal];
          if (v > 0.525 && v < 0.565 && du < 0.042) col = [...PAL.claret];
        } else {
          col = mixRgb(PAL.creamWarm, PAL.charcoalSoft, 0.25);
        }

        for (let row = 0; row < 6; row++) {
          const ev = 0.545 + row * 0.038;
          const euL = 0.5 - 0.082;
          const euR = 0.5 + 0.082;
          for (const eu of [euL, euR]) {
            const dEye = Math.hypot(u - eu, v - ev);
            if (dEye < 0.012 && dEye > 0.0055) col = [...PAL.gold];
            else if (dEye <= 0.0055) col = [15, 15, 18];
          }
          if (row < 5) {
            const nv = ev + 0.038;
            const dL1 = sdSegment(u, v, euL, ev, euR, nv);
            const dL2 = sdSegment(u, v, euR, ev, euL, nv);
            const dLace = Math.min(dL1, dL2);
            if (dLace < 0.0075) {
              const shade = 1 - Math.pow(dLace / 0.0075, 2) * 0.22;
              col = mulRgb(PAL.soleWhite, shade);
            }
          } else {
            const dBar = sdSegment(u, v, euL, ev, euR, ev);
            if (dBar < 0.0075) {
              const shade = 1 - Math.pow(dBar / 0.0075, 2) * 0.22;
              col = mulRgb(PAL.soleWhite, shade);
            }
          }
        }
      }

      col = mulRgb(col, 1 + grain);
      return [col[0], col[1], col[2], 255];
    },
    (i0, i1, i2, pos) => pos[i0 * 3] > -0.005 && pos[i1 * 3] > -0.005 && pos[i2 * 3] > -0.005
  );

  await dilateAndSave(buf, S, path.join(OUT_DIR, "street_hightop_shoes.png"), 6);
  console.log("Saved textures/custom/street_hightop_shoes.png");
}

await bakeTop();
await bakeBottom();
await bakeShoes();
