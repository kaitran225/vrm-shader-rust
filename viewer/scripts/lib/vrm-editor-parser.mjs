/**
 * GLB image extraction aligned with cecil-tools/VRMEditorTools VRMParser.loadImages
 * (BIN chunk slice via bufferViews — not file-relative offsets on the whole GLB).
 * @see E:\sylvia\_ref\VRMEditorTools\app\src\module\VRMParser.ts
 */

const IS_LITTLE_ENDIAN = true;
const HEADER_MAGIC = 0x46546c67;
const CHUNK_TYPE_JSON = 0x4e4f534a;
const CHUNK_TYPE_BIN = 0x004e4942;
const CHUNK_HEADER_SIZE = 12;
const CHUNK_LENGTH_SIZE = 4;
const CHUNK_TYPE_SIZE = 4;

/**
 * @param {Buffer} buffer
 */
export function parseGlb(buffer) {
  if (buffer.length < 12) throw new Error("GLB too small");
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const magic = view.getUint32(0, IS_LITTLE_ENDIAN);
  if (magic !== HEADER_MAGIC) throw new Error("Not a GLB file");

  const chunk0Offset = CHUNK_HEADER_SIZE;
  const chunk0 = readChunk(view, CHUNK_TYPE_JSON, chunk0Offset);
  const jsonText = new TextDecoder("utf8").decode(chunk0.chunkData);
  const json = JSON.parse(jsonText);

  const chunk1Offset =
    CHUNK_HEADER_SIZE + CHUNK_LENGTH_SIZE + CHUNK_TYPE_SIZE + chunk0.chunkLength;
  const chunk1 = readChunk(view, CHUNK_TYPE_BIN, chunk1Offset);
  const binChunk = Buffer.from(chunk1.chunkData);

  return { json, binChunk, binStart: chunk1Offset + CHUNK_LENGTH_SIZE + CHUNK_TYPE_SIZE };
}

/**
 * @param {DataView} view
 * @param {number} expectedType
 * @param {number} offset
 */
function readChunk(view, expectedType, offset) {
  const chunkLength = view.getUint32(offset, IS_LITTLE_ENDIAN);
  const chunkType = view.getUint32(offset + CHUNK_LENGTH_SIZE, IS_LITTLE_ENDIAN);
  if (chunkType !== expectedType) {
    throw new Error(`Expected chunk 0x${expectedType.toString(16)}, got 0x${chunkType.toString(16)}`);
  }
  const dataStart = offset + CHUNK_LENGTH_SIZE + CHUNK_TYPE_SIZE;
  const chunkData = new Uint8Array(view.buffer, view.byteOffset + dataStart, chunkLength);
  return { chunkLength, chunkData };
}

/**
 * @param {object} json
 * @param {Buffer} binChunk
 * @returns {Array<{ imageIndex: number, index: number, name?: string, mimeType?: string, bytes: Buffer, uri?: string }>}
 */
export function loadAllImages(json, binChunk) {
  const list = json.images ?? [];
  /** @type {ReturnType<typeof loadAllImages>} */
  const images = [];
  for (let imgIdx = 0; imgIdx < list.length; imgIdx++) {
    const v = list[imgIdx];
    if (v.uri) {
      images.push({
        imageIndex: imgIdx,
        index: -1,
        name: v.name,
        mimeType: v.mimeType,
        bytes: Buffer.alloc(0),
        uri: v.uri,
      });
      continue;
    }
    const bufferView = json.bufferViews[v.bufferView];
    if (!bufferView) throw new Error(`images[${imgIdx}] bufferView ${v.bufferView} missing`);
    const start = bufferView.byteOffset ?? 0;
    const end = start + bufferView.byteLength;
    const bytes = Buffer.from(binChunk.subarray(start, end));
    images.push({
      imageIndex: imgIdx,
      index: v.bufferView,
      name: v.name,
      mimeType: v.mimeType,
      bytes,
    });
  }
  return images;
}

/** @param {Buffer} bytes */
export function imageExtension(bytes, mimeType) {
  if (mimeType?.includes("jpeg")) return "jpg";
  if (mimeType?.includes("png")) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "png";
  return "bin";
}

/**
 * @param {object} json
 * @param {number} textureIndex
 */
export function textureSourceImageIndex(json, textureIndex) {
  if (textureIndex == null || textureIndex < 0) return null;
  const tex = json.textures?.[textureIndex];
  if (!tex || tex.source == null) return null;
  return tex.source;
}

/**
 * @param {object} json
 * @param {object} mat
 * @param {number} materialIndex
 */
/**
 * Materials whose baseColor (or VRM0 _MainTex) uses this glTF image index.
 * Port of VRMParser.getMaterialsUsingImage.
 * @param {object} json
 * @param {number} targetImgIdx
 */
export function getMaterialsUsingImage(json, targetImgIdx) {
  if (targetImgIdx < 0 || !json.materials) return [];
  const textureIndices = new Set();
  for (let tIdx = 0; tIdx < (json.textures ?? []).length; tIdx++) {
    if (json.textures[tIdx]?.source === targetImgIdx) textureIndices.add(tIdx);
  }
  /** @type {number[]} */
  const materialIndices = [];
  json.materials.forEach((mat, mIdx) => {
    const baseTex = mat.pbrMetallicRoughness?.baseColorTexture?.index;
    if (typeof baseTex === "number" && textureIndices.has(baseTex)) {
      materialIndices.push(mIdx);
      return;
    }
    const v0 = vrm0MainTextureIndex(json, mat, mIdx);
    if (v0 != null && textureIndices.has(v0)) materialIndices.push(mIdx);
  });
  return materialIndices;
}

/**
 * All material+role slots that reference an image (TabMaterials-style layers).
 * @param {object} json
 */
export function listMaterialTextureLayers(json) {
  /** @type {Array<{ materialIndex: number, materialName: string, role: string, textureIndex: number, imageIndex: number, imageName?: string }>} */
  const layers = [];
  const add = (mi, name, role, texIdx) => {
    if (texIdx == null || texIdx < 0) return;
    const imgIdx = textureSourceImageIndex(json, texIdx);
    const img = imgIdx != null ? json.images?.[imgIdx] : null;
    layers.push({
      materialIndex: mi,
      materialName: name,
      role,
      textureIndex: texIdx,
      imageIndex: imgIdx,
      imageName: img?.name,
    });
  };
  for (let mi = 0; mi < (json.materials ?? []).length; mi++) {
    const mat = json.materials[mi];
    const name = mat.name ?? `mat_${mi}`;
    const pbr = mat.pbrMetallicRoughness ?? {};
    const mtoon = mat.extensions?.VRMC_materials_mtoon;
    add(mi, name, "baseColor", pbr.baseColorTexture?.index ?? vrm0MainTextureIndex(json, mat, mi));
    add(mi, name, "normal", mat.normalTexture?.index);
    add(mi, name, "emissive", mat.emissiveTexture?.index);
    if (mtoon) {
      add(mi, name, "shadeMultiply", mtoon.shadeMultiplyTexture?.index);
      add(mi, name, "matcap", mtoon.matcapTexture?.index);
      add(mi, name, "rimMultiply", mtoon.rimMultiplyTexture?.index);
      add(mi, name, "outlineWidthMultiply", mtoon.outlineWidthMultiplyTexture?.index);
      add(mi, name, "shadingShift", mtoon.shadingShiftTexture?.index);
      add(mi, name, "uvAnimationMask", mtoon.uvAnimationMaskTexture?.index);
    }
  }
  return layers;
}

/**
 * Retexture UI rows: baseColor per material (VRMEditor Materials tab, without normal).
 * @param {object} json
 */
export function listVRMEditorMaterialTextureUi(json) {
  /** @type {Array<{ materialIndex: number, materialName: string, role: 'baseColor', textureIndex: number, imageIndex: number | null, imageName?: string }>} */
  const rows = [];
  const images = json.images ?? [];

  for (let mi = 0; mi < (json.materials ?? []).length; mi++) {
    const mat = json.materials[mi];
    const name = mat.name ?? `mat_${mi}`;
    const pbr = mat.pbrMetallicRoughness ?? {};

    let baseTex = pbr.baseColorTexture?.index;
    if (baseTex == null) baseTex = vrm0MainTextureIndex(json, mat, mi);
    if (typeof baseTex === "number") {
      const imageIndex = textureSourceImageIndex(json, baseTex);
      rows.push({
        materialIndex: mi,
        materialName: name,
        role: "baseColor",
        textureIndex: baseTex,
        imageIndex,
        imageName: imageIndex != null ? images[imageIndex]?.name : undefined,
      });
    }
  }
  return rows;
}

export function vrm0MainTextureIndex(json, mat, materialIndex) {
  const ext =
    json.extensions?.VRM ??
    json.extensions?.VRMC_vrm?.legacyVrm0 ??
    null;
  const props = ext?.materialProperties;
  if (!props) return null;
  const mp = Array.isArray(props)
    ? props.find((p) => p.name === mat.name) ?? props[materialIndex]
    : props[materialIndex];
  const idx = mp?.textureProperties?._MainTex;
  return typeof idx === "number" && idx >= 0 ? idx : null;
}