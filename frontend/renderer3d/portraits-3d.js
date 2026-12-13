// SWITCHYARD — frontend/renderer3d/portraits-3d.js
// Pooled single-canvas offscreen 3D studio thumbnail baker for Crew Portraits & Catalog Prop Thumbs.
// Registers window.Portraits3D synchronously; fails open cleanly (returns null) when WebGL is unavailable.

import * as THREE from '../vendor/three/three.module.min.js';
import { RoomEnvironment } from '../vendor/three/RoomEnvironment.js';
import { createMaterialLibrary } from './textures.js';
import { createCadet3D } from './cadet-3d.js';
import { createProp3D } from './props-3d.js';

const DEFAULT_SIZE = 160;
const MIN_SIZE = 48;
const MAX_SIZE = 512;
const IDLE_DISPOSE_MS = 15000;
const MAX_CACHE_ENTRIES = 256;

// Sensible default footprints when caller omits w/h on renderPropThumb(propType)
const DEFAULT_FOOTPRINTS = Object.freeze({
  desk: [2, 1],
  desk2: [2, 1],
  workbench: [2, 1],
  console: [2, 1],
  consoleL: [2, 2],
  couch: [2, 1],
  longtable: [2, 1],
  loungetable: [2, 1],
  war_intelcab: [1, 2],
  comms_dish: [2, 2],
  studio: [2, 2],
  bay: [2, 2],
  intake: [2, 2],
  outbox: [2, 2],
  bed: [2, 2],
  bunk: [2, 2],
  holotable: [2, 2],
  bigscreen: [2, 1],
  missionboard: [2, 1],
  trophycase: [2, 1],
  bookshelf: [2, 1],
});

const agentCache = new Map();
const propCache = new Map();

let pool = null;           // Lazily allocated single offscreen WebGL studio rig
let idleTimer = null;
let webglFailed = false;
let renderedCount = 0;
let contextCreations = 0;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function normSize(raw) {
  const n = Number(raw);
  return Number.isFinite(n) ? clamp(Math.round(n), MIN_SIZE, MAX_SIZE) : DEFAULT_SIZE;
}

function normFormat(raw) {
  return raw === 'image/webp' ? 'image/webp' : 'image/png';
}

function cacheSet(map, key, val) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, val);
}

function clearIdleTimer() {
  if (idleTimer != null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function armIdleTimer() {
  clearIdleTimer();
  if (typeof setTimeout !== 'function') return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    disposePool();
  }, IDLE_DISPOSE_MS);
  if (idleTimer && typeof idleTimer.unref === 'function') {
    try { idleTimer.unref(); } catch (_) {}
  }
}

function disposePool() {
  clearIdleTimer();
  if (!pool) return;
  const p = pool;
  pool = null;

  try { if (p.matLib && typeof p.matLib.dispose === 'function') p.matLib.dispose(); } catch (_) {}
  try { if (p.envRT && typeof p.envRT.dispose === 'function') p.envRT.dispose(); } catch (_) {}
  try { if (p.backdropGeo) p.backdropGeo.dispose(); } catch (_) {}
  try { if (p.backdropMat) p.backdropMat.dispose(); } catch (_) {}
  try { if (p.plinthGeo) p.plinthGeo.dispose(); } catch (_) {}
  try { if (p.plinthMat) p.plinthMat.dispose(); } catch (_) {}
  try { if (p.plinthRingGeo) p.plinthRingGeo.dispose(); } catch (_) {}
  try { if (p.plinthRingMat) p.plinthRingMat.dispose(); } catch (_) {}
  try {
    if (p.renderer) {
      p.renderer.dispose();
      if (typeof p.renderer.forceContextLoss === 'function') p.renderer.forceContextLoss();
    }
  } catch (_) {}
}

function ensurePool(size) {
  if (webglFailed) return null;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }

  if (!pool) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;

      const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'low-power',
      });
      renderer.setPixelRatio(1);
      renderer.setSize(size, size, false);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.18;
      if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = false;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x070a10);

      // Subtle dark-industrial PMREM studio environment so gunmetal & visors catch sharp speculars
      let envRT = null;
      try {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        envRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRT.texture;
        if ('environmentIntensity' in scene) scene.environmentIntensity = 0.45;
        if (typeof roomEnv.dispose === 'function') roomEnv.dispose();
        pmrem.dispose();
      } catch (_) {
        envRT = null;
      }

      // Dark-chrome studio radial vignette backdrop dome (luminous enough to silhouette dark armor skins cleanly)
      const backdropGeo = new THREE.SphereGeometry(28, 24, 16);
      const backdropUniforms = {
        uInnerColor: { value: new THREE.Color(0x1f2d40) },
        uOuterColor: { value: new THREE.Color(0x060910) },
        uRimColor: { value: new THREE.Color(0x4ecedd) },
      };
      const backdropMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: backdropUniforms,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uInnerColor;
          uniform vec3 uOuterColor;
          uniform vec3 uRimColor;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float centerGlow = smoothstep(-0.25, 0.88, -d.z) * (1.0 - abs(d.y) * 0.55);
            vec3 col = mix(uOuterColor, uInnerColor, clamp(centerGlow, 0.0, 1.0));
            float horizonRim = exp(-pow((d.y + 0.14) * 4.5, 2.0)) * smoothstep(-0.2, 0.75, -d.z);
            col += uRimColor * horizonRim * 0.14;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
      const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
      backdropMesh.renderOrder = -10;
      scene.add(backdropMesh);

      // Crisp 3-point dark-industrial studio lighting rig
      const hemi = new THREE.HemisphereLight(0xb2cce6, 0x1a202c, 1.05);
      const key = new THREE.DirectionalLight(0xfff2dc, 2.2);
      key.position.set(2.2, 3.4, 3.4);
      const rimCyan = new THREE.DirectionalLight(0x4ecedd, 1.85);
      rimCyan.position.set(-3.0, 2.0, -2.2);
      const rimAmber = new THREE.DirectionalLight(0xf2b354, 1.35);
      rimAmber.position.set(2.8, 1.4, -2.0);
      const frontFill = new THREE.DirectionalLight(0x8bb2d8, 0.85);
      frontFill.position.set(-1.3, 0.9, 3.4);
      scene.add(hemi, key, rimCyan, rimAmber, frontFill);

      // Subtle grounded dark-steel studio plinth (shown for prop product shots)
      const plinthGeo = new THREE.CylinderGeometry(1.0, 1.08, 0.07, 28);
      const plinthMat = new THREE.MeshStandardMaterial({
        color: 0x1a202a,
        roughness: 0.62,
        metalness: 0.58,
      });
      const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
      plinthMesh.position.y = -0.036;
      plinthMesh.visible = false;

      const plinthRingGeo = new THREE.RingGeometry(0.95, 1.01, 32);
      plinthRingGeo.rotateX(-Math.PI / 2);
      const plinthRingMat = new THREE.MeshBasicMaterial({
        color: 0x4ecedd,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
      });
      const plinthRing = new THREE.Mesh(plinthRingGeo, plinthRingMat);
      plinthRing.position.y = 0.002;
      plinthRing.visible = false;
      scene.add(plinthMesh, plinthRing);

      const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
      const matLib = createMaterialLibrary(THREE, { renderer, anisotropy: 4 });
      const subjectRoot = new THREE.Group();
      scene.add(subjectRoot);

      pool = {
        canvas,
        renderer,
        scene,
        camera,
        matLib,
        envRT,
        subjectRoot,
        backdropGeo,
        backdropMat,
        backdropUniforms,
        rimCyan,
        rimAmber,
        plinthGeo,
        plinthMat,
        plinthMesh,
        plinthRingGeo,
        plinthRingMat,
        plinthRing,
        size,
      };
      contextCreations++;
    } catch (_) {
      webglFailed = true;
      disposePool();
      return null;
    }
  }

  if (pool.size !== size) {
    pool.size = size;
    pool.renderer.setSize(size, size, false);
    pool.camera.aspect = 1;
    pool.camera.updateProjectionMatrix();
  }
  armIdleTimer();
  return pool;
}

/**
 * Render a cached 3/4 head-and-shoulders studio portrait of a 3D Switchyard Cadet/Crew skin.
 * Returns a PNG/WebP dataURL, or null cleanly if WebGL is unavailable.
 */
export function renderAgentPortrait(skinId, opts = {}) {
  const skin = typeof skinId === 'string' && skinId.trim() ? skinId.trim() : 'blank';
  const color = opts && opts.color ? String(opts.color).trim() : '';
  const isHero = !!(opts && opts.isHero);
  const role = opts && opts.role ? String(opts.role).trim() : '';
  const size = normSize(opts && opts.size);
  const format = normFormat(opts && opts.format);
  const quality = opts && Number.isFinite(opts.quality) ? opts.quality : undefined;

  const key = `a|${skin}|${color}|${isHero ? 1 : 0}|${role}|${size}|${format}`;
  if (agentCache.has(key)) return agentCache.get(key);

  const p = ensurePool(size);
  if (!p) return null;

  let cadet = null;
  try {
    p.plinthMesh.visible = false;
    p.plinthRing.visible = false;

    // Accent rim lighting subtly harmonized to the agent's color or Hero amber/cyan
    const rimHex = color || (isHero ? '#f2b354' : '#4ecedd');
    p.backdropUniforms.uRimColor.value.set(rimHex);
    p.rimCyan.color.set(isHero ? 0x4ecedd : rimHex);
    p.rimAmber.color.set(isHero ? 0xf2b354 : 0xf2b354);

    cadet = createCadet3D(THREE, p.matLib, {
      skin,
      color: color || undefined,
      isHero,
      role: role || undefined,
    });
    if (!cadet || !cadet.group) return null;

    p.subjectRoot.add(cadet.group);
    cadet.group.position.set(0, 0, 0);
    cadet.group.rotation.set(0, 0.28, 0); // Heroic 3/4 head-and-shoulders turn
    if (typeof cadet.setPose === 'function') {
      cadet.setPose('idle', 0.016, 1.0, { speed: 0, workHeat: isHero ? 0.35 : 0.15 });
    }
    cadet.group.updateMatrixWorld(true);

    // Tight heroic head-and-shoulders bust crop tuned for circular 55px TEAM & CHAT lenses
    const box = new THREE.Box3().setFromObject(cadet.group);
    const topY = Number.isFinite(box.max.y) ? clamp(box.max.y, 0.98, 1.48) : 1.06;
    const topPad = topY + 0.045;
    const botY = topY > 1.18 ? 0.63 : 0.60; // Keep shoulders + chest telemetry plate in frame, exclude legs
    const targetY = (botY + topPad) * 0.5;
    const spanY = Math.max(0.46, topPad - botY);

    p.camera.fov = 28;
    p.camera.aspect = 1;
    p.camera.updateProjectionMatrix();
    const dist = (spanY * 0.5) / Math.tan(THREE.MathUtils.degToRad(p.camera.fov * 0.5)) * 1.04;
    p.camera.position.set(dist * 0.24, targetY + dist * 0.07, dist * 0.97);
    p.camera.lookAt(0, targetY, 0);

    p.renderer.render(p.scene, p.camera);
    const dataUrl = p.canvas.toDataURL(format, quality);
    renderedCount++;
    cacheSet(agentCache, key, dataUrl);
    return dataUrl;
  } catch (_) {
    return null;
  } finally {
    if (cadet) {
      if (cadet.group && cadet.group.parent === p.subjectRoot) p.subjectRoot.remove(cadet.group);
      try { if (typeof cadet.dispose === 'function') cadet.dispose(); } catch (_) {}
    }
  }
}

/**
 * Render a cached 3/4 isometric studio product thumbnail of a 3D Switchyard catalog prop.
 * Frames tightly by Box3 and enables active screens/lamps (`work: true`).
 * Returns a PNG/WebP dataURL, or null cleanly if WebGL is unavailable.
 */
export function renderPropThumb(propType, opts = {}) {
  const type = typeof propType === 'string' && propType.trim() ? propType.trim() : 'crate';
  const defFP = DEFAULT_FOOTPRINTS[type] || [1, 1];
  const w = Math.max(1, Number.isFinite(opts && opts.w) ? Math.round(opts.w) : defFP[0]);
  const h = Math.max(1, Number.isFinite(opts && opts.h) ? Math.round(opts.h) : defFP[1]);
  const r = Number.isFinite(opts && opts.r) ? ((opts.r | 0) & 3) : 0;
  const size = normSize(opts && opts.size);
  const format = normFormat(opts && opts.format);
  const quality = opts && Number.isFinite(opts.quality) ? opts.quality : undefined;

  const key = `p|${type}|${w}x${h}|r${r}|${size}|${format}`;
  if (propCache.has(key)) return propCache.get(key);

  const p = ensurePool(size);
  if (!p) return null;

  let prop = null;
  try {
    p.backdropUniforms.uRimColor.value.set(0x4ecedd);
    p.rimCyan.color.set(0x4ecedd);
    p.rimAmber.color.set(0xf2b354);

    prop = createProp3D(THREE, { id: 'thumb', t: type, x: 0, y: 0, w, h, r }, p.matLib);
    if (!prop || !prop.group) return null;

    p.subjectRoot.add(prop.group);
    // Center at world origin for tight Box3 studio framing
    prop.group.position.set(0, 0, 0);
    if (typeof prop.update === 'function') {
      prop.update(0.016, 1.6, { work: true, occupied: true, heat: 0.85, scanning: true });
    }
    prop.group.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(prop.group);
    const center = new THREE.Vector3();
    const boxSize = new THREE.Vector3();
    if (box.isEmpty()) {
      center.set(0, 0.5, 0);
      boxSize.set(w, 1.0, h);
    } else {
      box.getCenter(center);
      box.getSize(boxSize);
    }

    // Scale grounded studio plinth neatly around the prop footprint
    const plinthR = clamp(Math.hypot(boxSize.x, boxSize.z) * 0.62, 0.55, 2.2);
    p.plinthMesh.position.set(center.x, -0.036, center.z);
    p.plinthMesh.scale.set(plinthR, 1, plinthR);
    p.plinthMesh.visible = true;
    p.plinthRing.position.set(center.x, 0.002, center.z);
    p.plinthRing.scale.set(plinthR, plinthR, 1);
    p.plinthRing.visible = true;

    const sphere = new THREE.Sphere();
    if (!box.isEmpty()) box.getBoundingSphere(sphere);
    else { sphere.center.copy(center); sphere.radius = Math.max(0.7, Math.hypot(w, h) * 0.55); }
    const radius = Math.max(0.45, sphere.radius);

    // Isometric 3/4 front-right studio product angle
    p.camera.fov = 32;
    p.camera.aspect = 1;
    p.camera.updateProjectionMatrix();
    const halfFov = THREE.MathUtils.degToRad(p.camera.fov * 0.5);
    const dist = (radius / Math.sin(halfFov)) * 1.12;
    const azim = THREE.MathUtils.degToRad(36);
    const elev = THREE.MathUtils.degToRad(27);
    const horiz = dist * Math.cos(elev);
    p.camera.position.set(
      sphere.center.x + Math.sin(azim) * horiz,
      sphere.center.y + Math.sin(elev) * dist,
      sphere.center.z + Math.cos(azim) * horiz
    );
    p.camera.lookAt(sphere.center.x, sphere.center.y, sphere.center.z);

    p.renderer.render(p.scene, p.camera);
    const dataUrl = p.canvas.toDataURL(format, quality);
    renderedCount++;
    cacheSet(propCache, key, dataUrl);
    return dataUrl;
  } catch (_) {
    return null;
  } finally {
    p.plinthMesh.visible = false;
    p.plinthRing.visible = false;
    if (prop) {
      if (prop.group && prop.group.parent === p.subjectRoot) p.subjectRoot.remove(prop.group);
      try { if (typeof prop.dispose === 'function') prop.dispose(); } catch (_) {}
    }
  }
}

export function clearCache() {
  agentCache.clear();
  propCache.clear();
}

export function stats() {
  return {
    cachedAgents: agentCache.size,
    cachedProps: propCache.size,
    totalCached: agentCache.size + propCache.size,
    renderedCount,
    contextActive: !!pool,
    contextCreations,
    webglAvailable: !webglFailed && typeof document !== 'undefined',
  };
}

export function dispose(opts = null) {
  disposePool();
  if (opts && opts.clearCache) clearCache();
}

export const Portraits3D = {
  renderAgentPortrait,
  renderPropThumb,
  clearCache,
  stats,
  dispose,
};

if (typeof window !== 'undefined') {
  window.Portraits3D = Portraits3D;
}

export default Portraits3D;
