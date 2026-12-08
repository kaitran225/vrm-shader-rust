const COMPONENT = {
  5126: { size: 4, read: (b, o) => b.readFloatLE(o) },
  5123: { size: 2, read: (b, o) => b.readUInt16LE(o) },
  5125: { size: 4, read: (b, o) => b.readUInt32LE(o) },
};

function readAccessor(json, bin, accessorIndex) {
  const acc = json.accessors[accessorIndex];
  if (!acc) throw new Error(`accessor ${accessorIndex} missing`);
  const bv = json.bufferViews[acc.bufferView];
  const byteOffset = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const comp = COMPONENT[acc.componentType];
  if (!comp) throw new Error(`componentType ${acc.componentType}`);
  const stride = bv.byteStride || comp.size * (acc.type === "VEC3" ? 3 : acc.type === "VEC2" ? 2 : 1);
  const count = acc.count;
  const elem = acc.type === "VEC3" ? 3 : acc.type === "VEC2" ? 2 : 1;
  /** @type {number[][]} */
  const out = [];
  for (let i = 0; i < count; i++) {
    const base = byteOffset + i * stride;
    const row = [];
    for (let c = 0; c < elem; c++) {
      const off = base + c * comp.size;
      row.push(comp.read(bin, off));
    }
    out.push(row);
  }
  return out;
}

function barycentric(u, v, u0, u1, u2) {
  const [uA, vA] = u0;
  const [uB, vB] = u1;
  const [uC, vC] = u2;
  const denom = (vB - vC) * (uA - uC) + (uC - uB) * (vA - vC);
  if (Math.abs(denom) < 1e-12) return null;
  const w1 = ((vB - vC) * (u - uC) + (uC - uB) * (v - vC)) / denom;
  const w2 = ((vC - vA) * (u - uC) + (uA - uC) * (v - vC)) / denom;
  const w3 = 1 - w1 - w2;
  if (w1 < -1e-4 || w2 < -1e-4 || w3 < -1e-4) return null;
  return [w1, w2, w3];
}

function interp3(a, b, c, w) {
  return [
    a[0] * w[0] + b[0] * w[1] + c[0] * w[2],
    a[1] * w[0] + b[1] * w[1] + c[1] * w[2],
    a[2] * w[0] + b[2] * w[1] + c[2] * w[2],
  ];
}

export function bakeSurfaceMapsForImage(json, bin, imageIndex, width, height) {
  /** @type {number[]} */
  const textureIndices = new Set();
  for (let t = 0; t < (json.textures ?? []).length; t++) {
    if (json.textures[t]?.source === imageIndex) textureIndices.add(t);
  }
  /** @type {number[]} */
  const materialIndices = [];
  json.materials?.forEach((mat, mi) => {
    const idx = mat.pbrMetallicRoughness?.baseColorTexture?.index;
    if (typeof idx === "number" && textureIndices.has(idx)) materialIndices.push(mi);
  });

  const posOut = new Float32Array(width * height * 3);
  const nrmOut = new Float32Array(width * height * 3);
  posOut.fill(NaN);
  nrmOut.fill(NaN);

  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (!materialIndices.includes(prim.material)) continue;
      const pos = readAccessor(json, bin, prim.attributes.POSITION);
      const uv = readAccessor(json, bin, prim.attributes.TEXCOORD_0);
      const nrm = prim.attributes.NORMAL != null ? readAccessor(json, bin, prim.attributes.NORMAL) : null;

      /** @type {number[][]} */
      const tris = [];
      if (prim.indices != null) {
        const idx = readAccessor(json, bin, prim.indices);
        for (let i = 0; i < idx.length; i += 3) {
          tris.push([idx[i][0], idx[i + 1][0], idx[i + 2][0]]);
        }
      } else {
        for (let i = 0; i < pos.length; i += 3) tris.push([i, i + 1, i + 2]);
      }

      for (const [i0, i1, i2] of tris) {
        const u0 = uv[i0];
        const u1 = uv[i1];
        const u2 = uv[i2];
        const minU = Math.min(u0[0], u1[0], u2[0]);
        const maxU = Math.max(u0[0], u1[0], u2[0]);
        const minV = Math.min(u0[1], u1[1], u2[1]);
        const maxV = Math.max(u0[1], u1[1], u2[1]);
        const x0 = Math.max(0, Math.floor(minU * width));
        const x1 = Math.min(width - 1, Math.ceil(maxU * width));
        const y0 = Math.max(0, Math.floor((1 - maxV) * height));
        const y1 = Math.min(height - 1, Math.ceil((1 - minV) * height));

        for (let py = y0; py <= y1; py++) {
          for (let px = x0; px <= x1; px++) {
            const u = (px + 0.5) / width;
            const v = 1 - (py + 0.5) / height;
            const w = barycentric(u, v, u0, u1, u2);
            if (!w) continue;
            const o = (py * width + px) * 3;
            const p = interp3(pos[i0], pos[i1], pos[i2], w);
            posOut[o] = p[0];
            posOut[o + 1] = p[1];
            posOut[o + 2] = p[2];
            if (nrm) {
              const n = interp3(nrm[i0], nrm[i1], nrm[i2], w);
              const len = Math.hypot(n[0], n[1], n[2]) || 1;
              nrmOut[o] = n[0] / len;
              nrmOut[o + 1] = n[1] / len;
              nrmOut[o + 2] = n[2] / len;
            }
          }
        }
      }
    }
  }

  return { position: posOut, normal: nrmOut };
}

function sub3(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function len3(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

function uvStretch(p0, p1, p2, u0, u1, u2) {
  const e1 = sub3(p1, p0);
  const e2 = sub3(p2, p0);
  const du1 = u1[0] - u0[0];
  const dv1 = u1[1] - u0[1];
  const du2 = u2[0] - u0[0];
  const dv2 = u2[1] - u0[1];
  const det = du1 * dv2 - du2 * dv1;
  if (Math.abs(det) < 1e-12) return 1;
  const inv = 1 / det;
  const pu = [
    (e1[0] * dv2 - e2[0] * dv1) * inv,
    (e1[1] * dv2 - e2[1] * dv1) * inv,
    (e1[2] * dv2 - e2[2] * dv1) * inv,
  ];
  const pv = [
    (e2[0] * du1 - e1[0] * du2) * inv,
    (e2[1] * du1 - e1[1] * du2) * inv,
    (e2[2] * du1 - e1[2] * du2) * inv,
  ];
  const su = len3(pu);
  const sv = len3(pv);
  const lo = Math.min(su, sv);
  const hi = Math.max(su, sv);
  if (lo < 1e-8) return 8;
  return hi / lo;
}

function bendColor(ratio) {
  const t = Math.min(1, Math.max(0, (ratio - 1) / 3));
  const r = Math.round(40 + t * 215);
  const g = Math.round(180 - t * 140);
  const b = Math.round(70 - t * 40);
  return [r, g, b];
}

export function bakeUvBendMap(json, bin, imageIndex, width, height) {
  const textureIndices = new Set();
  for (let t = 0; t < (json.textures ?? []).length; t++) {
    if (json.textures[t]?.source === imageIndex) textureIndices.add(t);
  }
  const materialIndices = [];
  json.materials?.forEach((mat, mi) => {
    const idx = mat.pbrMetallicRoughness?.baseColorTexture?.index;
    if (typeof idx === "number" && textureIndices.has(idx)) materialIndices.push(mi);
  });

  const out = Buffer.alloc(width * height * 4);
  const grid = 48;

  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (!materialIndices.includes(prim.material)) continue;
      const pos = readAccessor(json, bin, prim.attributes.POSITION);
      const uv = readAccessor(json, bin, prim.attributes.TEXCOORD_0);
      const tris = [];
      if (prim.indices != null) {
        const idx = readAccessor(json, bin, prim.indices);
        for (let i = 0; i < idx.length; i += 3) {
          tris.push([idx[i][0], idx[i + 1][0], idx[i + 2][0]]);
        }
      } else {
        for (let i = 0; i < pos.length; i += 3) tris.push([i, i + 1, i + 2]);
      }

      for (const [i0, i1, i2] of tris) {
        const u0 = uv[i0];
        const u1 = uv[i1];
        const u2 = uv[i2];
        const ratio = uvStretch(pos[i0], pos[i1], pos[i2], u0, u1, u2);
        const [cr, cg, cb] = bendColor(ratio);
        const minU = Math.min(u0[0], u1[0], u2[0]);
        const maxU = Math.max(u0[0], u1[0], u2[0]);
        const minV = Math.min(u0[1], u1[1], u2[1]);
        const maxV = Math.max(u0[1], u1[1], u2[1]);
        const x0 = Math.max(0, Math.floor(minU * width));
        const x1 = Math.min(width - 1, Math.ceil(maxU * width));
        const y0 = Math.max(0, Math.floor((1 - maxV) * height));
        const y1 = Math.min(height - 1, Math.ceil((1 - minV) * height));

        for (let py = y0; py <= y1; py++) {
          for (let px = x0; px <= x1; px++) {
            const u = (px + 0.5) / width;
            const v = 1 - (py + 0.5) / height;
            const w = barycentric(u, v, u0, u1, u2);
            if (!w) continue;
            const p = interp3(pos[i0], pos[i1], pos[i2], w);
            const fx = Math.abs((p[0] * grid) % 1);
            const fy = Math.abs((p[1] * grid) % 1);
            const fz = Math.abs((p[2] * grid) % 1);
            const line = fx < 0.08 || fy < 0.08 || fz < 0.08 || fx > 0.92 || fy > 0.92 || fz > 0.92;
            const o = (py * width + px) * 4;
            if (line) {
              out[o] = 16;
              out[o + 1] = 16;
              out[o + 2] = 20;
            } else {
              out[o] = cr;
              out[o + 1] = cg;
              out[o + 2] = cb;
            }
            out[o + 3] = 255;
          }
        }
      }
    }
  }

  return out;
}

export function triplanarCheckerRgb(position, normal, width, x, y, scale = 36) {
  const o = (y * width + x) * 3;
  const px = position[o];
  if (Number.isNaN(px)) return null;
  const py = position[o + 1];
  const pz = position[o + 2];
  let nx = 0;
  let ny = 1;
  let nz = 0;
  if (!Number.isNaN(normal[o])) {
    nx = normal[o];
    ny = normal[o + 1];
    nz = normal[o + 2];
  }
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  const az = Math.abs(nz);
  const sum = ax + ay + az + 1e-6;

  const chk = (a, b) => (Math.floor(a * scale) + Math.floor(b * scale)) & 1;

  const cYZ = chk(py, pz);
  const cXZ = chk(px, pz);
  const cXY = chk(px, py);
  const c = Math.round((cYZ * (ax / sum) + cXZ * (ay / sum) + cXY * (az / sum)) & 1);

  return c ? [32, 32, 42] : [238, 228, 210];
}