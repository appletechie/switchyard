/* renderer3d-stage.test.js — Complete Phases 1–4 3D Renderer Verification Gate.
 * Locks:
 *   1. Desktop staging (scripts/stage-frontend-dist.mjs) ships all required 3D runtime assets.
 *   2. Offline asset & ESM gate (scripts/validate-3d-assets.mjs) passes with 0 errors and 0 warnings.
 *   3. station-mesh.js stays strictly within draw-call budgets (<40 starter, <60 multi-room) + shared matLib safety.
 *   4. terrain-3d.js stays <15 draw calls across all 7 planetary biomes with clean clearing & dispose.
 *   5. build-overlay-3d.js handles null, empty, and rich BuildOverlayState safely.
 *   6. props-3d.js instantiates all starter & orchestration props under improved batched draw-call budget (<120 starter).
 *   7. cadet-3d.js instantiates all 54 DATA.SKINS across all 6 poses (idle, walk, sit, type, sleep, await).
 *   8. orchestration-3d.js updates cleanly with belts (<15 draws for 10-tile line), crates, ghosts, jams, pallets,
 *      summonLinks, handoffBoxes, sendCrates, and deskFlashes, and disposes cleanly.
 *   9. glb-loader.js, skinstage-3d.js, and portraits-3d.js fail open cleanly in non-WebGL Node environments.
 * Zero external npm dependencies (uses Node built-in node:test + node:assert/strict). */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');

const REQUIRED_3D_ASSETS = [
  'vendor/three/three.module.min.js',
  'vendor/three/OrbitControls.js',
  'vendor/three/postprocessing.js',
  'vendor/three/GLTFLoader.js',
  'vendor/three/DRACOLoader.js',
  'vendor/three/BufferGeometryUtils.js',
  'assets/models3d/manifest.json',
  'renderer3d/glb-loader.js',
  'renderer3d/skinstage-3d.js',
  'renderer3d/portraits-3d.js',
  'renderer3d/terrain-3d.js',
  'renderer3d/backdrop-3d.js',
  'renderer3d/foundry-3d.js',
  'renderer3d/orchestration-3d.js',
  'renderer3d/world3d.js',
  'renderer3d/viewport-controls.js',
  'renderer3d/overlays-3d.js',
  'renderer3d/build-overlay-3d.js',
  'renderer3d/station-mesh.js',
  'renderer3d/props-3d.js',
  'renderer3d/cadet-3d.js',
  'renderer3d/textures.js',
  'renderer3d/stage3d.js',
  'css/world3d.css',
  'css/prototype-3d.css',
  '3d-prototype.html',
];

function importLocal(relFromRoot) {
  return import(pathToFileURL(path.join(ROOT, relFromRoot)).href);
}

function loadWorldModel() {
  if (!globalThis.U) {
    globalThis.U = require(path.join(FRONTEND, 'js', 'util.js'));
  }
  return require(path.join(FRONTEND, 'app', 'worldmodel.js'));
}

function loadAllSkinIds() {
  const src = fs.readFileSync(path.join(FRONTEND, 'app', 'data-shim.js'), 'utf8');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(src + '\nthis.__SKINS__ = Object.keys(DATA.SKINS);', ctx);
  return ctx.__SKINS__;
}

function countVisibleDrawCalls(root) {
  let totalMeshes = 0;
  let visibleDraws = 0;
  let tris = 0;
  function walk(obj, parentVis) {
    const vis = parentVis && obj.visible;
    if ((obj.isMesh || obj.isLine || obj.isLineSegments || obj.isPoints) && obj.geometry) {
      const pos = obj.geometry.getAttribute('position');
      if (pos) {
        for (let i = 0; i < pos.array.length; i++) {
          assert.ok(Number.isFinite(pos.array[i]), `Non-finite vertex in ${obj.name || 'unnamed'}`);
        }
      }
      if (obj.isMesh) {
        totalMeshes++;
        const drawn = vis && !(obj.material && obj.material.colorWrite === false);
        if (drawn) visibleDraws++;
        const idx = obj.geometry.getIndex();
        const mult = obj.isInstancedMesh ? obj.count : 1;
        tris += (idx ? idx.count / 3 : (pos ? pos.count / 3 : 0)) * mult;
      }
    }
    for (const ch of obj.children) walk(ch, vis);
  }
  walk(root, true);
  return { totalMeshes, visibleDraws, tris: Math.round(tris) };
}

test('1. stage-frontend-dist stages all required 3D runtime assets and plan() accounts for them', async () => {
  const stageMod = await importLocal('scripts/stage-frontend-dist.mjs');
  assert.equal(typeof stageMod.shouldStage, 'function', 'shouldStage must be exported');
  assert.equal(typeof stageMod.plan, 'function', 'plan must be exported');

  let requiredBytes = 0;
  for (const rel of REQUIRED_3D_ASSETS) {
    const abs = path.join(FRONTEND, rel);
    assert.ok(fs.existsSync(abs), `Required 3D asset missing on disk: frontend/${rel}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.isFile() && stat.size > 0, `Required 3D asset must be non-empty file: frontend/${rel}`);
    assert.equal(stageMod.shouldStage(rel), true, `shouldStage("${rel}") must return true`);
    requiredBytes += stat.size;
  }

  // Non-runtime industrial review folders remain dropped
  assert.equal(stageMod.shouldStage('assets/industrial/batch03/foo.png'), false);

  const p = stageMod.plan();
  assert.ok(p && p.kept && p.dropped, 'plan() must return { kept, dropped }');
  assert.ok(p.kept.files >= REQUIRED_3D_ASSETS.length, 'plan().kept.files must include all 3D assets');
  assert.ok(p.kept.bytes >= requiredBytes, 'plan().kept.bytes must cover all 3D asset bytes');
});

test('2. validate-3d-assets.mjs runValidation() passes with 0 errors and 0 warnings', async () => {
  const validator = await importLocal('scripts/validate-3d-assets.mjs');
  assert.equal(typeof validator.runValidation, 'function');
  const res = validator.runValidation({ rootDir: ROOT });
  assert.equal(res.passed, true, `Validation failed: ${JSON.stringify(res.errors)}`);
  assert.equal(res.errors.length, 0, `Unexpected validation errors: ${JSON.stringify(res.errors)}`);
  assert.equal(res.warnings.length, 0, `Unexpected validation warnings: ${JSON.stringify(res.warnings)}`);
  assert.ok(res.offline && res.offline.filesScanned >= 20, 'Offline scan must check vendor + renderer3d modules');
});

test('3. station-mesh.js stays strictly within draw-call budgets (<40 starter, <60 multi-room) and preserves shared matLib', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const SM = await importLocal('frontend/renderer3d/station-mesh.js');
  const WorldModel = loadWorldModel();

  assert.equal(typeof SM.tileToWorld, 'function');
  assert.equal(typeof SM.worldToTile, 'function');
  assert.equal(typeof SM.createStationMesh, 'function');
  assert.equal(typeof SM.createSpaceBackdrop, 'function');

  let sharedDisposed = 0;
  const sharedMat = new THREE.MeshStandardMaterial({ color: 0x262c36 });
  sharedMat.dispose = () => { sharedDisposed++; };
  const mockMatLib = {
    wall: sharedMat,
    wallTrim: sharedMat,
    hull: sharedMat,
    hullDark: sharedMat,
    metal: sharedMat,
    metalLight: sharedMat,
    brass: sharedMat,
    hazard: sharedMat,
    floorMatFor: () => sharedMat,
  };

  // Starter layout
  const starter = WorldModel.create(WorldModel.starterDoc());
  const geoStarter = starter.projectGeometry();
  const smStarter = SM.createStationMesh(THREE, geoStarter, mockMatLib);
  for (const mode of ['smart', 'low', 'full']) {
    smStarter.setCutawayMode(mode);
    const stats = countVisibleDrawCalls(smStarter.group);
    assert.ok(stats.visibleDraws < 40, `Starter draw calls in "${mode}" mode (${stats.visibleDraws}) must be < 40`);
    assert.ok(stats.tris > 1000, 'Starter station should have non-trivial geometry');
  }
  assert.ok(smStarter.group.getObjectByName('floor:deckPaint'), 'The open starter deck has navigation marks');
  smStarter.update(0.016, 1.0);
  smStarter.dispose();

  // Multi-room layout (5 zones + hallways + sealed airlock)
  const multi = WorldModel.create(WorldModel.starterDoc());
  multi.placeHallway({ name: 'OPS HALL', rect: { x1: 18, y1: 4, x2: 22, y2: 6 } });
  multi.addRoom({ name: 'RESEARCH LAB', kind: 'lab', floorStyle: 'cobalt', floorMat: 'tile', rect: { x1: 23, y1: 1, x2: 33, y2: 9 } });
  multi.placeHallway({ name: 'DOCK HALL', rect: { x1: 6, y1: 11, x2: 8, y2: 13 } });
  multi.addRoom({ name: 'OPS BAY', kind: 'factory', floorStyle: 'rust', floorMat: 'tread', rect: { x1: 2, y1: 14, x2: 14, y2: 20 } });
  const al = multi.addProp({ t: 'airlock', x: 25, y: 2, w: 1, h: 1, block: true });
  if (al.ok) multi.setDoorState(al.id, 'closed');

  const geoMulti = multi.projectGeometry();
  const smMulti = SM.createStationMesh(THREE, geoMulti, mockMatLib);
  for (const mode of ['smart', 'low', 'full']) {
    smMulti.setCutawayMode(mode);
    const stats = countVisibleDrawCalls(smMulti.group);
    assert.ok(stats.visibleDraws < 60, `Multi-room draw calls in "${mode}" mode (${stats.visibleDraws}) must be < 60`);
  }
  smMulti.update(0.016, 2.0);
  smMulti.dispose();

  assert.equal(sharedDisposed, 0, 'stationMesh.dispose() must never dispose shared matLib materials');
});

test('4. terrain-3d.js stays < 15 draw calls across all 7 planetary biomes with clean clearing and dispose', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { createTerrain3D, TERRAIN_THEMES, normalizeTerrainTheme } = await importLocal('frontend/renderer3d/terrain-3d.js');

  assert.equal(TERRAIN_THEMES.length, 7, 'Expected 7 terrain themes');
  assert.equal(normalizeTerrainTheme('void'), null);
  assert.equal(normalizeTerrainTheme('lunar'), 'moon');
  assert.equal(normalizeTerrainTheme('unknown-planet'), 'moon');

  const bounds = { minX: 3, maxX: 21, minZ: 3, maxZ: 14, width: 18, depth: 11, centerX: 12, centerZ: 8.5 };
  const terrain = createTerrain3D(THREE, null);
  assert.equal(terrain.group.visible, false, 'Terrain starts hidden before setTheme');

  for (const theme of TERRAIN_THEMES) {
    const resolved = terrain.setTheme(theme, bounds);
    assert.equal(resolved, theme);
    assert.equal(terrain.group.visible, true);
    const stats = countVisibleDrawCalls(terrain.group);
    assert.ok(stats.visibleDraws > 0 && stats.visibleDraws < 15, `Terrain "${theme}" draw calls (${stats.visibleDraws}) must be in [1, 14]`);
    terrain.update(0.016, 1.0);
  }

  terrain.setTheme('void', bounds);
  assert.equal(terrain.group.visible, false, 'void theme must hide terrain');
  terrain.dispose();
});

test('5. build-overlay-3d.js handles null, empty, and rich BuildOverlayState safely with zero throws', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { createBuildOverlay3D } = await importLocal('frontend/renderer3d/build-overlay-3d.js');
  const WorldModel = loadWorldModel();

  const geo = WorldModel.create(WorldModel.starterDoc()).projectGeometry();
  const overlay = createBuildOverlay3D(THREE, null);

  assert.equal(overlay.group.visible, false);
  overlay.setVisible(true);
  assert.equal(overlay.group.visible, true);

  assert.doesNotThrow(() => overlay.update(null, 0.016, 0));
  assert.doesNotThrow(() => overlay.update({}, 0.016, 0.016));

  const fullState = {
    geo,
    geoVer: 3,
    origin: geo.origin,
    activeTool: 'room',
    hoverTile: { tx: 6, ty: 4 },
    selectedRoomId: Object.keys(geo.zones)[0],
    selectedPropIds: new Set([geo.props[0].id]),
    roomGhost: { rect: { x1: 18, y1: 2, x2: 24, y2: 8 }, ok: true },
    hallGhost: { rect: { x1: 18, y1: 4, x2: 20, y2: 5 }, ok: false },
    propGhost: { t: 'desk', x: 8, y: 4, w: 2, h: 1, r: 2, ok: true },
    clipGhost: {
      x: 2, y: 2, w: 6, h: 2, ok: true,
      nodes: [{ t: 'intake', x: 0, y: 0, w: 2, h: 2 }, { t: 'outbox', x: 4, y: 0, w: 2, h: 2 }],
      belts: [{ x: 2, y: 1, d: 'E' }, { x: 3, y: 1, d: 'E' }],
    },
    selectBox: { x1: 1, y1: 1, x2: 5, y2: 4 },
    beltPreview: { ok: true, tiles: [{ x: 4, y: 5, dir: 'E' }, { x: 5, y: 5, dir: 'S' }] },
    sendLinks: [{ from: { x: 10, y: 5, w: 2, h: 2 }, to: { x: 2, y: 5, w: 2, h: 2 }, live: true }],
    validation: {
      badTiles: [{ x: 3, y: 3, level: 'error' }, { x: 4, y: 4, level: 'warn' }],
      badNodes: [{ id: geo.props[0].id, level: 'error' }],
      nags: [{ propId: geo.props[1].id, level: 'warn' }],
    },
  };

  assert.doesNotThrow(() => overlay.update(fullState, 0.016, 1.0));
  const stats = countVisibleDrawCalls(overlay.group);
  assert.ok(stats.visibleDraws > 5, 'Full build overlay should emit visible 3D primitives');

  assert.doesNotThrow(() => overlay.update(fullState, 0.016, 1.016));
  fullState.selectedPropIds = new Set([geo.props[0].id, geo.props[1].id]);
  assert.doesNotThrow(() => overlay.update(fullState, 0.016, 1.032));

  overlay.setVisible(false);
  assert.equal(overlay.group.visible, false);
  assert.doesNotThrow(() => overlay.dispose());
});

test('6. props-3d.js builds starter + orchestration props cleanly under batched draw-call budget (<120 starter)', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { createProp3D, PROP_LABELS, SURFACE_MOUNT_Y } = await importLocal('frontend/renderer3d/props-3d.js');
  const WorldModel = loadWorldModel();

  assert.ok(PROP_LABELS && typeof PROP_LABELS === 'object');
  assert.ok(Number.isFinite(SURFACE_MOUNT_Y) && SURFACE_MOUNT_Y > 0.3);

  // Measure starter 8 hero props combined visible draw calls after Phase 4 mergeGeometries batching
  const starterProps = WorldModel.create(WorldModel.starterDoc()).projectGeometry().props;
  let starterDraws = 0;
  for (const p of starterProps) {
    const inst = createProp3D(THREE, p, null);
    assert.ok(inst && inst.group, `createProp3D failed for starter prop ${p.t}`);
    inst.update(0.016, 1.5, { work: true, occupied: true, heat: 0.85, scanning: true, pulsed: 0.8 });
    const st = countVisibleDrawCalls(inst.group);
    starterDraws += st.visibleDraws;
    inst.setHighlight(true);
    inst.setHighlight(false);
    if (typeof inst.setPulse === 'function') inst.setPulse(1.0);
    inst.dispose();
  }
  assert.ok(starterDraws < 120, `Starter 8 props draw calls (${starterDraws}) must be < 120 after Phase 4 batching`);

  // Verify all key orchestration, hub, furniture, surface-mounted, and flat decal props
  const catalogSuite = [
    { id: 'c1', t: 'filter', x: 0, y: 0, w: 1, h: 1, r: 0 },
    { id: 'c2', t: 'splitter', x: 1, y: 0, w: 1, h: 1, r: 1 },
    { id: 'c3', t: 'merger', x: 2, y: 0, w: 1, h: 1, r: 2 },
    { id: 'c4', t: 'joiner', x: 3, y: 0, w: 1, h: 1, r: 3 },
    { id: 'c5', t: 'loop', x: 4, y: 0, w: 1, h: 1, r: 0 },
    { id: 'c6', t: 'bay', x: 5, y: 0, w: 2, h: 2 },
    { id: 'c7', t: 'intake', x: 7, y: 0, w: 2, h: 2 },
    { id: 'c8', t: 'outbox', x: 9, y: 0, w: 2, h: 2 },
    { id: 'c9', t: 'missionboard', x: 0, y: 3, w: 2, h: 1 },
    { id: 'c10', t: 'trophycase', x: 2, y: 3, w: 2, h: 1 },
    { id: 'c11', t: 'connector_portal', x: 4, y: 3, w: 1, h: 1 },
    { id: 'c12', t: 'console', x: 5, y: 3, w: 2, h: 1 },
    { id: 'c13', t: 'consoleL', x: 7, y: 3, w: 2, h: 2 },
    { id: 'c14', t: 'bigscreen', x: 9, y: 3, w: 2, h: 1 },
    { id: 'c15', t: 'holotable', x: 0, y: 6, w: 2, h: 2 },
    { id: 'c16', t: 'deskterminal', x: 2, y: 6, w: 1, h: 1, mount: 'surface' },
    { id: 'c17', t: 'arcade', x: 3, y: 6, w: 1, h: 1 },
    { id: 'c18', t: 'coffee', x: 4, y: 6, w: 1, h: 1 },
    { id: 'c19', t: 'bookshelf', x: 5, y: 6, w: 2, h: 1 },
    { id: 'c20', t: 'tv', x: 7, y: 6, w: 1, h: 1 },
    { id: 'c21', t: 'sidetable', x: 8, y: 6, w: 1, h: 1 },
    { id: 'c22', t: 'airlock', x: 9, y: 6, w: 1, h: 1, door: 'closed' },
    { id: 'c23', t: 'chair', x: 0, y: 8, w: 1, h: 1 },
    { id: 'c24', t: 'couch', x: 1, y: 8, w: 2, h: 1 },
    { id: 'c25', t: 'bed', x: 3, y: 8, w: 2, h: 2 },
    { id: 'c26', t: 'rug', x: 5, y: 8, w: 2, h: 2, flat: true, block: false },
  ];

  for (const p of catalogSuite) {
    const inst = createProp3D(THREE, p, null);
    assert.ok(inst && inst.group, `createProp3D failed for ${p.t}`);
    inst.update(0.016, 2.0, { work: true, occupied: true, heat: 0.7, scanning: true, pulsed: 0.5 });
    const st = countVisibleDrawCalls(inst.group);
    assert.ok(st.visibleDraws > 0, `Prop ${p.t} emitted 0 visible draw calls`);
    if (p.mount === 'surface') {
      inst.group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(inst.group);
      assert.ok(box.min.y >= SURFACE_MOUNT_Y - 0.05, `Surface-mounted ${p.t} min.y (${box.min.y.toFixed(3)}) should lift to table height`);
    }
    inst.dispose();
  }
});

test('Rug borders frame a single visible surface even in rotated layouts', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { createProp3D } = await importLocal('frontend/renderer3d/props-3d.js');
  for (const [t, w, h, r] of [['rug', 4, 3, 0], ['rug', 3, 4, 1], ['rug_small', 3, 3, 2], ['rug_large', 5, 5, 3]]) {
    const rug = createProp3D(THREE, { id: t, t, w, h, r }, null);
    try {
      rug.group.updateMatrixWorld(true);
      const meshes = [];
      rug.group.traverseVisible(obj => { if (obj.isMesh) meshes.push(obj); });
      assert.equal(meshes.length, 2, 'border strips should batch together');
      const sample = (x, z) => {
        const ray = new THREE.Raycaster(new THREE.Vector3(x, 2, z), new THREE.Vector3(0, -1, 0));
        const hits = ray.intersectObjects(meshes, false);
        assert.equal(hits.length, 1, `${t} at ${x},${z} should have exactly one upward-facing surface`);
        return hits[0].object.material;
      };
      const center = sample(w * 0.47, h * 0.58);
      const border = sample(0.08, h * 0.4);
      assert.notEqual(center, border);
      assert.equal(sample(w - 0.08, h * 0.4), border);
      assert.equal(sample(w * 0.4, 0.08), border);
      assert.equal(sample(w * 0.4, h - 0.08), border);
    } finally {
      rug.dispose();
    }
  }
});

test('each appearance tile maps to a distinct 3D backdrop, with safe fallback to orbit', async () => {
  const { backdropState } = await importLocal('frontend/renderer3d/backdrop-3d.js');
  for (const id of ['galaxy', 'belt', 'nursery']) {
    assert.deepEqual(backdropState(id), { id, terrain: null, sky: id });
  }
  for (const id of ['ocean', 'city', 'forest', 'moon']) {
    assert.deepEqual(backdropState(id), { id, terrain: id, sky: null });
  }
  for (const id of ['void', 'unknown', null]) {
    assert.deepEqual(backdropState(id), { id: 'void', terrain: null, sky: null });
  }
});

test('3D skies wait for artwork, switch under reduced motion and release the texture on landing', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { createSkySurface } = await importLocal('frontend/renderer3d/backdrop-3d.js');
  const original = new THREE.Color(0x111111);
  const scene = { background: original };
  const surface = createSkySurface(THREE, scene, () => ({ getContext() { return { canvas: this }; } }));
  let id = 'galaxy', baked = false, draws = 0;
  const sky = { getBackdrop: () => id, draw() { draws++; if (baked) return true; } };
  const frame = now => surface.draw(sky, id, 640, 480, now, 0, 0, true);
  assert.equal(frame(0), false);
  assert.equal(scene.background, original);
  baked = true;
  assert.equal(frame(16), true);
  const texture = scene.background;
  assert.ok(texture.isCanvasTexture);
  assert.equal(frame(80), true);
  assert.equal(draws, 2);
  id = 'belt';
  assert.equal(frame(81), true);
  assert.equal(draws, 3);
  let disposed = 0;
  texture.addEventListener('dispose', () => disposed++);
  id = null;
  assert.equal(frame(82), false);
  assert.equal(scene.background, original);
  surface.dispose();
  assert.equal(disposed, 1);
});

test('Deck details remain separable in a 24-bit depth buffer at station scale', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { updateStationDepth } = await importLocal('frontend/renderer3d/station-mesh.js');
  const camera = new THREE.PerspectiveCamera(38, 1.3, 0.1, 450);
  for (const radius of [60, 90, 180, 3.2]) {
    camera.position.set(0, radius, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    updateStationDepth(camera);
    const depth = y => new THREE.Vector3(0, y, 0).project(camera).z * 0.5 * (2 ** 24 - 1);
    assert.ok(depth(0) - depth(0.002) > 8, `nearby surfaces need distinct depth values at radius ${radius}`);
    if (radius < 4) assert.equal(camera.near, 0.1, 'keep close-up clipping unchanged');
  }
});

test('7. cadet-3d.js instantiates all 54 DATA.SKINS across all 6 poses cleanly', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { createCadet3D, SKIN_PRESETS } = await importLocal('frontend/renderer3d/cadet-3d.js');

  const skinIds = loadAllSkinIds();
  assert.equal(skinIds.length, 54, `Expected 54 DATA.SKINS, found ${skinIds.length}`);

  const poses = ['idle', 'walk', 'sit', 'type', 'sleep', 'await'];
  const lookTarget = { x: 12, y: 2, z: 14 };

  for (let i = 0; i < skinIds.length; i++) {
    const skin = skinIds[i];
    assert.ok(SKIN_PRESETS && SKIN_PRESETS[skin], `SKIN_PRESETS missing entry for DATA.SKINS.${skin}`);
    const cadet = createCadet3D(THREE, null, {
      skin,
      color: i % 2 ? '#4ecedd' : '#f2b354',
      isHero: i === 0,
      role: i === 0 ? 'overseer' : 'engineer',
    });
    assert.ok(cadet && cadet.group, `createCadet3D failed for skin "${skin}"`);
    for (const mode of poses) {
      cadet.setPose(mode, 0.032, 1.5, { speed: mode === 'walk' ? 2.4 : 0, lookTargetWorld: lookTarget, workHeat: 0.8 });
    }
    assert.ok(Number.isFinite(cadet.headAnchorY) && cadet.headAnchorY > 0.4, `Invalid headAnchorY for ${skin}`);
    const st = countVisibleDrawCalls(cadet.group);
    assert.ok(st.visibleDraws < 80, `Skin ${skin} exceeds the joint batching budget (${st.visibleDraws} draws)`);
    assert.ok(st.visibleDraws > 0, `Skin "${skin}" produced 0 visible meshes`);
    cadet.setHighlight(true);
    cadet.setHighlight(false);
    cadet.dispose();
  }
});

test('8. orchestration-3d.js handles belts (<15 draws for 10-tile line), crates, ghosts, jams, pallets, links & flashes', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { createOrchestrationLayer } = await importLocal('frontend/renderer3d/orchestration-3d.js');

  const orch = createOrchestrationLayer(THREE, null);
  assert.ok(orch && orch.group && typeof orch.update === 'function' && typeof orch.dispose === 'function');

  // 10-tile belt line (mixed live + idle) to verify Phase 4 belt batching budget (<15 draws)
  const belts = [];
  const beltLiveSet = {};
  for (let i = 0; i < 10; i++) {
    belts.push({ x: 4 + i, y: 6, dir: i < 7 ? 'E' : 'S' });
    if (i < 6) beltLiveSet[`${4 + i},6`] = true;
  }

  // First check pure belt draw-call count
  orch.update({ T: 12, now: 1000, dt: 0.016, conveyor: { belts, beltLiveSet }, orchestration: {} }, 0.016, 1000);
  const beltOnlyStats = countVisibleDrawCalls(orch.group);
  assert.ok(beltOnlyStats.visibleDraws > 0 && beltOnlyStats.visibleDraws < 15, `10-tile belt draw calls (${beltOnlyStats.visibleDraws}) must be < 15`);

  // Full live orchestration snapshot
  const fullSnap = {
    T: 12,
    now: 2500,
    dt: 0.016,
    conveyor: {
      belts,
      beltLiveSet,
      boxes: [
        { id: 'b1', x: 5.4, y: 6.5, kind: 'inbound', scale: 1.0 },
        { id: 'b2', x: 8.2, y: 6.5, kind: 'product', scale: 1.0 },
        { id: 'b3', x: 10.6, y: 6.5, kind: 'slag', scale: 0.9 },
      ],
      ghostBoxes: [{ id: 'g1', x: 6.5, y: 6.5, kind: 'inbound' }],
      queueJams: [{ x: 3, y: 6, count: 4 }],
      shippedPallets: [{ x: 14, y: 6, count: 5 }],
    },
    orchestration: {
      summonLinks: [{ id: 's1', fromPx: 120, fromPy: 72, toPx: 220, toPy: 96, color: '#4ecedd', active: true }],
      handoffBoxes: [{ id: 'h1', ax: 120, ay: 72, bx: 220, by: 96, t: 0.45, kind: 'product' }],
      sendCrates: [{ id: 'sc1', ax: 168, ay: 72, bx: 48, by: 72, t: 0.6, kind: 'result' }],
      deskFlashes: [{ id: 'df1', x: 11, y: 4, w: 2, h: 1, alpha: 0.85 }],
    },
  };

  assert.doesNotThrow(() => orch.update(fullSnap, 0.016, 2500));
  const activeStats = countVisibleDrawCalls(orch.group);
  assert.ok(activeStats.visibleDraws > beltOnlyStats.visibleDraws, 'Active orchestration FX must render visible 3D objects');

  // Steady-frame & empty clear-out
  assert.doesNotThrow(() => orch.update(fullSnap, 0.016, 2516));
  assert.doesNotThrow(() => orch.update({ T: 12, now: 2600, dt: 0.016, conveyor: {}, orchestration: {} }, 0.016, 2600));
  assert.doesNotThrow(() => orch.dispose());
});

test('9. glb-loader.js, skinstage-3d.js, and portraits-3d.js fail open cleanly in non-WebGL Node environments', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const glbMod = await importLocal('frontend/renderer3d/glb-loader.js');
  const skinMod = await importLocal('frontend/renderer3d/skinstage-3d.js');
  const portMod = await importLocal('frontend/renderer3d/portraits-3d.js');

  // glb-loader.js: manifest loads or fails open cleanly, returns null for undeclared props/skins
  assert.equal(typeof glbMod.createGLBRegistry, 'function');
  const reg = glbMod.createGLBRegistry(THREE, null);
  await reg.ready;
  assert.equal(reg.hasProp('desk'), false);
  assert.equal(reg.hasSkin('blank'), false);
  assert.equal(reg.instantiateProp('desk', { id: 'p1', t: 'desk', x: 0, y: 0, w: 2, h: 1 }), null);
  assert.equal(reg.instantiateSkin('blank', { isHero: true }), null);
  assert.doesNotThrow(() => reg.dispose());

  // skinstage-3d.js: fails open cleanly without DOM/WebGL
  assert.ok(skinMod.SkinStage3D && typeof skinMod.SkinStage3D.mount === 'function');
  const handle = skinMod.SkinStage3D.mount(null, { skin: 'blank', isHero: true });
  assert.ok(handle && handle.mounted === false, 'SkinStage3D.mount(null) must return { mounted: false }');
  assert.doesNotThrow(() => skinMod.SkinStage3D.setSkin('ultron'));
  assert.doesNotThrow(() => skinMod.SkinStage3D.setAccent('#4ecedd'));
  assert.doesNotThrow(() => skinMod.SkinStage3D.dispose());

  // portraits-3d.js: fails open cleanly without DOM/WebGL
  assert.equal(portMod.renderAgentPortrait('blank', { isHero: true, size: 160 }), null);
  assert.equal(portMod.renderPropThumb('desk', { w: 2, h: 1, size: 160 }), null);
  const st = portMod.stats();
  assert.equal(st.contextActive, false);
  assert.equal(st.webglAvailable, false);
  assert.doesNotThrow(() => portMod.clearCache());
  assert.doesNotThrow(() => portMod.dispose({ clearCache: true }));
});


test('10. Orbital sky is deterministic, shares the horizon mask and releases its texture', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { createSpaceBackdrop } = await importLocal('frontend/renderer3d/station-mesh.js');
  const sky = createSpaceBackdrop(THREE);
  const other = createSpaceBackdrop(THREE);
  const uniforms = sky.group.getObjectByName('space-void-dome').material.uniforms;
  const clouds = uniforms.uClouds.value;
  assert.deepEqual(clouds.image.data, other.group.getObjectByName('space-void-dome').material.uniforms.uClouds.value.image.data);
  for (const stars of sky.group.children.filter(child => child.isPoints)) {
    assert.equal(stars.material.uniforms.uOrbit, uniforms.uOrbit);
  }
  sky.setOrbitVisible(false);
  assert.equal(uniforms.uOrbit.value, 0);
  sky.setOrbitVisible(true);
  assert.equal(uniforms.uOrbit.value, 1);
  sky.update(0.05);
  assert.equal(uniforms.uTime.value, 0.05);
  let disposed = false;
  clouds.addEventListener('dispose', () => { disposed = true; });
  sky.dispose();
  other.dispose();
  assert.ok(disposed);
});

test('trackpad reversals preserve the cursor anchor between damped camera frames', async () => {
  const { anchorWheelZoom } = await import(pathToFileURL(path.join(FRONTEND, 'renderer3d/world3d.js')).href);
  const displayed = { x: 12, z: 8.5 }, goal = { ...displayed };
  const cursor = { x: 7, z: 6 };
  let radius = 30, target = radius;
  // Reverse direction before the camera settles, including multiple wheel
  // ticks in a frame and multiple frames without input.
  for (const changes of [[3, 4, 5], [], [-4, -2], [1, -1], [-6], []]) {
    for (const change of changes) {
      target -= change;
      anchorWheelZoom(goal, displayed, cursor, change, radius);
    }
    for (const axis of ['x', 'z']) displayed[axis] += (goal[axis] - displayed[axis]) * .37;
    radius += (target - radius) * .37;
    assert.ok(Math.abs((cursor.x - displayed.x) / radius + 5 / 30) < 1e-12);
    assert.ok(Math.abs((cursor.z - displayed.z) / radius + 2.5 / 30) < 1e-12);
  }
  assert.ok(Math.abs(goal.x - 12) < 1e-12 && Math.abs(goal.z - 8.5) < 1e-12);
});

test('Foundry keeps every saved backdrop selectable and provides a 2D floor', async () => {
  const { backdropState } = await importLocal('frontend/renderer3d/backdrop-3d.js');
  const { createCanvas } = require('@napi-rs/canvas');
  const source = fs.readFileSync(path.join(FRONTEND, 'app', 'spacebg.js'), 'utf8');
  const skies = vm.runInNewContext(source + '\nSpaceBG;', {
    document: { createElement: () => createCanvas(1, 1) },
  });
  assert.equal(skies.getBackdrop(), 'foundry');
  assert.deepEqual(backdropState(skies.getBackdrop()), { id: 'foundry', terrain: null, sky: null });
  const ctx = createCanvas(240, 140).getContext('2d');
  assert.equal(skies.draw(ctx, 240, 140, 0, { panX: -30, panY: 30 }), true);
  assert.ok(new Set(ctx.getImageData(0, 0, 240, 140).data).size > 5, 'workshop tiles include surface detail');
  for (const id of ['void', 'belt', 'galaxy', 'nursery', 'ocean', 'city', 'foundry']) {
    assert.equal(skies.setBackdrop(id), id);
    assert.equal(backdropState(id).id, id);
  }
});

test('Follow tracks a placed selection and falls back to the current conversation', async () => {
  const { followSubject } = await importLocal('frontend/renderer3d/world3d.js');
  const bodies = new Map([['lead', {}], ['print', {}], ['supply', {}]]);
  assert.equal(followSubject(bodies, 'print', 'lead'), 'print');
  assert.equal(followSubject(bodies, 'supply', 'lead'), 'supply');
  bodies.delete('supply');
  assert.equal(followSubject(bodies, 'supply', 'print'), 'print');
  assert.equal(followSubject(bodies, 'supply', 'missing'), 'lead');
  bodies.clear();
  assert.equal(followSubject(bodies, 'print', 'lead'), undefined);
});

test('Camera fits the projected warehouse, including the team rail and narrow screens', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { planFoundry } = await importLocal('frontend/renderer3d/foundry-3d.js');
  const { floorFraming } = await importLocal('frontend/renderer3d/world3d.js');
  for (const [width, depth] of [[18, 11], [16, 34], [42, 14]]) {
    const { bounds: b } = planFoundry({ width, depth, centerX: 12, centerZ: 8.5 });
    for (const [w, h] of [[1440, 736], [960, 510], [390, 680]]) for (const top of [true, false]) {
      const fit = floorFraming(b, w, h, 38, top, true);
      const camera = new THREE.PerspectiveCamera(38, w/h, .1, 450);
      const target = new THREE.Vector3(fit.x, 0, fit.z);
      camera.position.setFromSphericalCoords(fit.radius, fit.phi, fit.theta).add(target);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      const xs = [];
      for (const x of [b.minX, b.maxX]) for (const y of [-1.35, 2.1]) for (const z of [b.minZ, b.maxZ]) {
        const p = new THREE.Vector3(x, y, z).project(camera);
        const px = (1 + p.x) * w/2, py = (1 - p.y) * h/2;
        assert.ok(px >= (w > 760 ? 78 : 4) && px <= w && py >= 59 && py <= h - (w > 760 ? 33 : 61));
        xs.push(px);
      }
      if (width === 18 && !top && w === 1440) assert.ok(Math.max(...xs) - Math.min(...xs) > w * .7);
    }
  }
});

test('Five workstations stay outside the editable floor, share draws, pick by lane and dispose', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { createFoundry } = await importLocal('frontend/renderer3d/foundry-3d.js');
  const roster = { agents: [
    { id: 'a1', lane: 'marketing', status: 'blocked' },
    { id: 'a2', lane: 'marketing', status: 'running' },
  ] };
  for (const [width, depth, cosmetics] of [[18, 11, []], [16, 34, ['equipment','lights','floor']], [42, 14, []]]) {
    const b = Object.freeze({ centerX: 7, centerZ: -8, width, depth });
    const hq = createFoundry(THREE, b, cosmetics);
    const stats = countVisibleDrawCalls(hq.group);
    assert.ok(stats.visibleDraws <= 8 && stats.tris < 18000, JSON.stringify(stats));
    assert.deepEqual(hq.bays.map(bay => bay.id), ['dropship','pod','affiliate','arbitrage','marketing']);
    const down = (x, z) => new THREE.Ray(new THREE.Vector3(x, 6, z), new THREE.Vector3(0, -1, 0));
    assert.equal(hq.pick(down(b.centerX, b.centerZ)), null);
    const floor = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(b.centerX, 0, b.centerZ),
      new THREE.Vector3(width, 2, depth));
    for (const bay of hq.bays) {
      assert.equal(bay.hit.intersectsBox(floor), false);
      assert.equal(hq.pick(down(bay.x, bay.z)), bay);
    }
    const market = hq.bays[4];
    hq.update(roster, 100, false);
    assert.equal(market.agent.id, 'a1');
    assert.equal(market.status, 'blocked');
    assert.equal(hq.bays[0].agent, null);
    const ordinary = market.edge;
    hq.update(roster, 120, true, market.id);
    assert.notEqual(market.edge, ordinary);
    assert.equal(market.status, 'blocked', 'Hover never changes work status');
    hq.update(roster, 140, true);
    assert.equal(market.edge, ordinary);
    const selected = { ...roster, selectedId: 'a2' };
    hq.update(selected, 500, true);
    assert.notEqual(market.edge, ordinary);
    const buffer = hq.group.getObjectByName('foundry-signals').instanceColor;
    const version = buffer.version;
    hq.update(selected, 960, true);
    assert.equal(buffer.version, version, 'Reduced motion keeps the running signal steady');
    hq.update(selected, 1300, false);
    assert.equal(market.status, 'running');
    assert.ok(buffer.version > version);
    hq.update({ agents: [] }, 1500, false);
    assert.equal(market.status, 'idle');
    hq.group.visible = false;
    assert.equal(hq.pick(down(market.x, market.z)), null);
    let disposals = 0;
    hq.group.traverse(child => child.geometry?.addEventListener('dispose', () => disposals++));
    hq.dispose();
    assert.equal(disposals, stats.totalMeshes);
  }
});

test('A dispatch follows the assigned pair, respects reduced motion and clears its effects', async () => {
  const THREE = await importLocal('frontend/vendor/three/three.module.min.js');
  const { createOrchestrationLayer } = await importLocal('frontend/renderer3d/orchestration-3d.js');
  const layer = createOrchestrationLayer(THREE, null);
  try {
    const snap = { T: 12, bodies: [
      { id: 'lead', px: 12, py: 24 },
      { id: 'busy', px: 120, py: 48, working: true },
      { id: 'worker', px: 36, py: 72, working: true },
    ], orchestration: {} };
    layer.update(snap, .016, 1000);
    assert.deepEqual(layer.stats(), { links: 0, packets: 0 }, 'parallel work does not imply a handoff');
    // Same event shape as the live floor. Both endpoints lie within the first 40 px.
    const link = { fromId: 'lead', toId: 'worker', fromX: 12, fromY: 24, toX: 36, toY: 72, t0: 1000 };
    snap.orchestration.summonLinks = [link];
    snap.orchestration.handoffBoxes = [{ ...link, inPx: true, progress: .5 }];
    layer.update(snap, .016, 1360);
    assert.deepEqual(layer.stats(), { links: 1, packets: 1 });
    const packet = layer.group.getObjectByName('delegation-packet');
    assert.equal(packet.position.x, 2);
    assert.equal(packet.position.z, 4);
    assert.ok(packet.position.y > 1);
    const arc = layer.group.getObjectByName('delegation-link');
    const points = arc.children[0].geometry.attributes.position;
    assert.equal(points.getX(0), 1);
    assert.equal(points.getZ(0), 2);
    snap.bodies[2].px = 48;
    layer.update(snap, .016, 1510, true);
    assert.deepEqual(layer.stats(), { links: 1, packets: 0 });
    assert.equal(points.getX(points.count - 1), 4, 'link follows the moving recipient');
    assert.equal(points.getZ(points.count - 1), 6);
    const bead = arc.children[2].position.clone();
    layer.update(snap, .016, 1650, true);
    assert.ok(bead.equals(arc.children[2].position));
    snap.orchestration = {};
    layer.update(snap, .016, 1800);
    assert.deepEqual(layer.stats(), { links: 0, packets: 0 });
  } finally {
    layer.dispose();
  }
});

test('Work notices use the selected agent’s actual blocker and discard stale actions', async () => {
  const { workNotice, chatterText } = await importLocal('frontend/renderer3d/overlays-3d.js');
  assert.equal(chatterText('14,4,11,4,9,12,16,14,12'), '');
  assert.equal(chatterText({ text: 'Opening report' }), 'Opening report');
  const { operatorForLane } = await importLocal('frontend/renderer3d/foundry-3d.js');
  const agents = [
    { id: 'research', lane: 'pod', status: 'running', action: 'Read report' },
    { id: 'design', lane: 'pod', status: 'blocked', action: 'Check template', reason: 'Waiting for store access' },
    { id: 'sales', lane: 'marketing', status: 'review', action: 'Review draft' },
  ];
  const blocked = workNotice(operatorForLane({ agents }, 'pod'));
  assert.equal(blocked.text, 'Waiting for store access');
  assert.equal(blocked.live, false);
  const running = workNotice(operatorForLane({ agents, selectedId: 'research' }, 'pod'));
  assert.equal(running.text, 'Read report');
  assert.ok(running.live);
  assert.equal(workNotice(agents[2]).label, 'Review');
  for (const status of ['unknown', 'idle']) assert.equal(workNotice({ ...agents[1], status }), null);
});
