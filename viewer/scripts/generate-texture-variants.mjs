/**
 * Generate chooseable map variants per glTF image (VRMEditorTools Texture Color scope).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const texDir = path.join(root, "textures");
const imagesManifestPath = path.join(texDir, "images-manifest.json");
const outManifestPath = path.join(texDir, "variants-manifest.json");
const variantsRoot = path.join(texDir, "variants");

/** Skip VRoid 1×1 shader stubs (VRMEditorTools shows them but color variants are pointless). */
const MIN_BYTES_FOR_VARIANTS = 200;

/** @type {{ id: string, label: string, apply: (i: sharp.Sharp) => sharp.Sharp }}[] */
const PRESETS = [
  { id: "original", label: "Original", apply: (i) => i },
  {
    id: "vivid",
    label: "Vivid",
    apply: (i) => i.modulate({ saturation: 1.45, brightness: 1.05 }).linear(1.15, -8),
  },
  {
    id: "warm",
    label: "Warm",
    apply: (i) =>
      i
        .modulate({ saturation: 1.15, brightness: 1.05 })
        .tint({ r: 255, g: 153, b: 51, alpha: 0.2 }),
  },
  {
    id: "cool",
    label: "Cool",
    apply: (i) =>
      i
        .modulate({ saturation: 1.1 })
        .tint({ r: 51, g: 153, b: 255, alpha: 0.18 }),
  },
  {
    id: "pastel",
    label: "Pastel",
    apply: (i) => i.modulate({ saturation: 0.75, brightness: 1.12 }),
  },
  {
    id: "grayscale",
    label: "Grayscale",
    apply: (i) => i.grayscale(),
  },
  {
    id: "sepia",
    label: "Sepia",
    apply: (i) => i.tint({ r: 112, g: 78, b: 42 }).modulate({ saturation: 0.85 }),
  },
  {
    id: "invert",
    label: "Invert",
    apply: (i) => i.negate({ alpha: false }),
  },
  {
    id: "night",
    label: "Night",
    apply: (i) => i.modulate({ brightness: 0.72, saturation: 0.9 }).tint({ r: 30, g: 40, b: 90, alpha: 0.25 }),
  },
];

if (!fs.existsSync(imagesManifestPath)) {
  console.error("Missing images-manifest.json — run: npm run textures");
  process.exit(1);
}

const imagesManifest = JSON.parse(fs.readFileSync(imagesManifestPath, "utf8"));

/** @type {Record<string, { label: string, sourceFile: string, baseColorMaterials: string[], variants: { id: string, label: string, file: string }[] }>} */
const outImages = {};

let skipped = 0;
for (const img of imagesManifest.images ?? []) {
  if (!img.file || img.bytes < MIN_BYTES_FOR_VARIANTS) {
    skipped++;
    continue;
  }
  const srcPath = path.join(texDir, img.file.replace(/\//g, path.sep));
  if (!fs.existsSync(srcPath)) continue;

  const key = String(img.imageIndex);
  const label = img.name ? `${img.name} [#${img.imageIndex}]` : `Image ${img.imageIndex}`;
  const dir = path.join(variantsRoot, "by_image", key);
  fs.mkdirSync(dir, { recursive: true });

  const variants = [];
  for (const preset of PRESETS) {
    const outName = `${preset.id}.png`;
    const outPath = path.join(dir, outName);
    const pipeline = preset.apply(sharp(srcPath));
    await pipeline.png({ compressionLevel: 6 }).toFile(outPath);
    const rel = path.relative(texDir, outPath).replace(/\\/g, "/");
    variants.push({ id: preset.id, label: preset.label, file: rel });
  }
  outImages[key] = {
    label,
    sourceFile: img.file,
    baseColorMaterials: img.baseColorMaterials ?? [],
    variants,
  };
  console.log("variants:", label, "→", variants.length);
}

const variantsManifest = {
  version: 2,
  note: "Keyed by glTF image index (VRMEditorTools Images list). Applying updates every material that uses that image as baseColor.",
  imageCount: Object.keys(outImages).length,
  skippedShaderStubs: skipped,
  images: outImages,
  materials: {},
};

fs.writeFileSync(outManifestPath, JSON.stringify(variantsManifest, null, 2));
console.log("\nWrote", outManifestPath, `(${Object.keys(outImages).length} images)`);