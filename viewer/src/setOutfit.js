/**
 * Toggle Sylvia wardrobe by VRoid material names (multi-material SkinnedMesh).
 */

export function normalizeMaterialBase(name) {
  if (!name) return "";
  return name
    .replace(/\s*\(Instance\)\s*$/i, "")
    .replace(/\s*\(Outline\)\s*$/i, "");
}

/** @param {typeof import('../../wardrobe.json')} wardrobe */
export function slotKeys(wardrobe) {
  return Object.keys(wardrobe.slots);
}

/** @param {typeof import('../../wardrobe.json')} wardrobe */
export function emptySelection(wardrobe) {
  return Object.fromEntries(slotKeys(wardrobe).map((k) => [k, null]));
}

/** @param {typeof import('../../wardrobe.json')} wardrobe */
export function allWardrobeMaterialBases(wardrobe) {
  const set = new Set();
  for (const slot of Object.values(wardrobe.slots)) {
    for (const item of Object.values(slot.items)) {
      for (const m of item.materials) set.add(normalizeMaterialBase(m));
    }
  }
  for (const m of wardrobe.hiddenMaterials ?? []) {
    set.add(normalizeMaterialBase(m));
  }
  return set;
}

/** Human-readable name for a VRoid material base (from wardrobe slots, else parsed). */
export function labelForMaterialBase(wardrobe, materialBase) {
  const want = normalizeMaterialBase(materialBase);
  for (const slot of Object.values(wardrobe.slots ?? {})) {
    for (const item of Object.values(slot.items ?? {})) {
      for (const m of item.materials ?? []) {
        if (normalizeMaterialBase(m) === want) {
          return item.label ?? want;
        }
      }
    }
  }
  const id = want.match(/^N00_(\d{3})/)?.[1];
  const kind = want.match(/_(Tops|Bottoms|Shoes|Onepiece)_/i)?.[1];
  const names = { Tops: "Top", Bottoms: "Bottom", Shoes: "Shoes", Onepiece: "Dress" };
  const word = kind ? names[kind] ?? kind : "Material";
  return id ? `${word} ${id}` : word;
}

/** Materials the user can pick in the wardrobe (excludes permanently hidden). */
export function selectableMaterialBases(wardrobe) {
  const hidden = new Set(
    (wardrobe.hiddenMaterials ?? []).map((m) => normalizeMaterialBase(m))
  );
  const set = new Set();
  for (const slot of Object.values(wardrobe.slots)) {
    for (const item of Object.values(slot.items)) {
      for (const m of item.materials) {
        const base = normalizeMaterialBase(m);
        if (!hidden.has(base)) set.add(base);
      }
    }
  }
  return set;
}

/** @param {import('three').Object3D} root */
function forEachMaterial(root, fn) {
  root.traverse((obj) => {
    if (!obj.isSkinnedMesh && !obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat) fn(mat, obj);
    }
  });
}

/** @param {import('three').Object3D} root */
export function setMaterialBasesVisible(root, baseNames, visible) {
  const want = new Set(
    (Array.isArray(baseNames) ? baseNames : [baseNames]).map(normalizeMaterialBase)
  );
  forEachMaterial(root, (mat) => {
    const base = normalizeMaterialBase(mat.name);
    if (want.has(base)) mat.visible = visible;
  });
}

/** @param {import('three').Object3D} root */
export function hideAllWardrobeMaterials(root, wardrobe) {
  const bases = allWardrobeMaterialBases(wardrobe);
  forEachMaterial(root, (mat) => {
    const base = normalizeMaterialBase(mat.name);
    if (bases.has(base)) mat.visible = false;
  });
}

/** @param {Record<string, string | null>} selection */
export function resolveSelectionToMaterialBases(selection, wardrobe) {
  /** @type {string[]} */
  const show = [];
  for (const [slotKey, itemKey] of Object.entries(selection)) {
    if (itemKey == null || itemKey === "") continue;
    const slot = wardrobe.slots[slotKey];
    if (!slot) continue;
    const item = slot.items[itemKey];
    if (!item) continue;
    for (const m of item.materials) show.push(normalizeMaterialBase(m));
  }
  return show;
}

/** @param {typeof import('../../wardrobe.json')} wardrobe */
export function presetToSelection(presetId, wardrobe) {
  const preset = wardrobe.presets[presetId];
  if (!preset) throw new Error(`Unknown outfit preset: "${presetId}"`);
  const selection = emptySelection(wardrobe);
  for (const key of slotKeys(wardrobe)) {
    selection[key] = preset[key] ?? null;
  }
  return selection;
}

/** @param {Record<string, string | null>} a @param {Record<string, string | null>} b */
function selectionsEqual(a, b, keys) {
  return keys.every((k) => (a[k] ?? null) === (b[k] ?? null));
}

/** @param {typeof import('../../wardrobe.json')} wardrobe */
export function findMatchingPreset(selection, wardrobe) {
  const keys = slotKeys(wardrobe);
  for (const [id, preset] of Object.entries(wardrobe.presets)) {
    const p = emptySelection(wardrobe);
    for (const key of keys) p[key] = preset[key] ?? null;
    if (selectionsEqual(selection, p, keys)) return id;
  }
  return null;
}

/** @param {Record<string, string | null>} selection */
export function getOutfitWarnings(selection) {
  /** @type {string[]} */
  const warnings = [];
  if (!selection.outerTop && !selection.innerTop) {
    warnings.push("No top layer — torso may show skin only.");
  }
  if (!selection.outerBottom && !selection.innerBottom) {
    warnings.push("No bottom layer — legs may show skin only.");
  }
  return warnings;
}

/**
 * @param {import('@pixiv/three-vrm').VRM | { scene: import('three').Object3D }} vrm
 * @param {Record<string, string | null> | string} outfit
 */
export function setOutfit(vrm, outfit, wardrobe) {
  const root = vrm.scene ?? vrm;
  let selection;
  let presetId;

  if (typeof outfit === "string") {
    presetId = outfit;
    selection = presetToSelection(outfit, wardrobe);
  } else {
    selection = { ...emptySelection(wardrobe), ...outfit };
  }

  hideAllWardrobeMaterials(root, wardrobe);
  const bases = resolveSelectionToMaterialBases(selection, wardrobe);
  setMaterialBasesVisible(root, bases, true);

  return {
    preset: presetId,
    selection,
    materials: bases,
    warnings: getOutfitWarnings(selection),
  };
}

/** @param {typeof import('../../wardrobe.json')} wardrobe */
export function listPresets(wardrobe) {
  return Object.entries(wardrobe.presets).map(([id, p]) => ({
    id,
    label: p.label ?? id,
  }));
}

/** @param {Record<string, string | null>} selection */
export function applySmartRules(selection) {
  return { ...selection };
}

/** @param {import('@pixiv/three-vrm').VRM} vrm */
export function createWardrobeController(vrm, wardrobe) {
  /** @type {Record<string, string | null>} */
  let current = emptySelection(wardrobe);

  const applyInternal = (selection) => {
    current = { ...emptySelection(wardrobe), ...selection };
    return setOutfit(vrm, current, wardrobe);
  };

  return {
    getSelection: () => ({ ...current }),
    listPresets: () => listPresets(wardrobe),
    listSlots: () =>
      Object.entries(wardrobe.slots).map(([id, slot]) => ({
        id,
        label: slot.label ?? id,
        items: Object.entries(slot.items).map(([itemId, item]) => ({
          id: itemId,
          label: item.label ?? itemId,
          materials: item.materials,
        })),
      })),
    applyPreset: (presetId) => {
      const selection = presetToSelection(presetId, wardrobe);
      const result = applyInternal(selection);
      return { ...result, preset: presetId };
    },
    apply: (selection) => applyInternal(selection),
    applyWithSmartRules: (selection) => applyInternal(applySmartRules(selection)),
    findMatchingPreset: (sel) => findMatchingPreset(sel ?? current, wardrobe),
    emptySelection: () => emptySelection(wardrobe),
    audit() {
      const bases = allWardrobeMaterialBases(wardrobe);
      const onModel = new Set();
      forEachMaterial(vrm.scene, (mat) => {
        const base = normalizeMaterialBase(mat.name);
        if (bases.has(base)) onModel.add(base);
      });
      const missing = [...bases].filter((b) => !onModel.has(b));
      return { onModel: [...onModel].sort(), missing };
    },
    listModelClothMaterials() {
      const managed = selectableMaterialBases(wardrobe);
      /** @type {{ base: string, visible: boolean }[]} */
      const found = [];
      forEachMaterial(vrm.scene, (mat) => {
        const base = normalizeMaterialBase(mat.name);
        if (managed.has(base) && !found.some((f) => f.base === base)) {
          found.push({ base, visible: mat.visible });
        }
      });
      return found.sort((a, b) => a.base.localeCompare(b.base));
    },
  };
}