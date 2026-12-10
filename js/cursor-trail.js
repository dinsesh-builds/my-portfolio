// Glowing cursor trail with drifting spark particles. Homepage only.
// Distance-based emission (even density at any speed), damped emitter lag,
// velocity-inheriting soft sprites, smoothstep life envelopes.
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

  // ---- pre-rendered soft sprites (gold + pale cream), stamped additively ----
  function makeSprite(inner, mid) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, inner);
    gr.addColorStop(0.35, mid);
    gr.addColorStop(1, 'rgba(201,162,75,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return c;
  }
  const SPRITES = [
    makeSprite('rgba(255,240,205,1)', 'rgba(232,199,120,0.55)'),
    makeSprite('rgba(238,230,210,1)', 'rgba(214,196,160,0.5)'),
    makeSprite('rgba(255,214,140,1)', 'rgba(220,165,80,0.55)')
  ];

  const TONES = {
    dark:  { core: '255,240,205', glow: '232,199,120', blend: 'lighter' },
    light: { core: '180,92,48',   glow: '196,102,58',  blend: 'source-over' }
  };

  // ---- pointer + damped emitter ----
  const STEP = 7;              // px of emitter travel per spark
  const LIFE_MIN = 900, LIFE_MAX = 1900;
  let tone = TONES.dark;
  let px = -9999, py = -9999;         // raw pointer
  let ex = -9999, ey = -9999;         // damped emitter
  let pvx = 0, pvy = 0;               // smoothed pointer velocity px/s
  let lastT = 0, lastMoveT = 0;
  let acc = 0;
  let running = false, raf = null, lastFrame = 0;
  const trailPts = [];                // {x, y, t}

  const MAX_P = 220;
  const parts = Array.from({ length: MAX_P }, () => ({ on: false }));
  let pi = 0;

  function smoothstep(a, b, x) {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }
  function rand(a, b) { return a + Math.random() * (b - a); }

  function spawn(x, y, burst) {
    const p = parts[pi]; pi = (pi + 1) % MAX_P;
    const ang = Math.random() * Math.PI * 2;
    const sp = burst ? rand(40, 140) : rand(4, 26);
    p.on = true;
    p.x = x; p.y = y;
    // inherit a fraction of pointer velocity, thrown slightly backward + lateral scatter
    p.vx = Math.cos(ang) * sp - pvx * 0.07 + rand(-16, 16);
    p.vy = Math.sin(ang) * sp - pvy * 0.07 + rand(-16, 16);
    p.life = 0;
    p.max = burst ? rand(500, 950) : rand(LIFE_MIN, LIFE_MAX);
    p.size = rand(5, 13) * (burst ? 0.8 : 1);
    p.rot = rand(0, Math.PI * 2);
    p.curlPh = rand(0, Math.PI * 2);
    p.tw = rand(1.5, 4);
    p.buoy = rand(-3, 7);             // px/s^2, per-particle rise/sink
    p.sprite = SPRITES[Math.random() < 0.15 ? 2 : (Math.random() < 0.5 ? 0 : 1)];
    p.alpha = rand(0.5, 0.95);
  }

  function start() {
    if (!running) { running = true; lastFrame = performance.now(); raf = requestAnimationFrame(frame); }
  }

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const now = performance.now();
    const x = e.clientX, y = e.clientY;
    if (px > -9000 && lastMoveT > 0) {
      const dtMs = Math.max(now - lastMoveT, 1);
      const instVx = (x - px) / dtMs * 1000;
      const instVy = (y - py) / dtMs * 1000;
      pvx = pvx * 0.6 + instVx * 0.4;
      pvy = pvy * 0.6 + instVy * 0.4;
    }
    px = x; py = y; lastMoveT = now;
    if (ex < -9000) { ex = x; ey = y; }
    trailPts.push({ x, y, t: now });
    while (trailPts.length && now - trailPts[0].t > 340) trailPts.shift();
    const zone = e.target.closest ? e.target.closest('[data-cursor-tone]') : null;
    tone = zone && zone.dataset.cursorTone === 'light' ? TONES.light : TONES.dark;
    start();
  }, { passive: true });

  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    for (let i = 0; i < 14; i++) spawn(e.clientX, e.clientY, true);
    start();
  }, { passive: true });

  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) { px = py = -9999; } });

  function frame(now) {
    if (!running) return;
    const dt = Math.min((now - lastFrame) / 1000, 0.05); lastFrame = now;
    ctx.clearRect(0, 0, W, H);

    // Damped emitter lags behind the pointer (lambda ~14/s): slack, not welded.
    if (px > -9000) {
      const k = 1 - Math.exp(-14 * dt);
      const prevEx = ex, prevEy = ey;
      ex += (px - ex) * k;
      ey += (py - ey) * k;
      // Distance-based emission: spend emitter travel in fixed steps, placed along the segment.
      const movedX = ex - prevEx, movedY = ey - prevEy;
      const moved = Math.hypot(movedX, movedY);
      if (moved > 1e-6) {
        acc += moved;
        let guard = 0;
        while (acc >= STEP && guard++ < 12) {
          acc -= STEP;
          const t = moved > 1e-6 ? Math.min(1, (guard * STEP) / moved) : 0;
          spawn(prevEx + movedX * t + rand(-3, 3), prevEy + movedY * t + rand(-3, 3), false);
        }
        if (acc > STEP * 12) acc = STEP * 12;
      }
    }

    ctx.globalCompositeOperation = tone.blend;
    let alive = false;

    // Ribbon: age-prune, Catmull-Rom subdivide, per-segment taper (glow + core).
    while (trailPts.length && now - trailPts[0].t > 340) trailPts.shift();
    if (trailPts.length > 1) {
      alive = true;
      const pts = trailPts;
      const sampled = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        for (let sIdx = 0; sIdx < 3; sIdx++) {
          const u = sIdx / 3, u2 = u * u, u3 = u2 * u;
          sampled.push({
            x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * u + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3),
            y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * u + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3),
            t: p1.t + (p2.t - p1.t) * u
          });
        }
      }
      sampled.push(pts[pts.length - 1]);
      for (let i = 1; i < sampled.length; i++) {
        const p = sampled[i], prev = sampled[i - 1];
        const age = now - p.t;
        if (age > 340) continue;
        const f = 1 - age / 340;
        ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = 'rgba(' + tone.glow + ',' + (0.14 * f).toFixed(3) + ')';
        ctx.lineWidth = 6.5 * f; ctx.stroke();
        ctx.strokeStyle = 'rgba(' + tone.core + ',' + (0.8 * f).toFixed(3) + ')';
        ctx.lineWidth = 0.4 + 1.5 * f; ctx.stroke();
      }
      // Bright head glow at the emitter.
      const headSize = 26 + 8 * Math.sin(now * 0.008);
      ctx.globalAlpha = 0.5;
      ctx.drawImage(SPRITES[0], ex - headSize / 2, ey - headSize / 2, headSize, headSize);
      ctx.globalAlpha = 1;
    }

    // Sparks: curl drift, coast damping, buoyancy, smoothstep in/out envelope, size growth.
    for (let i = 0; i < MAX_P; i++) {
      const p = parts[i];
      if (!p.on) continue;
      p.life += dt * 1000;
      if (p.life >= p.max) { p.on = false; continue; }
      alive = true;
      const damp = Math.max(0, 1 - 0.9 * dt);
      p.vx *= damp; p.vy *= damp;
      p.vx += Math.sin(now * 0.0013 + p.curlPh) * 20 * dt;
      p.vy += Math.cos(now * 0.0011 + p.curlPh * 1.7) * 16 * dt;
      p.vy -= p.buoy * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const u = p.life / p.max;
      const env = smoothstep(0, 0.12, u) * (1 - smoothstep(0.22, 1, u));
      const tw = 0.72 + 0.28 * Math.sin(now * 0.001 * p.tw + p.curlPh);
      const size = p.size * (1 + 0.55 * u);
      ctx.globalAlpha = Math.min(1, p.alpha * env * tw);
      ctx.drawImage(p.sprite, p.x - size / 2, p.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (alive) raf = requestAnimationFrame(frame);
    else { running = false; ctx.clearRect(0, 0, W, H); }
  }
})();
