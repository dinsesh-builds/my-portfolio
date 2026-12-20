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

## Reporting rules

Report only measured numbers or named screenshot files. No invented scores,
no "looks great" without an inspected frame, no claim that a skill worked if
its route was blocked. If asked for a rating, label subjective judgment as
such and give the remaining gap explicitly.
