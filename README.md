# Dinesh M — Portfolio

Live site: <https://dinsesh-builds.github.io/my-portfolio/>
3D room: <https://dinsesh-builds.github.io/my-portfolio/room.html>

Creative-developer portfolio: selected projects, upstream open-source work,
and a walkable first-person 3D room (Three.js + baked Blender lightmap) with
an original in-room desktop called FableOS.

## Stack

- Languages: Python, JavaScript, TypeScript, Go, Kotlin
- Web & 3D: Three.js, WebGL, HTML/CSS, FastAPI, REST APIs
- Modelling: Blender (baked lightmap, zero real-time lights), Sculta
- ML & vision: scikit-learn, NumPy, MediaPipe, ONNX, Tesseract OCR
- Tools: Git, GitHub Pages, Godot (prototypes)

## Repo layout

- `index.html` — homepage (inline CSS/JS design system in `css/motion.css`)
- `room.html` — the 3D room + FableOS (`css/style.css`, `css/os.css`, `js/main.js`)
- `js/motion.js`, `js/hero-field.js` — homepage motion system and ambient hero field
- `blender/build_room.py` — room build + lightmap bake → `assets/room.glb`
- `assets/` — baked room, poster, and social preview image

## Run locally

```bash
python -m http.server 8080
# then open http://localhost:8080/
```

Room models are authored with Sculta (declarative pipe scripts), imported
into Blender, joined with the room shell, and baked to a single lightmap —
no real-time lights, no shadow maps at runtime.

## Contact

- GitHub: <https://github.com/dinsesh-builds>
- LinkedIn: <https://www.linkedin.com/in/dinesh-m-cs/>
- Email: <csdinesh1062006@gmail.com>
