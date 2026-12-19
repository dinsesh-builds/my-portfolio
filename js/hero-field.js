// Ambient hero field: sparse amber dust drifting upward inside the hero only.
// No pointer interaction. Pauses offscreen / when the tab is hidden. Homepage only.
(() => {
  const canvas = document.getElementById('heroField');
  if (!canvas) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) return;
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (coarse && (navigator.deviceMemory || 4) < 4) return;

  const ctx = canvas.getContext('2d');
  const hero = canvas.parentElement;
  let W = 0, H = 0, raf = null, running = false, lastT = 0, frames = 0;
  let parts = [];

  function resize() {
    const r = hero.getBoundingClientRect();
    /* DPR 1 is intentional: the dust dots are subpixel and soft, so extra
       resolution is invisible while the per-frame texture upload is not.
       This canvas shares the hero with the particle field - keep it cheap. */
    W = r.width; H = r.height;
    canvas.width = Math.max(1, Math.round(W));
    canvas.height = Math.max(1, Math.round(H));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  function seed() {
    parts = [];
    const n = W < 760 ? 24 : 70;
    for (let i = 0; i < n; i++) {
      parts.push({
        x: Math.random() * W, y: Math.random() * H,
        r: 0.5 + Math.random() * 0.7,
        vy: 6 + Math.random() * 8,
        amp: 8, per: 6000 + Math.random() * 5000,
        ph: Math.random() * Math.PI * 2,
        a: 0.12 + Math.random() * 0.33
      });
    }
    window.__heroField = { count: parts.length, frames: 0 };
  }
  function draw(t, dt) {
    if (document.documentElement.classList.contains('motion-paused')) return;
    ctx.clearRect(0, 0, W, H);
    canvas.style.transform = 'translateY(' + (window.scrollY * -0.08).toFixed(1) + 'px)';
    ctx.fillStyle = '#8FA6C4'; /* blue-grey mist dust (midnight identity) */
    ctx.globalCompositeOperation = 'lighter';
    for (const p of parts) {
      p.y -= p.vy * dt;
      if (p.y < -4) { p.y = H + 4; p.x = Math.random() * W; }
      const x = p.x + Math.sin((t / p.per) * Math.PI * 2 + p.ph) * p.amp;
      ctx.globalAlpha = p.a;
      ctx.beginPath();
      ctx.arc(x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
  let accDt = 0, tick = 0;
  function frame(t) {
    if (!running) return;
    if (document.hidden) { stop(); return; }
    if (document.documentElement.classList.contains('motion-paused')) {
      lastT = t; accDt = 0; raf = requestAnimationFrame(frame); return;
    }
    const dt = Math.min((t - lastT) / 1000, 0.05); lastT = t;
    accDt += dt; tick++;
    /* 30 Hz: ambient drift is slow enough that half rate is invisible,
       and it halves this canvas's share of the frame budget. */
    if (tick % 2 === 0) {
      draw(t, accDt); accDt = 0;
      frames++;
      if (window.__heroField) window.__heroField.frames = frames;
    }
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (running || document.hidden) return;
    running = true; lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = null;
  }
  resize(); seed();
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((en) => { en[0].isIntersecting ? start() : stop(); }, { threshold: 0.02 }).observe(hero);
  } else {
    start();
  }
  document.addEventListener('visibilitychange', () => { document.hidden ? stop() : start(); });
  let rt = null;
  addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => { resize(); seed(); }, 180);
  }, { passive: true });
})();
