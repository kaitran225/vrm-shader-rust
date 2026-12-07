import { listRetextureLayerOptions } from "./retexture.js";

export async function mountRetexture({ imagesManifest, textureBaseUrl = "/textures/", onUnwrap }) {
  const tex = textureBaseUrl.endsWith("/") ? textureBaseUrl : `${textureBaseUrl}/`;
  const root = document.getElementById("retexture-panel");
  if (!root) return;

  const sel = /** @type {HTMLSelectElement} */ (root.querySelector("#retexture-layer-select"));
  const uvLinksRoot = /** @type {HTMLElement} */ (root.querySelector("#uv-base-links"));
  const uvTemplate = /** @type {HTMLAnchorElement} */ (root.querySelector("#uv-link-template"));
  const uvPaint = /** @type {HTMLAnchorElement} */ (root.querySelector("#uv-link-paint"));
  const uvMask = /** @type {HTMLAnchorElement} */ (root.querySelector("#uv-link-mask"));

  /** @type {typeof import('../../textures/uv-bases-manifest.json') | null} */
  let uvBasesManifest = null;
  try {
    const res = await fetch(`${tex}uv-bases-manifest.json?v=${Date.now()}`);
    if (res.ok) uvBasesManifest = await res.json();
  } catch {}

  const layers = listRetextureLayerOptions(imagesManifest);
  sel.innerHTML = "";

  const groups = new Map();
  for (const layer of layers) {
    const cat = /CLOTH|Tops|Bottoms|Shoes|Onepiece/i.test(layer.material)
      ? "Clothing"
      : /Hair/i.test(layer.material)
        ? "Hair"
        : /Face|EYE|Eye/i.test(layer.material)
          ? "Face / eyes"
          : /SKIN/i.test(layer.material)
            ? "Skin"
            : /Accessory|Glasses/i.test(layer.material)
              ? "Accessories"
              : "Other";
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(layer);
  }

  for (const [cat, items] of groups) {
    const og = document.createElement("optgroup");
    og.label = cat;
    for (const layer of items) {
      const el = document.createElement("option");
      el.value = layer.id;
      el.textContent = layer.label;
      el.dataset.material = layer.material;
      el.dataset.imageIndex = String(layer.imageIndex);
      og.appendChild(el);
    }
    sel.appendChild(og);
  }

  function selectedImageIndex() {
    const opt = sel.selectedOptions[0];
    if (!opt) return null;
    const imageIndex = Number(opt.dataset.imageIndex);
    return Number.isNaN(imageIndex) ? null : imageIndex;
  }

  function refresh() {
    const imageIndex = selectedImageIndex();
    const base = imageIndex == null ? null : uvBasesManifest?.images?.[String(imageIndex)];
    const material = sel.selectedOptions[0]?.dataset.material ?? null;
    onUnwrap?.(material);
    if (!base?.template) {
      uvLinksRoot?.setAttribute("hidden", "");
      return;
    }
    uvLinksRoot?.removeAttribute("hidden");
    const stem = base.imageName ? `${base.imageIndex}_${base.imageName}` : `image_${base.imageIndex}`;
    const set = (a, rel, suffix) => {
      if (!a || !rel) return;
      a.href = `${tex}${rel}`;
      a.download = `Sylvia_${stem}_${suffix}.png`;
    };
    set(uvTemplate, base.template, "uv-template");
    set(uvPaint, base.paintBase, "uv-paint-base");
    set(uvMask, base.mask, "uv-mask");
  }

  sel.addEventListener("change", refresh);

  if (layers.length) {
    const prefer = layers.find((l) => /002.*Tops/i.test(l.material) && l.role === "baseColor");
    sel.value = (prefer ?? layers[0]).id;
    refresh();
  }
}
