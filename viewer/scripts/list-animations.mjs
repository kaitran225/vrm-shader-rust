import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const animDir = path.join(root, "animations");
const out = path.join(animDir, "index.json");

const files = fs
  .readdirSync(animDir)
  .filter((f) => f.toLowerCase().endsWith(".vrma") && f !== "index.json")
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

fs.writeFileSync(out, JSON.stringify({ files }, null, 2));
console.log("Wrote", out, "—", files.length, "clips");