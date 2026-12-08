# Agent handoff — Sylvia VRM Studio

**Start here** if you are a new agent on this repo.

Human runbook: `README.md`.

## Goal

Local WebGL studio for **Sylvia** (`model/Sylvia.vrm`): programmatic outfit via `wardrobe.json`, VRMA playback, retexture (swaps + optional custom PNGs). **No wardrobe sidebar UI** (presets/slots/JSON editor removed by design).

## Run / verify

```powershell
cd E:\sylvia\viewer
npm install
npm run dev
```

Use Vite dev server only. After VRM or texture pipeline changes: `npm run textures` from `viewer/`.
After shader changes: `npm run build` and `npm run shader:shots -- --check` from `viewer/` (dev server must be up).

## User preferences (do not regress)

- **No recolor presets** (Vivid/Warm/etc.) — user wants **full replacement maps**, not hue/sat filters.
- **No meaningless comments** in code or long sidebar essays; keep UI labels minimal.
- **Retexture UI**: one **baseColor** row per material (no normal/shade/matcap in dropdown). Aligns with VRMEditorTools Materials tab scope, not all 107 mtoon slots.
- **Dress/onepiece**: `hiddenMaterials` includes `N00_010_01_Onepiece_00_CLOTH_02`; no onepiece slot in wardrobe UI.
- **Git**: commit only when asked; never change `git config`, no force-push to main.

## Architecture

| Area | Location | Notes |
|------|----------|--------|
| Public module | `viewer/src/studio.js` | `createStudio`, `createVrmLoader`, `listAnimationFiles`. Package name `sylvia-vrm-studio`, `exports` in `viewer/package.json`. Demo UI stays in `main.js` / `mountRetexture.js`. |
| Viewer entry | `viewer/src/main.js` | Thin shell over `createStudio` |
| Outfit | `viewer/src/setOutfit.js`, `wardrobe.json` | Visibility + material selection |
| Textures runtime | `viewer/src/applyTextures.js` | Manifest apply; `applyBlobToImageIndex` for glTF image-level swaps |
| Retexture UI | `viewer/src/mountRetexture.js`, `retexture.js` | Swap dropdown; UV download links; `textures/custom/by_image/<imageIndex>.png` → “Your custom paint” |
| Shader | `viewer/src/syltoon/` | `applySylToon` is on by default and driven entirely from the sidebar (SylToon toggle, preset, per-uniform sliders; no URL flags); config in root `syltoon.json` (defaults/materials/presets), loaded by `createStudio` as `studio.syltoonConfig`. Scene panel also owns SylToon on/off, glitter, outline, MSAA, bloom, exposure. Panel = `mountShaderPanel.js` (grouped sliders, per-material target, Copy JSON); controls are generated from the live uniforms via `listSylToonControls`, so every `syl*` uniform a material holds is editable. Property map + drops in `SylToon.map.md`, work list in `SylToon.plan.md`, headless A/B in `scripts/syltoon-shots.mjs` + `tools/syltoon-test.html`; runtime hull outline in `outlineHull.js` (config `outline`, Scene toggle). |
| Texture exchange | `textures/exchange/`, `viewer/src/textureExchange.js` | Multi-variant garment textures: rebuild with `npm run texture:prompt` (Codex pack) then `npm run texture:exchange` (validate + register). UI: UV → Texture. Guide: `docs/TEXTURE_EXCHANGE.md`. |
| Vite | `viewer/vite.config.js` | Serves `/model`, `/textures`, `/wardrobe.json`, `/animations`, dynamic animation index. Dev URL `http://127.0.0.1:5173`. |
| Desktop | `src-tauri/` | Tauri 2. Rust module `studio.rs` (`find_studio_root`, `resolve_asset`, `list_animation_files`). Host command `studio_layout` and `http://sylvia.localhost/` asset protocol. `npm run dev` from repo root. |

## Texture pipeline (Node)

1. `extract-vrm-textures.mjs` — BIN `bufferView` slice (ported from `_ref/VRMEditorTools` `VRMParser.loadImages`). Writes `textures/embedded/`, `manifest.json` (map only per material), `images-manifest.json` (`layers` = baseColor rows).
2. `generate-shade-textures.mjs` — VRoid often shares map/shade image; usually skip synthetic shade unless `--force`.
3. `generate-texture-swaps.mjs` — Procedural swaps masked by source alpha; **checker** uses `lib/gltf-mesh-bake.mjs` triplanar on mesh for tops/chest (not flat UV grid).
4. `generate-uv-bases.mjs` — `template.png`, `paint-base.png`, `mask.png` per baseColor image.

Core lib: `viewer/scripts/lib/vrm-editor-parser.mjs`, `listVRMEditorMaterialTextureUi()`.

## VRoid gotchas

- Mask/Color/Line/Layer in VRoid Studio bake to **one** map PNG per garment in the VRM (~34 `images[]`, not 42 separate layer files).
- Swaps are demo patterns; production art = paint UV base → `textures/custom/by_image/<index>.png`.
- Image index for active top `_27` is **23** (`textures/uv-bases/by_image/23/`).

## Not in repo / ignore

- `viewer/node_modules/`, `viewer/dist/` — `.gitignore`
- `_ref/VRMEditorTools/` — local reference clone; untracked
- `vroid-top-map.json` — untracked if present

## Common tasks

| Task | Where |
|------|--------|
| Change default outfit | `DEFAULT_OUTFIT` + `wardrobe.json` |
| New animation | drop `.vrma` in `animations/` |
| Re-extract after new `.vrm` | `npm run textures` |
| Hide material | `wardrobe.json` `hiddenMaterials` |
| Add swap pattern | `SWAP_PATTERNS` in `generate-texture-swaps.mjs`, rerun textures |
| Tune shader look | `syltoon.json` (`defaults` / `materials` / `presets`) or `?preset=` |
| Add shader param | uniform in `syltoon.glsl.js`, default in `SylToonMaterial.js`, slider in `sylToonControls`, shot in `syltoon-shots.mjs` |

## State at handoff

- Git: `master`. `_ref/` is a local reference clone (ignored, never commit).
- Default outfit: `separates_002` in `wardrobe.json` / `main.js`.
- Sidebar: Retexture (material + swap + UV download links), Animation, Shader (only with `?shader=syltoon`), Scene.
- Shader: SylToon v4 fork of MingToon 0.1.14 + lilToon 2.4.1, `SylToon.plan.md` is the live checklist; stock parity 0.68/255 via `npm run shader:shots -- --check`.
