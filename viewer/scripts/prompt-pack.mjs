#!/usr/bin/env node
// Writes a ready-to-use authoring pack for an image-generation agent.
//
//   node scripts/prompt-pack.mjs --material N00_002_01_Tops_01_CLOTH_01 --style "ivory lace dress"
//   node scripts/prompt-pack.mjs --all
//
// Output: textures/exchange/<imageIndex>/prompt.md
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const TEXTURES = join(ROOT, "textures");
const EXCHANGE = join(TEXTURES, "exchange");

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1] ?? fallback;
}
const flag = (name) => process.argv.includes(`--${name}`);
const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback);

const images = readJson(join(TEXTURES, "images-manifest.json"), { images: [], layers: [] });

function baseColorLayers() {
  return (images.layers ?? []).filter((layer) => layer.role === "baseColor");
}

function resolveTargets(query) {
  const layers = baseColorLayers();
  if (!query) return layers;
  const lower = query.toLowerCase();
  const exact = layers.filter((layer) => layer.material.toLowerCase() === lower);
  if (exact.length) return exact;
  const partial = layers.filter((layer) => layer.material.toLowerCase().includes(lower));
  if (partial.length) return partial;
  throw new Error(`No baseColor layer matches "${query}".`);
}

async function packFor(layer, style) {
  const image = (images.images ?? []).find((entry) => entry.imageIndex === layer.imageIndex);
  const embeddedPath = image?.file ? join(TEXTURES, image.file) : null;
  let size = [2048, 2048];
  if (embeddedPath && existsSync(embeddedPath)) {
    const meta = await sharp(embeddedPath).metadata();
    if (meta.width && meta.height) size = [meta.width, meta.height];
  }

  const uvBase = join("textures", "uv-bases", "by_image", String(layer.imageIndex));
  const rel = (path) => path.replaceAll("\\", "/");
  const files = {
    paintBase: rel(join(uvBase, "paint-base.png")),
    template: rel(join(uvBase, "template.png")),
    mask: rel(join(uvBase, "mask.png")),
    embedded: image?.file ? rel(join("textures", image.file)) : "",
  };
  const materials = image?.baseColorMaterials ?? [layer.material];
  const styleSlot = style || "<free text: trench coat, tiered dress, cropped jacket, …>";

  const header = {
    imageIndex: layer.imageIndex,
    materials,
    size,
    style: styleSlot,
    references: files,
    register: `node viewer/scripts/exchange-texture.mjs --material ${layer.material} --in <png> --variant <id> --style "${style || "free text"}"`,
  };

  return `# Texture pack — image #${layer.imageIndex}

\`\`\`json
${JSON.stringify(header, null, 2)}
\`\`\`

## Look at these first
1. \`${files.paintBase}\` — the authoring canvas; paint here.
2. \`${files.template}\` — UV wireframe; shows which island is sleeve, hem, lapel.
3. \`${files.mask}\` — white = paintable area.
4. \`${files.embedded}\` — the current texture, for seam and scale reference.

## Hard rules
- Output exactly **${size[0]}×${size[1]}** PNG (or WebP), same pixel grid as the paint base.
- Paint **only** inside the mask; outside stays transparent or the base colour.
- No baked lighting, shadows, rim light or outlines — the shader adds those.
- Full replacement: do not recolour the original; paint the design from scratch.
- Keep continuous motifs across island borders; seams are the usual failure.
- Silhouette, hem length and mesh do not change. Style lives in panels, trims, prints, colour blocking, fabric language.

## Style
Target: **${styleSlot}**

Prompts to adapt:
1. *Literal* — "flat-lay garment texture, ${styleSlot}, top-down, no mannequin, no lighting, isolated on transparent background, ${size[0]}px square, colour-accurate albedo".
2. *Technical* — "seamless apparel albedo sheet for a ${styleSlot}, callouts for cuffs, collar and hem trim, flat vector shading, no gradients".
3. *Painterly* — "hand-painted anime garment texture, ${styleSlot}, soft fabric folds expressed as colour only, crisp trims, matte finish".

## Register it
\`\`\`powershell
${header.register}
\`\`\`

Then pick it in the app: UV → Material → Texture.

## Check before registering
- [ ] exact size, PNG, alpha preserved
- [ ] nothing outside the mask
- [ ] no lighting baked in
- [ ] motif continues across seams
- [ ] reads as \`${styleSlot}\` at full-body distance
`;
}

async function main() {
  const query = arg("material");
  const style = arg("style", "");
  const all = flag("all");
  const layers = resolveTargets(all ? null : query);
  if (!layers.length) throw new Error("No targets.");
  for (const layer of layers) {
    const dir = join(EXCHANGE, String(layer.imageIndex));
    mkdirSync(dir, { recursive: true });
    const text = await packFor(layer, style);
    const path = join(dir, "prompt.md");
    writeFileSync(path, text);
    console.log(`wrote ${path.replaceAll("\\", "/")}`);
  }
}

main().catch((error) => {
  console.error(String(error?.message ?? error));
  process.exit(1);
});
