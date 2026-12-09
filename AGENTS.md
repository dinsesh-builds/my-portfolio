# room-portfolio — project rules

## Scope
This repository is the ONLY project. Three.js first-person portfolio room
with a baked Blender environment and an original mini desktop called FableOS.

Files you may touch:
index.html, css/style.css, css/os.css, js/main.js,
blender/build_room.py, assets/room.glb, assets/room_bake.png

Never read, write, reference or mention any folder outside this repository.
Never mention: Your Eyes, previs, Seedance, CLEAN, GUIDE, A03, B06, B07, B10,
MP4, ffmpeg, auditorium, heroine, 1080x1920, 24fps.
If a past session mentioned these, that context is wrong. Ignore it.

## Hard rules
1. Never install, reinstall, upgrade or downgrade anything.
2. Never reset Blender (no read_factory_settings, no read_homefile).
3. Never create duplicate or versioned files. Edit in place.
4. Never run a bake unless the message says "run bake".
5. Before overwriting assets/room.glb, rename the existing one to room_prev.glb.
6. One subsystem per pass: geometry, materials, lighting, code, or UI.
7. Verify by reading the file after editing. Never assume an edit applied.
8. If you cannot see an image or a render, say "not visually verified" first.
9. Do not invent background jobs, validation scripts or media files.

## Facts about this project
- Room is baked. Zero real-time lights, no shadow maps, no bloom.
- The computer is powered off: no emission anywhere on monitor, PC or speakers.
- MacScreen and PCGlass stay live meshes with unlit MeshBasicMaterial.
- computerPoint is computed from the MacScreen Box3 centre after GLB load.
- Preview bake 1024/64. Final bake 2048/256, only on explicit instruction.
- Served at http://localhost:8080 via python -m http.server from this folder.
