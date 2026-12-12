
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

// DOM
const $ = (s) => document.querySelector(s);
const NAME = 'Dinesh M';
const container    = $('#scene-container');
const loadingEl    = $('#loading-screen');
const loadingFill  = $('#loading-fill');
const loadingText  = $('#loading-text');
const startScreen  = $('#start-screen');
const startName    = $('#start-name');
const enterBtn     = $('#enter-btn');
const fallback     = $('#fallback');
const fallbackClose= $('#fallback-close');
const hud          = $('#hud');
const promptEl     = $('#prompt');
const hudHint      = $('#hud-hint');
const inspectPanel = $('#inspect-panel');
const inspectName  = $('#inspect-name');
const inspectDesc  = $('#inspect-desc');
const inspectBack  = $('#inspect-back');
const minimapEl    = $('#minimap');
const os           = $('#os');
const osExit       = $('#os-exit');
const osClock      = $('#os-clock');
const pauseOverlay = $('#pause-overlay');
const pauseMsg     = $('#pause-msg');
const resumeBtn    = $('#resume-btn');
const pauseStandard= $('#pause-standard');
const crosshairEl  = $('#crosshair');
const touchUI      = $('#touch-ui');
const touchStick   = $('#touch-stick');
const touchKnob    = $('#touch-knob');
const touchInteract= $('#touch-interact');
const minimapPlayer= $('#minimap-player');
const touchPause   = $('#touch-pause');
const secretCounter= $('#secret-counter');
const secretHint   = $('#secret-hint');
const secretToast  = $('#secret-toast');
const secretToastText = $('#secret-toast-text');
const secretNoteEls= [...document.querySelectorAll('.secret-note')];
const optToggle    = $('#opt-toggle');
const optPanel     = $('#room-options');
const optSound     = $('#opt-sound');
const optQuality   = $('#opt-quality');
const optStuck     = $('#opt-stuck');

let state = 'loading';    // loading | start | walking | paused | os | fallback
let nearComputer = false;

// Renderer
const isCoarse = matchMedia('(pointer: coarse)').matches;
const lowPower = navigator.hardwareConcurrency <= 4 || isCoarse;

// Stable viewport size: phones report a fresh innerHeight whenever the URL bar
// shows/hides, which made the canvas jump and the room look stretched. Anchor
// to the largest size seen PER ORIENTATION (URL-bar show/hide is a height-only
// change within one orientation; rotation swaps both axes), and also listen to
// visualViewport for orientation and pinch-zoom changes.
function viewportSize() {
  const vv = window.visualViewport;
  const w = vv ? vv.width : innerWidth;
  const h = vv ? vv.height : innerHeight;
  return { w: Math.round(w), h: Math.round(h) };
}
let viewW = 0, viewH = 0;
function stableViewport() {
  const { w, h } = viewportSize();
  const landscape = w >= h;
  const sameOrientation = viewW > 0 && (viewW >= viewH) === landscape;
  if (!sameOrientation) { viewW = w; viewH = h; }        // rotation: re-anchor, never mix axes
  else { viewW = Math.max(viewW, w); viewH = Math.max(viewH, h); }   // same orientation: grow-only (URL bar)
  return { w: viewW, h: viewH };
}

// Horizontal FOV compensation: a fixed 64° vertical FOV collapses to ~33°
// horizontal on portrait phone screens, cropping and warping the room.
// Keep the horizontal FOV roughly constant instead; landscape is unchanged.
const BASE_FOV = 64;
function compensatedFov(aspect) {
  const hFov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) * (16 / 9));
  const vFov = 2 * Math.atan(Math.tan(hFov / 2) / Math.max(aspect, 0.2));
  return THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(vFov), BASE_FOV, 96);
}

const pixelRatioCap = isCoarse ? 1.5 : Math.min(devicePixelRatio, 2);   // retina phones stay crisp; adaptResolution still lowers it under load
const renderer = new THREE.WebGLRenderer({
  antialias: !lowPower,
  powerPreference: 'high-performance',
  stencil: false,
  depth: true
});
const _initSize = stableViewport();
renderer.setSize(_initSize.w, _initSize.h);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.4;
container.appendChild(renderer.domElement);

// Start at a safe ratio, then adapt to measured frame time.
let pixelRatio = Math.min(devicePixelRatio, pixelRatioCap);
renderer.setPixelRatio(pixelRatio);

let needsRender = true;
let lastInputAt = 0;
let bootAnimating = false;
let bootGeneration = 0;
let meshCount = 0;
function requestRender() { needsRender = true; lastInputAt = performance.now(); }
if (startName) startName.textContent = NAME;
// Fill NAME everywhere (never the folder name).
for (const id of ['start-name','lock-name','menu-name']) { const el = $('#' + id); if (el) el.textContent = NAME; }
const _initials = NAME.trim().split(/\s+/).map(s => s[0] || '').join('').slice(0, 2).toUpperCase() || 'YN';
{ const el = $('#lock-initials'); if (el) el.textContent = _initials; }

const perf = { frames: 0, elapsed: 0 };
let lastAdaptAt = 0;
let qualityOverride = null;   // null = auto (adaptive), 'low' | 'high' from options
function adaptResolution(dt) {
  if (qualityOverride) return;   // user pinned quality in options
  perf.frames++;
  perf.elapsed += dt;
  if (perf.elapsed < 1.5) return;
  const fps = perf.frames / perf.elapsed;
  perf.frames = 0; perf.elapsed = 0;
  // setPixelRatio reallocates the drawing buffer (visible hitch): change at most every 4 s.
  const now = performance.now();
  if (now - lastAdaptAt < 4000) return;
  if (fps < 50 && pixelRatio > 0.6) {
    pixelRatio = Math.max(0.6, pixelRatio - 0.25);
    renderer.setPixelRatio(pixelRatio);
    lastAdaptAt = now;
  } else if (fps > 58 && pixelRatio < Math.min(devicePixelRatio, pixelRatioCap)) {
    pixelRatio = Math.min(devicePixelRatio, pixelRatioCap, pixelRatio + 0.25);
    renderer.setPixelRatio(pixelRatio);
    lastAdaptAt = now;
  }
}

let perfFrames = 0;
let perfElapsed = 0;
function logPerf(dt) {
  if (!DEBUG) return;
  perfFrames++;
  perfElapsed += dt;
  if (perfElapsed < 2) return;
  const fps = perfFrames / perfElapsed;
  const info = renderer.info.render;
  console.log({
    fps: Math.round(fps * 10) / 10,
    calls: info.calls,
    triangles: info.triangles,
    pixelRatio: renderer.getPixelRatio(),
    canvas: renderer.domElement.width + 'x' + renderer.domElement.height
  });
  perfFrames = 0;
  perfElapsed = 0;
}

function logFeaturesOnce() {
  if (!DEBUG) return;
  let pointLights = 0;
  let spotLights = 0;
  let directionalLights = 0;
  scene.traverse((obj) => {
    if (obj.isPointLight) pointLights++;
    if (obj.isSpotLight) spotLights++;
    if (obj.isDirectionalLight) directionalLights++;
  });
  console.log({
    EffectComposer: false,
    UnrealBloomPass: false,
    pointLights,
    spotLights,
    directionalLights,
    shadowMapEnabled: renderer.shadowMap.enabled
  });
}

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0b0d12');

const _initAspect = _initSize.w / _initSize.h;
const camera = new THREE.PerspectiveCamera(compensatedFov(_initAspect), _initAspect, 0.05, 40);
const EYE = 1.62;
// Begin near the room entrance, facing the workstation.
camera.position.set(-0.72, EYE, -1.95);
camera.lookAt(1.15, 1.15, 2.47);

const controls = new PointerLockControls(camera, renderer.domElement);
const playerObject = controls.object;   // cache; do not call the deprecated getObject() per frame
scene.add(playerObject);

// Idle drift: while the start screen is up the room breathes instead of sitting
// as a frozen screenshot. Tiny numbers — a centimetre and a fraction of a degree.
const idleBasePos = camera.position.clone();
const idleBaseQuat = camera.quaternion.clone();
const idleQuat = new THREE.Quaternion();
const idleEuler = new THREE.Euler(0, 0, 0, 'YXZ');
let idleTime = 0;
let hasWalked = false;

// Live materials (the only things not baked)
// Powered-off workstation. Unlit because the scene has no real-time lights.
const screenMat = new THREE.MeshBasicMaterial({ color: '#060708' });
const pcGlassMat = new THREE.MeshBasicMaterial({
  color: '#0a0c0e',
  transparent: true,
  opacity: 0.76
});

let macScreen = null;
let pcGlass = null;
let bakedMesh = null;   // RoomBaked mesh, kept for inspect-mode raycasts

// Screen centre in Three.js coords (Blender MacScreen x~1.15, y~-2.47, z~1.12);
// fallback only, recomputed from the mesh Box3 after GLB load.
const computerPoint = new THREE.Vector3(1.15, 1.12, 2.47);
const DEBUG = false;

// Load the baked room
const ASSET_VERSION = '2026-12-10-sculta';   // bump after every bake so the CDN/browser fetch the new GLB
const loader = new GLTFLoader();
loader.load(
  'assets/room.glb?v=' + ASSET_VERSION,
  (gltf) => {
    const room = gltf.scene;

    room.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.frustumCulled = false;   // single big mesh; never cull it

      if (obj.name === 'RoomBaked') {
        bakedMesh = obj;
        // Blender exported the bake as an emission texture. Convert to unlit MeshBasicMaterial.
        const src = obj.material;
        const map = src.emissiveMap || src.map;
        if (map) {
          map.colorSpace = THREE.SRGBColorSpace;
          map.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
        }
        obj.material = new THREE.MeshBasicMaterial({ map });
        src.dispose();
      } else if (obj.name === 'MacScreen') {
        macScreen = obj;
        if (obj.material) obj.material.dispose();
        obj.material = screenMat;
      } else if (obj.name === 'PCGlass') {
        pcGlass = obj;
        if (obj.material) obj.material.dispose();
        obj.material = pcGlassMat;
      } else {
        // any other live object: make it unlit with its own colour so it never looks black
        const c = obj.material.color ? obj.material.color.clone() : new THREE.Color('#888');
        obj.material = new THREE.MeshBasicMaterial({ color: c });
      }
    });

    scene.add(room);
    initBlockers();   // set collision rects ONCE after GLB loads
    meshCount = 0;
    room.traverse((obj) => { if (obj.isMesh) meshCount++; });
    logFeaturesOnce();

    if (macScreen) {
      const box = new THREE.Box3().setFromObject(macScreen);
      box.getCenter(computerPoint);
    }

    finishLoading();
  },
  (xhr) => {
    if (xhr.total) {
      const pct = Math.round((xhr.loaded / xhr.total) * 100);
      loadingFill.style.width = pct + '%';
      loadingText.textContent = `Loading room · ${pct}%`;
    }
  },
  (err) => {
    console.error('Could not load assets/room.glb', err);
    loadingText.textContent = 'room.glb missing — showing standard version';
    setTimeout(showFallback, 1200);
  }
);

const loadStartedAt = performance.now();
function finishLoading() {
  const waitMs = Math.max(0, 400 - (performance.now() - loadStartedAt));   // loader never flashes under 400ms
  if (waitMs > 0) { setTimeout(finishLoading, waitMs); return; }
  renderer.render(scene, camera);          // warm up shaders before revealing
  if (DEBUG) console.log(JSON.stringify({ meshes: meshCount, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }));
  loadingEl.classList.add('loaded');
  startScreen.classList.remove('hidden');
  state = 'start';
  requestRender();
}

// Movement
const keys = { f: false, b: false, l: false, r: false };
const velocity = new THREE.Vector3();
const dir = new THREE.Vector3();                       // reused
const SPEED = 2.3;
const PLAYER_RADIUS = 0.22;
const bounds = { minX: -2.05, maxX: 2.05, minZ: -2.40, maxZ: 2.40 };

// cheap 2D X/Z rectangles; built ONCE after GLB loads, only major blockers; no tiny props
let blockers = [];
const beforePos = new THREE.Vector3();                 // reused
let movementMs = 0, collisionMs = 0, movementLogAt = 0;
let bobPhase = 0;

// Two-D collision rects mirroring the current Blender anchors (Three coords: X = Blender X,
// Z = -Blender Y). The exported GLB is one joined mesh, so per-object names do not exist at
// runtime; these are the measured furniture footprints, built once after load.
const BLOCKER_RECTS = [
  { name: 'bed',      minX: -2.33, maxX: -0.77, minZ:  0.50, maxZ: 2.56 },
  { name: 'desk',     minX:  0.45, maxX:  1.85, minZ:  1.88, maxZ: 2.53 },
  { name: 'shelf',    minX: -2.33, maxX: -2.00, minZ: -1.85, maxZ: -1.25 },
  { name: 'bedside',  minX: -0.66, maxX: -0.18, minZ:  2.08, maxZ: 2.48 },
  { name: 'plant',    minX:  1.84, maxX:  2.12, minZ:  2.07, maxZ: 2.34 },
  { name: 'chair',    minX:  0.67, maxX:  1.37, minZ:  1.17, maxZ: 1.87 }
];
function initBlockers() {
  blockers = BLOCKER_RECTS;
  if (DEBUG) console.log('collision blockers:', blockers.length);
  return blockers.length;
}

// collision against precomputed rects inflated by player radius; no allocations
function blocked(x, z, r = PLAYER_RADIUS) {
  return blockers.some((b) => x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r);
}

function updateMovement(dt) {
  const t0 = performance.now();
  // Snappier response: reaches full speed in ~0.08 s instead of gliding.
  velocity.x -= velocity.x * 12 * dt;
  velocity.z -= velocity.z * 12 * dt;
  dir.x = Number(keys.r) - Number(keys.l);
  dir.z = Number(keys.f) - Number(keys.b);
  dir.normalize();
  if (keys.f || keys.b) velocity.z -= dir.z * SPEED * 12 * dt;
  if (keys.l || keys.r) velocity.x -= dir.x * SPEED * 12 * dt;

  const p = playerObject.position;
  beforePos.copy(p);                                   // no allocation
  controls.moveRight(-velocity.x * dt);
  controls.moveForward(-velocity.z * dt);

  const nx = THREE.MathUtils.clamp(p.x, bounds.minX, bounds.maxX);
  const nz = THREE.MathUtils.clamp(p.z, bounds.minZ, bounds.maxZ);

  const tc = performance.now();
  if (!blocked(nx, nz)) { p.x = nx; p.z = nz; }        // free
  else if (!blocked(nx, beforePos.z)) { p.x = nx; p.z = beforePos.z; }   // try X-only slide
  else if (!blocked(beforePos.x, nz)) { p.x = beforePos.x; p.z = nz; }   // try Z-only slide
  else { p.x = beforePos.x; p.z = beforePos.z; }       // stay
  collisionMs = performance.now() - tc;

  p.y = EYE;                                           // don't recalc OS bounds while walking

  // Head bob + a touch of FOV stretch: the only things that make walking read
  // as walking when the room itself is a still lightmap. Amplitude stays tiny.
  const speed = Math.hypot(velocity.x, velocity.z);
  const moving = speed > 0.15;
  if (moving) {
    bobPhase += dt * (6.2 + speed * 1.8);
    p.y = EYE + Math.sin(bobPhase * 2) * Math.min(speed / SPEED, 1) * 0.017;
  } else {
    bobPhase = 0;
  }
  const targetFov = compensatedFov(camera.aspect) + Math.min(speed / SPEED, 1) * 2.2;
  if (Math.abs(targetFov - camera.fov) > 0.02) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();
  }

  movementMs = performance.now() - t0;
  logMovementPerf();
}

function logMovementPerf() {
  if (!DEBUG) return;
  const moving = keys.f || keys.b || keys.l || keys.r;
  const now = performance.now();
  if (!moving || now - movementLogAt < 2000) return;   // once per 2s, not per frame
  movementLogAt = now;
  const info = renderer.info.render;
  console.log({ moveMs: +movementMs.toFixed(3), collisionMs: +collisionMs.toFixed(3), calls: info.calls, triangles: info.triangles, blockers: blockers.length });
}

// Interaction
const look = new THREE.Vector3();
const toPc = new THREE.Vector3();
const flatTarget = new THREE.Vector3();

/* Inspect targets: the GLB is one baked mesh, so objects are named by
   measured zones (same anchors as the collision rects) matched against the
   crosshair raycast hit point. Order is priority — small hotspots first. */
const INSPECT_ZONES = [
  { id: 'lamp',     name: 'Desk lamp',       desc: 'The room’s key light, baked into the single lightmap — never a real-time light.', center: new THREE.Vector3(0.68, 1.28, 2.32), radius: 0.42, dist: 1.5 },
  { id: 'computer', name: 'Desk computer',   desc: 'Powered off in the scene. Stand at the desk and press E to sit down and boot FableOS.', center: new THREE.Vector3(1.15, 1.05, 2.40), radius: 0.62, dist: 1.6 },
  { id: 'chair',    name: 'Desk chair',      desc: 'Your seat for the FableOS session — E at the desk sits you here.', center: new THREE.Vector3(1.02, 0.78, 1.52), radius: 0.62, dist: 1.8 },
  { id: 'plant',    name: 'Plant',           desc: 'Sculta prop, merged into the one baked mesh like everything else in the room.', center: new THREE.Vector3(1.98, 0.95, 2.20), radius: 0.50, dist: 1.6 },
  { id: 'art',      name: 'Wall art',        desc: 'Part of the baked lightmap — the circle and shadow block are texture, not geometry tricks.', center: new THREE.Vector3(1.05, 1.78, 2.66), radius: 0.62, dist: 2.0 },
  { id: 'bedside',  name: 'Bedside table',   desc: 'One of the six collision zones; the drawn bedside lamp glows only in the bake.', center: new THREE.Vector3(-0.42, 0.62, 2.28), radius: 0.45, dist: 1.5 },
  { id: 'shelf',    name: 'Shelf',           desc: 'Books and boxes on the left wall — also where one of the three hidden notes lives.', center: new THREE.Vector3(-2.10, 1.25, -1.55), radius: 0.55, dist: 1.9 },
  { id: 'bed',      name: 'Bed',             desc: 'The big blocker on the left wall. The room is 4.8 × 5.4 m; you walk most of it.', center: new THREE.Vector3(-1.55, 0.85, 1.53), radius: 1.00, dist: 2.4 },
  { id: 'desk',     name: 'Work desk',       desc: 'Workstation anchor of the room: monitor, lamp and chair all staged around this footprint.', center: new THREE.Vector3(1.15, 0.85, 2.20), radius: 0.75, dist: 2.0 }
];
const _raycaster = new THREE.Raycaster();
_raycaster.far = 3.4;
const _center2D = new THREE.Vector2(0, 0);
let inspectTarget = null;
let promptMode = '';
let lastInspectRayAt = 0;

function detectInspectTarget() {
  if (!bakedMesh) return null;
  _raycaster.setFromCamera(_center2D, camera);
  const targets = [bakedMesh, macScreen, pcGlass].filter(Boolean);
  const hits = _raycaster.intersectObjects(targets, false);
  if (!hits.length) return null;
  const p = hits[0].point;
  for (const zone of INSPECT_ZONES) {
    if (p.distanceTo(zone.center) < zone.radius) return zone;
  }
  return null;
}

function updateInteraction() {
  const player = playerObject.position;

  flatTarget.set(
    computerPoint.x,
    player.y,
    computerPoint.z
  );

  const distance = player.distanceTo(flatTarget);

  camera.getWorldDirection(look);
  toPc.subVectors(computerPoint, player).normalize();

  const facingMonitor = look.dot(toPc) > 0.68;
  const inFrontOfDesk = player.z < computerPoint.z - 0.35;
  const closeEnough = distance < 1.55;

  const shouldShow = closeEnough && facingMonitor && inFrontOfDesk;
  nearComputer = shouldShow;

  /* Inspect detection: throttled crosshair raycast; the computer prompt (E)
     keeps priority when both apply. */
  if (!shouldShow && !cameraTween.active) {
    const now = performance.now();
    if (now - lastInspectRayAt > 90) {
      lastInspectRayAt = now;
      inspectTarget = detectInspectTarget();
    }
  } else if (shouldShow) {
    inspectTarget = null;
  }

  const mode = shouldShow ? 'computer' : (inspectTarget ? 'inspect' : '');
  if (mode !== promptMode) {
    promptMode = mode;
    if (mode === 'computer') promptEl.innerHTML = 'Press <span class="key">E</span> to use the computer';
    else if (mode === 'inspect') promptEl.innerHTML = 'Press <span class="key">F</span> to inspect · ' + inspectTarget.name;
    promptEl.classList.toggle('hidden', mode === '' || isCoarse);
    if (touchInteract) {
      touchInteract.textContent = mode === 'inspect' ? 'Inspect' : 'Use computer';
      touchInteract.classList.toggle('hidden', mode === '');
    }
    crosshairEl?.classList.toggle('active', mode !== '');
  }
}

/* --- Inspect mode: leave first-person, orbit one object, come back --- */
const inspectReturnPos = new THREE.Vector3();
const inspectReturnQuat = new THREE.Quaternion();
const orbit = { target: new THREE.Vector3(), az: 0, el: 0.25, dist: 2, min: 1, max: 3.2 };
const _orbitPos = new THREE.Vector3();
const _orbitMat = new THREE.Matrix4();
const _orbitQuat = new THREE.Quaternion();
const _upVec = new THREE.Vector3(0, 1, 0);

function orbitPos(out) {
  const t = orbit.target;
  out.set(
    t.x + orbit.dist * Math.cos(orbit.el) * Math.sin(orbit.az),
    t.y + orbit.dist * Math.sin(orbit.el),
    t.z + orbit.dist * Math.cos(orbit.el) * Math.cos(orbit.az)
  );
  out.x = THREE.MathUtils.clamp(out.x, -2.28, 2.28);
  out.y = THREE.MathUtils.clamp(out.y, 0.32, 2.38);
  out.z = THREE.MathUtils.clamp(out.z, -2.58, 2.58);
  return out;
}
function applyOrbitPose() {
  orbitPos(_orbitPos);
  playerObject.position.copy(_orbitPos);
  _orbitMat.lookAt(_orbitPos, orbit.target, _upVec);
  _orbitQuat.setFromRotationMatrix(_orbitMat);
  playerObject.quaternion.copy(_orbitQuat);
  requestRender();
}
function enterInspect() {
  if (state !== 'walking' || !inspectTarget) return;
  const zone = inspectTarget;
  inspectReturnPos.copy(playerObject.position);
  inspectReturnQuat.copy(playerObject.quaternion);
  Object.keys(keys).forEach((k) => (keys[k] = false));
  velocity.set(0, 0, 0);
  state = 'inspect';   // set before unlock() so the unlock handler cannot pause us
  if (controls.isLocked) controls.unlock();
  promptEl.classList.add('hidden');
  promptMode = '';
  crosshairEl?.classList.add('hidden');
  touchInteract?.classList.add('hidden');
  if (isCoarse) touchUI?.classList.add('hidden');
  minimapEl?.classList.add('hidden');
  orbit.target.copy(zone.center);
  orbit.dist = zone.dist;
  orbit.min = Math.max(0.9, zone.dist * 0.55);
  orbit.max = zone.dist + 1.3;
  const dx = playerObject.position.x - zone.center.x;
  const dz = playerObject.position.z - zone.center.z;
  orbit.az = Math.atan2(dx, dz);
  orbit.el = THREE.MathUtils.clamp(Math.atan2(playerObject.position.y - zone.center.y, Math.hypot(dx, dz) || 0.001), 0.06, 0.9);
  inspectName.textContent = zone.name;
  inspectDesc.textContent = zone.desc;
  inspectPanel.classList.remove('hidden');
  orbitPos(_orbitPos);
  _orbitMat.lookAt(_orbitPos, orbit.target, _upVec);
  _orbitQuat.setFromRotationMatrix(_orbitMat);
  tweenCamera(_orbitPos, _orbitQuat, 0.9, 'inspect-in', () => applyOrbitPose());
}
function exitInspect() {
  if (state !== 'inspect' || cameraTween.active) return;
  inspectPanel.classList.add('hidden');
  tweenCamera(inspectReturnPos, inspectReturnQuat, 0.9, 'inspect-out', () => {
    state = 'walking';
    crosshairEl?.classList.remove('hidden');
    minimapEl?.classList.remove('hidden');
    if (isCoarse) touchUI?.classList.remove('hidden');
    resumeCameraControl();
  });
}
inspectBack?.addEventListener('click', exitInspect);
{ /* orbit drag + zoom while inspecting (mouse and touch pointers alike) */
  const canvas = renderer.domElement;
  let orbitId = null, orbitX = 0, orbitY = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (state !== 'inspect' || cameraTween.active || orbitId !== null) return;
    orbitId = e.pointerId; orbitX = e.clientX; orbitY = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic ids in tests */ }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== orbitId || state !== 'inspect' || cameraTween.active) return;
    const dx = e.clientX - orbitX, dy = e.clientY - orbitY;
    orbitX = e.clientX; orbitY = e.clientY;
    orbit.az -= dx * 0.005;
    orbit.el = THREE.MathUtils.clamp(orbit.el + dy * 0.004, -0.12, 1.15);
    applyOrbitPose();
  });
  const orbitEnd = (e) => { if (e.pointerId === orbitId) orbitId = null; };
  canvas.addEventListener('pointerup', orbitEnd);
  canvas.addEventListener('pointercancel', orbitEnd);
  canvas.addEventListener('wheel', (e) => {
    if (state !== 'inspect' || cameraTween.active) return;
    orbit.dist = THREE.MathUtils.clamp(orbit.dist * (1 + e.deltaY * 0.001), orbit.min, orbit.max);
    applyOrbitPose();
    e.preventDefault();
  }, { passive: false });
}

// State
// Pointer lock without OS mouse acceleration (less look jitter); fall back if unsupported.
function lockPointer() {
  const el = renderer.domElement;
  try {
    const p = el.requestPointerLock({ unadjustedMovement: true });
    if (p && p.catch) p.catch(() => controls.lock());
  } catch { controls.lock(); }
}

// After leaving the computer: try to hand control back to the camera immediately.
// If the browser refuses (no user gesture after Esc), drag-look keeps the room
// walkable and the hint says so — no pause card, no ejection to the fallback.
function resumeCameraControl() {
  if (state !== 'walking') return;
  if (isCoarse) return;   // touch: nothing to re-lock; HUD + joystick are already live
  lockPointer();
  setTimeout(() => {
    if (state === 'walking' && !controls.isLocked) setHudHint(true);
  }, 400);
}

function setHudHint(dragMode) {
  if (!hudHint) return;
  hudHint.textContent = dragMode ? 'Drag to look · Esc pauses' : 'Esc pauses · then you can leave';
  if (dragMode) {   // the hint pill auto-fades after 7s; restart it so this stays readable
    hudHint.style.animation = 'none';
    void hudHint.offsetWidth;
    hudHint.style.animation = '';
  }
}

/* Drag-look fallback for fine pointers when pointer lock is refused (embeds,
   permissions): drag on the canvas rotates the camera, same YXZ math as the
   touch path. PointerLockControls re-derives its euler from the camera
   quaternion on every locked mousemove, so the two never fight. */
let dragLookId = null, dragLookX = 0, dragLookY = 0, dragMoved = false;
{
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (e) => {
    if (isCoarse || state !== 'walking' || controls.isLocked || dragLookId !== null) return;
    dragLookId = e.pointerId; dragLookX = e.clientX; dragLookY = e.clientY; dragMoved = false;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic ids in tests */ }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragLookId || state !== 'walking' || controls.isLocked) return;
    const dx = e.clientX - dragLookX, dy = e.clientY - dragLookY;
    dragLookX = e.clientX; dragLookY = e.clientY;
    if (Math.abs(dx) + Math.abs(dy) > 2) dragMoved = true;
    camera.rotation.order = 'YXZ';
    camera.rotation.y -= dx * 0.0032;
    camera.rotation.x -= dy * 0.0032;
    camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x, -1.45, 1.45);
    requestRender();
  });
  const dragEnd = (e) => { if (e.pointerId === dragLookId) dragLookId = null; };
  canvas.addEventListener('pointerup', dragEnd);
  canvas.addEventListener('pointercancel', dragEnd);
}

// The pause card is the one guaranteed exit from the room: pointer lock can
// swallow Esc, an embedded frame can refuse it, but this card always renders.
function showPause(message) {
  if (!pauseOverlay || state === 'fallback') return;
  state = 'paused';
  Object.keys(keys).forEach((k) => (keys[k] = false));   // never keep walking behind the card
  resetStick();
  if (ambOn && ambNodes) ambNodes.ctx.suspend();   // ambience pauses with the game
  hud.classList.add('hidden');
  startScreen.classList.add('hidden');
  if (message && pauseMsg) pauseMsg.textContent = message;
  pauseOverlay.classList.remove('hidden');
  if (resumeBtn) resumeBtn.focus({ preventScroll: true });
}
function hidePause() {
  pauseOverlay?.classList.add('hidden');
}

/* --- Secret notes: 3 DOM notes projected from fixed world spots.
   They brighten near screen-centre; press E (or tap Use computer) to collect.
   All note text is also reachable in the standard version (accessibility). --- */
const SECRETS = [
  { pos: new THREE.Vector3(1.65, 0.95, 2.08), found: false, text: 'Note 1 — The desk setup: one baked lightmap does all the lighting. Zero real-time lights, zero shadow maps.' },
  { pos: new THREE.Vector3(-1.55, 1.00, 2.45), found: false, text: 'Note 2 — The bed is the room\'s second workstation: late ideas get written here first.' },
  { pos: new THREE.Vector3(-2.05, 1.30, -1.55), found: false, text: 'Note 3 — FableOS is hand-written HTML/CSS. No framework, no brand marks — every pixel drawn for this room.' }
];
let secretsFound = 0;
let secretToastTimer = null;
const _secretV = new THREE.Vector3();
function showSecretToast(html) {
  if (!secretToast || !secretToastText) return;
  secretToastText.innerHTML = html;
  secretToast.classList.remove('hidden');
  if (secretToastTimer) clearTimeout(secretToastTimer);
  secretToastTimer = setTimeout(() => secretToast.classList.add('hidden'), 5200);
}
function collectSecret(i) {
  const s = SECRETS[i];
  if (!s || s.found) return;
  s.found = true;
  secretsFound += 1;
  secretNoteEls[i]?.classList.add('found');
  if (secretCounter) {
    secretCounter.textContent = 'Notes found · ' + secretsFound + '/3';
    secretCounter.classList.remove('hidden');
    secretHint?.classList.remove('hidden');
  }
  if (secretsFound >= 3) {
    showSecretToast('<b>All 3 notes found.</b> Code word: <b>WORKSHOP</b> — thanks for exploring. ' + s.text);
  } else {
    showSecretToast(s.text);
  }
  requestRender();
}
/* Called every frame while walking: project notes, light the nearest, collect on E handled by keydown */
function updateSecrets() {
  if (state !== 'walking') return;
  let nearest = -1, nearestD = Infinity;
  SECRETS.forEach((s, i) => {
    const el = secretNoteEls[i];
    if (!el || s.found) return;
    _secretV.copy(s.pos).project(camera);
    const behind = _secretV.z > 1;
    const x = (_secretV.x * 0.5 + 0.5) * viewW;
    const y = (-_secretV.y * 0.5 + 0.5) * viewH;
    el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
    el.style.opacity = behind ? '0' : '';
    const dx = _secretV.x, dy = _secretV.y;   // NDC distance from centre
    const d = Math.hypot(dx, dy);
    const lit = !behind && d < 0.45;
    el.classList.toggle('lit', lit);
    if (lit && d < nearestD) { nearestD = d; nearest = i; }
  });
  window.__secretNear = nearest;
}

/* --- Ambience: generated room tone + soft rain noise (WebAudio, off by default).
   Created only on user toggle; suspended when toggled off or paused. --- */
let ambCtx = null, ambNodes = null, ambOn = false;
function buildAmbience() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ctx = new AC();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  // room tone: lowpassed brown-ish noise hum
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; data[i] = last * 3.2; }
  const hum = ctx.createBufferSource(); hum.buffer = buf; hum.loop = true;
  const humFilter = ctx.createBiquadFilter(); humFilter.type = 'lowpass'; humFilter.frequency.value = 240;
  const humGain = ctx.createGain(); humGain.gain.value = 0.5;
  hum.connect(humFilter).connect(humGain).connect(master);
  // rain: filtered white noise, gentle
  const rbuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const rdata = rbuf.getChannelData(0);
  for (let i = 0; i < len; i++) rdata[i] = Math.random() * 2 - 1;
  const rain = ctx.createBufferSource(); rain.buffer = rbuf; rain.loop = true;
  const rainFilter = ctx.createBiquadFilter(); rainFilter.type = 'bandpass'; rainFilter.frequency.value = 1400; rainFilter.Q.value = 0.4;
  const rainGain = ctx.createGain(); rainGain.gain.value = 0.07;
  rain.connect(rainFilter).connect(rainGain).connect(master);
  // lamp hum: faint 120Hz sine
  const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = 120;
  const oscGain = ctx.createGain(); oscGain.gain.value = 0.012;
  osc.connect(oscGain).connect(master);
  hum.start(); rain.start(); osc.start();
  return { ctx, master };
}
function setAmbience(on) {
  ambOn = on;
  if (optSound) {
    optSound.setAttribute('aria-pressed', on ? 'true' : 'false');
    optSound.textContent = on ? 'Ambience · on' : 'Ambience · off';
  }
  if (!ambNodes) ambNodes = buildAmbience();
  if (!ambNodes) return;
  const { ctx, master } = ambNodes;
  if (ctx.state === 'suspended' && on) ctx.resume();
  master.gain.linearRampToValueAtTime(on ? 0.5 : 0, ctx.currentTime + 0.6);
  if (!on) setTimeout(() => { if (!ambOn && ctx.state === 'running') ctx.suspend(); }, 700);
}

function beginWalking() {
  startScreen.classList.add('hidden');
  hidePause();
  fallback.classList.add('hidden');
  hud.classList.remove('hidden');
  if (!hasWalked) {                     // hand the exact entry pose back to the visitor
    hasWalked = true;
    camera.position.copy(idleBasePos);
    camera.quaternion.copy(idleBaseQuat);
  }
  state = 'walking';
  if (isCoarse) { touchUI?.classList.remove('hidden'); return; }   // touch: no pointer lock, joystick + drag-look instead
  lockPointer();
  // Pointer lock refused (embedded frame, odd permission state): stay walking
  // on drag-look and say so in the hint instead of pausing/ejecting the visitor.
  setTimeout(() => {
    if (state === 'walking' && !controls.isLocked) setHudHint(true);
  }, 600);
}
const standingPosePos = new THREE.Vector3();
const standingPoseQuat = new THREE.Quaternion();
const cameraTween = {
  active: false,
  t: 0,
  duration: 1.4,
  kind: '',
  fromPos: new THREE.Vector3(),
  fromQuat: new THREE.Quaternion(),
  toPos: new THREE.Vector3(),
  toQuat: new THREE.Quaternion(),
  settle: false,
  onComplete: null
};

function tweenCamera(toPos, toQuat, duration, kind, onComplete, settle = false) {
  const object = playerObject;
  cameraTween.active = true;
  cameraTween.t = 0;
  cameraTween.duration = duration;
  cameraTween.kind = kind;
  cameraTween.fromPos.copy(object.position);
  cameraTween.fromQuat.copy(object.quaternion);
  cameraTween.toPos.copy(toPos);
  cameraTween.toQuat.copy(toQuat);
  cameraTween.settle = settle;
  cameraTween.onComplete = onComplete;
  requestRender();
}

function updateCameraTween(dt) {
  if (!cameraTween.active) return;
  const object = playerObject;
  cameraTween.t = Math.min(1, cameraTween.t + dt / cameraTween.duration);
  const eased = cameraTween.t * cameraTween.t * (3 - 2 * cameraTween.t);
  object.position.lerpVectors(cameraTween.fromPos, cameraTween.toPos, eased);
  object.quaternion.slerpQuaternions(cameraTween.fromQuat, cameraTween.toQuat, eased);
  // Position OS only after the camera settles (not during tween).
  if (cameraTween.settle && cameraTween.t >= 0.85) {
    const settleT = Math.min(1, (cameraTween.t - 0.85) / 0.15);
    object.position.y = THREE.MathUtils.lerp(cameraTween.toPos.y, cameraTween.toPos.y - 0.02, settleT);
  }
  requestRender();
  if (cameraTween.t >= 1) {
    cameraTween.active = false;
    const done = cameraTween.onComplete;
    cameraTween.onComplete = null;
    if (done) done();
  }
}

function sitDown() {
  const object = playerObject;
  object.position.y = EYE;              // drop any head-bob offset before capturing the pose
  standingPosePos.copy(object.position);
  standingPoseQuat.copy(object.quaternion);
  promptEl.classList.add('hidden');
  controls.unlock();
  hud.classList.add('hidden');
  state = 'sitting';

  const toPos = computerPoint.clone().add(new THREE.Vector3(0, -0.05, -0.92));
  const toQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().lookAt(toPos, computerPoint, object.up)
  );

  tweenCamera(toPos, toQuat, 1.4, 'sit', () => {
    powerOn();                 // position OS once the camera has settled
  }, true);
}

// FableOS simple rectangle (no perspective warp)
const DEBUG_OS = false;  // set true to draw a red outline around the calculated #os rectangle
let _osLogged = false;

function positionOSOnScreen() {
  if (!macScreen) return;
  camera.updateMatrixWorld(true);
  macScreen.updateMatrixWorld(true);
  const geometry = macScreen.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const size = new THREE.Vector3(); box.getSize(size);
  const depthAxis = size.x < size.y && size.x < size.z ? 'x' : (size.y < size.z ? 'y' : 'z');
  const front = depthAxis === 'x' ? box.max.x : (depthAxis === 'y' ? box.max.y : box.max.z);
  const localCorners = [
    new THREE.Vector3(depthAxis === 'x' ? front : box.min.x, depthAxis === 'y' ? front : box.min.y, depthAxis === 'z' ? front : box.min.z),
    new THREE.Vector3(depthAxis === 'x' ? front : box.max.x, depthAxis === 'y' ? front : box.min.y, depthAxis === 'z' ? front : box.min.z),
    new THREE.Vector3(depthAxis === 'x' ? front : box.min.x, depthAxis === 'y' ? front : box.max.y, depthAxis === 'z' ? front : box.max.z),
    new THREE.Vector3(depthAxis === 'x' ? front : box.max.x, depthAxis === 'y' ? front : box.max.y, depthAxis === 'z' ? front : box.max.z)
  ];
  const projected = localCorners.map((v) => v.clone().applyMatrix4(macScreen.matrixWorld).project(camera)).map((p) => ({ x: (p.x + 1) / 2 * viewW, y: (1 - p.y) / 2 * viewH }));
  const topEdge = projected.slice().sort((a, b) => a.y - b.y || a.x - b.x).slice(0, 2).sort((a, b) => a.x - b.x);
  const bottomEdge = projected.slice().sort((a, b) => b.y - a.y || a.x - b.x).slice(0, 2).sort((a, b) => a.x - b.x);
  const TL = topEdge[0], TR = topEdge[1], BL = bottomEdge[0], BR = bottomEdge[1];
  const usableW = Math.min(TR.x - TL.x, BR.x - BL.x);
  const usableH = Math.min(BL.y - TL.y, BR.y - TR.y);
  const cx = (TL.x + TR.x + BL.x + BR.x) / 4, cy = (TL.y + TR.y + BL.y + BR.y) / 4;
  let minX = cx - usableW / 2, maxX = cx + usableW / 2;
  let minY = cy - usableH / 2, maxY = cy + usableH / 2;
  const insetX = (maxX - minX) * 0.01, insetY = (maxY - minY) * 0.01;
  minX += insetX; maxX -= insetX; minY += insetY; maxY -= insetY;
  const screenBounds = { left: minX, top: minY, right: maxX, bottom: maxY, width: maxX - minX, height: maxY - minY, quad: { TL, TR, BL, BR } };

  os.style.position = 'fixed';
  os.style.left = minX + 'px';
  os.style.top = minY + 'px';
  os.style.width = (maxX - minX) + 'px';
  os.style.height = (maxY - minY) + 'px';
  os.style.setProperty('--u', Math.max(0.9, Math.min(1.4, (maxX - minX) / 1000)).toFixed(3));
  os.style.transform = 'none';
  os.style.transformOrigin = '0 0';
  os.style.overflow = 'hidden';
  os.style.borderRadius = '3px';

  if (DEBUG_OS) { os.style.outline = '2px solid #ff3b3b'; } else { os.style.outline = ''; }

  if (DEBUG_OS && !_osLogged) {
    _osLogged = true;
    const r = os.getBoundingClientRect();
    const osBounds = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    console.info({ screenBounds, osBounds });
  }
}

// Boot timers (cleared on new session / shutdown; no duplicate timers)
let bootTimers = [];
function _clearBootTimers() { bootTimers.forEach(clearTimeout); bootTimers = []; }
function _scheduleBoot(fn, ms, gen) { const id = setTimeout(() => { if (gen === bootGeneration) fn(); }, ms); bootTimers.push(id); }

function powerOn() {
  if (bootAnimating || state === 'os') return;   // pressing E repeatedly must not duplicate boot
  state = 'os';
  bootAnimating = true;
  ++bootGeneration;
  _clearBootTimers();
  os.style.opacity = '1';
  os.classList.remove('leaving');
  os.classList.remove('hidden');
  positionOSOnScreen();
  requestRender();
  bootOS();                                       // called once the camera has settled
}

function bootOS() {
  const gen = bootGeneration;                     // a new session starts; clear old timers
  _clearBootTimers();
  const boot = $('#fable-boot');
  const lock = $('#fable-lock');
  const desktop = $('#fable-desktop');
  const shutdown = $('#fable-shutdown');
  const powerLed = $('#power-led');
  shutdown.classList.add('hidden');
  lock.classList.add('hidden');
  desktop.classList.add('hidden');
  boot.classList.add('hidden'); boot.classList.remove('show-firmware', 'show-monogram');
  if (powerLed) powerLed.classList.remove('off');
  tickClock();

  // screen black 300ms; firmware 900ms; F + 5-dot loader 900ms; then lock
  _scheduleBoot(() => { boot.classList.remove('hidden'); boot.classList.add('show-firmware'); }, 300, gen);
  _scheduleBoot(() => { boot.classList.remove('show-firmware'); boot.classList.add('show-monogram'); }, 1200, gen);
  _scheduleBoot(() => {
    boot.classList.add('hidden'); boot.classList.remove('show-firmware', 'show-monogram');
    lock.classList.remove('hidden');
    bootAnimating = false; tickClock(); requestRender();
  }, 2100, gen);
}

function signIn() {   // lock-screen button: clicking enters the desktop
  const lock = $('#fable-lock');
  const desktop = $('#fable-desktop');
  lock.classList.add('hidden');
  desktop.classList.remove('hidden');
  bootAnimating = false;
  closeApp();
  $('#menu-button')?.focus();
  requestRender();
}

// Shutdown timers (cleared on shutdown)
let shutdownTimers = [];
function _clearShutdownTimers() { shutdownTimers.forEach(clearTimeout); shutdownTimers = []; }

function standUp() {
  state = 'standing';
  os.classList.remove('leaving');
  requestRender();
  tweenCamera(standingPosePos, standingPoseQuat, 1.2, 'stand', () => {
    os.classList.add('hidden');
    os.classList.remove('leaving', 'blackout');
    os.style.background = '';
    $('#fable-shutdown')?.classList.add('hidden');
    $('#fable-shutdown')?.classList.remove('blackout');
    hud.classList.remove('hidden');
    state = 'walking';
    resumeCameraControl();
    requestRender();
  });
}

function closeOS() {
  if (state === 'standing' || shutdownTimers.length) return;   // already shutting down
  if (cameraTween.active && cameraTween.kind === 'sit') { cameraTween.active = false; cameraTween.onComplete = null; }
  ++bootGeneration;                     // clear all old timers on shutdown
  _clearBootTimers();
  _clearShutdownTimers();
  bootAnimating = false;
  closeApp();                           // 1. close current app panel
  $('#fable-menu')?.classList.add('hidden');

  const shutdown = $('#fable-shutdown');
  const powerLed = $('#power-led');
  $('#fable-boot').classList.add('hidden');
  $('#fable-lock').classList.add('hidden');
  $('#fable-desktop').classList.add('hidden');
  shutdown.classList.remove('hidden', 'blackout');
  os.classList.remove('leaving');
  os.style.background = '#000';
  requestRender();

  // 2. "Shutting down" 900ms; 3. fade monitor to black 300ms + CSS power off; 4. wait 250ms; 5. THEN move camera
  shutdownTimers.push(setTimeout(() => { shutdown.classList.add('blackout'); os.classList.add('blackout'); }, 900));
  shutdownTimers.push(setTimeout(() => { powerLed?.classList.add('off'); os.classList.add('hidden'); requestRender(); }, 1200));
  // ^ fade is complete: hide the fixed overlay rectangle NOW so the camera move
  //   shows the real (black, powered-off) monitor in perspective, not a floating rect.
  shutdownTimers.push(setTimeout(() => { _clearShutdownTimers(); standUp(); }, 1450));   // camera not moved before black
}

function openOS() { if (state !== 'walking') return; sitDown(); }   // pressing E repeatedly must not duplicate
function showFallback() {
  if (controls.isLocked) controls.unlock();
  _clearShutdownTimers();
  state = 'fallback';
  hidePause();
  loadingEl.classList.add('loaded');
  startScreen.classList.add('hidden');
  hud.classList.add('hidden');
  os.classList.add('hidden');
  fallback.classList.remove('hidden');
}

controls.addEventListener('unlock', () => {
  Object.keys(keys).forEach((k) => (keys[k] = false));
  if (state === 'walking') {
    showPause();
  }
});
controls.addEventListener('lock', () => {
  setHudHint(false);                   // locked again: hint returns to the Esc wording
  if (state === 'paused') {
    state = 'walking';
    hidePause();
    startScreen.classList.add('hidden');
    hud.classList.remove('hidden');
  }
});

enterBtn.addEventListener('click', () => beginWalking());
resumeBtn?.addEventListener('click', () => beginWalking());
pauseStandard?.addEventListener('click', showFallback);
// next click restores pointer lock after shutdown (mouse only; touch uses the joystick)
renderer.domElement.addEventListener('click', () => {
  if (dragMoved) { dragMoved = false; return; }   // that click ended a drag-look, not a tap
  if (state === 'walking' && !controls.isLocked && !isCoarse) lockPointer();
});
osExit.addEventListener('click', closeOS);
$('#lock-signin')?.addEventListener('click', signIn);
fallbackClose.addEventListener('click', () => {
  fallback.classList.add('hidden');
  startScreen.classList.remove('hidden');
  state = 'start';
});

document.addEventListener('keydown', (e) => {
  if (state === 'start' && e.code === 'Enter') {
    e.preventDefault();
    enterBtn.click();
    return;
  }
  if (state === 'walking') {
    if (e.code === 'Escape' && !controls.isLocked && !isCoarse) { showPause(); return; }   // drag-look mode: no browser lock to exit for us
    if (e.code === 'KeyF' && inspectTarget && !nearComputer) { enterInspect(); return; }
    if (e.code === 'KeyW' || e.code === 'ArrowUp')    keys.f = true;
    if (e.code === 'KeyS' || e.code === 'ArrowDown')  keys.b = true;
    if (e.code === 'KeyA' || e.code === 'ArrowLeft')  keys.l = true;
    if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.r = true;
    if (e.code === 'KeyE') {
      if (window.__secretNear >= 0 && window.__secretNear !== undefined) collectSecret(window.__secretNear);
      else if (nearComputer) openOS();
    }
  } else if (state === 'inspect' && (e.code === 'Escape' || e.code === 'KeyF')) {
    exitInspect();
  } else if ((state === 'os' || state === 'sitting') && e.code === 'Escape') {
    /* Layered dismissal: menu first, then the open app, then stand up. */
    const menu = $('#fable-menu');
    if (menu && !menu.classList.contains('hidden')) { closeMenu(); return; }
    if (appPanel && appPanel.classList.contains('open')) { closeApp(); return; }
    closeOS();
  }
});
document.addEventListener('keyup', (e) => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp')    keys.f = false;
  if (e.code === 'KeyS' || e.code === 'ArrowDown')  keys.b = false;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft')  keys.l = false;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.r = false;
});

// Single app panel (only ONE app visible at a time; never draggable)
const APPS = {
  about:    { title: 'About',    body: '<h2>About</h2><p>CS graduate (2026) in Chennai. I build useful web tools, interactive systems and browser-based 3D — including this room: one baked lightmap, an original desktop, and no real-time lights.</p>' },
  projects: { title: 'Projects', body: '<article class="project"><h3><a target="_blank" rel="noopener noreferrer" href="https://github.com/dinsesh-builds/splitguard">SplitGuard</a></h3><p>Catches duplicate rows that leak between train and test splits, before they inflate a model score. Python.</p></article><article class="project"><h3><a target="_blank" rel="noopener noreferrer" href="https://github.com/dinsesh-builds/exam-reminder-ai">Exam Reminder AI</a></h3><p>Turns notes and PDFs into exam questions and a revision schedule you will actually follow.</p></article><article class="project"><h3><a target="_blank" rel="noopener noreferrer" href="https://github.com/dinsesh-builds/RegainPlus">RegainPlus</a></h3><p>Offline-first focus and life-tracking app for Android and iOS, with nothing leaving the device.</p></article><article class="project"><h3><a target="_blank" rel="noopener noreferrer" href="https://github.com/dinsesh-builds/asl-sign-language">ASL Sign Language Recognition</a></h3><p>Reads A–Z and 0–9 fingerspelling from a webcam in real time, in Python or in the browser.</p></article>' },
  now:      { title: 'Now',      body: '<p>Open to remote internships and hackathons. Building interactive browser 3D and useful local-first tools.</p>' },
  contact:  { title: 'Contact',  body: '<p><a href="mailto:csdinesh1062006@gmail.com">csdinesh1062006@gmail.com</a></p><p><a target="_blank" rel="noopener noreferrer" href="https://github.com/dinsesh-builds">GitHub</a> · <a target="_blank" rel="noopener noreferrer" href="https://www.linkedin.com/in/dinesh-m-cs/">LinkedIn</a></p>' },
  notes:    { title: 'Notes',    body: '<p>This room is one Blender bake: walls and the lamp pool are a single lightmap, so the page runs with no real-time lights and no shadow maps. The screen you are reading is a live unlit mesh.</p><p>FableOS is hand-written HTML and CSS — no framework. The clock and the calendar read your real date. Esc closes the open menu or app first; pressing it again stands you up.</p>' }
};
const appPanel = $('#app-panel');

const APP_ICONS = {
  about: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  projects: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="3" y="3" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  now: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 3l2.6 5.3 5.4.8-3.9 3.8.9 5.4-4.9-2.6-4.9 2.6.9-5.4-3.9-3.8 5.4-.8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  contact: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 7l9 6 9-6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  notes: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 3.5h8l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M14 3.5V8h4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9 12h6M9 15.5h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
};
let appCloseTimer = null;
function openApp(name) {
  const app = APPS[name];
  if (!app || !appPanel) return;
  // opening another app replaces the current panel; only one app panel visible
  if (appCloseTimer) { clearTimeout(appCloseTimer); appCloseTimer = null; }
  appPanel.classList.remove('closing');
  appPanel.dataset.app = name;
  appPanel.querySelector('.app-title').innerHTML = (APP_ICONS[name] || '') + '<span></span>';
  appPanel.querySelector('.app-title span').textContent = app.title;
  const closeBtn = appPanel.querySelector('.app-close');
  if (closeBtn) closeBtn.setAttribute('aria-label', 'Close ' + app.title);
  appPanel.querySelector('.app-body').innerHTML = app.body;
  appPanel.classList.add('open');
  updateDock(name);
  requestRender();
}
// single panel only; close animates out over 140ms, then hides
function closeApp() {
  if (!appPanel) return;
  if (appCloseTimer) { clearTimeout(appCloseTimer); appCloseTimer = null; }
  if (appPanel.classList.contains('open')) {
    appPanel.classList.add('closing');
    appCloseTimer = setTimeout(() => {
      appPanel.classList.remove('open', 'closing');
      appCloseTimer = null;
    }, 140);
  }
  appPanel.dataset.app = '';
  updateDock('');
  requestRender();
}

function updateDock(activeName) {
  document.querySelectorAll('.pinned[data-open]').forEach((btn) => btn.classList.toggle('active', btn.dataset.open === activeName));
}

document.querySelectorAll('.desktop-icon[data-open]').forEach((b) => b.addEventListener('click', () => openApp(b.dataset.open)));
function closeMenu() {
  $('#fable-menu')?.classList.add('hidden');
  $('#menu-button')?.setAttribute('aria-expanded', 'false');
}
document.querySelectorAll('.pinned[data-open], #menu-apps button[data-open]').forEach((b) =>
  b.addEventListener('click', () => { openApp(b.dataset.open); closeMenu(); }));
$('#app-close')?.addEventListener('click', closeApp);
$('#menu-button')?.addEventListener('click', () => {
  const menu = $('#fable-menu');
  if (!menu) return;
  const wasHidden = menu.classList.contains('hidden');
  menu.classList.toggle('hidden');
  $('#menu-button')?.setAttribute('aria-expanded', String(wasHidden));
  // Reopening starts from a clean list, never yesterday's filter.
  if (wasHidden && menuSearch) {
    menuSearch.value = '';
    document.querySelectorAll('#menu-apps button[data-open]').forEach((b) => b.classList.remove('hidden'));
    menuSearch.focus();
  }
});
$('#menu-shutdown')?.addEventListener('click', closeOS);

// Search field: filter the app list as you type, never submit.
const menuSearch = $('#menu-search');
menuSearch?.addEventListener('input', () => {
  const q = menuSearch.value.trim().toLowerCase();
  document.querySelectorAll('#menu-apps button[data-open]').forEach((b) => {
    b.classList.toggle('hidden', q !== '' && !b.textContent.toLowerCase().includes(q));
  });
});
// Clicking the desktop behind the menu closes it.
$('.desktop')?.addEventListener('click', () => closeMenu());
function tickClock() {
  const now = new Date();
  const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  osClock.textContent = time;
  // Update lock + desktop clocks too; no 3D render needed for clock text.
  const lockClock = $('#lock-clock'); if (lockClock) lockClock.textContent = time;
  const lockDate = $('#lock-date'); if (lockDate) lockDate.textContent = now.toLocaleDateString([], { weekday:'long', month:'long', day:'numeric' });
  const shortDate = $('#lock-date-short'); if (shortDate) shortDate.textContent = now.toLocaleDateString([], { month:'short', day:'numeric' });
  const deskClock = $('#desktop-clock'); if (deskClock) deskClock.textContent = time;
  const deskDate = $('#desktop-date'); if (deskDate) deskDate.textContent = now.toLocaleDateString([], { weekday:'long', month:'long', day:'numeric' });
  // A session left open past midnight must not keep yesterday's calendar.
  const dayKey = now.toDateString();
  if (dayKey !== lastDayKey) { lastDayKey = dayKey; buildCalendar(); }
}
let lastDayKey = '';

// Real current-month calendar for the desktop widget (built once per load).
function buildCalendar() {
  const grid = $('#mini-cal'); if (!grid) return;
  const label = $('#cal-label');
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  if (label) label.textContent = now.toLocaleDateString([], { month: 'long', year: 'numeric' });
  const firstDay = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  let html = '';
  for (const d of ['S', 'M', 'T', 'W', 'T', 'F', 'S']) html += '<span class="dow">' + d + '</span>';
  for (let i = 0; i < firstDay; i++) html += '<span></span>';
  for (let d = 1; d <= daysInMonth; d++) html += '<span' + (d === now.getDate() ? ' class="today"' : '') + '>' + d + '</span>';
  grid.innerHTML = html;
}
// Fire just past each minute boundary so the clock never shows a stale minute.
function scheduleClock() {
  const now = new Date();
  const wait = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 60;
  setTimeout(() => { tickClock(); scheduleClock(); }, wait);
}
scheduleClock();
tickClock();

/* Room options: ambience toggle, quality pin, stuck-reset to entry pose */
optToggle?.addEventListener('click', () => {
  const opening = optPanel.classList.contains('hidden');
  optPanel.classList.toggle('hidden', !opening);
  optToggle.setAttribute('aria-expanded', opening ? 'true' : 'false');
});
optSound?.addEventListener('click', () => setAmbience(!ambOn));
optQuality?.addEventListener('click', () => {
  if (qualityOverride === 'high') {
    qualityOverride = 'low';
    pixelRatio = 0.75;
    optQuality.textContent = 'Quality · low';
  } else {
    qualityOverride = 'high';
    pixelRatio = Math.min(devicePixelRatio, pixelRatioCap);
    optQuality.textContent = 'Quality · high';
  }
  renderer.setPixelRatio(pixelRatio);
  requestRender();
});
optStuck?.addEventListener('click', () => {
  if (state !== 'walking') return;
  playerObject.position.copy(idleBasePos);
  playerObject.quaternion.copy(idleBaseQuat);
  velocity.set(0, 0, 0);
  Object.keys(keys).forEach((k) => (keys[k] = false));
  resetStick();
  requestRender();
});

/* Touch controls — coarse pointers only.
   Joystick (left): drives the same keys object as WASD, so collision/camera
   code is untouched. Drag-look (canvas): rotates the camera by hand.
   Buttons: Interact (when near the computer) and Pause. */
const stickState = { id: null, cx: 0, cy: 0 };
function resetStick() {
  stickState.id = null;
  if (touchKnob) touchKnob.style.transform = '';
}
function stickApply(dx, dy) {
  const dead = 0.22, max = 40;
  keys.f = dy < -dead * max;
  keys.b = dy > dead * max;
  keys.l = dx < -dead * max;
  keys.r = dx > dead * max;
  if (touchKnob) touchKnob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
}
if (isCoarse && touchStick) {
  touchStick.addEventListener('pointerdown', (e) => {
    if (state !== 'walking' || stickState.id !== null) return;
    stickState.id = e.pointerId;
    const r = touchStick.getBoundingClientRect();
    stickState.cx = r.left + r.width / 2;
    stickState.cy = r.top + r.height / 2;
    touchStick.setPointerCapture(e.pointerId);
    e.preventDefault();
  }, { passive: false });
  touchStick.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickState.id) return;
    let dx = e.clientX - stickState.cx;
    let dy = e.clientY - stickState.cy;
    const len = Math.hypot(dx, dy);
    const max = 40;
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    stickApply(Math.round(dx), Math.round(dy));
    requestRender();
    e.preventDefault();
  }, { passive: false });
  const stickEnd = (e) => {
    if (e.pointerId !== stickState.id) return;
    resetStick();
    Object.keys(keys).forEach((k) => (keys[k] = false));
  };
  touchStick.addEventListener('pointerup', stickEnd);
  touchStick.addEventListener('pointercancel', stickEnd);
}
if (isCoarse) {
  /* drag-look on the canvas: right-thumb drag rotates the camera */
  let lookId = null, lookX = 0, lookY = 0;
  const canvas = renderer.domElement;
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    if (state !== 'walking' || lookId !== null) return;
    lookId = e.pointerId; lookX = e.clientX; lookY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookId || state !== 'walking') return;
    const dx = e.clientX - lookX, dy = e.clientY - lookY;
    lookX = e.clientX; lookY = e.clientY;
    camera.rotation.order = 'YXZ';
    camera.rotation.y -= dx * 0.0042;
    camera.rotation.x -= dy * 0.0042;
    camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x, -1.45, 1.45);
    requestRender();
  });
  const lookEnd = (e) => { if (e.pointerId === lookId) lookId = null; };
  canvas.addEventListener('pointerup', lookEnd);
  canvas.addEventListener('pointercancel', lookEnd);
  touchInteract?.addEventListener('click', () => {
    if (state !== 'walking') return;
    if (nearComputer) openOS();
    else if (inspectTarget) enterInspect();
  });
  touchPause?.addEventListener('click', () => { if (state === 'walking') showPause('Paused. Resume when ready, or head back to the page.'); });
}

// Touch devices walk in 3D now (joystick + drag-look below); the standard
// version remains available from the pause card.
if (isCoarse) enterBtn.textContent = 'Enter Room';

// Resize — use the stable (max-seen) viewport so phone URL-bar show/hide does
// not jump the canvas; recompute aspect + compensated FOV from that size.
function onResize() {
  const { w, h } = stableViewport();
  camera.aspect = w / h;
  camera.fov = compensatedFov(camera.aspect);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  renderer.setPixelRatio(pixelRatio);
  if (state === 'os' || state === 'sitting' || state === 'standing') positionOSOnScreen();
  requestRender();
}
addEventListener('resize', onResize);
if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

for (const eventName of ['keyup', 'mousedown', 'mouseup', 'mousemove', 'wheel']) {   // keydown handled above; no duplicate listeners
  // Only a locked (walking) camera needs a frame for mouse movement. A pointer
  // drifting across an idle screen must not keep the GPU awake.
  document.addEventListener(eventName, () => {
    if (eventName !== 'mousemove' || state === 'walking') requestRender();
  }, { passive: true });
}
// Alt-tab can swallow keyup: never keep walking on a blur.
addEventListener('blur', () => { Object.keys(keys).forEach((k) => (keys[k] = false)); });

// Loop
const clock = new THREE.Clock();
const FIXED_DT = 1 / 120;          // fixed movement step: same speed at any frame rate
let moveAccumulator = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  updateCameraTween(dt);

  if (state === 'start' && !hasWalked) {
    idleTime = Math.min(idleTime + dt, 30);          // park after 30 s, no endless rendering
    if (idleTime < 30) {
      idleEuler.set(Math.sin(idleTime * 0.7) * 0.004, Math.sin(idleTime * 0.43) * 0.009, 0);
      camera.quaternion.copy(idleBaseQuat).multiply(idleQuat.setFromEuler(idleEuler));
      camera.position.copy(idleBasePos);
      camera.position.y += Math.sin(idleTime * 0.61) * 0.006;
      needsRender = true;
    }
  }

  if (state === 'walking') {
    moveAccumulator = Math.min(moveAccumulator + dt, 0.1);
    while (moveAccumulator >= FIXED_DT) { updateMovement(FIXED_DT); moveAccumulator -= FIXED_DT; }
    updateInteraction();
    updateSecrets();
    /* minimap: world XZ (+X right, +Z down) -> plan coords, heading wedge from camera dir */
    if (minimapPlayer) {
      const p = playerObject.position;
      const mx = 6 + ((p.x + 2.40) / 4.80) * 108;
      const mz = 6 + ((p.z + 2.70) / 5.40) * 80;   // full shell Z span (front wall -2.70 .. back wall +2.70)
      camera.getWorldDirection(look);
      const ang = Math.atan2(look.x, -look.z) * 180 / Math.PI;
      minimapPlayer.setAttribute('transform', 'translate(' + mx.toFixed(1) + ' ' + mz.toFixed(1) + ') rotate(' + ang.toFixed(1) + ')');
    }
    // Movement changes the view every frame: keep rendering while keys are held
    // (or while velocity is still damping out), otherwise the camera appears to stutter.
    if (keys.f || keys.b || keys.l || keys.r || velocity.lengthSq() > 0.0001) needsRender = true;
  }

  const renderWhileTransitioning = cameraTween.active || bootAnimating || performance.now() - lastInputAt < 150;
  if (!needsRender && !renderWhileTransitioning) return;

  adaptResolution(dt);
  logPerf(dt);
  renderer.render(scene, camera);
  needsRender = false;
});
