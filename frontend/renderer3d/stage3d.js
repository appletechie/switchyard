/* SWITCHYARD — renderer3d/stage3d.js : Interactive Real-Time 3D Three.js stage
   integrator, dark-industrial PBR lighting rig, WorldModel bridge, live Cadet &
   multi-agent orchestration showcase, planetary terrain switcher, and dark-chrome HUD driver. */

import * as THREE from '../vendor/three/three.module.min.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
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
import { createTerrain3D, normalizeTerrainTheme } from './terrain-3d.js';
import { createOverlays3D } from './overlays-3d.js';

const THEME_CLASSES = ['theme-amber', 'theme-cyan', 'theme-green'];
const THEME_HEX = {
  amber: 0xffaa33,
  cyan: 0x4ecedd,
  green: 0x3dff70,
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function normalizeTheme(name) {
  const s = String(name || '').toLowerCase().trim();
  if (s === 'cyan' || s === 'blue') return 'cyan';
  if (s === 'green') return 'green';
  return 'amber';
}

function normalizeLayout(name) {
  const s = String(name || '').toLowerCase().trim();
  if (s === 'orchestration' || s === 'orch' || s === 'live' || s === 'factory') return 'orchestration';
  if (s === 'multi' || s === 'multi-room' || s === 'multiroom') return 'multi';
  return 'starter';
}

function normalizeTerrain(name) {
  if (name == null) return null;
  const s = String(name).toLowerCase().trim();
  if (!s || s === 'space' || s === 'void' || s === 'none' || s === 'off' || s === 'orbit') return null;
  return normalizeTerrainTheme(s);
}

function normalizePreset(name) {
  const s = String(name || '').toLowerCase().trim();
  if (s === 'overhead' || s === 'top') return 'overhead';
  if (s === 'desk' || s === 'closeup' || s === 'workstation') return 'desk';
  if (s === 'orbit' || s === 'turntable') return 'orbit';
  return 'diorama';
}

function normalizeCutaway(mode) {
  const s = String(mode || '').toLowerCase().trim();
  if (s === 'low') return 'low';
  if (s === 'full' || s === 'high') return 'full';
  return 'smart';
}

/* ============================================================================
   1. PROCEDURAL DARK-INDUSTRIAL PBR ENVIRONMENT MAP (PMREM)
   Gives brushed gunmetal, dark steel, brass trim, and obsidian visors crisp
   directional specular reflections instead of reflecting pitch black void.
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

  // Overhead cool orbital skylight strip (restrained so horizontal decks stay rich dark charcoal)
  addPanel(0xd8ecff, 1.65, [0, 12, 2], [Math.PI / 2, 0, 0], 16, 6);
  // Low-horizon front-left & front-right steel/amber strips (illuminate vertical bulkhead ribs & hull armor)
  addPanel(0x9bc4ec, 1.75, [-11, 5.2, 8], [Math.PI / 6, Math.PI / 4, 0], 13, 5.5);
  addPanel(0xffb45c, 1.85, [11, 4.2, 8], [Math.PI / 6, -Math.PI / 3, 0], 11, 5);
  addPanel(0x88b4dc, 1.35, [0, 3.6, 13], [Math.PI / 10, Math.PI, 0], 16, 4.5);
  // Cool cyan rim light panel (separates visor & rear silhouette)
  addPanel(0x4ecedd, 1.9, [8, 6.5, -12], [-Math.PI / 5, Math.PI, 0], 14, 5);
  // Low slate-steel bounce so underside keel trusses & shadows stay legible
  addPanel(0x2e3c52, 1.05, [0, -9, 0], [-Math.PI / 2, 0, 0], 26, 26);

  const envRT = pmrem.fromScene(envScene, 0.04);
  for (const d of disposables) d.dispose();
  pmrem.dispose();
  return envRT;
}

/* ============================================================================
   2. WORLDMODEL LAYOUT BUILDERS (STARTER & MULTI-ROOM)
   ========================================================================== */
function buildStationForLayout(layoutName) {
  const WM = typeof WorldModel !== 'undefined' ? WorldModel : window.WorldModel;
  if (!WM) throw new Error('WorldModel global not found — ensure app/worldmodel.js loads before stage3d.js');

  const station = WM.create(WM.starterDoc());

  if (layoutName === 'orchestration') {
    // Showcase HOME + OPS HALL + RESEARCH LAB with full 3-agent orchestration & live conveyor assembly line
    station.addProp({ t: 'missionboard', x: 6, y: 0, w: 2, h: 1, block: true });
    station.addProp({ t: 'trophycase', x: 11, y: 0, w: 2, h: 1, block: true });

    station.placeHallway({
      name: 'OPS HALL',
      rect: { x1: 18, y1: 4, x2: 21, y2: 6 },
    });

    station.addRoom({
      name: 'RESEARCH LAB',
      kind: 'lab',
      floorStyle: 'cobalt',
      floorMat: 'tile',
      rect: { x1: 22, y1: 1, x2: 35, y2: 9 },
    });

    const orchProps = [
      { t: 'desk', x: 26, y: 2, w: 2, h: 1, block: true, agentId: 'nova' },
      { t: 'comms_dish', x: 31, y: 2, w: 2, h: 2, block: true },
      { t: 'connector_portal', x: 23, y: 2, w: 1, h: 1, block: true },
      { t: 'war_intelcab', x: 34, y: 2, w: 1, h: 2, block: true },
      { t: 'gigs_servercart', x: 23, y: 4, w: 1, h: 1, block: true },
      { t: 'intake', x: 23, y: 6, w: 2, h: 2, block: true, label: 'LINE ALPHA' },
      { t: 'filter', x: 26, y: 7, w: 1, h: 1, block: false },
      { t: 'bay', x: 28, y: 6, w: 2, h: 2, block: true, agentId: 'nova', role: 'RESEARCHER' },
      { t: 'outbox', x: 32, y: 6, w: 2, h: 2, block: true },
      { t: 'plant', x: 34, y: 8, w: 1, h: 1, block: false },
    ];
    for (const op of orchProps) {
      station.addProp(op);
    }

    // Connected conveyor line: INTAKE (23..24,6..7) -> belts (25..27,7) through FILTER (26,7) -> BAY (28..29,6..7) -> belts (30..31,7) -> OUTBOX (32..33,6..7)
    const beltCoords = [
      [25, 7, 'E'],
      [26, 7, 'E'],
      [27, 7, 'E'],
      [30, 7, 'E'],
      [31, 7, 'E'],
    ];
    for (const [bx, by, dir] of beltCoords) {
      station.setBelt(bx, by, dir);
    }
  } else if (layoutName === 'multi') {
    // East corridor connecting HOME (0..17, 0..10) to RESEARCH LAB
    station.placeHallway({
      name: 'OPS HALL',
      rect: { x1: 18, y1: 4, x2: 22, y2: 6 },
    });

    // East Research Lab (distinct cobalt tile floor)
    station.addRoom({
      name: 'RESEARCH LAB',
      kind: 'lab',
      floorStyle: 'cobalt',
      floorMat: 'tile',
      rect: { x1: 23, y1: 1, x2: 33, y2: 9 },
    });

    // South corridor connecting HOME to OPS BAY
    station.placeHallway({
      name: 'DOCK HALL',
      rect: { x1: 6, y1: 11, x2: 8, y2: 13 },
    });

    // South Ops Foundry Bay (distinct rust tread floor)
    station.addRoom({
      name: 'OPS BAY',
      kind: 'factory',
      floorStyle: 'rust',
      floorMat: 'tread',
      rect: { x1: 2, y1: 14, x2: 14, y2: 20 },
    });

    // Furnish RESEARCH LAB
    const multiProps = [
      { t: 'desk', x: 27, y: 2, w: 2, h: 1, block: true },
      { t: 'comms_dish', x: 30, y: 2, w: 2, h: 2, block: true },
      { t: 'gigs_servercart', x: 24, y: 2, w: 1, h: 1, block: true },
      { t: 'war_intelcab', x: 31, y: 6, w: 1, h: 2, block: true },
      { t: 'bay', x: 27, y: 6, w: 2, h: 2, block: true },
      { t: 'plant', x: 24, y: 8, w: 1, h: 1, block: false },
      // Furnish OPS BAY
      { t: 'bay', x: 4, y: 15, w: 2, h: 2, block: true },
      { t: 'workbench', x: 9, y: 15, w: 2, h: 1, block: true },
      { t: 'gigs_servercart', x: 12, y: 15, w: 1, h: 1, block: true },
      { t: 'couch', x: 4, y: 18, w: 2, h: 1, block: true },
      { t: 'plant', x: 13, y: 19, w: 1, h: 1, block: false },
    ];
    for (const mp of multiProps) {
      station.addProp(mp);
    }
  }

  return station;
}

/* ============================================================================
   3. DESTINATION FLOOR PULSE RING
   ========================================================================== */
function createDestinationMarker() {
  const group = new THREE.Group();
  group.visible = false;

  const outerGeo = new THREE.RingGeometry(0.30, 0.39, 32);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: THEME_HEX.amber,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    toneMapped: false,
  });
  const outerRing = new THREE.Mesh(outerGeo, outerMat);

  const innerGeo = new THREE.RingGeometry(0.11, 0.16, 24);
  innerGeo.rotateX(-Math.PI / 2);
  const innerMat = new THREE.MeshBasicMaterial({
    color: THEME_HEX.amber,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
    toneMapped: false,
  });
  const innerRing = new THREE.Mesh(innerGeo, innerMat);

  const pulseGeo = new THREE.RingGeometry(0.38, 0.44, 32);
  pulseGeo.rotateX(-Math.PI / 2);
  const pulseMat = new THREE.MeshBasicMaterial({
    color: THEME_HEX.amber,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    toneMapped: false,
  });
  const pulseRing = new THREE.Mesh(pulseGeo, pulseMat);

  group.add(outerRing, innerRing, pulseRing);
  group.position.y = 0.022;

  let active = false;
  let fadeTimer = 0;

  return {
    group,
    showAt(wx, wz) {
      group.position.set(wx, 0.022, wz);
      group.visible = true;
      active = true;
      fadeTimer = 0;
    },
    fadeOut() {
      active = false;
      fadeTimer = 0.55;
    },
    setColor(hex) {
      outerMat.color.setHex(hex);
      innerMat.color.setHex(hex);
      pulseMat.color.setHex(hex);
    },
    update(dt, now) {
      if (!group.visible) return;
      let alpha = 1;
      if (!active) {
        fadeTimer -= dt;
        if (fadeTimer <= 0) {
          group.visible = false;
          return;
        }
        alpha = clamp(fadeTimer / 0.55, 0, 1);
      }
      const wave = (now * 1.45) % 1;
      pulseRing.scale.setScalar(0.85 + wave * 0.72);
      pulseMat.opacity = (1 - wave) * 0.52 * alpha;
      outerMat.opacity = (0.78 + Math.sin(now * 6) * 0.14) * alpha;
      innerMat.opacity = 0.65 * alpha;
      innerRing.rotation.y = now * 1.4;
    },
    dispose() {
      outerGeo.dispose();
      outerMat.dispose();
      innerGeo.dispose();
      innerMat.dispose();
      pulseGeo.dispose();
      pulseMat.dispose();
    },
  };
}

/* ============================================================================
   4. MAIN STAGE INITIALIZATION
   ========================================================================== */
function initStage3D() {
  const stageWrap = document.getElementById('stage-wrap');
  const canvas = document.getElementById('stage-canvas');
  const camReadoutEl = document.getElementById('hud-cam-readout');
  const statsPillEl = document.getElementById('hud-stats-pill');
  const cadetBadgeEl = document.getElementById('cadet-badge');
  const cadetBadgeTextEl = document.getElementById('cadet-badge-text');
  const propNameplateEl = document.getElementById('prop-nameplate');
  const propNameplateTitleEl = document.getElementById('prop-nameplate-title');
  const propNameplateCapEl = document.getElementById('prop-nameplate-cap');
  const bannerEl = document.getElementById('stage-banner');

  if (!canvas || !stageWrap) {
    throw new Error('Missing #stage-canvas or #stage-wrap in 3d-prototype.html');
  }

  // Ready promise resolved once the first rendered frame completes
  let resolveReady;
  let isReady = false;
  const readyPromise = new Promise((res) => {
    resolveReady = res;
  });

  // WebGL2 Renderer
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x04070d);

  // Environment IBL reflections for gunmetal, steel, brass, and visor
  let envRT = createStationEnvMap(renderer);
  scene.environment = envRT.texture;
  if ('environmentIntensity' in scene) {
    scene.environmentIntensity = 1.12;
  }

  // Perspective camera tuned for crisp architectural miniature feel (far=450 covers 165u space dome)
  const initRect = stageWrap.getBoundingClientRect();
  const initW = Math.max(1, Math.round(initRect.width || window.innerWidth));
  const initH = Math.max(1, Math.round(initRect.height || window.innerHeight));
  const camera = new THREE.PerspectiveCamera(38, initW / initH, 0.1, 450);
  renderer.setSize(initW, initH, false);

  // OrbitControls: right-drag orbits, left-drag pans (clicks handled separately), scroll zooms
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.085;
  controls.minDistance = 2.8;
  controls.maxDistance = 58;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = Math.PI * 0.56;
  controls.screenSpacePanning = false;
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.PAN,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.ROTATE,
  };

  // Base 3-point + low-angle vertical-wall fill lighting rig
  const hemiLight = new THREE.HemisphereLight(0x98bde2, 0x263042, 0.80);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff1de, 1.75);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.width = 2048;
  keyLight.shadow.mapSize.height = 2048;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.024;
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 90;
  scene.add(keyLight);
  scene.add(keyLight.target);

  const rimLight = new THREE.DirectionalLight(0x6ad4f8, 1.02);
  scene.add(rimLight);
  scene.add(rimLight.target);

  // Low-angle south-front fills lift vertical bulkhead ribs & exterior hull armor without washing out the floor
  const fillLight = new THREE.DirectionalLight(0x8db2dc, 0.80);
  scene.add(fillLight);
  scene.add(fillLight.target);

  const hullFillLight = new THREE.DirectionalLight(0x9cb4d0, 0.42);
  scene.add(hullFillLight);
  scene.add(hullFillLight.target);

  // Post-processing: EffectComposer + RenderPass + selective UnrealBloomPass + OutputPass
  let composer = null;
  let bloomPass = null;
  let composerOk = false;

  function initComposer(w, h) {
    if (composer && typeof composer.dispose === 'function') {
      try { composer.dispose(); } catch (_) {}
    }
    composer = null;
    bloomPass = null;
    composerOk = false;
    try {
      const comp = new EffectComposer(renderer);
      comp.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      comp.setSize(w, h);
      const renderPass = new RenderPass(scene, camera);
      const origRenderPass = renderPass.render.bind(renderPass);
      renderPass.render = function wrappedSceneRender(...args) {
        origRenderPass(...args);
        state.sceneDrawCalls = renderer.info.render.calls;
        state.sceneTriangles = renderer.info.render.triangles;
      };
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        0.28, // selective restrained bloom strength
        0.40, // clean phosphor radius
        0.84  // high luminance threshold so dark gunmetal stays sharp
      );
      const outputPass = new OutputPass();
      comp.addPass(renderPass);
      comp.addPass(bloom);
      comp.addPass(outputPass);
      composer = comp;
      bloomPass = bloom;
      composerOk = true;
    } catch (err) {
      console.warn('[stage3d] EffectComposer unavailable, falling back to direct render:', err);
      composer = null;
      bloomPass = null;
      composerOk = false;
    }
  }
  initComposer(initW, initH);

  // Shared PBR material library (pass renderer for max anisotropy) & 3D deep-space backdrop
  const matLib = createMaterialLibrary(THREE, { renderer });
  const spaceBackdrop = createSpaceBackdrop(THREE);
  if (spaceBackdrop && spaceBackdrop.group) {
    scene.add(spaceBackdrop.group);
  }

  // Phase 3 planetary terrain layer (toggled via TERRAIN dock or API setTerrain)
  const terrain3d = createTerrain3D(THREE, matLib);
  if (terrain3d && terrain3d.group) {
    terrain3d.setVisible(false);
    scene.add(terrain3d.group);
  }

  // Phase 2/3 live orchestration machinery layer (conveyors, crates, summon links, handoffs)
  const orchestration = createOrchestrationLayer(THREE, matLib);
  if (orchestration && orchestration.group) {
    orchestration.group.visible = false;
    scene.add(orchestration.group);
  }

  // Projected multi-agent DOM telemetry plates for Orchestration showcase
  const overlays3d = createOverlays3D(stageWrap);

  // Destination ring marker
  const destMarker = createDestinationMarker();
  scene.add(destMarker.group);

  // Cadet 3D character (persists across starter & multi-room layout rebuilds)
  const cadet = createCadet3D(THREE, matLib);
  scene.add(cadet.group);

  // Mutable stage state
  const state = {
    layout: 'starter',
    theme: 'amber',
    terrain: null,       // null ('space') | 'forest' | 'moon' | 'mars' | 'ice' | 'volcanic' | 'ocean' | 'city'
    terrainAppliedKey: '',
    cutaway: 'smart',
    cameraPreset: 'diorama',
    fx: {
      bloom: true,
      scanlines: false,
      idleSaver: false,
    },
    station: null,
    geo: null,
    stationMesh: null,
    bounds: { minX: 3, maxX: 21, minZ: 3, maxZ: 14, centerX: 12, centerZ: 8.5, width: 18, depth: 11 },
    props: [],           // array of { doc, obj, hitMeshes, workLight, baseLightIntensity, heat }
    propById: new Map(), // propId -> entry
    propHitMeshes: [],
    fixtureLights: [],
    orchCrew: [],        // 3 crew rigs in 'orchestration' layout: [{ id, name, role, skin, color, isHero, rig, x, z, yaw, pose, deskId, awaiting, activityPlate }]
    orchStartMs: performance.now(),
    orchSnapshot: null,
    orchLookupVex: false,
    dynamicGroup: new THREE.Group(),
    hoveredPropId: null,
    pinnedHoverId: null, // set via API hoverProp(id)
    contextLost: false,
    frames: 0,
    fps: 60,
    sceneDrawCalls: 0,
    sceneTriangles: 0,
    lastActivityAt: performance.now(),
    lastRenderAt: 0,
  };
  scene.add(state.dynamicGroup);

  // Smooth camera transition state
  const camAnim = {
    active: false,
    goalPos: new THREE.Vector3(),
    goalTarget: new THREE.Vector3(),
    orbitAngle: -0.62,
    orbitRadius: 16,
    orbitHeight: 11,
  };

  // Live Cadet simulation state
  const sim = {
    mode: 'idle',        // 'idle' | 'walk' | 'work' | 'lookup'
    x: 11.5,
    z: 7.5,
    yaw: 0,
    path: [],            // array of { x, y } tile waypoints
    pathIdx: 0,
    speed: 2.65,
    pendingWorkPropId: null,
    activeWorkPropId: null,
    seatGoal: null,      // { wx, wz, yaw, propId }
    idleTimer: 0,
    nextWanderSec: 14,
    pointerWorld: null,
    lastRoomName: 'HOME',
  };

  // Scratch vectors to avoid per-frame allocations
  const _v3 = new THREE.Vector3();
  const _v3b = new THREE.Vector3();
  const _box3 = new THREE.Box3();
  const _raycaster = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  function markActivity() {
    state.lastActivityAt = performance.now();
  }

  /* --------------------------------------------------------------------------
     STATION HELPERS: desk seat lookup, room name, camera framing
     ------------------------------------------------------------------------ */
  function findPrimaryDesk() {
    if (!state.props.length) return null;
    // Prefer a desk inside the spawn room (HOME)
    const spawnId = state.station && state.station.spawnRoomId ? state.station.spawnRoomId() : null;
    if (spawnId && state.geo) {
      const inHome = state.props.find((entry) => {
        if (entry.doc.t !== 'desk') return false;
        const zid = state.geo.zoneGrid[state.geo.idx(entry.doc.x, entry.doc.y)];
        return zid === spawnId;
      });
      if (inHome) return inHome;
    }
    return state.props.find((entry) => entry.doc.t === 'desk') || state.props[0];
  }

  function computeDeskSeat(propEntry) {
    const p = propEntry.doc;
    const geo = state.geo;
    const rot = (p.r || 0) & 3;
    const w = p.w || 1;
    const h = p.h || 1;

    // Front direction in tile space based on quarter turns clockwise from +Z (south)
    // r=0: front +Z (0, +1); r=1: front -X (-1, 0); r=2: front -Z (0, -1); r=3: front +X (+1, 0)
    const frontDirs = [
      { dx: 0, dz: 1, faceYaw: Math.PI },
      { dx: -1, dz: 0, faceYaw: Math.PI / 2 },
      { dx: 0, dz: -1, faceYaw: 0 },
      { dx: 1, dz: 0, faceYaw: -Math.PI / 2 },
    ];
    const dir = frontDirs[rot];
    const cx = p.x + w / 2;
    const cz = p.y + h / 2;

    // Candidate walkable seat tiles immediately in front of the desk
    const candidates = [];
    if (dir.dz !== 0) {
      const sy = dir.dz > 0 ? p.y + h : p.y - 1;
      for (let sx = p.x; sx < p.x + w; sx++) {
        candidates.push({ tx: sx, ty: sy });
      }
    } else {
      const sx = dir.dx > 0 ? p.x + w : p.x - 1;
      for (let sy = p.y; sy < p.y + h; sy++) {
        candidates.push({ tx: sx, ty: sy });
      }
    }

    let seatTile = candidates.find((c) => geo && geo.walkable(c.tx, c.ty)) || candidates[0];
    if (!seatTile || (geo && !geo.walkable(seatTile.tx, seatTile.ty))) {
      // Fallback: nearest walkable tile in a 1-tile ring around the desk
      for (let dy = -1; dy <= h; dy++) {
        for (let dx = -1; dx <= w; dx++) {
          const tx = p.x + dx;
          const ty = p.y + dy;
          if (geo && geo.walkable(tx, ty)) {
            seatTile = { tx, ty };
            break;
          }
        }
        if (seatTile && geo.walkable(seatTile.tx, seatTile.ty)) break;
      }
    }

    // Exact seated world coordinates aligned with the desk's paired chair
    const seatDist = (dir.dz !== 0 ? h / 2 : w / 2) + 0.30;
    let wx = cx + dir.dx * seatDist;
    let wz = cz + dir.dz * seatDist;
    let seatYaw = dir.faceYaw;

    // Prefer the prop's exact local seatAnchor when exported (e.g. desk swivel chair)
    if (propEntry.obj && propEntry.obj.seatAnchor) {
      const sa = propEntry.obj.seatAnchor;
      propEntry.obj.group.updateMatrixWorld(true);
      _v3.set(sa.x || 0, 0, sa.z || 0).applyMatrix4(propEntry.obj.group.matrixWorld);
      wx = _v3.x;
      wz = _v3.z;
      if (typeof sa.facingYaw === 'number') {
        const propYaw = -(rot * Math.PI) / 2;
        seatYaw = propYaw + sa.facingYaw;
      }
    }

    return {
      tx: seatTile ? seatTile.tx : Math.floor(wx),
      ty: seatTile ? seatTile.ty : Math.floor(wz),
      wx,
      wz,
      yaw: seatYaw,
      propId: p.id,
    };
  }

  function findInitialSpawnTile(geo) {
    const desk = findPrimaryDesk();
    if (desk) {
      // Spawn cleanly in open space a couple tiles south-front of the desk
      const prefX = Math.floor(desk.doc.x + (desk.doc.w || 2) / 2);
      const prefY = desk.doc.y + (desk.doc.h || 1) + 3;
      const spiral = [
        [0, 0], [-1, 0], [1, 0], [0, 1], [0, -1], [-1, 1], [1, 1], [-2, 0], [2, 0], [0, 2],
      ];
      for (const [dx, dy] of spiral) {
        if (geo.walkable(prefX + dx, prefY + dy)) {
          return { tx: prefX + dx, ty: prefY + dy };
        }
      }
    }
    // Fallback: center of spawn room
    const spawnId = state.station && state.station.spawnRoomId ? state.station.spawnRoomId() : geo.ROOM_IDS[0];
    const z = geo.zones[spawnId];
    if (z) {
      const cx = Math.floor((z.x1 + z.x2) / 2);
      const cy = Math.floor((z.y1 + z.y2) / 2);
      for (let r = 0; r <= 6; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (geo.walkable(cx + dx, cy + dy)) return { tx: cx + dx, ty: cy + dy };
          }
        }
      }
    }
    return { tx: Math.floor(state.bounds.centerX), ty: Math.floor(state.bounds.centerZ) };
  }

  function currentRoomNameAt(wx, wz) {
    const geo = state.geo;
    if (!geo) return 'HOME';
    const { tx, ty } = worldToTile(wx, wz);
    if (tx >= 0 && ty >= 0 && tx < geo.COLS && ty < geo.ROWS) {
      const zid = geo.zoneGrid[geo.idx(tx, ty)];
      if (zid) {
        const nm = geo.nameOf(zid);
        if (nm) return nm.toUpperCase();
      }
    }
    return sim.lastRoomName || 'HOME';
  }

  function updateRoomReadout() {
    const terrainSuffix = state.terrain ? ` · ${state.terrain.toUpperCase()}` : '';
    if (state.layout === 'orchestration') {
      if (camReadoutEl) {
        camReadoutEl.textContent = `CAM · ORCHESTRATION · ${state.orchCrew.length || 3} TEAM${terrainSuffix}`;
      }
      return;
    }
    const roomName = currentRoomNameAt(sim.x, sim.z);
    sim.lastRoomName = roomName;
    if (camReadoutEl) {
      camReadoutEl.textContent = `CAM · ${roomName} · CADET${terrainSuffix}`;
    }
  }

  function syncTerrainLayer() {
    spaceBackdrop?.setOrbitVisible(!state.terrain);
    if (!terrain3d) return;
    if (state.terrain) {
      const b = state.bounds;
      const key = `${state.terrain}|${b.minX},${b.minZ},${b.maxX},${b.maxZ}`;
      if (key !== state.terrainAppliedKey && typeof terrain3d.setTheme === 'function') {
        state.terrainAppliedKey = key;
        terrain3d.setTheme(state.terrain, b);
      }
      if (typeof terrain3d.setVisible === 'function') {
        terrain3d.setVisible(true);
      }
    } else if (typeof terrain3d.setVisible === 'function') {
      terrain3d.setVisible(false);
    }
  }

  function setTerrain(themeId) {
    state.terrain = normalizeTerrain(themeId);
    syncTerrainLayer();
    updateRoomReadout();
    syncUIButtons();
    markActivity();
  }

  /* --------------------------------------------------------------------------
     CAMERA PRESET COMPUTATION
     ------------------------------------------------------------------------ */
  function computePresetPose(presetName) {
    const b = state.bounds;
    const isWide = b.width > b.depth * 2.1;
    const span = Math.max(b.width, b.depth * 1.18, 12);

    if (presetName === 'overhead') {
      return {
        target: new THREE.Vector3(b.centerX, 0.25, b.centerZ),
        pos: new THREE.Vector3(b.centerX, span * (isWide ? 0.92 : 1.06), b.centerZ + span * 0.22),
      };
    }

    if (presetName === 'desk') {
      const desk = findPrimaryDesk();
      if (desk) {
        const dx = desk.doc.x + (desk.doc.w || 2) / 2;
        const dz = desk.doc.y + (desk.doc.h || 1) / 2;
        return {
          target: new THREE.Vector3(dx - 0.06, 0.62, dz + 0.35),
          pos: new THREE.Vector3(dx + 2.10, 1.98, dz + 3.05),
        };
      }
    }

    if (presetName === 'orbit') {
      camAnim.orbitRadius = span * (isWide ? 0.96 : 1.12);
      camAnim.orbitHeight = span * (isWide ? 0.50 : 0.56);
      const a = camAnim.orbitAngle;
      return {
        target: new THREE.Vector3(b.centerX, 0.20, b.centerZ),
        pos: new THREE.Vector3(
          b.centerX + Math.sin(a) * camAnim.orbitRadius,
          camAnim.orbitHeight,
          b.centerZ + Math.cos(a) * camAnim.orbitRadius
        ),
      };
    }

    // Default 'diorama': sleek 3/4 miniature angle framing both interior & terrain/hull silhouette
    const hFactor = isWide ? 0.60 : 0.72;
    const dFactor = isWide ? 0.84 : 0.97;
    return {
      target: new THREE.Vector3(b.centerX, 0.22, b.centerZ + 0.12),
      pos: new THREE.Vector3(
        b.centerX + span * (isWide ? 0.10 : 0.16),
        span * hFactor,
        b.centerZ + span * dFactor
      ),
    };
  }

  function applyCameraPreset(name, { smooth = false } = {}) {
    const preset = normalizePreset(name);
    state.cameraPreset = preset;
    if (preset === 'orbit' && !smooth) {
      // Deterministic dramatic side-3/4 angle for instant API calls / screenshots
      camAnim.orbitAngle = -0.62;
    }
    const pose = computePresetPose(preset);
    if (smooth) {
      camAnim.goalPos.copy(pose.pos);
      camAnim.goalTarget.copy(pose.target);
      camAnim.active = true;
    } else {
      camAnim.active = false;
      camera.position.copy(pose.pos);
      controls.target.copy(pose.target);
      camera.lookAt(pose.target);
      controls.update();
    }
    syncUIButtons();
    markActivity();
  }

  /* --------------------------------------------------------------------------
     LIGHTING FIT & PRACTICAL LIGHTS
     ------------------------------------------------------------------------ */
  function fitDirectionalLights(bounds) {
    const cx = bounds.centerX;
    const cz = bounds.centerZ;
    const maxDim = Math.max(bounds.width, bounds.depth, 14);
    const half = maxDim * 0.68 + 4;

    keyLight.position.set(cx - maxDim * 0.52, Math.max(15, maxDim * 0.92), cz + maxDim * 0.56);
    keyLight.target.position.set(cx, 0, cz);
    keyLight.target.updateMatrixWorld();

    keyLight.shadow.camera.left = -half;
    keyLight.shadow.camera.right = half;
    keyLight.shadow.camera.top = half;
    keyLight.shadow.camera.bottom = -half;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = Math.max(60, maxDim * 3.2);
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

    controls.maxDistance = Math.max(46, maxDim * 2.25);
  }

  function clearDynamicScene() {
    // Clear hover state first
    setHoveredProp(null, true);

    if (state.stationMesh) {
      if (state.stationMesh.group) state.dynamicGroup.remove(state.stationMesh.group);
      if (typeof state.stationMesh.dispose === 'function') state.stationMesh.dispose();
      state.stationMesh = null;
    }

    for (const entry of state.props) {
      if (entry.obj && entry.obj.group) state.dynamicGroup.remove(entry.obj.group);
      if (entry.workLight) state.dynamicGroup.remove(entry.workLight);
      if (entry.obj && typeof entry.obj.dispose === 'function') entry.obj.dispose();
    }
    state.props.length = 0;
    state.propById.clear();
    state.propHitMeshes.length = 0;

    for (const fl of state.fixtureLights) {
      state.dynamicGroup.remove(fl);
    }
    state.fixtureLights.length = 0;

    for (const member of state.orchCrew) {
      if (member.rig && member.rig.group) state.dynamicGroup.remove(member.rig.group);
      if (member.rig && typeof member.rig.dispose === 'function') member.rig.dispose();
    }
    state.orchCrew.length = 0;
    state.orchSnapshot = null;
    state.orchLookupVex = false;
  }

  function setupOrchestrationCrew() {
    const geo = state.geo;
    const homeDesk = findPrimaryDesk();
    const labDesk =
      state.props.find((e) => e.doc.t === 'desk' && e.doc.agentId === 'nova') ||
      state.props.find((e) => e.doc.t === 'desk' && (!homeDesk || e.doc.id !== homeDesk.doc.id));
    const labDish = state.props.find(
      (e) => e.doc.t === 'comms_dish' && (!homeDesk || Math.abs(e.doc.x - homeDesk.doc.x) > 10)
    );

    const ariaSeat = homeDesk ? computeDeskSeat(homeDesk) : { wx: 12, wz: 6.5, yaw: Math.PI, propId: null };
    const novaSeat = labDesk ? computeDeskSeat(labDesk) : { wx: 29, wz: 6.5, yaw: Math.PI, propId: null };

    // Find a clean open tile in RESEARCH LAB for VEX beside the comms dish & intel cabinet
    let vexWx = labDish ? labDish.doc.x - 0.35 : (labDesk ? labDesk.doc.x + 3.5 : 32.5);
    let vexWz = labDish ? labDish.doc.y + (labDish.doc.h || 2) + 0.85 : 7.5;
    if (geo && labDish) {
      const tries = [
        [labDish.doc.x, labDish.doc.y + 2],
        [labDish.doc.x + 1, labDish.doc.y + 2],
        [labDish.doc.x - 1, labDish.doc.y + 2],
        [labDish.doc.x, labDish.doc.y + 3],
      ];
      const spot = tries.find(([tx, ty]) => geo.walkable(tx, ty));
      if (spot) {
        const w = tileToWorld(spot[0], spot[1], 0);
        vexWx = w.x;
        vexWz = w.z;
      }
    }

    const specs = [
      {
        id: 'aria',
        name: 'ARIA',
        role: 'OVERSEER',
        skin: 'astronaut',
        color: '#ffaa33',
        isHero: true,
        x: ariaSeat.wx,
        z: ariaSeat.wz,
        yaw: ariaSeat.yaw,
        pose: 'type',
        seated: true,
        working: true,
        deskId: ariaSeat.propId,
        awaiting: false,
        activityPlate: {
          full: true,
          live: true,
          task: 'Orchestrating Line Alpha & Lab',
          tool: 'crew.delegate',
          target: 'NOVA · VEX',
          usd: 0.042,
        },
      },
      {
        id: 'nova',
        name: 'NOVA',
        role: 'RESEARCHER',
        skin: 'ultron',
        color: '#4ecedd',
        isHero: false,
        x: novaSeat.wx,
        z: novaSeat.wz,
        yaw: novaSeat.yaw,
        pose: 'type',
        seated: true,
        working: true,
        deskId: novaSeat.propId,
        awaiting: false,
        activityPlate: {
          full: false,
          live: true,
          task: 'Synthesizing telemetry',
          tool: 'web.search',
          target: 'orbital-feeds',
        },
      },
      {
        id: 'vex',
        name: 'VEX',
        role: 'SPECIALIST',
        skin: 'voidwizard',
        color: '#b46bff',
        isHero: false,
        x: vexWx,
        z: vexWz,
        yaw: -0.45,
        pose: 'await',
        seated: false,
        working: false,
        deskId: null,
        awaiting: { label: 'VEX · AWAITING APPROVAL' },
        activityPlate: null,
      },
    ];

    state.orchStartMs = performance.now();
    for (const sp of specs) {
      const rig = createCadet3D(THREE, matLib, {
        color: sp.color,
        skin: sp.skin,
        isHero: sp.isHero,
        role: sp.role,
      });
      rig.group.position.set(sp.x, 0, sp.z);
      rig.group.rotation.y = sp.yaw;
      state.dynamicGroup.add(rig.group);
      state.orchCrew.push(Object.assign({}, sp, { rig }));
    }

    // Converge seated typing poses & lit workstations immediately for crisp frame-1 renders
    let simNow = performance.now();
    for (let tick = 0; tick < 16; tick++) {
      simNow += 60;
      for (const m of state.orchCrew) {
        if (m.rig && typeof m.rig.setPose === 'function') {
          m.rig.setPose(m.pose, 0.06, simNow, {
            speed: 0,
            lookTargetWorld: null,
            workHeat: m.working ? 0.88 : 0,
          });
        }
        if (m.deskId) {
          const dEntry = state.propById.get(m.deskId);
          if (dEntry && dEntry.obj && typeof dEntry.obj.update === 'function') {
            dEntry.heat = 0.88;
            dEntry.obj.update(0.06, simNow, { work: true, occupied: true, heat: 0.88 });
          }
        }
      }
    }
  }

  function buildSceneForLayout(layoutName) {
    clearDynamicScene();

    state.layout = normalizeLayout(layoutName);
    state.station = buildStationForLayout(state.layout);
    state.geo = state.station.projectGeometry();

    // Build 3D station geometry
    const stationMesh = createStationMesh(THREE, state.geo, matLib);
    state.stationMesh = stationMesh;
    if (stationMesh.group) {
      state.dynamicGroup.add(stationMesh.group);
    }
    if (typeof stationMesh.setCutawayMode === 'function') {
      stationMesh.setCutawayMode(state.cutaway);
    }

    state.bounds = stationMesh.bounds || {
      minX: 3,
      maxX: 21,
      minZ: 3,
      maxZ: 14,
      centerX: 12,
      centerZ: 8.5,
      width: 18,
      depth: 11,
    };

    if (spaceBackdrop && spaceBackdrop.group) {
      spaceBackdrop.group.position.set(state.bounds.centerX, 0, state.bounds.centerZ);
    }

    fitDirectionalLights(state.bounds);

    // Spawn practical wall-sconce point lights from stationMesh.fixtures (capped at 10)
    const fixtures = Array.isArray(stationMesh.fixtures) ? stationMesh.fixtures : [];
    const maxFixtures = 10;
    const step = fixtures.length > maxFixtures ? fixtures.length / maxFixtures : 1;
    for (let i = 0; i < Math.min(fixtures.length, maxFixtures); i++) {
      const f = fixtures[Math.floor(i * step)];
      if (!f) continue;
      const color = f.color != null ? f.color : 0xf4a84a;
      const intensity = f.intensity != null ? f.intensity : 1.85;
      const distance = f.distance != null ? f.distance : 7.5;
      const pl = new THREE.PointLight(color, intensity, distance, 1.5);
      pl.position.set(f.x, f.y, f.z);
      pl.castShadow = false;
      state.dynamicGroup.add(pl);
      state.fixtureLights.push(pl);
    }

    // Build all 3D props from projected geo.props
    let propLightsCount = 0;
    const maxPropLights = 6;
    for (const propDoc of state.geo.props) {
      const obj = createProp3D(THREE, propDoc, matLib);
      if (!obj || !obj.group) continue;
      state.dynamicGroup.add(obj.group);
      obj.group.updateMatrixWorld(true);

      const hitMeshes = [];
      obj.group.traverse((child) => {
        if (child.isMesh) {
          child.userData.propId = propDoc.id;
          child.userData.propType = propDoc.t;
          hitMeshes.push(child);
        }
      });

      // Spawn localized dynamic work light on desks, workbenches, and studios
      let workLight = null;
      let baseLightIntensity = 0;
      const wantsLight =
        propDoc.t === 'desk' || propDoc.t === 'workbench' || propDoc.t === 'studio';
      if (wantsLight && propLightsCount < maxPropLights) {
        const anchor = obj.lightAnchor || {
          x: 0,
          y: 0.92,
          z: 0.25,
          color: propDoc.t === 'workbench' ? 0xf2b354 : 0x4ecedd,
        };
        const worldPos = new THREE.Vector3(anchor.x || 0, anchor.y || 0.9, anchor.z || 0.2);
        obj.group.localToWorld(worldPos);
        baseLightIntensity = propDoc.t === 'desk' ? 0.55 : 0.95;
        workLight = new THREE.PointLight(
          anchor.color != null ? anchor.color : 0x4ecedd,
          baseLightIntensity,
          propDoc.t === 'desk' ? 4.6 : 4.2,
          1.6
        );
        workLight.position.copy(worldPos);
        workLight.castShadow = false;
        state.dynamicGroup.add(workLight);
        propLightsCount++;
      }

      const entry = {
        doc: propDoc,
        obj,
        hitMeshes,
        workLight,
        baseLightIntensity,
        heat: 0,
      };
      state.props.push(entry);
      state.propById.set(propDoc.id, entry);
      for (const hm of hitMeshes) state.propHitMeshes.push(hm);
    }

    // Spawn single Cadet or 3-agent Orchestration showcase crew
    const spawnTile = findInitialSpawnTile(state.geo);
    const spawnWorld = tileToWorld(spawnTile.tx, spawnTile.ty, 0);
    sim.mode = 'idle';
    sim.x = spawnWorld.x;
    sim.z = spawnWorld.z;
    sim.yaw = 0.22; // Slight friendly 3/4 turn toward camera
    sim.path = [];
    sim.pathIdx = 0;
    sim.pendingWorkPropId = null;
    sim.activeWorkPropId = null;
    sim.seatGoal = null;
    sim.idleTimer = 0;
    destMarker.fadeOut();
    cadet.group.position.set(sim.x, 0, sim.z);
    cadet.group.rotation.y = sim.yaw;

    if (state.layout === 'orchestration') {
      cadet.group.visible = false;
      if (orchestration && orchestration.group) orchestration.group.visible = true;
      setupOrchestrationCrew();
    } else {
      cadet.group.visible = true;
      if (orchestration && orchestration.group) orchestration.group.visible = false;
      if (overlays3d) overlays3d.update(null, null, 0, 0);
    }

    syncTerrainLayer();
    updateRoomReadout();
    applyCameraPreset(state.cameraPreset, { smooth: false });
    syncUIButtons();
    markActivity();
  }

  /* --------------------------------------------------------------------------
     CADET COMMANDS: walk, work at desk, wander, look up
     ------------------------------------------------------------------------ */
  function stopWorkState() {
    sim.activeWorkPropId = null;
    sim.pendingWorkPropId = null;
    sim.seatGoal = null;
  }

  function commandWalk(tx, ty) {
    const geo = state.geo;
    if (!geo) return false;
    const itx = Math.floor(tx);
    const ity = Math.floor(ty);
    if (!geo.walkable(itx, ity)) return false;

    const cur = worldToTile(sim.x, sim.z);
    const startX = clamp(cur.tx, 0, geo.COLS - 1);
    const startY = clamp(cur.ty, 0, geo.ROWS - 1);

    // If Cadet was seated slightly overlapping the seat edge, snap start to nearest walkable tile
    let sx = startX;
    let sy = startY;
    if (!geo.walkable(sx, sy)) {
      const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1]];
      for (const [dx, dy] of dirs) {
        if (geo.walkable(sx + dx, sy + dy)) {
          sx += dx;
          sy += dy;
          break;
        }
      }
    }

    const path = geo.path(sx, sy, itx, ity);
    if (!path) return false;

    stopWorkState();
    sim.path = path;
    sim.pathIdx = 0;
    sim.idleTimer = 0;

    const targetWorld = tileToWorld(itx, ity, 0);
    destMarker.showAt(targetWorld.x, targetWorld.z);

    if (path.length === 0) {
      sim.mode = 'idle';
      destMarker.fadeOut();
    } else {
      sim.mode = 'walk';
    }
    markActivity();
    return true;
  }

  function orderWork({ propId = null, immediate = false } = {}) {
    const deskEntry = (propId && state.propById.get(propId)) || findPrimaryDesk();
    if (!deskEntry) return false;

    const seat = computeDeskSeat(deskEntry);
    sim.idleTimer = 0;

    if (immediate) {
      sim.path = [];
      sim.pathIdx = 0;
      sim.x = seat.wx;
      sim.z = seat.wz;
      sim.yaw = seat.yaw;
      sim.mode = 'work';
      sim.activeWorkPropId = deskEntry.doc.id;
      sim.pendingWorkPropId = null;
      sim.seatGoal = seat;
      deskEntry.heat = 0.85;
      destMarker.fadeOut();
      cadet.group.position.set(sim.x, 0, sim.z);
      cadet.group.rotation.y = sim.yaw;

      // Converge Cadet seated/typing pose & desk screen canvas immediately for crisp deterministic captures
      let simNow = performance.now();
      for (let i = 0; i < 16; i++) {
        simNow += 60;
        if (typeof cadet.setPose === 'function') {
          cadet.setPose('type', 0.06, simNow, { speed: 0, lookTargetWorld: null, workHeat: 0.85 });
        }
        if (deskEntry.obj && typeof deskEntry.obj.update === 'function') {
          deskEntry.obj.update(0.06, simNow, { work: true, occupied: true, heat: 0.85 });
        }
      }

      updateRoomReadout();
      markActivity();
      return true;
    }

    // Interactive pathing walk to the seat tile, then sit & type
    const walked = commandWalk(seat.tx, seat.ty);
    sim.pendingWorkPropId = deskEntry.doc.id;
    sim.seatGoal = seat;

    if (!walked || sim.path.length === 0) {
      // Already standing right at the desk seat tile — seat immediately
      sim.x = seat.wx;
      sim.z = seat.wz;
      sim.yaw = seat.yaw;
      sim.mode = 'work';
      sim.activeWorkPropId = deskEntry.doc.id;
      sim.pendingWorkPropId = null;
      destMarker.fadeOut();
    }
    markActivity();
    return true;
  }

  function orderWander() {
    const geo = state.geo;
    if (!geo) return false;

    const cur = worldToTile(sim.x, sim.z);
    const candidates = [];
    for (let y = 0; y < geo.ROWS; y++) {
      for (let x = 0; x < geo.COLS; x++) {
        if (!geo.walkable(x, y)) continue;
        const dist = Math.hypot(x - cur.tx, y - cur.ty);
        if (dist >= 3.5) candidates.push({ tx: x, ty: y });
      }
    }
    if (!candidates.length) return false;

    // Try up to 16 random walkable targets
    for (let attempt = 0; attempt < 16; attempt++) {
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      if (commandWalk(pick.tx, pick.ty)) return true;
    }
    return false;
  }

  function orderLookUp() {
    stopWorkState();
    sim.path = [];
    sim.pathIdx = 0;
    sim.mode = 'lookup';
    sim.idleTimer = 0;
    destMarker.fadeOut();
    markActivity();
  }

  /* --------------------------------------------------------------------------
     PROP HOVER & PROJECTED DOM OVERLAYS
     ------------------------------------------------------------------------ */
  function setHoveredProp(propId, fromApi = false) {
    if (fromApi) {
      state.pinnedHoverId = propId || null;
    }
    const nextId = propId || state.pinnedHoverId || null;

    if (state.hoveredPropId === nextId) return;

    // Clear highlight on previous prop
    if (state.hoveredPropId) {
      const prev = state.propById.get(state.hoveredPropId);
      if (prev && prev.obj && typeof prev.obj.setHighlight === 'function') {
        prev.obj.setHighlight(false);
      }
    }

    state.hoveredPropId = nextId;

    if (nextId) {
      const next = state.propById.get(nextId);
      if (next && next.obj && typeof next.obj.setHighlight === 'function') {
        next.obj.setHighlight(true);
      }
    }
    markActivity();
  }

  function resolvePropForApi(propIdOrType) {
    if (!propIdOrType) return null;
    if (state.propById.has(propIdOrType)) return propIdOrType;
    const lower = String(propIdOrType).toLowerCase();
    const match = state.props.find((e) => e.doc.t.toLowerCase() === lower);
    return match ? match.doc.id : null;
  }

  function projectToViewport(worldVec, viewW, viewH) {
    _v3b.copy(worldVec).project(camera);
    if (_v3b.z > 1 || _v3b.z < -1) return null;
    return {
      x: (_v3b.x * 0.5 + 0.5) * viewW,
      y: (-_v3b.y * 0.5 + 0.5) * viewH,
    };
  }

  function projectForOverlays(wx, wy, wz) {
    const viewW = stageWrap.clientWidth || initW;
    const viewH = stageWrap.clientHeight || initH;
    _v3b.set(wx, wy, wz).project(camera);
    const visible = _v3b.z >= -1 && _v3b.z <= 1;
    return {
      x: (_v3b.x * 0.5 + 0.5) * viewW,
      y: (-_v3b.y * 0.5 + 0.5) * viewH,
      visible,
    };
  }

  function updateDomOverlays() {
    const viewW = stageWrap.clientWidth || initW;
    const viewH = stageWrap.clientHeight || initH;

    // 1. Orchestration multi-agent telemetry overlays OR single Cadet overhead badge
    if (state.layout === 'orchestration') {
      if (cadetBadgeEl) cadetBadgeEl.classList.add('hidden');
      if (overlays3d && state.orchSnapshot) {
        overlays3d.update(state.orchSnapshot, projectForOverlays, viewW, viewH);
      }
    } else {
      if (overlays3d) overlays3d.update(null, null, 0, 0);
      if (cadetBadgeEl && cadetBadgeTextEl) {
        const headY = (cadet.headAnchorY || 1.15) + 0.24;
        _v3.set(sim.x, headY, sim.z);
        const pt = projectToViewport(_v3, viewW, viewH);
        if (pt && pt.x > -40 && pt.x < viewW + 40 && pt.y > 10 && pt.y < viewH + 20) {
          const px = clamp(pt.x, 68, viewW - 68);
          const py = clamp(pt.y, 34, viewH - 22);
          cadetBadgeEl.classList.remove('hidden');
          cadetBadgeEl.dataset.mode = sim.mode;
          const label =
            sim.mode === 'work'
              ? 'CADET · WORKING'
              : sim.mode === 'walk'
              ? 'CADET · WALKING'
              : sim.mode === 'lookup'
              ? 'CADET · LOOKING'
              : 'CADET · IDLE';
          if (cadetBadgeTextEl.textContent !== label) {
            cadetBadgeTextEl.textContent = label;
          }
          cadetBadgeEl.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
        } else {
          cadetBadgeEl.classList.add('hidden');
        }
      }
    }

    // 2. Prop hover nameplate glance
    if (propNameplateEl && propNameplateTitleEl && propNameplateCapEl) {
      const entry = state.hoveredPropId ? state.propById.get(state.hoveredPropId) : null;
      if (entry && entry.obj && entry.obj.group) {
        _box3.setFromObject(entry.obj.group);
        const cx = (_box3.min.x + _box3.max.x) * 0.5;
        const cz = (_box3.min.z + _box3.max.z) * 0.5;
        const topY = Math.max(0.85, _box3.max.y) + 0.22;
        _v3.set(cx, topY, cz);
        const pt = projectToViewport(_v3, viewW, viewH);
        if (pt) {
          const rawLabel =
            (PROP_LABELS && PROP_LABELS[entry.doc.t]) ||
            entry.doc.t.toUpperCase().replace(/_/g, ' ');
          const parts = rawLabel.split('·').map((s) => s.trim());
          propNameplateTitleEl.textContent = parts[0] || rawLabel;
          if (parts[1]) {
            propNameplateCapEl.textContent = parts[1];
            propNameplateCapEl.classList.remove('hidden');
          } else {
            propNameplateCapEl.classList.add('hidden');
          }
          const px = clamp(pt.x, 96, viewW - 96);
          const py = clamp(pt.y, 40, viewH - 26);
          propNameplateEl.classList.remove('hidden');
          propNameplateEl.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
        } else {
          propNameplateEl.classList.add('hidden');
        }
      } else {
        propNameplateEl.classList.add('hidden');
      }
    }
  }

  /* --------------------------------------------------------------------------
     THEME, CUTAWAY, EFFECTS & HUD SYNC
     ------------------------------------------------------------------------ */
  function setTheme(name) {
    const theme = normalizeTheme(name);
    state.theme = theme;
    for (const cls of THEME_CLASSES) {
      document.body.classList.remove(cls);
    }
    document.body.classList.add(`theme-${theme}`);
    destMarker.setColor(THEME_HEX[theme] || THEME_HEX.amber);
    if (overlays3d && typeof overlays3d.setTheme === 'function') {
      overlays3d.setTheme(theme);
    }
    syncUIButtons();
    markActivity();
  }

  function setCutaway(mode) {
    const next = normalizeCutaway(mode);
    state.cutaway = next;
    if (state.stationMesh && typeof state.stationMesh.setCutawayMode === 'function') {
      state.stationMesh.setCutawayMode(next);
    }
    syncUIButtons();
    markActivity();
  }

  function setFx(key, enabled) {
    if (key === 'bloom') {
      state.fx.bloom = !!enabled;
    } else if (key === 'scanlines') {
      state.fx.scanlines = !!enabled;
      if (state.fx.scanlines) {
        document.body.classList.remove('no-scan');
        document.body.classList.add('crt-dull');
      } else {
        document.body.classList.add('no-scan');
        document.body.classList.remove('crt-dull');
      }
    } else if (key === 'idleSaver') {
      state.fx.idleSaver = !!enabled;
    }
    syncUIButtons();
    markActivity();
  }

  function syncUIButtons() {
    document.querySelectorAll('[data-theme]').forEach((btn) => {
      const on = btn.dataset.theme === state.theme;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    document.querySelectorAll('[data-layout]').forEach((btn) => {
      const on = btn.dataset.layout === state.layout;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    document.querySelectorAll('[data-cam]').forEach((btn) => {
      const on = btn.dataset.cam === state.cameraPreset;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    document.querySelectorAll('[data-cutaway]').forEach((btn) => {
      const on = btn.dataset.cutaway === state.cutaway;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const curTerrain = state.terrain || 'space';
    document.querySelectorAll('[data-terrain]').forEach((btn) => {
      const on = btn.dataset.terrain === curTerrain;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    document.querySelectorAll('[data-fx]').forEach((btn) => {
      const on = !!state.fx[btn.dataset.fx];
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  /* --------------------------------------------------------------------------
     POINTER RAYCASTING & CONTROLS BINDINGS
     ------------------------------------------------------------------------ */
  let pointerDownPos = null;
  let pointerButton = -1;

  function updateRayFromEvent(ev) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    _ndc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_ndc, camera);
    return true;
  }

  function pickPropUnderRay() {
    if (!state.propHitMeshes.length) return null;
    const hits = _raycaster.intersectObjects(state.propHitMeshes, false);
    if (!hits.length) return null;
    const id = hits[0].object && hits[0].object.userData ? hits[0].object.userData.propId : null;
    return id ? state.propById.get(id) || null : null;
  }

  function pickFloorTileUnderRay() {
    const targets =
      state.stationMesh && state.stationMesh.floorPickMesh
        ? [state.stationMesh.floorPickMesh]
        : [];
    let pt = null;
    if (targets.length) {
      const hits = _raycaster.intersectObjects(targets, true);
      if (hits.length) pt = hits[0].point;
    }
    if (!pt) {
      const hitPt = new THREE.Vector3();
      if (_raycaster.ray.intersectPlane(_floorPlane, hitPt)) {
        pt = hitPt;
      }
    }
    if (!pt) return null;
    return { point: pt, tile: worldToTile(pt.x, pt.z) };
  }

  canvas.addEventListener('pointerdown', (ev) => {
    markActivity();
    pointerDownPos = { x: ev.clientX, y: ev.clientY };
    pointerButton = ev.button;
    // Any manual drag cancels smooth preset lerp / orbit turntable
    if (ev.button === 2) {
      camAnim.active = false;
      if (state.cameraPreset === 'orbit') {
        state.cameraPreset = 'diorama';
        syncUIButtons();
      }
    }
  });

  canvas.addEventListener('pointermove', (ev) => {
    markActivity();
    if (!updateRayFromEvent(ev)) return;

    // Track floor world cursor for subtle Cadet idle look-up
    const cursorPt = new THREE.Vector3();
    if (_raycaster.ray.intersectPlane(_floorPlane, cursorPt)) {
      sim.pointerWorld = cursorPt;
    }

    // Don't churn hover raycasts while dragging
    if (ev.buttons !== 0) return;

    const hitProp = pickPropUnderRay();
    if (hitProp) {
      state.pinnedHoverId = null;
      setHoveredProp(hitProp.doc.id, false);
      canvas.classList.add('is-hover-interactive');
      return;
    }

    if (!state.pinnedHoverId) {
      setHoveredProp(null, false);
    }

    const floorHit = pickFloorTileUnderRay();
    const walkable =
      floorHit && state.geo && state.geo.walkable(floorHit.tile.tx, floorHit.tile.ty);
    canvas.classList.toggle('is-hover-interactive', !!walkable);
  });

  canvas.addEventListener('pointerup', (ev) => {
    if (pointerButton !== 0 || !pointerDownPos) {
      pointerDownPos = null;
      pointerButton = -1;
      return;
    }
    const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
    pointerDownPos = null;
    pointerButton = -1;
    if (moved > 6) return; // Was a drag/pan, not a click

    if (!updateRayFromEvent(ev)) return;

    if (state.layout === 'orchestration') {
      const hitProp = pickPropUnderRay();
      setHoveredProp(hitProp ? hitProp.doc.id : null, true);
      return;
    }

    // Click on a desk -> walk Cadet to desk & start working!
    const hitProp = pickPropUnderRay();
    if (hitProp) {
      if (hitProp.doc.t === 'desk') {
        orderWork({ propId: hitProp.doc.id, immediate: false });
      } else {
        // Walk to a clear adjacent tile beside the clicked prop
        const p = hitProp.doc;
        const w = p.w || 1;
        const h = p.h || 1;
        const ring = [];
        for (let x = p.x; x < p.x + w; x++) {
          ring.push({ tx: x, ty: p.y + h }, { tx: x, ty: p.y - 1 });
        }
        for (let y = p.y; y < p.y + h; y++) {
          ring.push({ tx: p.x - 1, ty: y }, { tx: p.x + w, ty: y });
        }
        const spot = ring.find((t) => state.geo && state.geo.walkable(t.tx, t.ty));
        if (spot) commandWalk(spot.tx, spot.ty);
      }
      return;
    }

    // Click on any walkable floor tile -> walk Cadet there!
    const floorHit = pickFloorTileUnderRay();
    if (floorHit && state.geo && state.geo.walkable(floorHit.tile.tx, floorHit.tile.ty)) {
      commandWalk(floorHit.tile.tx, floorHit.tile.ty);
    }
  });

  canvas.addEventListener('pointerleave', () => {
    sim.pointerWorld = null;
    if (!state.pinnedHoverId) setHoveredProp(null, false);
    canvas.classList.remove('is-hover-interactive');
  });

  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());

  controls.addEventListener('start', () => {
    camAnim.active = false;
    markActivity();
  });
  controls.addEventListener('change', () => {
    markActivity();
  });

  // Wire HUD buttons
  document.querySelectorAll('[data-theme]').forEach((btn) => {
    btn.addEventListener('click', () => setTheme(btn.dataset.theme));
  });
  document.querySelectorAll('[data-layout]').forEach((btn) => {
    btn.addEventListener('click', () => buildSceneForLayout(btn.dataset.layout));
  });
  document.querySelectorAll('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => applyCameraPreset(btn.dataset.cam, { smooth: true }));
  });
  document.querySelectorAll('[data-cutaway]').forEach((btn) => {
    btn.addEventListener('click', () => setCutaway(btn.dataset.cutaway));
  });
  document.querySelectorAll('[data-terrain]').forEach((btn) => {
    btn.addEventListener('click', () => setTerrain(btn.dataset.terrain));
  });
  document.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.action;
      if (state.layout === 'orchestration') {
        if (act === 'lookup') {
          state.orchLookupVex = !state.orchLookupVex;
        } else if (act === 'work') {
          state.orchLookupVex = false;
        }
        markActivity();
        return;
      }
      if (act === 'work') orderWork({ immediate: false });
      else if (act === 'wander') orderWander();
      else if (act === 'lookup') orderLookUp();
    });
  });
  document.querySelectorAll('[data-fx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.fx;
      setFx(key, !state.fx[key]);
    });
  });

  /* --------------------------------------------------------------------------
     RESIZE & WEBGL CONTEXT-LOSS HANDLING
     ------------------------------------------------------------------------ */
  function handleResize() {
    const rect = stageWrap.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    if (composer && composerOk) {
      composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      composer.setSize(w, h);
      if (bloomPass && bloomPass.resolution) {
        bloomPass.resolution.set(w, h);
      }
    }
    markActivity();
  }

  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(stageWrap);
  window.addEventListener('resize', handleResize);

  canvas.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault();
    state.contextLost = true;
    if (bannerEl) {
      bannerEl.textContent = 'WEBGL CONTEXT LOST · STANDING BY FOR RECOVERY';
      bannerEl.classList.remove('hidden');
    }
  });

  canvas.addEventListener('webglcontextrestored', () => {
    state.contextLost = false;
    if (bannerEl) bannerEl.classList.add('hidden');
    try {
      if (envRT) envRT.dispose();
      envRT = createStationEnvMap(renderer);
      scene.environment = envRT.texture;
      const rect = stageWrap.getBoundingClientRect();
      initComposer(Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)));
    } catch (err) {
      console.warn('[stage3d] context restore warning:', err);
    }
    markActivity();
  });

  /* --------------------------------------------------------------------------
     SIMULATION STEP & RENDER FRAME
     ------------------------------------------------------------------------ */
  function stepSimulation(dt, nowMs) {
    const nowSec = nowMs * 0.001;
    // 1. Camera smooth transition or gentle orbit turntable
    if (state.cameraPreset === 'orbit' && !camAnim.active) {
      camAnim.orbitAngle += dt * 0.17;
      const b = state.bounds;
      camera.position.set(
        b.centerX + Math.sin(camAnim.orbitAngle) * camAnim.orbitRadius,
        camAnim.orbitHeight,
        b.centerZ + Math.cos(camAnim.orbitAngle) * camAnim.orbitRadius
      );
      controls.target.set(b.centerX, 0.45, b.centerZ);
    } else if (camAnim.active) {
      const k = 1 - Math.exp(-dt * 6.5);
      camera.position.lerp(camAnim.goalPos, k);
      controls.target.lerp(camAnim.goalTarget, k);
      if (
        camera.position.distanceTo(camAnim.goalPos) < 0.03 &&
        controls.target.distanceTo(camAnim.goalTarget) < 0.03
      ) {
        camera.position.copy(camAnim.goalPos);
        controls.target.copy(camAnim.goalTarget);
        camAnim.active = false;
      }
    }
    controls.update();

    // 2. Crew / Cadet locomotion & state machine
    let moveSpeed = 0;
    const activeDeskIds = new Set();
    let filterScanning = false;

    if (state.layout === 'orchestration') {
      const geo = state.geo;
      const T = (geo && geo.TILE) || 12;

      // Update the 3 distinct showcase crew members (ARIA, NOVA, VEX)
      const elapsedSec = Math.max(42, Math.floor((nowMs - state.orchStartMs) / 1000) + 42);
      const clockStr = `${Math.floor(elapsedSec / 60)}:${String(elapsedSec % 60).padStart(2, '0')}`;
      const bodySnapshots = [];

      for (const m of state.orchCrew) {
        if (m.deskId && m.working) activeDeskIds.add(m.deskId);
        let lookTarget = null;
        if (m.id === 'vex') {
          if (state.orchLookupVex) {
            lookTarget = camera.position;
            const desiredYaw = Math.atan2(camera.position.x - m.x, camera.position.z - m.z);
            m.yaw = lerpAngle(m.yaw, desiredYaw, clamp(dt * 5.0, 0, 1));
          } else {
            m.yaw = lerpAngle(m.yaw, -0.45 + Math.sin(nowSec * 0.7) * 0.14, clamp(dt * 4.0, 0, 1));
          }
        }
        m.rig.group.position.set(m.x, 0, m.z);
        m.rig.group.rotation.y = m.yaw;
        if (typeof m.rig.setPose === 'function') {
          m.rig.setPose(m.pose, dt, nowMs, {
            speed: 0,
            lookTargetWorld: lookTarget,
            workHeat: m.working ? 0.88 : 0,
          });
        }
        bodySnapshots.push({
          id: m.id,
          name: m.name,
          role: m.role,
          skin: m.skin,
          color: m.color,
          isHero: m.isHero,
          wx: m.x,
          wz: m.z,
          px: m.x * T,
          py: m.z * T,
          seated: m.seated,
          working: m.working,
          awaiting: m.awaiting,
          activityPlate: m.activityPlate
            ? Object.assign({}, m.activityPlate, { clock: clockStr })
            : null,
        });
      }

      // Build live conveyor crates, scanner trigger, summon links & flying handoff packets
      const belts = (geo && Array.isArray(geo.belts)) ? geo.belts : [];
      const beltLiveSet = new Set();
      for (const b of belts) beltLiveSet.add(`${b.x},${b.y}`);

      const intakeProp = state.props.find((e) => e.doc.t === 'intake');
      const filterProp = state.props.find((e) => e.doc.t === 'filter');
      const bayProp = state.props.find((e) => e.doc.t === 'bay');
      const outboxProp = state.props.find((e) => e.doc.t === 'outbox');

      const boxes = [];
      if (belts.length && bayProp) {
        const inbound = belts
          .filter((b) => b.x < bayProp.doc.x)
          .sort((a, b) => a.x - b.x);
        const outbound = belts
          .filter((b) => b.x >= bayProp.doc.x + (bayProp.doc.w || 2))
          .sort((a, b) => a.x - b.x);

        const phase = (nowSec * 0.58) % 1;
        if (inbound.length) {
          for (let k = 0; k < 2; k++) {
            const u = ((phase + k * 0.5) % 1) * inbound.length;
            const idx = Math.min(inbound.length - 1, Math.floor(u));
            const prog = u - idx;
            const seg = inbound[idx];
            boxes.push({ x: seg.x, y: seg.y, dir: seg.dir, prog, kind: 'ore' });
            if (filterProp && seg.x === filterProp.doc.x && seg.y === filterProp.doc.y) {
              filterScanning = true;
            }
          }
        }
        if (outbound.length) {
          const u = ((phase + 0.28) % 1) * outbound.length;
          const idx = Math.min(outbound.length - 1, Math.floor(u));
          const prog = u - idx;
          const seg = outbound[idx];
          boxes.push({ x: seg.x, y: seg.y, dir: seg.dir, prog, kind: 'product' });
        }
      }

      const aria = state.orchCrew[0];
      const nova = state.orchCrew[1];
      const vex = state.orchCrew[2];
      const summonLinks = [];
      const handoffBoxes = [];
      if (aria && nova) {
        summonLinks.push({
          x1: aria.x, z1: aria.z,
          x2: nova.x, z2: nova.z,
          t0: state.orchStartMs - 2000,
          color: 0x4ecedd,
        });
        handoffBoxes.push({
          x1: nova.x, z1: nova.z,
          x2: aria.x, z2: aria.z,
          progress: ((nowSec * 0.34) + 0.5) % 1,
          color: 0x57bd8b,
        });
      }
      if (aria && vex) {
        summonLinks.push({
          x1: aria.x, z1: aria.z,
          x2: vex.x, z2: vex.z,
          t0: state.orchStartMs - 2000,
          color: 0xb46bff,
        });
        handoffBoxes.push({
          x1: aria.x, z1: aria.z,
          x2: vex.x, z2: vex.z,
          progress: (nowSec * 0.40) % 1,
          color: 0xffaa33,
        });
      }

      const bayLamps = bayProp
        ? [{
            x: bayProp.doc.x,
            y: bayProp.doc.y,
            w: bayProp.doc.w || 2,
            h: bayProp.doc.h || 2,
            agentName: 'NOVA',
            running: true,
          }]
        : [];
      const linePlates = intakeProp
        ? [{
            x: intakeProp.doc.x,
            y: intakeProp.doc.y,
            w: intakeProp.doc.w || 2,
            h: intakeProp.doc.h || 2,
            lineName: 'LINE ALPHA',
            sub: 'LIVE · 3 CRATES',
          }]
        : [];

      const orchSnapshot = {
        T,
        geo,
        props: geo ? geo.props : [],
        bodies: bodySnapshots,
        conveyor: {
          belts,
          beltLiveSet,
          boxes,
          queueJams: intakeProp ? [{ propId: intakeProp.doc.id, count: 2 }] : [],
          shippedPallets: outboxProp ? [{ propId: outboxProp.doc.id, count: 3 }] : [],
        },
        orchestration: {
          summonLinks,
          handoffBoxes,
        },
        overlays: {
          overlaysOn: true,
          bayLamps,
          linePlates,
        },
      };
      state.orchSnapshot = orchSnapshot;
      if (orchestration && typeof orchestration.update === 'function') {
        orchestration.update(orchSnapshot, dt, nowMs);
      }
    } else {
      if (sim.mode === 'walk' && sim.path.length > sim.pathIdx) {
        const wp = sim.path[sim.pathIdx];
        const target = tileToWorld(wp.x, wp.y, 0);
        const dx = target.x - sim.x;
        const dz = target.z - sim.z;
        const dist = Math.hypot(dx, dz);
        const step = sim.speed * dt;
        if (dist <= step + 0.015) {
          sim.x = target.x;
          sim.z = target.z;
          sim.pathIdx++;
          if (sim.pathIdx >= sim.path.length) {
            sim.path = [];
            sim.pathIdx = 0;
            destMarker.fadeOut();
            if (sim.pendingWorkPropId && sim.seatGoal) {
              sim.mode = 'work';
              sim.activeWorkPropId = sim.pendingWorkPropId;
              sim.pendingWorkPropId = null;
            } else {
              sim.mode = 'idle';
            }
          }
        } else {
          sim.x += (dx / dist) * step;
          sim.z += (dz / dist) * step;
          const desiredYaw = Math.atan2(dx, dz);
          sim.yaw = lerpAngle(sim.yaw, desiredYaw, clamp(dt * 11, 0, 1));
        }
        moveSpeed = sim.speed;
        updateRoomReadout();
      } else if (sim.mode === 'work' && sim.seatGoal) {
        const k = 1 - Math.exp(-dt * 9);
        sim.x += (sim.seatGoal.wx - sim.x) * k;
        sim.z += (sim.seatGoal.wz - sim.z) * k;
        sim.yaw = lerpAngle(sim.yaw, sim.seatGoal.yaw, k);
      } else if (sim.mode === 'lookup') {
        const dx = camera.position.x - sim.x;
        const dz = camera.position.z - sim.z;
        const desiredYaw = Math.atan2(dx, dz);
        sim.yaw = lerpAngle(sim.yaw, desiredYaw, clamp(dt * 5.5, 0, 1));
      } else if (sim.mode === 'idle') {
        sim.idleTimer += dt;
        if (sim.idleTimer >= sim.nextWanderSec) {
          sim.idleTimer = 0;
          sim.nextWanderSec = 10 + Math.random() * 8;
          orderWander();
        }
      }

      if (sim.mode === 'work' && sim.activeWorkPropId) {
        activeDeskIds.add(sim.activeWorkPropId);
      }

      cadet.group.position.set(sim.x, 0, sim.z);
      cadet.group.rotation.y = sim.yaw;

      // 3. Cadet hierarchical pose animation (expects now in ms)
      let lookTargetWorld = null;
      if (sim.mode === 'lookup') {
        lookTargetWorld = camera.position;
      } else if (sim.mode === 'idle' && sim.pointerWorld) {
        const cursorDist = Math.hypot(sim.pointerWorld.x - sim.x, sim.pointerWorld.z - sim.z);
        if (cursorDist < 4.5) {
          lookTargetWorld = camera.position;
        }
      }
      const poseMode = sim.mode === 'work' ? 'type' : sim.mode === 'walk' ? 'walk' : 'idle';
      if (typeof cadet.setPose === 'function') {
        cadet.setPose(poseMode, dt, nowMs, {
          speed: moveSpeed,
          lookTargetWorld,
          workHeat: sim.mode === 'work' ? 0.85 : 0,
        });
      }
    }

    // 4. Update station mesh, space backdrop, planetary terrain, destination ring, and props
    if (state.stationMesh && typeof state.stationMesh.update === 'function') {
      state.stationMesh.update(dt, nowMs);
    }
    if (spaceBackdrop && typeof spaceBackdrop.update === 'function') {
      spaceBackdrop.update(dt, nowMs);
    }
    if (terrain3d && state.terrain && typeof terrain3d.update === 'function') {
      terrain3d.update(dt, nowMs);
    }
    destMarker.update(dt, nowSec);

    const isOrch = state.layout === 'orchestration';
    for (const entry of state.props) {
      const isWorkingDesk = activeDeskIds.has(entry.doc.id);
      const isBayRunning = isOrch && entry.doc.t === 'bay';
      const isFilterScanning = isOrch && entry.doc.t === 'filter' && filterScanning;
      const targetHeat = isWorkingDesk
        ? 0.88
        : isBayRunning
        ? 0.72
        : entry.doc.t === 'comms_dish'
        ? (isOrch ? 0.65 : 0.35)
        : 0.12;
      entry.heat += (targetHeat - entry.heat) * clamp(dt * 4.5, 0, 1);

      if (entry.obj && typeof entry.obj.update === 'function') {
        entry.obj.update(dt, nowMs, {
          work: isWorkingDesk || isBayRunning,
          occupied: isWorkingDesk || isBayRunning,
          running: isBayRunning,
          scanning: isFilterScanning,
          heat: isWorkingDesk ? 0.88 : entry.heat,
        });
      }

      // Periodic capability firing pulses in Orchestration mode
      if (entry.obj && typeof entry.obj.setPulse === 'function') {
        if (isOrch && (
          entry.doc.t === 'comms_dish' ||
          entry.doc.t === 'workbench' ||
          entry.doc.t === 'connector_portal' ||
          entry.doc.t === 'war_intelcab'
        )) {
          const wave = Math.max(0, Math.sin(nowSec * 2.1 + entry.doc.x * 0.45));
          const pulse = wave > 0.35 ? (wave - 0.35) / 0.65 : 0;
          const pCol = entry.doc.t === 'workbench' ? 0xffaa33
            : entry.doc.t === 'connector_portal' ? 0xb46bff
            : entry.doc.t === 'war_intelcab' ? 0x57bd8b
            : 0x4ecedd;
          entry.obj.setPulse(pulse * 0.9, pCol);
        } else {
          entry.obj.setPulse(0);
        }
      }

      // Dynamic cyan work light spill on active desks
      if (entry.workLight) {
        if (isWorkingDesk) {
          const shimmer = 1 + Math.sin(nowSec * 14.5) * 0.06 + Math.cos(nowSec * 23.1) * 0.04;
          entry.workLight.intensity = 2.45 * shimmer;
        } else {
          entry.workLight.intensity =
            entry.baseLightIntensity * (0.94 + Math.sin(nowSec * 2.2 + entry.doc.x) * 0.06);
        }
      }
    }
  }

  function renderOnce() {
    if (state.contextLost) return;
    updateStationDepth(camera);
    if (state.fx.bloom && composer && composerOk) {
      try {
        composer.render();
      } catch (err) {
        console.warn('[stage3d] Composer render failed, switching to direct render:', err);
        composerOk = false;
        renderer.render(scene, camera);
        state.sceneDrawCalls = renderer.info.render.calls;
        state.sceneTriangles = renderer.info.render.triangles;
      }
    } else {
      renderer.render(scene, camera);
      state.sceneDrawCalls = renderer.info.render.calls;
      state.sceneTriangles = renderer.info.render.triangles;
    }
    state.frames++;
    if (state.frames === 1) {
      refreshStatsPill();
    }
    updateDomOverlays();

    if (!isReady) {
      isReady = true;
      resolveReady(api);
    }
  }

  // Telemetry accumulators
  let lastTickMs = performance.now();
  let fpsSampleCount = 0;
  let fpsSampleStart = performance.now();

  function refreshStatsPill() {
    if (!statsPillEl) return;
    const calls = state.sceneDrawCalls || renderer.info.render.calls;
    const tris = state.sceneTriangles || renderer.info.render.triangles;
    const triStr =
      tris >= 1000
        ? `${(tris / 1000).toFixed(1)}K`
        : String(tris);
    statsPillEl.textContent = `${state.fps} FPS · ${calls} DRW · ${triStr} TRI`;
  }

  function updateTelemetryPill(nowMs) {
    fpsSampleCount++;
    const elapsed = nowMs - fpsSampleStart;
    if (elapsed >= 350) {
      state.fps = Math.round((fpsSampleCount * 1000) / elapsed);
      fpsSampleCount = 0;
      fpsSampleStart = nowMs;
      refreshStatsPill();
    }
  }

  function animate(nowMs) {
    requestAnimationFrame(animate);
    if (state.contextLost) return;

    // Idle frame-pacing: throttle to ~12 fps when nothing is moving and idle-saver is on
    if (state.fx.idleSaver) {
      const idleDuration = nowMs - state.lastActivityAt;
      const isStatic =
        state.layout !== 'orchestration' &&
        sim.mode === 'idle' &&
        !camAnim.active &&
        state.cameraPreset !== 'orbit' &&
        idleDuration > 2000;
      if (isStatic && nowMs - state.lastRenderAt < 83) {
        return;
      }
    }

    const dt = clamp((nowMs - lastTickMs) / 1000, 0.001, 0.08);
    lastTickMs = nowMs;
    state.lastRenderAt = nowMs;

    stepSimulation(dt, nowMs);
    renderOnce();
    updateTelemetryPill(nowMs);
  }

  /* --------------------------------------------------------------------------
     STATS & PUBLIC DEBUG / VERIFICATION API (window.__SWITCHYARD_3D__)
     ------------------------------------------------------------------------ */
  function countSceneMeshes() {
    let meshes = 0;
    scene.traverse((obj) => {
      if (obj.isMesh) meshes++;
    });
    return meshes;
  }

  function getStats() {
    const curTile = worldToTile(sim.x, sim.z);
    return {
      ready: isReady,
      frames: state.frames,
      fps: state.fps,
      drawCalls: state.sceneDrawCalls || renderer.info.render.calls,
      triangles: state.sceneTriangles || renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      meshCount: countSceneMeshes(),
      layout: state.layout,
      theme: state.theme,
      terrain: state.terrain || 'space',
      crewCount: state.layout === 'orchestration' ? state.orchCrew.length : 1,
      cutaway: state.cutaway,
      cameraPreset: state.cameraPreset,
      cadetState: sim.mode,
      cadetTile: curTile,
      hoveredPropId: state.hoveredPropId,
      propCount: state.props.length,
      roomCount: state.station ? state.station.rooms().length : 0,
      bloom: state.fx.bloom && composerOk,
      scanlines: state.fx.scanlines,
      idleSaver: state.fx.idleSaver,
    };
  }

  const api = {
    ready: readyPromise,
    setCameraPreset(name, opts) {
      applyCameraPreset(name, { smooth: !!(opts && opts.smooth) });
      renderOnce();
      return state.cameraPreset;
    },
    setLayout(name) {
      buildSceneForLayout(name);
      stepSimulation(0.016, performance.now());
      renderOnce();
      return state.layout;
    },
    setTheme(name) {
      setTheme(name);
      renderOnce();
      return state.theme;
    },
    setTerrain(themeId) {
      setTerrain(themeId);
      stepSimulation(0.016, performance.now());
      renderOnce();
      return state.terrain || 'space';
    },
    setCutaway(mode) {
      setCutaway(mode);
      renderOnce();
      return state.cutaway;
    },
    setFx(key, enabled) {
      setFx(key, enabled);
      renderOnce();
      return Object.assign({}, state.fx);
    },
    commandWork(opts) {
      const immediate = !(opts && opts.walk === true);
      const ok = orderWork({
        propId: opts && opts.propId ? resolvePropForApi(opts.propId) : null,
        immediate,
      });
      stepSimulation(0.016, performance.now() + 1000);
      renderOnce();
      return ok;
    },
    commandWalk(tx, ty) {
      const ok = commandWalk(tx, ty);
      stepSimulation(0.016, performance.now());
      renderOnce();
      return ok;
    },
    commandWander() {
      const ok = orderWander();
      renderOnce();
      return ok;
    },
    commandLookUp() {
      orderLookUp();
      stepSimulation(0.016, performance.now());
      renderOnce();
      return true;
    },
    hoverProp(propId) {
      const resolved = resolvePropForApi(propId);
      setHoveredProp(resolved, true);
      renderOnce();
      return state.hoveredPropId;
    },
    listProps() {
      return state.props.map((e) => ({
        id: e.doc.id,
        type: e.doc.t,
        x: e.doc.x,
        y: e.doc.y,
        w: e.doc.w,
        h: e.doc.h,
        label: (PROP_LABELS && PROP_LABELS[e.doc.t]) || e.doc.t,
      }));
    },
    stats: getStats,
    renderStill() {
      if (camAnim.active) {
        camera.position.copy(camAnim.goalPos);
        controls.target.copy(camAnim.goalTarget);
        camAnim.active = false;
      }
      controls.update();
      stepSimulation(0.016, performance.now());
      renderOnce();
      refreshStatsPill();
      return getStats();
    },
  };

  window.__SWITCHYARD_3D__ = api;

  // Boot default starter layout & start RAF loop
  setTheme('amber');
  buildSceneForLayout('starter');
  stepSimulation(0.016, performance.now());
  renderOnce();
  requestAnimationFrame(animate);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initStage3D, { once: true });
} else {
  initStage3D();
}
