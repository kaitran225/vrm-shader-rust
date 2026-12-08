# SylToon v4 — enhancement plan

Autopilot checklist. Take the first unchecked item, implement it, verify, tick it. No commits unless the user asks.

## Verify (every run)

```powershell
cd E:\sylvia\viewer
npm run build
npm run shader:shots -- --check
```

`shader:shots` renders stock MToon vs SylToon in headless Chrome, writes PNGs to the system temp folder, prints console/shader errors and the mean pixel delta. Pass bar: zero shader errors, delta under 1.5/255 at defaults.

## Phase 1 — shader depth

- [x] 1.1 Shade normal strength (`sylShadeNormalStrength`, 2nd/3rd variants) — blend `nonPerturbedNormal` into the ramp normal, lilToon `_ShadowNormalStrength` semantics
- [x] 1.2 Screen-space halftone (`sylPatternSpace` 0 = UV0, 1 = screen) + distance compensation
- [x] 1.3 Matcap layer 3 (`sylMatcap3*`, `#define SYL_MATCAP3`) and per-layer contrast/desaturate adjust
- [x] 1.4 Cast-shadow border: band around `1 - sylShadow` reusing border colour/width/blur (MingToon overlay=0 path)
- [x] 1.5 Rim backlight boost (`sylRimBacklightWidthBoost`, `sylRimBacklightIntensityBoost`) and `sylRimWidthPixels` floor
- [x] 1.6 Emission scroll + blink duty/floor (lilToon `_EmissionScroll`, `_EmissionBlink`)
- [x] 1.7 Specular anisotropy mode (`sylSpecMode` 1) using the view-space tangent approximation
- [x] 1.8 Outline lit colour: expose `outlineColorFactor`/`outlineLightingMixFactor` per material through config so lilToon's `_OutlineLitColor` look is reachable

## Phase 2 — config surface

- [x] 2.1 `syltoon.json` at repo root: `defaults`, `materials` (name pattern -> partial uniforms), `presets`
- [x] 2.2 Load it in `createStudio` (optional file, same pattern as `wardrobe.json`), apply per material after seeding
- [x] 2.3 Preset dropdown in the Shader panel: lilToon look, MingToon look, Halftone, Glitter, Flat

## Phase 3 — demo polish

- [x] 3.1 Group the slider panel with small headings, collapse by default beyond 6 rows
- [x] 3.2 Export current params: copy JSON to clipboard / download button
- [x] 3.3 Per-material targeting: dropdown of materials, sliders edit that material only, "all" by default
- [x] 3.4 Second light + rim/backlight comparison toggle in Scene

## Phase 4 — docs and tests

- [x] 4.1 Update `SylToon.map.md` counts per added feature
- [x] 4.2 Add shader section to `README.md` (URL, panel, presets, screenshots command)
- [x] 4.3 Keep `AGENTS.md` handoff current
- [x] 4.4 Regression guard: fail `shader:shots --check` if delta or error count grows

## Phase 5 — fidelity pass

- [x] 5.1 Import MingToon factory presets (`_ref/mingtoon-0.1.14/Presets/Factory/*.asset`) into `syltoon.json` via `viewer/scripts/import-mingtoon-presets.mjs`, mapping Unity properties to `syl*` uniforms (hard/basic/soft toon, per-tab rim/spec/shadow presets)
- [x] 5.2 Hair sheen: apply the imported `toon_specular/HairAnisotropic` values to hair materials (spec mode 1 + aniso shift), `ClothSheen` to tops
- [x] 5.3 A/B split view: stock MToon left, SylToon right via scissor, toggled in Scene
- [x] 5.4 Depth prepass + SSAO-lite contact shading (or document the rejection with a reason)
  - SSAOPass wired into the composer, default-off (Scene: "Contact shading"). It runs its own beauty pass, so the outline hull and bloom ordering differ from the default path; opt-in only.
- [x] 5.5 Port `front_light` and `shadow_reflection` modules (used by the factory presets)
- [x] 5.6 Matcap layers 4-5
- [ ] 5.7 Smoke asserts in `shader:shots`: outline hull present, MSAA samples > 0, panel group count, no console errors
- [ ] 5.8 Painted spec mask in `textures/spec/` instead of the albedo luminance gate
## Rules

- No commits, no pushes, no `git config` changes.
- One item per autopilot run unless the run finishes early with time to spare.
- If a change risks the stock-parity bar, gate it behind a default-off uniform.
- Keep sidebar labels short; no explanatory prose in the UI.
- When every box is checked, delete the automation and summarise.
