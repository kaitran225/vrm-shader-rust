/**
 * Sync wardrobe.json outerTop items from model/Sylvia.vrm.
 * Use after duplicating Top_1…Top_5 in VRoid and re-exporting.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const vrmPath = path.join(root, "model/Sylvia.vrm");
const wardrobePath = path.join(root, "wardrobe.json");
const mapPath = path.join(root, "vroid-top-map.json");

const buf = fs.readFileSync(vrmPath);
const jsonChunkLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.toString("utf8", 20, 20 + jsonChunkLen));

function materialBase(name) {
  return (name ?? "")
    .replace(/\s*\(Instance\)\s*$/i, "")
    .replace(/\s*\(Outline\)\s*$/i, "");
}

/** @param {string} base */
function isInnerTop(base) {
  return /^N00_001_\d+_Tops/i.test(base);
}

const tops = [];
for (const mat of json.materials ?? []) {
  const base = materialBase(mat.name);
  if (!/Tops/i.test(base)) continue;
  const code = base.match(/N00_(\d{3})/)?.[1] ?? "???";
  const kind = isInnerTop(base) ? "inner" : "outer";
  tops.push({ base, code, kind });
}

const outer = tops.filter((t) => t.kind === "outer");
const inner = tops.filter((t) => t.kind === "inner");

const wardrobe = JSON.parse(fs.readFileSync(wardrobePath, "utf8"));
const prev = wardrobe.slots.outerTop.items ?? {};

/** @type {Record<string, { label: string, materials: string[] }>} */
const items = {};
for (const t of outer) {
  const id = `top_${t.code}`;
    items[id] = {
      label: `N00_${t.code} (Top_?)`,
      materials: [t.base],
    };
}

wardrobe.slots.outerTop.items = items;
fs.writeFileSync(wardrobePath, JSON.stringify(wardrobe, null, 2) + "\n");

if (fs.existsSync(mapPath)) {
  const map = JSON.parse(fs.readFileSync(mapPath, "utf8"));
  map.inspectedAt = new Date().toISOString().slice(0, 10);
  map.exportedTopMaterials = tops.map((t) => ({
    material: t.base,
    catalogCode: t.code,
    type: t.kind === "inner" ? "innerTop" : "outerTop",
    wardrobeItem: t.kind === "inner" ? "inner_top" : `top_${t.code}`,
    mapVroidTopSlot:
      t.kind === "outer" && outer.length <= 5
        ? `Fill in: Top_? (duplicate of Top_1)`
        : null,
  }));
  map.missingFromVrm = {
    outerTopSlots: Math.max(0, 5 - outer.length),
    explanation:
      outer.length >= 5
        ? "All 5 VRoid top slots appear exported."
        : `VRoid has 5 Top_* slots; VRM has ${outer.length} outer top mesh(es). Duplicate Top_1 in Studio, re-export with all tops included, then run npm run wardrobe:sync-tops and npm run textures.`,
  };
  map.testingWorkflow = {
    summary: "Duplicate Top_1 to Top_2…Top_5, tint each differently in VRoid to tell them apart, export VRM, sync wardrobe.",
    steps: [
      "VRoid: Outfit → Tops → duplicate Top_1 up to Top_5",
      "Give each copy a different Base color so swaps are obvious in the viewer",
      "Export VRM (include hidden / alternate outfit meshes)",
      "npm run wardrobe:sync-tops",
      "npm run textures",
      "npm run dev → Outer top dropdown",
    ],
  };
  fs.writeFileSync(mapPath, JSON.stringify(map, null, 2) + "\n");
}

console.log("Outer tops in VRM:", outer.length);
for (const t of outer) console.log(" ", t.base, "→ wardrobe id", `top_${t.code}`);
if (inner.length) console.log("Inner tops (unchanged in wardrobe):", inner.map((t) => t.base).join(", "));
console.log("\nUpdated", wardrobePath);
if (outer.length < 5) {
  console.log(`\nTip: ${5 - outer.length} VRoid Top_* slot(s) not in this VRM yet. Re-export after duplicating Top_1.`);
}