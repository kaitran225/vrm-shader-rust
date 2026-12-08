// Resolves syltoon.json into the uniform values for one material.
// Shape: { defaults, materials: [{ match, values }], presets: { name: values } }

function matches(pattern, name) {
  if (!pattern || !name) return false;
  if (pattern instanceof RegExp) return pattern.test(name);
  const text = String(pattern);
  if (text.includes("|")) return new RegExp(text, "i").test(name);
  return name.toLowerCase().includes(text.toLowerCase());
}

/**
 * @param {object} config parsed syltoon.json
 * @param {{ preset?: string, materialName?: string }} [selection]
 * @returns {Record<string, number|number[]>}
 */
export function resolveSylToonValues(config, selection = {}) {
  const { preset, materialName } = selection;
  const values = { ...(config?.defaults ?? {}) };

  const presetValues = preset ? config?.presets?.[preset] : null;
  if (presetValues) {
    const { materials: presetRules, ...presetUniforms } = presetValues;
    Object.assign(values, presetUniforms);
    for (const rule of presetRules ?? []) {
      if (!matches(rule?.match, materialName)) continue;
      Object.assign(values, rule.values ?? {});
    }
  }

  for (const rule of config?.materials ?? []) {
    if (!matches(rule?.match, materialName)) continue;
    Object.assign(values, rule.values ?? {});
  }

  return values;
}

export function listSylToonPresets(config) {
  return Object.keys(config?.presets ?? {});
}

export function parseSylToonConfig(json) {
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    throw new Error("syltoon.json must be an object");
  }
  if (json.materials != null && !Array.isArray(json.materials)) {
    throw new Error("syltoon.json materials must be an array");
  }
  if (json.presets != null && typeof json.presets !== "object") {
    throw new Error("syltoon.json presets must be an object");
  }
  return json;
}
