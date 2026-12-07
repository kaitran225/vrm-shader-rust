/**
 * Optional: build synthetic shade PNGs only when --force and shade === map in manifest.
 * VRoid usually bakes the same image for map + shadeMultiply; forcing a darkened copy often looks wrong.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const force = process.argv.includes("--force");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const texDir = path.join(root, "textures");
const manifestPath = path.join(texDir, "manifest.json");

if (!fs.existsSync(manifestPath)) {
  console.error("Missing textures/manifest.json — run extract-vrm-textures.mjs first.");
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

if (!force) {
  console.log(
    "Skip synthetic shade (VRoid uses same image for map + shade).",
    "Pass --force to darken copies anyway."
  );
  process.exit(0);
}

let generated = 0;
for (const [matBase, entry] of Object.entries(manifest.materials ?? {})) {
  if (!entry.map || entry.shadeMultiply !== entry.map) continue;
  const mapPath = path.join(texDir, entry.map);
  if (!fs.existsSync(mapPath)) continue;
  const shadeName = entry.map.replace(/_map\.(png|jpe?g)$/i, "_shade_synthetic.png");
  await sharp(mapPath)
    .modulate({ brightness: 0.72, saturation: 0.88 })
    .linear(0.85, -8)
    .png({ compressionLevel: 6 })
    .toFile(path.join(texDir, shadeName));
  entry.shadeMultiply = shadeName;
  generated++;
  console.log("synthetic shade:", matBase, "→", shadeName);
}

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`Generated ${generated} synthetic shade file(s).`);