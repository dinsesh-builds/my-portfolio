# Dinesh M — Portfolio

Live site: <https://dinsesh-builds.github.io/my-portfolio/>

Creative-developer portfolio: selected projects with example-output panels,
upstream open-source work, a stack table, and contact. Single page, no build
step — static HTML/CSS/JS served by GitHub Pages.

## Stack

- Languages: Python, JavaScript, TypeScript, Go, Kotlin
- Web: HTML/CSS, FastAPI, REST APIs
- ML & vision: scikit-learn, NumPy, MediaPipe, ONNX, Tesseract OCR
- Tools: Git, GitHub Pages, Godot (prototypes)

## Repo layout

- `index.html` — semantic markup, metadata and config only (~26KB)
- `css/site.css` — design tokens, layout and components; `css/motion.css` — motion + type tokens
- `js/site.js` — reveal/scroll/menu/pause behaviour; `js/motion.js`, `js/hero-field.js`, `js/knight-particles.js` — GSAP reveals + manifest, ambient dust, and the art-forward hero (baked scene always readable, sampled highlight shimmer and petals)
- `assets/knight-v3.svg` → `assets/knight-{bg,mid,fore}.webp` — reference-inspired storm-sky, rose-field and profile kneeling-knight scene split into depth layers (background / knight / foreground bokeh) for the slow cinematic camera; figure anchors are sampled from the mid layer at runtime
- `assets/` — project screenshots: drop the file in **and** list its filename in `assets/shots.json`; RegainPlus is already swapped in from three real app screens

## Run locally

```bash
python -m http.server 8080
# then open http://localhost:8080/
```

## Verify

With the local server running (`python -m http.server 8080`):

```bash
python tests/verify_site.py
```

The suite checks console errors, overflow, hero art, heading structure, reduced-motion
behaviour, contact-rule clearance and the pause control at desktop/mobile/small viewports. It needs
`playwright` and Chromium/Edge installed. `RESEARCH.md` and `LESSONS.md` hold the
measured findings and the defect casebook behind these checks.

## Contact

- GitHub: <https://github.com/dinsesh-builds>
- LinkedIn: <https://www.linkedin.com/in/dinesh-m-cs/>
- Email: <csdinesh1062006@gmail.com>
