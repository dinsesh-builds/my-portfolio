# RSI workflow + lessons (research → stress → root cause → fix → verify)

This file is the working method for this repo. It is deliberately concrete: every
lesson comes from a defect we actually hit and a test we actually ran.

## The workflow (use this order, never skip)

1. **Reproduce** the failure in a script, at a named viewport/state.
2. **Instrument** the boundary: DOM geometry, computed styles, console/page errors,
   network responses. No fixes before this evidence exists.
3. **Hypothesis, one variable** — write what you think the root cause is.
4. **Minimal fix** at the source, not the symptom. No "while I'm here" edits.
5. **Verify the failing condition** first, then the whole suite, then the live site.
6. **File the lesson**: symptom, cause, fix, the check that would have caught it.

Rule of three: after three fixes for one symptom, stop and question the architecture
instead of patching again.

## Casebook — what broke, why, how it was fixed

| Symptom | Root cause | Fix | Check that catches it |
|---|---|---|---|
| Mobile/desktop hero was confetti over text (26k squares could not resolve a 250px figure; scrim veiled it further) | Whole-image particle reconstruction is the wrong rendering primitive at this scale; ~17s of a 20s loop had no readable figure | Art-forward: baked WebP visible on every viewport; canvas reduced to ~2k sampled highlight dots + drifting petals; no scatter/erasure | Natural-timeline contact sheet at t=0.8…16 — knight present in every frame |
| Gold rule struck through the contact paragraph | Scroll parallax translated `.lets`, carrying `::after` down into static text | Reversed the drift sign; rule now moves up into section padding | Sweep every scroll offset near the footer; min clearance 6px, zero negatives |
| Marquee text hard-cut at viewport edges | `overflow:hidden` with no mask | Edge fade mask on `.stack-marquee` | Computed `maskImage` + edge screenshot |
| Four 404s on every visit | HEAD probes of screenshots that do not exist yet | `assets/shots.json` manifest; probe only listed files | Console errors + failed responses must both be 0 |
| Short phones (280×653, 320×568): knight behind the buttons | Hero was locked to `100svh`; with a tall copy block the fallback bottom-anchored the figure above the copy | `@media (max-height:720px)`: hero grows, bottom band reserved; figure clears copy by 12px | `knightTop >= chipBottom` at 280/320/360/390/768 |
| Focus ring nearly invisible on the paper feature section | `--amber` on `#DED5C6` is 1.52:1 (needs 3:1 for UI) | Ring colour `#8A4B18` → 4.66:1 | Computed outline + WCAG formula |
| With JS disabled, hero art invisible | `.hero-scene` starts at opacity 0 and only JS adds `no-kp` | `<noscript>` rule restores opacity 1 | JS-disabled context: scene opacity 1, title present |
| Deep links landed at random offsets (76/152/0) | Browser fragment jump raced the intro lock and async Lenis init; CSS `scroll-margin-top` and Lenis `offset` double-counted | Re-apply hash after intro and Lenis load using one explicit target coordinate | Three trials per hash, settled `top === 76` |
| Hanging screenshot manifest could suppress swaps forever | Fetch had no timeout | `AbortController` with 4s cap; fall back to empty list | Stalled route, wait 5.2s, zero page errors |
| ResizeObserver could relayout after disposal | Observer callback had no `disposed` guard | Guard in both the static and particle paths | Code review + resize-under-load probe |
| Reference art was flat clip art | Image generation returns invalid credential here; hand-authored SVG had simple shapes | Original reference-inspired scene in `assets/knight-v3.svg` (storm sky, lightning, mist, rose depth, segmented armor), baked to WebP; figure anchors measured from the art at boot | Baked art viewed directly + hero screenshots at 1440/390 |
| Real RegainPlus screenshot stayed hidden behind the example panel | Later `.chapters > .plate-proj:nth-of-type(3) .project-placeholder { display:flex }` outranked `.proj-visual.has-shot` | State override made `!important`; `shots.json` now lists `regainplus.png` | `has-shot` + computed `display:none`, then panel screenshot |
| Architecture/reliability rested on ad-hoc temp scripts | No tests lived in the repo | `tests/verify_site.py` with headless checks, documented in README | `python tests/verify_site.py` → 0 failures |
| 87KB inline HTML mixed markup, CSS and JS | Monolith grew through iterations | Extracted `css/site.css` and `js/site.js`, versioned links; HTML now ~26KB | Suite re-run after extraction, deep links and reveals still deterministic |
| Ambient loops had no user stop control | Web Interface Guidelines call for pause/stop on looping motion | `.motion-toggle` button with `aria-pressed`, toggles `motion-paused`; both rAF loops freeze | Suite checks frames and `t` unchanged across 1s |

## Things that looked like bugs but were not

- **21–24px "overflow" in mobile emulation**: `innerWidth` 301 vs `clientWidth` 280,
  fixed backdrop layers sized to `innerWidth`, but `scrollX` stays 0 and body uses
  `overflow-x: clip`. Harness artifact; do not "fix" by cropping the art.
- **Empty `full_page=True` screenshots**: GSAP-unrevealed sections. Use viewport screenshots
  after scrolling + reveals settle.
- **Blank CTA in the first JS-disabled screenshot**: CSS entrance animation caught at
  its first frame; after 1.2s computed opacity is 1 and the buttons are present.
- **Four missing project screenshots**: intentional example panels until real files are
  dropped in and listed in `assets/shots.json`.

## Design + art lessons applied here

- **Type roles**: one expressive display face (Instrument Serif), one quiet body face
  (Manrope), one data face (IBM Plex Mono). Display `line-height < 1`, mono ~11–12px
  with tracking, measure 42–68ch. Keep text lines under ~75 characters.
  <https://web.dev/learn/design/typography> · <https://fonts.google.com/knowledge/choosing_type/pairing_typefaces>
- **Contrast thresholds** (WCAG 2.2 SC 1.4.3): normal text ≥ 4.5:1, large text ≥ 3:1,
  UI components/focus indicators ≥ 3:1. Thresholds are not rounded: 4.499:1 fails.
  Measured here: cream on midnight 13.01:1, gold on midnight 8.57:1,
  dark amber `#96601D` on paper 3.62:1, `#8A4B18` on paper 4.66:1.
  <https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html>
- **Figure–ground**: the hero works because one high-contrast cluster (steel + crimson)
  sits in negative space under a value ramp; a scrim that veils the figure destroys it.
  Critique in grayscale first, then in colour.
  <https://www.ctrlpaint.com/library/> (Composition Basics, Emphasis, Form/Value/Light)
- **Motion**: one orchestrated moment beats scattered effects. Tokens here: 180ms micro,
  420ms meso, 820ms macro; staged hero delays 0.45s/0.75s; reduced motion keeps content,
  removes non-essential movement.
  <https://web.dev/learn/css/animations> · <https://web.dev/learn/accessibility/motion>
- **Web Interface Guidelines check**: skip link, `alt=""`, `scroll-margin-top`,
  `:focus-visible`, `color-scheme: dark`, `text-wrap: balance` on the display title,
  explicit image dimensions, `touch-action: manipulation`, no `transition: all`,
  no zoom suppression. All present after this pass.

## Architecture + web lessons

- **State vs rendering**: sampled cells/parts and `layout()` geometry are state;
  `render(t, dt)` is the view. Keep geometry work out of the frame loop — it is done on
  resize and `fonts.ready` only. <https://web.dev/learn/performance/understanding-the-critical-path>
- **Progressive enhancement**: real HTML text with no pre-hidden title, `noscript` art
  fallback, Lenis/CDN failure leaves native scroll, reduced-motion gives static art.
- **Lifecycle**: `ResizeObserver`, `IntersectionObserver`, rAF pauses offscreen/hidden,
  `AbortController` timeouts, `disposed` guards. Listeners must not outlive their owner.
- **Deterministic verification**: `window.__knightParticles.metrics()/seek()` is a
  verification surface. Caveat: particle RNG and adaptive thinning make a frame
  machine-dependent; pin pointer position and `drawN` when comparing screenshots.
- **Defensive boundaries**: tainted-canvas catch, `cells.length < 200` fallback,
  4s image load timeout, manifest gating, SRI on CDN scripts, fail-closed defaults.
- **Curriculum (verified links)**: rendering <https://web.dev/learn/performance> +
  <https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas>;
  modules/tests <https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules> +
  <https://nodejs.org/api/test.html>; accessibility <https://web.dev/learn/accessibility>
  + <https://www.w3.org/WAI/ARIA/apg/>; deployment
  <https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site>.
  One candidate (MDN `How_browsers_render`) returned 404 and was discarded.

## Known limits (do not claim otherwise)

- Full-image particle reconstruction was removed: at this display scale it never resolved the knight. The canvas now adds only a sampled highlight shimmer; restoring the old loop is a separate design decision.
- Image generation is unavailable (invalid credential); the hero is an original hand-authored interpretation, not the supplied reference. It remains stylized/vector rather than painterly realism.
- All four project panels now use real visuals: SplitGuard's shipped CLI screenshot, Exam Reminder AI and ASL Live captured from their own repo UIs, and three real RegainPlus screens.
- Field Web Vitals are unavailable; lab LCP desktop 1.48s / mobile 1.81s only.
- The reference image exists only in chat; generated art is unavailable here.
- Headless software raster frame rates are noisy; compare deltas, not absolutes.
