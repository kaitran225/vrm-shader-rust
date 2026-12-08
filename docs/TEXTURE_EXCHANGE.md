# Texture exchange

A **variant** is a complete garment design painted on the UV islands of an existing mesh. One mesh can read as a long coat, a tiered dress or a cropped jacket without changing geometry — silhouette, hem length and UV mapping stay fixed; panels, trims, prints, colour blocking and fabric language are free.

Written for a generative agent (Codex / image models) and for humans. Anything you produce goes through one command, so the model never needs to know about glTF or three.js.

## Layout

```
textures/
  uv-bases/by_image/<imageIndex>/paint-base.png   # authoring canvas (paint here)
  uv-bases/by_image/<imageIndex>/template.png     # UV wireframe: which island is sleeve/hem/lapel
  uv-bases/by_image/<imageIndex>/mask.png         # white = paintable area
  embedded/<file>.png                             # the texture the VRM ships with
  exchange/
    index.json                                    # registry (append via CLI)
    <imageIndex>/prompt.md                        # generated authoring pack
    <imageIndex>/<variant>.png                    # your texture
    <imageIndex>/<variant>.thumb.png              # 128px preview for the UI
```

## Workflow

1. **Pick a target.** `npm run texture:exchange -- --list` prints every baseColor image, its materials and existing variants.
2. **Generate a pack.** `npm run texture:prompt -- --material <name> --style "ivory lace evening dress"` writes `textures/exchange/<imageIndex>/prompt.md` with the reference paths, exact size, three prompt variants and the register command.
3. **Paint.** Open `paint-base.png`, keep the mask in view, output the same pixel size.
4. **Register.**
   ```powershell
   cd viewer
   npm run texture:exchange -- --material <name> --in <png> --variant <id> --style "<free text>" --author codex --prompt "…" --notes "…"
   ```
   The CLI checks format and dimensions against the embedded image, writes the PNG plus a 128px thumb, and appends to `index.json` atomically.
5. **Verify.** Open the app → UV → Material → Texture → pick the variant. The select lists `Embedded`, `Custom paint`, swaps, then exchange variants with their style.

## Hard rules

| Rule | Why |
| --- | --- |
| Exact size (usually 2048×2048) | the mesh samples it 1:1 with the paint base |
| PNG or WebP, alpha preserved | cut-outs and lace rely on alpha |
| Paint only inside `mask.png` | outside it bleeds onto other islands |
| No baked lighting, shadows, rim light | the shader supplies them; baked ones double up |
| Full replacement, not a recolour of the original | matches the project's no-hue-filter rule |
| Motifs continue across island borders | seams are the usual failure |
| Silhouette unchanged | that would need new geometry |

## Index schema

```json
{
  "version": 1,
  "variants": [{
    "id": "dress-ivory-lace",
    "imageIndex": 23,
    "materials": ["N00_002_01_Tops_01_CLOTH_01"],
    "label": "Ivory lace dress",
    "style": "evening dress",
    "file": "23/dress-ivory-lace.png",
    "thumb": "23/dress-ivory-lace.thumb.png",
    "size": [2048, 2048],
    "author": "codex",
    "prompt": "ivory lace, tiered hem",
    "notes": "",
    "created": "2026-12-09"
  }]
}
```

`style` is free text; the UI builds its style filter from whatever values exist. An image index can be shared by several materials — the CLI lists them and the app applies to all.

## UI

UV → Material, then **Texture**:

- `Embedded` restores the shipped texture.
- `Custom paint` appears when `textures/custom/by_image/<index>.png` exists.
- swaps are the procedural patterns from `npm run textures`.
- exchange variants are grouped by style and labelled with their style.
- **Import PNG** applies a local file immediately (size checked, warnings shown) — preview only, it is not written to disk.
- **Clear** restores the embedded texture.

The browser cannot write into `textures/`, so persisting a local file still means running the CLI (or dropping the PNG into `textures/exchange/<index>/` and adding an index entry).

## Troubleshooting

- *"Size 1024×1024 does not match embedded 2048×2048"* — resize, or pass `--force` for a deliberate override.
- *Seams visible* — the motif must wrap across island edges; check with `template.png` overlaid.
- *Variant missing in the app* — `index.json` is loaded with `no-store`; reload. Confirm `file` is relative to `textures/exchange/`.
- *Material is hidden by the wardrobe* — swaps and exchange both refuse; unhide it in `wardrobe.json` first.
