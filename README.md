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
- `js/motion.js`, `js/hero-field.js`, `js/knight-particles.js` — homepage motion system, ambient hero dust, and the golden-particle knight (formation → hand-with-flower rig → lightning flash → disintegration loop)
- `assets/knight.svg` — supplied knight artwork (particle sampling source + static fallback)
- `assets/` — project screenshots when supplied (auto-swap into the example panels)

## Run locally

```bash
python -m http.server 8080
# then open http://localhost:8080/
```

## Contact

- GitHub: <https://github.com/dinsesh-builds>
- LinkedIn: <https://www.linkedin.com/in/dinesh-m-cs/>
- Email: <csdinesh1062006@gmail.com>
