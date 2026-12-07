import fs from "node:fs";
import {
  imageExtension as editorImageExtension,
  loadAllImages,
  parseGlb as parseGlbEditor,
  textureSourceImageIndex,
} from "./vrm-editor-parser.mjs";

export { textureSourceImageIndex, loadAllImages };

/**
 * @param {Buffer} buffer
 */
export function parseGlb(buffer) {
  const { json, binChunk, binStart } = parseGlbEditor(buffer);
  return { json, binStart, binChunk, buffer };
}

/**
 * @param {Buffer} buffer
 * @param {number} binStart legacy; ignored when binChunk provided
 * @param {object} json
 * @param {number} imageIndex
 * @param {Buffer} [binChunk]
 */
export function readImageBytes(buffer, binStart, json, imageIndex, binChunk) {
  const chunk =
    binChunk ??
    buffer.subarray(
      binStart,
      binStart + (json.buffers?.[0]?.byteLength ?? buffer.length - binStart)
    );
  const embedded = loadAllImages(json, chunk);
  const entry = embedded[imageIndex];
  if (!entry) throw new Error(`images[${imageIndex}] missing`);
  if (entry.uri) throw new Error(`External image URI not supported: ${entry.uri}`);
  return entry.bytes;
}

export function imageExtension(bytes) {
  return editorImageExtension(bytes);
}

/** @param {string} name */
export function materialBase(name) {
  return (name ?? "")
    .replace(/\s*\(Instance\)\s*$/i, "")
    .replace(/\s*\(Outline\)\s*$/i, "");
}

export function safeFileStem(name) {
  return materialBase(name).replace(/[^\w.-]+/g, "_");
}