"""Headless regression checks for the portfolio. Requires: playwright, Pillow.

Run with the local server up:  python tests/verify_site.py
Or against Pages:               SITE_URL=https://... python tests/verify_site.py
"""
from playwright.sync_api import sync_playwright
import os, sys

URL = os.environ.get("SITE_URL", "http://localhost:8080/index.html?test=1")
failures = []

def check(label, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + label + (" " + str(detail) if detail else ""))
    if not ok:
        failures.append(label)

with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge", headless=True)
    for tag, vp, mob in (("desktop", {"width": 1440, "height": 900}, False),
                         ("mobile", {"width": 390, "height": 844}, True),
                         ("small", {"width": 320, "height": 568}, True)):
        ctx = browser.new_context(viewport=vp, device_scale_factor=1 if not mob else 2,
                                  is_mobile=mob, has_touch=mob)
        pg = ctx.new_page()
        errors = []
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(URL, wait_until="load")
        pg.wait_for_function("() => !!window.__knightParticles", timeout=30000)
        pg.wait_for_timeout(1200)
        state = pg.evaluate("""() => ({
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            scene: getComputedStyle(document.querySelector('.hero-scene')).opacity,
            art: window.__knightParticles.metrics().artW > 0,
            h1: document.querySelectorAll('h1').length
        })""")
        check(f"{tag}: no console/page errors", not errors, errors[:2])
        check(f"{tag}: no horizontal overflow", state["overflow"] == 0, state["overflow"])
        check(f"{tag}: hero art visible", state["scene"] == "1" and state["art"])
        check(f"{tag}: one h1", state["h1"] == 1)
        ctx.close()

    ctx = browser.new_context(viewport={"width": 1440, "height": 900},
                              reduced_motion="reduce")
    pg = ctx.new_page()
    pg.goto(URL, wait_until="load")
    pg.wait_for_timeout(900)
    rm = pg.evaluate("""() => ({cls: document.getElementById('hero3d').className,
        canvases: document.querySelectorAll('#hero3d canvas').length})""")
    check("reduced motion: static art, no canvas",
          "no-kp" in rm["cls"] and rm["canvases"] == 0, rm)
    ctx.close()

    pg = browser.new_page(viewport={"width": 1440, "height": 900})
    pg.goto(URL, wait_until="load")
    pg.wait_for_function("() => !!window.__knightParticles", timeout=30000)
    pg.wait_for_timeout(2500)
    pg.evaluate("() => document.getElementById('contact').scrollIntoView()")
    pg.wait_for_timeout(1200)
    clear = pg.evaluate("""() => {
        const l=document.querySelector('.lets'), n=document.querySelector('.foot-note');
        const a=getComputedStyle(l,'::after');
        const rule=l.getBoundingClientRect().bottom+Math.abs(parseFloat(a.bottom));
        return Math.round(n.getBoundingClientRect().top-rule); }""")
    check("contact rule clears note", clear >= 0, f"{clear}px")

    # pause control freezes both ambient canvases
    pg.evaluate("() => scrollTo(0, 0)")
    btn = pg.query_selector(".motion-toggle")
    check("pause control visible + labelled",
          bool(btn) and btn.is_visible() and btn.get_attribute("aria-label") == "Pause ambient motion")
    btn.click()
    pg.wait_for_timeout(200)
    before = pg.evaluate("() => ({f: window.__heroField.frames, t: window.__knightParticles.t})")
    pg.wait_for_timeout(1000)
    after = pg.evaluate("() => ({f: window.__heroField.frames, t: window.__knightParticles.t})")
    check("pause freezes both canvases", before == after, f"{before} -> {after}")
    check("pause state exposed", pg.evaluate(
        "() => document.documentElement.classList.contains('motion-paused') && "
        "document.querySelector('.motion-toggle').getAttribute('aria-pressed') === 'true'"))
    btn.click()  # resume for the camera check
    pg.evaluate("() => scrollTo(0, 0)")
    pg.mouse.move(720, 120)  # centre: camera target returns to zero
    pg.wait_for_timeout(2200)
    def layer_lefts():
        return pg.evaluate("""() => ['.layer-bg', '.layer-mid', '.layer-fore'].map(c => {
            const r = document.querySelector(c).getBoundingClientRect();
            return Math.round(r.left); })""")
    rest = layer_lefts()
    check("camera: layers aligned at rest", max(rest) - min(rest) <= 1, rest)
    pg.mouse.move(1400, 450)
    pg.wait_for_timeout(1800)
    moved = layer_lefts()
    check("camera: depth-ordered separation under cursor",
          moved[2] > moved[1] > moved[0] and moved[2] - moved[0] >= 3, moved)
    pg.close()
    browser.close()

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
