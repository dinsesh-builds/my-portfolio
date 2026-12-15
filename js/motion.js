// Homepage motion system: gold line cursor, magnetic CTA,
// GSAP reveals, hero scrub. All gated on reduced motion.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  const hasGsap = typeof window.gsap !== 'undefined' && !!window.ScrollTrigger;
  if (hasGsap) {
    gsap.registerPlugin(ScrollTrigger);
    if (window.SplitText) gsap.registerPlugin(SplitText);
    gsap.config({ nullTargetWarn: false });
  }

  // ---------- Gold comet cursor: spring head, additive tapering trail, spark dust ----------
  /* Modeled on award-site comet cursors: a critically-damped spring head (fast
     enough that lag reads as weight, not delay), a midpoint-smoothed tapering
     trail that thins with speed and retracts by age, and soft-sprite sparks
     flung backward with mass-based drag. Fine pointers only; loop sleeps idle. */
  if (fine && !reduce) {
    const canvas = document.createElement('canvas');
    canvas.className = 'cursor-fx';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0, H = 0, prevDirty = null;
    const resizeFx = () => {
      W = innerWidth; H = innerHeight;
      canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      prevDirty = null;
    };
    resizeFx();
    addEventListener('resize', resizeFx, { passive: true });

    /* Soft round sprite: hard-edged circles are what read as fake. */
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = 64;
    {
      const sctx = sprite.getContext('2d');
      const g = sctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,240,205,1)');
      g.addColorStop(0.35, 'rgba(246,196,120,0.55)');
      g.addColorStop(1, 'rgba(232,164,92,0)');
      sctx.fillStyle = g;
      sctx.fillRect(0, 0, 64, 64);
    }

    let tx = -100, ty = -100, shown = false;
    let hx = -100, hy = -100, hvx = 0, hvy = 0;   // spring head position + velocity (px/s)
    let pvx = 0, pvy = 0;                          // smoothed raw pointer velocity (px/s)
    let lastMoveT = 0, lastRawX = -100, lastRawY = -100, spawnAcc = 0;
    let glow = 24, glowT = 24;
    let raf = null, lastT = 0;
    const trail = [];
    const parts = [];
    const STIFF = 340, DAMP = 2 * 1.02 * Math.sqrt(STIFF);   // near-critical damping: settles fast, no overshoot ring
    const spawn = (x, y) => {
      if (parts.length > 130) parts.shift();
      const sp = Math.hypot(pvx, pvy);
      const back = Math.atan2(pvy, pvx) + Math.PI + (Math.random() - 0.5) * 2.1;
      const mass = 0.6 + Math.pow(Math.random(), 2) * 1.5;
      const spd = (18 + Math.random() * 70) * (0.35 + Math.min(1, sp / 900) * 0.9);
      parts.push({
        x, y,
        vx: pvx * 0.18 + Math.cos(back) * spd,
        vy: pvy * 0.18 + Math.sin(back) * spd,
        m: mass, size: 4.5 + 5.5 * Math.cbrt(mass), life: 0, max: 420 + 360 * mass
      });
    };
    const step = (t) => {
      const dtMs = Math.min(50, t - (lastT || t));
      lastT = t;
      const dt = dtMs / 1000;
      const subs = dt > 0.02 ? 2 : 1, sdt = dt / subs;
      for (let s = 0; s < subs; s++) {
        hvx += ((tx - hx) * STIFF - hvx * DAMP) * sdt;
        hvy += ((ty - hy) * STIFF - hvy * DAMP) * sdt;
        hx += hvx * sdt; hy += hvy * sdt;
      }
      if (Math.hypot(tx - hx, ty - hy) < 0.05 && Math.hypot(hvx, hvy) < 2) { hx = tx; hy = ty; hvx = 0; hvy = 0; }
      glow += (glowT - glow) * (1 - Math.exp(-dtMs / 110));
      const now = t;
      const lastPt = trail[trail.length - 1];
      if (!lastPt || Math.hypot(hx - lastPt.x, hy - lastPt.y) > 2.5) trail.push({ x: hx, y: hy, t: now });
      while (trail.length && now - trail[0].t > 430) trail.shift();
      if (trail.length > 44) trail.splice(0, trail.length - 44);

      let minX = hx, minY = hy, maxX = hx, maxY = hy;
      for (const q of trail) {
        if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x;
        if (q.y < minY) minY = q.y; if (q.y > maxY) maxY = q.y;
      }
      for (const p of parts) {
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      }
      if (prevDirty) {
        minX = Math.min(minX, prevDirty.minX); minY = Math.min(minY, prevDirty.minY);
        maxX = Math.max(maxX, prevDirty.maxX); maxY = Math.max(maxY, prevDirty.maxY);
      }
      ctx.clearRect(minX - 30, minY - 30, (maxX - minX) + 60, (maxY - minY) + 60);
      prevDirty = { minX, minY, maxX, maxY };

      ctx.globalCompositeOperation = 'lighter';
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life += dtMs;
        if (p.life >= p.max) { parts.splice(i, 1); continue; }
        const drag = Math.exp(-dtMs / (150 + 170 * p.m));
        p.vx *= drag; p.vy *= drag;
        p.vy += 26 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        const lf = p.life / p.max;
        ctx.globalAlpha = Math.pow(Math.sin(Math.PI * Math.min(1, lf)), 0.8) * 0.6;
        const size = p.size * (1.15 - 0.65 * lf);
        ctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
      }
      ctx.globalAlpha = 0.5;
      ctx.drawImage(sprite, hx - glow / 2, hy - glow / 2, glow, glow);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      if (trail.length > 1) {
        const speed = Math.hypot(hvx, hvy);
        const wScale = Math.min(1.25, Math.max(0.55, 1.25 - speed / 1400));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const mids = [];
        for (let i = 0; i < trail.length - 1; i++) mids.push({ x: (trail[i].x + trail[i + 1].x) / 2, y: (trail[i].y + trail[i + 1].y) / 2 });
        const pts = [trail[0], ...mids, trail[trail.length - 1]];
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 1; i < pts.length; i++) {
            const f = i / (pts.length - 1);
            const ageFade = Math.max(0, 1 - (now - trail[Math.min(trail.length - 1, i)].t) / 430);
            ctx.strokeStyle = pass === 0
              ? 'rgba(150,94,32,' + (0.30 * f * ageFade).toFixed(3) + ')'
              : 'rgba(232,164,92,' + (0.9 * Math.pow(Math.max(0, f * ageFade), 1.3)).toFixed(3) + ')';
            ctx.lineWidth = (pass === 0 ? 1.2 + 3.4 * f : 0.5 + 2.1 * Math.pow(f, 1.4)) * wScale * (0.4 + 0.6 * ageFade);
            ctx.beginPath();
            ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
            ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
          }
        }
        ctx.fillStyle = '#FFF1D6';
        ctx.beginPath();
        ctx.arc(hx, hy, 1.6, 0, 6.2832);
        ctx.fill();
      }
      const idle = Math.hypot(hvx, hvy) < 2 && Math.hypot(tx - hx, ty - hy) < 0.6 && parts.length === 0 && trail.length === 0;
      if (!idle && !document.hidden) {
        raf = requestAnimationFrame(step);
      } else {
        raf = null;
        lastT = 0;
      }
    };
    const kick = () => { if (!raf && !document.hidden) { lastT = performance.now(); step(lastT); } };
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const nx = e.clientX, ny = e.clientY;
      const nowT = e.timeStamp || performance.now();
      if (!shown) {
        tx = nx; ty = ny; hx = nx; hy = ny; hvx = 0; hvy = 0;
        shown = true;
        lastRawX = nx; lastRawY = ny; lastMoveT = nowT;
      } else {
        const jump = Math.hypot(nx - lastRawX, ny - lastRawY);
        const mdt = Math.max(1, nowT - lastMoveT);
        if (jump > 320) {
          hx = nx; hy = ny; hvx = 0; hvy = 0;
          trail.length = 0;
          spawnAcc = 0; pvx = 0; pvy = 0;
        } else {
          pvx += ((nx - lastRawX) / mdt * 1000 - pvx) * 0.35;
          pvy += ((ny - lastRawY) / mdt * 1000 - pvy) * 0.35;
          spawnAcc += jump;
          let bursts = 0;
          while (spawnAcc > 20 && bursts < 3) {
            spawnAcc -= 20;
            bursts++;
            spawn(hx + (Math.random() - 0.5) * 10, hy + (Math.random() - 0.5) * 10);
          }
          if (bursts === 3) spawnAcc = 0;
        }
        lastRawX = nx; lastRawY = ny; lastMoveT = nowT;
      }
      tx = nx; ty = ny;
      const isHot = e.target.closest && e.target.closest('a, button, [data-magnetic]');
      glowT = isHot ? 36 : 24;
      kick();
    }, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && raf) { cancelAnimationFrame(raf); raf = null; lastT = 0; }
      else if (!document.hidden) kick();
    });
  }

  // ---------- Magnetic primary CTA ----------
  if (fine && !reduce) {
    const targets = document.querySelectorAll('[data-magnetic]');
    if (hasGsap && window.gsap) {
      targets.forEach((el) => {
        const qx = gsap.quickTo(el, 'x', { duration: 0.4, ease: 'power3.out' });
        const qy = gsap.quickTo(el, 'y', { duration: 0.4, ease: 'power3.out' });
        addEventListener('pointermove', (e) => {
          if (e.pointerType !== 'mouse') return;
          const r = el.getBoundingClientRect();
          const dx = e.clientX - (r.left + r.width / 2);
          const dy = e.clientY - (r.top + r.height / 2);
          const d = Math.hypot(dx, dy);
          if (d < 70 && d > 0.01) {
            const m = Math.min(7, d * 0.12);
            qx((dx / d) * m); qy((dy / d) * m);
          } else {
            qx(0); qy(0);
          }
        }, { passive: true });
        el.addEventListener('pointerleave', () => { qx(0); qy(0); });
      });
    } else {
      targets.forEach((el) => {
        let raf = null, tx = 0, ty = 0, cx = 0, cy = 0;
        const step = () => {
          cx += (tx - cx) * 0.18; cy += (ty - cy) * 0.18;
          el.style.transform = 'translate(' + cx.toFixed(1) + 'px,' + cy.toFixed(1) + 'px)';
          if (Math.abs(tx - cx) > 0.1 || Math.abs(ty - cy) > 0.1) raf = requestAnimationFrame(step);
          else { el.style.transform = ''; raf = null; }
        };
        const kick = () => { if (!raf) raf = requestAnimationFrame(step); };
        addEventListener('pointermove', (e) => {
          if (e.pointerType !== 'mouse') return;
          const r = el.getBoundingClientRect();
          const dx = e.clientX - (r.left + r.width / 2);
          const dy = e.clientY - (r.top + r.height / 2);
          const d = Math.hypot(dx, dy);
          if (d < 70 && d > 0.01) {
            const m = Math.min(7, d * 0.12);
            tx = (dx / d) * m; ty = (dy / d) * m;
          } else { tx = 0; ty = 0; }
          kick();
        }, { passive: true });
        el.addEventListener('pointerleave', () => { tx = 0; ty = 0; kick(); });
      });
    }
  }

  // ---------- Lenis driven by GSAP ticker (when both present) ----------
  if (hasGsap && window.__lenis && window.ScrollTrigger) {
    const lenis = window.__lenis;
    lenis.on('scroll', ScrollTrigger.update);
    if (!(lenis.options && lenis.options.autoRaf)) {
      gsap.ticker.add((time) => { lenis.raf(time * 1000); });
      gsap.ticker.lagSmoothing(0);
    }
  }

  // ---------- GSAP reveals: rise+blur on headings, fades on body/cards ----------
  /* Headings animate as whole elements — deliberately NO SplitText line masks:
     masks are measured at one width/font, so a resize or webfont swap re-wraps
     the text inside fixed overflow:hidden boxes and glyphs clip mid-page
     (the classic "breaks in the middle" responsive bug). Whole-element
     opacity/y/blur can never clip text at any display size. */
  if (hasGsap && window.ScrollTrigger && !reduce) {
    document.documentElement.classList.add('gsap-on');
    const HEADINGS = ['.hero-title', '.sec-title', '.feature h2', '.about-head', '.lets', '.proj-name'];

    function setupHeadings(replayHero) {
      document.querySelectorAll(HEADINGS.join(',')).forEach((el) => {
        const isHero = el.classList.contains('hero-title');
        gsap.fromTo(el, { opacity: 0, y: 28, filter: 'blur(6px)' }, {
          opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.95, ease: 'expo.out',
          clearProps: 'filter',   /* never leave a filter behind: interrupted tweens must not strand blurred text */
          scrollTrigger: isHero ? undefined : { trigger: el, start: 'top 82%', once: true, id: 'heading-reveal' },
          delay: isHero ? (replayHero ? 0.35 : 0) : 0
        });
      });
    }
    /* Hard failsafe: 3s after load, force every heading fully visible and
       filter-free — a heading scrolled past mid-blur can never stay blurred. */
    setTimeout(() => {
      document.querySelectorAll(HEADINGS.join(',')).forEach((el) => {
        if (parseFloat(getComputedStyle(el).opacity) < 1 || getComputedStyle(el).filter !== 'none') {
          gsap.killTweensOf(el);
          gsap.set(el, { opacity: 1, y: 0, filter: 'none' });
        }
      });
    }, 3000);
    function setupBody() {
      const els = gsap.utils.toArray('.rv');
      if (!els.length) return;
      gsap.set(els, { opacity: 0, y: 12 });
      ScrollTrigger.batch(els, {
        start: 'top 88%', once: true, id: 'body-reveal',
        onEnter: (batch) => gsap.to(batch, {
          opacity: 1, y: 0, duration: 0.82, stagger: 0.06, ease: 'expo.out', overwrite: true,
          clearProps: 'transform'   /* drop the leftover inline transform once settled */
        })
      });
      // Failsafe: never leave content hidden if a trigger misfires (mirrors the CSS-side net).
      setTimeout(() => {
        els.forEach((el) => {
          if (parseFloat(getComputedStyle(el).opacity) === 0) {
            gsap.to(el, { opacity: 1, y: 0, duration: 0.6, ease: 'expo.out', overwrite: false });
          }
        });
      }, 2600);
    }
    /* Scroll-fill text: words brighten muted -> full as the paragraph reads
       through the viewport. Key paragraphs only ([data-filltext]); both end
       colors pass WCAG AA on their grounds (data-fill-from/to per element),
       so the dimmed state stays readable — no near-invisible text. */
    function setupFillText() {
      if (!window.SplitText) return;
      document.querySelectorAll('[data-filltext]').forEach((el) => {
        const st = SplitText.create(el, { type: 'words' });
        if (!st.words || !st.words.length) return;
        /* SplitText labels the <p> and hides the words from AT; a <p> may not
           carry aria-label, so hand the words back to the accessibility tree. */
        el.removeAttribute('aria-label');
        st.words.forEach((w) => w.removeAttribute('aria-hidden'));
        gsap.fromTo(st.words, { color: el.dataset.fillFrom || '#9C9484' }, {
          color: el.dataset.fillTo || '#E8E0CF', ease: 'none', stagger: 0.05,
          scrollTrigger: { trigger: el, start: 'top 84%', end: 'bottom 42%', scrub: 0.4 }
        });
      });
    }
    setupHeadings(true);
    setupBody();
    setupFillText();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => ScrollTrigger.refresh());
    addEventListener('load', () => ScrollTrigger.refresh(), { once: true });

    /* (Hero image scrub removed with the room poster.) */

    /* Resize: nothing is measured or masked any more, so the only job left is
       recalculating trigger positions after breakpoint layout shifts. */
    let resizeTimer = null;
    addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => ScrollTrigger.refresh(), 200);
    }, { passive: true });
  }

  // ---------- Real project screenshots (drop-in auto-swap) ----------
  /* Panels ship with example-output artwork. When a real screenshot is
     dropped into assets/, this swaps it in automatically — probed with a
     HEAD request near the viewport instead of an <img src> that 404s in
     the console on every visit until the file exists. */
  const realShots = document.querySelectorAll('img.real-shot[data-src]');
  if (realShots.length && 'IntersectionObserver' in window) {
    const shotIO = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        shotIO.unobserve(en.target);
        const img = en.target;
        const src = img.dataset.src;
        fetch(src, { method: 'HEAD' }).then((res) => {
          if (!res.ok) return; /* not dropped in yet: example panel stays */
          img.onload = () => {
            const visual = img.closest('.proj-visual');
            if (visual) visual.classList.add('has-shot');
          };
          img.src = src;
        }).catch(() => { /* offline/file:// — example panel stays */ });
      });
    }, { rootMargin: '500px' });
    realShots.forEach((s) => shotIO.observe(s));
  }
})();
