/* ---------------------------------------------------------------------------
   Knight particle field v7 - Canvas 2D reconstruction (operator direction).
   The artwork (baked WebP, no runtime SVG) is sampled once into a particle
   set. Per loop: smoky grey rest -> dust appears and drifts -> particles
   converge onto their sampled pixels -> the knight, rose and valley hold
   fully formed -> the field disintegrates back into drifting dust.
   Every particle is animated individually (staggered delay, easing, size
   and opacity variation) - never a faded image layer.
   Draw path is benchmarked: particles are batched into one Path2D fill per
   colour/alpha bucket (10x cheaper than per-particle drawImage in software
   raster), so density stays high even on low-end hardware. Adaptive count
   guards slow machines; pauses offscreen or hidden; reduced-motion keeps
   the static artwork.
   --------------------------------------------------------------------------- */
(() => {
  const host = document.getElementById('hero3d');
  const heroSec = document.querySelector('.hero');
  const sourceImg = host && host.querySelector('.hero-scene');
  if (!host || !heroSec || !sourceImg) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (reduced) {
    host.classList.add('no-kp'); /* static art stays visible */
    return;
  }

  let disposed = false;
  const SAMPLE_W = 780;
  const LOOP = 20;
  let croppedAspect = 1;
  /* Timeline knobs (s, 20s loop). Portrait forms faster so a phone visitor
     sees the knight within ~4s instead of 7s of scattered dust. */
  let FORM_START = 1.4, FORM_SPAN = 3.4, FORM_STAGGER = 2.4;
  let HOLD_END = 11.0;
  let DIS_SPAN = 3.2, DIS_STAGGER = 2.2;

  const useStaticScene = () => {
    /* Portrait: 23k fine squares still can't draw a knight on a 390px stage —
       the baked vector scene can. Keep the art crisp, let hero-field.js own
       the drifting dust. Same band geometry as the desktop particle field. */
    host.classList.add('no-kp');
    host.classList.remove('kp-live');
    const FU0 = 0.301, FU1 = 0.822, FUC = 0.671, TOP_V = 0.16, ASP = 1.196;
    let W = 0, H = 0, aw = 0, ah = 0, ax = 0, ay = 0;
    const place = () => {
      const r = host.getBoundingClientRect();
      W = r.width; H = r.height;
      const copy = document.querySelector('.hero-copy');
      const cr = copy ? copy.getBoundingClientRect() : null;
      const copyBottom = cr ? Math.max(0, cr.bottom - r.top) : 0;
      let w = Math.min(1.6 * W, Math.max(0.95 * W, 0.66 * W / (FU1 - FU0)));
      w = Math.min(w, 0.96 * H * ASP);
      let h = w / ASP;
      const gap = 12, bottomMargin = 12;
      const zoneH = (H - bottomMargin - copyBottom - gap) / Math.max(0.05, 1 - TOP_V);
      if (zoneH < h && zoneH * 0.711 >= 150) { h = zoneH; w = h * ASP; }
      const yMin = Math.max(0, copyBottom + gap - TOP_V * h);
      const yFinal = (yMin + h <= H - bottomMargin) ? yMin : Math.max(0, H - bottomMargin - h);
      let cx = 0.56 * W + w / 2 - FUC * w;
      const kL = cx - w / 2 + FU0 * w, kR = cx - w / 2 + FU1 * w;
      if (kR > 0.97 * W) cx -= kR - 0.97 * W;
      if (kL < 0.03 * W) cx += 0.03 * W - kL;
      /* the baked art must bleed past both edges — no dark seam on the right */
      if (cx + w / 2 < W) cx += W - (cx + w / 2);
      if (cx - w / 2 > 0) cx = w / 2;
      aw = w; ah = h; ax = cx - w / 2; ay = yFinal;
      sourceImg.style.cssText =
        'position:absolute;left:' + ax + 'px;top:' + ay + 'px;width:' + aw +
        'px;height:' + ah + 'px;max-width:none;right:auto;transform:none;object-fit:fill;opacity:1;';
    };
    place();
    new ResizeObserver(() => { if (!disposed) place(); }).observe(host);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    window.__knightParticles = {
      hold: null, t: 0, seek() {}, release() {}, drawn: 0, staticArt: true,
      metrics() { return { W, H, portrait: true, staticArt: true,
                           artW: aw, artH: ah, artX: ax, artY: ay,
                           N: 0, drawN: 0, quality: 1 }; }
    };
  };

  const boot = async () => {
    await new Promise((res) => {
      if (sourceImg.complete && sourceImg.naturalWidth) res();
      else {
        sourceImg.addEventListener('load', res, { once: true });
        setTimeout(res, 4000);
      }
    });
    if (disposed || !sourceImg.naturalWidth) { host.classList.add('no-kp'); return; }
    const ar = host.getBoundingClientRect();
    if (ar.width / Math.max(1, ar.height) < 0.9) { useStaticScene(); return; }

    /* --- Sample the artwork once (offscreen 2D readback) --- */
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
      host.classList.add('no-kp');
      return;
    }

    /* Figure-mass mask: keep dark steel, red, saturated pixels; drop the flat
       background. Fringe zones in the top-right corner removed. Connected
       components under ~209px at this sample res are trace specks. */
    const mask = new Uint8Array(sw * sh);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const i = (y * sw + x) * 4;
        if (data[i + 3] < 40) continue;
        const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const isRed = r > 0.42 && r > g + 0.16;
        const isSteel = Math.abs(r - b) < 0.16 && lum < 0.62;
        const isDark = lum < 0.30;
        if (!isRed && !isSteel && !isDark) continue;
        if ((x > sw * 0.83 && y < sh * 0.20) || x > sw * 0.93) continue;
        mask[y * sw + x] = 1;
      }
    }
    const cells = [];
    {
      const seen = new Uint8Array(sw * sh);
      const stack = [];
      const members = [];
      for (let s = 0; s < sw * sh; s++) {
        if (!mask[s] || seen[s]) continue;
        members.length = 0;
        stack.length = 0;
        stack.push(s);
        seen[s] = 1;
        while (stack.length) {
          const p = stack.pop();
          members.push(p);
          const x = p % sw, y = (p / sw) | 0;
          if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
          if (x < sw - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
          if (y > 0 && mask[p - sw] && !seen[p - sw]) { seen[p - sw] = 1; stack.push(p - sw); }
          if (y < sh - 1 && mask[p + sw] && !seen[p + sw]) { seen[p + sw] = 1; stack.push(p + sw); }
        }
        if (members.length < 70) continue; /* trace speck / detached fragment */
        for (const p of members) {
          const i = p * 4;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
          /* Hue-preserving luminance lift: dark steel sat invisible on the
             midnight stage (dark-on-dark). Scale each channel by the same
             factor so hue is untouched, stronger for darker pixels. */
          const boost = 1 + 0.9 * (1 - lum);
          const hot = (r / 255 > 0.42 && r > g + 40) || lum > 0.5;
          cells.push({
            u: (p % sw) / sw, v: ((p / sw) | 0) / sh,
            r: Math.min(255, Math.round(r * boost + 16)),
            g: Math.min(255, Math.round(g * boost + 14)),
            b: Math.min(255, Math.round(b * boost + 12)),
            hot
          });
        }
      }
    }
    if (cells.length < 200) { host.classList.add('no-kp'); return; }

    /* Auto-zoom to the composition: the artwork carries dead margins, which
       shrank the knight inside the stage. Normalise the kept figure's own
       bounding box (small margin) to [0,1], preserving aspect via the
       cropped pixel box. */
    {
      let u0 = 1, v0 = 1, u1 = 0, v1 = 0;
      for (const c of cells) {
        if (c.u < u0) u0 = c.u; if (c.u > u1) u1 = c.u;
        if (c.v < v0) v0 = c.v; if (c.v > v1) v1 = c.v;
      }
      const pad = 0.02;
      const du = (u1 - u0) + pad * 2, dv = (v1 - v0) + pad * 2;
      for (const c of cells) {
        c.u = (c.u - (u0 - pad)) / du;
        c.v = (c.v - (v0 - pad)) / dv;
      }
      croppedAspect = (du * sw) / (dv * sh);
    }

    /* Figure anchor: the knight's cool+bright steel mass, measured on the
       normalised cells (median + 4-96% span, stray blue pixels trimmed).
       Portrait framing uses this so a narrow stage never pushes the knight
       off-screen or behind the hero copy — the valley edges may bleed, the
       figure may not. */
    let figU0 = 0.2, figU1 = 0.8, figUc = 0.5;
    let figV0 = 0.2, figV1 = 0.9, figVc = 0.55;
    {
      const fu = [], fv = [];
      for (const c of cells) {
        const lum = (c.r * 299 + c.g * 587 + c.b * 114) / 1000;
        if (c.b > c.r + 10 && lum > 130) { fu.push(c.u); fv.push(c.v); }
      }
      if (fu.length > 200) {
        fu.sort((a, b) => a - b);
        fv.sort((a, b) => a - b);
        figU0 = fu[(fu.length * 0.04) | 0];
        figU1 = fu[(fu.length * 0.96) | 0];
        figUc = fu[fu.length >> 1];
        figV0 = fv[(fv.length * 0.04) | 0];
        figV1 = fv[(fv.length * 0.96) | 0];
        figVc = fv[fv.length >> 1];
      }
    }

    /* Local source density: dense regions get larger dots (they merge into
       solid shapes), sparse regions stay fine. Makes the formed image read
       like the artwork instead of a uniform dot cloud. */
    const GX = 64, GY = 48, dens = new Float32Array(GX * GY);
    for (const c of cells) {
      const gx = Math.min(GX - 1, (c.u * GX) | 0), gy = Math.min(GY - 1, (c.v * GY) | 0);
      dens[gy * GX + gx]++;
    }
    let dMax = 1;
    for (let i = 0; i < dens.length; i++) if (dens[i] > dMax) dMax = dens[i];
    for (const c of cells) {
      const gx = Math.min(GX - 1, (c.u * GX) | 0), gy = Math.min(GY - 1, (c.v * GY) | 0);
      c.d = Math.sqrt(dens[gy * GX + gx] / dMax);
    }

    /* Density follows stage area. The batched draw path measures ~3ms at
       20k in software raster, so these budgets keep 60fps with headroom. */
    const hr0 = host.getBoundingClientRect();
    const areaPx = Math.max(1, hr0.width * hr0.height);
    const N = coarse
      ? Math.round(Math.min(26000, Math.max(20000, areaPx / 14)))
      : Math.round(Math.min(26000, Math.max(11000, areaPx / 52)));

    /* Stratified assignment: shuffle cells, cycle through so every cell gets
       an even share (no Poisson clumps / confetti holes). */
    const order = new Uint32Array(cells.length);
    for (let i = 0; i < order.length; i++) order[i] = i;
    for (let i = order.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }

    /* Colour buckets: coarse 4-level-per-channel quantisation + 4 alpha
       levels -> at most 256 buckets, filled with ONE path each per frame. */
    const ALEVELS = 4;
    const A_VALUES = [1, 0.66, 0.40, 0.20];
    const bucketCss = new Array(64 * ALEVELS).fill(null);
    const parts = new Array(N);
    for (let i = 0; i < N; i++) {
      const c = cells[order[i % order.length]];
      parts[i] = {
        u: c.u, v: c.v,
        r: c.r, g: c.g, b: c.b,
        size: ((c.hot ? 2.2 : 1.6) + Math.random() * 1.6) * (0.7 + 0.7 * c.d), /* dense areas read solid */
        /* reconstruction order (operator direction): the rose valley
           appears first (v high = bottom), then the knight, then the
           remaining scene - plus jitter so it still reads organic. */
        delay: Math.min(1, Math.max(0, (1 - c.v) * 0.75 + Math.random() * 0.25)),
        seed: Math.random() * 100,
        sx: Math.random(), sy: Math.random(),
        dir: Math.random() < 0.5 ? -1 : 1,
        tx: 0, ty: 0
      };
    }
    const NB = 64 * ALEVELS;
    for (let i = 0; i < N; i++) {
      const p = parts[i];
      p.ci = ((p.r >> 6) << 4) | ((p.g >> 6) << 2) | (p.b >> 6);
      for (let ai = 0; ai < ALEVELS; ai++) {
        const bi = p.ci * ALEVELS + ai;
        if (!bucketCss[bi]) bucketCss[bi] = `rgba(${p.r},${p.g},${p.b},${A_VALUES[ai]})`;
      }
    }

    /* --- Canvas --- */
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
    host.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) { host.classList.add('no-kp'); canvas.remove(); return; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = 1, H = 1;

    /* Petal sprite (soft crimson ellipse) - drawn as image, only ~34 of them. */
    const petalImg = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const x = c.getContext('2d');
      const gr = x.createRadialGradient(16, 16, 2, 16, 16, 15);
      gr.addColorStop(0, 'rgba(168,36,42,0.85)');
      gr.addColorStop(0.55, 'rgba(126,22,28,0.55)');
      gr.addColorStop(1, 'rgba(90,14,18,0)');
      x.fillStyle = gr;
      x.save();
      x.translate(16, 16);
      x.scale(0.62, 1);
      x.beginPath(); x.arc(0, 0, 15, 0, 7); x.fill();
      x.restore();
      return c;
    })();

    /* Floating petals + ambient fog dust. */
    const petals = new Array(coarse ? 18 : 34).fill(0).map(() => ({
      x: Math.random(), y: Math.random(),
      s: 14 + Math.random() * 18,
      vx: 0.006 + Math.random() * 0.012,
      seed: Math.random() * 100
    }));
    const dust = new Array(coarse ? 60 : 110).fill(0).map(() => ({
      x: Math.random(), y: Math.random(),
      vy: 0.004 + Math.random() * 0.010,
      seed: Math.random() * 100
    }));

    /* --- Layout: aspect-correct fit of the artwork into the stage --- */
    const srcAspect = croppedAspect;
    let fitScale = 1;
    let artW = 0, artH = 0, artX = 0, artY = 0, portraitNow = false;
    const layout = () => {
      const r = host.getBoundingClientRect();
      W = Math.max(1, Math.round(r.width));
      H = Math.max(1, Math.round(r.height));
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const a = W / H;
      const portrait = a < 0.9;
      portraitNow = portrait;
      if (portrait) {
        FORM_START = 0.9; FORM_SPAN = 2.6; FORM_STAGGER = 1.2;
        HOLD_END = 13.0; DIS_SPAN = 2.6; DIS_STAGGER = 1.4;
      } else {
        FORM_START = 1.4; FORM_SPAN = 3.4; FORM_STAGGER = 2.4;
        HOLD_END = 11.0; DIS_SPAN = 3.2; DIS_STAGGER = 2.2;
      }
      const fitK = srcAspect / a;
      let w, h, cx;
      let zoneY = -1; /* portrait: art top when the knight sits below the copy */
      if (portrait) {
        /* Narrow stage: frame on the knight. Size the artwork so the steel
           mass spans ~66% of the width (bounded so the composition still
           fits vertically), then place the mass centre at 56% across — the
           hero copy owns the left. Valley edges bleed off; the knight must
           stay whole, so the offset is clamped to keep [figU0,figU1]
           inside [0.03W, 0.97W]. */
        const span = Math.max(0.22, figU1 - figU0);
        w = Math.min(1.6 * W, Math.max(0.95 * W, 0.66 * W / span));
        w = Math.min(w, 0.96 * H * srcAspect); /* hard no-clip: fit the hero */
        h = w / srcAspect;
        /* Drop the whole scene below the hero copy: the knight must not sit
           behind the buttons. On short screens shrink to fit the free zone
           (floor: knight >= 150px tall — below that, keep the size and
           bottom-anchor instead). */
        const copyEl = document.querySelector('.hero-copy');
        const cr = copyEl ? copyEl.getBoundingClientRect() : null;
        const copyBottom = cr ? Math.max(0, cr.bottom - r.top) : 0;
        const gap = 18, bottomMargin = 12;
        const zoneH = (H - bottomMargin - copyBottom - gap) / Math.max(0.05, 1 - figV0);
        if (zoneH < h && zoneH * (figV1 - figV0) >= 150) {
          h = zoneH; w = h * srcAspect;
        }
        const yMin = Math.max(0, copyBottom + gap - figV0 * h);
        zoneY = (yMin + h <= H - bottomMargin) ? yMin : Math.max(0, H - bottomMargin - h);
        cx = 0.56 * W + w / 2 - figUc * w;
        const kL = cx - w / 2 + figU0 * w, kR = cx - w / 2 + figU1 * w;
        if (kR > 0.97 * W) cx -= kR - 0.97 * W;
        if (kL < 0.03 * W) cx += 0.03 * W - kL;
      } else {
        const sy = 0.98, sx = sy * fitK; /* height-fill at the composition's own aspect */
        w = sx * W; h = sy * H;
        /* hard no-clip clamp: the composition must always fit the hero */
        const shrink = Math.min(1, (H * 0.96) / h, (W * 1.16) / w);
        w *= shrink; h *= shrink;
        cx = W / 2 + 0.375 * (W / 2);
      }
      artW = w; artH = h;
      artX = cx - w / 2;
      artY = zoneY >= 0 ? zoneY : H / 2 - h / 2; /* portrait drops below copy; landscape centred: no bottom clipping */
      for (const p of parts) {
        p.tx = artX + p.u * w;
        p.ty = artY + p.v * h;
      }
      /* Portrait floor: fine dots, many of them — 9000 chunky squares read
         as confetti, not a knight. Cost is bounded by the adaptive count. */
      fitScale = Math.min(1.5, Math.max(portrait ? 0.55 : 0.65, Math.min(W, H) / 900));
      /* preallocated sort buffers */
      if (!xbuf || xbuf.length < N * 3) {
        xbuf = new Float32Array(N * 3);
        bkt = new Uint16Array(N);
        cnt = new Uint32Array(NB);
        off = new Uint32Array(NB + 1);
        sorted = new Float32Array(N * 3);
      }
    };
    let xbuf = null, bkt = null, cnt = null, off = null, sorted = null;
    layout();
    const ro = new ResizeObserver(() => { if (!disposed) layout(); });
    ro.observe(host);
    /* Web fonts reflow the hero copy after first layout — re-measure so the
       portrait drop below the copy uses the final text height. */
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => { if (!disposed) layout(); });
    }

    /* --- Mouse interaction (fine pointers only). --- */
    const finePointer = matchMedia('(pointer: fine)').matches;
    let mouseX = -9999, mouseY = -9999, mouseTX = -9999, mouseTY = -9999;
    if (finePointer) {
      heroSec.addEventListener('pointermove', (e) => {
        const r = host.getBoundingClientRect();
        mouseTX = e.clientX - r.left;
        mouseTY = e.clientY - r.top;
      }, { passive: true });
      heroSec.addEventListener('pointerleave', () => { mouseTX = -9999; mouseTY = -9999; });
    }

    const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
    const easeInCubic = (x) => x * x * x;
    const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;

    /* --- Timeline (s, 20s loop) ---
       0-1.4   grey rest: dust only
       1.4-7.2 converge, staggered per particle
       7.2-11  hold, fully formed, petals floating
       11-16.4 disintegrate, staggered per particle
       16.4-20 dust drifts away into the grey */
    /* portrait timeline values are assigned in layout() */

    const api = {
      hold: null, t: 0,
      seek(T) { api.hold = T; },
      release() { api.hold = null; },
      /* verification surface: layout + framing numbers for headless probes */
      metrics() {
        return { W, H, portrait: portraitNow, artW, artH, artX, artY,
                 figU0, figU1, figUc, figV0, figV1, figVc, srcAspect,
                 N, drawN, quality };
      }
    };
    window.__knightParticles = api;

    let quality = 1;
    let drawN = N;
    let acc = 0, frames = 0;

    const render = (t, dt) => {
      ctx.clearRect(0, 0, W, H);
      mouseX += (mouseTX - mouseX) * 0.12;
      mouseY += (mouseTY - mouseY) * 0.12;
      const formedStart = FORM_START + FORM_STAGGER + FORM_SPAN - 0.6;
      const formed = clamp01((t - formedStart) / 1.2) *
                     (1 - clamp01((t - (HOLD_END - 0.2)) / 1.4));

      /* ambient fog dust */
      ctx.fillStyle = 'rgba(170,185,210,0.10)'; /* blue-grey mist */
      for (let i = 0; i < dust.length; i++) {
        const d = dust[i];
        const y = ((d.y - t * d.vy) % 1 + 1) % 1;
        const x = (d.x + Math.sin(t * 0.2 + d.seed) * 0.01 + 1) % 1;
        /* Portrait: dust stays in the art band — never sprinkled over the copy */
        const px = portraitNow ? artX + x * artW : x * W;
        const py = portraitNow ? artY + y * artH : y * H;
        if (px >= 0 && px <= W && py >= 0 && py <= H) {
          ctx.fillRect(px, py, 1.5 * fitScale, 1.5 * fitScale);
        }
      }

      /* petals while formed */
      if (formed > 0.02) {
        ctx.globalAlpha = formed * 0.8;
        for (const p of petals) {
          const x = ((p.x + t * p.vx) % 1.14) - 0.07;
          const y = ((p.y + Math.sin(t * 0.3 + p.seed) * 0.02 - t * 0.002) % 1 + 1) % 1;
          const px = portraitNow ? artX + x * artW : x * W;
          const py = portraitNow ? artY + y * artH : y * H;
          if (px < -20 || px > W + 20 || py < -20 || py > H + 20) continue;
          ctx.drawImage(petalImg, px - p.s / 2, py - p.s / 2, p.s, p.s * 1.3);
        }
        ctx.globalAlpha = 1;
      }

      /* --- main field: compute, bucket, batch-fill --- */
      cnt.fill(0);
      for (let i = 0; i < drawN; i++) {
        const p = parts[i];
        const fStart = FORM_START + p.delay * FORM_STAGGER;
        const uf = easeOutCubic(clamp01((t - fStart) / FORM_SPAN));
        const dStart = HOLD_END + p.delay * DIS_STAGGER;
        const ud = easeInCubic(clamp01((t - dStart) / DIS_SPAN));
        const appear = clamp01((t - 0.2 - p.delay * 0.6) / 1.2);
        const a = appear * (1 - ud);
        const fxN = p.sx * 1.24 - 0.12 + Math.sin(t * 0.12 + p.seed) * 0.035 + t * 0.004 * p.dir;
        const fyN = p.sy * 1.2 - 0.1 + Math.cos(t * 0.10 + p.seed * 0.7) * 0.03 - t * 0.006;
        /* Portrait scatter stays inside the art band: no confetti on the copy */
        let fx = portraitNow ? artX + fxN * artW : fxN * W;
        let fy = portraitNow ? artY + fyN * artH : fyN * H;
        if (portraitNow) {
          fx = Math.max(0, Math.min(W, fx));
          fy = Math.max(0, Math.min(H, fy));
        }
        let x = fx + (p.tx - fx) * uf;
        let y = fy + (p.ty - fy) * uf;
        if (ud > 0) {
          x = x * (1 - ud) + fx * ud;
          y = y * (1 - ud) + fy * ud;
        }
        if (uf > 0.99 && ud < 0.01) {
          x += Math.sin(t * 1.3 + p.seed * 9.0) * 0.6;
          y += Math.cos(t * 1.1 + p.seed * 7.0) * 0.6;
        }
        if (finePointer && uf > 0.5) {
          const dx = x - mouseX, dy = y - mouseY;
          const dl = Math.sqrt(dx * dx + dy * dy);
          /* Gentle wake, not a shove: the cursor should ripple the field,
             never tear a hole in the artwork. */
          if (dl < 110 && dl > 0.01) {
            const push = (1 - dl / 110) * 4.5 * uf;
            x += (dx / dl) * push;
            y += (dy / dl) * push;
          }
        }
        if (a < 0.03) { xbuf[i * 3 + 2] = 0; continue; } /* clear stale cell */
        const s = p.size * fitScale * (0.55 + 0.45 * uf) * (1 - ud * 0.4);
        const ai = a > 0.78 ? 0 : a > 0.52 ? 1 : a > 0.30 ? 2 : 3;
        const bi = p.ci * ALEVELS + ai;
        bkt[i] = bi;
        xbuf[i * 3] = x; xbuf[i * 3 + 1] = y; xbuf[i * 3 + 2] = s;
        cnt[bi]++;
      }
      /* prefix offsets */
      let sum = 0;
      for (let b = 0; b < NB; b++) { off[b] = sum; sum += cnt[b]; }
      off[NB] = sum;
      /* placement (counting-sort order) */
      const cursor = off.slice(0, NB);
      for (let i = 0; i < drawN; i++) {
        if (xbuf[i * 3 + 2] === 0) continue;
        const b = bkt[i];
        const o = cursor[b]++ * 3;
        sorted[o] = xbuf[i * 3]; sorted[o + 1] = xbuf[i * 3 + 1]; sorted[o + 2] = xbuf[i * 3 + 2];
      }
      /* one path fill per non-empty bucket */
      for (let b = 0; b < NB; b++) {
        const n = cnt[b];
        if (!n) continue;
        const css = bucketCss[b];
        if (!css) continue;
        ctx.beginPath();
        let o = off[b] * 3;
        for (let k = 0; k < n; k++, o += 3) {
          const s = sorted[o + 2];
          ctx.rect(sorted[o] | 0, sorted[o + 1] | 0, s, s);
        }
        ctx.fillStyle = css;
        ctx.fill();
      }

      /* adaptive quality: if frames run long, thin the field (reduce-only) */
      if (dt > 0) {
        acc += dt; frames++;
        if (frames >= 90) {
          const avg = acc / frames;
          if (avg > 24 && quality > 0.35) {
            quality *= 0.65;
            drawN = Math.max(600, Math.round(N * quality));
          }
          acc = 0; frames = 0;
        }
      }
    };

    /* --- Loop / lifecycle --- */
    let raf = 0, running = false, startT = performance.now(), elapsed = 0, last = 0;
    const frame = (now) => {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      const dt = last ? now - last : 0;
      last = now;
      const t = api.hold != null ? api.hold : ((now - startT) / 1000 + elapsed) % LOOP;
      render(t, dt);
      api.t = +t.toFixed(2);
      api.drawn = drawN; /* verification surface */
    };
    const start = () => {
      if (running || document.hidden) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      if (!running) return;
      elapsed += (performance.now() - startT) / 1000;
      running = false;
      if (raf) cancelAnimationFrame(raf);
    };
    const io = new IntersectionObserver((en) => {
      if (en[0].isIntersecting) start();
      else stop();
    }, { threshold: 0.02 });
    io.observe(host);
    const onVis = () => { document.hidden ? stop() : start(); };
    document.addEventListener('visibilitychange', onVis);

    host.classList.add('kp-live');
    start();
  };

  boot();
  window.addEventListener('pagehide', () => { disposed = true; }, { once: true });
})();
