import { applyRetextureLayer, listRetextureLayerOptions } from "./retexture.js";

const SWAP_STORAGE_KEY = "sylvia-texture-swap-by-image";

function loadSwapChoices() {
  try {
    const raw = localStorage.getItem(SWAP_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveSwapChoices(map) {
  try {
    localStorage.setItem(SWAP_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

export async function mountRetexture({ vrm, textureMgr, imagesManifest, wardrobe, setStatus }) {
  const root = document.getElementById("retexture-panel");
  if (!root) return;

  const sel = /** @type {HTMLSelectElement} */ (root.querySelector("#retexture-layer-select"));
  const swapSel = /** @type {HTMLSelectElement} */ (root.querySelector("#retexture-swap-select"));
  const preview = /** @type {HTMLImageElement} */ (root.querySelector("#retexture-preview"));
  const uvLinksRoot = /** @type {HTMLElement} */ (root.querySelector("#uv-base-links"));
  const uvTemplate = /** @type {HTMLAnchorElement} */ (root.querySelector("#uv-link-template"));
  const uvPaint = /** @type {HTMLAnchorElement} */ (root.querySelector("#uv-link-paint"));
  const uvMask = /** @type {HTMLAnchorElement} */ (root.querySelector("#uv-link-mask"));
  const uvReference = /** @type {HTMLAnchorElement} */ (root.querySelector("#uv-link-reference"));

  /** @type {typeof import('../../textures/swaps-manifest.json') | null} */
  let swapsManifest = null;
  /** @type {typeof import('../../textures/uv-bases-manifest.json') | null} */
  let uvBasesManifest = null;
  try {
    const res = await fetch(`/textures/swaps-manifest.json?v=${Date.now()}`);
    if (res.ok) swapsManifest = await res.json();
  } catch {}
  try {
    const res = await fetch(`/textures/uv-bases-manifest.json?v=${Date.now()}`);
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
      el.dataset.role = layer.role;
      el.dataset.imageIndex = String(layer.imageIndex);
      og.appendChild(el);
    }
    sel.appendChild(og);
  }

  const swapByImage = loadSwapChoices();
  let applying = false;

  function selectedLayer() {
    const opt = sel.selectedOptions[0];
    if (!opt) return null;
    return {
      material: opt.dataset.material,
      role: opt.dataset.role,
      imageIndex: Number(opt.dataset.imageIndex),
    };
  }

  function swapsForImage(imageIndex) {
    return swapsManifest?.images?.[String(imageIndex)]?.options ?? [];
  }

  function uvBaseForImage(imageIndex) {
    return uvBasesManifest?.images?.[String(imageIndex)] ?? null;
  }

  function refreshUvLinks() {
    const layer = selectedLayer();
    const base = layer && !Number.isNaN(layer.imageIndex) ? uvBaseForImage(layer.imageIndex) : null;
    if (!base || !uvLinksRoot) {
      uvLinksRoot?.setAttribute("hidden", "");
      return;
    }
    uvLinksRoot.removeAttribute("hidden");
    const stem = base.imageName ? `${base.imageIndex}_${base.imageName}` : `image_${base.imageIndex}`;
    const set = (a, rel, suffix) => {
      if (!a || !rel) return;
      a.href = `/textures/${rel}`;
      a.download = `Sylvia_${stem}_${suffix}.png`;
    };
    set(uvTemplate, base.template, "uv-template");
    set(uvPaint, base.paintBase, "uv-paint-base");
    set(uvMask, base.mask, "uv-mask");
    set(uvReference, base.sourceFile, "reference");
  }

  async function customPaintFile(imageIndex) {
    const rel = `custom/by_image/${imageIndex}.png`;
    try {
      const res = await fetch(`/textures/${rel}`, { method: "HEAD" });
      return res.ok ? rel : null;
    } catch {
      return null;
    }
  }

  async function refreshSwapOptions() {
    const layer = selectedLayer();
    swapSel.innerHTML = "";
    if (!layer || Number.isNaN(layer.imageIndex)) {
      swapSel.disabled = true;
      return;
    }
    const options = swapsForImage(layer.imageIndex);
    if (!options.length) {
      swapSel.disabled = true;
      const miss = document.createElement("option");
      miss.textContent = "(run npm run textures — no swaps for this image)";
      swapSel.appendChild(miss);
      return;
    }
    swapSel.disabled = false;
    const remembered = swapByImage[String(layer.imageIndex)] ?? "original";
    for (const opt of options) {
      const el = document.createElement("option");
      el.value = opt.file;
      el.textContent = opt.label;
      el.dataset.swapId = opt.id;
      if (opt.id === remembered) el.selected = true;
      swapSel.appendChild(el);
    }
    if (!swapSel.value && options[0]) swapSel.value = options[0].file;

    const custom = await customPaintFile(layer.imageIndex);
    if (custom) {
      const el = document.createElement("option");
      el.value = custom;
      el.textContent = "Your custom paint";
      el.dataset.swapId = "custom";
      swapSel.appendChild(el);
    }
  }

  function refreshPreview() {
    const file = swapSel.value;
    if (file) preview.src = `/textures/${file}?v=${Date.now()}`;
    else preview.removeAttribute("src");
  }

  async function applySelectedSwap() {
    if (applying) return;
    const layer = selectedLayer();
    const file = swapSel.value;
    if (!layer?.material || !file || swapSel.disabled) return;

    applying = true;
    const swapId = swapSel.selectedOptions[0]?.dataset.swapId ?? "original";
    const url = `/textures/${file}`;
    try {
      await applyRetextureLayer(textureMgr, vrm, layer.material, layer.imageIndex, url, wardrobe);
      swapByImage[String(layer.imageIndex)] = swapId;
      saveSwapChoices(swapByImage);
      setStatus(`Swap “${swapSel.selectedOptions[0]?.textContent}” on ${layer.material}`);
      refreshPreview();
    } catch (e) {
      setStatus(String(e.message || e), true);
    } finally {
      applying = false;
    }
  }

  sel.addEventListener("change", async () => {
    refreshUvLinks();
    await refreshSwapOptions();
    refreshPreview();
    if (!swapSel.disabled) await applySelectedSwap();
  });

  swapSel.addEventListener("change", async () => {
    refreshPreview();
    await applySelectedSwap();
  });

  if (layers.length) {
    const prefer = layers.find((l) => /002.*Tops/i.test(l.material) && l.role === "baseColor");
    sel.value = (prefer ?? layers[0]).id;
    refreshUvLinks();
    await refreshSwapOptions();
    refreshPreview();
    if (!swapSel.disabled) await applySelectedSwap();
  }
}