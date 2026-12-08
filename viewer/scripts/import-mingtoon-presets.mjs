#!/usr/bin/env node
// Converts MingToon's authored factory presets (.asset) into syltoon.json presets.
// Usage: node scripts/import-mingtoon-presets.mjs [--write]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sylToonDefaults } from "../src/syltoon/SylToonMaterial.js";

const FACTORY = fileURLToPath(new URL("../../_ref/mingtoon-0.1.14/Presets/Factory", import.meta.url));
const CONFIG = fileURLToPath(new URL("../../syltoon.json", import.meta.url));
const WRITE = process.argv.includes("--write");

const PRESETS = [
  { file: "Hard Toon_Common.asset", id: "hard-toon" },
  { file: "Basic Toon_Common.asset", id: "basic-toon" },
  { file: "Soft Toon_Common.asset", id: "soft-toon" },
  { file: "Hard Toon_Skin.asset", id: "hard-toon-skin" },
  { file: "Basic Toon_Skin.asset", id: "basic-toon-skin" },
  { file: "Soft Toon_Skin.asset", id: "soft-toon-skin" },
];

function parseAsset(path) {
  const text = readFileSync(path, "utf8");
  const out = {};
  for (const chunk of text.split("- propertyName: ").slice(1)) {
    const name = chunk.split("\n")[0].trim();
    const kind = Number((chunk.match(/kind: (\d+)/) ?? [])[1]);
    if (kind === 3) continue;
    const floatValue = Number((chunk.match(/floatValue: (-?[\d.eE+-]+)/) ?? [])[1]);
    const color = (chunk.match(/colorValue: \{r: (-?[\d.eE]+), g: (-?[\d.eE]+), b: (-?[\d.eE]+), a: (-?[\d.eE]+)\}/) ?? []).slice(1).map(Number);
    const vector = (chunk.match(/vectorValue: \{x: (-?[\d.eE]+), y: (-?[\d.eE]+), z: (-?[\d.eE]+), w: (-?[\d.eE]+)\}/) ?? []).slice(1).map(Number);
    out[name] = kind === 1 ? color : kind === 2 ? vector : floatValue;
  }
  return out;
}

const round = (value) => Math.round(Number(value) * 10000) / 10000;
const rgb = (color) => color.slice(0, 3).map(round);

/** MingToon property -> syl uniform. Only ports what the WebGL pass implements. */
function convert(p) {
  const out = {};
  const put = (key, value) => {
    if (value === undefined || Number.isNaN(value)) return;
    out[key] = typeof value === "number" ? round(value) : value;
  };

  if (p._FormShadowMidPoint !== undefined) put("sylShadeBorder", (1 + p._FormShadowMidPoint) / 2);
  if (p._FormShadowSoftness !== undefined) put("sylShadeBlur", Math.max(p._FormShadowSoftness / 2, 0));
  if (p._FormShadow2ndMidPoint !== undefined) put("sylShade2ndBorder", (1 + p._FormShadow2ndMidPoint) / 2);
  if (p._FormShadow2ndSoftness !== undefined) put("sylShade2ndBlur", Math.max(p._FormShadow2ndSoftness / 2, 0));

  if (p._MingUnifiedShadowTone) {
    put("sylShadeMode", 1);
    put("sylShadowChroma", p._MingUnifiedShadowTone[0]);
    put("sylShadowLevel", p._MingUnifiedShadowTone[1]);
  }
  if (p._MingUnifiedShadowGamma !== undefined) put("sylShadowGamma", p._MingUnifiedShadowGamma);
  if (p._MingUnifiedShadowColor) {
    put("sylShadowTint", rgb(p._MingUnifiedShadowColor));
    put("sylShadowTintAmount", p._MingUnifiedShadowColor[3] ?? 1);
  }

  if (p._ShadowMasterIntensity !== undefined) put("sylShadowMasterIntensity", p._ShadowMasterIntensity);
  if (p._ShadowMasterTint) put("sylShadowMasterTint", rgb(p._ShadowMasterTint));
  if (p._ShadowMasterColorX !== undefined) put("sylShadowMasterX", p._ShadowMasterColorX);
  if (p._ShadowMasterColorY !== undefined) put("sylShadowMasterY", p._ShadowMasterColorY);
  if (p._ShadowMasterColorValue !== undefined) put("sylShadowMasterValue", p._ShadowMasterColorValue);
  if (p._ShadowMasterTintAmount !== undefined) put("sylShadowMasterAmount", p._ShadowMasterTintAmount);
  if (p._ShadowMasterIntensity !== undefined) put("sylShadowMasterEnabled", 1);

  if (p._EdgeRimEnabled !== undefined) put("sylRimEnabled", p._EdgeRimEnabled ? 1 : 0);
  if (p._EdgeRimColor) put("sylRimColor", rgb(p._EdgeRimColor));
  if (p._EdgeRimBlendMode !== undefined) put("sylRimBlend", p._EdgeRimBlendMode === 3 ? 5 : p._EdgeRimBlendMode);
  if (p._EdgeRimStrength !== undefined) put("sylRimStrength", p._EdgeRimStrength * (p._EdgeRimBlendOpacity ?? 1));
  if (p._EdgeRimBorder !== undefined) put("sylRimBorder", p._EdgeRimBorder);
  if (p._EdgeRimSoftness !== undefined) put("sylRimBlur", p._EdgeRimSoftness);
  if (p._EdgeRimViewStrength !== undefined) put("sylRimViewStrength", p._EdgeRimViewStrength);
  if (p._EdgeRimDirectivity !== undefined) put("sylRimDirectivity", p._EdgeRimDirectivity);
  if (p._EdgeRimShadowVisibility !== undefined) put("sylRimShadowVisibility", p._EdgeRimShadowVisibility);
  if (p._EdgeRimBaseColorInfluence !== undefined) put("sylRimBaseColorInfluence", p._EdgeRimBaseColorInfluence);
  if (p._EdgeRimSceneLightInfluence !== undefined) put("sylRimSceneLightInfluence", p._EdgeRimSceneLightInfluence);
  if (p._EdgeRimWidthPixels !== undefined) put("sylRimWidthPixels", p._EdgeRimWidthPixels);
  if (p._EdgeRimBacklightIntensityBoost !== undefined) put("sylRimBacklightIntensityBoost", p._EdgeRimBacklightIntensityBoost);
  if (p._EdgeRimBacklightWidthBoost !== undefined) put("sylRimBacklightWidthBoost", p._EdgeRimBacklightWidthBoost);
  if (p._EdgeRimEnabled) put("sylRimMode", 1);

  if (p._FresnelRimEnabled !== undefined) put("sylRim2Enabled", p._FresnelRimEnabled ? 1 : 0);
  if (p._FresnelRimColor) put("sylRim2Color", rgb(p._FresnelRimColor));
  if (p._FresnelRimBlendMode !== undefined) put("sylRim2Blend", p._FresnelRimBlendMode);
  if (p._FresnelRimIntensity !== undefined) put("sylRim2Strength", p._FresnelRimIntensity * (p._FresnelRimBlendOpacity ?? 1));
  if (p._FresnelRimWidth !== undefined) put("sylRim2Width", p._FresnelRimWidth);
  if (p._FresnelRimSoftness !== undefined) put("sylRim2Softness", p._FresnelRimSoftness);
  if (p._FresnelRimViewStrength !== undefined) put("sylRim2ViewStrength", p._FresnelRimViewStrength);
  if (p._FresnelRimShadowVisibility !== undefined) put("sylRim2ShadowVisibility", p._FresnelRimShadowVisibility);
  if (p._FresnelRimBaseColorInfluence !== undefined) put("sylRim2BaseColorInfluence", p._FresnelRimBaseColorInfluence);
  if (p._FresnelRimSceneLightInfluence !== undefined) put("sylRim2SceneLightInfluence", p._FresnelRimSceneLightInfluence);

  if (p._RimShadeEnabled !== undefined) put("sylRimShadeEnabled", p._RimShadeEnabled ? 1 : 0);
  if (p._RimShadeIntensity !== undefined) put("sylRimShadeIntensity", p._RimShadeIntensity);
  if (p._RimShadeWidth !== undefined) put("sylRimShadeWidth", p._RimShadeWidth);
  if (p._RimShadeSoftness !== undefined) put("sylRimShadeSoftness", p._RimShadeSoftness);

  if (p._ToonSpecularEnabled !== undefined) put("sylSpecStrength", p._ToonSpecularEnabled ? (p._ToonSpecularStrength ?? 0.5) : 0);
  if (p._ToonSpecularColor) put("sylSpecColor", rgb(p._ToonSpecularColor));
  if (p._ToonSpecularBlendMode !== undefined) put("sylSpecBlend", p._ToonSpecularBlendMode);
  if (p._ToonSpecularSmoothness !== undefined) put("sylSpecSmoothness", p._ToonSpecularSmoothness);
  if (p._ToonSpecularThreshold !== undefined) put("sylSpecThreshold", p._ToonSpecularThreshold);
  if (p._ToonSpecularSoftness !== undefined) put("sylSpecSoftness", p._ToonSpecularSoftness);
  if (p._ToonSpecularShadowVisibility !== undefined) put("sylSpecShadowVisibility", p._ToonSpecularShadowVisibility);
  if (p._ToonSpecularBaseColorInfluence !== undefined) put("sylSpecBaseColorInfluence", p._ToonSpecularBaseColorInfluence);
  if (p._ToonSpecularMode !== undefined) put("sylSpecMode", p._ToonSpecularMode);
  if (p._ToonSpecularAnisoShift !== undefined) put("sylSpecAnisoShift", p._ToonSpecularAnisoShift);

  if (p._ShadowPatternEnabled !== undefined) put("sylPatternStrength", p._ShadowPatternEnabled ? (p._ShadowPatternStrength ?? 1) : 0);
  if (p._ShadowPatternColor) put("sylPatternColor", rgb(p._ShadowPatternColor));
  if (p._ShadowPatternColorBlendMode !== undefined) put("sylPatternBlend", p._ShadowPatternColorBlendMode);
  if (p._ShadowPatternColorBlendOpacity !== undefined) put("sylPatternOpacity", p._ShadowPatternColorBlendOpacity);
  if (p._ShadowPatternScale !== undefined) put("sylPatternScale", p._ShadowPatternScale);
  if (p._ShadowPatternRotation !== undefined) put("sylPatternRotation", p._ShadowPatternRotation);
  if (p._ShadowPatternSoftness !== undefined) put("sylPatternSoftness", p._ShadowPatternSoftness);
  if (p._ShadowPatternSpace !== undefined) put("sylPatternSpace", p._ShadowPatternSpace);

  if (p._LightBrightnessMinimum !== undefined) put("sylLightBoundMin", p._LightBrightnessMinimum);
  if (p._LightBrightnessMaximum !== undefined) put("sylLightBoundMax", p._LightBrightnessMaximum);
  if (p._BrightnessSoftKnee !== undefined) put("sylLightBoundKnee", p._BrightnessSoftKnee);
  if (p._LightBrightnessMinimum !== undefined || p._LightBrightnessMaximum !== undefined) put("sylLightBoundEnabled", 1);

  if (p._FrontLightEnabled !== undefined) put("sylFrontLightEnabled", p._FrontLightEnabled ? 1 : 0);
  if (p._FrontLightColor) put("sylFrontLightColor", rgb(p._FrontLightColor));
  if (p._FrontLightStrength !== undefined) put("sylFrontLightStrength", p._FrontLightStrength);
  if (p._FrontLightSize !== undefined) put("sylFrontLightSize", p._FrontLightSize);
  if (p._FrontLightSoftness !== undefined) put("sylFrontLightSoftness", p._FrontLightSoftness);
  if (p._FrontLightBlendMode !== undefined) put("sylFrontLightBlend", p._FrontLightBlendMode);
  if (p._FrontLightBlendOpacity !== undefined) put("sylFrontLightOpacity", p._FrontLightBlendOpacity);
  if (p._FrontLightBaseColorInfluence !== undefined) put("sylFrontLightBaseColorInfluence", p._FrontLightBaseColorInfluence);

  if (p._ShadowReflectionEnabled !== undefined) put("sylShadowReflEnabled", p._ShadowReflectionEnabled ? 1 : 0);
  if (p._ShadowReflectionColor) put("sylShadowReflColor", rgb(p._ShadowReflectionColor));
  if (p._ShadowReflectionIntensity !== undefined) put("sylShadowReflIntensity", p._ShadowReflectionIntensity);
  if (p._ShadowReflectionWidth !== undefined) put("sylShadowReflWidth", p._ShadowReflectionWidth);
  if (p._ShadowReflectionSoftness !== undefined) put("sylShadowReflSoftness", p._ShadowReflectionSoftness);
  if (p._ShadowReflectionShadowThreshold !== undefined) put("sylShadowReflShadowThreshold", p._ShadowReflectionShadowThreshold);
  if (p._ShadowReflectionShadowSoftness !== undefined) put("sylShadowReflShadowSoftness", p._ShadowReflectionShadowSoftness);
  if (p._ShadowReflectionBlendMode !== undefined) put("sylShadowReflBlend", p._ShadowReflectionBlendMode);
  if (p._ShadowReflectionBlendOpacity !== undefined) put("sylShadowReflOpacity", p._ShadowReflectionBlendOpacity);
  if (p._ShadowReflectionBaseColorInfluence !== undefined) put("sylShadowReflBaseColorInfluence", p._ShadowReflectionBaseColorInfluence);

  if (p._LightMinLimit !== undefined) put("sylLightMin", p._LightMinLimit);
  if (p._LightMaxLimit !== undefined) put("sylLightMax", p._LightMaxLimit);

  return out;
}

function main() {
  const known = new Set(Object.keys(sylToonDefaults));
  const config = JSON.parse(readFileSync(CONFIG, "utf8"));
  const report = [];

  for (const preset of PRESETS) {
    const path = `${FACTORY}/${preset.file}`;
    if (!existsSync(path)) {
      report.push(`${preset.id}: missing ${preset.file}`);
      continue;
    }
    const values = convert(parseAsset(path));
    const unknown = Object.keys(values).filter((key) => !known.has(key));
    for (const key of unknown) delete values[key];
    config.presets[preset.id] = values;
    report.push(`${preset.id}: ${Object.keys(values).length} values${unknown.length ? ` (dropped ${unknown.join(", ")})` : ""}`);
  }

  console.log(report.join("\n"));
  if (WRITE) {
    writeFileSync(CONFIG, JSON.stringify(config, null, 2) + "\n");
    console.log(`wrote ${CONFIG}`);
  } else {
    console.log("dry run (pass --write to update syltoon.json)");
  }
}

main();
