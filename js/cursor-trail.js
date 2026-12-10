// Pixie-dust cursor trail: soft micro-sparks shed along the pointer path,
// drifting down and twinkling out. No ribbon line. Homepage only.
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
  }
  resize();
  addEventListener('resize', resize, { passive: true });

  // Pre-rendered soft sprites (gold + pale cream). Stamped additively.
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
    makeSprite('rgba(255,240,205,1)', 'rgba(232,199,120,0.5)'),
    makeSprite('rgba(238,230,210,1)', 'rgba(214,196,160,0.45)'),
    makeSprite('rgba(255,214,140,1)', 'rgba(220,165,80,0.5)')
  ];
  // Rust variants for cream sections (drawn source-over, no glow).
  const SPRITES_LIGHT = [
    makeSprite('rgba(196,102,58,0.9)', 'rgba(196,102,58,0.4)'),
    makeSprite('rgba(180,92,48,0.9)', 'rgba(180,92,48,0.4)')
  ];

  const STEP = 9;                    // px of emitter travel per spark
  let px = -9999, py = -9999;        // raw pointer
  let ex = -9999, ey = -9999;        // damped emitter
  let pvx = 0, pvy = 0;              // smoothed pointer velocity px/s
  let lastMoveT = 0, acc = 0;
  let onLight = false;
  let running = false, raf = null, lastFrame = 0;

  const MAX_P = 240;
  const parts = Array.from({ length: MAX_P }, () => ({ on: false }));
  let pi = 0;

  function rand(a, b) { return a + Math.random() * (b - a); }

  function spawn(x, y, burst) {
    const p = parts[pi]; pi = (pi + 1) % MAX_P;
    const big = Math.random() < 0.2;
    p.on = true;
    p.x = x + rand(-3, 3); p.y = y + rand(-3, 3);
    if (burst) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(25, 110);
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
      p.max = rand(500, 950);
    } else {
      // shed backward off the path, then let it settle and drift down (pixie dust)
      p.vx = -pvx * 0.05 + rand(-11, 11);
      p.vy = -pvy * 0.05 + rand(4, 15);
      p.max = rand(1300, 2600);
    }
    p.life = 0;
    p.size = big ? rand(9, 16) : rand(3, 7.5);
    p.alpha = big ? rand(0.16, 0.34) : rand(0.3, 0.62);
    p.curlPh = rand(0, Math.PI * 2);
    p.tw = rand(1.2, 3.4);
    p.sprite = onLight
      ? SPRITES_LIGHT[Math.random() < 0.5 ? 0 : 1]
      : (Math.random() < 0.15 ? SPRITES[2] : (Math.random() < 0.5 ? SPRITES[0] : SPRITES[1]));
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
      pvx = pvx * 0.6 + ((x - px) / dtMs * 1000) * 0.4;
      pvy = pvy * 0.6 + ((y - py) / dtMs * 1000) * 0.4;
    }
    px = x; py = y; lastMoveT = now;
    if (ex < -9000) { ex = x; ey = y; }
    const zone = e.target.closest ? e.target.closest('[data-cursor-tone]') : null;
    onLight = !!(zone && zone.dataset.cursorTone === 'light');
    start();
  }, { passive: true });

  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') return;
    for (let i = 0; i < 10; i++) spawn(e.clientX, e.clientY, true);
    start();
  }, { passive: true });

  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) { px = py = -9999; } });

  function frame(now) {
    if (!running) return;
    const dt = Math.min((now - lastFrame) / 1000, 0.05); lastFrame = now;
    ctx.clearRect(0, 0, W, H);

    // Damped emitter lags behind the pointer; emission spent by distance along its path.
    if (px > -9000) {
      const k = 1 - Math.exp(-16 * dt);
      const prevEx = ex, prevEy = ey;
      ex += (px - ex) * k;
      ey += (py - ey) * k;
      const movedX = ex - prevEx, movedY = ey - prevEy;
      const moved = Math.hypot(movedX, movedY);
      if (moved > 1e-6) {
        acc += moved;
        let guard = 0;
        while (acc >= STEP && guard++ < 12) {
          acc -= STEP;
          const t = Math.min(1, (guard * STEP) / moved);
          spawn(prevEx + movedX * t, prevEy + movedY * t, false);
        }
        if (acc > STEP * 12) acc = STEP * 12;
      }
    }

    ctx.globalCompositeOperation = onLight ? 'source-over' : 'lighter';
    let alive = false;

    // Faint halo at the emitter head — a breath of light, not a dot.
    if (px > -9000) {
      const hs = 20 + 4 * Math.sin(now * 0.006);
      ctx.globalAlpha = onLight ? 0.10 : 0.16;
      ctx.drawImage(SPRITES[0], ex - hs / 2, ey - hs / 2, hs, hs);
      ctx.globalAlpha = 1;
      alive = true;
    }

    // Sparks: coast, curl, slow sink, sine-envelope fade with twinkle.
    for (let i = 0; i < MAX_P; i++) {
      const p = parts[i];
      if (!p.on) continue;
      p.life += dt * 1000;
      if (p.life >= p.max) { p.on = false; continue; }
      alive = true;
      const damp = Math.max(0, 1 - 1.1 * dt);
      p.vx *= damp; p.vy *= damp;
      p.vx += Math.sin(now * 0.0013 + p.curlPh) * 14 * dt;
      p.vy += Math.cos(now * 0.0011 + p.curlPh * 1.7) * 10 * dt + 3.5 * dt;   // gentle sink
      p.x += p.vx * dt; p.y += p.vy * dt;
      const u = p.life / p.max;
      const env = Math.pow(Math.sin(Math.PI * Math.min(u, 1)), 1.3);
      const tw = 0.55 + 0.45 * Math.sin(now * 0.001 * p.tw + p.curlPh);
      ctx.globalAlpha = Math.min(1, p.alpha * env * tw);
      const size = p.size * (1 + 0.35 * u);
      ctx.drawImage(p.sprite, p.x - size / 2, p.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (alive) raf = requestAnimationFrame(frame);
    else { running = false; ctx.clearRect(0, 0, W, H); }
  }
})();
