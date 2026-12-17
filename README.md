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
- `assets/knight-v2.svg` → `assets/knight-hero.webp` — hand-authored midnight knight scene, baked to the particle sampling source (`assets/knight.svg` is the original supplied artwork, static fallback)
- `assets/` — project screenshots when supplied: drop the file in **and** list its filename in `assets/shots.json` to swap it into the example panel

## Run locally

```bash
python -m http.server 8080
# then open http://localhost:8080/
```

## Contact

- GitHub: <https://github.com/dinsesh-builds>
- LinkedIn: <https://www.linkedin.com/in/dinesh-m-cs/>
- Email: <csdinesh1062006@gmail.com>
