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

  // ---------- Gold line cursor: tapering comet trail + tiny dust particles ----------
  /* Canvas overlay, fine pointers only, native cursor kept. The rAF loop runs
     only while the pointer moves or particles are alive, then stops itself. */
  if (fine && !reduce) {
    const canvas = document.createElement('canvas');
    canvas.className = 'cursor-fx';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0, H = 0;
    let prevDirty = null;
    const resizeFx = () => {
      W = innerWidth; H = innerHeight;
      canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      prevDirty = null;
    };
    resizeFx();
    addEventListener('resize', resizeFx, { passive: true });

    let tx = -100, ty = -100, cx = -100, cy = -100, shown = false;
    let ring = 6, ringT = 6;
    let raf = null, lastT = 0;
    let lastRawX = -100, lastRawY = -100, spawnAcc = 0;
    const trail = [];
    const parts = [];
    const spawn = (x, y) => {
      if (parts.length > 240) parts.shift();
      const a = Math.random() * Math.PI * 2, sp = 6 + Math.random() * 26;
      parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 8, r: 0.6 + Math.random() * 1.4, life: 0, max: 480 + Math.random() * 520 });
    };
    const step = (t) => {
      const dt = Math.min(50, t - (lastT || t));
      lastT = t;
      cx = tx; cy = ty;   // head rides the RAW pointer (zero positional lag; the old 0.28 lerp trailed several frames behind the native cursor)
      ring += (ringT - ring) * (1 - Math.exp(-dt / 90));   // frame-rate-independent ring easing
      trail.push({ x: cx, y: cy });
      if (trail.length > 26) trail.shift();

      /* Clear only the dirty union (last frame + this frame's trail/particle
         bounds) instead of the full screen — far cheaper at DPR 2. */
      let minX = cx, minY = cy, maxX = cx, maxY = cy;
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
      ctx.clearRect(minX - 20, minY - 20, (maxX - minX) + 40, (maxY - minY) + 40);
      prevDirty = { minX, minY, maxX, maxY };
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life += dt;
        if (p.life >= p.max) { parts.splice(i, 1); continue; }
        const k = 1 - p.life / p.max;
        p.x += p.vx * dt / 1000;
        p.y += p.vy * dt / 1000;
        p.vx *= 0.98; p.vy = p.vy * 0.98 - 0.0006 * dt;
        ctx.globalAlpha = k * 0.9;
        ctx.fillStyle = '#E8A45C';
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.3, p.r * (0.5 + k * 0.5)), 0, 6.2832);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (trail.length > 1) {
        ctx.lineCap = 'round';
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 1; i < trail.length; i++) {
            const f = i / (trail.length - 1);
            ctx.strokeStyle = pass === 0 ? 'rgba(150,94,32,' + (0.35 * f).toFixed(3) + ')' : 'rgba(232,164,92,' + (0.85 * f).toFixed(3) + ')';
            ctx.lineWidth = pass === 0 ? 1 + 2.2 * f : 0.6 + 1.6 * f;
            ctx.beginPath();
            ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
            ctx.lineTo(trail[i].x, trail[i].y);
            ctx.stroke();
          }
        }
        ctx.strokeStyle = 'rgba(232,164,92,0.9)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, ring, 0, 6.2832);
        ctx.stroke();
        ctx.fillStyle = '#F5D9A8';
        ctx.beginPath();
        ctx.arc(cx, cy, 1.8, 0, 6.2832);
        ctx.fill();
      }
      const collapsed = trail.every((q) => Math.hypot(q.x - cx, q.y - cy) < 2);
      const idle = collapsed && parts.length === 0;
      if (!idle && !document.hidden) {
        raf = requestAnimationFrame(step);
      } else {
        raf = null;
        lastT = 0;
      }
    };
    /* Draw the first frame synchronously on pointermove — waiting for the next
       rAF tick is up to a frame of pure latency before anything appears. */
    const kick = () => { if (!raf && !document.hidden) { lastT = performance.now(); step(lastT); } };
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      tx = e.clientX; ty = e.clientY;
      if (!shown) {
        cx = tx; cy = ty; shown = true;
        trail.length = 0;
        trail.push({ x: cx, y: cy });
        lastRawX = cx; lastRawY = cy;
      } else {
        const jump = Math.hypot(tx - lastRawX, ty - lastRawY);
        if (jump > 320) {   // pointer warp (tab switch, focus jump): restart the trail instead of streaking
          cx = tx; cy = ty;
          trail.length = 0;
          trail.push({ x: cx, y: cy });
          spawnAcc = 0;
        } else {
          spawnAcc += jump;
          while (spawnAcc > 18) {
            spawnAcc -= 18;
            spawn(tx + (Math.random() - 0.5) * 8, ty + (Math.random() - 0.5) * 8);
          }
        }
        lastRawX = tx; lastRawY = ty;
      }
      const hot = e.target.closest && e.target.closest('a, button, [data-magnetic]');
      ringT = hot ? 11 : 6;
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
          scrollTrigger: isHero ? undefined : { trigger: el, start: 'top 82%', once: true, id: 'heading-reveal' },
          delay: isHero ? (replayHero ? 0.35 : 0) : 0
        });
      });
    }
    function setupBody() {
      const els = gsap.utils.toArray('.rv');
      if (!els.length) return;
      gsap.set(els, { opacity: 0, y: 12 });
      ScrollTrigger.batch(els, {
        start: 'top 88%', once: true, id: 'body-reveal',
        onEnter: (batch) => gsap.to(batch, { opacity: 1, y: 0, duration: 0.82, stagger: 0.06, ease: 'expo.out', overwrite: true })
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

    // Hero image scrub: slow settle + drift across the hero section.
    gsap.fromTo('.hero-bg img', { scale: 1.06, y: 0 }, {
      scale: 1.0, y: -80, ease: 'none',
      scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: 0.8 }
    });

    /* Resize: nothing is measured or masked any more, so the only job left is
       recalculating trigger positions after breakpoint layout shifts. */
    let resizeTimer = null;
    addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => ScrollTrigger.refresh(), 200);
    }, { passive: true });
  }
})();
