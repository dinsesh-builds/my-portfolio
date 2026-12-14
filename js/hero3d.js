/* ---------------------------------------------------------------------------
   Hero 3D — native Three.js scene, zero model files.
   One solid subject (a torus knot turned like a workshop material study):
   warm bronze PBR lit by a code-built studio (PMREM from emissive panels),
   amber rim light, one shadow-casting key, ACES filmic grade. Scroll drives
   a measured camera dolly; pointer drives clamped parallax. No post chain —
   the CSS grain and vignette carry the finish so the frame stays cheap.
   --------------------------------------------------------------------------- */
(() => {
  const host = document.getElementById('hero3d');
  const heroSec = document.querySelector('.hero');
  if (!host || !heroSec) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;

  let disposed = false;
  const boot = async () => {
    let T;
    try {
      T = await import('three');
    } catch (e) {
      host.hidden = true;
      return;
    }
    if (disposed) return;

    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);

    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power', preserveDrawingBuffer: true });
    let dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(dpr);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.outputColorSpace = T.SRGBColorSpace;

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(34, 1, 0.1, 60);
    camera.position.set(0, 0.42, 4.35);
    camera.lookAt(0, 0.06, 0);

    /* Code-built studio -> PMREM environment (no HDRI file ships).
       Warm dim room + four emissive panels at calibrated intensities. */
    const envScene = new T.Scene();
    const boxGeo = new T.BoxGeometry();
    boxGeo.deleteAttribute('uv');
    const envRes = [boxGeo];
    const panel = (intensity, color, x, y, z, sx, sy, sz) => {
      const mat = new T.MeshLambertMaterial({ color: 0x000000, emissive: color, emissiveIntensity: intensity });
      envRes.push(mat);
      const mesh = new T.Mesh(boxGeo, mat);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      envScene.add(mesh);
    };
    const roomMat = new T.MeshBasicMaterial({ color: 0x8a7a63, side: T.BackSide });
    envRes.push(roomMat);
    const roomMesh = new T.Mesh(boxGeo, roomMat);
    roomMesh.scale.set(20, 14, 20);
    envScene.add(roomMesh);
    panel(16, 0xfff2df, -3.4, 3.2, 2.6, 0.1, 3.4, 4.2);   /* key softbox, left-top */
    panel(8, 0xffe9c9, 4.2, 1.4, 1.2, 0.1, 3.0, 3.4);    /* fill, right */
    panel(12, 0xffffff, 0, 6.4, 0, 5.0, 0.1, 5.0);      /* top light */
    panel(11, 0xd97706, -0.6, -0.4, -5.6, 4.4, 2.6, 0.1); /* amber back panel tints reflections */
    const pmrem = new T.PMREMGenerator(renderer);
    const envMap = pmrem.fromScene(envScene, 0.02).texture;
    scene.environment = envMap;
    for (const r of envRes) r.dispose();
    pmrem.dispose();

    /* Three-point rig: shadow key, amber rim, weak hemisphere fill. */
    const key = new T.DirectionalLight(0xfff1dd, 2.4);
    key.position.set(1.3, 4.6, 2.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 12;
    key.shadow.camera.left = -2.6; key.shadow.camera.right = 2.6;
    key.shadow.camera.top = 2.6; key.shadow.camera.bottom = -2.6;
    key.shadow.bias = -0.0012;
    key.shadow.radius = 6;
    scene.add(key);
    const rim = new T.PointLight(0xd97706, 14, 10, 2);
    rim.position.set(-2.3, 0.7, -1.9);
    scene.add(rim);
    scene.add(new T.HemisphereLight(0xfff6e8, 0x4a3b28, 0.32));

    /* Ground: shadow only, grounds the object without a visible floor plane. */
    const ground = new T.Mesh(
      new T.PlaneGeometry(14, 14),
      new T.ShadowMaterial({ opacity: 0.16, color: 0x14110f })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1.22;
    ground.receiveShadow = true;
    scene.add(ground);

    /* Subject rig: slot (scroll/zoom framing) -> group (float) -> spin (continuous turn). */
    const slot = new T.Group();
    const floatG = new T.Group();
    const spin = new T.Group();
    const knotGeo = new T.TorusKnotGeometry(0.62, 0.205, 190, 28, 2, 3);
    const knotMat = new T.MeshPhysicalMaterial({
      color: 0xc9853c, metalness: 1, roughness: 0.22, envMapIntensity: 1,
    });
    knotMat.envMap = envMap; /* per-material envMapIntensity needs an explicit envMap */
    const knot = new T.Mesh(knotGeo, knotMat);
    knot.rotation.set(0.3, 0.4, 0);
    knot.castShadow = true;
    spin.add(knot);
    floatG.add(spin);
    slot.add(floatG);
    slot.scale.setScalar(0.82); /* composed size; fit() then guarantees the frame share */
    /* Small satellites: same bronze, smaller knots orbiting the hero form. */
    const satGeo = new T.TorusKnotGeometry(0.11, 0.04, 96, 16, 2, 3);
    const sats = [];
    for (let i = 0; i < 3; i++) {
      const s = new T.Mesh(satGeo, knotMat);
      s.castShadow = true;
      spin.add(s);
      sats.push({ mesh: s, phase: (i / 3) * Math.PI * 2, radius: 0.82 + i * 0.08 });
    }
    scene.add(slot);

    /* Framing: subject sits right-of-center, sized to roughly half the viewport
       height; fit() guarantees that half-width at any aspect. */
    let aspect = 1;
    const slotTag = { portrait: false };
    /* Shot spec (locked framing, measured to the rig): desktop subject occupies
       ~58% of viewport height, sitting right-of-center and vertically centered;
       portrait centers it behind the scrim. FOV derives from the measured
       bounding sphere + the slot offset so the composition holds at any size. */
    /* Locked shot: fixed 34mm-ish lens (FOV 38), subject scaled + offset so the
       composition is identical at every size; portrait only widens the lens. */
    const fit = () => {
      camera.aspect = aspect;
      const portrait = aspect < 0.9;
      camera.fov = portrait ? 48 : 34;
      camera.updateProjectionMatrix();
      slotTag.portrait = portrait;
      slot.scale.setScalar(portrait ? 0.62 : 0.78);
    };
    const resize = () => {
      const r = host.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width));
      const h = Math.max(1, Math.round(r.height));
      aspect = w / h;
      renderer.setSize(w, h, false);
      fit();
    };
    resize();
    const ro = new ResizeObserver(() => { resize(); if (!reduced) drawOnce(); });
    ro.observe(host);

    /* Interaction state — everything lerps, nothing snaps. */
    let tYaw = 0, tPitch = 0, yaw = 0, pitch = 0;
    let scrollP = 0;               // 0 when hero enters, 1 when it leaves
    let entered = false, dragging = false, lastX = 0, lastY = 0, dragId = null;
    let elapsed = 0, last = performance.now();
    let running = false, raf = 0, frameCount = 0, degraded = false;

    const applyPose = (time) => {
      /* Bounded sway only — the composed shot must hold still for the eye:
         spin oscillates ±0.55 rad, no vertical float. */
      floatG.position.y = 0;
      floatG.rotation.y = (reduced ? 0 : Math.sin(time * 0.00038) * 0.05);
      const lockedYaw = reduced ? 0 : Math.sin(time * 0.00016) * 0.28;
      spin.rotation.set(pitch, yaw + lockedYaw, 0);
      for (const s of sats) {
        const a = s.phase + time * 0.00042;
        s.mesh.position.set(Math.cos(a) * s.radius, Math.sin(a * 1.7) * 0.22 - 0.18, Math.sin(a) * s.radius * 0.4);
        s.mesh.rotation.set(a * 0.9, a * 1.3, 0);
      }
      /* Scroll dolly: push in slightly + sink as the hero leaves (measured shot grammar). */
      const sp = scrollP;
      camera.position.set(pitch * 0.25, 0.42 - sp * 0.34, 4.35 - sp * 0.55);
      camera.lookAt(0, 0.02 - sp * 0.1, 0);
      slot.position.x = (slotTag.portrait ? 0 : 0.35) - pitch * 0.08;
    };

    const drawOnce = () => { applyPose(last); renderer.render(scene, camera); };

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dtMs = now - last;
      last = now;
      const dt = Math.min(dtMs / 1000, 0.1);
      elapsed += dtMs;
      const ease = 1 - Math.pow(0.0018, dt);
      if (!dragging) tYaw += (reduced ? 0 : 0.16 * dt);
      yaw += (tYaw - yaw) * ease;
      pitch += (tPitch - pitch) * ease;
      applyPose(now);
      renderer.render(scene, camera);
      /* Adaptive quality: measure after warmup, step DPR down once if slow. */
      frameCount++;
      if (frameCount === 40 && !degraded) {
        const avg = elapsed / 40;
        if (avg > 34) {
          degraded = true;
          dpr = Math.max(1, dpr * 0.7);
          renderer.setPixelRatio(dpr);
          resize();
          renderer.render(scene, camera);
        }
      }
    };
    const start = () => {
      if (raf || reduced) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const stop = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };

    /* Pointer: drag to spin (any pointer), hover parallax on fine pointers. */
    canvas.style.touchAction = 'pan-y';
    canvas.addEventListener('pointerdown', (e) => {
      if (dragId !== null) return;
      dragId = e.pointerId; dragging = true; lastX = e.clientX; lastY = e.clientY;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    });
    canvas.addEventListener('pointermove', (e) => {
      if (dragging && e.pointerId === dragId) {
        tYaw += (e.clientX - lastX) * 0.008;
        tPitch = Math.max(-0.5, Math.min(0.5, tPitch + (e.clientY - lastY) * 0.005));
        lastX = e.clientX; lastY = e.clientY;
        if (reduced) { yaw = tYaw; pitch = tPitch; drawOnce(); }
      } else if (fine && e.pointerType === 'mouse' && !reduced && entered) {
        const r = host.getBoundingClientRect();
        const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
        const ny = ((e.clientY - r.top) / r.height) * 2 - 1;
        tPitch = Math.max(-0.3, Math.min(0.3, ny * 0.13));
        pitch += (tPitch - pitch) * 0.06;
      }
    });
    const endDrag = (e) => { if (e.pointerId === dragId) { dragId = null; dragging = false; } };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    /* Visibility + reduced-motion gating. */
    const io = new IntersectionObserver((entries) => {
      const vis = entries[0].isIntersecting;
      running = vis && !document.hidden;
      if (running && !reduced) { entered = true; start(); }
      else { stop(); if (vis) drawOnce(); }
    }, { threshold: 0.02 });
    io.observe(host);
    const onVis = () => {
      if (document.hidden) stop();
      else if (running && !reduced) start();
    };
    document.addEventListener('visibilitychange', onVis);
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const onMq = () => { if (mq.matches) { stop(); drawOnce(); } };
    mq.addEventListener('change', onMq);

    /* Scroll progress for this hero only (0 at enter, 1 at leave). */
    const onScroll = () => {
      const r = heroSec.getBoundingClientRect();
      const total = r.height;
      scrollP = total > 0 ? Math.min(1, Math.max(0, -r.top / total)) : 0;
      if (reduced) drawOnce();
    };
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      stop();
      host.hidden = true;
    });

    /* Precompile, warm one frame offscreen, then reveal (two rAFs = painted). */
    renderer.compile(scene, camera);
    renderer.render(scene, camera);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (disposed) return;
      host.classList.add('on');
      if (!reduced) { entered = true; start(); }
      else drawOnce();
    }));

    window.__hero3d = { camera, renderer, scene, slot, fit };
    host._hero3dDispose = () => {
      disposed = true;
      stop();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      mq.removeEventListener('change', onMq);
      removeEventListener('scroll', onScroll);
      knotGeo.dispose(); satGeo.dispose(); knotMat.dispose(); envMap.dispose();
      ground.geometry.dispose(); ground.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
  };
  boot();
})();
