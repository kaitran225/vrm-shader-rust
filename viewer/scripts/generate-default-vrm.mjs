import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const outPath = path.join(repoRoot, "model", "Sylvia.vrm");

// --- Minimal PNG encoder (RGBA 8-bit) ---
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function encodePng(width, height, pixelFn) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = pixelFn(x, y, width, height);
      const idx = rowStart + 1 + x * 4;
      raw[idx] = Math.max(0, Math.min(255, Math.round(r)));
      raw[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      raw[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      raw[idx + 3] = Math.max(0, Math.min(255, Math.round(a)));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- Humanoid skeleton definition (VRM 1.0: +Y up, +Z forward, +X left) ---
const BONES = [
  { name: "hips", parent: -1, t: [0, 0.88, 0] },
  { name: "spine", parent: 0, t: [0, 0.1, 0] },
  { name: "chest", parent: 1, t: [0, 0.13, 0] },
  { name: "upperChest", parent: 2, t: [0, 0.12, 0] },
  { name: "neck", parent: 3, t: [0, 0.13, 0] },
  { name: "head", parent: 4, t: [0, 0.08, 0] },

  { name: "leftShoulder", parent: 3, t: [0.05, 0.09, 0] },
  { name: "leftUpperArm", parent: 6, t: [0.09, 0, 0] },
  { name: "leftLowerArm", parent: 7, t: [0.23, 0, 0] },
  { name: "leftHand", parent: 8, t: [0.21, 0, 0] },

  { name: "rightShoulder", parent: 3, t: [-0.05, 0.09, 0] },
  { name: "rightUpperArm", parent: 10, t: [-0.09, 0, 0] },
  { name: "rightLowerArm", parent: 11, t: [-0.23, 0, 0] },
  { name: "rightHand", parent: 12, t: [-0.21, 0, 0] },

  { name: "leftUpperLeg", parent: 0, t: [0.085, -0.04, 0] },
  { name: "leftLowerLeg", parent: 14, t: [0, -0.39, 0] },
  { name: "leftFoot", parent: 15, t: [0, -0.38, 0] },
  { name: "leftToes", parent: 16, t: [0, -0.05, 0.09] },

  { name: "rightUpperLeg", parent: 0, t: [-0.085, -0.04, 0] },
  { name: "rightLowerLeg", parent: 18, t: [0, -0.39, 0] },
  { name: "rightFoot", parent: 19, t: [0, -0.38, 0] },
  { name: "rightToes", parent: 20, t: [0, -0.05, 0.09] },
];

const BONE_INDEX = Object.fromEntries(BONES.map((b, i) => [b.name, i]));
const BONE_WORLD = [];
for (let i = 0; i < BONES.length; i++) {
  const b = BONES[i];
  const p = b.parent >= 0 ? BONE_WORLD[b.parent] : [0, 0, 0];
  BONE_WORLD[i] = [p[0] + b.t[0], p[1] + b.t[1], p[2] + b.t[2]];
}

// --- Geometry builders with smooth skinning ---
function createPrimitiveBuilder() {
  return {
    positions: [],
    normals: [],
    uvs: [],
    joints: [],
    weights: [],
    indices: [],
  };
}

function pushVertex(buf, p, n, uv, j, w) {
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  buf.positions.push(p[0], p[1], p[2]);
  buf.normals.push(n[0] / nl, n[1] / nl, n[2] / nl);
  buf.uvs.push(uv[0], uv[1]);
  buf.joints.push(j[0], j[1], j[2], j[3]);
  buf.weights.push(w[0], w[1], w[2], w[3]);
  return buf.positions.length / 3 - 1;
}

function addEllipsoid(buf, center, radii, boneA, boneB = 0, mixFn = null, segsU = 20, segsV = 14) {
  const base = buf.positions.length / 3;
  for (let v = 0; v <= segsV; v++) {
    const phi = (v / segsV) * Math.PI;
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    for (let u = 0; u <= segsU; u++) {
      const theta = (u / segsU) * Math.PI * 2;
      const st = Math.sin(theta);
      const ct = Math.cos(theta);
      const nx = sp * ct;
      const ny = cp;
      const nz = sp * st;
      const px = center[0] + radii[0] * nx;
      const py = center[1] + radii[1] * ny;
      const pz = center[2] + radii[2] * nz;
      const t = mixFn ? mixFn(px, py, pz, v / segsV) : 0;
      const wA = 1 - t;
      const wB = t;
      pushVertex(
        buf,
        [px, py, pz],
        [nx / radii[0], ny / radii[1], nz / radii[2]],
        [u / segsU, v / segsV],
        [boneA, boneB, 0, 0],
        [wA, wB, 0, 0]
      );
    }
  }
  const row = segsU + 1;
  for (let v = 0; v < segsV; v++) {
    for (let u = 0; u < segsU; u++) {
      const a = base + v * row + u;
      const b = a + row;
      const c = b + 1;
      const d = a + 1;
      buf.indices.push(a, d, b, b, d, c);
    }
  }
}

function addTube(buf, p0, p1, r0x, r0z, r1x, r1z, bone0, bone1, segsU = 18, segsV = 8, capEnds = true) {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir = [dx / len, dy / len, dz / len];
  const ref = Math.abs(dir[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
  // tangent = normalize(cross(ref, dir))
  let tx = ref[1] * dir[2] - ref[2] * dir[1];
  let ty = ref[2] * dir[0] - ref[0] * dir[2];
  let tz = ref[0] * dir[1] - ref[1] * dir[0];
  const tl = Math.hypot(tx, ty, tz) || 1;
  tx /= tl;
  ty /= tl;
  tz /= tl;
  // bitangent = cross(dir, tangent)
  const bx = dir[1] * tz - dir[2] * ty;
  const by = dir[2] * tx - dir[0] * tz;
  const bz = dir[0] * ty - dir[1] * tx;

  const base = buf.positions.length / 3;
  for (let v = 0; v <= segsV; v++) {
    const t = v / segsV;
    const cx = p0[0] + dx * t;
    const cy = p0[1] + dy * t;
    const cz = p0[2] + dz * t;
    const rx = r0x + (r1x - r0x) * t;
    const rz = r0z + (r1z - r0z) * t;
    // Smooth weight ramp near ends
    const w1 = t < 0.2 ? 0 : t > 0.8 ? 1 : (t - 0.2) / 0.6;
    const w0 = 1 - w1;
    for (let u = 0; u <= segsU; u++) {
      const ang = (u / segsU) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const nx = tx * ca * rz + bx * sa * rx;
      const ny = ty * ca * rz + by * sa * rx;
      const nz = tz * ca * rz + bz * sa * rx;
      const px = cx + tx * ca * rx + bx * sa * rz;
      const py = cy + ty * ca * rx + by * sa * rz;
      const pz = cz + tz * ca * rx + bz * sa * rz;
      pushVertex(buf, [px, py, pz], [nx, ny, nz], [u / segsU, t], [bone0, bone1, 0, 0], [w0, w1, 0, 0]);
    }
  }
  const row = segsU + 1;
  for (let v = 0; v < segsV; v++) {
    for (let u = 0; u < segsU; u++) {
      const a = base + v * row + u;
      const b = a + row;
      const c = b + 1;
      const d = a + 1;
      buf.indices.push(a, d, b, b, d, c);
    }
  }
  if (capEnds) {
    const c0 = pushVertex(buf, p0, [-dir[0], -dir[1], -dir[2]], [0.5, 0], [bone0, 0, 0, 0], [1, 0, 0, 0]);
    const c1 = pushVertex(buf, p1, [dir[0], dir[1], dir[2]], [0.5, 1], [bone1, 0, 0, 0], [1, 0, 0, 0]);
    for (let u = 0; u < segsU; u++) {
      buf.indices.push(c0, base + u, base + u + 1);
      const topRow = base + segsV * row;
      buf.indices.push(c1, topRow + u + 1, topRow + u);
    }
  }
}

function addBox(buf, center, half, bone, rotZ = 0) {
  const cz = Math.cos(rotZ);
  const sz = Math.sin(rotZ);
  const xf = (x, y, z) => [
    center[0] + x * cz - y * sz,
    center[1] + x * sz + y * cz,
    center[2] + z,
  ];
  const nf = (x, y, z) => [x * cz - y * sz, x * sz + y * cz, z];
  const faces = [
    { n: [0, 0, 1], pts: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
    { n: [0, 0, -1], pts: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
    { n: [1, 0, 0], pts: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
    { n: [-1, 0, 0], pts: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
    { n: [0, 1, 0], pts: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
    { n: [0, -1, 0], pts: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  ];
  const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const f of faces) {
    const base = buf.positions.length / 3;
    const n = nf(...f.n);
    for (let i = 0; i < 4; i++) {
      const p = xf(f.pts[i][0] * half[0], f.pts[i][1] * half[1], f.pts[i][2] * half[2]);
      pushVertex(buf, p, n, uvs[i], [bone, 0, 0, 0], [1, 0, 0, 0]);
    }
    buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

// --- Build character meshes per material ---
const skin = createPrimitiveBuilder();
const face = createPrimitiveBuilder();
const eye = createPrimitiveBuilder();
const hair = createPrimitiveBuilder();
const glassFrame = createPrimitiveBuilder();
const glassLens = createPrimitiveBuilder();
const topCloth = createPrimitiveBuilder();
const bottomCloth = createPrimitiveBuilder();
const shoes = createPrimitiveBuilder();
const choker = createPrimitiveBuilder();

// Head & Neck (skin)
addEllipsoid(face, [0, 1.505, 0.006], [0.092, 0.108, 0.096], BONE_INDEX.head, BONE_INDEX.head, null, 28, 18);
addTube(skin, [0, 1.33, 0], [0, 1.43, 0], 0.042, 0.042, 0.039, 0.039, BONE_INDEX.neck, BONE_INDEX.head, 16, 4);
addTube(choker, [0, 1.375, 0], [0, 1.398, 0], 0.045, 0.045, 0.044, 0.044, BONE_INDEX.neck, BONE_INDEX.neck, 20, 2);

// Eyes (iris disks embedded slightly forward of face)
addEllipsoid(eye, [0.036, 1.508, 0.091], [0.017, 0.022, 0.009], BONE_INDEX.head, BONE_INDEX.head, null, 16, 10);
addEllipsoid(eye, [-0.036, 1.508, 0.091], [0.017, 0.022, 0.009], BONE_INDEX.head, BONE_INDEX.head, null, 16, 10);

// Sleek glasses (silver frame + lavender-tinted lenses)
addBox(glassFrame, [0.038, 1.494, 0.109], [0.028, 0.003, 0.003], BONE_INDEX.head);
addBox(glassFrame, [-0.038, 1.494, 0.109], [0.028, 0.003, 0.003], BONE_INDEX.head);
addBox(glassFrame, [0.038, 1.468, 0.109], [0.026, 0.0025, 0.003], BONE_INDEX.head);
addBox(glassFrame, [-0.038, 1.468, 0.109], [0.026, 0.0025, 0.003], BONE_INDEX.head);
addBox(glassFrame, [0, 1.492, 0.109], [0.012, 0.0025, 0.003], BONE_INDEX.head);
addBox(glassFrame, [0.068, 1.493, 0.062], [0.0025, 0.0025, 0.046], BONE_INDEX.head);
addBox(glassFrame, [-0.068, 1.493, 0.062], [0.0025, 0.0025, 0.046], BONE_INDEX.head);
addBox(glassLens, [0.038, 1.481, 0.108], [0.025, 0.011, 0.0015], BONE_INDEX.head);
addBox(glassLens, [-0.038, 1.481, 0.108], [0.025, 0.011, 0.0015], BONE_INDEX.head);

// Blonde Bob Hair silhouette (crown + back + side framing locks + bangs)
addEllipsoid(hair, [0, 1.525, -0.008], [0.105, 0.114, 0.108], BONE_INDEX.head, BONE_INDEX.head, null, 24, 16);
addTube(hair, [0, 1.52, -0.048], [0, 1.36, -0.058], 0.102, 0.068, 0.116, 0.072, BONE_INDEX.head, BONE_INDEX.neck, 20, 6);
addTube(hair, [0.088, 1.52, 0.025], [0.092, 1.35, 0.035], 0.028, 0.036, 0.022, 0.028, BONE_INDEX.head, BONE_INDEX.head, 12, 5);
addTube(hair, [-0.088, 1.52, 0.025], [-0.092, 1.35, 0.035], 0.028, 0.036, 0.022, 0.028, BONE_INDEX.head, BONE_INDEX.head, 12, 5);
// Swept front bangs
addTube(hair, [-0.02, 1.605, 0.062], [0.048, 1.505, 0.095], 0.046, 0.024, 0.022, 0.014, BONE_INDEX.head, BONE_INDEX.head, 10, 4);
addTube(hair, [0.025, 1.605, 0.064], [-0.042, 1.515, 0.094], 0.042, 0.022, 0.02, 0.014, BONE_INDEX.head, BONE_INDEX.head, 10, 4);

// Torso & Top garment
addTube(topCloth, [0, 0.96, 0], [0, 1.14, 0], 0.11, 0.078, 0.125, 0.088, BONE_INDEX.spine, BONE_INDEX.chest, 24, 6);
addTube(topCloth, [0, 1.14, 0], [0, 1.33, 0], 0.125, 0.088, 0.138, 0.082, BONE_INDEX.chest, BONE_INDEX.upperChest, 24, 6);
addEllipsoid(topCloth, [0.048, 1.21, 0.055], [0.052, 0.048, 0.048], BONE_INDEX.chest, BONE_INDEX.upperChest, null, 14, 10);
addEllipsoid(topCloth, [-0.048, 1.21, 0.055], [0.052, 0.048, 0.048], BONE_INDEX.chest, BONE_INDEX.upperChest, null, 14, 10);

// Shoulders + Sleeves + Arms + Hands (T-pose along +/- X)
addTube(topCloth, [0.12, 1.32, 0], [0.37, 1.32, 0], 0.048, 0.048, 0.04, 0.04, BONE_INDEX.leftUpperArm, BONE_INDEX.leftLowerArm, 16, 6);
addTube(topCloth, [0.37, 1.32, 0], [0.56, 1.32, 0], 0.039, 0.039, 0.032, 0.032, BONE_INDEX.leftLowerArm, BONE_INDEX.leftHand, 16, 6);
addTube(skin, [0.56, 1.32, 0], [0.60, 1.32, 0], 0.028, 0.028, 0.025, 0.025, BONE_INDEX.leftLowerArm, BONE_INDEX.leftHand, 14, 3);
addEllipsoid(skin, [0.645, 1.32, 0], [0.048, 0.018, 0.032], BONE_INDEX.leftHand, BONE_INDEX.leftHand, null, 14, 10);

addTube(topCloth, [-0.12, 1.32, 0], [-0.37, 1.32, 0], 0.048, 0.048, 0.04, 0.04, BONE_INDEX.rightUpperArm, BONE_INDEX.rightLowerArm, 16, 6);
addTube(topCloth, [-0.37, 1.32, 0], [-0.56, 1.32, 0], 0.039, 0.039, 0.032, 0.032, BONE_INDEX.rightLowerArm, BONE_INDEX.rightHand, 16, 6);
addTube(skin, [-0.56, 1.32, 0], [-0.60, 1.32, 0], 0.028, 0.028, 0.025, 0.025, BONE_INDEX.rightLowerArm, BONE_INDEX.rightHand, 14, 3);
addEllipsoid(skin, [-0.645, 1.32, 0], [0.048, 0.018, 0.032], BONE_INDEX.rightHand, BONE_INDEX.rightHand, null, 14, 10);

// Hips & Pleated Skirt Silhouette
addTube(bottomCloth, [0, 0.72, 0], [0, 0.97, 0], 0.165, 0.135, 0.118, 0.084, BONE_INDEX.hips, BONE_INDEX.spine, 28, 6);

// Legs (skin) + Boots (shoes)
addTube(skin, [0.085, 0.84, 0], [0.085, 0.45, 0], 0.066, 0.066, 0.046, 0.046, BONE_INDEX.leftUpperLeg, BONE_INDEX.leftLowerLeg, 18, 8);
addTube(skin, [0.085, 0.45, 0], [0.085, 0.22, 0], 0.045, 0.045, 0.036, 0.036, BONE_INDEX.leftLowerLeg, BONE_INDEX.leftLowerLeg, 18, 6);
addTube(shoes, [0.085, 0.22, 0], [0.085, 0.06, 0], 0.041, 0.041, 0.038, 0.042, BONE_INDEX.leftLowerLeg, BONE_INDEX.leftFoot, 18, 5);
addEllipsoid(shoes, [0.085, 0.036, 0.042], [0.042, 0.036, 0.088], BONE_INDEX.leftFoot, BONE_INDEX.leftToes, (x, y, z) => (z > 0.05 ? 0.8 : 0.1), 16, 10);

addTube(skin, [-0.085, 0.84, 0], [-0.085, 0.45, 0], 0.066, 0.066, 0.046, 0.046, BONE_INDEX.rightUpperLeg, BONE_INDEX.rightLowerLeg, 18, 8);
addTube(skin, [-0.085, 0.45, 0], [-0.085, 0.22, 0], 0.045, 0.045, 0.036, 0.036, BONE_INDEX.rightLowerLeg, BONE_INDEX.rightLowerLeg, 18, 6);
addTube(shoes, [-0.085, 0.22, 0], [-0.085, 0.06, 0], 0.041, 0.041, 0.038, 0.042, BONE_INDEX.rightLowerLeg, BONE_INDEX.rightFoot, 18, 5);
addEllipsoid(shoes, [-0.085, 0.036, 0.042], [0.042, 0.036, 0.088], BONE_INDEX.rightFoot, BONE_INDEX.rightToes, (x, y, z) => (z > 0.05 ? 0.8 : 0.1), 16, 10);

// --- Textures & Materials ---
const PART_DEFS = [
  {
    name: "Sylvia_Skin",
    buf: skin,
    color: [1, 1, 1, 1],
    shade: [0.91, 0.69, 0.65],
    toony: 0.72,
    shift: -0.1,
    tex: encodePng(32, 32, (x, y, w, h) => {
      const g = y / h;
      return [253 - g * 10, 224 - g * 12, 212 - g * 10, 255];
    }),
  },
  {
    name: "Sylvia_Face",
    buf: face,
    color: [1, 1, 1, 1],
    shade: [0.94, 0.72, 0.7],
    toony: 0.8,
    shift: -0.18,
    tex: encodePng(64, 64, (x, y, w, h) => {
      const u = x / w;
      const v = y / h;
      // Subtle cheek blush + soft lip tint on front (+Z -> u around 0.25)
      const dx1 = (u - 0.18) * 14;
      const dy1 = (v - 0.57) * 14;
      const dx2 = (u - 0.32) * 14;
      const dy2 = (v - 0.57) * 14;
      const blush = Math.exp(-(dx1 * dx1 + dy1 * dy1)) + Math.exp(-(dx2 * dx2 + dy2 * dy2));
      const mouth = Math.exp(-(((u - 0.25) * 28) ** 2) - (((v - 0.68) * 42) ** 2));
      return [
        253,
        226 - blush * 26 - mouth * 48,
        216 - blush * 22 - mouth * 42,
        255,
      ];
    }),
  },
  {
    name: "Sylvia_Eye",
    buf: eye,
    color: [1, 1, 1, 1],
    shade: [0.68, 0.35, 0.78],
    toony: 0.9,
    shift: 0,
    tex: encodePng(32, 32, (x, y, w, h) => {
      const dx = (x / w - 0.5) * 2;
      const dy = (y / h - 0.5) * 2;
      const r = Math.hypot(dx, dy);
      const spec = Math.hypot(dx - 0.28, dy + 0.3) < 0.24;
      if (spec) return [255, 255, 255, 255];
      if (r < 0.32) return [64, 24, 82, 255];
      return [186 - dy * 35, 78 + dy * 40, 206, 255];
    }),
  },
  {
    name: "Sylvia_Hair",
    buf: hair,
    color: [1, 1, 1, 1],
    shade: [0.82, 0.69, 0.48],
    toony: 0.65,
    shift: -0.05,
    tex: encodePng(32, 32, (x, y, w, h) => {
      const strand = Math.sin((x / w) * Math.PI * 10) * 8;
      const grad = (y / h) * 16;
      return [246 - grad + strand * 0.4, 224 - grad + strand * 0.4, 174 - grad + strand * 0.5, 255];
    }),
  },
  {
    name: "Sylvia_GlassesFrame",
    buf: glassFrame,
    color: [1, 1, 1, 1],
    shade: [0.55, 0.58, 0.66],
    toony: 0.5,
    shift: 0,
    tex: encodePng(16, 16, () => [216, 222, 232, 255]),
  },
  {
    name: "Sylvia_GlassesLens",
    buf: glassLens,
    color: [1, 1, 1, 0.52],
    shade: [0.52, 0.52, 0.72],
    toony: 0.5,
    shift: 0,
    alphaMode: "BLEND",
    tex: encodePng(16, 16, (x, y, w, h) => [156, 152, 206 - (y / h) * 24, 145]),
  },
  {
    name: "Sylvia_Choker",
    buf: choker,
    color: [1, 1, 1, 1],
    shade: [0.12, 0.12, 0.16],
    toony: 0.85,
    shift: 0,
    tex: encodePng(16, 16, () => [30, 31, 38, 255]),
  },
  {
    name: "Sylvia_Top",
    buf: topCloth,
    color: [1, 1, 1, 1],
    shade: [0.22, 0.24, 0.34],
    toony: 0.7,
    shift: -0.08,
    tex: encodePng(32, 32, (x, y, w, h) => {
      const v = y / h;
      const weave = ((x + y) % 2) * 3;
      return [54 - v * 8 + weave, 58 - v * 8 + weave, 74 - v * 8 + weave, 255];
    }),
  },
  {
    name: "Sylvia_Bottom",
    buf: bottomCloth,
    color: [1, 1, 1, 1],
    shade: [0.14, 0.15, 0.22],
    toony: 0.75,
    shift: -0.05,
    tex: encodePng(32, 32, (x, y, w, h) => {
      const pleat = Math.sin((x / w) * Math.PI * 16) * 6;
      return [34 + pleat, 36 + pleat, 46 + pleat, 255];
    }),
  },
  {
    name: "Sylvia_Shoes",
    buf: shoes,
    color: [1, 1, 1, 1],
    shade: [0.1, 0.11, 0.15],
    toony: 0.75,
    shift: -0.05,
    tex: encodePng(16, 16, () => [28, 30, 38, 255]),
  },
];

// --- Pack binary GLB buffer ---
const binParts = [];
let byteOffset = 0;
function appendBuffer(buf) {
  const pad = (4 - (buf.length % 4)) % 4;
  const padded = pad ? Buffer.concat([buf, Buffer.alloc(pad)]) : buf;
  const offset = byteOffset;
  binParts.push(padded);
  byteOffset += padded.length;
  return { byteOffset: offset, byteLength: buf.length };
}

const bufferViews = [];
const accessors = [];
const images = [];
const textures = [];
const materials = [];
const primitives = [];

function addAccessor(typedArray, componentType, type, count, minMax = false) {
  const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
  const { byteOffset: off, byteLength: len } = appendBuffer(raw);
  const viewIdx = bufferViews.length;
  bufferViews.push({ buffer: 0, byteOffset: off, byteLength: len });
  const acc = { bufferView: viewIdx, componentType, count, type };
  if (minMax) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < typedArray.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (typedArray[i + k] < min[k]) min[k] = typedArray[i + k];
        if (typedArray[i + k] > max[k]) max[k] = typedArray[i + k];
      }
    }
    acc.min = min;
    acc.max = max;
  }
  const idx = accessors.length;
  accessors.push(acc);
  return idx;
}

for (const part of PART_DEFS) {
  // Image & Texture
  const imgSlice = appendBuffer(part.tex);
  const imgViewIdx = bufferViews.length;
  bufferViews.push({ buffer: 0, byteOffset: imgSlice.byteOffset, byteLength: imgSlice.byteLength });
  const imgIdx = images.length;
  images.push({ bufferView: imgViewIdx, mimeType: "image/png" });
  const texIdx = textures.length;
  textures.push({ source: imgIdx, sampler: 0 });

  const matIdx = materials.length;
  materials.push({
    name: part.name,
    pbrMetallicRoughness: {
      baseColorFactor: part.color,
      baseColorTexture: { index: texIdx },
      metallicFactor: 0,
      roughnessFactor: 0.9,
    },
    alphaMode: part.alphaMode ?? "OPAQUE",
    doubleSided: part.name === "Sylvia_Hair" || part.name === "Sylvia_Bottom",
    extensions: {
      VRMC_materials_mtoon: {
        specVersion: "1.0",
        transparentWithZWrite: false,
        renderQueueOffsetNumber: part.alphaMode === "BLEND" ? 1 : 0,
        shadeColorFactor: part.shade,
        shadingShiftFactor: part.shift,
        shadingToonyFactor: part.toony,
        giEqualizationFactor: 0.85,
        matcapFactor: [0, 0, 0],
        rimLightingMixFactor: 0.5,
        parametricRimColorFactor: [0.15, 0.16, 0.2],
        parametricRimFresnelPowerFactor: 5,
        parametricRimLiftFactor: 0.05,
        outlineWidthMode: "worldCoordinates",
        outlineWidthFactor: 0.002,
        outlineColorFactor: [0.12, 0.1, 0.14],
        outlineLightingMixFactor: 0.5,
      },
    },
  });

  const posAcc = addAccessor(new Float32Array(part.buf.positions), 5126, "VEC3", part.buf.positions.length / 3, true);
  const normAcc = addAccessor(new Float32Array(part.buf.normals), 5126, "VEC3", part.buf.normals.length / 3);
  const uvAcc = addAccessor(new Float32Array(part.buf.uvs), 5126, "VEC2", part.buf.uvs.length / 2);
  const jointAcc = addAccessor(new Uint16Array(part.buf.joints), 5123, "VEC4", part.buf.joints.length / 4);
  const weightAcc = addAccessor(new Float32Array(part.buf.weights), 5126, "VEC4", part.buf.weights.length / 4);
  const idxAcc = addAccessor(new Uint32Array(part.buf.indices), 5125, "SCALAR", part.buf.indices.length);

  primitives.push({
    attributes: {
      POSITION: posAcc,
      NORMAL: normAcc,
      TEXCOORD_0: uvAcc,
      JOINTS_0: jointAcc,
      WEIGHTS_0: weightAcc,
    },
    indices: idxAcc,
    material: matIdx,
  });
}

// Inverse bind matrices for 22 bones (column-major 4x4)
const ibm = new Float32Array(BONES.length * 16);
for (let i = 0; i < BONES.length; i++) {
  const o = i * 16;
  ibm[o + 0] = 1;
  ibm[o + 5] = 1;
  ibm[o + 10] = 1;
  ibm[o + 12] = -BONE_WORLD[i][0];
  ibm[o + 13] = -BONE_WORLD[i][1];
  ibm[o + 14] = -BONE_WORLD[i][2];
  ibm[o + 15] = 1;
}
const ibmAcc = addAccessor(ibm, 5126, "MAT4", BONES.length);

// Build glTF nodes: 0..21 are skeleton bones, 22 is skinned Body mesh
const nodes = BONES.map((b, i) => {
  const children = [];
  for (let c = 0; c < BONES.length; c++) {
    if (BONES[c].parent === i) children.push(c);
  }
  const node = { name: b.name, translation: b.t };
  if (children.length) node.children = children;
  return node;
});
const meshNodeIdx = nodes.length;
nodes.push({ name: "SylviaBody", mesh: 0, skin: 0 });

const humanBones = {};
for (let i = 0; i < BONES.length; i++) {
  humanBones[BONES[i].name] = { node: i };
}

const gltf = {
  asset: { version: "2.0", generator: "Sylvia VRM Studio Fallback Generator" },
  extensionsUsed: ["VRMC_vrm", "VRMC_materials_mtoon"],
  scene: 0,
  scenes: [{ nodes: [0, meshNodeIdx] }],
  nodes,
  meshes: [{ name: "Sylvia", primitives }],
  skins: [{ inverseBindMatrices: ibmAcc, skeleton: 0, joints: BONES.map((_, i) => i) }],
  samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
  images,
  textures,
  materials,
  accessors,
  bufferViews,
  buffers: [{ byteLength: byteOffset }],
  extensions: {
    VRMC_vrm: {
      specVersion: "1.0",
      meta: {
        name: "Sylvia",
        version: "1.0",
        authors: ["Sylvia VRM Studio"],
        licenseUrl: "https://vrm.dev/licenses/1.0/",
        avatarPermission: "everyone",
        commercialUsage: "personalNonProfit",
        creditNotation: "unnecessary",
        modification: "allowModification",
      },
      humanoid: { humanBones },
      lookAt: {
        offsetFromHeadBone: [0, 0.06, 0],
        type: "bone",
        rangeMapHorizontalInner: { inputMaxValue: 90, outputScale: 10 },
        rangeMapHorizontalOuter: { inputMaxValue: 90, outputScale: 10 },
        rangeMapVerticalDown: { inputMaxValue: 90, outputScale: 10 },
        rangeMapVerticalUp: { inputMaxValue: 90, outputScale: 10 },
      },
      expressions: { preset: {}, custom: {} },
    },
  },
};

const jsonStr = JSON.stringify(gltf);
const jsonRaw = Buffer.from(jsonStr, "utf8");
const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
const jsonChunk = Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]);
const binChunk = Buffer.concat(binParts);

const totalLength = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
const header = Buffer.alloc(12);
header.write("glTF", 0, 4, "ascii");
header.writeUInt32LE(2, 4);
header.writeUInt32LE(totalLength, 8);

const jsonHdr = Buffer.alloc(8);
jsonHdr.writeUInt32LE(jsonChunk.length, 0);
jsonHdr.write("JSON", 4, 4, "ascii");

const binHdr = Buffer.alloc(8);
binHdr.writeUInt32LE(binChunk.length, 0);
binHdr.write("BIN\0", 4, 4, "ascii");

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, Buffer.concat([header, jsonHdr, jsonChunk, binHdr, binChunk]));
console.log(`Generated ${outPath} (${totalLength} bytes)`);
