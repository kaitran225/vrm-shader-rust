import { listRetextureLayerOptions } from "./retexture.js";

export async function mountRetexture({ imagesManifest, textureBaseUrl = "/textures/" }) {
  const base = textureBaseUrl.endsWith("/") ? textureBaseUrl : `${textureBaseUrl}/`;
  const root = document.getElementById("retexture-panel");
  if (!root) return;

  const layerSelect = /** @type {HTMLSelectElement} */ (root.querySelector("#retexture-layer-select"));
  const textureSelect = /** @type {HTMLSelectElement} */ (root.querySelector("#retexture-texture-select"));
  const status = /** @type {HTMLElement} */ (root.querySelector("#texture-status"));
  const previewWrap = /** @type {HTMLElement} */ (root.querySelector("#texture-preview-wrap"));
  const preview = /** @type {HTMLImageElement} */ (root.querySelector("#texture-preview"));
  const layers = listRetextureLayerOptions(imagesManifest).filter((layer) => layer.role === "baseColor");
  layerSelect.replaceChildren();
  textureSelect.replaceChildren();
  const originalOption = document.createElement("option");
  originalOption.value = "embedded";
  originalOption.textContent = "Original material";
  textureSelect.appendChild(originalOption);

  const groups = new Map();
  for (const layer of layers) {
    const material = layer.material ?? "";
    const category = /CLOTH|Tops|Bottoms|Shoes|Onepiece/i.test(material)
      ? "Clothing"
      : /Hair/i.test(material)
        ? "Hair"
        : /Face|EYE|Eye/i.test(material)
          ? "Face / eyes"
          : /SKIN/i.test(material)
            ? "Skin"
            : /Accessory|Glasses/i.test(material)
              ? "Accessories"
              : "Other";
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(layer);
  }

  for (const [category, items] of groups) {
    const group = document.createElement("optgroup");
    group.label = category;
    for (const layer of items) {
      const option = document.createElement("option");
      option.value = layer.id;
      option.textContent = layer.label;
      option.dataset.imageIndex = String(layer.imageIndex);
      group.appendChild(option);
    }
    layerSelect.appendChild(group);
  }

  function showSelectedLayer() {
    const option = layerSelect.selectedOptions[0];
    const imageIndex = Number(option?.dataset.imageIndex);
    const image = imagesManifest.images.find((entry) => entry.imageIndex === imageIndex);
    if (status) status.textContent = `${option?.textContent ?? "Layer"} · image #${imageIndex}`;
    if (!preview || !previewWrap || !image?.file) {
      if (previewWrap) previewWrap.hidden = true;
      return;
    }
    previewWrap.hidden = false;
    preview.onerror = () => { previewWrap.hidden = true; };
    preview.src = `${base}${image.file}?v=${Date.now()}`;
  }

  const preferred = layers.find((layer) => /N00_003_01_Tops/i.test(layer.material));
  layerSelect.value = preferred?.id ?? layers[0]?.id ?? "";
  layerSelect.addEventListener("change", showSelectedLayer);
  textureSelect.addEventListener("change", showSelectedLayer);
  showSelectedLayer();
}
