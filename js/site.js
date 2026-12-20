    // Motion: scroll progress, masthead hairline, and reveals that never fight hover states.
    (() => {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const site = document.querySelector('header.site');

      const featureSection = document.querySelector('.feature');
      const featureMark = document.querySelector('.feature-mark');
      const heroTitleEl = document.querySelector('.hero-title');
      const letsEl = document.querySelector('.lets');

      let ticking = false;
      const onScroll = () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          if (site) site.classList.toggle('scrolled', scrollY > 8);
          if (featureSection && featureMark && !reduced) {
            const r = featureSection.getBoundingClientRect();
            const fp = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height)));
            featureMark.style.transform = 'translateX(' + ((fp - .5) * -70).toFixed(1) + 'px)';
          }
          /* heroTitle transform is owned by its GSAP reveal — no scroll handler here (would fight it) */
          /* .lets drifts UP as the footer enters view (sign chosen so the
             gold ::after rule moves into the section padding — a downward
             drift dragged the rule straight through the static .foot-note) */
          if (letsEl && !reduced) {
            const lr = letsEl.getBoundingClientRect();
            const lp = Math.min(1, Math.max(0, (innerHeight - lr.top) / (innerHeight + lr.height)));
            letsEl.style.transform = 'translateY(' + ((lp - .5) * 36).toFixed(1) + 'px)';
          }
          ticking = false;
        });
      };
      addEventListener('scroll', onScroll, { passive: true });
      addEventListener('resize', onScroll, { passive: true });
      onScroll();

      const finePointer = matchMedia('(pointer: fine)').matches;
      const intro = document.getElementById('intro');

      /* Lenis smooth scroll — official pattern (darkroomengineering/lenis):
         classic script tag, autoRaf loop, built-in anchors with nav offset.
         Fine pointers only; Lenis itself honors prefers-reduced-motion.
         If the CDN is unreachable, native scroll already works. */
      if (finePointer && !reduced) {
        const s = document.createElement('script');
        s.integrity = 'sha384-z+kih++H4MusvnV4RVSUxpzFn/GVoeNl+dnM4RUkmy8lIBvvB4E1q9sINYhS9Bcj';
        s.crossOrigin = 'anonymous';
        s.src = 'https://cdn.jsdelivr.net/npm/lenis@1.3.30/dist/lenis.min.js';
        s.onload = () => {
          if (typeof Lenis === 'undefined') return;
          window.__lenis = new Lenis({
            autoRaf: true, /* self-driven: the GSAP-ticker wiring in motion.js races this async load and must not be load-bearing */
            anchors: { offset: -76 },
            lerp: 0.13,
            wheelMultiplier: 0.9,
            smoothWheel: true,
            smoothTouch: false,
            respectReducedMotion: true
          });
          window.__lenis.on('scroll', () => { if (window.ScrollTrigger) ScrollTrigger.update(); });
          document.documentElement.classList.add('lenis-on');
          jumpToHash(); /* Lenis init can reset a native fragment scroll — re-apply once */
        };
        s.onerror = () => { /* offline/CDN blocked: native scroll untouched */ };
        document.head.appendChild(s);
      }
      /* stack marquee: duplicate content for a seamless -50% loop */
      const stackTrack = document.getElementById('stackTrack');
      if (stackTrack) stackTrack.innerHTML += stackTrack.innerHTML;

      const jumpToHash = () => {
        if (!location.hash) return;
        let id = location.hash.slice(1);
        try { id = decodeURIComponent(id); } catch (e) {}
        const el = document.getElementById(id);
        if (!el) return;
        /* one coordinate, no CSS scroll-margin + Lenis offset double-count */
        const y = Math.max(0, Math.round(scrollY + el.getBoundingClientRect().top - 76));
        if (window.__lenis) window.__lenis.scrollTo(y, { immediate: true });
        else window.scrollTo({ top: y, behavior: 'instant' });
      };
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(jumpToHash);
      const finishIntro = (instant) => {
        document.documentElement.classList.add('ready');
        document.documentElement.classList.remove('intro-lock');
        document.documentElement.classList.add('hero-go');
        requestAnimationFrame(jumpToHash); /* fragment jump can race the intro lock */
        if (!intro || intro.dataset.done) return;
        intro.dataset.done = '1';
        if (instant) { intro.remove(); return; }
        intro.classList.add('done');
        setTimeout(() => intro.remove(), 900);
      };
      const splitText = (el) => {
        if (!el) return;
        const text = el.textContent;
        el.textContent = '';
        el.setAttribute('aria-label', text);
        let i = 0;
        for (const c of text) {
          if (c === ' ') { el.appendChild(document.createTextNode(' ')); continue; }
          const s = document.createElement('span');
          s.className = 'ch';
          s.setAttribute('aria-hidden', 'true');
          s.style.setProperty('--i', i);
          s.textContent = c;
          el.appendChild(s);
          i++;
        }
      };
      /* Link headings: split each text node inside the anchor, keep the link intact */
      const splitLinks = (root) => {
        if (!root) return;
        const a = root.querySelector('a');
        if (!a) return;
        const text = a.textContent;
        a.setAttribute('aria-label', text);
        a.textContent = '';
        let i = 0;
        for (const c of text) {
          if (c === ' ') { a.appendChild(document.createTextNode(' ')); continue; }
          const s = document.createElement('span');
          s.className = 'ch ch-link';
          s.setAttribute('aria-hidden', 'true');
          s.style.setProperty('--i', i);
          s.textContent = c;
          a.appendChild(s);
          i++;
        }
      };

      if (reduced) {
        document.documentElement.classList.add('hero-go');
        finishIntro(true);
      } else {
        document.documentElement.classList.add('intro-lock');
        splitText(document.querySelector('.hero-title'));
        splitText(document.querySelector('#statement-title'));
        splitText(document.querySelector('#about-title'));
        document.querySelectorAll('.proj-name.ch-bounce').forEach(splitLinks);

        /* intro plays once per session, <=500ms (motion diet) */
        let seenIntro = false;
        try { seenIntro = sessionStorage.getItem('ws-intro') === '1'; } catch (e) {}
        if (seenIntro) { finishIntro(true); }
        const introBarEl = document.getElementById('introBar');
        const introPctEl = document.getElementById('introPct');
        let introStopped = false;
        const skipIntro = () => { introStopped = true; try { sessionStorage.setItem('ws-intro', '1'); } catch (e) {} finishIntro(false); };
        const t0 = performance.now();
        const introStep = (now) => {
          if (introStopped || seenIntro) return;
          const t = Math.min(1, (now - t0) / 450);
          const e = 1 - Math.pow(1 - t, 3);
          if (introBarEl) introBarEl.style.transform = 'scaleX(' + e.toFixed(3) + ')';
          if (introPctEl) introPctEl.textContent = String(Math.round(e * 100)).padStart(2, '0');
          if (t < 1) requestAnimationFrame(introStep);
          else skipIntro();
        };
        requestAnimationFrame(introStep);
        if (intro) intro.addEventListener('pointerdown', skipIntro);
        addEventListener('keydown', skipIntro, { once: true });
        setTimeout(skipIntro, 1200);

        if (finePointer) {
          /* mouse-reactive hero grid mask removed (motion diet); magnetic CTAs + cursor below remain */
          /* magnetic CTAs: lean toward the pointer, spring back on leave */
          document.querySelectorAll('.magnet:not([data-magnetic])').forEach((el) => {
            let rect = null;
            el.addEventListener('pointerenter', () => { rect = el.getBoundingClientRect(); });
            el.addEventListener('pointermove', (e) => {
              if (!rect) rect = el.getBoundingClientRect();
              const x = ((e.clientX - rect.left) / rect.width - .5) * 12;
              const y = ((e.clientY - rect.top) / rect.height - .5) * 8;
              el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
            });
            el.addEventListener('pointerleave', () => { el.style.transform = ''; rect = null; });
          });

          document.querySelectorAll('.hero-links a:not([data-magnetic]), .ink-link, .foot-end a').forEach((el) => {
            let rect = null;
            el.addEventListener('pointerenter', () => { rect = el.getBoundingClientRect(); });
            el.addEventListener('pointermove', (e) => {
              if (!rect) rect = el.getBoundingClientRect();
              const x = ((e.clientX - rect.left) / rect.width - .5) * 10;
              const y = ((e.clientY - rect.top) / rect.height - .5) * 6;
              el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
            });
            el.addEventListener('pointerleave', () => { el.style.transform = ''; rect = null; });
          });
        }
      }

      if (reduced || !('IntersectionObserver' in window)) return;

      /* Pinned Workshop stage: swap the sticky visual to match the chapter in view */
      const targets = document.querySelectorAll(
        '.sec-head, .plate-proj, .feature-copy, .stats, .pr, .spec-row, .about > *, .tb-cell, .lets, .foot-note'
      ); /* .plate-frame excluded: its rise-in animation fill already owns opacity/transform, the .rv state could never apply */
      const statNums = [...document.querySelectorAll('.stat .n')];
      const statTargets = statNums.map((el) => parseInt(el.textContent, 10) || 0);
      statNums.forEach((el) => { el.textContent = '0'; });
      let statsAnimated = false;
      const animateStats = () => {
        if (statsAnimated) return;
        statsAnimated = true;
        statNums.forEach((el, i) => {
          const target = statTargets[i];
          if (!target) return;
          const dur = 650;
          const start = performance.now();
          const tick = (now) => {
            const t = Math.min(1, (now - start) / dur);
            const e = 1 - Math.pow(1 - t, 3);
            el.textContent = String(Math.round(target * e));
            if (t < 1) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      };

      const io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add('in');
          if (e.target.classList.contains('stats')) animateStats();
          io.unobserve(e.target);
        }
      }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });

      targets.forEach((el, i) => {
        if (el.classList.contains('spec-row')) el.dataset.dir = 'left';
        if (el.classList.contains('plate-proj')) el.dataset.dir = (i % 2 ? 'right' : 'left');
        if (el.classList.contains('tb-cell')) el.dataset.dir = 'scale';
        el.classList.add('rv');
        el.style.setProperty('--d', (i % 4) * 60 + 'ms');
        io.observe(el);
      });

      // Failsafe: anything already on screen must never stay invisible because a
      // callback was late or IO misfired.
      const revealVisible = () => {
        for (const el of targets) {
          if (el.classList.contains('in')) continue;
          const r = el.getBoundingClientRect();
          if (r.top < innerHeight && r.bottom > 0) {
            el.classList.add('in');
            if (el.classList.contains('stats')) animateStats();
          }
        }
      };
      requestAnimationFrame(revealVisible);
      setTimeout(revealVisible, 500);
      setTimeout(revealVisible, 1500);
      // Safety net: 3s after load, reveal everything still hidden (crawlers/no-scroll never get stuck invisible)
      addEventListener('load', () => setTimeout(() => {
        targets.forEach((el) => {
          if (el.classList.contains('in')) return;
          el.classList.add('in');
          if (el.classList.contains('stats')) animateStats();
        });
      }, 3000));
    })();

(function () {
  var toggle = document.getElementById('navToggle');
  var nav = document.getElementById('mainNav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Menu');
    });
    nav.addEventListener('click', function (e) {
      if (e.target.closest('a')) {
        nav.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Menu');
      }
    });
    function closeMenu(refocus) {
      if (!nav.classList.contains('open')) return;
      nav.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Menu');
      if (refocus) toggle.focus();
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeMenu(true);
    });
    matchMedia('(min-width: 761px)').addEventListener('change', function (e) {
      if (e.matches) closeMenu(false);
    });
  }
})();

/* Ambient-motion pause control (keyboard accessible, state in aria-pressed) */
(function () {
  var btn = document.querySelector('.motion-toggle');
  if (!btn) return;
  btn.addEventListener('click', function () {
    var paused = document.documentElement.classList.toggle('motion-paused');
    btn.setAttribute('aria-pressed', String(paused));
    btn.setAttribute('aria-label', paused ? 'Resume ambient motion' : 'Pause ambient motion');
    btn.textContent = paused ? 'Resume motion' : 'Pause motion';
  });
})();

/* Slow cinematic camera: cursor drifts the viewpoint through depth layers
   (bg < mid < fore), lerped over ~0.5s. Picture itself never rotates. */
(function () {
  var hero = document.querySelector('.hero');
  var fine = matchMedia('(pointer: fine)').matches;
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!hero || !fine || reduced) return;
  var tx = 0, ty = 0, cx = 0, cy = 0, raf = 0, active = false;
  function loop() {
    raf = requestAnimationFrame(loop);
    if (document.documentElement.classList.contains('motion-paused')) return;
    cx += (tx - cx) * 0.045;
    cy += (ty - cy) * 0.045;
    if (Math.abs(tx - cx) < 0.0005) cx = tx;
    if (Math.abs(ty - cy) < 0.0005) cy = ty;
    document.documentElement.style.setProperty('--cam-x', cx.toFixed(3));
    document.documentElement.style.setProperty('--cam-y', cy.toFixed(3));
    window.__camX = cx;
    window.__camY = cy;
    if (!active && Math.abs(cx) < 0.001 && Math.abs(cy) < 0.001) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }
  function kick() { if (!raf) raf = requestAnimationFrame(loop); }
  hero.addEventListener('pointermove', function (e) {
    if (document.documentElement.classList.contains('motion-paused')) return;
    var r = hero.getBoundingClientRect();
    tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
    ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
    active = true;
    kick();
  }, { passive: true });
  hero.addEventListener('pointerleave', function () {
    active = false;
    tx = 0;
    ty = 0;
    kick();
  });
})();
