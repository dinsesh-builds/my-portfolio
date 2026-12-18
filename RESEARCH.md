# Research notes — hero / performance / delivery

Date: 2026-12-17. Scope: the single-page portfolio (`index.html`, `js/knight-particles.js`,
`js/hero-field.js`, `js/motion.js`, `assets/knight-hero.webp`) after the mobile hero fix.
Method: official docs first (MDN, web.dev, GitHub Docs), then local lab measurement in
headless Edge/Playwright. Lab numbers are not field data — see limits below.

## VERIFIED — official sources

- Canvas: batch draw calls, avoid state changes, use integer coordinates, use
  `requestAnimationFrame`, pre-render repeated primitives once, and layer canvases for
  static content. `getContext('2d', { willReadFrequently: true })` is right when sampling
  pixels once. OffscreenCanvas/worker rendering is available but only justified for heavy
  work; a transfer adds complexity. DPR should be exact — fractional values can cause
  moiré; `ResizeObserver` with `device-pixel-content-box` is the precise fix.
  <https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas>
  <https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices>
- LCP: target <= 2.5s at the 75th percentile. The LCP resource must be discoverable in
  the initial HTML (`src`/`srcset` on `<img>`); `<link rel=preload>` mainly helps images
  hidden behind CSS/JS. `fetchpriority="high"` on one or two likely LCP images; never
  lazy-load the LCP image. Fonts with `font-display: swap` don't block text rendering.
  <https://web.dev/optimize-lcp>
- Core Web Vitals thresholds: LCP <= 2.5s, INP <= 200ms, CLS <= 0.1, measured at p75,
  segmented mobile/desktop. Field data (CrUX/RUM) is authoritative over lab tools.
  <https://web.dev/articles/vitals>
- Responsive images: `srcset`/`sizes` for resolution; `<picture>` with `media` for art
  direction (different crops). Art direction is aesthetic, not a direct speed win —
  the byte win comes from smaller files. The inner `<img>` must be last and usable as a
  fallback. <https://web.dev/learn/images/prescriptive> <https://web.dev/learn/design/picture-element>
- `prefers-reduced-motion: reduce` means remove non-essential motion, keep essential
  content. A static fallback is the recommended complementary experience.
  <https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion>
- GitHub Pages publishes pushed static files; allow up to 10 minutes for propagation.
  `.nojekyll` disables the Jekyll build (already present).
  <https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages>

## EXPERIMENTAL — measured here (lab, localhost, headless, software raster)

- LCP desktop 1.48s on `H1.hero-title` (text); mobile 1.81s on `IMG.hero-scene`
  (62,844-byte WebP). CLS desktop 0.026, mobile 0. No field/CrUX data available.
- Version query strings (`?v=39`) were served live after ~40s in repeated push polls —
  works in practice, but GitHub's docs do not specify query-string cache behaviour.
- One `<img>` with `fetchpriority="high"` + `decoding="async"` + width/height and
  preconnects for Google Fonts / jsDelivr is already in the markup.
- The desktop particle field follows the MDN advice: one bucketed path fill per colour/
  alpha, integer rect coords, one-time image sampling, rAF, pause offscreen/hidden,
  reduced-motion static fallback. No `shadowBlur`, no per-particle image draws.

## CONCLUSIONS — keep as is

- Don't add an image preload: the hero `<img>` is already in initial HTML, so the
  preload scanner sees it; preload mainly helps JS/CSS-hidden resources.
- Don't move the particle field into a worker: 26k rects in a bucketed path is already
  cheap; a worker would complicate the pointer wake and lifecycle for no measured win.
- Don't change reduced-motion behaviour: static art + no rAF canvas already matches the
  guidance and verifies as `no-kp`.
- Don't add `content-visibility`/aggressive containment to sections: ScrollTrigger and
  in-page anchors depend on those boxes being laid out; no evidence of a problem.

## OPTIONAL — only if a future ticket asks for it

- A portrait-cropped WebP via `<picture media="(max-width: 900px)">` would cut the
  current 1600x1249 source's unused pixels on phones (displayed ~452x378 CSS at DPR 2).
  Need to re-tune the sampler/figure anchors for the new crop; benefit is small because
  the current file is already ~62KB. Aesthetic crop, not a LCP fix.
- Exact DPR via `ResizeObserver({box:'device-pixel-content-box'})` if fractional-DPR
  blur/moiré is ever observed on a specific machine.
- RUM via the `web-vitals` library if real-user numbers are wanted; the site has no
  analytics today and lab numbers should not be presented as field data.

## Limits / UNRESOLVED

- No CrUX/RUM data: this portfolio likely has too little traffic for URL-level field
  data. All numbers above are lab-only and machine-dependent.
- The cinematic reference artwork is not on disk; image generation is unavailable in
  this environment. Current art is the baked `assets/knight-hero.webp`; its source SVGs
  were removed from the working tree (tracked versions recoverable from git history).
