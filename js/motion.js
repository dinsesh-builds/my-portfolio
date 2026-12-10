// Homepage motion system: magnetic primary CTA, section numerals, section dividers.
// One window pointermove listener (magnetic), one IntersectionObserver per concern.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;

  // --- Magnetic primary CTA: lean toward the pointer (max 8px), spring back on leave ---
  if (fine && !reduce) {
    document.querySelectorAll('[data-magnetic]').forEach((el) => {
      let raf = null, tx = 0, ty = 0, cx = 0, cy = 0;
      const step = () => {
        cx += (tx - cx) * 0.18;
        cy += (ty - cy) * 0.18;
        el.style.transform = 'translate(' + cx.toFixed(1) + 'px,' + cy.toFixed(1) + 'px)';
        if (Math.abs(tx - cx) > 0.1 || Math.abs(ty - cy) > 0.1) {
          raf = requestAnimationFrame(step);
        } else {
          el.style.transform = '';
          raf = null;
        }
      };
      const kick = () => { if (!raf) raf = requestAnimationFrame(step); };
      addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy);
        const reach = Math.max(r.width, r.height) / 2 + 60;
        if (d < reach && d > 0.01) {
          const m = Math.min(8, d * 0.12);
          tx = (dx / d) * m;
          ty = (dy / d) * m;
        } else {
          tx = 0; ty = 0;
        }
        kick();
      }, { passive: true });
      el.addEventListener('pointerleave', () => { tx = 0; ty = 0; kick(); });
    });
  }

  // --- Section numerals: fixed plate code that follows the section in view ---
  const numeral = document.getElementById('secNumeral');
  const sections = [
    ['.hero', '§ 01 — HOMEPAGE'],
    ['#room', '§ 02 — ROOM'],
    ['#projects', '§ 03 — PROJECTS'],
    ['#open-source', '§ 04 — UPSTREAM'],
    ['#skills', '§ 05 — STACK'],
    ['#about', '§ 06 — ABOUT'],
    ['#contact', '§ 07 — CONTACT']
  ].map(([sel, label]) => ({ el: document.querySelector(sel), label })).filter(s => s.el);
  if (numeral && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const s = sections.find(x => x.el === en.target);
        if (s && numeral.textContent !== s.label) {
          numeral.textContent = s.label;
          numeral.classList.remove('bump');
          void numeral.offsetWidth;
          numeral.classList.add('bump');
        }
      }
    }, { rootMargin: '-38% 0px -52% 0px', threshold: 0 });
    sections.forEach(s => io.observe(s.el));
  }

  // --- Section dividers: hairline that draws itself on entry ---
  if ('IntersectionObserver' in window) {
    const dividerIO = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting) {
          en.target.classList.add('in');
          dividerIO.unobserve(en.target);
        }
      }
    }, { threshold: 0.4 });
    document.querySelectorAll('main > section, footer.site').forEach((sec) => {
      const wrap = document.createElement('div');
      wrap.className = 'sec-divider';
      wrap.setAttribute('aria-hidden', 'true');
      wrap.innerHTML = '<svg viewBox="0 0 480 1" width="480" height="1"><line x1="0" y1="0.5" x2="480" y2="0.5" stroke="#C9A24B" stroke-width="1" stroke-dasharray="480" stroke-dashoffset="480"/></svg>';
      sec.after(wrap);
      dividerIO.observe(wrap);
    });
  }
})();
