/* ---------------------------------------------------------------------------
   Knight particle field — cinematic golden-dust formation of the hero art.
   The supplied artwork is sampled deterministically (every pixel cell gets
   stratified particles, denser on the figure) into a GPU point cloud.
   Sequence per 23s loop: formation (gold dust -> artwork colour) ->
   settle + reach lift + wind -> lightning flash -> disintegration -> hold.
   Blending crossfades additive (formation glow) -> normal (settled image),
   so dark steel armour stays legible on ink. Adaptive counts, DPR capped,
   pauses offscreen/hidden; reduced-motion / no-WebGL keeps the static art.
   --------------------------------------------------------------------------- */
(() => {
  const host = document.getElementById('hero3d');
  const heroSec = document.querySelector('.hero');
  const sourceImg = host && host.querySelector('.hero-scene');
  if (!host || !heroSec || !sourceImg) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (reduced || !window.WebGLRenderingContext) {
    host.classList.add('no-kp'); /* static art stays visible */
    return;
  }

  let disposed = false;
  const TARGETS = { desktop: 90000, coarse: 34000 };
  const SAMPLE_W = 640; /* was 520: the binary mask staircase at 520 left a
                            visibly blocky silhouette edge; 640 halves the
                            stair step while the pool stays well under N */
  const GOLD = [0.93, 0.68, 0.30];

  const boot = async () => {
    let T;
    try {
      T = await import('three');
    } catch (e) {
      host.classList.add('no-kp'); /* CDN fail: static blended SVG hero remains */
      return;
    }
    if (disposed) return;

    /* --- Sample the artwork (offscreen 2D readback, once) --- */
    await new Promise((res) => {
      if (sourceImg.complete && sourceImg.naturalWidth) res();
      else {
        sourceImg.addEventListener('load', res, { once: true });
        setTimeout(res, 4000);
      }
    });
    if (disposed || !sourceImg.naturalWidth) { host.classList.add('no-kp'); return; }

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
      host.classList.add('no-kp'); /* tainted/unreadable: static hero remains */
      return;
    }
    /* Density follows hero area (v3): a fixed 90k spread over a 1920×1080
       stage gaps out where the same count reads solid in a small pane. */
    const hr = host.getBoundingClientRect();
    const areaPx = Math.max(1, hr.width * hr.height);
    const targetCount = coarse
      ? Math.round(Math.min(60000, Math.max(TARGETS.coarse, areaPx / 30)))
      : Math.round(Math.min(150000, Math.max(TARGETS.desktop, areaPx / 14)));

    /* Sample the FIGURE MASS only: keep pixels that are dark steel, red, or
       saturated — drop the flat sky/background tones entirely so no rectangle
       of poster colour can ever appear. Density mild weight only.
       Debris policy (measured on this artwork at sample res): the trace has
       broken-off specks and a filter-fringe mass in the top-right corner.
       Connected-component filter: only masses >= 180px survive (every
       detached fragment measured <= 163px; the held rose is connected to
       the upper figure). Region
       gates drop the corner fringe (u>0.83, v<0.20) and the right-edge
       sliver (u>0.93), where no figure mass exists. */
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
        if (!isRed && !isSteel && !isDark) continue; /* sky / flat bg tone */
        if ((x > sw * 0.83 && y < sh * 0.20) || x > sw * 0.93) continue; /* fringe zones */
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
        const scale640 = (640 / 520) * (640 / 520); /* CC areas measured at 520 res scale with area */
        if (members.length < 180 * scale640) continue; /* trace speck / detached fragment: never a particle (smallest legit mass kept measures 181px at 520; the held rose is connected to the upper figure comp) */
        for (const p of members) {
          const i = p * 4;
          const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const x = p % sw, y = (p / sw) | 0;
          /* boundary cell = any 4-neighbour outside the mask: these get full
             ±0.5-cell jitter so the mask staircase dithers into a soft,
             probabilistic contour instead of a blocky edge */
          const edge = (x === 0 || !mask[p - 1] || x === sw - 1 || !mask[p + 1] ||
            y === 0 || !mask[p - sw] || y === sh - 1 || !mask[p + sw]) ? 1 : 0;
          cells.push({ x, y, r, g, b, w: 0.55 + lum * 0.7, e: edge });
        }
      }
    }
    /* Feed the knight (v4): duplicate figure-region cells ×2 extra so the
       stratified cycle lands ~3× share on the knight vs field/sky-mass.
       Operator: "knight isnt smooth, we need to feed that" — denser mass
       reads solid instead of speckled at full-browser sizes. */
    {
      const n0 = cells.length;
      for (let k = 0; k < 2; k++)
        for (let i = 0; i < n0; i++) {
          const c = cells[i];
          if (c.x / sw < 0.52 && c.y / sh < 0.70) cells.push(c);
        }
    }
    if (cells.length < 200) return;
    const N = Math.min(targetCount, cells.length * 3);
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const dat = new Float32Array(N * 4); /* delay, seed, depth, reachWeight */

    /* Stratified assignment: shuffle the sampled cells and cycle through
       them so every cell gets an even share of particles. Random weighted
       picks Poisson-clump into holes + confetti blobs — the "fake" look
       visible in settled frames. */
    const order = new Uint32Array(cells.length);
    for (let i = 0; i < order.length; i++) order[i] = i;
    for (let i = order.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    const sstep = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let i = 0; i < N; i++) {
      const p = cells[order[i % order.length]];
      const jAmp = p.e ? 1.0 : 0.7; /* edge cells jitter full-width: dithers the staircase */
      const jx = ((Math.random() - 0.5) * jAmp) / sw;
      const jy = ((Math.random() - 0.5) * jAmp) / sh;
      const u = Math.min(1, Math.max(0, p.x / sw + jx));
      const v = Math.min(1, Math.max(0, p.y / sh + jy));
      /* world: x in [-1,1], y in [-1,1] mapped to ortho top=+1 (v=0 is top) */
      pos[i * 3] = (u - 0.5) * 2;
      pos[i * 3 + 1] = (0.5 - v) * 2;
      pos[i * 3 + 2] = 0;
      col[i * 3] = p.r; col[i * 3 + 1] = p.g; col[i * 3 + 2] = p.b;
      /* Pick-up rig weights — measured from the artwork raster + the
         operator's hand-path diagram (v4): the forearm is the HORIZONTAL
         band at v~0.51 running from the anatomical elbow (0.29,0.515) to
         the grip at (0.42,0.50); the stem rises from the grip to the bloom
         (core uv (0.419,0.334)). The v3 pivot at the wrist end (0.395,…)
         flipped the assembly 160° like a hinge on the hand — wrong joint.
         Now the segment starts just right of the chest trim with a ramp
         over its first third (plus a red exclusion there) so the trim
         stays locked while the forearm swings from the true elbow. */
      const segDX = 0.42 - 0.315, segDY = 0.50 - 0.512;
      const segT = Math.min(1, Math.max(0, ((u - 0.315) * segDX + (v - 0.512) * segDY) / (segDX * segDX + segDY * segDY)));
      const segDist = Math.hypot(u - (0.315 + segDX * segT), v - (0.512 + segDY * segT));
      const pxRed = p.r > 0.42 && p.r > p.g + 0.16;
      const gdx = Math.max(0.395 - u, 0, u - 0.452);
      const gdy = Math.max(0.455 - v, 0, v - 0.545);
      const gloveD = Math.hypot(gdx, gdy);
      const segW = (1 - sstep(segDist, 0.040, 0.058)) * sstep(segT, 0.02, 0.32) * (pxRed && segT < 0.35 ? 0 : 1); /* wide core: every arm-mass pixel swings rigid; feather sits in empty bg so no lag-trail ghosts along the rest band */
      const gloveW = 1 - sstep(gloveD, 0.0, 0.014);
      const inForearm = Math.max(segW, gloveW);
      const roseEll = Math.pow((u - 0.419) / 0.036, 2) + Math.pow((v - 0.334) / 0.040, 2) < 1; /* generous: petal/sepal fringe + traced-rose overlay (v0.298-0.370) must ride rigidly too, else it ghosts at the rest spot when the bloom swings down */
      /* Stem gate (v4, cell-truth): the held column (stem + grip fingers)
         measures u0.388-0.448 — the old ±0.014 gate left its rusty edges
         static, ghosting at the rest column when the arm swung down.
         Below the grip the stem continues to v~0.61 at u~0.403 (cape edge
         at u<0.39 stays locked). */
      const inStem = (Math.abs(u - 0.418) < 0.030 && v > 0.34 && v < 0.505) ||
        (Math.abs(u - 0.403) < 0.022 && v >= 0.505 && v < 0.615);
      const inRose = roseEll || inStem;
      const forearmW = inForearm; /* fractional 0..1 — shader extracts it directly below the rose bonus */
      const roseW = inRose ? 1 : 0;
      dat[i * 4] = Math.random() * 0.85;
      dat[i * 4 + 1] = Math.random() * Math.PI * 2;
      dat[i * 4 + 2] = (Math.random() - 0.5) * 0.35;
      dat[i * 4 + 3] = forearmW + roseW * 2; /* encoded: pick channel base + rose bonus (shader splits) */
    }

    /* --- Renderer / scene --- */
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;opacity:0;transition:opacity .6s ease;';
    host.appendChild(canvas);
    let dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'low-power', preserveDrawingBuffer: true });
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 10);
    camera.position.z = 5;

    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    geo.setAttribute('aData', new T.BufferAttribute(dat, 4));
    geo.boundingSphere = new T.Sphere(new T.Vector3(), 4);

    const uniforms = {
      uTime: { value: 0 },
      uForm: { value: 0 },
      uFlash: { value: 0 },
      uPick: { value: 0 },         /* 0 = hand resting, 1 = rose lifted */
      uPixelRatio: { value: dpr },
      uScale: { value: 3.2 },
      uAspect: { value: 1 },
      uMouse: { value: new T.Vector2(9, 9) }, /* world-space cursor; far away = no effect */
      uMouseAmt: { value: 0 }                /* fine pointers only */
    };
    const mat = new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: T.NormalBlending, /* settled image must hold dark mass; glow comes from colour, not additive wash */
      vertexShader: `
        attribute vec3 color;
        attribute vec4 aData;
        uniform float uTime, uForm, uFlash, uPick, uPixelRatio, uAspect, uScale, uMouseAmt;
        uniform vec2 uMouse;
        varying vec3 vColor;
        varying float vFade;
        varying float vSettled;
        void main() {
          float delay = aData.x;
          float seed = aData.y;
          float depth = aData.z;
          float pickEnc = aData.w;
          float forearmW = pickEnc >= 1.5 ? 1.0 : clamp(pickEnc, 0.0, 1.0); /* fractional forearm (feathered seam), rose pixels carry +2 */
          float roseW = pickEnc >= 1.5 ? 1.0 : 0.0;
          float born = clamp((uForm - delay * 0.3) / 0.7, 0.0, 1.0);
          float ease = 1.0 - pow(1.0 - born, 3.0);
          vec3 target = position;
          /* HAND-WITH-FLOWER rig (forearm + glove + stem + bloom ONLY;
             body/sword/cape locked). v4: pivot at the anatomical elbow
             uv (0.29,0.515) per the operator's hand-path diagram — the
             horizontal forearm lowers ~95° to the ground. uPick is a
             signed elbow angle / 1.65: -1 = hand down in the flower field
             with the picked rose (the pose the figure FORMS in); 0 = the
             artwork's normal holding pose; small + = overshoot as the
             lift settles. One rigid rotation for the whole assembly
             (follow): no stretch, no detach — bloom never leaves glove. */
          vec2 elbow = vec2(-0.42, -0.03); /* uv (0.29, 0.515): anatomical elbow, per operator diagram */
          float reach = max(-uPick, 0.0);
          float follow = max(forearmW, roseW);
          {
            /* Interpolate the ANGLE by a snapped follow (follow³): mixing
               positions smeared chords; linear angle painted a swept arc
               halo from the feather band. follow³ keeps partial pixels
               hugging the rest pose while the core (follow=1) swings
               rigidly — the seam sits inside the arm mass, invisible.
               Full down = -1.65rad (~95°): forearm hangs to the ground
               beside the knee, bloom lands in the field edge. */
            float fA = follow * follow * follow;
            float ang = uPick * 1.65 * fA;
            float ca = cos(ang), sa = sin(ang);
            vec2 rel = target.xy - elbow;
            vec2 rot = elbow + vec2(rel.x * ca - rel.y * sa, rel.x * sa + rel.y * ca);
            rot += vec2(0.03, -0.04) * reach * fA; /* settle hand+bloom into the flowers at full down */
            target.xy = rot;
          }
          target.z += follow * 0.15 * abs(uPick);
          /* wind ONLY in the flower field band (low world y, fieldBand->1 at
             the bottom), figure stays planted. (Was inverted: smoothstep
             peaked at the helmet, making the whole figure wobble.) */
          float fieldBand = 1.0 - smoothstep(-0.9, -0.2, target.y);
          float windAmt = mix(0.006, 0.040, fieldBand) * (1.0 - forearmW) * (1.0 - roseW);
          target.x += sin(uTime * 0.9 + seed + target.y * 3.0) * windAmt;
          target.y += cos(uTime * 0.7 + seed * 1.7) * windAmt * 0.5;
          /* subtle mouse interaction: dust near the cursor drifts away from it */
          vec2 mdir = target.xy - uMouse;
          float mlen = length(mdir);
          target.xy += (mdir / max(mlen, 1e-4)) * smoothstep(0.30, 0.0, mlen) * 0.045 * uMouseAmt;
          /* scattered spawn hugging the target (dust halo, not a full-screen storm) */
          vec3 scatter = vec3(
            target.x + sin(seed * 12.9898) * 0.07,
            target.y + cos(seed * 7.233) * 0.06 + sin(uTime * 0.35 + seed) * 0.05,
            depth * 2.2 + sin(seed * 3.1) * 0.5);
          vec3 pos3 = mix(scatter, target, ease);
          pos3.z += depth * (1.0 - ease) * 0.6;
          vec4 mv = modelViewMatrix * vec4(pos3, 1.0);
          gl_Position = projectionMatrix * mv;
          float size = mix(1.8, 3.2, ease) * (0.95 + fract(seed * 0.37) * 0.2);
          gl_PointSize = clamp(size * uPixelRatio * uScale, 1.0, 18.0);
          gl_PointSize *= (0.4 + 0.6 * ease);
          vec3 gold = vec3(0.93, 0.68, 0.30);
          float lumC = dot(color, vec3(0.2126, 0.7152, 0.0722));
          /* Warm gold grade (frame-verified: under the old luminance-grey
             treatment the formed knight measured identical to empty frames —
             it read as a dark smudge). Keep hue variation, cast toward the
             site's amber, lift the near-black art into a readable ember-gold
             mass, and floor shadows WARM instead of grey. The cast is gentle
             enough that crimson petals stay crimson (the old 1.35x flat boost
             blew the maroon field into neon pink — not repeated here). */
          vec3 graded = mix(vec3(lumC), color, 0.66) * vec3(1.46, 0.97, 0.60);
          graded += vec3(0.16, 0.11, 0.055) * smoothstep(0.30, 0.0, lumC);
          vec3 settled = graded * 1.35;
          vec3 mixed = mix(gold, settled, ease);
          mixed += vec3(1.0, 0.72, 0.38) * uFlash * 0.7;
          vColor = mixed;
          vFade = (0.14 + 0.86 * ease) * (0.96 + 0.04 * sin(seed * 5.0 + uTime * 1.3));
          vSettled = ease;
        }`,
      fragmentShader: `
        varying vec3 vColor;
        varying float vFade;
        varying float vSettled;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          float fall = smoothstep(0.5, 0.08, d);
          /* settled points are opaque discs with a soft rim -> solid image;
             in-flight points are soft additive-feel glows */
          float a = mix(fall * vFade * 0.85, smoothstep(0.5, 0.22, d), vSettled);
          gl_FragColor = vec4(vColor, a);
        }`
    });
    const points = new T.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);

    /* Floating petals (operator direction: subtle drifting rose petals
       during the hold). Independent point cloud in the same world space:
       soft crimson ellipses tumbling slowly across the stage, fading in
       with the formation and out with the disintegration. */
    const PETALS = 160;
    const petalPos = new Float32Array(PETALS * 3);
    const petalSeed = new Float32Array(PETALS * 2);
    for (let i = 0; i < PETALS; i++) {
      petalPos[i * 3] = (Math.random() - 0.5) * 2.6;
      petalPos[i * 3 + 1] = (Math.random() - 0.5) * 2.2;
      petalPos[i * 3 + 2] = 0.5 + Math.random() * 0.4;
      petalSeed[i * 2] = Math.random() * Math.PI * 2;
      petalSeed[i * 2 + 1] = Math.random();
    }
    const petalGeo = new T.BufferGeometry();
    petalGeo.setAttribute('position', new T.BufferAttribute(petalPos, 3));
    petalGeo.setAttribute('aSeed', new T.BufferAttribute(petalSeed, 2));
    petalGeo.boundingSphere = new T.Sphere(new T.Vector3(), 4);
    const petalUniforms = {
      uTime: { value: 0 }, uForm: { value: 0 }, uPixelRatio: { value: dpr },
      uScale: { value: 3.2 }, uAspect: { value: 1 }
    };
    const petalMat = new T.ShaderMaterial({
      uniforms: petalUniforms, transparent: true, depthWrite: false,
      blending: T.NormalBlending,
      vertexShader: `
        attribute vec2 aSeed;
        uniform float uTime, uForm, uPixelRatio, uScale;
        varying float vA;
        varying vec3 vC;
        varying float vAng;
        void main() {
          float span = 2.7;
          float x = mod(position.x + uTime * (0.018 + aSeed.y * 0.02) + span, span) - span * 0.5;
          float y = position.y + sin(uTime * 0.25 + aSeed.x * 5.0) * 0.06
                    - uTime * 0.012 * (0.4 + aSeed.y);
          vec4 mv = modelViewMatrix * vec4(x, y, position.z, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((9.0 + aSeed.y * 11.0) * uPixelRatio * uScale, 1.0, 34.0);
          vAng = aSeed.x + uTime * (0.25 + aSeed.y * 0.35);
          vA = smoothstep(0.55, 0.95, uForm) * (0.45 + aSeed.y * 0.35); /* petals live only while formed */
          vC = mix(vec3(0.62, 0.10, 0.12), vec3(0.80, 0.16, 0.18), aSeed.y);
        }`,
      fragmentShader: `
        varying float vA;
        varying vec3 vC;
        varying float vAng;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float c = cos(vAng), s = sin(vAng);
          q = mat2(c, s, -s, c) * q;
          float d = length(vec2(q.x * 1.6, q.y * 3.0));
          float a = smoothstep(0.5, 0.12, d) * vA;
          gl_FragColor = vec4(vC, a);
        }`
    });
    const petals = new T.Points(petalGeo, petalMat);
    petals.frustumCulled = false;
    scene.add(petals);

    /* No underlay plane: the rectangle IS the problem. Dark mass comes from
       the luminance floor in the particle shader (sampled figure pixels only). */

    /* Lightning bolt: triangulated ribbon mesh (never a 1px line), top-right.
       Tapered width per segment + a soft additive halo copy behind it. */
    const boltPath = [
      [0.90, -0.06], [0.84, 0.16], [0.90, 0.22], [0.81, 0.40], [0.88, 0.46], [0.79, 0.62]
    ];
    const boltWidths = [0.030, 0.020, 0.026, 0.016, 0.020, 0.008];
    const boltVerts = [], boltIdx = [];
    boltPath.forEach(([bx, by], i) => {
      const cx = (bx - 0.5) * 2, cy = (0.5 - by) * 2, wHalf = boltWidths[i];
      boltVerts.push(cx - wHalf, cy, 0.4, cx + wHalf, cy, 0.4);
      if (i > 0) {
        const a = (i - 1) * 2, b = a + 1, c = a + 2, d = a + 3;
        boltIdx.push(a, b, c, b, d, c);
      }
    });
    const boltGeo = new T.BufferGeometry();
    boltGeo.setAttribute('position', new T.Float32BufferAttribute(boltVerts, 3));
    boltGeo.setIndex(boltIdx);
    const boltMat = new T.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
    const bolt = new T.Mesh(boltGeo, boltMat);
    bolt.frustumCulled = false;
    bolt.visible = false; /* ribbon read as a crude gray zigzag in captures — the particle flash alone carries the strike */
    scene.add(bolt);
    const haloMat = new T.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
    const halo = new T.Mesh(boltGeo, haloMat);
    halo.visible = false; /* paired with the bolt — see above */
    halo.scale.set(1.9, 1, 1);
    halo.position.z = 0.35;
    halo.frustumCulled = false;
    scene.add(halo);

    const srcAspect = sw / sh;
    const resize = () => {
      const r = host.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
      renderer.setSize(w, h, false);
      const a = w / h;
      uniforms.uAspect.value = a;
      uniforms.uPixelRatio.value = renderer.getPixelRatio() || dpr;
      /* Aspect-correct placement (v3 fix): points live in a square [-1,1]²
         ortho space, so displayed aspect = (sx/sy)·a. The old s=max(a/src,1)
         INVERTED that — at 16:9 the knight stretched 1.9× horizontally and
         looked smeared in a full browser while a near-square inbuilt pane
         accidentally landed correct. Now sx/sy = srcAspect/a exactly:
         undistorted at EVERY viewport. Landscape: height-fill (sy≈1,
         sx<1 at wide aspects, capped for narrow ones). Portrait: ~2×
         width crop, undistorted, centred low behind the stacked text. */
      const portrait = a < 0.9;
      const fitK = srcAspect / a;
      let sx, sy;
      if (portrait) { sx = 2.05; sy = sx / fitK; } /* big undistorted crop: knight mass fills the stage behind the scrim (a contain-fit portrait shrank it invisible under the .58-.95 scrim) */
      else { sy = 0.97; sx = Math.min(sy * fitK, 1.08); sy = sx / fitK; }
      camera.left = -1; camera.right = 1; camera.top = 1; camera.bottom = -1;
      points.scale.set(sx, sy, 1);
      points.position.x = portrait ? 0.34 : 0.375;
      points.position.y = portrait ? -0.04 : -0.02;
      bolt.scale.set(sx, sy, 1);
      bolt.position.x = points.position.x;
      bolt.position.y = points.position.y;
      halo.scale.set(sx * 1.9, sy, 1);
      halo.position.x = points.position.x;
      halo.position.y = points.position.y;
      petals.scale.set(sx, sy, 1);
      petals.position.x = points.position.x;
      petals.position.y = points.position.y;
      petalUniforms.uPixelRatio.value = uniforms.uPixelRatio.value;
      petalUniforms.uAspect.value = a;
      camera.updateProjectionMatrix();
      uniforms.uScale.value = Math.max(1, (h / 2) * 0.0022);
      petalUniforms.uScale.value = uniforms.uScale.value;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    /* Mouse interaction (operator direction): subtle dust repulsion around
       the cursor. Fine pointers only; touch keeps the pure timeline. */
    const finePointer = matchMedia('(pointer: fine)').matches;
    const mouseWorld = new T.Vector2(9, 9);
    const mouseTarget = new T.Vector2(9, 9);
    let mouseNdc = null;
    if (finePointer) {
      heroSec.addEventListener('pointermove', (e) => {
        const r = host.getBoundingClientRect();
        mouseNdc = {
          x: ((e.clientX - r.left) / r.width) * 2 - 1,
          y: 1 - ((e.clientY - r.top) / r.height) * 2
        };
      }, { passive: true });
      heroSec.addEventListener('pointerleave', () => { mouseNdc = null; mouseTarget.set(9, 9); });
      uniforms.uMouseAmt.value = 1;
    }

    /* Timeline (s): form 0-7 (in ground pose), hold, SLOW lift 9.5-14.5, settle, normal hold, disintegrate 15.5-21.5, hold 21.5-23 */
    const LOOP = 23;
    let raf = 0, running = false, startT = performance.now(), elapsed = 0;
    const easeIO = (x) => x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    const phaseAt = (t) => {
      if (t < 7) return easeIO(t / 7);
      if (t < 15.5) return 1;
      if (t < 21.5) return 1 - easeIO((t - 15.5) / 6);
      return 0;
    };
    const flashAt = (t) => {
      const hit = (c) => Math.exp(-Math.pow((t - c) / 0.16, 2));
      return Math.min(1, hit(11.4) * 0.75 + hit(11.65) * 0.45 + hit(18.2) * 0.25); /* gentler: the old peak washed whole frames milky in captures */
    };
    /* Rose lift (v4, per operator diagram + "move slow not fast"): the
       figure FORMS in the ground pose — forearm lowered ~95° from the
       elbow, hand in the flowers holding the picked rose (uPick=-1) —
       holds, then LIFTS SLOWLY (5s, ease in-out) on the elbow arc to the
       normal holding pose (0) with a small overshoot settle, breathes
       there, and lowers back as the dust dissolves so the loop reforms
       seamlessly. Lightning (11.4) lands mid-lift. */
    const pickAt = (t) => {
      if (t < 9.5) return -1;
      if (t < 14.5) return -1 + easeIO((t - 9.5) / 5);
      if (t < 15.5) return 0.07 * Math.sin(((t - 14.5) / 1) * Math.PI);
      if (t < 18) return 0.018 * Math.sin((t - 15.5) * 1.4);
      if (t < 21.5) {
        const from = 0.018 * Math.sin((18 - 15.5) * 1.4);
        return from + (-1 - from) * easeIO((t - 18) / 3.5);
      }
      return -1;
    };
    const frame = (now) => {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      const t = (window.__knightParticles && window.__knightParticles.hold != null)
        ? window.__knightParticles.hold
        : ((now - startT) / 1000 + elapsed) % LOOP;
      uniforms.uTime.value = now / 1000;
      uniforms.uForm.value = phaseAt(t);
      uniforms.uPick.value = pickAt(t);
      uniforms.uFlash.value = flashAt(t) * 0.8;
      boltMat.opacity = flashAt(t) * 0.9;
      haloMat.opacity = flashAt(t) * 0.28;
      if (mouseNdc) {
        mouseTarget.set(
          (mouseNdc.x - points.position.x) / points.scale.x,
          (mouseNdc.y - points.position.y) / points.scale.y);
      }
      mouseWorld.lerp(mouseTarget, 0.08);
      uniforms.uMouse.value.copy(mouseWorld);
      petalUniforms.uTime.value = now / 1000;
      petalUniforms.uForm.value = uniforms.uForm.value;
      renderer.render(scene, camera);
      /* debug/verification surface: current loop time, readable by capture rigs */
      if (window.__knightParticles) window.__knightParticles.t = +t.toFixed(2);
    };
    const start = () => {
      if (running || document.hidden) return;
      running = true;
      startT = performance.now();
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

    /* Reveal: static art is hidden pre-paint (CSS opacity 0) so there is no
       flash; paint the settled frame, show the canvas, hide the art for good,
       then run the loop from darkness so formation is the first motion seen. */
    uniforms.uForm.value = 1;
    renderer.compile(scene, camera);
    renderer.render(scene, camera);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (disposed) return;
      canvas.style.opacity = '1';
      host.classList.add('kp-live');
      sourceImg.style.opacity = '0';
      elapsed = 0;
      start();
    }));

    host._kpDispose = () => {
      disposed = true;
      stop();
      io.disconnect(); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      geo.dispose(); mat.dispose(); boltGeo.dispose(); boltMat.dispose(); haloMat.dispose();
      renderer.dispose(); renderer.forceContextLoss();
    };
    window.__knightParticles = {
      count: N, pool: cells.length, sw, sh, t: 0, hold: null,
      /* pin the loop at an exact phase second for frame-by-frame capture;
         release() resumes normal playback from the pinned time */
      seek: (T) => { window.__knightParticles.hold = T; },
      release: () => {
        const kp = window.__knightParticles;
        if (kp.hold != null) { elapsed = kp.hold; startT = performance.now(); kp.hold = null; }
      }
    };
  };
  boot();
})();
