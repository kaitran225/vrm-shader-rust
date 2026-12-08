# Sylvia — VRM Studio

Browser viewer for the Sylvia VRM: outfit from `wardrobe.json`, VRMA animations, texture swaps, UV paint bases.

**Agents:** see [AGENTS.md](./AGENTS.md) for architecture, user constraints, and handoff notes.

## Requirements

- [Node.js](https://nodejs.org/) 18+ (20+ recommended)

## Quick start

```powershell
cd viewer
npm install
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`). Do **not** open `index.html` from the filesystem; assets are served by Vite.

## Viewer

| Sidebar | What it does |
|---------|----------------|
| **Retexture** | Pick a material → **Swap texture** (built-in pattern maps). |
| **Animation** | Choose a `.vrma` clip; **idle** plays on load when present. |
| **Scene** | Toggle floor grid. |

Outfit is applied in code (`DEFAULT_OUTFIT` in `viewer/src/main.js`). Edit `wardrobe.json` for slots and `hiddenMaterials`.

## Animations

Clips live in `animations/`. The dev server lists all `.vrma` files automatically. Optional static index:

```powershell
cd viewer
npm run animations:index
```

Drop new `.vrma` files into `animations/` and refresh the page.

## Textures

Rebuild embedded extracts, swap maps, and UV bases after changing `model/Sylvia.vrm` or the pipeline:

```powershell
cd viewer
npm run textures
```

| Output | Location |
|--------|----------|
| Extracted glTF images | `textures/embedded/` |
| Per-material maps (viewer manifest) | `textures/manifest.json` |
| Pattern swaps | `textures/swaps/`, `textures/swaps-manifest.json` |
| UV paint templates | `textures/uv-bases/`, `textures/uv-bases-manifest.json` |

**Custom full replacement:** paint `textures/uv-bases/by_image/<index>/paint-base.png`, export same size as PNG `textures/custom/by_image/<index>.png`, refresh — **Your custom paint** appears in the swap list when that file exists.

## Production build

```powershell
cd viewer
npm run build
npm run preview
```

## Desktop (Tauri 2)

The Rust module is `src-tauri` (`sylvia-studio`). `studio.rs` resolves the studio root and asset paths. The Tauri host exposes `studio_layout` and the `sylvia://` protocol (`http://sylvia.localhost/...` in the webview).

```powershell
cd E:\sylvia
npm install
cd viewer
npm install
cd ..
npm run dev
```

Another Rust app can depend on the library and call `find_studio_root`, `resolve_asset`, and `list_animation_files` without the window. Set `SYLVIA_ROOT` if the folder is not discovered from the working directory.

Browser-only dev is still `cd viewer; npm run dev`.

## Use from another app

`viewer/` is the package `sylvia-vrm-studio`. From a sibling Vite app:

```js
import { createStudio } from "../../sylvia/viewer/src/studio.js";

const studio = await createStudio({
  parent: scene,
  vrmUrl: "/model/Sylvia.vrm",
  wardrobeUrl: "/wardrobe.json",
  textureBaseUrl: "/textures/",
  animationBaseUrl: "/animations/",
  defaultOutfit: "separates_002",
});

studio.applyOutfit("separates_002");
await studio.applySwap(23, "/textures/swaps/by_image/23/denim.png");
await studio.playAnimation("idle.vrma", { loop: true });

function frame(dt) {
  studio.update(dt);
}
```

Serve the same `/model`, `/wardrobe.json`, `/textures`, and `/animations` paths (see `viewer/vite.config.js`), or pass absolute URLs. `three` and `@pixiv/three-vrm` must resolve to one copy.

## Layout

```
model/Sylvia.vrm      Avatar
wardrobe.json         Outfit config
animations/*.vrma     Motion clips
textures/             Extracted maps + swaps + UV bases
viewer/               Vite + Three.js app
```