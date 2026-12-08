import { listRetextureLayerOptions } from "./retexture.js";
import {
  loadExchangeIndex,
  listExchangeTargets,
  applyVariant,
  applyUrl,
  applyFile,
  clearTexture,
} from "./textureExchange.js";

export async function mountRetexture({ studio, imagesManifest, textureBaseUrl = "/textures/" }) {
  const tex = textureBaseUrl.endsWith("/") ? textureBaseUrl : `${textureBaseUrl}/`;
  const root = document.getElementById("retexture-panel");
  if (!root) return;

  const sel = /** @type {HTMLSelectElement} */ (root.querySelector("#retexture-layer-select"));
  const textureSel = /** @type {HTMLSelectElement} */ (root.querySelector("#retexture-texture-select"));
  const importBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#texture-import-btn"));
  const importInput = /** @type {HTMLInputElement} */ (root.querySelector("#texture-import-input"));
  const clearBtn = /** @type {HTMLButtonElement} */ (root.querySelector("#texture-clear-btn"));
  const statusEl = /** @type {HTMLElement} */ (root.querySelector("#texture-status"));
  const uvLinksRoot = /** @type {HTMLElement} */ (root.querySelector("#uv-base-links"));
  const uvTemplate = /** @type {HTMLAnchorElement} */ (root.querySelector("#uv-link-template"));
  const uvPaint = /** @type {HTMLAnchorElement} */ (root.querySelector("#uv-link-paint"));
  const uvMask = /** @type {HTMLAnchorElement} */ (root.querySelector("#uv-link-mask"));

  const setStatus = (text, isError = false) => {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.classList.toggle("error", isError);
  };

  async function fetchJsonOptional(url) {
    try {
      const res = await fetch(url);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  const [uvBasesManifest, swapsManifest, exchangeIndex] = await Promise.all([
    fetchJsonOptional(`${tex}uv-bases-manifest.json?v=${Date.now()}`),
    fetchJsonOptional(`${tex}swaps-manifest.json?v=${Date.now()}`),
    loadExchangeIndex(tex),
  ]);

  const targets = listExchangeTargets({ imagesManifest }, exchangeIndex);
  const targetFor = (imageIndex) => targets.find((entry) => entry.imageIndex === imageIndex) ?? null;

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

  function selectedTarget() {
    const imageIndex = selectedImageIndex();
    return imageIndex == null ? null : targetFor(imageIndex);
  }

  async function exists(url) {
    try {
      const res = await fetch(url, { method: "HEAD" });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function refreshTextureList() {
    if (!textureSel) return;
    const imageIndex = selectedImageIndex();
    textureSel.innerHTML = "";
    if (imageIndex == null) return;

    const add = (value, label, group) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      if (group) option.dataset.group = group;
      textureSel.appendChild(option);
    };

    add("embedded", "Embedded (stock)");
    if (await exists(`${tex}custom/by_image/${imageIndex}.png`)) add("custom", "Custom paint");

    for (const option of swapsManifest?.images?.[String(imageIndex)]?.options ?? []) {
      if (option.id === "original") continue;
      add(`swap:${option.file}`, option.label, "Swap");
    }

    const target = targetFor(imageIndex);
    for (const variant of target?.variants ?? []) {
      add(`exchange:${variant.id}`, `${variant.label} · ${variant.style}`, "Exchange");
    }

    const exchangeCount = target?.variants?.length ?? 0;
    const label = exchangeCount ? `${exchangeCount} exchange variant${exchangeCount > 1 ? "s" : ""}` : "no exchange variants";
    setStatus(`Image #${imageIndex} · ${label}`);
  }

  async function refresh() {
    const imageIndex = selectedImageIndex();
    const base = imageIndex == null ? null : uvBasesManifest?.images?.[String(imageIndex)];
    const material = sel.selectedOptions[0]?.dataset.material ?? null;

    if (!base?.template) {
      uvLinksRoot?.setAttribute("hidden", "");
    } else {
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

    await refreshTextureList();
    if (importBtn) importBtn.disabled = !studio || !material;
    if (clearBtn) clearBtn.disabled = !studio || !material;
  }

  async function applySelection() {
    const target = selectedTarget();
    if (!studio || !target || !textureSel) return;
    const value = textureSel.value;
    const imageIndex = target.imageIndex;
    setStatus("Applying…");
    try {
      let applied = null;
      if (value === "embedded") {
        applied = await clearTexture(studio, target, tex);
        setStatus(`Embedded · image #${imageIndex}`);
      } else if (value === "custom") {
        applied = await applyUrl(studio, target, `${tex}custom/by_image/${imageIndex}.png`);
        setStatus(`Custom paint · image #${imageIndex}`);
      } else if (value.startsWith("swap:")) {
        applied = await applyUrl(studio, target, `${tex}${value.slice(5)}`);
        setStatus(`${textureSel.selectedOptions[0]?.textContent ?? "Swap"} · image #${imageIndex}`);
      } else if (value.startsWith("exchange:")) {
        const id = value.slice(9);
        const variant = target.variants.find((entry) => entry.id === id);
        if (!variant) throw new Error(`Variant ${id} not in the index`);
        applied = await applyVariant(studio, target, variant, tex);
        const size = variant.size ? ` · ${variant.size[0]}×${variant.size[1]}` : "";
        setStatus(`${variant.label} · ${variant.style}${size}`);
      }
      if (applied?.warnings?.length) setStatus(applied.warnings.join("; "), true);
    } catch (error) {
      setStatus(String(error?.message ?? error), true);
    }
  }

  sel.addEventListener("change", refresh);
  textureSel?.addEventListener("change", applySelection);

  importBtn?.addEventListener("click", () => importInput?.click());
  importInput?.addEventListener("change", async () => {
    const target = selectedTarget();
    const file = importInput.files?.[0];
    if (!studio || !target || !file) return;
    setStatus("Reading file…");
    try {
      const applied = await applyFile(studio, target, file);
      const size = applied.warnings?.length ? applied.warnings.join("; ") : "size OK";
      setStatus(`Imported ${file.name} · ${size}`, Boolean(applied.warnings?.length));
    } catch (error) {
      setStatus(String(error?.message ?? error), true);
    } finally {
      importInput.value = "";
    }
  });

  clearBtn?.addEventListener("click", async () => {
    const target = selectedTarget();
    if (!studio || !target) return;
    setStatus("Restoring embedded…");
    try {
      if (textureSel) textureSel.value = "embedded";
      await clearTexture(studio, target, tex);
      setStatus(`Embedded · image #${target.imageIndex}`);
    } catch (error) {
      setStatus(String(error?.message ?? error), true);
    }
  });

  if (layers.length) {
    const prefer = layers.find((l) => /002.*Tops/i.test(l.material) && l.role === "baseColor");
    sel.value = (prefer ?? layers[0]).id;
    await refresh();
  }
}
