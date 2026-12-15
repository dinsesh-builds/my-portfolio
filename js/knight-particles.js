/* ---------------------------------------------------------------------------
   Knight particle field — a cinematic golden-dust formation of the hero art.
   The supplied knight artwork (assets/knight.svg, user-provided) is sampled
   once into a GPU point cloud. Sequence per loop:
     formation (gold dust -> artwork colour) -> settle + reach lift + wind ->
     lightning flash -> disintegration -> dark hold -> repeat.
   Adaptive counts, DPR-capped, pauses offscreen/hidden, reduced-motion shows
   a settled still, WebGL failure leaves the blended SVG hero untouched.
   --------------------------------------------------------------------------- */
(() => {
  const host = document.getElementById('hero3d');
  const heroSec = document.querySelector('.hero');
  const sourceImg = host && host.querySelector('.hero-scene');
  if (!host || !heroSec || !sourceImg) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (reduced || !window.WebGLRenderingContext) return;

  let disposed = false;
  const TARGETS = { desktop: 90000, coarse: 34000 };
  const SAMPLE_W = 480;
  const GOLD = [0.93, 0.68, 0.30];

  const boot = async () => {
    let T;
    try {
      T = await import('three');
    } catch (e) {
      return; /* CDN fail: static blended SVG hero remains */
    }
    if (disposed) return;

    /* --- Sample the artwork (offscreen 2D readback, once) --- */
    await new Promise((res) => {
      if (sourceImg.complete && sourceImg.naturalWidth) res();
      else {
        sourceImg.addEventListener('load', res, { once: true });
        setTimeout(res, 4000);
      }
    });
    if (disposed || !sourceImg.naturalWidth) return;

    const sw = SAMPLE_W;
    const sh = Math.round((sourceImg.naturalHeight / sourceImg.naturalWidth) * SAMPLE_W);
    const sc = document.createElement('canvas');
    sc.width = sw; sc.height = sh;
    const sctx = sc.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(sourceImg, 0, 0, sw, sh);
    let data;
    try {
      data = sctx.getImageData(0, 0, sw, sh).data;
    } catch (e) {
      return; /* tainted/unreadable: static hero remains */
    }
    const targetCount = coarse ? TARGETS.coarse : TARGETS.desktop;
    const pool = [];
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const i = (y * sw + x) * 4;
        const a = data[i + 3];
        if (a < 40) continue;
        const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        /* density ∝ luminance: bright figure/rose dense, dark sky sparse */
        const w = 0.12 + lum * 1.5;
        pool.push({ x, y, r, g, b, w });
      }
    }
    if (pool.length < 200) return;
    const totalW = pool.reduce((s, p) => s + p.w, 0);
    const N = Math.min(targetCount, pool.length * 4);
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const dat = new Float32Array(N * 4); /* delay, seed, depth, reachWeight */
    const pick = () => {
      let t = Math.random() * totalW;
      for (let i = 0; i < pool.length; i++) {
        t -= pool[i].w;
        if (t <= 0) return pool[i];
      }
      return pool[pool.length - 1];
    };
    for (let i = 0; i < N; i++) {
      const p = pick();
      const u = p.x / sw, v = p.y / sh;
      pos[i * 3] = (u - 0.5) * 2;          /* normalised source space; cover-fit applied in resize() */
      pos[i * 3 + 1] = (v - 0.5) * 2;      /* canvas readback rows run top->bottom; ortho top=-1 keeps v=0 at top */
      pos[i * 3 + 2] = 0;
      col[i * 3] = p.r; col[i * 3 + 1] = p.g; col[i * 3 + 2] = p.b;
      /* reach weight: upper-center band (arm + rose region) lifts most */
      const reach = Math.max(0, 1 - Math.abs(u - 0.68) * 2.6) * Math.max(0, 1 - Math.abs(v - 0.42) * 2.2);
      dat[i * 4] = Math.random();
      dat[i * 4 + 1] = Math.random() * Math.PI * 2;
      dat[i * 4 + 2] = (Math.random() - 0.5) * 0.35;
      dat[i * 4 + 3] = reach;
    }

    /* --- Renderer / scene --- */
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
    host.appendChild(canvas);
    let dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 10);
    camera.position.z = 5;

    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    geo.setAttribute('aData', new T.BufferAttribute(dat, 4));
    geo.boundingSphere = new T.Sphere(new T.Vector3(), 4);

    const uniforms = {
      uTime: { value: 0 },
      uForm: { value: 0 },        /* 0 scattered -> 1 formed */
      uFlash: { value: 0 },       /* lightning pulse 0..1 */
      uPixelRatio: { value: dpr },
      uScale: { value: 3.2 },
      uGold: { value: new T.Vector3(GOLD[0], GOLD[1], GOLD[2]) },
      uAspect: { value: 1 }
    };
    const mat = new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `
        attribute vec3 color;
        attribute vec4 aData;
        uniform float uTime, uForm, uFlash, uPixelRatio, uAspect, uScale;
        varying vec3 vColor;
        varying float vFade;
        void main() {
          float delay = aData.x;
          float seed = aData.y;
          float depth = aData.z;
          float reachW = aData.w;
          /* normalised so lp==1 for EVERY particle at uForm==1 (settled = image) */
          float lp = clamp((clamp(uForm, 0.0, 1.0) - delay * 0.35) / 0.65, 0.0, 1.0);
          float ease = 1.0 - pow(1.0 - lp, 3.0);
          vec3 target = position;
          /* wind: gentle sway, stronger low in the field (flowers) */
          float windAmt = mix(0.012, 0.045, smoothstep(-0.35, 0.9, target.y));
          target.x += sin(uTime * 0.9 + seed + target.y * 3.0) * windAmt;
          target.y += cos(uTime * 0.7 + seed * 1.7) * windAmt * 0.5;
          /* reach lift: arm/rose region rises during settle, holds, then lowers as the loop disintegrates */
          float reachPhase = smoothstep(0.72, 0.92, uForm);
          target.y += reachW * 0.10 * reachPhase;
          target.x += reachW * 0.035 * reachPhase;
          target.z += depth * reachPhase * 0.4;
          /* scattered spawn: wide, drifting dust volume */
          vec3 scatter = vec3(
            target.x + sin(seed * 12.9898) * 0.32,
            target.y + cos(seed * 7.233) * 0.26 + sin(uTime * 0.35 + seed) * 0.05,
            depth * 2.2 + sin(seed * 3.1) * 0.5);
          vec3 pos3 = mix(scatter, target, ease);
          pos3.z += depth * (1.0 - ease) * 0.6;
          vec4 mv = modelViewMatrix * vec4(pos3, 1.0);
          gl_Position = projectionMatrix * mv;
          float size = mix(2.6, 1.7, ease) * (0.7 + fract(seed * 0.37) * 0.7);
          gl_PointSize = clamp(size * uPixelRatio * uScale, 1.0, 18.0);
          gl_PointSize *= (0.35 + 0.65 * ease);
          vec3 gold = vec3(0.93, 0.68, 0.30);
          vec3 settled = color * 1.25;
          vec3 mixed = mix(gold, settled, ease);
          mixed += vec3(1.0, 0.72, 0.38) * uFlash * 0.9;
          vColor = mixed;
          vFade = (0.12 + 0.88 * ease) * (0.75 + 0.25 * sin(seed * 5.0 + uTime * 1.3));
        }`,
      fragmentShader: `
        varying vec3 vColor;
        varying float vFade;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          float fall = smoothstep(0.5, 0.05, d);
          gl_FragColor = vec4(vColor, fall * vFade);
        }`
    });
    const points = new T.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);

    /* Lightning bolt: additive line strip, top-right, strikes during settle.
       Points live in the same normalised source space as the particles. */
    const boltPts = [
      [0.86, 1.05], [0.80, 0.78], [0.87, 0.72], [0.78, 0.55], [0.85, 0.5], [0.76, 0.34]
    ].map(([x, y]) => new T.Vector3((x - 0.5) * 2, (y - 0.5) * 2, 0.4));
    const boltGeo = new T.BufferGeometry().setFromPoints(boltPts);
    const boltMat = new T.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
    const bolt = new T.Line(boltGeo, boltMat);
    scene.add(bolt);

    const srcAspect = sw / sh;
    const resize = () => {
      const r = host.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
      renderer.setSize(w, h, false);
      const a = w / h;
      uniforms.uAspect.value = a;
      uniforms.uPixelRatio.value = renderer.getPixelRatio() || dpr;
      /* Ortho world stays [-1,1] x [-1,1] in SOURCE space (undistorted, 1:1 with
         the sampling grid). Cover-fit is done by scaling the POINTS object:
         object scale = max(stageAspect/srcAspect, 1) on x — extra width crops. */
      camera.left = -1; camera.right = 1; camera.top = 1; camera.bottom = -1;
      const s = Math.max(a / srcAspect, 1);
      points.scale.set(s, 1, 1);
      bolt.scale.set(s, 1, 1);
      camera.updateProjectionMatrix();
      /* point size in device px: settled ~1.6 css px at any height */
      uniforms.uScale.value = Math.max(1, (h / 2) * 0.0018);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    /* Timeline (seconds): form 0-7, settle+reach 7-13, lightning ~11.5, disintegrate 14-20, dark hold 20-23 */
    const LOOP = 23;
    let raf = 0, running = false, startT = performance.now(), elapsed = 0;
    const easeIO = (x) => x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    const phaseAt = (t) => {
      if (t < 7) return easeIO(t / 7);
      if (t < 14) return 1 + easeIO((t - 7) / 7) * 0.5;
      if (t < 20) return 1.5 - easeIO((t - 14) / 6) * 1.5;
      return 0;
    };
    /* Settled-state guard: outside formation/disintegration the field must hold
       POSITIONS (wind only). uForm>1 inverts the scatter mix — clamp the mix. */
    const clampFormForMix = (f) => Math.min(1, Math.max(0, f));
    const flashAt = (t) => {
      const hit = (c) => Math.exp(-Math.pow((t - c) / 0.09, 2));
      return Math.min(1, hit(11.4) * 0.9 + hit(11.65) * 0.55 + hit(18.2) * 0.35);
    };
    const frame = (now) => {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      const t = ((now - startT) / 1000 + elapsed) % LOOP;
      uniforms.uTime.value = now / 1000;
      /* drive reach from the timeline directly (not from clamped uForm) */
      uniforms.uForm.value = clampFormForMix(phaseAt(t));
      uniforms.uFlash.value = flashAt(t) * 0.85;
      boltMat.opacity = flashAt(t) * 0.85;
      renderer.render(scene, camera);
    };
    const start = () => {
      if (running || document.hidden) return;
      running = true;
      startT = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      if (!running) return;
      elapsed += (performance.now() - startT) / 1000;
      running = false;
      if (raf) cancelAnimationFrame(raf);
    };
    const io = new IntersectionObserver((en) => {
      if (en[0].isIntersecting) {
        host.classList.add('kp-on');
        start();
      } else stop();
    }, { threshold: 0.02 });
    io.observe(host);
    const onVis = () => { document.hidden ? stop() : start(); };
    document.addEventListener('visibilitychange', onVis);

    /* Reveal: paint the settled frame, swap it in, then run the loop from
       darkness so formation is the first motion the visitor sees. */
    uniforms.uForm.value = 1.0;
    renderer.compile(scene, camera);
    renderer.render(scene, camera);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (disposed) return;
      host.classList.add('kp-live');
      sourceImg.style.opacity = '0';
      elapsed = 0;
      start();
    }));

    host._kpDispose = () => {
      disposed = true;
      stop();
      io.disconnect(); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      geo.dispose(); mat.dispose(); boltGeo.dispose(); boltMat.dispose();
      renderer.dispose(); renderer.forceContextLoss();
    };
    window.__knightParticles = { count: N, pool: pool.length };
  };
  boot();
})();
