import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scripts = path.dirname(fileURLToPath(import.meta.url));

function run(name) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(scripts, name)], {
      stdio: "inherit",
    });
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${name} exited ${code}`))));
  });
}

await run("extract-vrm-textures.mjs");
await run("generate-shade-textures.mjs");
await run("generate-texture-swaps.mjs");
await run("generate-uv-bases.mjs");
console.log("\nTextures ready.");