/* SWITCHYARD — renderer3d/world3d.js : Unified Phase 2-4 Real-Time 3D WorldRenderer3D
   adapter for live Switchyard (#screen-game) and shared REFIT 3D Build Mode.
   Registers `window.WorldRenderer3D` synchronously on module evaluation and
   dispatches 'switchyard:world3d-ready'. WebGL starts on mount only. */

import * as THREE from '../vendor/three/three.module.min.js';
import {
  EffectComposer,
  RenderPass,
  UnrealBloomPass,
  OutputPass,
} from '../vendor/three/postprocessing.js';
import { createMaterialLibrary } from './textures.js';
import {
  createStationMesh,
  createSpaceBackdrop,
  updateStationDepth,
  tileToWorld,
  worldToTile,
} from './station-mesh.js';
import { createProp3D, PROP_LABELS } from './props-3d.js';
import { createCadet3D } from './cadet-3d.js';
import { createOrchestrationLayer } from './orchestration-3d.js';
import { createBuildOverlay3D } from './build-overlay-3d.js';
import { backdropState, createSkySurface } from './backdrop-3d.js';
import { createTerrain3D, normalizeTerrainTheme } from './terrain-3d.js';
import { createGLBRegistry } from './glb-loader.js';
import { createViewportControls } from './viewport-controls.js';
import { createFoundry, operatorForLane } from './foundry-3d.js';
import { createOverlays3D } from './overlays-3d.js';

const DIR_TO_YAW = {
  south: 0,
  east: Math.PI * 0.5,
  north: Math.PI,
  west: -Math.PI * 0.5,
};

const MIN_PHI = 0.25;
const MAX_PHI = 1.28;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Fit the *projected* corners. A symmetric radius around the footprint leaves
// too much space behind the hall, especially at the low diorama angle. Each
// corner requires D >= z + (x - shift) / tan(right) and likewise on the left.
// Pair the most demanding corners to solve for distance and lateral offset.
export function floorFraming(b, width, height, fov, overhead, hq) {
  const aspect = width / height;
  const turn = (b.depth > b.width) !== (aspect < .9);
  const theta = overhead ? 0 : (turn ? Math.PI / 2 : 0) + .26;
  const phi = overhead ? .28 : (aspect < .9 ? .65 : b.depth > b.width ? .93 : .8);
  const ct = Math.cos(theta), st = Math.sin(theta), cp = Math.cos(phi), sp = Math.sin(phi);
  const tan = Math.tan(fov * Math.PI / 360);
  const pad = Math.min(90, width * .09);
  const left = tan * aspect * (1 - 2 * (hq && width > 760 ? Math.max(78, pad) : pad) / width);
  const right = tan * aspect * (1 - 2 * pad / width);
  const top = tan * (1 - 2 * Math.min(.2, 60 / height));
  const bottom = tan * (1 - 2 * Math.min(.18, (hq && width < 760 ? 62 : 34) / height));
  let l = 0, r = 0, t = 0, d = 0;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (b.width / 2 + .5), z = sz * (b.depth / 2 + .5);
    const across = x * ct - z * st, along = x * st + z * ct;
    for (const y of [-1.35, 2.1]) {
      const depth = along * sp + y * cp, up = y * sp - along * cp;
      l = Math.max(l, -across + depth * left);
      r = Math.max(r,  across + depth * right);
      t = Math.max(t,  up + depth * top);
      d = Math.max(d, -up + depth * bottom);
    }
  }
  const distance = Math.max((l + r) / (left + right), (t + d) / (top + bottom));
  const across = (r - l + distance * (left - right)) / 2;
  // Keep the orbit pivot on the floor so cursor-anchored zoom stays accurate.
  const along = (d - t + distance * (top - bottom)) / (2 * cp);
  return { x: b.centerX + across * ct + along * st, z: b.centerZ - across * st + along * ct,
    radius: distance - along * sp, phi, theta };
}

// Each wheel event changes the goal radius, but several events can share
// the same displayed camera. Move its target by the same fraction of the
// ray's offset so the cursor stays fixed throughout the damped motion.
export function anchorWheelZoom(goal, displayed, hit, radiusChange, displayedRadius) {
  const k = radiusChange / displayedRadius;
  goal.x += (hit.x - displayed.x) * k;
  goal.z += (hit.z - displayed.z) * k;
}

export function followSubject(bodies, selectedId, focusId) {
  if (bodies.has(selectedId)) return selectedId;
  if (bodies.has(focusId)) return focusId;
  return bodies.keys().next().value;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function isRequested() {
  try {
    if (typeof window === 'undefined') return false;
    const qs = new URLSearchParams((window.location && window.location.search) || '');
    const param = (qs.get('renderer') || '').toLowerCase().trim();
    if (param === '2d') return false;
    if (param === '3d') return true;
    if (window.localStorage) {
      const pref = (window.localStorage.getItem('switchyard.renderer') || '').toLowerCase().trim();
      if (pref === '2d') return false;
      if (pref === '3d') return true;
    }
    // Phase 4 Default-3D cutover: 3D is default on WebGL2-capable browsers
    return typeof window.WebGL2RenderingContext !== 'undefined';
  } catch (_) {
    return false;
  }
}

function setPreference(mode) {
  const norm = String(mode || '').toLowerCase().trim() === '2d' ? '2d' : '3d';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('switchyard.renderer', norm);
    }
  } catch (_) {}
  return norm;
}

function isLiteFX() {
  try {
    return !!(typeof document !== 'undefined' && document.body && document.body.classList.contains('sy-lite-glass'));
  } catch (_) {
    return false;
  }
}

function prefersReducedMotion() {
  try {
    return !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (_) {
    return false;
  }
}

function facingToYaw(facing, fallback = 0) {
  if (typeof facing === 'number' && Number.isFinite(facing)) {
    // 2D screen radians (0 = +X east, +PI/2 = +Y south) -> 3D Y-yaw (0 = +Z south, +PI/2 = +X east)
    return Math.PI * 0.5 - facing;
  }
  if (typeof facing === 'string') {
    const k = facing.toLowerCase();
    if (k in DIR_TO_YAW) return DIR_TO_YAW[k];
  }
  return fallback;
}

/* ============================================================================
   PROCEDURAL DARK-INDUSTRIAL PBR ENVIRONMENT MAP (PMREM)
   Calibrated from Phase 1 visual polish: restrained overhead strip keeps decks
   rich dark charcoal while low-horizon steel/amber panels make vertical
   bulkhead ribs and exterior hull armor catch crisp metallic speculars.
   ========================================================================== */
function createStationEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0c1320);

  const disposables = [];
  const addPanel = (colorHex, intensity, pos, rot, w, h) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };

  addPanel(0xd8ecff, 1.65, [0, 12, 2], [Math.PI / 2, 0, 0], 16, 6);
  addPanel(0x9bc4ec, 1.75, [-11, 5.2, 8], [Math.PI / 6, Math.PI / 4, 0], 13, 5.5);
  addPanel(0xffb45c, 1.85, [11, 4.2, 8], [Math.PI / 6, -Math.PI / 3, 0], 11, 5);
  addPanel(0x88b4dc, 1.35, [0, 3.6, 13], [Math.PI / 10, Math.PI, 0], 16, 4.5);
  addPanel(0x4ecedd, 1.9, [8, 6.5, -12], [-Math.PI / 5, Math.PI, 0], 14, 5);
  addPanel(0x2e3c52, 1.05, [0, -9, 0], [-Math.PI / 2, 0, 0], 26, 26);

  const envRT = pmrem.fromScene(envScene, 0.04);
  for (const d of disposables) d.dispose();
  pmrem.dispose();
  return envRT;
}

/* ============================================================================
   WORLD RENDERER 3D CONTROLLER FACTORY
   ========================================================================== */
let resolveGlobalReady = null;
const globalReadyPromise = new Promise((res) => {
  resolveGlobalReady = res;
});

function createWorldRenderer3D() {
  let mounted = false;
  let disposed = false;
  let hostEl = null;
  let stageCanvas = null;
  let host3d = null;
  let glCanvas = null;
  let barEl = null;
  let controls = null;
  let crewNames = true;
  let followId = null;
  let autoFit = true;
  let bannerEl = null;
  let activeParentEl = null;

  let renderer = null;
  let scene = null;
  let camera = null;
  let envRT = null;
  let composer = null;
  let bloomPass = null;
  let composerOk = false;

  let matLib = null;
  let spaceBackdrop = null;
  let stationMesh = null;
  let foundry = null;
  let hoveredLane = null;
  let operations = null;
  let cosmetics = [];
  let foundryKey = '';

  function syncFoundry() {
    if (!currentGeo) return;
    const b = currentBounds;
    const key = [b.minX, b.minZ, b.maxX, b.maxZ, ...cosmetics].join('|');
    if (foundryKey !== key) {
      if (foundry) {
        scene.remove(foundry.group);
        foundry.dispose();
      }
      foundry = createFoundry(THREE, currentBounds, cosmetics);
      scene.add(foundry.group);
      foundryKey = key;
    }
    foundry.group.visible = !buildMode;
    foundry.yard.visible = backdrop.id === 'foundry';
    foundry.update(operations, performance.now(), reducedMotion, hoveredLane);
  }

  function receiveOperations(detail) {
    if (!Array.isArray(detail?.agents)) return;
    operations = detail;
    cosmetics = Array.isArray(detail.cosmetics) ? [...detail.cosmetics].sort() : [];
    syncFoundry();
    // Refresh the DOM immediately, even if the desktop is throttling WebGL.
    if (lastSnapshot && camera && !floorHidden()) updateOverlays(lastSnapshot);
  }

  // Full-page HQ views cover the floor. Keep the simulation and camera in
  // sync, but avoid submitting invisible frames or projecting their labels.
  // Build mode reparents the same canvas into its own visible viewport.
  function floorHidden() {
    return !buildMode && window.SwitchyardHQ?.floorHidden?.();
  }

  // The app owns navigation. Unbound agents and older shells keep their
  // established dossier behaviour, and no inspection can start a job.
  function inspectionEnabled() {
    return operations && !buildMode && (!window.SwitchyardHQ || document.body.classList.contains('hq-on'));
  }

  function inspect(agentId, lane) {
    if (!inspectionEnabled()) return false;
    // An assignment can change between pointer down and up. Re-read it.
    const a = lane ? operatorForLane(operations, lane) : operations.agents.find(x => x.id === agentId);
    if (!a && !lane) return false;
    document.dispatchEvent(new CustomEvent('sy:inspect', {
      detail: { agentId: a?.id || null, lane: lane || a?.lane || null, station: Boolean(lane) },
    }));
    return true;
  }
  let orchestration = null;
  let buildOverlay = null;
  let overlays = null;
  let terrain3d = null;
  let glbRegistry = null;

  // Lights
  let hemiLight = null;
  let keyLight = null;
  let rimLight = null;
  let fillLight = null;
  let hullFillLight = null;
  const fixtureLights = [];

  // Scene hierarchy groups
  let worldGroup = null;
  let propsGroup = null;
  let bodiesGroup = null;

  // Dynamic entity registries
  const propMap = new Map(); // id -> { doc, structKey, obj, hitMeshes, workLight, baseIntensity, heat }
  const bodyMap = new Map(); // id -> { appearanceKey, obj, hitMeshes, wx, wz, yaw, prevWx, prevWz, data }
  let propHitMeshes = [];
  let bodyHitMeshes = [];
  let hitCachesDirty = true;

  // Geometry & frame state
  let currentGeo = null;
  let lastGeoVer = -1;
  let currentBounds = {
    minX: 3, maxX: 21, minZ: 3, maxZ: 14,
    centerX: 12, centerZ: 8.5, width: 18, depth: 11,
  };
  let currentT = 12;
  let viewW = 1;
  let viewH = 1;

  let buildMode = false;
  let buildFitRadius = 1;
  let buildWidth = 1, buildHeight = 1;
  let buildOffsetX = 0, buildOffsetY = 0;
  let lastBuildTool = 'select';
  let savedLiveCamera = null;
  let cameraPreset = 'diorama';
  let cutawayMode = 'smart';
  let bloomEnabled = !isLiteFX();
  let liteMode = isLiteFX();
  let reducedMotion = prefersReducedMotion();
  let contextLost = false;
  let wakeDark = 0;

  // Terrain state (Phase 3 plug-in)
  let terrainActive = false;
  let terrainTheme = null;
  let backdrop = backdropState('foundry');
  let skySurface = null;
  let lastBackdropId = null;
  let terrainAppliedKey = '';

  // Telemetry & pacing
  let frames = 0;
  let fps = 60;
  let fpsCount = 0;
  let fpsStart = 0;
  let sceneDrawCalls = 0;
  let sceneTriangles = 0;
  let lastStepMs = 0;
  let lastSnapshot = null;
  let firstFrameDone = false;
  let resolveLocalReady = null;
  const localReadyPromise = new Promise((res) => {
    resolveLocalReady = res;
  });

  // Damped spherical camera rig
  const camTarget = new THREE.Vector3(12, 0.25, 8.5);
  const goalTarget = new THREE.Vector3(12, 0.25, 8.5);
  const camSph = new THREE.Spherical(20, 0.92, 0.18);
  const goalSph = new THREE.Spherical(20, 0.92, 0.18);
  let camInitialized = false;
  let maxRadius = 64;

  // Pointer drag state (orbit / middle-pan)
  let pointerDrag = null; // { mode: 'orbit'|'pan', sx, sy, lastX, lastY, moved }

  // Scratch vectors & raycaster
  const _v3 = new THREE.Vector3();
  const _v3b = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _forward = new THREE.Vector3();
  const _raycaster = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  // Listeners to clean up on unmount/dispose
  let resizeObserver = null;
  const boundCleanups = [];

  /* --------------------------------------------------------------------------
     CAMERA MATH & PRESETS
     ------------------------------------------------------------------------ */
  function computeFitRadius(bounds, phi, margin = 1.16, theta = 0.16) {
    // Solve both perspective frustum inequalities at every corner. Include
    // the near corners' depth and the height of the hull, even in portrait.
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanH = tanV * Math.max(0.15, camera.aspect);
    const hw = bounds.width / 2 + 0.56, hd = bounds.depth / 2 + 0.56;
    const vertical = tanV * (buildMode ? buildHeight : clamp(1 - 82 / viewH, 0.62, 0.94));
    let radius = 6.5;
    for (const x of [-hw, hw]) for (const z of [-hd, hd]) {
      const across = x * Math.cos(theta) - z * Math.sin(theta);
      const along = x * Math.sin(theta) + z * Math.cos(theta);
      for (const y of [-1.1, 1.55]) {
        const depth = along * Math.sin(phi) + y * Math.cos(phi);
        const height = y * Math.sin(phi) - along * Math.cos(phi);
        radius = Math.max(radius, depth + margin * Math.max(Math.abs(across) / (tanH * buildWidth), Math.abs(height) / vertical));
      }
    }
    return fitSky(radius);
  }

  function fitSky(radius) {
    // A tall narrow stage can put the camera outside the original sky dome.
    maxRadius = Math.max(maxRadius, radius * 1.2);
    const skyScale = Math.max(1, maxRadius / 100);
    spaceBackdrop?.group.scale.setScalar(skyScale);
    if (camera.far < 360 * skyScale) {
      camera.far = 360 * skyScale;
      camera.updateProjectionMatrix();
    }
    return radius;
  }

  function applyCameraImmediately() {
    if (!camera) return;
    camTarget.copy(goalTarget);
    camSph.copy(goalSph);
    _v3.setFromSpherical(camSph).add(camTarget);
    camera.position.copy(_v3);
    camera.lookAt(camTarget);
    camera.updateMatrixWorld(true);
  }

  function stepCamera(dt) {
    if (!camera) return;
    const k = reducedMotion ? 1 : (1 - Math.exp(-dt * 11));
    camTarget.lerp(goalTarget, k);
    camSph.radius += (goalSph.radius - camSph.radius) * k;
    camSph.phi += (goalSph.phi - camSph.phi) * k;
    camSph.theta = lerpAngle(camSph.theta, goalSph.theta, k);

    if (cameraPreset === 'orbit' && !buildMode && !pointerDrag && !reducedMotion) {
      goalSph.theta += dt * 0.14;
    }

    _v3.setFromSpherical(camSph).add(camTarget);
    camera.position.copy(_v3);
    camera.lookAt(camTarget);
  }

  function setCameraPreset(name, opts = {}) {
    const p = String(name || 'diorama').toLowerCase().trim();
    const snap = !!opts.instant;
    const b = !buildMode && foundry ? foundry.bounds : currentBounds;

    followId = null;
    autoFit = true;
    if (p === 'follow' && !buildMode && lastSnapshot?.bodies?.length) {
      followBody(followSubject(bodyMap, inspectionEnabled() && operations.selectedId, lastSnapshot.focusId)
        || lastSnapshot.focusId || lastSnapshot.bodies[0].id);
    } else if (p === 'build') {
      cameraPreset = 'build';
      goalTarget.set(b.centerX, 0.15, b.centerZ);
      buildFitRadius = computeFitRadius(b, 0.44, 1.07, 0.0);
      goalSph.set(buildFitRadius, 0.44, 0.0);
    } else if (p === 'orbit' && !buildMode && !reducedMotion) {
      cameraPreset = 'orbit';
      goalTarget.set(b.centerX, 0.22, b.centerZ);
      const theta = camSph.theta;
      const extent = Math.hypot(b.width + 1.12, b.depth + 1.12);
      goalSph.set(computeFitRadius({ width: extent, depth: extent }, 0.96, 1.03, 0), 0.96, theta);
    } else if (p === 'desk' || p === 'closeup') {
      autoFit = false;
      cameraPreset = 'desk';
      let dx = b.centerX;
      let dz = b.centerZ;
      for (const entry of propMap.values()) {
        if (entry.doc && entry.doc.t === 'desk') {
          dx = entry.doc.x + (entry.doc.w || 2) * 0.5;
          dz = entry.doc.y + (entry.doc.h || 1) * 0.5;
          break;
        }
      }
      goalTarget.set(dx - 0.06, 0.62, dz + 0.35);
      goalSph.set(3.95, 1.06, 0.62);
    } else {
      const overhead = p === 'overhead' || p === 'top';
      cameraPreset = overhead ? 'overhead' : 'diorama';
      if (buildMode) {
        // The blueprint editor has a separately reserved, off-centre viewport.
        const phi = overhead ? .28 : .73, theta = overhead ? 0 : .4;
        goalTarget.set(b.centerX, .2, b.centerZ);
        goalSph.set(computeFitRadius(b, phi, 1.04, theta), phi, theta);
      } else {
        const fit = floorFraming(b, viewW, viewH, camera.fov, overhead, inspectionEnabled());
        goalTarget.set(fit.x, 0, fit.z);
        goalSph.set(fitSky(fit.radius), fit.phi, fit.theta);
      }
    }

    if (snap || !camInitialized) {
      camInitialized = true;
      applyCameraImmediately();
    }
    syncViewportBar();
    return cameraPreset;
  }

  function fitCamera(opts = {}) {
    return setCameraPreset(buildMode ? 'build' : (cameraPreset === 'overhead' ? 'overhead' : 'diorama'), opts);
  }

  function followBody(id, zoom) {
    followId = id;
    cameraPreset = 'follow';
    autoFit = false;
    goalSph.set(zoom > 0 ? clamp(18 / zoom, 3.2, maxRadius) : 6.2, 0.98, 0.32);
    syncViewportBar();
  }

  function takeCamera() {
    if (cameraPreset === 'manual') return;
    cameraPreset = 'manual';
    followId = null;
    autoFit = false;
    syncViewportBar();
  }

  function focusWorldPx(px, py, zoom) {
    const T = currentT || 12;
    const wx = Number(px) / T;
    const wz = Number(py) / T;
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;
    takeCamera();
    goalTarget.set(wx, 0.35, wz);
    if (typeof zoom === 'number' && zoom > 0) {
      // Map 2D zoom scale (~1..4) cleanly to 3D orbit radius
      const desired = clamp(18 / zoom, 4.2, maxRadius);
      goalSph.radius = desired;
    } else {
      goalSph.radius = Math.min(goalSph.radius, 9.5);
    }

  }

  /* --------------------------------------------------------------------------
     POINTER CONTROLS (HARMONIOUS WITH world.js & build.js)
     ------------------------------------------------------------------------ */
  function panByScreenDelta(dxPx, dyPx) {
    if (!camera || !Number.isFinite(dxPx) || !Number.isFinite(dyPx)) return;
    takeCamera();
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const worldPerPx = (2 * camSph.radius * Math.tan(vFov * 0.5)) / Math.max(1, viewH);

    // Camera right & horizontal-forward vectors on the XZ floor plane
    camera.getWorldDirection(_forward);
    _forward.y = 0;
    if (_forward.lengthSq() < 1e-6) _forward.set(0, 0, -1);
    _forward.normalize();
    _right.crossVectors(_forward, THREE.Object3D.DEFAULT_UP).normalize();

    goalTarget.addScaledVector(_right, -dxPx * worldPerPx);
    goalTarget.addScaledVector(_forward, dyPx * worldPerPx / Math.cos(camSph.phi));

    clampCameraTarget();
  }

  function clampCameraTarget() {
    // Keep pan clamped within generous station neighborhood so user never loses station
    const pad = Math.max(16, (currentBounds.width || 18) * 0.85);
    goalTarget.x = clamp(goalTarget.x, currentBounds.minX - pad, currentBounds.maxX + pad);
    goalTarget.z = clamp(goalTarget.z, currentBounds.minZ - pad, currentBounds.maxZ + pad);
  }

  function orbitByScreenDelta(dxPx, dyPx) {
    const rotSpeed = 0.0068;
    goalSph.theta -= dxPx * rotSpeed;
    goalSph.phi = clamp(goalSph.phi - dyPx * rotSpeed, MIN_PHI, MAX_PHI);
    takeCamera();
  }

  function zoomByFactor(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    if (!followId) takeCamera();
    goalSph.radius = clamp(goalSph.radius / factor, 3.2, maxRadius);
  }

  const zoomPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function handleWheel(ev) {
    if (!ev || !mounted) return false;
    try { ev.preventDefault(); } catch (_) {}
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? viewH : 1;
    const dy = clamp((ev.deltaY || 0) * unit, -240, 240);
    if (!dy) return true;
    const previous = goalSph.radius;
    zoomByFactor(Math.exp(-dy * 0.0015));
    zoomPlane.constant = -camTarget.y;
    if (!followId && previous !== goalSph.radius && setRayFromClient(ev.clientX, ev.clientY) &&
        _raycaster.ray.intersectPlane(zoomPlane, _v3)) {
      if (_v3.x < currentBounds.minX - 8 || _v3.x > currentBounds.maxX + 8 ||
          _v3.z < currentBounds.minZ - 8 || _v3.z > currentBounds.maxZ + 8) return true;
      anchorWheelZoom(goalTarget, camTarget, _v3, previous - goalSph.radius, camSph.radius);
      clampCameraTarget();
    }
    return true;
  }

  function onWindowPointerMove(ev) {
    hoveredLane = null;
    if (!ev.buttons && ev.pointerType !== 'touch' && inspectionEnabled()) {
      if (ev.target === stageCanvas && setRayFromClient(ev.clientX, ev.clientY)) {
        hoveredLane = foundry?.pick(_raycaster.ray)?.id;
      } else {
        hoveredLane = ev.target?.closest?.('.w3d-station')?.dataset.lane;
      }
    }
    if (!pointerDrag) return;
    const dx = ev.clientX - pointerDrag.lastX;
    const dy = ev.clientY - pointerDrag.lastY;
    pointerDrag.lastX = ev.clientX;
    pointerDrag.lastY = ev.clientY;
    if (!pointerDrag.moved) {
      const dist = Math.hypot(ev.clientX - pointerDrag.sx, ev.clientY - pointerDrag.sy);
      if (dist < 4) return;
      pointerDrag.moved = true;
    }
    if (pointerDrag.mode === 'orbit') {
      orbitByScreenDelta(dx, dy);
    } else if (pointerDrag.mode === 'pan') {
      panByScreenDelta(dx, dy);
    }
  }

  function onWindowPointerUp() {
    pointerDrag = null;
    hoveredLane = null;
  }

  function handlePointerDown(ev) {
    if (!ev || !mounted) return { isOrbiting: false, isPanning: false };
    const isOrbit = ev.button === 2 || (ev.button === 0 && ev.altKey);
    const isPan = ev.button === 1;
    if (!isOrbit && !isPan) return { isOrbiting: false, isPanning: false };

    pointerDrag = {
      mode: isOrbit ? 'orbit' : 'pan',
      sx: ev.clientX,
      sy: ev.clientY,
      lastX: ev.clientX,
      lastY: ev.clientY,
      moved: false,
    };
    return { isOrbiting: isOrbit, isPanning: isPan };
  }

  /* --------------------------------------------------------------------------
     LIGHTING FIT, COMPOSER & VIEWPORT BAR
     ------------------------------------------------------------------------ */
  function fitLightsToBounds(bounds) {
    if (!keyLight) return;
    const cx = bounds.centerX;
    const cz = bounds.centerZ;
    const maxDim = Math.max(bounds.width || 18, bounds.depth || 11, 14);
    const half = maxDim * 0.68 + 4;

    keyLight.position.set(cx - maxDim * 0.52, Math.max(15, maxDim * 0.92), cz + maxDim * 0.56);
    keyLight.target.position.set(cx, 0, cz);
    keyLight.target.updateMatrixWorld();

    keyLight.shadow.camera.left = -half;
    keyLight.shadow.camera.right = half;
    keyLight.shadow.camera.top = half;
    keyLight.shadow.camera.bottom = -half;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = Math.max(65, maxDim * 3.2);
    keyLight.shadow.camera.updateProjectionMatrix();

    rimLight.position.set(cx + maxDim * 0.65, Math.max(10, maxDim * 0.62), cz - maxDim * 0.68);
    rimLight.target.position.set(cx, 0.5, cz);
    rimLight.target.updateMatrixWorld();

    fillLight.position.set(cx + maxDim * 0.36, Math.max(4.4, maxDim * 0.24), cz + maxDim * 0.95);
    fillLight.target.position.set(cx, 0.35, cz);
    fillLight.target.updateMatrixWorld();

    hullFillLight.position.set(cx - maxDim * 0.72, Math.max(3.8, maxDim * 0.20), cz + maxDim * 0.78);
    hullFillLight.target.position.set(cx, 0.2, cz);
    hullFillLight.target.updateMatrixWorld();

    maxRadius = Math.max(48, maxDim * 2.35);
    if (spaceBackdrop && spaceBackdrop.group) {
      spaceBackdrop.group.position.set(cx, 0, cz);
    }
  }

  function applyWakeDark(dim) {
    wakeDark = clamp(Number(dim) || 0, 0, 1);
    const keep = 1 - wakeDark * 0.88;
    if (hemiLight) hemiLight.intensity = 0.80 * keep;
    if (keyLight) keyLight.intensity = 1.75 * keep;
    if (rimLight) rimLight.intensity = 2.85 * (1 - wakeDark * 0.65);
    if (fillLight) fillLight.intensity = 0.80 * keep;
    if (hullFillLight) hullFillLight.intensity = 1.18 * keep;
    if (scene && 'environmentIntensity' in scene) {
      scene.environmentIntensity = 1.52 * keep;
    }
    for (let i = 0; i < fixtureLights.length; i++) {
      const fl = fixtureLights[i];
      fl.intensity = (fl.userData.baseIntensity || 1.8) * keep;
    }
  }

  function pixelRatio() {
    if (liteMode) return 1;
    // The station grid compensates for TEXT SIZE using CSS zoom. Match the
    // resulting physical pixels so fine deck markings stay sharp.
    const zoom = parseFloat(document.body.style.zoom) || 1;
    return clamp((window.devicePixelRatio || 1) * zoom, 1, 2);
  }

  function disposeComposer() {
    if (!composer) return;
    for (const pass of composer.passes) pass.dispose?.();
    composer.dispose();
    composer = null;
    bloomPass = null;
    composerOk = false;
  }

  function initComposer(w, h) {
    disposeComposer();
    if (!renderer || !scene || !camera || liteMode) return;

    const dpr = pixelRatio();
    try {
      const comp = new EffectComposer(renderer);
      comp.setPixelRatio(dpr);
      comp.setSize(w, h);

      const renderPass = new RenderPass(scene, camera);
      const origRenderPass = renderPass.render.bind(renderPass);
      renderPass.render = function wrappedSceneRender(...args) {
        origRenderPass(...args);
        sceneDrawCalls = renderer.info.render.calls;
        sceneTriangles = renderer.info.render.triangles;
      };

      const bloom = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        0.28,
        0.40,
        0.84
      );
      const outputPass = new OutputPass();

      comp.addPass(renderPass);
      comp.addPass(bloom);
      comp.addPass(outputPass);
      composer = comp;
      bloomPass = bloom;
      composerOk = true;
    } catch (err) {
      console.warn('[world3d] EffectComposer unavailable; using direct WebGL render:', err);
      composer = null;
      bloomPass = null;
      composerOk = false;
    }
  }

  function buildViewportBar(parentEl) {
    controls = createViewportControls(parentEl, {
      preset: name => setCameraPreset(name === cameraPreset && ['follow', 'orbit'].includes(name) ? 'diorama' : name),
      fit: () => fitCamera(),
      zoom: zoomByFactor,
      walls: () => {
        const modes = ['smart', 'low', 'full'];
        setCutaway(modes[(modes.indexOf(cutawayMode) + 1) % modes.length]);
      },
      labels: () => { crewNames = !crewNames; syncViewportBar(); },
      bloom: () => setBloom(!bloomEnabled),
      classic: () => {
        const url = new URL(window.location.href);
        url.searchParams.set('renderer', setPreference('2d'));
        window.location.assign(url.toString());
      },
    });
    barEl = controls.bar;
    syncViewportBar();
  }

  function syncViewportBar() {
    controls?.sync({ preset: cameraPreset, cutaway: cutawayMode, names: crewNames,
      glow: bloomEnabled, lite: liteMode || !composerOk, build: buildMode,
      reduced: reducedMotion, hasCrew: bodyMap.size > 0 });
  }

  /* --------------------------------------------------------------------------
     OPTIONAL PHASE 3 PLUG-INS (TERRAIN & GLB REGISTRY)
     ------------------------------------------------------------------------ */
  function attachTerrain(tObj) {
    if (!scene || !tObj) return;
    if (terrain3d && terrain3d.group && terrain3d.group.parent) {
      terrain3d.group.parent.remove(terrain3d.group);
    }
    terrain3d = tObj;
    if (terrain3d.group) scene.add(terrain3d.group);
    terrainAppliedKey = '';
    syncTerrainState();
  }

  function attachGLBRegistry(reg) {
    glbRegistry = reg || null;
  }

  function resyncForGLBAssets(info) {
    if (disposed || !mounted) return;
    if (!info || info.kind === 'prop') {
      for (const entry of propMap.values()) {
        if (!info || !info.id || (entry.doc && entry.doc.t === info.id)) {
          entry.structKey = '';
        }
      }
    }
    if (!info || info.kind === 'skin') {
      for (const entry of bodyMap.values()) {
        if (!info || !info.id || (entry.data && entry.data.skin === info.id)) {
          entry.appearanceKey = '';
        }
      }
    }
    if (lastSnapshot) {
      render(lastSnapshot);
    }
  }

  function syncTerrainState() {
    if (foundry) foundry.yard.visible = backdrop.id === 'foundry';
    spaceBackdrop?.setOrbitVisible(!terrainActive);
    if (!terrain3d) return;
    if (terrainActive) {
      const b = currentBounds;
      const key = `${terrainTheme || 'forest'}|${b.minX},${b.minZ},${b.maxX},${b.maxZ}`;
      if (key !== terrainAppliedKey && typeof terrain3d.setTheme === 'function') {
        terrainAppliedKey = key;
        terrain3d.setTheme(terrainTheme || 'forest', b);
      }
      if (typeof terrain3d.setVisible === 'function') {
        terrain3d.setVisible(true);
      }
    } else {
      if (typeof terrain3d.setVisible === 'function') {
        terrain3d.setVisible(false);
      }
    }
  }

  function applyBackdrop(id) {
    const next = backdropState(id);
    if (next.id === backdrop.id) return;
    backdrop = next;
    terrainActive = !!next.terrain;
    terrainTheme = next.terrain;
    syncTerrainState();
  }

  function setBackdrop(id) {
    applyBackdrop(id);
    renderFrameNow();
    return backdrop.id;
  }

  // Kept for the existing programmatic terrain controls and build tools.
  function setTerrain(themeId) {
    setBackdrop(normalizeTerrainTheme(themeId));
    return terrainTheme;
  }

  function initPhase3Modules() {
    if (!terrain3d && typeof createTerrain3D === 'function') {
      try {
        attachTerrain(createTerrain3D(THREE, matLib));
      } catch (err) {
        console.warn('[world3d] terrain-3d init skipped:', err);
      }
    }
    if (!glbRegistry && typeof createGLBRegistry === 'function') {
      try {
        attachGLBRegistry(createGLBRegistry(THREE, matLib, { onAssetReady: resyncForGLBAssets }));
      } catch (err) {
        console.warn('[world3d] glb-loader init skipped:', err);
      }
    }
  }

  /* --------------------------------------------------------------------------
     GEOMETRY, PROPS & TEAM SYNC
     ------------------------------------------------------------------------ */
  function rebuildHitCaches() {
    propHitMeshes = [];
    for (const entry of propMap.values()) {
      for (let i = 0; i < entry.hitMeshes.length; i++) {
        propHitMeshes.push(entry.hitMeshes[i]);
      }
    }
    bodyHitMeshes = [];
    for (const entry of bodyMap.values()) {
      for (let i = 0; i < entry.hitMeshes.length; i++) {
        bodyHitMeshes.push(entry.hitMeshes[i]);
      }
    }
    hitCachesDirty = false;
  }

  function syncGeometry(geo, geoVer) {
    if (!mounted || !geo || disposed) return;
    const ver = geoVer != null ? geoVer : (lastGeoVer + 1);
    if (currentGeo === geo && ver === lastGeoVer && stationMesh) return;

    currentGeo = geo;
    lastGeoVer = ver;
    if (geo.TILE) currentT = geo.TILE;

    // Tear down prior station mesh & fixture lights cleanly
    if (stationMesh) {
      if (stationMesh.group) worldGroup.remove(stationMesh.group);
      if (typeof stationMesh.dispose === 'function') stationMesh.dispose();
      stationMesh = null;
    }
    for (let i = 0; i < fixtureLights.length; i++) {
      worldGroup.remove(fixtureLights[i]);
    }
    fixtureLights.length = 0;

    stationMesh = createStationMesh(THREE, geo, matLib);
    if (stationMesh && stationMesh.group) {
      worldGroup.add(stationMesh.group);
    }
    if (stationMesh && typeof stationMesh.setCutawayMode === 'function') {
      stationMesh.setCutawayMode(cutawayMode);
    }

    if (stationMesh && stationMesh.bounds) {
      currentBounds = stationMesh.bounds;
    }

    syncFoundry();
    fitLightsToBounds(foundry.bounds);
    syncTerrainState();

    // Spawn practical wall-sconce point lights (capped at 10 for crisp WebGL2 shader perf)
    const fixtures = (stationMesh && Array.isArray(stationMesh.fixtures)) ? stationMesh.fixtures : [];
    const maxFixtures = liteMode ? 6 : 10;
    const step = fixtures.length > maxFixtures ? fixtures.length / maxFixtures : 1;
    for (let i = 0; i < Math.min(fixtures.length, maxFixtures); i++) {
      const f = fixtures[Math.floor(i * step)];
      if (!f) continue;
      const baseInt = f.intensity != null ? f.intensity : 1.85;
      const pl = new THREE.PointLight(
        f.color != null ? f.color : 0xf4a84a,
        baseInt * (1 - wakeDark * 0.88),
        f.distance != null ? f.distance : 7.5,
        1.5
      );
      pl.position.set(f.x, f.y, f.z);
      pl.castShadow = false;
      pl.userData.baseIntensity = baseInt;
      worldGroup.add(pl);
      fixtureLights.push(pl);
    }

    if (buildMode) buildFitRadius = computeFitRadius(currentBounds, 0.44, 1.07, 0);
    if (!camInitialized || (autoFit && !buildMode)) {
      setCameraPreset(buildMode ? 'build' : cameraPreset, { instant: true });
    }
  }

  function removePropEntry(id) {
    const entry = propMap.get(id);
    if (!entry) return;
    if (entry.obj && entry.obj.group) propsGroup.remove(entry.obj.group);
    if (entry.workLight) propsGroup.remove(entry.workLight);
    if (entry.obj && typeof entry.obj.dispose === 'function') entry.obj.dispose();
    propMap.delete(id);
    hitCachesDirty = true;
  }

  function syncProps(propsList, dt, now, hoveredPropId) {
    const list = Array.isArray(propsList) ? propsList : [];
    const seen = new Set();
    let propLightsCount = 0;
    const maxPropLights = liteMode ? 3 : 6;

    // Count existing work lights first
    for (const entry of propMap.values()) {
      if (entry.workLight) propLightsCount++;
    }

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p || !p.id) continue;
      seen.add(p.id);

      const structKey = `${p.t}|${p.x}|${p.y}|${p.w || 1}|${p.h || 1}|${p.r || 0}|${p.m || 0}|${p.mount || ''}|${p.flat ? 1 : 0}`;
      let entry = propMap.get(p.id);

      if (!entry || entry.structKey !== structKey) {
        if (entry) {
          if (entry.workLight) propLightsCount--;
          removePropEntry(p.id);
        }

        // Prefer optional Phase 3 GLB override if loaded & available for this type
        let obj = null;
        if (glbRegistry && typeof glbRegistry.hasProp === 'function' && glbRegistry.hasProp(p.t)) {
          try {
            obj = glbRegistry.instantiateProp(p.t, p);
          } catch (_) {
            obj = null;
          }
        }
        if (!obj) {
          obj = createProp3D(THREE, p, matLib);
        }
        if (!obj || !obj.group) continue;

        propsGroup.add(obj.group);
        obj.group.updateMatrixWorld(true);

        const hitMeshes = [];
        obj.group.traverse((child) => {
          if (child.isMesh) {
            child.userData.propId = p.id;
            child.userData.propType = p.t;
            hitMeshes.push(child);
          }
        });

        let workLight = null;
        let baseIntensity = 0;
        const wantsLight = p.t === 'desk' || p.t === 'desk2' || p.t === 'console' || p.t === 'consoleL' || p.t === 'workbench' || p.t === 'studio';
        if (wantsLight && propLightsCount < maxPropLights) {
          const anchor = obj.lightAnchor || {
            x: 0,
            y: 0.88,
            z: 0.34,
            color: p.t === 'workbench' ? 0xf2b354 : 0x4ecedd,
          };
          const worldPos = new THREE.Vector3(anchor.x || 0, anchor.y || 0.88, anchor.z || 0.34);
          obj.group.localToWorld(worldPos);
          baseIntensity = (p.t === 'desk' || p.t === 'desk2') ? 2.25 : 1.80;
          workLight = new THREE.PointLight(
            anchor.color != null ? anchor.color : 0x4ecedd,
            baseIntensity,
            4.6,
            1.6
          );
          workLight.position.copy(worldPos);
          workLight.castShadow = false;
          propsGroup.add(workLight);
          propLightsCount++;
        }

        entry = {
          doc: p,
          structKey,
          obj,
          hitMeshes,
          workLight,
          baseIntensity,
          heat: 0,
        };
        propMap.set(p.id, entry);
        hitCachesDirty = true;
      } else {
        entry.doc = p;
      }

      // Live prop state update
      const live = p.live || {};
      const isWorking = !!(p.work || live.occupied || (live.heat && live.heat > 0.35));
      const targetHeat = live.heat != null ? Number(live.heat) : (isWorking ? 0.85 : 0.12);
      entry.heat += (targetHeat - entry.heat) * clamp(dt * 4.5, 0, 1);

      const propState = {
        work: isWorking,
        occupied: !!(live.occupied || p.work),
        heat: entry.heat,
        prog: live.prog || 0,
        scanning: !!live.scanning,
        pulsed: p.pulsed || 0,
        bound: !!p.agentId,
        agentId: p.agentId || null,
      };
      if (typeof entry.obj.update === 'function') {
        entry.obj.update(dt, now, propState);
      }
      if (p.pulsed && typeof entry.obj.setPulse === 'function') {
        entry.obj.setPulse(typeof p.pulsed === 'number' ? p.pulsed : 1);
      }
      if (typeof entry.obj.setHighlight === 'function') {
        entry.obj.setHighlight(hoveredPropId === p.id);
      }

      if (entry.workLight) {
        const dim = 1 - wakeDark * 0.85;
        const tSec = now * 0.001;
        if (isWorking) {
          const shimmer = 1 + Math.sin(tSec * 14.5) * 0.06 + Math.cos(tSec * 23.1) * 0.04;
          entry.workLight.intensity = 3.4 * shimmer * dim;
        } else {
          entry.workLight.intensity = entry.baseIntensity * (0.94 + Math.sin(tSec * 2.2 + (p.x || 0)) * 0.06) * dim;
        }
      }
    }

    // Dispose removed props
    for (const id of Array.from(propMap.keys())) {
      if (!seen.has(id)) removePropEntry(id);
    }
  }

  function findDeskSeatForBody(body, rawWx, rawWz) {
    if (!body || !body.seated) return null;
    // First look for a workstation bound to this agent within 1.8 tiles
    let best = null;
    let bestDist = 1.85;
    for (const entry of propMap.values()) {
      const p = entry.doc;
      if (!p || !entry.obj || !entry.obj.seatAnchor) continue;
      if (p.t !== 'desk' && p.t !== 'desk2' && p.t !== 'console' && p.t !== 'consoleL' && p.t !== 'chair') continue;
      const cx = p.x + (p.w || 1) * 0.5;
      const cz = p.y + (p.h || 1) * 0.5;
      const dist = Math.hypot(rawWx - cx, rawWz - cz);
      const ownerBonus = p.agentId && p.agentId === body.id ? -0.45 : 0;
      if (dist + ownerBonus < bestDist) {
        bestDist = dist + ownerBonus;
        best = entry;
      }
    }
    if (!best) return null;

    const sa = best.obj.seatAnchor;
    best.obj.group.updateMatrixWorld(true);
    _v3.set(sa.x || 0, 0, sa.z || 0).applyMatrix4(best.obj.group.matrixWorld);
    const propYaw = -((best.doc.r || 0) & 3) * (Math.PI * 0.5);
    const yaw = typeof sa.facingYaw === 'number' ? propYaw + sa.facingYaw : Math.PI;
    return { wx: _v3.x, wz: _v3.z, yaw };
  }

  function removeBodyEntry(id) {
    const entry = bodyMap.get(id);
    if (!entry) return;
    if (entry.obj && entry.obj.group) bodiesGroup.remove(entry.obj.group);
    if (entry.obj && typeof entry.obj.dispose === 'function') entry.obj.dispose();
    bodyMap.delete(id);
    hitCachesDirty = true;
  }

  function syncBodies(bodiesList, T, dt, now, hoverAgent) {
    const list = Array.isArray(bodiesList) ? bodiesList : [];
    const seen = new Set();

    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b || !b.id) continue;
      seen.add(b.id);

      const uniform = cosmetics.includes('uniform');
      const appearanceKey = `${uniform}|${b.skin || ''}|${b.color || ''}|${b.isHero ? 1 : 0}|${b.role || ''}`;
      let entry = bodyMap.get(b.id);
      if (!entry || entry.appearanceKey !== appearanceKey) {
        if (entry) removeBodyEntry(b.id);
        const appearance = {
          color: b.color || (b.isHero ? '#4ecedd' : '#f2b354'),
          skin: b.skin || 'blank', uniform,
          isHero: !!b.isHero,
          role: b.role || '',
        };
        let obj = null;
        if (glbRegistry && typeof glbRegistry.hasSkin === 'function' && glbRegistry.hasSkin(appearance.skin)) {
          try {
            obj = glbRegistry.instantiateSkin(appearance.skin, appearance);
          } catch (_) {
            obj = null;
          }
        }
        if (!obj) {
          obj = createCadet3D(THREE, matLib, appearance);
        }
        if (!obj || !obj.group) continue;

        bodiesGroup.add(obj.group);
        const hitMeshes = [];
        obj.group.traverse((child) => {
          if (child.isMesh) {
            child.userData.bodyId = b.id;
            hitMeshes.push(child);
          }
        });

        const initWx = (Number(b.px) || 0) / T;
        const initWz = (Number(b.py) || 0) / T;
        const initYaw = facingToYaw(b.facing, 0);
        obj.group.position.set(initWx, 0, initWz);
        obj.group.rotation.y = initYaw;

        entry = {
          id: b.id,
          appearanceKey,
          obj,
          hitMeshes,
          wx: initWx,
          wz: initWz,
          prevWx: initWx,
          prevWz: initWz,
          yaw: initYaw,
          data: b,
        };
        bodyMap.set(b.id, entry);
        hitCachesDirty = true;
      } else {
        entry.data = b;
      }

      // Compute target 3D floor coordinates (align cleanly with 3D desk chair when seated!)
      const rawWx = (Number(b.px) || 0) / T;
      const rawWz = (Number(b.seated && b.seatPy != null ? b.seatPy : b.py) || 0) / T;
      const deskSeat = findDeskSeatForBody(b, rawWx, rawWz);

      const targetWx = deskSeat ? deskSeat.wx : rawWx;
      const targetWz = deskSeat ? deskSeat.wz : rawWz;
      const targetYaw = deskSeat ? deskSeat.yaw : facingToYaw(b.facing, entry.yaw);

      const distJump = Math.hypot(targetWx - entry.wx, targetWz - entry.wz);
      if (distJump > 2.2) {
        entry.wx = targetWx;
        entry.wz = targetWz;
        entry.yaw = targetYaw;
      } else {
        const posK = 1 - Math.exp(-dt * 16);
        entry.wx += (targetWx - entry.wx) * posK;
        entry.wz += (targetWz - entry.wz) * posK;
        entry.yaw = lerpAngle(entry.yaw, targetYaw, clamp(dt * 12, 0, 1));
      }

      const speed = dt > 0.0005 ? Math.hypot(entry.wx - entry.prevWx, entry.wz - entry.prevWz) / dt : 0;
      entry.prevWx = entry.wx;
      entry.prevWz = entry.wz;

      entry.obj.group.position.set(entry.wx, 0, entry.wz);
      entry.obj.group.rotation.y = entry.yaw;

      // Determine pose mode
      let poseMode = 'idle';
      if (b.lying) poseMode = 'sleep';
      else if (b.awaiting) poseMode = 'await';
      else if (b.working && (b.seated || deskSeat)) poseMode = 'type';
      else if (b.seated || deskSeat) poseMode = 'sit';
      else if (b.state === 'walk' || speed > 0.25) poseMode = 'walk';

      const lookTargetWorld =
        b.isHero && poseMode === 'idle' && b.facing === 'south' && camera ? camera.position : null;

      if (typeof entry.obj.setPose === 'function') {
        entry.obj.setPose(poseMode, dt, now, {
          speed: Math.max(speed, poseMode === 'walk' ? 2.1 : 0),
          lookTargetWorld,
          workHeat: b.working ? 0.85 : 0,
        });
      }

      const isHovered = !!(hoverAgent && (hoverAgent.id === b.id || hoverAgent === b));
      if (typeof entry.obj.setHighlight === 'function') {
        entry.obj.setHighlight(isHovered || operations?.selectedId === b.id);
      }
    }

    for (const id of Array.from(bodyMap.keys())) {
      if (!seen.has(id)) removeBodyEntry(id);
    }
  }

  /* --------------------------------------------------------------------------
     RENDER PASS & PROJECTION
     ------------------------------------------------------------------------ */
  function projectWorldToScreen(wx, wy, wz) {
    if (!camera) return { x: -9999, y: -9999, visible: false };
    _v3.set(wx, wy, wz).project(camera);
    if (_v3.z < -1 || _v3.z > 1) return { x: -9999, y: -9999, visible: false };
    return {
      x: (_v3.x * 0.5 + 0.5) * viewW,
      y: (-_v3.y * 0.5 + 0.5) * viewH,
      visible: true,
    };
  }

  function renderFrameNow({ capture = false } = {}) {
    if (!mounted || !renderer || !scene || !camera || contextLost) return;
    // View changes also trigger direct draws (e.g. reapplying the backdrop).
    // Only an explicit still capture needs pixels from a covered floor.
    if (!capture && floorHidden()) return;
    if (skySurface && spaceBackdrop) {
      const sky = typeof SpaceBG !== 'undefined' ? SpaceBG : null;
      const panX = Math.round((currentBounds.centerX - camTarget.x) * 24);
      const panY = Math.round((currentBounds.centerZ - camTarget.z) * 24);
      const skyDrawn = skySurface.draw(sky, backdrop.sky, viewW, viewH, performance.now(), panX, panY, reducedMotion);
      spaceBackdrop.group.visible = !skyDrawn && backdrop.id !== 'foundry';
    }
    updateStationDepth(camera);
    const useBloom = bloomEnabled && !liteMode && composer && composerOk;
    if (useBloom) {
      try {
        composer.render();
      } catch (err) {
        console.warn('[world3d] Composer failed; falling back to direct render:', err);
        composerOk = false;
        syncViewportBar();
        renderer.render(scene, camera);
        sceneDrawCalls = renderer.info.render.calls;
        sceneTriangles = renderer.info.render.triangles;
      }
    } else {
      renderer.render(scene, camera);
      sceneDrawCalls = renderer.info.render.calls;
      sceneTriangles = renderer.info.render.triangles;
    }

    frames++;
    const nowMs = performance.now();
    fpsCount++;
    if (fpsStart === 0) fpsStart = nowMs;
    const elapsed = nowMs - fpsStart;
    if (elapsed >= 400) {
      fps = Math.round((fpsCount * 1000) / elapsed);
      fpsCount = 0;
      fpsStart = nowMs;
    }

    if (!firstFrameDone) {
      firstFrameDone = true;
      if (resolveLocalReady) resolveLocalReady(controller);
      if (resolveGlobalReady) resolveGlobalReady(controller);
    }
  }

  /* --------------------------------------------------------------------------
     PUBLIC LIFECYCLE & RUNTIME API
     ------------------------------------------------------------------------ */
  function mount(targetHostEl, targetStageCanvas) {
    if (mounted) return controller;
    if (!targetHostEl) throw new Error('WorldRenderer3D.mount requires hostEl');

    hostEl = targetHostEl;
    stageCanvas = targetStageCanvas || hostEl.querySelector('#stage') || null;
    liteMode = isLiteFX();
    reducedMotion = prefersReducedMotion();
    bloomEnabled = !liteMode;

    // Create dedicated 3D viewport layer inside #stage-wrap behind #stage
    host3d = document.createElement('div');
    host3d.id = 'stage-3d-host';
    glCanvas = document.createElement('canvas');
    glCanvas.className = 'w3d-canvas';
    host3d.appendChild(glCanvas);

    bannerEl = document.createElement('div');
    bannerEl.className = 'w3d-banner';
    bannerEl.hidden = true;
    host3d.appendChild(bannerEl);

    mounted = true; // Allow dispose() to unwind a partial mount if WebGL initialization throws.
    hostEl.classList.add('sy-stage-3d');
    if (hostEl.firstChild) {
      hostEl.insertBefore(host3d, hostEl.firstChild);
    } else {
      hostEl.appendChild(host3d);
    }
    activeParentEl = hostEl;

    // Initialize WebGL2 renderer (throws cleanly if WebGL2 unavailable so world.js can fall back to 2D)
    const dpr = pixelRatio();
    renderer = new THREE.WebGLRenderer({
      canvas: glCanvas,
      antialias: !liteMode,
      powerPreference: 'high-performance',
      alpha: false,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(dpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.34;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x02040a);

    envRT = createStationEnvMap(renderer);
    scene.environment = envRT.texture;
    if ('environmentIntensity' in scene) {
      scene.environmentIntensity = 1.52;
    }

    const rect = hostEl.getBoundingClientRect();
    viewW = Math.max(1, Math.round(hostEl.clientWidth || rect.width || 840));
    viewH = Math.max(1, Math.round(hostEl.clientHeight || rect.height || 680));
    camera = new THREE.PerspectiveCamera(38, viewW / viewH, 0.1, 450);
    renderer.setSize(viewW, viewH, false);

    // Calibrated dark-industrial PBR lighting rig
    hemiLight = new THREE.HemisphereLight(0x98bde2, 0x263042, 0.80);
    scene.add(hemiLight);

    const shadowRes = liteMode ? 1024 : 2048;
    keyLight = new THREE.DirectionalLight(0xfff1de, 1.75);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = shadowRes;
    keyLight.shadow.mapSize.height = shadowRes;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.024;
    scene.add(keyLight);
    scene.add(keyLight.target);

    rimLight = new THREE.DirectionalLight(0x60ceff, 2.85);
    scene.add(rimLight);
    scene.add(rimLight.target);

    fillLight = new THREE.DirectionalLight(0x8db2dc, 0.80);
    scene.add(fillLight);
    scene.add(fillLight.target);

    hullFillLight = new THREE.DirectionalLight(0x9cb4d0, 1.18);
    scene.add(hullFillLight);
    scene.add(hullFillLight.target);

    initComposer(viewW, viewH);

    // Scene layers
    matLib = createMaterialLibrary(THREE, { renderer });
    skySurface = createSkySurface(THREE, scene);
    spaceBackdrop = createSpaceBackdrop(THREE);
    if (spaceBackdrop && spaceBackdrop.group) {
      scene.add(spaceBackdrop.group);
    }

    worldGroup = new THREE.Group();
    worldGroup.name = 'switchyard-world-group';
    propsGroup = new THREE.Group();
    propsGroup.name = 'switchyard-props-group';
    bodiesGroup = new THREE.Group();
    bodiesGroup.name = 'switchyard-bodies-group';
    scene.add(worldGroup, propsGroup, bodiesGroup);

    orchestration = createOrchestrationLayer(THREE, matLib);
    if (orchestration && orchestration.group) {
      scene.add(orchestration.group);
    }

    buildOverlay = createBuildOverlay3D(THREE, matLib);
    if (buildOverlay && buildOverlay.group) {
      buildOverlay.setVisible(false);
      scene.add(buildOverlay.group);
    }

    overlays = createOverlays3D(hostEl, inspect);
    const onOperations = ev => receiveOperations(ev.detail);
    document.addEventListener('sy:operations', onOperations);
    boundCleanups.push(() => document.removeEventListener('sy:operations', onOperations));
    receiveOperations(window.SwitchyardHQ?.current?.());
    buildViewportBar(hostEl);

    // Context loss & restore recovery
    const onContextLost = (ev) => {
      ev.preventDefault();
      contextLost = true;
      if (bannerEl) {
        bannerEl.textContent = 'WEBGL CONTEXT LOST · STANDING BY FOR RECOVERY';
        bannerEl.hidden = false;
      }
    };
    const onContextRestored = () => {
      contextLost = false;
      if (bannerEl) bannerEl.hidden = true;
      try {
        if (envRT) envRT.dispose();
        envRT = createStationEnvMap(renderer);
        scene.environment = envRT.texture;
        initComposer(viewW, viewH);
      } catch (err) {
        console.warn('[world3d] context restore warning:', err);
      }
      renderFrameNow();
    };
    glCanvas.addEventListener('webglcontextlost', onContextLost, false);
    glCanvas.addEventListener('webglcontextrestored', onContextRestored, false);

    // Window pointer listeners for right-drag orbit / middle-drag pan
    const onContextMenu = (ev) => {
      if (ev.target === stageCanvas || (ev.target && ev.target.classList && ev.target.classList.contains('refit-canvas'))) {
        ev.preventDefault();
      }
    };
    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    window.addEventListener('pointerup', onWindowPointerUp, { passive: true });
    window.addEventListener('blur', onWindowPointerUp);
    window.addEventListener('contextmenu', onContextMenu);
    boundCleanups.push(() => {
      glCanvas.removeEventListener('webglcontextlost', onContextLost, false);
      glCanvas.removeEventListener('webglcontextrestored', onContextRestored, false);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('blur', onWindowPointerUp);
      window.removeEventListener('contextmenu', onContextMenu);
    });

    // ResizeObserver on hostEl (prefer clientWidth/clientHeight to stay zoom- & bezel-aligned with world.js + overlays)
    try {
      resizeObserver = new ResizeObserver(() => {
        if (!mounted || buildMode) return;
        const r = hostEl.getBoundingClientRect();
        const w = hostEl.clientWidth || r.width;
        const h = hostEl.clientHeight || r.height;
        if (w > 1 && h > 1) resize(w, h);
      });
      resizeObserver.observe(hostEl);
    } catch (_) {}

    lastStepMs = performance.now();
    window.__SWITCHYARD_WORLD3D__ = controller;

    // Initialize Phase 3 terrain-3d & manifest-driven glb-loader cleanly
    initPhase3Modules();

    return controller;
  }

  function resize(w, h) {
    if (!mounted || !renderer || !camera) return;
    const nw = Math.max(1, Math.round(w));
    const nh = Math.max(1, Math.round(h));
    if (nw === viewW && nh === viewH && renderer.getPixelRatio() === pixelRatio()) return;
    viewW = nw;
    viewH = nh;
    const dpr = pixelRatio();
    camera.aspect = viewW / viewH;
    if (autoFit && camInitialized && viewW > 2 && viewH > 2) setCameraPreset(cameraPreset, { instant: true });
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(viewW, viewH, false);
    if (composer && composerOk) {
      composer.setPixelRatio(dpr);
      composer.setSize(viewW, viewH);
      if (bloomPass && bloomPass.resolution) {
        bloomPass.resolution.set(viewW, viewH);
      }
    }
  }

  function render(snapshot) {
    if (!mounted || disposed || !snapshot) return;
    lastSnapshot = snapshot;

    // Respect live litefx / reducedMotion toggles
    const nextLite = isLiteFX();
    const nextReduced = !!(snapshot.reducedMotion || prefersReducedMotion());
    if (liteMode !== nextLite || reducedMotion !== nextReduced) {
      liteMode = nextLite;
      reducedMotion = nextReduced;
      if (reducedMotion && cameraPreset === 'orbit') setCameraPreset('diorama');
      if (liteMode && composer) disposeComposer();
      if (!liteMode && !composer) initComposer(viewW, viewH);
      if (renderer.getPixelRatio() !== pixelRatio()) renderer.setPixelRatio(pixelRatio());
      syncViewportBar();
    }

    const nowMs = typeof snapshot.now === 'number' && snapshot.now > 0 ? snapshot.now : performance.now();
    const rawDt = typeof snapshot.dt === 'number' && snapshot.dt > 0
      ? (snapshot.dt > 1 ? snapshot.dt * 0.001 : snapshot.dt)
      : (nowMs - lastStepMs) * 0.001;
    const dt = clamp(rawDt || 0.016, 0.001, 0.08);
    lastStepMs = nowMs;

    if (snapshot.T) currentT = snapshot.T;

    // 1. Sync station geometry if geoVer changed
    if (snapshot.geo) {
      syncGeometry(snapshot.geo, snapshot.geoVer);
    }

    // Sync on a real change (including sky-to-sky), preserving a manual
    // terrain override between frames until the selection changes.
    if (snapshot.terrain || snapshot.backdrop) {
      const id = snapshot.terrain?.active ? snapshot.terrain.theme || snapshot.terrain.id : snapshot.backdrop || 'void';
      if (lastBackdropId !== id) {
        lastBackdropId = id;
        applyBackdrop(id);
      }
    }

    // 3. Awakening dark spotlight dim
    const nextDark = snapshot.awakening && typeof snapshot.awakening.wakeDark === 'number'
      ? snapshot.awakening.wakeDark
      : 0;
    if (Math.abs(nextDark - wakeDark) > 0.002) {
      applyWakeDark(nextDark);
    }

    // 4. Update camera & ambient animations
    if (stationMesh && typeof stationMesh.update === 'function') {
      stationMesh.update(dt, nowMs);
    }
    if (!reducedMotion && spaceBackdrop && typeof spaceBackdrop.update === 'function') {
      spaceBackdrop.update(dt, nowMs);
    }
    if (terrain3d && terrainActive && typeof terrain3d.update === 'function') {
      terrain3d.update(dt, nowMs);
    }

    // 5. Sync props & multi-agent crew bodies
    const ov = snapshot.overlays || {};
    const hoverPropId = (ov.hoverProp && ov.hoverProp.id) || (ov.hoverCap && ov.hoverCap.id) || (ov.hoverOutbox && ov.hoverOutbox.id) || null;
    syncProps(snapshot.props || (snapshot.geo && snapshot.geo.props) || [], dt, nowMs, hoverPropId);
    const hadCrew = bodyMap.size > 0;
    syncBodies(snapshot.bodies || [], currentT, dt, nowMs, ov.hoverAgent || null);
    if (hadCrew !== (bodyMap.size > 0)) syncViewportBar();
    if (followId) {
      // The selected specialist may gain or lose a body while following.
      // Retarget in place so the user's camera angle and zoom survive.
      if (inspectionEnabled()) followId = followSubject(bodyMap, operations.selectedId, snapshot.focusId);
      const subject = bodyMap.get(followId);
      if (subject) goalTarget.set(subject.wx, 0.58, subject.wz);
      else setCameraPreset('diorama');
    }
    stepCamera(dt);

    // 6. Update 3D orchestration layer (conveyors, crates, summon links, handoffs, sendTo arcs, flashes)
    if (orchestration && typeof orchestration.update === 'function') {
      orchestration.update(snapshot, dt, nowMs, reducedMotion);
    }

    foundry?.update(operations, nowMs, reducedMotion, hoveredLane);
    // 7. Render frame + projected DOM telemetry overlays
    renderFrameNow();
    if (!floorHidden()) updateOverlays(snapshot);
  }

  function updateOverlays(snapshot) {
    if (!overlays) return;
    const tilePixels = viewH / (2 * camSph.radius * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    const hq = inspectionEnabled();
    overlays.update(snapshot, projectWorldToScreen, viewW, viewH, crewNames, tilePixels,
      hq ? foundry?.bays : null, hq ? operations : null);
  }

  // Use the builder's measured library and workflow panel bounds. Shift
  // the projection itself so picking still uses the full canvas rectangle.
  function frameBuildArea(ins) {
    const width = Math.max(0.15, 1 - ins.l - ins.r);
    const top = ins.t + 56 / viewH;
    const height = Math.max(0.15, 1 - top - ins.b);
    const x = (ins.r - ins.l) * viewW / 2;
    const y = (ins.b - top) * viewH / 2;
    if (x === buildOffsetX && y === buildOffsetY && width === buildWidth && height === buildHeight &&
        camera.view?.fullWidth === viewW && camera.view?.fullHeight === viewH) return;
    buildWidth = width;
    buildHeight = height;
    buildOffsetX = x;
    buildOffsetY = y;
    camera.setViewOffset(viewW, viewH, x, y, viewW, viewH);
    barEl.style.left = (viewW / 2 - x) + 'px';
    barEl.style.top = (viewH * ins.t + 8) + 'px';
    buildFitRadius = computeFitRadius(currentBounds, 0.44, 1.07, 0);
    if (autoFit) setCameraPreset(cameraPreset);
  }

  function setBuildMode(on, buildState, buildHostEl) {
    if (!mounted || disposed) return;
    const nextOn = !!on;
    if (foundry) foundry.group.visible = !nextOn;
    const nowMs = performance.now();
    const dt = clamp((nowMs - lastStepMs) * 0.001, 0.001, 0.08);
    lastStepMs = nowMs;

    if (nextOn && !buildMode) {
      buildMode = true;
      controls.collapse();
      savedLiveCamera = {
        target: goalTarget.clone(),
        sph: goalSph.clone(),
        preset: cameraPreset, followId, autoFit,
      };
      if (overlays) overlays.setBuildMode(true);
      if (buildOverlay) buildOverlay.setVisible(true);

      // Reparent shared WebGL host into .refit-overlay behind .refit-canvas (zero context loss!)
      const targetParent = buildHostEl || document.querySelector('.refit-overlay');
      if (targetParent && host3d && host3d.parentNode !== targetParent) {
        targetParent.classList.add('sy-build-3d');
        targetParent.insertBefore(host3d, targetParent.firstChild);
        activeParentEl = targetParent;
        const r = targetParent.getBoundingClientRect();
        resize(targetParent.clientWidth || r.width || window.innerWidth, targetParent.clientHeight || r.height || window.innerHeight);
      }
      if (barEl && targetParent && barEl.parentNode !== targetParent) {
        targetParent.appendChild(barEl);
      }

      if (buildState && buildState.geo) {
        syncGeometry(buildState.geo, buildState.geoVer);
      }
      setCameraPreset('build', { instant: false });
    } else if (!nextOn && buildMode) {
      buildMode = false;
      buildWidth = buildHeight = 1;
      buildOffsetX = buildOffsetY = 0;
      camera.clearViewOffset();
      barEl.style.left = barEl.style.top = '';
      controls.collapse();
      if (buildOverlay) buildOverlay.setVisible(false);

      // Reparent shared WebGL host cleanly back into #stage-wrap BEFORE .refit-overlay unmounts
      if (hostEl && host3d && host3d.parentNode !== hostEl) {
        if (host3d.parentNode && host3d.parentNode.classList) {
          host3d.parentNode.classList.remove('sy-build-3d');
        }
        if (hostEl.firstChild) hostEl.insertBefore(host3d, hostEl.firstChild);
        else hostEl.appendChild(host3d);
        activeParentEl = hostEl;
        const r = hostEl.getBoundingClientRect();
        resize(hostEl.clientWidth || r.width || 840, hostEl.clientHeight || r.height || 680);
      }
      if (barEl && hostEl && barEl.parentNode !== hostEl) {
        hostEl.appendChild(barEl);
      }
      if (overlays) overlays.setBuildMode(false);

      if (savedLiveCamera) {
        goalTarget.copy(savedLiveCamera.target);
        goalSph.copy(savedLiveCamera.sph);
        followId = savedLiveCamera.followId;
        autoFit = savedLiveCamera.autoFit;
        cameraPreset = savedLiveCamera.preset || 'diorama';
        savedLiveCamera = null;
        if (autoFit) setCameraPreset(cameraPreset);
        syncViewportBar();
      }
      renderFrameNow();
      return;
    }

    if (buildMode) {
      // Ensure host size matches .refit-overlay if window resized while in Build Mode
      if (activeParentEl) {
        const r = activeParentEl.getBoundingClientRect();
        const w = activeParentEl.clientWidth || r.width;
        const h = activeParentEl.clientHeight || r.height;
        if (w > 1 && h > 1 && (Math.round(w) !== viewW || Math.round(h) !== viewH)) {
          resize(w, h);
        }
      }

      if (buildState) {
        if (buildState.insets) frameBuildArea(buildState.insets);
        if (buildState.activeTool) lastBuildTool = buildState.activeTool;
        if (buildState.geo) {
          syncGeometry(buildState.geo, buildState.geoVer);
          syncProps(buildState.geo.props || [], dt, nowMs, null);
        }
        if (buildOverlay && typeof buildOverlay.update === 'function') {
          buildOverlay.update(buildState, dt, nowMs);
        }
        // Keep conveyor belts & test-ride boxes animated during REFIT Build Mode!
        if (orchestration && typeof orchestration.update === 'function') {
          orchestration.update({
            geo: currentGeo,
            conveyor: {
              belts: buildState.belts || (currentGeo && currentGeo.belts) || [],
              beltLiveSet: buildState.beltLiveSet || null,
              boxes: buildState.boxes || [],
              ghostBoxes: buildState.ghostBoxes || [],
              queueJams: [],
              shippedPallets: [],
            },
            orchestration: {},
          }, dt, nowMs);
        }
      }

      // Render cleanly even while world.js's rAF loop is stopped (#26 item 1)
      stepCamera(dt);
      if (stationMesh && typeof stationMesh.update === 'function') stationMesh.update(dt, nowMs);
      if (!reducedMotion && spaceBackdrop && typeof spaceBackdrop.update === 'function') spaceBackdrop.update(dt, nowMs);
      if (terrain3d && terrainActive && typeof terrain3d.update === 'function') terrain3d.update(dt, nowMs);
      renderFrameNow();
    }
  }

  /* --------------------------------------------------------------------------
     RAYCASTING & COORDINATE PROJECTION
     ------------------------------------------------------------------------ */
  function setRayFromClient(clientX, clientY) {
    if (!glCanvas || !camera) return false;
    const rect = glCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_ndc, camera);
    return true;
  }

  function screenToWorldPx(clientX, clientY, T = currentT || 12) {
    if (!setRayFromClient(clientX, clientY)) return null;
    if (hitCachesDirty) rebuildHitCaches();

    // 1. Direct 3D Crew body hit -> returns floor center + bodyId (#26 item 2)
    if (bodyHitMeshes.length) {
      const bHits = _raycaster.intersectObjects(bodyHitMeshes, false);
      if (bHits.length) {
        const bodyId = bHits[0].object && bHits[0].object.userData ? bHits[0].object.userData.bodyId : null;
        const entry = bodyId ? bodyMap.get(bodyId) : null;
        if (entry) {
          const wx = entry.wx;
          const wz = entry.wz;
          return {
            x: wx * T,
            y: wz * T,
            tx: Math.floor(wx),
            ty: Math.floor(wz),
            wx,
            wz,
            propId: null,
            bodyId,
          };
        }
      }
    }

    // 2. Direct 3D Prop mesh hit -> returns prop footprint center + propId (#26 item 2)
    if (propHitMeshes.length) {
      const pHits = _raycaster.intersectObjects(propHitMeshes, false);
      if (pHits.length) {
        const propId = pHits[0].object && pHits[0].object.userData ? pHits[0].object.userData.propId : null;
        const entry = propId ? propMap.get(propId) : null;
        if (entry && entry.doc) {
          const wx = entry.doc.x + (entry.doc.w || 1) * 0.5;
          const wz = entry.doc.y + (entry.doc.h || 1) * 0.5;
          return {
            x: wx * T,
            y: wz * T,
            tx: Math.floor(wx),
            ty: Math.floor(wz),
            wx,
            wz,
            propId,
            bodyId: null,
          };
        }
      }
    }

    // The apron lies outside the editable floor. Crew and desks always win.
    const bay = inspectionEnabled() && foundry?.pick(_raycaster.ray);
    if (bay) return { x: bay.x * T, y: bay.z * T, tx: Math.floor(bay.x), ty: Math.floor(bay.z),
      wx: bay.x, wz: bay.z, lane: bay.id, agentId: bay.agent?.id };

    // 3. Station floorPickMesh -> exact tile intersection
    if (stationMesh && stationMesh.floorPickMesh) {
      const fHits = _raycaster.intersectObject(stationMesh.floorPickMesh, true);
      if (fHits.length) {
        const pt = fHits[0].point;
        return {
          x: pt.x * T,
          y: pt.z * T,
          tx: Math.floor(pt.x),
          ty: Math.floor(pt.z),
          wx: pt.x,
          wz: pt.z,
          propId: null,
          bodyId: null,
        };
      }
    }

    // 4. Infinite y = 0 floor plane fallback
    if (_raycaster.ray.intersectPlane(_floorPlane, _v3)) {
      return {
        x: _v3.x * T,
        y: _v3.z * T,
        tx: Math.floor(_v3.x),
        ty: Math.floor(_v3.z),
        wx: _v3.x,
        wz: _v3.z,
        propId: null,
        bodyId: null,
      };
    }
    return null;
  }

  function screenToWorldTile(clientX, clientY) {
    if (!setRayFromClient(clientX, clientY)) return null;
    if (hitCachesDirty) rebuildHitCaches();

    // In REFIT selection/delete/copy/belt modes, clicking tall 3D prop meshes selects that prop cleanly
    const pickPropMode =
      !buildMode ||
      lastBuildTool === 'select' ||
      lastBuildTool === 'reclaim' ||
      lastBuildTool === 'dupe' ||
      lastBuildTool === 'belt';

    if (pickPropMode && propHitMeshes.length) {
      const pHits = _raycaster.intersectObjects(propHitMeshes, false);
      if (pHits.length) {
        const propId = pHits[0].object && pHits[0].object.userData ? pHits[0].object.userData.propId : null;
        const entry = propId ? propMap.get(propId) : null;
        if (entry && entry.doc) {
          const wx = entry.doc.x + (entry.doc.w || 1) * 0.5;
          const wz = entry.doc.y + (entry.doc.h || 1) * 0.5;
          return {
            tx: entry.doc.x,
            ty: entry.doc.y,
            wx,
            wz,
            propId,
          };
        }
      }
    }

    if (_raycaster.ray.intersectPlane(_floorPlane, _v3)) {
      const tile = worldToTile(_v3.x, _v3.z);
      return {
        tx: tile.tx,
        ty: tile.ty,
        wx: _v3.x,
        wz: _v3.z,
        propId: null,
      };
    }
    return null;
  }

  function worldPxToScreen(px, py, elev = 0) {
    const T = currentT || 12;
    return projectWorldToScreen(Number(px) / T, Number(elev) || 0, Number(py) / T);
  }

  function setCutaway(mode) {
    const s = String(mode || 'smart').toLowerCase().trim();
    cutawayMode = s === 'low' ? 'low' : s === 'full' ? 'full' : 'smart';
    if (stationMesh && typeof stationMesh.setCutawayMode === 'function') {
      stationMesh.setCutawayMode(cutawayMode);
    }
    syncViewportBar();
    renderFrameNow();
    return cutawayMode;
  }

  function setBloom(on) {
    bloomEnabled = !!on;
    syncViewportBar();
    renderFrameNow();
    return bloomEnabled;
  }

  function renderStill(maxPx) {
    if (!mounted || !glCanvas || !renderer || contextLost) return null;
    applyCameraImmediately();
    renderFrameNow({ capture: true });

    const cap = clamp(Number(maxPx) || 1600, 320, 2400);
    const srcW = glCanvas.width || viewW;
    const srcH = glCanvas.height || viewH;
    const scale = Math.min(1, cap / Math.max(srcW, srcH, 1));
    const outW = Math.max(1, Math.round(srcW * scale));
    const outH = Math.max(1, Math.round(srcH * scale));

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const g = out.getContext('2d');
    if (!g) return null;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(glCanvas, 0, 0, outW, outH);

    const sx = outW / Math.max(1, viewW);
    const sy = outH / Math.max(1, viewH);
    const bodies = [];
    for (const entry of bodyMap.values()) {
      const pt = projectWorldToScreen(entry.wx, 0.55, entry.wz);
      if (!pt.visible) continue;
      bodies.push({
        agentId: String(entry.id || ''),
        name: String((entry.data && entry.data.name) || entry.id || ''),
        x: Math.round(pt.x * sx),
        y: Math.round(pt.y * sy),
        working: !!(entry.data && entry.data.working),
      });
    }

    return {
      canvas: out,
      width: outW,
      height: outH,
      bodies,
      scale,
    };
  }

  function countMeshes() {
    if (!scene) return 0;
    let n = 0;
    scene.traverse((obj) => {
      if (obj.isMesh) n++;
    });
    return n;
  }

  function stats() {
    return {
      ready: firstFrameDone,
      mounted,
      buildMode,
      frames,
      fps,
      drawCalls: sceneDrawCalls || (renderer ? renderer.info.render.calls : 0),
      triangles: sceneTriangles || (renderer ? renderer.info.render.triangles : 0),
      geometries: renderer ? renderer.info.memory.geometries : 0,
      textures: renderer ? renderer.info.memory.textures : 0,
      meshCount: countMeshes(),
      propCount: propMap.size,
      bodyCount: bodyMap.size,
      handoffs: orchestration?.stats(),
      stations: foundry?.bays.map(b => ({ id: b.id, status: b.status, x: b.x, z: b.z })) || [],
      cutaway: cutawayMode,
      cameraPreset, followId, crewNames, radius: camSph.radius,
      bloom: bloomEnabled && !liteMode && composerOk,
      liteMode,
      reducedMotion,
      terrainActive,
      terrainTheme,
      backdrop: backdrop.id,
      skyReady: !backdrop.sky || !spaceBackdrop?.group.visible,
      bounds: currentBounds,
    };
  }

  function unmount() {
    if (!mounted) return;
    if (buildMode) setBuildMode(false);
    mounted = false;

    for (const fn of boundCleanups) {
      try { fn(); } catch (_) {}
    }
    boundCleanups.length = 0;

    if (resizeObserver) {
      try { resizeObserver.disconnect(); } catch (_) {}
      resizeObserver = null;
    }

    if (hostEl) hostEl.classList.remove('sy-stage-3d');
    if (host3d && host3d.parentNode) host3d.parentNode.removeChild(host3d);
    controls?.dispose();
    controls = null;
    if (overlays && typeof overlays.dispose === 'function') overlays.dispose();
    overlays = null;
    host3d = null;
    barEl = null;
    bannerEl = null;
    activeParentEl = null;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    unmount();

    for (const id of Array.from(propMap.keys())) removePropEntry(id);
    for (const id of Array.from(bodyMap.keys())) removeBodyEntry(id);

    if (stationMesh && typeof stationMesh.dispose === 'function') stationMesh.dispose();
    foundry?.dispose();
    foundry = null;
    skySurface?.dispose();
    skySurface = null;
    if (spaceBackdrop && typeof spaceBackdrop.dispose === 'function') spaceBackdrop.dispose();
    if (orchestration && typeof orchestration.dispose === 'function') orchestration.dispose();
    if (buildOverlay && typeof buildOverlay.dispose === 'function') buildOverlay.dispose();
    if (terrain3d && typeof terrain3d.dispose === 'function') terrain3d.dispose();
    if (glbRegistry && typeof glbRegistry.dispose === 'function') glbRegistry.dispose();
    if (matLib && typeof matLib.dispose === 'function') matLib.dispose();
    disposeComposer();
    if (envRT && typeof envRT.dispose === 'function') envRT.dispose();
    if (renderer && typeof renderer.dispose === 'function') renderer.dispose();

    stationMesh = null;
    spaceBackdrop = null;
    orchestration = null;
    buildOverlay = null;
    terrain3d = null;
    glbRegistry = null;
    matLib = null;
    composer = null;
    envRT = null;
    renderer = null;
    scene = null;
    camera = null;

    if (typeof window !== 'undefined' && window.__SWITCHYARD_WORLD3D__ === controller) {
      delete window.__SWITCHYARD_WORLD3D__;
    }
  }

  const controller = {
    ready: localReadyPromise,
    mount,
    unmount,
    resize,
    syncGeometry,
    render,
    setBuildMode,
    buildZoom: () => buildFitRadius / goalSph.radius,
    inspect,
    screenToWorldPx,
    screenToWorldTile,
    worldPxToScreen,
    handleWheel,
    handlePointerDown,
    panByScreenDelta,
    orbitByScreenDelta,
    zoomByFactor,
    fitCamera,
    focusWorldPx,
    followBody,
    setCameraPreset,
    setCutaway,
    setBloom,
    setBackdrop,
    setTerrain,
    attachTerrain,
    attachGLBRegistry,
    renderStill,
    stats,
    dispose,
  };

  return controller;
}

export const WorldRenderer3D = {
  isRequested,
  setPreference,
  ready: globalReadyPromise,
  create: createWorldRenderer3D,
};

export { isRequested, setPreference, createWorldRenderer3D as create };

if (typeof window !== 'undefined') {
  window.WorldRenderer3D = WorldRenderer3D;
  if (typeof document !== 'undefined') document.body?.classList.toggle('sy-wants-3d', isRequested());
  try {
    window.dispatchEvent(new CustomEvent('switchyard:world3d-ready', { detail: WorldRenderer3D }));
  } catch (_) {}
}
