// Exchangeable garment textures: a variant is a whole design painted on an existing
// UV layout, so one mesh can read as a coat, a dress or a jacket without new geometry.
// See docs/TEXTURE_EXCHANGE.md for the authoring contract.

const INDEX_PATH = "exchange/index.json";

function withSlash(base) {
  return base?.endsWith("/") ? base : `${base ?? "/textures"}/`;
}

export async function loadExchangeIndex(baseUrl = "/textures") {
  try {
    const response = await fetch(`${withSlash(baseUrl)}${INDEX_PATH}`, { cache: "no-store" });
    if (!response.ok) return { version: 1, variants: [] };
    const data = await response.json();
    return { version: data.version ?? 1, variants: Array.isArray(data.variants) ? data.variants : [] };
  } catch {
    return { version: 1, variants: [] };
  }
}

function layerKey(layer) {
  return `${layer.imageIndex}:${layer.role}:${layer.material}`;
}

/** Base-colour layers joined with the exchange variants that target their image. */
export function listExchangeTargets(studio, index = { variants: [] }) {
  const layers = (studio?.imagesManifest?.layers ?? []).filter((layer) => layer.role === "baseColor");
  return layers.map((layer) => ({
    key: layerKey(layer),
    material: layer.material,
    imageIndex: layer.imageIndex,
    label: layer.label,
    expectedSize: sizeForVariant(index, layer.imageIndex) ?? null,
    variants: (index.variants ?? []).filter((variant) => variant.imageIndex === layer.imageIndex),
  }));
}

function sizeForVariant(index, imageIndex) {
  const variant = (index.variants ?? []).find((entry) => entry.imageIndex === imageIndex && entry.size);
  return variant?.size ?? null;
}

export function exchangeFiles(baseUrl, variant) {
  const base = withSlash(baseUrl);
  return {
    url: `${base}exchange/${variant.file}`,
    thumb: `${base}exchange/${variant.thumb ?? variant.file}`,
  };
}

/**
 * Client-side check before uploading: PNG/WebP and, when the index records a size,
 * matching dimensions. Returns { ok, warnings } — a size mismatch is a warning.
 */
export async function validateTexture(file, expectedSize) {
  const warnings = [];
  if (!file) return { ok: false, warnings: ["No file"], size: null };
  const type = file.type?.toLowerCase() ?? "";
  if (type && !["image/png", "image/webp"].includes(type)) {
    return { ok: false, warnings: [`Expected PNG or WebP, got ${type}`], size: null };
  }
  let size = null;
  try {
    const bitmap = await createImageBitmap(file);
    size = [bitmap.width, bitmap.height];
    bitmap.close?.();
  } catch {
    warnings.push("Could not decode the image");
  }
  if (size && expectedSize && (size[0] !== expectedSize[0] || size[1] !== expectedSize[1])) {
    warnings.push(`Size ${size[0]}×${size[1]} differs from ${expectedSize[0]}×${expectedSize[1]}`);
  }
  return { ok: warnings.every((warning) => !warning.startsWith("Expected")), warnings, size };
}

async function urlToBlobUrl(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`Could not load ${url} (${response.status})`);
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

async function applyBlob(studio, imageIndex, blobUrl) {
  const params = studio?.textures?.getMaterialParams?.() ?? {};
  const bases = Object.keys(params).filter((base) =>
    Object.values(params[base]?.textureImageIndices ?? {}).includes(imageIndex)
  );
  const slots = await studio.textures.applyBlobToImageIndex(studio.vrm.scene, params, imageIndex, blobUrl, bases);
  return { imageIndex, slots, materials: bases };
}

export async function applyUrl(studio, target, url) {
  const blobUrl = await urlToBlobUrl(url);
  try {
    return await applyBlob(studio, target.imageIndex, blobUrl);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export async function applyVariant(studio, target, variant, baseUrl = "/textures") {
  return applyUrl(studio, target, exchangeFiles(baseUrl, variant).url);
}

export async function applyFile(studio, target, file) {
  const check = await validateTexture(file, target.expectedSize);
  if (!check.ok) throw new Error(check.warnings.join("; "));
  const blobUrl = URL.createObjectURL(file);
  try {
    const applied = await applyBlob(studio, target.imageIndex, blobUrl);
    return { ...applied, warnings: check.warnings };
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export async function clearTexture(studio, target, baseUrl = "/textures") {
  const image = (studio?.imagesManifest?.images ?? []).find((entry) => entry.imageIndex === target.imageIndex);
  if (!image?.file) throw new Error(`No embedded image for #${target.imageIndex}`);
  const blobUrl = await urlToBlobUrl(`${withSlash(baseUrl)}${image.file}`);
  try {
    return await applyBlob(studio, target.imageIndex, blobUrl);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
