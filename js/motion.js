// Homepage motion system: minimal pointer dot, magnetic CTA,
// GSAP line-mask reveals, hero scrub. All gated on reduced motion.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  const hasGsap = typeof window.gsap !== 'undefined' && !!window.ScrollTrigger;
  if (hasGsap) {
    gsap.registerPlugin(ScrollTrigger);
    if (window.SplitText) gsap.registerPlugin(SplitText);
    gsap.config({ nullTargetWarn: false });
  }

  // ---------- Minimal pointer dot: 6px cream circle, difference blend, lerped ----------
  if (fine && !reduce) {
    const dot = document.createElement('div');
    dot.className = 'cursor-min';
    dot.setAttribute('aria-hidden', 'true');
    document.body.appendChild(dot);
    let tx = -100, ty = -100, cx = -100, cy = -100, scale = 1, tScale = 1, alpha = 0.75, tAlpha = 0.75;
    let raf = null, shown = false;
    const step = () => {
      cx += (tx - cx) * 0.14;
      cy += (ty - cy) * 0.14;
      scale += (tScale - scale) * 0.18;
      alpha += (tAlpha - alpha) * 0.18;
      dot.style.transform = 'translate3d(' + cx.toFixed(1) + 'px,' + cy.toFixed(1) + 'px,0) translate(-50%,-50%) scale(' + scale.toFixed(3) + ')';
      dot.style.opacity = alpha.toFixed(3);
      if (Math.abs(tx - cx) > 0.15 || Math.abs(ty - cy) > 0.15 || Math.abs(tScale - scale) > 0.005) {
        raf = requestAnimationFrame(step);
      } else {
        raf = null;
      }
    };
    const kick = () => { if (!raf && !document.hidden) raf = requestAnimationFrame(step); };
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      tx = e.clientX; ty = e.clientY;
      if (!shown) { cx = tx; cy = ty; shown = true; }
      const hot = e.target.closest && e.target.closest('a, button, [data-magnetic]');
      tScale = hot ? 2.2 : 1;
      tAlpha = hot ? 0.25 : 0.75;
      kick();
    }, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && raf) { cancelAnimationFrame(raf); raf = null; }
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

  // ---------- GSAP reveals: line-mask wipes on headings, fades on body/cards ----------
  if (hasGsap && window.ScrollTrigger && !reduce) {
    document.documentElement.classList.add('gsap-on');
    const HEADINGS = ['.hero-title', '.sec-title', '.feature h2', '.about-head', '.lets', '.proj-name'];
    let splits = [];

    function splitHeading(el) {
      let lines = null;
      if (window.SplitText) {
        const st = SplitText.create(el, { type: 'lines', mask: 'lines' });
        lines = st.lines;
        /* SplitText hides split wrappers from AT and labels the heading — fine
           for plain headings, broken when the heading contains a focusable
           link (project names): the link would sit inside aria-hidden. Hand
           linked headings back to the accessibility tree untouched. */
        if (el.querySelector('a')) {
          el.removeAttribute('aria-label');
          el.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.removeAttribute('aria-hidden'));
        }
        splits.push({ el, st });
        return lines;
      }
      return [el];
    }
    function killHeadings() {
      for (const s of splits) { try { s.st.revert(); } catch (e) {} }
      splits = [];
      ScrollTrigger.getAll().forEach(t => { if (t.vars && t.vars.id === 'heading-reveal') t.kill(); });
      document.querySelectorAll(HEADINGS.join(',')).forEach(el => gsap.set(el, { clearProps: 'transform,opacity,clipPath,filter' }));
      document.querySelectorAll('.rv').forEach(el => gsap.set(el, { clearProps: 'transform,opacity' }));
    }
    function setupHeadings(replayHero) {
      document.querySelectorAll(HEADINGS.join(',')).forEach((el) => {
        const lines = splitHeading(el);
        const isHero = el.classList.contains('hero-title');
        gsap.set(lines, { yPercent: 100, filter: 'blur(7px)' });
        const tween = gsap.to(lines, {
          yPercent: 0, filter: 'blur(0px)', duration: 0.95, stagger: 0.08, ease: 'expo.out',
          scrollTrigger: isHero ? undefined : { trigger: el, start: 'top 78%', once: true, id: 'heading-reveal' },
          delay: isHero ? (replayHero ? 0.35 : 0) : 0
        });
        if (isHero && !replayHero) tween.progress(1);
      });
    }
    function setupBody() {
      const els = gsap.utils.toArray('.rv');
      if (!els.length) return;
      gsap.set(els, { opacity: 0, y: 12, clipPath: 'inset(0 0 100% 0)' });
      ScrollTrigger.batch(els, {
        start: 'top 88%', once: true, id: 'body-reveal',
        onEnter: (batch) => gsap.to(batch, { opacity: 1, y: 0, clipPath: 'inset(0 0 0% 0)', duration: 0.82, stagger: 0.06, ease: 'expo.out', overwrite: true })
      });
      // Failsafe: never leave content hidden if a trigger misfires (mirrors the CSS-side net).
      setTimeout(() => {
        els.forEach((el) => {
          if (parseFloat(getComputedStyle(el).opacity) === 0) {
            gsap.to(el, { opacity: 1, y: 0, clipPath: 'inset(0 0 0% 0)', duration: 0.6, ease: 'expo.out', overwrite: false });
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

    let resizeTimer = null;
    addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        killHeadings();
        setupHeadings(false);
        ScrollTrigger.refresh();
      }, 250);
    }, { passive: true });
  }
})();
