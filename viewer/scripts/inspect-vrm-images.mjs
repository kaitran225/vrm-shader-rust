import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const buf = fs.readFileSync(path.join(root, "model/Sylvia.vrm"));
const len = buf.readUInt32LE(12);
const json = JSON.parse(buf.toString("utf8", 20, 20 + len));
const binStart = 20 + len;

for (let i = 0; i < (json.images ?? []).length; i++) {
  const image = json.images[i];
  const bv = json.bufferViews[image.bufferView];
  const start = binStart + (bv.byteOffset ?? 0);
  const slice = buf.subarray(start, start + 20);
  const png = slice[0] === 0x89 && slice[1] === 0x50;
  const jpg = slice[0] === 0xff && slice[1] === 0xd8;
  console.log(
    i,
    "len",
    bv.byteLength,
    png ? "PNG" : jpg ? "JPEG" : `? ${slice.slice(0, 8).toString("hex")}`
  );
}