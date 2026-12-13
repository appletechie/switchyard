/* SWITCHYARD 3D — glb-loader.js
 * Manifest-driven offline glTF 2.0 (.glb) asset registry for Switchyard Phase 3–4.
 *
 * Responsibilities:
 *  - Loads `assets/models3d/manifest.json` cleanly once (zero console errors when
 *    `props: {}` / `skins: {}` is empty or offline).
 *  - Loads & caches authored `.glb` template scenes via vendored `GLTFLoader`
 *    (and optional local `DRACOLoader` if `dracoDecoderPath` is configured).
 *  - Clones templates cleanly (including `SkinnedMesh` bone rebinding) for fast
 *    multi-instance spawning without mutating shared GPU geometries/textures.
 *  - Normalizes pivot to bottom-center `y = 0.000` and XZ footprint to prop `w × h`
 *    (or standing height for rigged crew skins), preserving `r = 0 -> +Z` facing.
 *  - Automatically binds Switchyard reserved material slots (`MAT_SCREEN*`, `MAT_LAMP*`,
 *    `MAT_STATUS_LED*`, `MAT_ACCENT*`, `MAT_GLASS*`) to live controllable per-instance
 *    materials and enforces the Shadow Casting Matrix from `docs/3D_MIGRATION_SPEC.md`.
 *  - Extracts reserved child anchors (`ANCHOR_SEAT`, `ANCHOR_MOUNT`, `ANCHOR_LIGHT`).
 *  - Falls back cleanly (returns `null`, zero errors) whenever no `.glb` is declared
 *    or cached for a prop type or skin ID so procedural 3D builders stay seamless.
 */

import { GLTFLoader } from '../vendor/three/GLTFLoader.js';
import { DRACOLoader } from '../vendor/three/DRACOLoader.js';

const DEFAULT_MANIFEST_URL = 'assets/models3d/manifest.json';
const DEFAULT_BASE_PATH = 'assets/models3d/';
const SURFACE_MOUNT_Y = 0.56;
const DEFAULT_SKIN_HEIGHT = 1.18;

const CYAN_HEX = 0x4ecedd;
const AMBER_HEX = 0xf2b354;
const CRIMSON_HEX = 0xff4e4e;
const HIGHLIGHT_HEX = 0x1b6d7c;

const FLAT_PROP_TYPES = new Set([
  'rug', 'rug_small', 'rug_large', 'cablerun', 'hazardpad',
  'bridge_deckperimeter', 'industrial_floorvent', 'industrial_cabletray',
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function isSafeRelativeAssetPath(p) {
  if (typeof p !== 'string') return false;
  const s = p.trim();
  if (!s) return false;
  if (/^[a-z]+:/i.test(s) || s.startsWith('//') || s.startsWith('/')) return false;
  const parts = s.split(/[\\/]+/);
  return !parts.some((seg) => seg === '..');
}

function normalizeBasePath(basePath) {
  if (!isSafeRelativeAssetPath(basePath)) return DEFAULT_BASE_PATH;
  const trimmed = basePath.trim().replace(/\\/g, '/');
  return trimmed.endsWith('/') ? trimmed : trimmed + '/';
}

function joinAssetPath(basePath, relFile) {
  const cleanRel = relFile.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  return basePath + cleanRel;
}

/**
 * Classify a glTF material name into Switchyard's reserved material slot vocabulary.
 * Supports Blender duplicate suffixes such as `MAT_SCREEN_CYAN.001`.
 */
export function classifyMaterialSlot(name) {
  if (typeof name !== 'string' || !name) return null;
  const upper = name.trim().toUpperCase().replace(/\.\d+$/, '');
  if (upper.startsWith('MAT_SCREEN_AMBER')) return { slot: 'screen', variant: 'amber' };
  if (upper.startsWith('MAT_SCREEN_CYAN')) return { slot: 'screen', variant: 'cyan' };
  if (upper.startsWith('MAT_SCREEN')) return { slot: 'screen', variant: 'cyan' };
  if (upper.startsWith('MAT_LAMP_CYAN')) return { slot: 'lamp', variant: 'cyan' };
  if (upper.startsWith('MAT_LAMP_WARM')) return { slot: 'lamp', variant: 'warm' };
  if (upper.startsWith('MAT_LAMP')) return { slot: 'lamp', variant: 'warm' };
  if (upper.startsWith('MAT_STATUS_LED')) return { slot: 'led', variant: 'status' };
  if (upper.startsWith('MAT_ACCENT')) return { slot: 'accent', variant: 'tint' };
  if (upper.startsWith('MAT_GLASS')) return { slot: 'glass', variant: 'glass' };
  return null;
}

function parallelTraverse(a, b, callback) {
  callback(a, b);
  const len = Math.min(a.children.length, b.children.length);
  for (let i = 0; i < len; i++) {
    parallelTraverse(a.children[i], b.children[i], callback);
  }
}

/**
 * SkinnedMesh-safe deep hierarchy clone (SkeletonUtils algorithm).
 * Keeps geometries and textures shared with the cached template while cleanly
 * cloning and rebinding any Skeleton / Bone hierarchy per instance.
 */
export function cloneSkinnedHierarchy(source) {
  const sourceLookup = new Map();
  const cloneLookup = new Map();
  const cloned = source.clone(true);

  parallelTraverse(source, cloned, (srcNode, dstNode) => {
    sourceLookup.set(dstNode, srcNode);
    cloneLookup.set(srcNode, dstNode);
  });

  cloned.traverse((node) => {
    if (!node.isSkinnedMesh) return;
    const srcMesh = sourceLookup.get(node);
    if (!srcMesh || !srcMesh.skeleton) return;
    const srcBones = srcMesh.skeleton.bones || [];
    node.skeleton = srcMesh.skeleton.clone();
    node.bindMatrix.copy(srcMesh.bindMatrix);
    node.skeleton.bones = srcBones.map((bone) => cloneLookup.get(bone) || bone);
    node.bind(node.skeleton, node.bindMatrix);
  });

  return cloned;
}

function createContactShadowTexture(THREE) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const cx = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cx, size * 0.06, cx, cx, size * 0.48);
  grad.addColorStop(0.0, 'rgba(2, 6, 10, 0.54)');
  grad.addColorStop(0.54, 'rgba(2, 6, 10, 0.26)');
  grad.addColorStop(0.84, 'rgba(2, 6, 10, 0.07)');
  grad.addColorStop(1.0, 'rgba(2, 6, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/**
 * Extract Switchyard reserved empty/anchor transforms (`ANCHOR_SEAT`, `ANCHOR_MOUNT`,
 * `ANCHOR_LIGHT`) relative to `referenceRoot` after normalization.
 */
export function extractAnchors(THREE, modelRoot, referenceRoot) {
  referenceRoot.updateMatrixWorld(true);
  const invRef = new THREE.Matrix4().copy(referenceRoot.matrixWorld).invert();
  const relMat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');

  let seatAnchor = null;
  let mountAnchorY = null;
  let lightAnchor = null;

  modelRoot.traverse((node) => {
    if (!node || typeof node.name !== 'string') return;
    const upper = node.name.trim().toUpperCase().replace(/\.\d+$/, '');
    if (upper !== 'ANCHOR_SEAT' && upper !== 'ANCHOR_MOUNT' && upper !== 'ANCHOR_LIGHT') {
      return;
    }
    relMat.multiplyMatrices(invRef, node.matrixWorld);
    relMat.decompose(pos, quat, scale);
    euler.setFromQuaternion(quat, 'YXZ');

    if (upper === 'ANCHOR_SEAT' && !seatAnchor) {
      seatAnchor = { x: pos.x, y: pos.y, z: pos.z, yaw: euler.y };
    } else if (upper === 'ANCHOR_MOUNT' && mountAnchorY === null) {
      mountAnchorY = pos.y;
    } else if (upper === 'ANCHOR_LIGHT' && !lightAnchor) {
      lightAnchor = { x: pos.x, y: pos.y, z: pos.z };
    }
  });

  return { seatAnchor, mountAnchorY, lightAnchor };
}

function disposeObjectResources(root) {
  if (!root || typeof root.traverse !== 'function') return;
  const geos = new Set();
  const mats = new Set();
  const texs = new Set();
  const texKeys = [
    'map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap',
    'aoMap', 'alphaMap', 'bumpMap', 'clearcoatMap', 'clearcoatNormalMap',
    'clearcoatRoughnessMap', 'envMap', 'lightMap',
  ];

  root.traverse((node) => {
    if (node.geometry) geos.add(node.geometry);
    if (node.material) {
      const list = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of list) {
        if (!m) continue;
        mats.add(m);
        for (const k of texKeys) {
          if (m[k] && typeof m[k].dispose === 'function') texs.add(m[k]);
        }
      }
    }
  });

  for (const g of geos) { try { g.dispose(); } catch (_) {} }
  for (const t of texs) { try { t.dispose(); } catch (_) {} }
  for (const m of mats) { try { m.dispose(); } catch (_) {} }
}

function findAnimationClip(animations, pose, clipMap) {
  if (!Array.isArray(animations) || animations.length === 0) return null;
  const key = String(pose || 'idle').toLowerCase();
  if (clipMap && typeof clipMap[key] === 'string') {
    const exactName = clipMap[key].toLowerCase();
    const byMap = animations.find((c) => c && String(c.name || '').toLowerCase() === exactName);
    if (byMap) return byMap;
  }
  const exact = animations.find((c) => c && String(c.name || '').toLowerCase() === key);
  if (exact) return exact;
  const fuzzy = animations.find((c) => c && String(c.name || '').toLowerCase().includes(key));
  if (fuzzy) return fuzzy;
  if (key === 'type' || key === 'work') {
    return animations.find((c) => c && /work|type|desk|sit/i.test(c.name || '')) || null;
  }
  if (key === 'await') {
    return animations.find((c) => c && /wait|idle/i.test(c.name || '')) || animations[0] || null;
  }
  if (key === 'idle') return animations[0] || null;
  return null;
}

function normalizeManifest(raw) {
  const out = {
    version: 1,
    basePath: DEFAULT_BASE_PATH,
    budgets: (raw && typeof raw.budgets === 'object' && raw.budgets) ? raw.budgets : {},
    props: {},
    skins: {},
  };
  if (!raw || typeof raw !== 'object') return out;
  if (typeof raw.version === 'number') out.version = raw.version;
  if (typeof raw.basePath === 'string') out.basePath = normalizeBasePath(raw.basePath);

  if (raw.props && typeof raw.props === 'object') {
    for (const [k, v] of Object.entries(raw.props)) {
      if (v && typeof v === 'object' && isSafeRelativeAssetPath(v.file) && v.file.toLowerCase().endsWith('.glb')) {
        out.props[k] = { ...v };
      }
    }
  }
  if (raw.skins && typeof raw.skins === 'object') {
    for (const [k, v] of Object.entries(raw.skins)) {
      if (v && typeof v === 'object' && isSafeRelativeAssetPath(v.file) && v.file.toLowerCase().endsWith('.glb')) {
        out.skins[k] = { ...v };
      }
    }
  }
  return out;
}

/**
 * Create a manifest-driven GLB asset registry for Switchyard props & crew skins.
 *
 * @param {object} THREE - Vendored Three.js module namespace
 * @param {object} [matLib] - Output of `createMaterialLibrary(THREE)`
 * @param {object} [opts]
 * @param {string} [opts.manifestUrl='assets/models3d/manifest.json']
 * @param {object} [opts.manifest] - Pre-supplied manifest object (skips fetch)
 * @param {string} [opts.dracoDecoderPath] - Local relative path to vendored Draco decoder
 * @param {boolean} [opts.preload=true] - Background-preload declared manifest assets
 * @param {boolean} [opts.eagerPreload=false] - Await all declared assets inside `ready`
 * @param {function} [opts.onAssetReady] - Called `(kind, id)` when a `.glb` finishes caching
 * @param {function} [opts.onError] - Optional silent telemetry hook `(kind, id, err)`
 */
export function createGLBRegistry(THREE, matLib, opts = {}) {
  const ml = matLib || {};
  const manifestUrl = typeof opts.manifestUrl === 'string' && opts.manifestUrl
    ? opts.manifestUrl
    : DEFAULT_MANIFEST_URL;
  const allowPreload = opts.preload !== false;
  const eagerPreload = !!opts.eagerPreload;
  const onAssetReady = typeof opts.onAssetReady === 'function' ? opts.onAssetReady : null;
  const onError = typeof opts.onError === 'function' ? opts.onError : null;

  let disposed = false;
  let manifestLoaded = false;
  let manifest = normalizeManifest(opts.manifest || null);

  const propTemplates = new Map(); // type -> template
  const skinTemplates = new Map(); // skinId -> template
  const inFlight = new Map();      // `${kind}:${id}` -> Promise<template|null>
  const failedKeys = new Set();    // `${kind}:${id}`
  const activeInstances = new Set();
  let totalInstancesCreated = 0;

  const gltfLoader = new GLTFLoader();
  let dracoLoader = null;
  if (typeof opts.dracoDecoderPath === 'string' && isSafeRelativeAssetPath(opts.dracoDecoderPath)) {
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(normalizeBasePath(opts.dracoDecoderPath));
    gltfLoader.setDRACOLoader(dracoLoader);
  }

  function cacheKey(kind, id) {
    return `${kind}:${id}`;
  }

  function buildTemplateFromGLTF(kind, id, entry, gltf) {
    const scene = gltf.scene || (Array.isArray(gltf.scenes) && gltf.scenes[0]) || new THREE.Group();
    scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(scene);
    const size = bounds.isEmpty() ? new THREE.Vector3(1, 1, 1) : bounds.getSize(new THREE.Vector3());

    const slots = { screen: 0, lamp: 0, led: 0, accent: 0, glass: 0 };
    scene.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) {
        const info = classifyMaterialSlot(m && m.name);
        if (info && info.slot in slots) slots[info.slot]++;
      }
    });

    return {
      kind,
      id,
      entry,
      scene,
      animations: Array.isArray(gltf.animations) ? gltf.animations : [],
      size,
      slots,
    };
  }

  function loadTemplate(kind, id) {
    if (disposed) return Promise.resolve(null);
    const store = kind === 'prop' ? propTemplates : skinTemplates;
    if (store.has(id)) return Promise.resolve(store.get(id));

    const key = cacheKey(kind, id);
    if (failedKeys.has(key)) return Promise.resolve(null);
    if (inFlight.has(key)) return inFlight.get(key);

    const dict = kind === 'prop' ? manifest.props : manifest.skins;
    const entry = dict && dict[id];
    if (!entry || !entry.file) return Promise.resolve(null);

    const url = joinAssetPath(manifest.basePath, entry.file);
    const promise = new Promise((resolve) => {
      gltfLoader.load(
        url,
        (gltf) => {
          inFlight.delete(key);
          if (disposed) {
            disposeObjectResources(gltf && gltf.scene);
            resolve(null);
            return;
          }
          const tpl = buildTemplateFromGLTF(kind, id, entry, gltf);
          store.set(id, tpl);
          if (onAssetReady) {
            try { onAssetReady(kind, id); } catch (_) {}
          }
          resolve(tpl);
        },
        undefined,
        (err) => {
          inFlight.delete(key);
          failedKeys.add(key);
          if (onError) {
            try { onError(kind, id, err); } catch (_) {}
          }
          resolve(null);
        }
      );
    });

    inFlight.set(key, promise);
    return promise;
  }

  /**
   * Parse an in-memory `.glb` ArrayBuffer and register it directly into the cache.
   * Useful for offline unit tests, editor previews, and drag-and-drop asset inspection.
   */
  function registerGLBBuffer(kind, id, arrayBuffer, entryOverride = {}) {
    if (disposed) return Promise.resolve(null);
    const key = cacheKey(kind, id);
    const dict = kind === 'prop' ? manifest.props : manifest.skins;
    const entry = {
      file: entryOverride.file || `${kind}s/${id}.glb`,
      ...entryOverride,
    };
    dict[id] = entry;
    failedKeys.delete(key);

    return new Promise((resolve, reject) => {
      gltfLoader.parse(
        arrayBuffer,
        '',
        (gltf) => {
          if (disposed) {
            disposeObjectResources(gltf && gltf.scene);
            resolve(null);
            return;
          }
          const tpl = buildTemplateFromGLTF(kind, id, entry, gltf);
          const store = kind === 'prop' ? propTemplates : skinTemplates;
          const prev = store.get(id);
          if (prev) disposeObjectResources(prev.scene);
          store.set(id, tpl);
          if (onAssetReady) {
            try { onAssetReady(kind, id); } catch (_) {}
          }
          resolve(tpl);
        },
        (err) => {
          failedKeys.add(key);
          if (onError) {
            try { onError(kind, id, err); } catch (_) {}
          }
          reject(err);
        }
      );
    });
  }

  function preloadAll() {
    if (disposed) return Promise.resolve([]);
    const tasks = [];
    for (const id of Object.keys(manifest.props)) tasks.push(loadTemplate('prop', id));
    for (const id of Object.keys(manifest.skins)) tasks.push(loadTemplate('skin', id));
    return Promise.all(tasks);
  }

  function bindSlotsAndShadows(modelRoot, cfg) {
    const ownedMats = [];
    const ownedTexs = [];
    const screenBindings = [];
    const lampBindings = [];
    const ledBindings = [];
    const accentBindings = [];
    const highlightTargets = [];

    const isFlat = !!cfg.isFlat;
    const modelHeight = typeof cfg.height === 'number' ? cfg.height : 1.0;
    const defaultCast = cfg.castShadow !== undefined
      ? !!cfg.castShadow
      : (!isFlat && modelHeight > 0.15);
    const defaultReceive = cfg.receiveShadow !== undefined ? !!cfg.receiveShadow : true;
    const accentColor = cfg.accentColor || null;
    const slotOverrides = (cfg.slotOverrides && typeof cfg.slotOverrides === 'object')
      ? cfg.slotOverrides
      : null;

    function processMaterial(mesh, srcMat) {
      if (!srcMat) return srcMat;
      const effectiveName = (slotOverrides && srcMat.name && slotOverrides[srcMat.name])
        ? slotOverrides[srcMat.name]
        : srcMat.name;
      const slotInfo = classifyMaterialSlot(effectiveName);

      if (!slotInfo) {
        // Structural PBR mesh: clone cheaply so per-prop highlight/pulse never leaks across instances
        const mat = typeof srcMat.clone === 'function' ? srcMat.clone() : srcMat;
        if (mat !== srcMat) ownedMats.push(mat);
        if (mat.emissive && typeof mat.emissive.clone === 'function') {
          highlightTargets.push({
            mat,
            baseEmissive: mat.emissive.clone(),
            baseIntensity: typeof mat.emissiveIntensity === 'number' ? mat.emissiveIntensity : 0,
          });
        }
        return mat;
      }

      if (slotInfo.slot === 'screen') {
        const variant = cfg.screenTone || slotInfo.variant || 'cyan';
        const baseColorHex = variant === 'amber' ? AMBER_HEX : CYAN_HEX;
        const baseLibMat = variant === 'amber' ? ml.screenAmber : ml.screenCyan;
        let mat;
        if (baseLibMat && typeof baseLibMat.clone === 'function') {
          mat = baseLibMat.clone();
        } else {
          mat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: new THREE.Color(baseColorHex),
            emissiveIntensity: 0.3,
            roughness: 0.26,
            metalness: 0.08,
          });
        }
        mat.name = srcMat.name || effectiveName || 'MAT_SCREEN';
        ownedMats.push(mat);

        let screenTex = null;
        if (typeof ml.createScreenCanvasTexture === 'function') {
          try {
            screenTex = ml.createScreenCanvasTexture({
              mode: 'standby',
              accent: variant === 'amber' ? '#f2b354' : '#4ecedd',
              title: (cfg.label || cfg.type || 'STATION').toUpperCase(),
              seed: cfg.seed || 1,
            });
          } catch (_) {
            screenTex = null;
          }
        }
        if (screenTex) {
          ownedTexs.push(screenTex);
          mat.map = screenTex;
          mat.emissiveMap = screenTex;
          mat.color.setHex(0xffffff);
          mat.emissive.setHex(0xffffff);
          mat.emissiveIntensity = 0.30;
          mat.needsUpdate = true;
        } else {
          mat.emissive.setHex(baseColorHex);
          mat.emissiveIntensity = 0.30;
        }

        screenBindings.push({
          mesh,
          mat,
          variant,
          tex: screenTex,
          lastRedrawAt: -1000,
          lastKey: '',
        });
        return mat;
      }

      if (slotInfo.slot === 'lamp') {
        const variant = slotInfo.variant || 'warm';
        const baseLibMat = variant === 'cyan' ? ml.lampCyan : ml.lampWarm;
        const mat = (baseLibMat && typeof baseLibMat.clone === 'function')
          ? baseLibMat.clone()
          : new THREE.MeshStandardMaterial({
              color: variant === 'cyan' ? 0xdcfbff : 0xffefc8,
              emissive: new THREE.Color(variant === 'cyan' ? CYAN_HEX : AMBER_HEX),
              emissiveIntensity: variant === 'cyan' ? 1.8 : 2.0,
              roughness: 0.22,
              metalness: 0.05,
            });
        mat.name = srcMat.name || effectiveName || 'MAT_LAMP';
        ownedMats.push(mat);
        const baseIntensity = typeof mat.emissiveIntensity === 'number' ? mat.emissiveIntensity : 1.8;
        lampBindings.push({ mesh, mat, variant, baseIntensity });
        return mat;
      }

      if (slotInfo.slot === 'led') {
        const mat = new THREE.MeshStandardMaterial({
          name: srcMat.name || effectiveName || 'MAT_STATUS_LED',
          color: 0xffffff,
          emissive: new THREE.Color(AMBER_HEX),
          emissiveIntensity: 1.1,
          roughness: 0.25,
          metalness: 0.1,
        });
        ownedMats.push(mat);
        ledBindings.push({ mesh, mat });
        return mat;
      }

      if (slotInfo.slot === 'accent') {
        const mat = typeof srcMat.clone === 'function' ? srcMat.clone() : new THREE.MeshStandardMaterial({
          color: CYAN_HEX,
          roughness: 0.42,
          metalness: 0.35,
        });
        if (mat !== srcMat) ownedMats.push(mat);
        if (accentColor != null && mat.color) {
          try { mat.color.set(accentColor); } catch (_) {}
        }
        accentBindings.push({ mesh, mat });
        if (mat.emissive && typeof mat.emissive.clone === 'function') {
          highlightTargets.push({
            mat,
            baseEmissive: mat.emissive.clone(),
            baseIntensity: typeof mat.emissiveIntensity === 'number' ? mat.emissiveIntensity : 0,
          });
        }
        return mat;
      }

      if (slotInfo.slot === 'glass') {
        const mat = (ml.glass && typeof ml.glass.clone === 'function')
          ? ml.glass.clone()
          : (typeof srcMat.clone === 'function' ? srcMat.clone() : srcMat);
        if (mat !== srcMat) ownedMats.push(mat);
        mat.name = srcMat.name || effectiveName || 'MAT_GLASS';
        mat.transparent = true;
        mat.depthWrite = false;
        if (typeof mat.opacity !== 'number' || mat.opacity > 0.6) mat.opacity = 0.28;
        return mat;
      }

      return srcMat;
    }

    modelRoot.traverse((node) => {
      if (!node.isMesh) return;
      if (cfg.meshUserData) {
        node.userData = { ...(node.userData || {}), ...cfg.meshUserData };
      }

      const rawMats = Array.isArray(node.material) ? node.material : [node.material];
      let hasNoShadowSlot = false;
      const boundMats = rawMats.map((m) => {
        const effectiveName = (slotOverrides && m && m.name && slotOverrides[m.name])
          ? slotOverrides[m.name]
          : (m && m.name);
        const info = classifyMaterialSlot(effectiveName);
        if (info && (info.slot === 'screen' || info.slot === 'lamp' || info.slot === 'led' || info.slot === 'glass')) {
          hasNoShadowSlot = true;
        }
        return processMaterial(node, m);
      });

      node.material = Array.isArray(node.material) ? boundMats : boundMats[0];

      // Shadow Casting Matrix (docs/3D_MIGRATION_SPEC.md §3)
      if (hasNoShadowSlot) {
        node.castShadow = false;
        node.receiveShadow = false;
      } else {
        node.castShadow = defaultCast;
        node.receiveShadow = defaultReceive;
      }
    });

    return {
      ownedMats,
      ownedTexs,
      screenBindings,
      lampBindings,
      ledBindings,
      accentBindings,
      highlightTargets,
    };
  }

  function hasProp(type) {
    if (disposed || !type) return false;
    return !!(manifest.props && manifest.props[type]) && !failedKeys.has(cacheKey('prop', type));
  }

  function hasSkin(skinId) {
    if (disposed || !skinId) return false;
    return !!(manifest.skins && manifest.skins[skinId]) && !failedKeys.has(cacheKey('skin', skinId));
  }

  function instantiateProp(type, propDoc = {}) {
    if (!hasProp(type)) return null;
    const tpl = propTemplates.get(type);
    if (!tpl) {
      // Trigger non-blocking load so future syncs/renders can upgrade cleanly
      loadTemplate('prop', type);
      return null;
    }

    const entry = tpl.entry || {};
    const doc = propDoc || {};
    const x = typeof doc.x === 'number' ? doc.x : 0;
    const y = typeof doc.y === 'number' ? doc.y : 0;
    const w = typeof doc.w === 'number' && doc.w > 0 ? doc.w : 1;
    const h = typeof doc.h === 'number' && doc.h > 0 ? doc.h : 1;
    const r = ((typeof doc.r === 'number' ? doc.r : 0) % 4 + 4) % 4;
    const odd = (r & 1) === 1;
    const localW = odd ? h : w;
    const localD = odd ? w : h;
    const propId = doc.id != null ? String(doc.id) : '';
    const isSurfaceMounted = doc.mount === 'surface';
    const surfaceLiftY = isSurfaceMounted
      ? (typeof doc.mountY === 'number' ? doc.mountY : (typeof entry.mountY === 'number' ? entry.mountY : SURFACE_MOUNT_Y))
      : 0;
    const isFlat = entry.flat === true || FLAT_PROP_TYPES.has(type);

    const group = new THREE.Group();
    group.name = `glb_prop_${type}${propId ? '_' + propId : ''}`;
    group.position.set(x + w * 0.5, 0, y + h * 0.5);
    group.rotation.y = -r * (Math.PI * 0.5);
    group.userData = { propId, type, isProp: true, isGLB: true, w, h, r, localW, localD };

    const normalizedPivot = new THREE.Group();
    normalizedPivot.name = 'glb_pivot';
    group.add(normalizedPivot);

    const model = cloneSkinnedHierarchy(tpl.scene);
    if (typeof entry.yawOffset === 'number' && entry.yawOffset !== 0) {
      model.rotation.y += entry.yawOffset;
    }
    normalizedPivot.add(model);
    normalizedPivot.updateMatrixWorld(true);

    // Measure raw bounds and normalize footprint to localW × localD + pivot to bottom-center y=0
    const rawBox = new THREE.Box3().setFromObject(model);
    let finalHeight = 1.0;

    if (!rawBox.isEmpty()) {
      const rawSize = rawBox.getSize(new THREE.Vector3());
      const fitMode = entry.normalizeFootprint === false
        ? 'none'
        : (entry.fitMode || 'contain');
      const fitMargin = typeof entry.fitMargin === 'number' ? clamp(entry.fitMargin, 0.2, 1.2) : 0.96;

      let sx = 1;
      let sy = 1;
      let sz = 1;

      if (fitMode === 'exact' && rawSize.x > 1e-4 && rawSize.z > 1e-4) {
        sx = (localW * fitMargin) / rawSize.x;
        sz = (localD * fitMargin) / rawSize.z;
        sy = (sx + sz) * 0.5;
      } else if (fitMode === 'contain' && rawSize.x > 1e-4 && rawSize.z > 1e-4) {
        const s = Math.min((localW * fitMargin) / rawSize.x, (localD * fitMargin) / rawSize.z);
        sx = sy = sz = s;
      }

      if (typeof entry.scale === 'number' && Number.isFinite(entry.scale) && entry.scale > 0) {
        sx *= entry.scale;
        sy *= entry.scale;
        sz *= entry.scale;
      } else if (Array.isArray(entry.scale) && entry.scale.length === 3) {
        sx *= Number(entry.scale[0]) || 1;
        sy *= Number(entry.scale[1]) || 1;
        sz *= Number(entry.scale[2]) || 1;
      }

      model.scale.multiply(new THREE.Vector3(sx, sy, sz));
      normalizedPivot.updateMatrixWorld(true);

      const scaledBox = new THREE.Box3().setFromObject(model);
      const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
      const scaledSize = scaledBox.getSize(new THREE.Vector3());
      finalHeight = scaledSize.y;

      // Bottom-center strictly at (0, 0, 0) in local pivot space!
      model.position.x -= scaledCenter.x;
      model.position.y -= scaledBox.min.y;
      model.position.z -= scaledCenter.z;
    }

    normalizedPivot.position.y = surfaceLiftY;
    group.updateMatrixWorld(true);

    // Bind reserved material slots & enforce Shadow Casting Matrix
    let seedHash = 1;
    for (let i = 0; i < (propId || type).length; i++) {
      seedHash = ((seedHash * 31) + (propId || type).charCodeAt(i)) >>> 0;
    }

    const bound = bindSlotsAndShadows(model, {
      isFlat,
      height: finalHeight,
      castShadow: entry.castShadow,
      receiveShadow: entry.receiveShadow,
      accentColor: doc.color || entry.accentColor || null,
      screenTone: entry.screenTone || null,
      slotOverrides: entry.slots || null,
      type,
      label: doc.label || type,
      seed: seedHash,
      meshUserData: { propId, type, isProp: true, isGLB: true },
    });

    // Extract normalized anchors relative to prop group
    const anchors = extractAnchors(THREE, model, group);

    // Optional per-prop selection reticle + tool-call pulse ring (matches props-3d.js API)
    const ownedGeos = [];
    const reticleW = Math.max(0.4, localW) + 0.08;
    const reticleD = Math.max(0.4, localD) + 0.08;
    const reticleShapeGeo = new THREE.RingGeometry(
      Math.max(reticleW, reticleD) * 0.48,
      Math.max(reticleW, reticleD) * 0.54,
      32
    );
    ownedGeos.push(reticleShapeGeo);
    const reticleMat = new THREE.MeshBasicMaterial({
      color: CYAN_HEX,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    bound.ownedMats.push(reticleMat);
    const reticle = new THREE.Mesh(reticleShapeGeo, reticleMat);
    reticle.rotation.x = -Math.PI * 0.5;
    reticle.position.y = surfaceLiftY + 0.012;
    reticle.visible = false;
    reticle.castShadow = false;
    reticle.receiveShadow = false;
    group.add(reticle);

    const pulseBaseR = Math.max(localW, localD) * 0.52 + 0.08;
    const pulseGeo = new THREE.RingGeometry(pulseBaseR * 0.84, pulseBaseR, 32);
    ownedGeos.push(pulseGeo);
    const pulseRingMat = new THREE.MeshBasicMaterial({
      color: CYAN_HEX,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    bound.ownedMats.push(pulseRingMat);
    const pulseRing = new THREE.Mesh(pulseGeo, pulseRingMat);
    pulseRing.rotation.x = -Math.PI * 0.5;
    pulseRing.position.y = surfaceLiftY + 0.016;
    pulseRing.visible = false;
    pulseRing.castShadow = false;
    pulseRing.receiveShadow = false;
    group.add(pulseRing);

    // Optional animation mixer if the prop .glb ships animated parts (dishes, fans, screens)
    let mixer = null;
    if (tpl.animations.length > 0 && typeof THREE.AnimationMixer === 'function') {
      mixer = new THREE.AnimationMixer(model);
      for (const clip of tpl.animations) {
        mixer.clipAction(clip).play();
      }
    }

    let highlighted = false;
    let pulseLevel = 0;
    let pulsePhase = 0;
    let instanceDisposed = false;
    const hiColor = new THREE.Color(HIGHLIGHT_HEX);
    const pulseColor = new THREE.Color(CYAN_HEX);
    const tmpEmissive = new THREE.Color();

    function applyChassisTint() {
      const pAmt = clamp(pulseLevel, 0, 1);
      for (const item of bound.highlightTargets) {
        if (!item.mat || !item.mat.emissive) continue;
        if (pAmt > 0.02) {
          tmpEmissive.copy(item.baseEmissive).lerp(pulseColor, 0.45 * pAmt);
          if (highlighted) tmpEmissive.lerp(hiColor, 0.25);
          item.mat.emissive.copy(tmpEmissive);
          item.mat.emissiveIntensity = Math.max(highlighted ? 0.14 : 0, pAmt * 0.34);
        } else if (highlighted) {
          item.mat.emissive.copy(item.baseEmissive).lerp(hiColor, 0.35);
          item.mat.emissiveIntensity = 0.14;
        } else {
          item.mat.emissive.copy(item.baseEmissive);
          item.mat.emissiveIntensity = item.baseIntensity;
        }
      }
    }

    function setHighlight(on) {
      const next = !!on;
      if (next === highlighted) return;
      highlighted = next;
      reticle.visible = highlighted;
      applyChassisTint();
    }

    function setPulse(intensity, color) {
      const val = typeof intensity === 'number' ? clamp(intensity, 0, 1) : (intensity ? 1 : 0);
      if (color != null) pulseColor.set(color);
      else pulseColor.setHex(CYAN_HEX);
      if (val > pulseLevel) pulsePhase = 0;
      pulseLevel = val;
      pulseRing.visible = pulseLevel > 0.01;
      if (pulseRing.visible) pulseRingMat.color.copy(pulseColor);
      applyChassisTint();
    }

    function update(dt, now, state) {
      if (instanceDisposed) return;
      const tDt = typeof dt === 'number' && dt > 0 ? Math.min(dt, 0.1) : 0.016;
      const tNow = typeof now === 'number' ? now : 0;
      const tSec = tNow * 0.001;
      const st = state || {};

      if (mixer) mixer.update(tDt);

      // Declarative state.pulsed support
      if (st.pulsed) {
        if (typeof st.pulsed === 'object') {
          const pInt = typeof st.pulsed.intensity === 'number' ? st.pulsed.intensity : 1;
          setPulse(Math.max(pulseLevel, pInt), st.pulsed.color);
        } else {
          const pInt = typeof st.pulsed === 'number' ? st.pulsed : 1;
          if (pInt > pulseLevel + 0.02) setPulse(pInt);
        }
      }

      if (pulseLevel > 0.01) {
        pulsePhase += tDt * 1.65;
        if (!st.pulsed) pulseLevel = Math.max(0, pulseLevel - tDt * 1.15);
        const wave = pulsePhase % 1;
        const sc = 0.85 + wave * 0.52;
        pulseRing.visible = true;
        pulseRing.scale.set(sc, sc, 1);
        pulseRingMat.opacity = Math.max(0, (1 - wave) * 0.82 * pulseLevel);
        applyChassisTint();
      } else if (pulseRing.visible) {
        pulseRing.visible = false;
        applyChassisTint();
      }

      // Live MAT_SCREEN binding — strictly reflects real state, never fabricates progress
      const heat = clamp(typeof st.heat === 'number' ? st.heat : (st.work ? 0.6 : 0), 0, 1);
      const isActive = !!(st.occupied || st.work || st.scanning || heat > 0.05);
      const progVal = typeof st.prog === 'number' && Number.isFinite(st.prog) ? clamp(st.prog, 0, 1) : null;

      for (const sb of bound.screenBindings) {
        const targetInt = isActive
          ? (0.95 + heat * 0.55 + Math.sin(tSec * 4.2 + seedHash) * 0.06)
          : 0.26;
        sb.mat.emissiveIntensity = targetInt;

        if (sb.tex && sb.tex.userData && typeof sb.tex.userData.redraw === 'function') {
          const screenMode = isActive
            ? (st.mode || (sb.variant === 'amber' ? 'engineering' : 'telemetry'))
            : 'standby';
          const progBucket = progVal !== null ? Math.round(progVal * 20) : -1;
          const key = `${screenMode}:${isActive ? 1 : 0}:${progBucket}:${st.title || ''}`;
          if (key !== sb.lastKey && (tNow - sb.lastRedrawAt >= 220 || sb.lastKey === '')) {
            sb.lastKey = key;
            sb.lastRedrawAt = tNow;
            try {
              sb.tex.userData.redraw({
                mode: screenMode,
                accent: sb.variant === 'amber' ? '#f2b354' : '#4ecedd',
                title: (st.title || doc.label || type).toUpperCase(),
                lines: Array.isArray(st.lines) ? st.lines : undefined,
                progress: isActive && progVal !== null ? progVal : undefined,
                seed: seedHash + Math.floor(tSec),
              });
            } catch (_) {}
          }
        }
      }

      // Live MAT_LAMP binding
      const lampPower = st.power === false ? 0 : 1;
      const flash = clamp(typeof st.flash === 'number' ? st.flash : 0, 0, 1);
      for (const lb of bound.lampBindings) {
        const breathe = 0.94 + 0.06 * Math.sin(tSec * 2.2 + seedHash);
        lb.mat.emissiveIntensity = lampPower * (lb.baseIntensity * breathe + flash * 1.1 + heat * 0.35);
      }

      // Live MAT_STATUS_LED binding
      const isFault = !!(st.fault || st.error || st.door === 'jammed');
      for (const led of bound.ledBindings) {
        if (isFault) {
          led.mat.emissive.setHex(CRIMSON_HEX);
          led.mat.emissiveIntensity = Math.sin(tSec * 9.0) > 0 ? 2.2 : 0.25;
        } else if (isActive) {
          led.mat.emissive.setHex(CYAN_HEX);
          led.mat.emissiveIntensity = 1.55 + Math.sin(tSec * 3.5) * 0.25;
        } else {
          led.mat.emissive.setHex(AMBER_HEX);
          led.mat.emissiveIntensity = 0.85;
        }
      }
    }

    const handle = {
      group,
      propId,
      type,
      isGLB: true,
      lightAnchor: anchors.lightAnchor,
      seatAnchor: anchors.seatAnchor,
      mountAnchorY: anchors.mountAnchorY,
      screenBindings: bound.screenBindings,
      lampBindings: bound.lampBindings,
      ledBindings: bound.ledBindings,
      update,
      setHighlight,
      setPulse,
      dispose() {
        if (instanceDisposed) return;
        instanceDisposed = true;
        activeInstances.delete(handle);
        if (mixer) {
          try { mixer.stopAllAction(); } catch (_) {}
          mixer = null;
        }
        for (const g of ownedGeos) { try { g.dispose(); } catch (_) {} }
        for (const t of bound.ownedTexs) { try { t.dispose(); } catch (_) {} }
        for (const m of bound.ownedMats) { try { m.dispose(); } catch (_) {} }
      },
    };

    activeInstances.add(handle);
    totalInstancesCreated++;
    return handle;
  }

  function instantiateSkin(skinId, appearance = {}) {
    if (!hasSkin(skinId)) return null;
    const tpl = skinTemplates.get(skinId);
    if (!tpl) {
      loadTemplate('skin', skinId);
      return null;
    }

    const entry = tpl.entry || {};
    const app = appearance || {};
    const targetHeight = typeof entry.targetHeight === 'number' && entry.targetHeight > 0.2
      ? entry.targetHeight
      : DEFAULT_SKIN_HEIGHT;

    const group = new THREE.Group();
    group.name = `glb_skin_${skinId}`;
    group.userData = { isCadet: true, isGLB: true, skin: skinId };

    const modelPivot = new THREE.Group();
    modelPivot.name = 'glb_skin_pivot';
    group.add(modelPivot);

    const model = cloneSkinnedHierarchy(tpl.scene);
    if (typeof entry.yawOffset === 'number' && entry.yawOffset !== 0) {
      model.rotation.y += entry.yawOffset;
    }
    modelPivot.add(model);
    modelPivot.updateMatrixWorld(true);

    // Normalize standing height and place feet strictly on y = 0.000
    const rawBox = new THREE.Box3().setFromObject(model);
    let actualHeight = targetHeight;
    if (!rawBox.isEmpty()) {
      const rawSize = rawBox.getSize(new THREE.Vector3());
      if (rawSize.y > 1e-4) {
        const s = targetHeight / rawSize.y;
        model.scale.multiplyScalar(s);
        modelPivot.updateMatrixWorld(true);
      }
      const scaledBox = new THREE.Box3().setFromObject(model);
      const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
      actualHeight = scaledBox.getSize(new THREE.Vector3()).y || targetHeight;
      model.position.x -= scaledCenter.x;
      model.position.y -= scaledBox.min.y;
      model.position.z -= scaledCenter.z;
    }

    const bound = bindSlotsAndShadows(model, {
      isFlat: false,
      height: actualHeight,
      castShadow: entry.castShadow !== undefined ? entry.castShadow : true,
      receiveShadow: entry.receiveShadow !== undefined ? entry.receiveShadow : true,
      accentColor: app.color || entry.accentColor || null,
      slotOverrides: entry.slots || null,
      type: skinId,
      label: skinId,
      seed: 7,
      meshUserData: { isCadet: true, isGLB: true, skin: skinId },
    });

    // Contact shadow + selection ring matching cadet-3d.js
    const ownedGeos = [];
    const shadowTex = createContactShadowTexture(THREE);
    if (shadowTex) bound.ownedTexs.push(shadowTex);
    const shadowGeo = new THREE.CircleGeometry(0.25, 24);
    ownedGeos.push(shadowGeo);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: shadowTex ? 0.90 : 0.34,
      depthWrite: false,
      ...(shadowTex ? { map: shadowTex } : {}),
    });
    bound.ownedMats.push(shadowMat);
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.rotation.x = -Math.PI * 0.5;
    contactShadow.position.y = 0.005;
    contactShadow.castShadow = false;
    contactShadow.receiveShadow = false;
    group.add(contactShadow);

    const ringGeo = new THREE.RingGeometry(0.23, 0.265, 28);
    ownedGeos.push(ringGeo);
    const ringMat = new THREE.MeshBasicMaterial({
      color: CYAN_HEX,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    bound.ownedMats.push(ringMat);
    const selectRing = new THREE.Mesh(ringGeo, ringMat);
    selectRing.rotation.x = -Math.PI * 0.5;
    selectRing.position.y = 0.010;
    selectRing.visible = false;
    selectRing.castShadow = false;
    selectRing.receiveShadow = false;
    group.add(selectRing);

    let mixer = null;
    let activeAction = null;
    let activePose = '';
    if (tpl.animations.length > 0 && typeof THREE.AnimationMixer === 'function') {
      mixer = new THREE.AnimationMixer(model);
    }

    let highlighted = false;
    let instanceDisposed = false;
    const hiColor = new THREE.Color(0x164452);

    const handle = {
      group,
      isGLB: true,
      skinId,
      headAnchorY: actualHeight + 0.12,
      setPose(mode, dt, now, poseOpts = {}) {
        if (instanceDisposed) return;
        const m = mode || 'idle';
        const safeDt = clamp(typeof dt === 'number' && dt > 0 ? dt : 0.016, 0.001, 0.1);
        const tSec = (typeof now === 'number' ? now : 0) * 0.001;

        if (mixer) {
          if (m !== activePose) {
            activePose = m;
            const clip = findAnimationClip(tpl.animations, m, entry.animations);
            if (clip) {
              const nextAction = mixer.clipAction(clip);
              if (nextAction !== activeAction) {
                nextAction.reset().play();
                if (activeAction) activeAction.crossFadeTo(nextAction, 0.18, true);
                activeAction = nextAction;
              }
            }
          }
          mixer.update(safeDt);
        } else {
          // Graceful procedural motion fallback when authored .glb has no embedded clips
          if (m === 'walk') {
            const speed = typeof poseOpts.speed === 'number' ? poseOpts.speed : 2.1;
            const phase = tSec * Math.max(5, speed * 4.5);
            modelPivot.position.y = Math.abs(Math.sin(phase)) * 0.032;
            modelPivot.rotation.z = Math.sin(phase) * 0.045;
            modelPivot.rotation.x = 0.06;
          } else if (m === 'sit' || m === 'type') {
            modelPivot.position.y = -0.06;
            modelPivot.rotation.z = 0;
            modelPivot.rotation.x = m === 'type' ? 0.08 : 0.02;
          } else if (m === 'sleep') {
            modelPivot.position.y = 0.0;
            modelPivot.rotation.z = 0;
            modelPivot.rotation.x = 0;
          } else {
            modelPivot.position.y = Math.sin(tSec * 2.0) * 0.008;
            modelPivot.rotation.z = 0;
            modelPivot.rotation.x = 0;
          }
        }

        const shScale = (m === 'sit' || m === 'type') ? 0.85 : 1.0;
        contactShadow.scale.set(shScale, shScale, 1);
      },

      setHighlight(on) {
        const next = !!on;
        if (next === highlighted) return;
        highlighted = next;
        selectRing.visible = highlighted;
        for (const item of bound.highlightTargets) {
          if (!item.mat || !item.mat.emissive) continue;
          if (highlighted) {
            item.mat.emissive.copy(item.baseEmissive).lerp(hiColor, 0.45);
            item.mat.emissiveIntensity = Math.max(item.baseIntensity, 0.30);
          } else {
            item.mat.emissive.copy(item.baseEmissive);
            item.mat.emissiveIntensity = item.baseIntensity;
          }
        }
      },

      dispose() {
        if (instanceDisposed) return;
        instanceDisposed = true;
        activeInstances.delete(handle);
        if (mixer) {
          try { mixer.stopAllAction(); } catch (_) {}
          mixer = null;
        }
        for (const g of ownedGeos) { try { g.dispose(); } catch (_) {} }
        for (const t of bound.ownedTexs) { try { t.dispose(); } catch (_) {} }
        for (const m of bound.ownedMats) { try { m.dispose(); } catch (_) {} }
      },
    };

    activeInstances.add(handle);
    totalInstancesCreated++;
    return handle;
  }

  async function instantiatePropAsync(type, propDoc) {
    await ready;
    if (!hasProp(type)) return null;
    await loadTemplate('prop', type);
    return instantiateProp(type, propDoc);
  }

  async function instantiateSkinAsync(skinId, appearance) {
    await ready;
    if (!hasSkin(skinId)) return null;
    await loadTemplate('skin', skinId);
    return instantiateSkin(skinId, appearance);
  }

  function stats() {
    return {
      manifestLoaded,
      manifestVersion: manifest.version,
      basePath: manifest.basePath,
      declaredProps: Object.keys(manifest.props).length,
      declaredSkins: Object.keys(manifest.skins).length,
      cachedProps: propTemplates.size,
      cachedSkins: skinTemplates.size,
      loading: inFlight.size,
      failed: failedKeys.size,
      totalInstances: totalInstancesCreated,
      activeInstances: activeInstances.size,
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const inst of Array.from(activeInstances)) {
      try { inst.dispose(); } catch (_) {}
    }
    activeInstances.clear();
    for (const tpl of propTemplates.values()) disposeObjectResources(tpl.scene);
    for (const tpl of skinTemplates.values()) disposeObjectResources(tpl.scene);
    propTemplates.clear();
    skinTemplates.clear();
    inFlight.clear();
    if (dracoLoader) {
      try { dracoLoader.dispose(); } catch (_) {}
      dracoLoader = null;
    }
  }

  const registry = {
    ready: null,
    hasProp,
    hasSkin,
    isPropCached: (type) => propTemplates.has(type),
    isSkinCached: (skinId) => skinTemplates.has(skinId),
    preloadProp: (type) => loadTemplate('prop', type),
    preloadSkin: (skinId) => loadTemplate('skin', skinId),
    preloadAll,
    registerGLBBuffer,
    instantiateProp,
    instantiateSkin,
    instantiatePropAsync,
    instantiateSkinAsync,
    stats,
    dispose,
  };

  // Load manifest cleanly once (graceful silent fallback when absent or empty)
  registry.ready = (async () => {
    if (opts.manifest) {
      manifestLoaded = true;
    } else if (typeof fetch === 'function') {
      try {
        const res = await fetch(manifestUrl, { cache: 'no-cache' });
        if (res && res.ok) {
          const json = await res.json();
          manifest = normalizeManifest(json);
          manifestLoaded = true;
        }
      } catch (_) {
        // Zero console spam when offline or before manifest is hosted
        manifestLoaded = false;
      }
    }

    if (!disposed && allowPreload) {
      const hasAny = Object.keys(manifest.props).length > 0 || Object.keys(manifest.skins).length > 0;
      if (hasAny) {
        const p = preloadAll();
        if (eagerPreload) await p;
      }
    }
    return registry;
  })();

  return registry;
}
