// Homepage cursor field: pixie-dust back layer + glow halo / comet / click ring front layer.
// Velocity-mapped emission, damped emitter, pooled particles, stops dead when idle or hidden.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  if (reduce || !fine) return;

  const back = document.createElement('canvas');
  back.className = 'cursor-trail';
  back.setAttribute('aria-hidden', 'true');
  const front = document.createElement('canvas');
  front.className = 'cursor-front';
  front.setAttribute('aria-hidden', 'true');
  document.body.append(back, front);
  const btx = back.getContext('2d');
  const ftx = front.getContext('2d');

  let W = 0, H = 0;
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    for (const cv of [back, front]) {
      cv.width = W * dpr; cv.height = H * dpr;
    }
    btx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ftx.setTransform(dpr, 0, 0, dpr, 0, 0);
    btx.lineCap = 'round'; btx.lineJoin = 'round';
    ftx.lineCap = 'round'; ftx.lineJoin = 'round';
  }
  resize();
  addEventListener('resize', resize, { passive: true });

  // Pre-rendered sprites (back dust + front halo), stamped additively — no shadowBlur.
  function makeSprite(stops, size) {
    const c = document.createElement('canvas'); c.width = c.height = size || 64;
    const g = c.getContext('2d');
    const h = c.width / 2;
    const gr = g.createRadialGradient(h, h, 0, h, h, h);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
    return c;
  }
  const SPRITES = [
    makeSprite([[0, 'rgba(255,240,205,1)'], [0.35, 'rgba(232,199,120,0.5)'], [1, 'rgba(201,162,75,0)']]),
    makeSprite([[0, 'rgba(238,230,210,1)'], [0.35, 'rgba(214,196,160,0.45)'], [1, 'rgba(201,162,75,0)']]),
    makeSprite([[0, 'rgba(255,214,140,1)'], [0.35, 'rgba(220,165,80,0.5)'], [1, 'rgba(201,162,75,0)']])
  ];
  const SPRITES_LIGHT = [
    makeSprite([[0, 'rgba(196,102,58,0.9)'], [0.35, 'rgba(196,102,58,0.4)'], [1, 'rgba(196,102,58,0)']]),
    makeSprite([[0, 'rgba(180,92,48,0.9)'], [0.35, 'rgba(180,92,48,0.4)'], [1, 'rgba(180,92,48,0)']])
  ];
  const HALO_DARK = makeSprite([[0, 'rgba(201,162,75,0.22)'], [0.5, 'rgba(201,162,75,0.08)'], [1, 'rgba(201,162,75,0)']], 128);
  const HALO_LIGHT = makeSprite([[0, 'rgba(196,102,58,0.18)'], [0.5, 'rgba(196,102,58,0.07)'], [1, 'rgba(196,102,58,0)']], 128);

  const TONES = {
    dark:  { core: '255,240,205', glow: '201,162,75', blend: 'lighter' },
    light: { core: '180,92,48',   glow: '196,102,58',  blend: 'source-over' }
  };

  // cubic-bezier(0.22, 0.61, 0.36, 1) evaluated by Newton iteration (ring easing).
  function cubicBezier(x1, y1, x2, y2) {
    const sx = (t) => { const u = 1 - t; return 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t; };
    const sy = (t) => { const u = 1 - t; return 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t; };
    const dx = (t) => { const u = 1 - t; return 3 * u * u * x1 + 6 * u * t * (x2 - x1) + 3 * t * t * (1 - x2); };
    return (x) => {
      let t = x;
      for (let i = 0; i < 4; i++) {
        const err = sx(t) - x;
        if (Math.abs(err) < 1e-4) break;
        const d = dx(t);
        if (Math.abs(d) < 1e-4) break;
        t -= err / d;
      }
      return sy(Math.min(1, Math.max(0, t)));
    };
  }
  const ringEase = cubicBezier(0.22, 0.61, 0.36, 1);

  // ---- state ----
  let px = -9999, py = -9999;            // raw pointer
  let ex = -9999, ey = -9999;            // damped emitter (back layer)
  let hx = -9999, hy = -9999;            // halo position (front layer, critically damped)
  let pvx = 0, pvy = 0;                  // smoothed pointer velocity px/s
  let lastMoveT = 0, emitAcc = 0;
  let onLight = false;
  let running = false, raf = null, lastFrame = 0;
  const samples = [];                    // comet trail: last 24 pointer samples {x,y,t}
  const rings = [];                      // click rings {x,y,t0,light}
  const MAX_P = 200;
  const parts = Array.from({ length: MAX_P }, () => ({ on: false }));
  let pi = 0;

  function rand(a, b) { return a + Math.random() * (b - a); }

  function spawn(x, y, burst) {
    const p = parts[pi]; pi = (pi + 1) % MAX_P;
    const ang = Math.random() * Math.PI * 2;
    p.on = true;
    p.x = x; p.y = y;
    if (burst) {
      const sp = rand(30, 120);
      p.vx = Math.cos(ang) * sp; p.vy = Math.sin(ang) * sp;
      p.max = rand(450, 700);
      p.size = rand(3, 7);
    } else {
      p.vx = -pvx * 0.06 + rand(-12, 12);
      p.vy = -pvy * 0.06 + rand(3, 13);
      p.max = rand(450, 700);
      p.size = rand(2.4, 8.4);         // core radius 0.4–1.4px, stamped ~6x for glow
    }
    p.life = 0;
    p.curlPh = rand(0, Math.PI * 2);
    p.tw = rand(1.2, 3.4);
    p.buoy = rand(-3, 6);
    p.alpha = rand(0.45, 0.9);
    p.sprite = onLight
      ? SPRITES_LIGHT[Math.random() < 0.5 ? 0 : 1]
      : (Math.random() < 0.15 ? SPRITES[2] : (Math.random() < 0.5 ? SPRITES[0] : SPRITES[1]));
  }

  function start() {
    if (!running && !document.hidden) { running = true; lastFrame = performance.now(); raf = requestAnimationFrame(frame); }
  }
  function stopLoop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    btx.clearRect(0, 0, W, H);
    ftx.clearRect(0, 0, W, H);
  }

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const now = performance.now();
    const x = e.clientX, y = e.clientY;
    if (px > -9000 && lastMoveT > 0) {
      const dtMs = Math.max(now - lastMoveT, 1);
      pvx = pvx * 0.6 + ((x - px) / dtMs * 1000) * 0.4;
      pvy = pvy * 0.6 + ((y - py) / dtMs * 1000) * 0.4;
    }
    px = x; py = y; lastMoveT = now;
    if (ex < -9000) { ex = x; ey = y; hx = x; hy = y; }
    samples.push({ x, y, t: now });
    if (samples.length > 24) samples.shift();
    const zone = e.target.closest ? e.target.closest('[data-cursor-tone]') : null;
    onLight = !!(zone && zone.dataset.cursorTone === 'light');
    start();
  }, { passive: true });

  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    for (let i = 0; i < 10; i++) spawn(e.clientX, e.clientY, true);
    rings.push({ x: e.clientX, y: e.clientY, t0: performance.now(), light: onLight });
    start();
  }, { passive: true });

  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) { px = py = -9999; } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopLoop(); });

  function frame(now) {
    if (!running) return;
    if (document.hidden) { stopLoop(); return; }
    const dt = Math.min((now - lastFrame) / 1000, 0.05); lastFrame = now;
    const tone = onLight ? TONES.light : TONES.dark;

    // Velocity decays fast once the hand stops, so emission dies with the motion.
    if (now - lastMoveT > 60) {
      const dec = Math.exp(-8 * dt);
      pvx *= dec; pvy *= dec;
    }
    const speed = Math.hypot(pvx, pvy);

    // Damped emitter chases the pointer; emission is velocity-mapped (0 below 60px/s, 6/frame at 800+).
    if (px > -9000) {
      const k = 1 - Math.exp(-14 * dt);
      ex += (px - ex) * k;
      ey += (py - ey) * k;
      hx += (px - hx) * 0.18;
      hy += (py - hy) * 0.18;
      if (speed >= 60) {
        const f = Math.min(1, (speed - 60) / 740);
        emitAcc += f * 6 * dt * 60;
        let n = Math.min(6, Math.floor(emitAcc));
        emitAcc -= Math.floor(emitAcc);
        while (n-- > 0) spawn(ex + rand(-8, 8), ey + rand(-8, 8), false);
      }
    }

    // ---- back layer: pixie dust ----
    btx.clearRect(0, 0, W, H);
    btx.globalCompositeOperation = onLight ? 'source-over' : 'lighter';
    let alive = false;
    for (let i = 0; i < MAX_P; i++) {
      const p = parts[i];
      if (!p.on) continue;
      p.life += dt * 1000;
      if (p.life >= p.max) { p.on = false; continue; }
      alive = true;
      const damp = Math.max(0, 1 - 1.1 * dt);
      p.vx *= damp; p.vy *= damp;
      p.vx += Math.sin(now * 0.0013 + p.curlPh) * 14 * dt;
      p.vy += Math.cos(now * 0.0011 + p.curlPh * 1.7) * 10 * dt;
      p.vy -= p.buoy * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const u = p.life / p.max;
      const env = Math.pow(Math.sin(Math.PI * Math.min(u, 1)), 1.3);
      const tw = 0.55 + 0.45 * Math.sin(now * 0.001 * p.tw + p.curlPh);
      btx.globalAlpha = Math.min(1, p.alpha * env * tw);
      btx.drawImage(p.sprite, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    btx.globalAlpha = 1;
    btx.globalCompositeOperation = 'source-over';

    // ---- front layer: halo, comet, click rings ----
    ftx.clearRect(0, 0, W, H);
    ftx.globalCompositeOperation = tone.blend;
    if (px > -9000) {
      ftx.globalAlpha = 1;
      ftx.drawImage(onLight ? HALO_LIGHT : HALO_DARK, hx - 80, hy - 80, 160, 160);
      // Halo alone does not keep the loop alive: at rest the field goes fully clear.
    }
    while (samples.length && now - samples[0].t > 260) samples.shift();
    if (samples.length > 1) {
      for (let i = 1; i < samples.length; i++) {
        const p = samples[i], prev = samples[i - 1];
        const f = Math.max(0, 1 - (now - p.t) / 260);
        if (f <= 0) continue;
        const sx = i === 1 ? prev.x : (prev.x + p.x) / 2;
        const sy = i === 1 ? prev.y : (prev.y + p.y) / 2;
        const last = i === samples.length - 1;
        const exx = last ? p.x : (p.x + samples[i + 1].x) / 2;
        const eyy = last ? p.y : (p.y + samples[i + 1].y) / 2;
        ftx.beginPath();
        ftx.moveTo(sx, sy);
        if (last) ftx.lineTo(exx, eyy); else ftx.quadraticCurveTo(p.x, p.y, exx, eyy);
        ftx.strokeStyle = 'rgba(' + tone.glow + ',' + (0.35 * f).toFixed(3) + ')';
        ftx.lineWidth = 10 * f; ftx.stroke();
        ftx.strokeStyle = 'rgba(' + tone.core + ',' + (0.9 * f).toFixed(3) + ')';
        ftx.lineWidth = 1.6 * f; ftx.stroke();
      }
      alive = true;
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      const u = (now - r.t0) / 420;
      if (u >= 1) { rings.splice(i, 1); continue; }
      alive = true;
      const rad = 180 * ringEase(u);
      ftx.globalCompositeOperation = r.light ? 'source-over' : 'lighter';
      ftx.beginPath(); ftx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ftx.strokeStyle = r.light ? 'rgba(180,92,48,' + (0.5 * (1 - u)).toFixed(3) + ')' : 'rgba(255,240,205,' + (0.5 * (1 - u)).toFixed(3) + ')';
      ftx.lineWidth = 1; ftx.stroke();
    }
    ftx.globalAlpha = 1;
    ftx.globalCompositeOperation = 'source-over';

    const haloMoving = px > -9000 && (Math.abs(px - hx) > 0.6 || Math.abs(py - hy) > 0.6);
    if (alive || haloMoving) raf = requestAnimationFrame(frame);
    else stopLoop();
  }
})();
