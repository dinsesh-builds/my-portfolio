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

    # Capability eval: the baked figure must keep a bright read against the
    # dark sky. This is a hill to climb, not a near-100% regression guard.
    from PIL import Image
    assets = os.path.join(os.path.dirname(os.path.dirname(__file__)), "assets")
    def lum(r, g, b):
        return 0.299 * r + 0.587 * g + 0.114 * b
    mid = Image.open(os.path.join(assets, "knight-mid.webp")).convert("RGBA")
    mw, mh = mid.size
    figure = []
    for y in range(0, mh, 6):
        for x in range(0, mw, 6):
            r, g, b, a = mid.getpixel((x, y))
            if a > 200:
                figure.append(lum(r, g, b))
    figure.sort()
    top = figure[int(len(figure) * 0.75):]
    fig_top = sum(top) / len(top)
    fig_mean = sum(figure) / len(figure)
    bg = Image.open(os.path.join(assets, "knight-bg.webp")).convert("RGB")
    sky_crop = bg.crop((0, 0, int(mw * 0.45), int(mh * 0.35))).resize((80, 40))
    sky = sum(lum(r, g, b) for r, g, b in list(sky_crop.getdata())) / (80 * 40)
    # Painterly reference has a DARK figure against a bright storm, so relative
    # figure-vs-sky brightness is not the right capability. Measure internal
    # value spread: flat/waxy art collapses it, real material variation doesn't.
    region = []
    for y in range(int(mh * 0.1), int(mh * 0.9), 5):
        for x in range(int(mw * 0.45), int(mw * 0.8), 5):
            region.append(lum(*mid.convert("RGB").getpixel((x, y))))
    region.sort()
    p10 = region[int(len(region) * 0.1)]
    p90 = region[int(len(region) * 0.9)]
    check("art capability: figure has wide value spread", p90 - p10 > 70,
          f"p10 {p10:.1f} p90 {p90:.1f} spread {p90 - p10:.1f}")
    check("art capability: figure keeps readable highlights", fig_top > 100,
          f"top25 {fig_top:.1f}")

    # Regression guard for the bake loop: all layers must carry the same version.
    import re
    html = open(os.path.join(os.path.dirname(os.path.dirname(__file__)),
                             "index.html"), encoding="utf-8").read()
    versions = [re.search(r"knight-" + n + r"\.webp\?v=(\d+)", html)
                for n in ("bg", "mid", "fore")]
    vs = [m.group(1) for m in versions if m]
    check("art: all layers share one version", len(vs) == 3 and len(set(vs)) == 1, vs)

print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
