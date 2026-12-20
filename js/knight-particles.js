/* ---------------------------------------------------------------------------
   Knight hero v41 - art-forward scene.
   The baked WebP is the hero: the knight, rose, sword, cape and valley stay
   legible at every moment. A tiny sampled highlight field adds life (warm
   steel/gold shimmer + drifting petals) without reconstructing the whole
   picture out of squares — 26k dots could not draw a knight at this size.
   Reduced motion: static art, no canvas. Verification surface kept.
   --------------------------------------------------------------------------- */
(() => {
  const host = document.getElementById('hero3d');
  const sourceImg = host && host.querySelector('.hero-scene');
  const layerImgs = host ? host.querySelectorAll('.hero-layer') : [];
  const midImg = (host && host.querySelector('.layer-mid')) || sourceImg;
  if (!host || !sourceImg) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let disposed = false;
  addEventListener('pagehide', () => { disposed = true; }, { once: true });

  /* figure anchors are measured from the baked art at boot (not hard-coded) */
  let FU0 = 0.30, FU1 = 0.72, FUC = 0.45, TOP_V = 0.14, BOT_V = 0.85;
  const ASP = 1.196;
  const SAMPLE_W = 420;
  let W = 0, H = 0, artW = 0, artH = 0, artX = 0, artY = 0, portrait = false;
  let points = [], petals = [], canvas = null, ctx = null, dpr = 1;

  const placeArt = () => {
    const r = host.getBoundingClientRect();
    W = r.width; H = r.height;
    portrait = W / Math.max(1, H) < 0.9;
    let w, h, cx, y;
    if (portrait) {
      const copy = document.querySelector('.hero-copy');
      const cr = copy ? copy.getBoundingClientRect() : null;
      const copyBottom = cr ? Math.max(0, cr.bottom - r.top) : 0;
      w = Math.min(1.6 * W, Math.max(0.95 * W, 0.66 * W / (FU1 - FU0)));
      w = Math.min(w, 0.96 * H * ASP);
      h = w / ASP;
      const gap = 12, bottomMargin = 12;
      const zoneH = (H - bottomMargin - copyBottom - gap) / Math.max(0.05, 1 - TOP_V);
      if (zoneH < h && zoneH * Math.max(0.35, BOT_V - TOP_V) >= 150) { h = zoneH; w = h * ASP; }
      const yMin = Math.max(0, copyBottom + gap - TOP_V * h);
      y = (yMin + h <= H - bottomMargin) ? yMin : Math.max(0, H - bottomMargin - h);
      cx = 0.56 * W + w / 2 - FUC * w;
      const kL = cx - w / 2 + FU0 * w, kR = cx - w / 2 + FU1 * w;
      if (kR > 0.97 * W) cx -= kR - 0.97 * W;
      if (kL < 0.03 * W) cx += 0.03 * W - kL;
      if (cx + w / 2 < W) cx += W - (cx + w / 2);
      if (cx - w / 2 > 0) cx = w / 2;
    } else {
      const sy = 0.98, sx = sy * ASP / (W / H);
      w = sx * W; h = sy * H;
      const shrink = Math.min(1, (H * 0.96) / h, (W * 1.16) / w);
      w *= shrink; h *= shrink;
      cx = W / 2 + 0.375 * (W / 2);
      y = H / 2 - h / 2;
    }
    artW = w; artH = h; artX = cx - w / 2; artY = y;
    for (const im of layerImgs) {
      im.style.cssText =
        'position:absolute;left:' + artX + 'px;top:' + artY + 'px;width:' + artW +
        'px;height:' + artH + 'px;max-width:none;right:auto;object-fit:fill;opacity:1;';
    }
    if (canvas) {
      dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  };

  const api = {
    hold: null, t: 0, drawn: 0, artForward: true,
    seek(T) { api.hold = T; },
    release() { api.hold = null; },
    metrics() {
      return { W, H, portrait, artW, artH, artX, artY, N: points.length,
               drawN: points.length, quality: 1, artForward: true, srcAspect: ASP,
               figU0: FU0, figU1: FU1, figUc: FUC, figV0: TOP_V, figV1: BOT_V };
    }
  };
  window.__knightParticles = api;

  const boot = async () => {
    await new Promise((res) => {
      const ready = () => sourceImg.complete && sourceImg.naturalWidth && midImg.complete && midImg.naturalWidth;
      if (ready()) return res();
      const check = () => { if (ready()) res(); };
      sourceImg.addEventListener('load', check);
      midImg.addEventListener('load', check);
      setTimeout(res, 4000);
    });
    if (disposed || !sourceImg.naturalWidth || !midImg.naturalWidth) { host.classList.add('no-kp'); return; }

    host.classList.add('art-on', 'kp-live');
    if (reduced) host.classList.add('no-kp');
    placeArt();
    if (!reduced) {
      /* Sample only bright warm/cool highlights from the baked art. */
      const sh = Math.round((midImg.naturalHeight / midImg.naturalWidth) * SAMPLE_W);
      const sc = document.createElement('canvas');
      sc.width = SAMPLE_W; sc.height = sh;
      const sctx = sc.getContext('2d', { willReadFrequently: true });
      sctx.drawImage(midImg, 0, 0, SAMPLE_W, sh);
      let data;
      try { data = sctx.getImageData(0, 0, SAMPLE_W, sh).data; }
      catch (e) { data = null; }
      const hot = [], steelU = [], steelV = [];
      if (data) {
        for (let y = 0; y < sh; y += 2) {
          for (let x = 0; x < SAMPLE_W; x += 2) {
            const i = (y * SAMPLE_W + x) * 4;
            const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
            if (a < 60) continue;
            const isGold = r > 165 && r > g + 35 && g > 95;
            const isSteel = b > 140 && b > r + 8 && g > 130;
            const isRose = r > 175 && r > g + 55 && g < 110;
            if (isSteel) { steelU.push(x / SAMPLE_W); steelV.push(y / sh); }
            if (!isGold && !isSteel && !isRose) continue;
            hot.push({ u: x / SAMPLE_W, v: y / sh,
                       css: 'rgba(' + r + ',' + g + ',' + b + ',',
                       seed: Math.random() * 7 });
          }
        }
      }
      if (steelU.length > 150) {
        steelU.sort((a, b) => a - b);
        steelV.sort((a, b) => a - b);
        const q = (f) => steelU[Math.min(steelU.length - 1, (steelU.length * f) | 0)];
        const qv = (f) => steelV[Math.min(steelV.length - 1, (steelV.length * f) | 0)];
        FU0 = q(0.04); FU1 = q(0.96); FUC = q(0.5);
        TOP_V = qv(0.03); BOT_V = qv(0.97);
        placeArt(); /* re-frame the scene around the actual steel mass */
      }
      const budget = portrait ? 900 : 2000;
      points = hot.length ? Array.from({ length: Math.min(budget, hot.length) },
        (_, i) => hot[(i * 2654435761) % hot.length]) : [];
      petals = Array.from({ length: portrait ? 10 : 18 }, () => ({
        x: Math.random(), y: Math.random(), s: 12 + Math.random() * 16,
        vx: 0.004 + Math.random() * 0.008, seed: Math.random() * 100
      }));

      canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
      host.appendChild(canvas);
      ctx = canvas.getContext('2d');
      if (!ctx) { canvas.remove(); canvas = null; }
      else {
        dpr = Math.min(devicePixelRatio || 1, 2);
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const petalImg = (() => {
          const c = document.createElement('canvas'); c.width = c.height = 32;
          const x = c.getContext('2d');
          const gr = x.createRadialGradient(16, 16, 2, 16, 16, 15);
          gr.addColorStop(0, 'rgba(168,36,42,0.7)');
          gr.addColorStop(0.55, 'rgba(126,22,28,0.4)');
          gr.addColorStop(1, 'rgba(90,14,18,0)');
          x.fillStyle = gr; x.beginPath(); x.ellipse(16, 16, 9, 15, 0, 0, 7); x.fill();
          return c;
        })();

        const frame = (now) => {
          if (disposed || document.hidden || !running) return;
          if (document.documentElement.classList.contains('motion-paused')) {
            raf = requestAnimationFrame(frame);
            return;
          }
          raf = requestAnimationFrame(frame);
          const t = api.hold != null ? api.hold : (now - start) / 1000;
          const intro = Math.min(1, (now - mountedAt) / 1400);
          const camOx = (window.__camX || 0) * 6, camOy = (window.__camY || 0) * 4.2;
          const fOx = (window.__camX || 0) * 11.5, fOy = (window.__camY || 0) * 8.05;
          api.t = +t.toFixed(2);
          api.drawn = points.length;
          ctx.clearRect(0, 0, W, H);

          /* highlight shimmer: tiny dots, almost at rest, gently pulsing */
          let cur = '';
          for (const p of points) {
            const pulse = (0.28 + 0.26 * (0.5 + 0.5 * Math.sin(t * 0.9 + p.seed))) * intro;
            const css = p.css + pulse.toFixed(2) + ')';
            if (css !== cur) { ctx.fillStyle = css; cur = css; }
            const x = artX + p.u * artW + Math.sin(t * 0.6 + p.seed) * 1.4 + camOx;
            const y = artY + p.v * artH + Math.cos(t * 0.5 + p.seed) * 1.4 + camOy;
            /* keep sparkle off the headline/text zone */
            if (!portrait && x < Math.max(artX, W * 0.47)) continue;
            if (portrait && y < artY) continue;
            ctx.fillRect(x | 0, y | 0, 1.6, 1.6);
          }
          /* petals belong in the rose field, never on the figure's steel/cape */
          const figX0 = artX + FU0 * artW, figX1 = artX + FU1 * artW;
          const figY0 = artY + TOP_V * artH, figY1 = artY + BOT_V * artH;
          for (const p of petals) {
            const x = ((p.x + t * p.vx) % 1.12) - 0.06;
            const y = ((p.y + Math.sin(t * 0.25 + p.seed) * 0.02 - t * 0.001) % 1 + 1) % 1;
            ctx.globalAlpha = 0.55 * intro;
            const px = artX + x * artW - p.s / 2 + fOx;
            const py = artY + y * artH - p.s / 2 + fOy;
            if (!portrait && px < W * 0.47) continue;
            if (py < artY + artH * 0.52) continue;
            if (px + p.s > figX0 && px < figX1 && py + p.s > figY0 && py < figY1) continue;
            ctx.drawImage(petalImg, px, py, p.s, p.s * 1.3);
          }
          ctx.globalAlpha = 1;
        };
        let raf = 0, running = false, start = performance.now(), mountedAt = performance.now();
        const startLoop = () => { if (!running && !document.hidden) { running = true; start = performance.now(); raf = requestAnimationFrame(frame); } };
        const stopLoop = () => { running = false; cancelAnimationFrame(raf); };
        if ('IntersectionObserver' in window) {
          new IntersectionObserver((en) => {
            en[0].isIntersecting ? startLoop() : stopLoop();
          }, { threshold: 0.02 }).observe(host);
        } else startLoop();
        document.addEventListener('visibilitychange', () => { document.hidden ? stopLoop() : startLoop(); });
      }
    }

    new ResizeObserver(() => { if (!disposed) placeArt(); }).observe(host);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => { if (!disposed) placeArt(); });
    }
  };
  boot();
})();
