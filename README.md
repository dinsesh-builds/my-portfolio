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

- `index.html` — the whole site (inline CSS/JS design system, warm ink + cream paper + amber, Instrument Serif / Manrope / IBM Plex Mono)
- `css/motion.css` — motion + type tokens, cursor FX
- `js/motion.js`, `js/hero-field.js`, `js/knight-particles.js` — homepage motion system, ambient hero dust, and the art-forward hero: the baked knight scene stays readable on every viewport while a small sampled highlight shimmer and drifting petals add life (reduced motion = static art)
- `assets/knight-v3.svg` → `assets/knight-hero.webp` — reference-inspired storm-sky, rose-field and kneeling-knight scene, baked to 1600×1249 (~97KB); figure anchors are sampled at runtime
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
behaviour and the contact-rule clearance at desktop/mobile/small viewports. It needs
`playwright` and Chromium/Edge installed. `RESEARCH.md` and `LESSONS.md` hold the
measured findings and the defect casebook behind these checks.

## Contact

- GitHub: <https://github.com/dinsesh-builds>
- LinkedIn: <https://www.linkedin.com/in/dinesh-m-cs/>
- Email: <csdinesh1062006@gmail.com>
