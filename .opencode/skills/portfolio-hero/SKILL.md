---
name: Portfolio Hero Art Loop
description: Use when changing the knight hero artwork or hero camera in this repo. Covers the measured bake → version bump → screenshot → verify → publish loop, the asset versions, and the honest reporting rules the operator requires. Trigger on "hero", "knight", "art pass", "bake", "camera", or any visual change to the portfolio.
---

# Hero art loop

This repo's hero is original hand-authored SVG, baked into three transparent
WebP layers. The baked artwork is always visible; canvas only adds sparse
shimmer and petals. Do not replace the art with a particle reconstruction.

## Source and layers

- Source: `assets/knight-v3.svg`
- Bake script: `C:\Users\acer\AppData\Local\Temp\opencode\split_bake.py`
  (temporary; if missing, recreate: split SVG at the figure group and the
  foreground petal group, render each to PNG at 1600×1249 with Playwright,
  save as WebP quality 80/84/84 method 6.)
- Outputs: `assets/knight-bg.webp`, `knight-mid.webp`, `knight-fore.webp`
- Versions in `index.html`: query strings `?v=N` on all three layers, plus
  `js/knight-particles.js?v=N`. Bump every changed asset in the same pass.

## Loop, in order

1. Edit `assets/knight-v3.svg`. One coordinated pass at a time; use exact
   string/regex replacements with assertions so a missing anchor fails loudly.
2. Back up the SVG before patching into `%TEMP%\opencode\knight-v3-vNN-backup.svg`.
3. Run `python <temp>\split_bake.py`.
4. Bump layer `?v=` values in `index.html`.
5. Capture fresh screenshots with Playwright (local `http://localhost:8080/`
   and live `https://dinsesh-builds.github.io/my-portfolio/`), desktop and
   mobile, plus a tight crop of the figure. Save under `review-shots/` with a
   timestamp. Actually look at each image before judging.
6. Run `python tests/verify_site.py`. Required: 0 failures, 0 console errors,
   0 overflow; reduced-motion static; pause freezes both canvases; camera
   layers aligned at rest and depth-ordered under the cursor.
7. If defects remain, fix them in a new pass. Do not claim a pass is complete
   from the code diff alone.
8. Commit, push, then poll Pages with `Invoke-WebRequest` until the new `?v=N`
   appears. Confirm the deployed frame matches the local frame.

## Known constraints

- Image generation is blocked here: no working credential, RunComfy CLI exits
  `EBADPLATFORM` on Windows. Do not repeat unchanged failed calls.
- The SVG cannot reach photographic/painterly reference quality. Say so.
- Petals must stay off the figure: `js/knight-particles.js` constrains them to
  the lower field and outside the measured figure box. Foreground petal
  ellipses in the SVG can still land on the steel — check zoom crops.

## Anti-cheap rules (DO NOT / DO)

Source research: `C:\Users\acer\.config\opencode\skills\ai-effective-use\references\research-notes.md`
(art-depth and material references). A cheap read comes from contradictory depth
cues, not from lack of detail. Check every pass against this list.

| DO NOT | DO |
| --- | --- |
| Repeat one `<use href="#rose">` thousands of times with only scale jitter | Mix 2–3 bloom variants, buds, rotations, half-open shapes, stems/leaves; vary size **and** detail by depth |
| Give steel, cape, roses and ground the same grain filter | Distinct material response: hard broken highlights on metal, soft broad folds on cloth, matte petal surfaces |
| Set every distant silhouette to the same opacity/blur | Aerial perspective: farther = lower contrast, lower saturation, more blur, less detail |
| Draw a dark band around a shape and call it ambient occlusion | Local occlusion only at real contact: under the chin, inside joints, where plate overlaps, where the knee meets the ground |
| Use one generic blurred oval under the figure | Tight dark contact shadow plus a directional cast shadow that follows the light source |
| Shade by following the outline ("pillow" shading) | Shade by turning planes: one light direction, light / halftone / core shadow / reflected light |
| Treat every edge with the same hardness | Hard edges at plane breaks and overlaps; soft on cloth and steel turns; a few lost edges where the lit side dissolves into the haze |
| Leave surfaces immaculate | Add wear: scuffs on plate edges, frayed cape hem, uneven petal fade |
| Push global saturation/contrast to fake richness | Fix values and material first; grade last and minimally |

Quick audit before shipping: view a grayscale thumbnail (value groups only),
then zoom the hand/helmet and one field patch. If the field reads as wallpaper,
the repeated-form rule was violated. If forms look like paper cutouts, the
edge-variation rule was violated.

## Source art (current version, v64+)

A hand-authored SVG cannot produce painterly material texture — that is the
root cause of the "cheap/sloppy" read, not a missing path detail. Current hero
uses a generated raster base:

- Base route: `https://image.pollinations.ai/prompt/<urlencoded>?width=...&height=...&seed=...&model=flux&nologo=true` — free, no API key. Anonymous tier is actually Sana, ~1 image/40s (402 between calls), and adds a small bottom-right watermark despite `nologo=true`; crop that strip and disclose the source.
- **Composition fixes via Nebula inpainting** (free, no key, 6/min, 120/day):
  `POST https://nebula.thetempleofdoom.com/api/v1/inpaint` with
  `image_base64`, `mask_base64` (white = repaint), `prompt`, `wait: true`.
  Poll `GET /api/v1/jobs/{job_id}?wait=30` if not done. Used to add the red
  rose into the hand and the wavy lightning into the sky on the existing base.
  Keep base + mask at the same size; blur the mask edge 12–18px for blending.
- Kept source: `assets/hero-painted.webp`, `assets/knight-v3.svg` (lightning source).
- Baked layers: `knight-bg.webp` and `knight-mid.webp` = painted image;
  `knight-fore.webp` = transparent lightning overlay baked from the SVG.
- Do **not** run the old `split_bake.py` on this version — it overwrites the
  painted layers with vector art. Re-copy the painted source first.
- Lightning is a vector overlay on paint: keep `.layer-fore` dim and blurred
  (currently opacity .26, blur 4px) or it reads as a pasted shape.
- Capability eval: "figure brighter than sky" is invalid for a dark knight
  against a bright storm. Use internal value spread (p90−p10 > 70) instead.

## Reporting rules

Report only measured numbers or named screenshot files. No invented scores,
no "looks great" without an inspected frame, no claim that a skill worked if
its route was blocked. If asked for a rating, label subjective judgment as
such and give the remaining gap explicitly.
