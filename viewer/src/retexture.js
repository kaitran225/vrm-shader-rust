import { normalizeMaterialBase } from "./setOutfit.js";

const ROLE_MANIFEST = {
  baseColor: "map",
};

function materialBasesUsingImage(paramsByMaterial, imageIndex) {
  return Object.keys(paramsByMaterial).filter((base) => {
    const indices = paramsByMaterial[base]?.textureImageIndices ?? {};
    return Object.values(indices).includes(imageIndex);
  });
}

export function listRetextureLayerOptions(imagesManifest) {
  return (imagesManifest.layers ?? []).map((layer) => ({
    id: layer.id,
    label: layer.label,
    material: layer.material,
    role: layer.role,
    manifestRole: ROLE_MANIFEST[layer.role] ?? layer.role,
    imageIndex: layer.imageIndex,
  }));
}

export function listRetextureImageOptions(imagesManifest) {
  return (imagesManifest.images ?? [])
    .filter((img) => img.file && img.bytes > 0)
    .map((img) => ({
      imageIndex: img.imageIndex,
      label: img.name ? `${img.name} [#${img.imageIndex}]` : `Image ${img.imageIndex}`,
      file: img.file,
      materials: img.materials ?? [],
    }))
    .sort((a, b) => a.imageIndex - b.imageIndex);
}

export async function applyRetextureLayer(
  textureMgr,
  vrm,
  materialBaseName,
  imageIndex,
  blobUrl,
  wardrobe
) {
  const base = normalizeMaterialBase(materialBaseName);
  const hidden = new Set((wardrobe?.hiddenMaterials ?? []).map((m) => normalizeMaterialBase(m)));
  if (hidden.has(base)) throw new Error("That material is hidden in wardrobe");
  if (imageIndex == null || Number.isNaN(imageIndex)) {
    throw new Error("No embedded image for this slot");
  }

  const params = textureMgr.getMaterialParams() ?? {};
  const bases = materialBasesUsingImage(params, imageIndex);
  if (!bases.length) throw new Error(`No materials reference image #${imageIndex}`);

  const slots = await textureMgr.applyBlobToImageIndex(
    vrm.scene,
    params,
    imageIndex,
    blobUrl,
    bases
  );
  if (!slots) throw new Error("Upload did not match any texture slot on the model");
}

/**
 * @param {ReturnType<typeof import('./applyTextures.js').createTextureManager>} textureMgr
 * @param {import('@pixiv/three-vrm').VRM} vrm
 */
export async function resetRetextureLayer(textureMgr, vrm, imageIndex) {
  if (imageIndex == null || Number.isNaN(imageIndex)) {
    throw new Error("No image to reset");
  }
  const params = textureMgr.getMaterialParams() ?? {};
  const bases = materialBasesUsingImage(params, imageIndex);
  if (!bases.length) throw new Error(`No materials reference image #${imageIndex}`);
  textureMgr.clearCache();
  await textureMgr.applyAll(vrm.scene, { bases });
}