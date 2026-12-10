# Sylvia — VRM Studio

Browser renderer for the Sylvia VRM: wardrobe outfit, VRMA animations, SylToon shader.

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
| **Animation** | Choose a `.vrma` clip; **idle** plays on load when present. Speed, position scrubber, prev/next, loop. |
| **Looks** | Save/apply/delete named scene presets, export and import JSON. |
| **Shader** | SylToon: preset, per-material target, every uniform grouped, copy JSON. |
| **Scene** | SylToon on/off, glitter, outline, floor grid, skin gloss, lighting rig and key/fill/rim/warmth, anti-alias (off/2x/4x), bloom, exposure. |

If the model fails to load, the loader reports the error and offers **Retry** (reloads the page).

Outfit is applied in code (`DEFAULT_OUTFIT` in `viewer/src/main.js`). Edit `wardrobe.json` for slots and `hiddenMaterials`.

## Animations

Clips live in `animations/`. The dev server lists all `.vrma` files automatically. Optional static index:

```powershell
cd viewer
npm run animations:index
```

Drop new `.vrma` files into `animations/` and refresh the page.

In the sidebar: previous/next clip buttons, Loop, **Speed** (0.25–2×) and a **Position** scrubber.
Switching clips crossfades over 0.25 s instead of snapping, and Pause freezes on the current
frame (scrubbing while paused holds the new pose).

## Lighting

Scene → Lighting has rig presets — **Studio**, **Soft**, **Backlit**, **Neutral** — plus
**Key**, **Fill**, **Rim** gains and a **Warmth** slider that shifts the key light between cool
and warm. Pick **Key**, **Fill** or **Rim** under **Light** and move it with **Azimuth** /
**Elevation**, so each light can be aimed independently; rig presets set both colour and
angles. The Second light and Back rim switches still gate whether the fill and rim contribute.

## Looks

Scene → Looks stores the whole panel state (shader, lighting, camera, output mode and its
sliders, grade, animation speed) under a name in `localStorage` (`sylvia.looks.v1`). **Export**
writes `sylvia-looks.json`, **Import** merges one back. The live state is separately persisted
as `sylvia.settings.v1`, so a reload always returns to where you left off.

## Textures

Rebuild the extracted maps after changing `model/Sylvia.vrm` or the pipeline:

```powershell
cd viewer
npm run textures
```

| Output | Location |
|--------|----------|
| Extracted glTF images | `textures/embedded/` |
| Per-material maps (viewer manifest) | `textures/manifest.json` |

## SylToon shader

SylToon is on by default and driven entirely from the sidebar � toggle it off in Scene for plain MToon. It is one forward pass forked from MingToon BRP and lilToon. The shader itself seeds from the VRM's MToon values; the `syltoon.json` preset on top decides the look.

Open `http://127.0.0.1:5173/` � everything is in the sidebar: SylToon on/off, glitter, outline, anti-alias/bloom/exposure, preset, and the full parameter list.

| Preset | Look |
|--------|------|
| `default` | MingToon authored look: crisp ramp, white edge rim, subtle terminator border |
| `parity` | stock MToon values (no rim, no border) |
| `liltoon` | lilToon defaults: soft fresnel rim, backlight |
| `mingtoon` | Edge rim, shadow border, toon specular |
| `halftone` | Screentone shadow |
| `glitter` | Light rim + sparkle (compile-time, set on load) |
| `warm` | Warm fresnel rim, soft ramp — closest to the reference renders |
| `flat` | Shading off |

**Post:** colour grade (Look presets Anime/Neutral/Film/Flat + Saturation/Contrast sliders), optional **Auto exposure**, and an unsharp **Sharpen** pass after ASCII. ASCII edges use a coarse-vs-fine DoG term and the composer depth buffer, so contours follow geometry; edge glyphs are tinted softly to avoid neon fringes. **Output** also offers **Halftone** (screentone dots) and **Palette** (dithered posterise); they are mutually exclusive with ASCII. **Camera** presets (Full/Front/Three-quarter/Bust/Face) anchor to the model's head bone so the ahoge cannot skew the framing. **Quality** adds an **Auto** tier that watches the FPS readout and steps fast/balanced/quality, drops to 1x device pixel ratio below 30 fps and walks back up after 4 s of healthy frames; MSAA is skipped whenever a stylised output pass (ASCII/Halftone/Palette) is drawing, since that pass replaces the frame anyway. Every control is stored in `localStorage` (`sylvia.settings.v1`) and can be overridden by URL params (`ascii`, `cell`, `look`, `camera`, `quality`, `aa`). **Render quality:** MSAA (4x by default) on the post-processing target, ACES tone mapping, bloom, anisotropic filtering on all VRM textures.

**Outline:** a runtime inverted hull (`viewer/src/syltoon/outlineHull.js`) gives every opaque mesh a screen-constant contour. Configure it with the top-level `outline` block in `syltoon.json` (`enabled`, `widthPx`, `color`) and toggle it with **Outline** in the Scene panel.

**Specular map:** `syltoon.json` → `specular: { fromAlbedo: true, strength, channel, invert }` gates the specular by each material's own baseColor map, so no extra texture is needed. For a real mask, pass `applySylToon({ specMap: texture })` (channel 0-3 via `specMapChannel`, `specMapInvert`, `specMapStrength`).

Settings live in `syltoon.json` at the repo root: `defaults`, `materials` (name pattern → values), `presets`. The panel's **Copy JSON** exports the live values in the same shape, so you can paste the result back into `defaults`/`materials`.

**Verify:** with the dev server running,

```powershell
cd viewer
npm run shader:shots -- --check
```

Renders 27 headless shots (default parity, each feature, presets) and fails on any shader error or a stock-vs-SylToon delta above 1.5/255. It also compares every shot's mean colour against `viewer/scripts/syltoon-baseline.json` and fails on drift; regenerate that baseline with `npm run shader:shots -- --check --update-baseline` after an intended look change.

Property map and dropped features: `viewer/src/syltoon/SylToon.map.md`.

## ASCII mode

A single fullscreen pass ported from **AcerolaFX** `AcerolaFX_ASCII.fx` (MIT): 8x8 glyph
atlases (`fillASCII.png`, 10 fill levels in an 80x8 strip; `edgesASCII.png`, 5 edge
directions in a 40x8 strip), per-cell dominant edge direction from a luminance Sobel, and a
10-step fill ramp. The character colour blends between the pass tint and the source pixel.

Toggle in **Scene → Output → ASCII**, then:

- **Cell** — glyph size in device pixels (2–16); smaller is finer.
- **Colour** — blend the glyphs with the scene colour instead of the tint.
- **Edges** — draw the edge-direction glyphs; off leaves the fill ramp only.
- **Edge** — Sobel threshold for those glyphs; higher is cleaner on busy textures (knit, lace).
- **Exposure** / **Ramp** — the two fill-ramp knobs: brightness into the 10 steps and how
  hard the steps roll off, so mid-tones can spread instead of saturating to solid cells.
- **Invert** — invert the fill ramp.
- **Tall cells / Dither / CRT / Vignette** — shape and retro extras.

Halftone and Palette live in the same Output group and are mutually exclusive with ASCII:
Halftone renders a cell-average screentone dot per cell with **Dots** (cell) and **Tone**
(contrast); Palette posterises to a dithered palette with **Levels** (2–8).

`ascii.json` (repo root) sets the defaults:

```json
{
  "cellSize": 8,
  "blackPoint": 0.05,
  "edges": true,
  "edgeThreshold": 0.85,
  "color": true,
  "invert": false,
  "exposure": 1.0,
  "attenuation": 1.25,
  "asciiColor": "#dfe7ff",
  "background": "#07080b",
  "cellAspect": 1,
  "dither": false,
  "crt": false,
  "vignette": 0
}
```

Atlases and architecture: GarrettGunnell/AcerolaFX (MIT), copied into
`viewer/src/ascii/atlas/`.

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
await studio.playAnimation("idle.vrma", { loop: true });

function frame(dt) {
  studio.update(dt);
}
```

Serve the same `/model`, `/wardrobe.json`, `/textures`, and `/animations` paths (see `viewer/vite.config.js`), or pass absolute URLs. `three` and `@pixiv/three-vrm` must resolve to one copy.

## MCP server

`viewer/mcp/sylvia-mcp.mjs` is a stdio MCP server that drives the running dev app (Puppeteer + the dev-only `window.sylvia` handle). Start the viewer first, then point a client at it:

```json
{
  "mcp": {
    "sylvia": {
      "type": "local",
      "command": ["node", "E:/sylvia/viewer/mcp/sylvia-mcp.mjs"],
      "enabled": true
    }
  }
}
```

Tools: status, screenshot, list materials, hide/show materials, list/play/pause animations, ASCII state, colour grade, camera preset, output mode, lighting rig and aim. The handle is mounted only when `import.meta.env.DEV`, so a production build exposes nothing. Details: [docs/MCP.md](./docs/MCP.md).

## Layout

```
model/Sylvia.vrm      Avatar
wardrobe.json         Outfit config
animations/*.vrma     Motion clips
textures/             Extracted maps + viewer manifest
viewer/               Vite + Three.js app
```