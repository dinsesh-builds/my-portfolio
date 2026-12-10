// Glowing cursor trail with tiny spark particles. Homepage only.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  if (reduce || !fine) return;

  const cv = document.createElement('canvas');
  cv.className = 'cursor-trail';
  cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');

  let W = 0, H = 0;
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }
  resize();
  addEventListener('resize', resize, { passive: true });

  // ---- tuning knobs ----
  const TRAIL = 22;          // points in the line
  const TRAIL_LIFE = 260;    // ms a point stays visible
  const MAX_P = 140;         // particle pool size
  const TONES = {
    dark:  { core: '255,236,200', glow: '232,164,92', blend: 'lighter' },     // cream core, amber glow
    light: { core: '196,102,58',  glow: '196,102,58', blend: 'source-over' }  // rust on cream sections
  };

  const pts = Array.from({ length: TRAIL }, () => ({ x: 0, y: 0, t: -1e9 }));
  let head = 0;
  const parts = Array.from({ length: MAX_P }, () => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, r: 1, on: false }));
  let pi = 0;
  let tone = TONES.dark;
  let lx = null, ly = null, running = false, last = 0;

  function spawn(x, y, n, speed, spread) {
    for (let i = 0; i < n; i++) {
      const p = parts[pi]; pi = (pi + 1) % MAX_P;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      p.on = true;
      p.x = x + (Math.random() - 0.5) * spread;
      p.y = y + (Math.random() - 0.5) * spread;
      p.vx = Math.cos(a) * s;
      p.vy = Math.sin(a) * s - 0.008;          // slight lift at birth
      p.max = 500 + Math.random() * 500;
      p.life = p.max;
      p.r = 0.5 + Math.random() * 1.0;          // 1 to 3 px dots
    }
  }

  function start(now) {
    if (!running) { running = true; last = now; requestAnimationFrame(frame); }
  }

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const now = performance.now();
    const x = e.clientX, y = e.clientY;
    const p = pts[head]; p.x = x; p.y = y; p.t = now;
    head = (head + 1) % TRAIL;

    if (lx !== null) {
      const sp = Math.hypot(x - lx, y - ly);
      if (sp > 2) spawn(x, y, Math.min(3, 1 + (sp / 18 | 0)), 0.04, 6);
    }
    lx = x; ly = y;

    const zone = e.target.closest ? e.target.closest('[data-cursor-tone]') : null;
    tone = zone && zone.dataset.cursorTone === 'light' ? TONES.light : TONES.dark;
    start(now);
  }, { passive: true });

  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    spawn(e.clientX, e.clientY, 14, 0.16, 2);   // click burst
    start(performance.now());
  }, { passive: true });

  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) lx = ly = null; });

  function frame(now) {
    const dt = Math.min(now - last, 50); last = now;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = tone.blend;
    let alive = false;

    // Line: oldest point first (head is the next write slot, i.e. the oldest).
    // Midpoint-quadratic smoothing: each segment curves through its point toward the
    // midpoint shared with the next segment, so joins stay tangent-continuous (no sharp corners).
    const vis = [];
    for (let k = 0; k < TRAIL; k++) {
      const p = pts[(head + k) % TRAIL];
      const age = now - p.t;
      if (age > TRAIL_LIFE) continue;
      vis.push({ x: p.x, y: p.y, f: 1 - age / TRAIL_LIFE });   // f: 1 = newest
    }
    if (vis.length > 1) {
      alive = true;
      for (let i = 1; i < vis.length; i++) {
        const p = vis[i];
        const prevP = vis[i - 1];
        const sx = i === 1 ? prevP.x : (prevP.x + p.x) / 2;
        const sy = i === 1 ? prevP.y : (prevP.y + p.y) / 2;
        const last = i === vis.length - 1;
        const ex = last ? p.x : (p.x + vis[i + 1].x) / 2;
        const ey = last ? p.y : (p.y + vis[i + 1].y) / 2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        if (last) ctx.lineTo(ex, ey);
        else ctx.quadraticCurveTo(p.x, p.y, ex, ey);
        ctx.strokeStyle = `rgba(${tone.glow},${0.16 * p.f})`;
        ctx.lineWidth = 7 * p.f; ctx.stroke();      // soft glow
        ctx.strokeStyle = `rgba(${tone.core},${0.85 * p.f})`;
        ctx.lineWidth = 0.4 + 1.4 * p.f; ctx.stroke(); // bright core
      }
    }

    // Sparks
    for (let i = 0; i < MAX_P; i++) {
      const p = parts[i];
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      alive = true;
      p.vy += 0.00002 * dt;                       // gentle fall
      p.vx *= 0.985; p.vy *= 0.985;               // air drag
      p.x += p.vx * dt; p.y += p.vy * dt;
      const f = p.life / p.max;
      const twinkle = 0.55 + 0.45 * Math.sin(p.life * 0.03 + i);
      ctx.fillStyle = `rgba(${tone.core},${f * twinkle})`;
      ctx.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
    }

    if (alive) requestAnimationFrame(frame);
    else { running = false; ctx.clearRect(0, 0, W, H); }   // fully idle
  }
})();
