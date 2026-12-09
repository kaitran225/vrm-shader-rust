import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const dir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(dir, "..");

export default defineConfig({
  root: dir,
  resolve: {
    alias: {
      "@textures": path.resolve(repoRoot, "textures"),
    },
  },
  base: "./",
  server: {
    port: 5173,
    strictPort: true,
    host: true,
    fs: {
      allow: [repoRoot],
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/_ref/**"],
    },
  },
  plugins: [
    {
      name: "copy-textures-build",
      writeBundle() {
        const src = path.join(repoRoot, "textures");
        const dest = path.join(dir, "dist", "textures");
        if (!fs.existsSync(src)) return;
        if (fs.existsSync(src)) fs.cpSync(src, dest, { recursive: true });
      },
    },
    {
      name: "serve-vrm-assets",
      configureServer(server) {
        attachAssetMiddleware(server.middlewares);
      },
      configurePreviewServer(server) {
        attachAssetMiddleware(server.middlewares);
      },
    },
  ],
});

function serveAnimationsIndex(repoRoot, res, next) {
  const animDir = path.join(repoRoot, "animations");
  if (!fs.existsSync(animDir)) {
    next();
    return;
  }
  try {
    const files = fs
      .readdirSync(animDir)
      .filter((f) => f.toLowerCase().endsWith(".vrma"))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ files }));
  } catch {
    next();
  }
}

function attachAssetMiddleware(middlewares) {
  middlewares.use((req, res, next) => {
    const raw = req.url?.split("?")[0] ?? "";
    if (raw === "/animations/index.json") {
      serveAnimationsIndex(repoRoot, res, next);
      return;
    }
    if (
      raw !== "/wardrobe.json" &&
      raw !== "/syltoon.json" &&
      raw !== "/ascii.json" &&
      !raw.startsWith("/model/") &&
      !raw.startsWith("/animations/") &&
      !raw.startsWith("/textures/")
    ) {
      next();
      return;
    }
    const rel = decodeURIComponent(raw.slice(1));
    const filePath = path.resolve(repoRoot, rel);
    const rootWithSep = repoRoot + path.sep;
    if (filePath !== repoRoot && !filePath.startsWith(rootWithSep)) {
      res.statusCode = 403;
      res.end();
      return;
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      next();
      return;
    }
    if (raw.endsWith(".vrm") || raw.endsWith(".vrma")) {
      res.setHeader("Content-Type", "model/gltf-binary");
    } else if (raw.endsWith(".png")) {
      res.setHeader("Content-Type", "image/png");
    } else if (raw.endsWith(".jpg") || raw.endsWith(".jpeg")) {
      res.setHeader("Content-Type", "image/jpeg");
    } else if (raw.endsWith(".json")) {
      res.setHeader("Content-Type", "application/json");
    }
    fs.createReadStream(filePath).pipe(res);
  });
}