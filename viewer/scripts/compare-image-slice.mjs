import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const buf = fs.readFileSync(path.join(root, "model/Sylvia.vrm"));
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.toString("utf8", 20, 20 + jsonLen));
const binStart = 20 + jsonLen + 8;

let needScan = 0;
for (let i = 0; i < json.images.length; i++) {
  const bv = json.bufferViews[json.images[i].bufferView];
  const raw = buf.subarray(binStart + bv.byteOffset, binStart + bv.byteOffset + bv.byteLength);
  const directOk = raw[0] === 0x89 && raw[1] === 0x50;
  if (!directOk) needScan++;
}
console.log("Images needing PNG scan (no header at byte 0 of view):", needScan, "/", json.images.length);