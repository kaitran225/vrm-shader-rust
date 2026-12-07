import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const vrmPath = path.join(root, "model/Sylvia.vrm");

function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const len = buf.readUInt32LE(12);
  return JSON.parse(buf.toString("utf8", 20, 20 + len));
}

function inspect(label, json, filePath) {
  const buf = fs.readFileSync(filePath);
  console.log(`\n========== ${label} ==========`);
  console.log("Path:", filePath);
  console.log("Size MB:", (buf.length / (1024 * 1024)).toFixed(2));

  const materials = (json.materials ?? []).map((m, i) => m.name ?? `mat_${i}`);
  const innerRe =
    /inner|underwear|under.?wear|bra|panty|panties|lingerie|shorts|INNER|InnerTop|InnerBottom|N00_001/i;

  const innerMats = materials.filter((n) => innerRe.test(n));
  console.log("\nInnerwear materials (by name):");
  if (innerMats.length) innerMats.forEach((m) => console.log(" ", m));
  else console.log("  (none)");

  console.log("\nAll materials:");
  materials.forEach((m, i) => {
    const tag = innerRe.test(m) ? " [INNER?]" : /CLOTH|Shoes|Tops|Bottoms|Onepiece/i.test(m) ? " [cloth]" : "";
    console.log(`  [${i}] ${m}${tag}`);
  });

  for (const mesh of json.meshes ?? []) {
    const prims = (mesh.primitives ?? []).map((p, i) => ({
      i,
      mat: materials[p.material] ?? String(p.material),
    }));
    const interesting = prims.filter((p) => innerRe.test(p.mat) || /CLOTH|Onepiece|Tops|Bottoms/i.test(p.mat));
    if (interesting.length) {
      console.log(`\nMesh "${mesh.name}" — outfit/inner primitives:`);
      interesting.forEach((p) => console.log(`  [${p.i}] ${p.mat}`));
    }
  }

  const str = JSON.stringify(json);
  const snippets = [];
  const re = /[^"]{0,30}Inner[^"]{0,40}/gi;
  let m;
  while ((m = re.exec(str)) !== null) {
    const s = m[0];
    if (!snippets.includes(s)) snippets.push(s);
  }
  if (snippets.length) {
    console.log('\nJSON snippets containing "Inner":');
    snippets.slice(0, 20).forEach((s) => console.log(" ", s));
  }

  const nodes = (json.nodes ?? []).map((n) => n.name).filter(Boolean);
  const innerNodes = nodes.filter((n) => innerRe.test(n));
  if (innerNodes.length) {
    console.log("\nInnerwear bones/nodes:");
    innerNodes.forEach((n) => console.log(" ", n));
  }
}

function explainClothSuffixes(json) {
  console.log("\n--- VRoid layer notes (_01 / _02) ---");
  console.log(
    "CLOTH_01 / CLOTH_02 here are extra mesh pieces for the same garment slot, not named InnerTop/InnerBottom."
  );
  console.log(
    "Dedicated VRoid innerwear is usually N00_001_*_Inner* — not present in either file."
  );
  const mats = (json.materials ?? []).map((m) => m.name ?? "");
  const slots = {
    onepiece: mats.filter((n) => /Onepiece/i.test(n)),
    top: mats.filter((n) => /Tops/i.test(n)),
    bottom: mats.filter((n) => /Bottoms/i.test(n)),
    inner: mats.filter((n) => /N00_001|Inner/i.test(n)),
  };
  console.log("Slots:", JSON.stringify(slots, null, 2));
}

const main = parseGlb(vrmPath);
inspect("Sylvia.vrm (current)", main, vrmPath);
explainClothSuffixes(main);

const modelDir = path.join(root, "model");
const others = fs.readdirSync(modelDir).filter((f) => f.endsWith(".vrm") && f !== "Sylvia.vrm");
for (const f of others) {
  const p = path.join(modelDir, f);
  inspect(f, parseGlb(p), p);
}