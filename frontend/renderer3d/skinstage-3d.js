/* SWITCHYARD 3D — skinstage-3d.js
 * Interactive 3D rotating turntable preview for Switchyard character skins
 * (Overseer Genesis pod, Recruitment Bay modal, and Agent Dossier CONFIG › SKIN).
 *
 * Architecture:
 *  - Reuses ONE single pooled WebGL preview canvas across all skin clicks and
 *    stage containers (zero WebGL context leaks).
 *  - Renders a dark-industrial circular holographic/gunmetal genesis plinth with
 *    warm amber rim + cool cyan key lighting, procedural PMREM studio reflections,
 *    gentle turntable auto-rotation, and interactive pointer drag-to-spin inertia.
 *  - Uses `createCadet3D(THREE, matLib, { skin, color, isHero, role })` (with
 *    automatic `.glb` override support via `glb-loader.js` when declared).
 *  - Pauses rendering completely whenever the host container is hidden
 *    (`IntersectionObserver` / `offsetParent === null` / `document.hidden`) for
 *    zero idle GPU waste, and falls back gracefully if WebGL is unavailable.
 *
 * Exposes `window.SkinStage3D = { mount, setSkin, setAccent, setPose, unmount, stats, dispose }`
 * and dispatches `'switchyard:skinstage3d-ready'` on `window`.
 */

import * as THREE from '../vendor/three/three.module.min.js';
import { createMaterialLibrary } from './textures.js';
import { createCadet3D } from './cadet-3d.js';
import { createGLBRegistry } from './glb-loader.js';

const DEFAULT_ACCENT = '#4ecedd';
const DEFAULT_WIDTH = 220;
const DEFAULT_HEIGHT = 240;

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function damp(cur, target, lambda, dt) {
  return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
}

function readThemeAccent(containerEl) {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') {
    return DEFAULT_ACCENT;
  }
  try {
    const el = containerEl || document.body || document.documentElement;
    const raw = getComputedStyle(el).getPropertyValue('--ph').trim();
    if (raw && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw)) return raw;
  } catch (_) {}
  return DEFAULT_ACCENT;
}

function isReducedMotion() {
  if (typeof window === 'undefined') return false;
  try {
    if (document.body && document.body.classList.contains('sy-reduced-motion')) return true;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch (_) {}
  return false;
}

function isLiteFX() {
  if (typeof document === 'undefined' || !document.body) return false;
  return document.body.classList.contains('sy-lite-glass');
}

function createStudioEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b1019);

  const disposables = [];
  const addPanel = (color, intensity, pos, rot, size) => {
    const geo = new THREE.PlaneGeometry(size[0], size[1]);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };

  // Overhead cool key softbox
  addPanel(0x9ee8f5, 2.4, [2.2, 4.2, 2.8], [Math.PI * 0.35, -0.5, 0], [4.5, 2.8]);
  // Warm amber industrial rear-left rim strip
  addPanel(0xffb45c, 2.8, [-3.6, 2.2, -2.6], [0.25, Math.PI * 0.72, 0], [3.6, 3.2]);
  // Subtle cool steel bounce card on right
  addPanel(0x46637d, 1.3, [3.8, 1.4, -1.0], [0, -Math.PI * 0.5, 0], [3.4, 2.2]);
  // Dark deck floor reflection bounce
  addPanel(0x162230, 0.9, [0, -2.5, 0], [-Math.PI * 0.5, 0, 0], [8.0, 8.0]);

  const rt = pmrem.fromScene(envScene, 0.04);
  for (const d of disposables) { try { d.dispose(); } catch (_) {} }
  pmrem.dispose();
  return rt;
}

function buildGenesisPlinth(THREE, matLib, accentColor) {
  const plinthGroup = new THREE.Group();
  plinthGroup.name = 'genesis_plinth';

  const ownedGeos = [];
  const ownedMats = [];
  const trackGeo = (g) => { ownedGeos.push(g); return g; };
  const trackMat = (m) => { ownedMats.push(m); return m; };

  const ml = matLib || {};
  const hullDarkMat = ml.hullDark || trackMat(new THREE.MeshStandardMaterial({
    color: 0x161b24, roughness: 0.52, metalness: 0.72,
  }));
  const metalMat = ml.metal || trackMat(new THREE.MeshStandardMaterial({
    color: 0x2b3342, roughness: 0.42, metalness: 0.76,
  }));
  const deckMat = ml.floor || trackMat(new THREE.MeshStandardMaterial({
    color: 0x222834, roughness: 0.48, metalness: 0.52,
  }));
  const brassMat = ml.brass || trackMat(new THREE.MeshStandardMaterial({
    color: 0xc89646, roughness: 0.34, metalness: 0.84,
  }));

  // 1. Heavy chamfered armored base skirt (y: -0.17 to -0.065)
  const baseMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.64, 0.74, 0.105, 40)),
    hullDarkMat
  );
  baseMesh.position.y = -0.1175;
  baseMesh.receiveShadow = true;
  plinthGroup.add(baseMesh);

  // 2. Machined mid-collar ring (y: -0.065 to -0.022)
  const collarMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.59, 0.625, 0.043, 40)),
    metalMat
  );
  collarMesh.position.y = -0.0435;
  collarMesh.receiveShadow = true;
  plinthGroup.add(collarMesh);

  // 3. Eight industrial perimeter lug clamps with aged brass rivets
  const lugGeo = trackGeo(new THREE.BoxGeometry(0.085, 0.056, 0.070));
  const rivetGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.024, 10));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const lug = new THREE.Mesh(lugGeo, hullDarkMat);
    lug.position.set(Math.sin(a) * 0.62, -0.062, Math.cos(a) * 0.62);
    lug.rotation.y = a;
    lug.receiveShadow = true;
    plinthGroup.add(lug);

    const rivet = new THREE.Mesh(rivetGeo, brassMat);
    rivet.position.set(Math.sin(a) * 0.625, -0.028, Math.cos(a) * 0.625);
    plinthGroup.add(rivet);
  }

  // 4. Upper walkable circular deck plate — top surface strictly flush at y = 0.000!
  const topMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.545, 0.565, 0.024, 40)),
    deckMat
  );
  topMesh.position.y = -0.012;
  topMesh.receiveShadow = true;
  plinthGroup.add(topMesh);

  // 5. Recessed holographic accent torus ring around rim
  const ringMat = trackMat(new THREE.MeshStandardMaterial({
    color: accentColor.clone(),
    emissive: accentColor.clone(),
    emissiveIntensity: 1.55,
    roughness: 0.20,
    metalness: 0.10,
  }));
  const rimRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.562, 0.011, 10, 56)),
    ringMat
  );
  rimRing.rotation.x = Math.PI * 0.5;
  rimRing.position.y = -0.003;
  plinthGroup.add(rimRing);

  // 6. Subtle deck calibration reticle ring + 4 cardinal ticks at y = 0.003
  const reticleMat = trackMat(new THREE.MeshBasicMaterial({
    color: accentColor.clone(),
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
    depthWrite: false,
  }));
  const innerReticle = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.39, 0.405, 48)),
    reticleMat
  );
  innerReticle.rotation.x = -Math.PI * 0.5;
  innerReticle.position.y = 0.003;
  plinthGroup.add(innerReticle);

  const tickGeo = trackGeo(new THREE.PlaneGeometry(0.020, 0.085));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const tick = new THREE.Mesh(tickGeo, reticleMat);
    tick.rotation.x = -Math.PI * 0.5;
    tick.rotation.z = -a;
    tick.position.set(Math.sin(a) * 0.455, 0.0035, Math.cos(a) * 0.455);
    plinthGroup.add(tick);
  }

  // 7. Rising translucent holographic scan halo ring
  const scanMat = trackMat(new THREE.MeshBasicMaterial({
    color: accentColor.clone(),
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  }));
  const scanHalo = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.54, 0.54, 0.036, 48, 1, true)),
    scanMat
  );
  scanHalo.position.y = 0.06;
  plinthGroup.add(scanHalo);

  return {
    group: plinthGroup,
    ringMat,
    reticleMat,
    scanMat,
    scanHalo,
    setAccent(color) {
      ringMat.color.copy(color);
      ringMat.emissive.copy(color);
      reticleMat.color.copy(color);
      scanMat.color.copy(color);
    },
    update(tSec, swapPulse, reducedMotion) {
      const pulseBoost = swapPulse * 1.4;
      ringMat.emissiveIntensity = 1.35 + 0.22 * Math.sin(tSec * 2.4) + pulseBoost;
      reticleMat.opacity = 0.28 + 0.08 * Math.sin(tSec * 1.8) + swapPulse * 0.35;

      if (reducedMotion) {
        scanHalo.position.y = 0.04;
        scanMat.opacity = 0.12 + swapPulse * 0.25;
      } else {
        const cycle = (tSec * 0.28) % 1;
        scanHalo.position.y = 0.02 + cycle * 1.18;
        const fade = Math.sin(cycle * Math.PI);
        scanMat.opacity = (fade * 0.16) + swapPulse * 0.28;
      }
    },
    dispose() {
      for (const g of ownedGeos) { try { g.dispose(); } catch (_) {} }
      for (const m of ownedMats) { try { m.dispose(); } catch (_) {} }
    },
  };
}

/**
 * Create a self-contained pooled 3D SkinStage controller (one WebGL canvas reused
 * across mounts and skin changes).
 */
export function createSkinStage3D() {
  // Singleton pooled GPU resources (lazily allocated on first mount)
  let initialized = false;
  let webglFailed = false;
  let contextLost = false;

  let renderer = null;
  let canvas = null;
  let hostWrap = null;
  let scene = null;
  let camera = null;
  let envRT = null;
  let matLib = null;
  let glbRegistry = null;
  let plinth = null;
  let turntableGroup = null;
  let charSlotGroup = null;
  let underGlowLight = null;
  let keyLight = null;
  let rimLight = null;

  // Active mounted container & state
  let activeContainer = null;
  let activeHiddenImg = null;
  let activeSkinId = 'blank';
  let activeOpts = { isHero: true, role: 'overseer', color: null };
  let activePose = 'idle';
  let activeCadet = null;
  let activeAppearanceKey = '';
  let accentColor = new THREE.Color(DEFAULT_ACCENT);

  // Turntable interaction state
  let autoRotate = true;
  let rotateSpeed = 0.42;
  let dragging = false;
  let activePointerId = null;
  let lastPtrX = 0;
  let lastPtrY = 0;
  let yaw = 0.28; // flattering 3/4 initial hero angle
  let yawVel = 0;
  let pitch = 0;
  let dragCooldown = 0;
  let swapPop = 0; // tactile scale/holo flash on skin swap
  let hoverLookTarget = null;
  let camBaseY = 0.98;
  let camBaseZ = 3.18;
  let camTargetY = 0.56;

  // Visibility & rAF scheduling (zero idle GPU waste)
  let rafId = 0;
  let lastFrameMs = 0;
  let isIntersecting = true;
  let intersectionObs = null;
  let resizeObs = null;
  let currentW = 0;
  let currentH = 0;
  let mountSeq = 0;
  let frameCount = 0;

  function canUseDOM() {
    return typeof window !== 'undefined' && typeof document !== 'undefined';
  }

  function restoreHiddenImg() {
    if (activeHiddenImg) {
      try {
        if (activeHiddenImg.dataset && activeHiddenImg.dataset.snPrevDisplay !== undefined) {
          activeHiddenImg.style.display = activeHiddenImg.dataset.snPrevDisplay;
          delete activeHiddenImg.dataset.snPrevDisplay;
        } else {
          activeHiddenImg.style.display = '';
        }
      } catch (_) {}
      activeHiddenImg = null;
    }
  }

  function hideSiblingFallbackImg(container) {
    restoreHiddenImg();
    if (!container || typeof container.querySelector !== 'function') return;
    const img = container.querySelector('img');
    if (img) {
      if (img.dataset) img.dataset.snPrevDisplay = img.style.display || '';
      img.style.display = 'none';
      activeHiddenImg = img;
    }
  }

  function isContainerVisible() {
    if (!canUseDOM() || !activeContainer || !activeContainer.isConnected) return false;
    if (document.hidden) return false;
    if (contextLost) return false;
    // offsetParent === null catches display:none on container or any ancestor!
    if (activeContainer.offsetParent === null) return false;
    if (!isIntersecting) return false;
    return true;
  }

  function stopLoop() {
    if (rafId) {
      try { cancelAnimationFrame(rafId); } catch (_) {}
      rafId = 0;
    }
  }

  function scheduleLoop() {
    if (!initialized || rafId) return;
    if (!isContainerVisible()) return;
    lastFrameMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    rafId = requestAnimationFrame(tick);
  }

  function syncSize(explicitW, explicitH) {
    if (!renderer || !camera || !activeContainer) return;
    let w = explicitW || 0;
    let h = explicitH || 0;
    if (!w || !h) {
      const target = hostWrap || activeContainer;
      const rect = target.getBoundingClientRect
        ? target.getBoundingClientRect()
        : { width: 0, height: 0 };
      w = Math.round(rect.width) || activeContainer.clientWidth || DEFAULT_WIDTH;
      h = Math.round(rect.height) || activeContainer.clientHeight || DEFAULT_HEIGHT;
      if (w < 48) w = DEFAULT_WIDTH;
      if (h < 48) h = DEFAULT_HEIGHT;
    }
    if (w === currentW && h === currentH) return;
    currentW = w;
    currentH = h;
    const maxDpr = isLiteFX() ? 1.0 : 1.75;
    const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, maxDpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    frameCharacterCamera(frameCount === 0);
  }

  function initPool() {
    if (initialized) return true;
    if (webglFailed || !canUseDOM()) return false;

    try {
      canvas = document.createElement('canvas');
      canvas.className = 'sy-skinstage-canvas';
      canvas.tabIndex = 0;
      canvas.title = 'Drag or use the arrow keys to rotate. Double-click or press Enter to switch poses.';
      canvas.setAttribute('aria-label', '3D character preview. ' + canvas.title);
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.display = 'block';
      canvas.style.cursor = 'grab';
      canvas.style.touchAction = 'pan-y';
      canvas.style.userSelect = 'none';
      canvas.style.webkitUserSelect = 'none';

      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: !isLiteFX(),
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
      renderer.setClearColor(0x000000, 0);
      if ('SRGBColorSpace' in THREE) renderer.outputColorSpace = THREE.SRGBColorSpace;
      if ('ACESFilmicToneMapping' in THREE) {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.12;
      }
      renderer.shadowMap.enabled = !isLiteFX();
      if ('PCFSoftShadowMap' in THREE) renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      hostWrap = document.createElement('div');
      hostWrap.className = 'sy-skinstage-3d';
      hostWrap.style.position = 'relative';
      hostWrap.style.width = '100%';
      hostWrap.style.height = '100%';
      hostWrap.style.display = 'flex';
      hostWrap.style.alignItems = 'center';
      hostWrap.style.justifyContent = 'center';
      hostWrap.appendChild(canvas);

      scene = new THREE.Scene();

      // Procedural dark-industrial PMREM reflections
      try {
        envRT = createStudioEnvMap(renderer);
        scene.environment = envRT.texture;
        if ('environmentIntensity' in scene) scene.environmentIntensity = 0.52;
      } catch (_) {}

      camera = new THREE.PerspectiveCamera(29, DEFAULT_WIDTH / DEFAULT_HEIGHT, 0.1, 25);
      camera.position.set(0, camBaseY, camBaseZ);
      camera.lookAt(0, camTargetY, 0);

      // Three-point dark-industrial studio rig:
      // 1) Soft slate hemisphere fill
      const hemi = new THREE.HemisphereLight(0x8ec8e8, 0x161b26, 0.58);
      scene.add(hemi);

      // 2) Cool cyan key light (front-right-high, casts crisp shadow onto plinth)
      keyLight = new THREE.DirectionalLight(0xc2f0ff, 2.05);
      keyLight.position.set(2.15, 3.35, 2.55);
      keyLight.castShadow = !isLiteFX();
      if (keyLight.shadow) {
        keyLight.shadow.mapSize.set(512, 512);
        keyLight.shadow.camera.near = 0.5;
        keyLight.shadow.camera.far = 10;
        keyLight.shadow.camera.left = -1.2;
        keyLight.shadow.camera.right = 1.2;
        keyLight.shadow.camera.top = 1.6;
        keyLight.shadow.camera.bottom = -0.6;
        keyLight.shadow.bias = -0.0008;
      }
      scene.add(keyLight);

      // 3) Warm amber rim light (rear-left, carves sharp industrial silhouette edge)
      rimLight = new THREE.DirectionalLight(0xffb96b, 1.55);
      rimLight.position.set(-2.35, 2.15, -2.05);
      scene.add(rimLight);

      // 4) Accent-tinted plinth under-glow bouncing onto character boots/legs
      underGlowLight = new THREE.PointLight(accentColor.getHex(), 0.72, 2.4, 2);
      underGlowLight.position.set(0, 0.24, 0.35);
      scene.add(underGlowLight);

      // Shared procedural PBR material library
      matLib = createMaterialLibrary(THREE, { anisotropy: 4 });

      // Optional GLB override registry (graceful zero-error fallback when empty)
      glbRegistry = createGLBRegistry(THREE, matLib, {
        onAssetReady(kind, id) {
          if (kind === 'skin' && id === activeSkinId && initialized) {
            activeAppearanceKey = '';
            rebuildCharacter(activeSkinId, activeOpts);
          }
        },
      });

      // Turntable root holds plinth + live articulated character
      turntableGroup = new THREE.Group();
      turntableGroup.name = 'skinstage_turntable';
      turntableGroup.rotation.y = yaw;
      scene.add(turntableGroup);

      plinth = buildGenesisPlinth(THREE, matLib, accentColor);
      turntableGroup.add(plinth.group);

      charSlotGroup = new THREE.Group();
      charSlotGroup.name = 'skinstage_character_slot';
      turntableGroup.add(charSlotGroup);

      bindCanvasEvents();
      initialized = true;
      return true;
    } catch (_) {
      webglFailed = true;
      disposePoolResources();
      return false;
    }
  }

  function onPointerDown(ev) {
    if (!canvas || ev.button === 2) return;
    dragging = true;
    activePointerId = ev.pointerId;
    lastPtrX = ev.clientX;
    lastPtrY = ev.clientY;
    yawVel = 0;
    dragCooldown = 1.6;
    canvas.style.cursor = 'grabbing';
    try { canvas.setPointerCapture(ev.pointerId); } catch (_) {}
    scheduleLoop();
  }

  function onPointerMove(ev) {
    if (!canvas) return;
    if (dragging && (activePointerId === null || ev.pointerId === activePointerId)) {
      const dx = ev.clientX - lastPtrX;
      const dy = ev.clientY - lastPtrY;
      lastPtrX = ev.clientX;
      lastPtrY = ev.clientY;
      yaw += dx * 0.0125;
      yawVel = clamp(dx * 0.28, -9, 9);
      pitch = clamp(pitch + dy * 0.0045, -0.16, 0.24);
      dragCooldown = 1.6;
      return;
    }

    // Gentle cursor glance lookTargetWorld when hovering without dragging
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const nx = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((ev.clientY - rect.top) / rect.height) * 2 - 1);
      hoverLookTarget = {
        x: clamp(nx * 1.35, -1.5, 1.5),
        y: clamp(0.88 + ny * 0.65, 0.25, 1.75),
        z: 2.2,
      };
    }
  }

  function onPointerUp(ev) {
    if (!dragging) return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;
    dragging = false;
    try { canvas.releasePointerCapture(ev.pointerId); } catch (_) {}
    activePointerId = null;
    if (canvas) canvas.style.cursor = 'grab';
  }

  function onPointerLeave() {
    hoverLookTarget = null;
  }

  function onPreviewKey(ev) {
    if (ev.altKey || ev.ctrlKey || ev.metaKey || dragging) return;
    if (!['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(ev.key)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.key === 'Enter' || ev.key === ' ') {
      if (!ev.repeat) onDoubleClick();
    } else {
      yaw += ev.key === 'ArrowLeft' ? -Math.PI / 8 : Math.PI / 8;
      yawVel = 0;
      dragCooldown = 4;
      scheduleLoop();
    }
  }

  function onDoubleClick() {
    yaw = 0.28;
    yawVel = 0;
    pitch = 0;
    dragCooldown = 0;
    activePose = activePose === 'walk' ? 'idle' : 'walk';
    swapPop = 0.65;
    scheduleLoop();
  }

  function onContextLost(ev) {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    contextLost = true;
    stopLoop();
    // Show fallback <img> cleanly while context is lost
    if (activeHiddenImg) {
      try { activeHiddenImg.style.display = activeHiddenImg.dataset.snPrevDisplay || ''; } catch (_) {}
    }
  }

  function onContextRestored() {
    contextLost = false;
    if (activeHiddenImg) {
      try { activeHiddenImg.style.display = 'none'; } catch (_) {}
    }
    scheduleLoop();
  }

  function onVisibilityChange() {
    if (document.hidden) stopLoop();
    else scheduleLoop();
  }

  function bindCanvasEvents() {
    if (!canvas) return;
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('keydown', onPreviewKey);
    canvas.addEventListener('dblclick', onDoubleClick);
    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
  }

  function unbindCanvasEvents() {
    if (canvas) {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('keydown', onPreviewKey);
      canvas.removeEventListener('dblclick', onDoubleClick);
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  }

  function disconnectObservers() {
    if (intersectionObs) {
      try { intersectionObs.disconnect(); } catch (_) {}
      intersectionObs = null;
    }
    if (resizeObs) {
      try { resizeObs.disconnect(); } catch (_) {}
      resizeObs = null;
    }
  }

  function attachObservers(container) {
    disconnectObservers();
    isIntersecting = true;
    if (typeof IntersectionObserver === 'function') {
      intersectionObs = new IntersectionObserver(
        (entries) => {
          const entry = entries && entries[entries.length - 1];
          isIntersecting = entry ? (entry.isIntersecting && entry.intersectionRatio > 0) : true;
          if (isIntersecting) {
            syncSize();
            scheduleLoop();
          } else {
            stopLoop();
          }
        },
        { threshold: 0.01 }
      );
      intersectionObs.observe(container);
    }
    if (typeof ResizeObserver === 'function') {
      resizeObs = new ResizeObserver(() => {
        syncSize();
        if (isContainerVisible()) {
          scheduleLoop();
        } else {
          stopLoop();
        }
      });
      resizeObs.observe(container);
    }
  }

  function frameCharacterCamera(snapImmediate = false) {
    if (!activeCadet || !activeCadet.group || !camera) return;
    activeCadet.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(activeCadet.group);
    const topY = box.isEmpty() ? 1.12 : clamp(box.max.y, 1.0, 1.55);

    // Exact perspective framing for full genesis plinth (y=-0.17, r=0.74) + character crown
    // with ~10–12% vertical and horizontal breathing margin inside any aspect ratio.
    const yMin = -0.39;
    const yMax = topY + 0.04;
    const fovRad = ((camera.fov || 29) * Math.PI) / 180;
    const tanHalfV = Math.tan(fovRad * 0.5);
    const aspect = clamp(camera.aspect || 1, 0.5, 2.5);
    const halfSpanY = ((yMax - yMin) * 0.5) / 0.78;
    const halfSpanX = 0.76 / 0.84;
    const distV = halfSpanY / tanHalfV;
    const distH = halfSpanX / (tanHalfV * aspect);
    const dist = clamp(Math.max(distV, distH), 3.15, 5.4);

    camTargetY = (yMin + yMax) * 0.5;
    camBaseY = camTargetY + dist * 0.175;
    camBaseZ = dist * 0.985;

    if (snapImmediate) {
      camera.position.set(0, camBaseY, camBaseZ);
      camera.lookAt(0, camTargetY, 0);
    }
  }

  function rebuildCharacter(skinId, opts = {}) {
    if (!initialized || !charSlotGroup) return;
    const id = String(skinId || 'blank');
    const appearance = {
      skin: id,
      color: opts.color || undefined,
      isHero: opts.isHero !== undefined ? !!opts.isHero : true,
      role: opts.role || 'overseer',
    };
    const key = `${id}|${appearance.color || ''}|${appearance.isHero ? 1 : 0}|${appearance.role}|${glbRegistry && glbRegistry.isSkinCached(id) ? 'glb' : 'proc'}`;
    if (key === activeAppearanceKey && activeCadet) return;

    if (activeCadet) {
      if (activeCadet.group && activeCadet.group.parent) {
        activeCadet.group.parent.remove(activeCadet.group);
      }
      try { activeCadet.dispose(); } catch (_) {}
      activeCadet = null;
    }

    activeSkinId = id;
    activeOpts = { ...appearance };
    activeAppearanceKey = key;

    // Prefer authored .glb override if declared & cached, else articulated 3D Cadet rig
    let nextChar = null;
    if (glbRegistry && glbRegistry.hasSkin(id)) {
      nextChar = glbRegistry.instantiateSkin(id, appearance);
    }
    if (!nextChar) {
      nextChar = createCadet3D(THREE, matLib, appearance);
    }

    activeCadet = nextChar;
    charSlotGroup.add(activeCadet.group);
    frameCharacterCamera(frameCount === 0);

    // Subtle tactile pop on skin switch
    swapPop = 1.0;
    if (isContainerVisible()) {
      scheduleLoop();
    } else if (renderer && scene && camera) {
      // Render a single up-to-date frame even before visibility observer fires
      renderOneFrame(0.016, typeof performance !== 'undefined' ? performance.now() : 0);
    }
  }

  function renderOneFrame(dt, nowMs) {
    if (!initialized || !renderer || !scene || !camera || contextLost) return;
    const tSec = nowMs * 0.001;
    const reduced = isReducedMotion();

    // Turntable rotation + drag inertia + gentle return to idle auto-spin
    if (!dragging) {
      if (Math.abs(yawVel) > 0.001) {
        yaw += yawVel * dt;
        yawVel *= Math.exp(-5.2 * dt);
      }
      if (dragCooldown > 0) {
        dragCooldown = Math.max(0, dragCooldown - dt);
      } else if (autoRotate && !reduced) {
        yaw += rotateSpeed * dt;
      }
      pitch = damp(pitch, 0, 5.5, dt);
    }

    turntableGroup.rotation.y = yaw;
    turntableGroup.rotation.x = pitch;

    // Tactile scale-in pop on skin change
    if (swapPop > 0.001) {
      swapPop = Math.max(0, swapPop - dt * 5.2);
      const ease = 1 - Math.pow(1 - swapPop, 2);
      const s = 1 - ease * 0.08;
      charSlotGroup.scale.set(s, 1 + ease * 0.04, s);
    } else {
      charSlotGroup.scale.set(1, 1, 1);
    }

    // Update character animation & subtle cursor glance
    if (activeCadet && typeof activeCadet.setPose === 'function') {
      activeCadet.setPose(activePose, dt, nowMs, {
        speed: 1.8,
        lookTargetWorld: !dragging ? hoverLookTarget : null,
      });
    }

    // Update genesis plinth rings & holographic scan halo
    if (plinth) {
      plinth.update(tSec, swapPop, reduced);
    }

    // Smooth camera framing for tall accessories (wizard hats, cat-in-the-hat, etc.)
    camera.position.y = damp(camera.position.y, camBaseY, 8, dt);
    camera.position.z = damp(camera.position.z, camBaseZ, 8, dt);
    camera.lookAt(0, camTargetY, 0);

    renderer.render(scene, camera);
    frameCount++;
  }

  function tick(nowMs) {
    rafId = 0;
    if (!initialized || !isContainerVisible()) return;
    const dt = clamp((nowMs - lastFrameMs) * 0.001, 0.001, 0.08);
    lastFrameMs = nowMs;
    syncSize();
    renderOneFrame(dt, nowMs);
    rafId = requestAnimationFrame(tick);
  }

  function setAccent(hex) {
    if (!hex) return;
    try {
      accentColor.set(hex);
    } catch (_) {
      return;
    }
    if (plinth) plinth.setAccent(accentColor);
    if (underGlowLight) underGlowLight.color.copy(accentColor);
    if (initialized && !rafId && isContainerVisible()) scheduleLoop();
  }

  function setSkin(skinId, opts = {}) {
    const nextOpts = {
      isHero: opts.isHero !== undefined ? !!opts.isHero : activeOpts.isHero,
      role: opts.role !== undefined ? opts.role : activeOpts.role,
      color: opts.color !== undefined ? opts.color : activeOpts.color,
    };
    if (opts.accent) setAccent(opts.accent);
    if (opts.pose) activePose = String(opts.pose);
    if (!initialized) {
      activeSkinId = String(skinId || 'blank');
      activeOpts = nextOpts;
      return false;
    }
    rebuildCharacter(skinId, nextOpts);
    return true;
  }

  function setPose(mode) {
    activePose = String(mode || 'idle');
    if (initialized && isContainerVisible()) scheduleLoop();
  }

  function unmount() {
    stopLoop();
    disconnectObservers();
    restoreHiddenImg();
    if (hostWrap && hostWrap.parentNode) {
      hostWrap.parentNode.removeChild(hostWrap);
    }
    activeContainer = null;
  }

  function mount(containerEl, opts = {}) {
    if (!containerEl || opts.forceFallback || !initPool()) {
      return {
        mounted: false,
        fallback: true,
        setSkin() {},
        setAccent() {},
        setPose() {},
        setAutoRotate() {},
        unmount() {},
        dispose() {},
      };
    }

    const token = ++mountSeq;

    // Detach cleanly from any previous container & restore its fallback <img>
    if (activeContainer && activeContainer !== containerEl) {
      unmount();
    }

    activeContainer = containerEl;
    if (opts.hideFallbackImg !== false) {
      hideSiblingFallbackImg(containerEl);
    }

    // Adapt wrapper sizing to fixed frames (.mkt-skin-stage-frame, .ag-skin-stage-frame)
    // vs intrinsic flex frames (.ov-stage-frame) whose height came from the hidden <img>.
    if (opts.width && opts.height) {
      hostWrap.style.width = `${opts.width}px`;
      hostWrap.style.height = `${opts.height}px`;
    } else {
      const cls = containerEl.classList;
      const isIntrinsicPod = !!(cls && cls.contains('ov-stage-frame'));
      if (isIntrinsicPod) {
        hostWrap.style.width = 'clamp(180px, 22vh, 220px)';
        hostWrap.style.height = 'clamp(180px, 22vh, 220px)';
      } else {
        hostWrap.style.width = '100%';
        hostWrap.style.height = '100%';
      }
    }

    if (hostWrap.parentNode !== containerEl) {
      containerEl.appendChild(hostWrap);
    }

    if (opts.autoRotate !== undefined) autoRotate = !!opts.autoRotate;
    if (typeof opts.rotateSpeed === 'number' && Number.isFinite(opts.rotateSpeed)) {
      rotateSpeed = opts.rotateSpeed;
    }
    if (opts.pose) activePose = String(opts.pose);

    setAccent(opts.accent || readThemeAccent(containerEl));
    syncSize(opts.width, opts.height);
    attachObservers(containerEl);

    // Build initial skin
    rebuildCharacter(opts.skin || activeSkinId || 'blank', {
      color: opts.color,
      isHero: opts.isHero !== undefined ? !!opts.isHero : true,
      role: opts.role || 'overseer',
    });

    scheduleLoop();

    return {
      mounted: true,
      fallback: false,
      canvas,
      setSkin(nextSkinId, nextOpts) {
        if (token !== mountSeq) return;
        setSkin(nextSkinId, nextOpts);
      },
      setAccent(nextHex) {
        if (token !== mountSeq) return;
        setAccent(nextHex);
      },
      setPose(nextPose) {
        if (token !== mountSeq) return;
        setPose(nextPose);
      },
      setAutoRotate(on) {
        if (token !== mountSeq) return;
        autoRotate = !!on;
      },
      unmount() {
        if (token !== mountSeq) return;
        unmount();
      },
      dispose() {
        if (token !== mountSeq) return;
        unmount();
      },
    };
  }

  function disposePoolResources() {
    stopLoop();
    disconnectObservers();
    unbindCanvasEvents();
    restoreHiddenImg();

    if (activeCadet) {
      try { activeCadet.dispose(); } catch (_) {}
      activeCadet = null;
    }
    if (plinth) {
      try { plinth.dispose(); } catch (_) {}
      plinth = null;
    }
    if (glbRegistry) {
      try { glbRegistry.dispose(); } catch (_) {}
      glbRegistry = null;
    }
    if (matLib) {
      try { matLib.dispose(); } catch (_) {}
      matLib = null;
    }
    if (envRT) {
      try { envRT.dispose(); } catch (_) {}
      envRT = null;
    }
    if (keyLight && typeof keyLight.dispose === 'function') {
      try { keyLight.dispose(); } catch (_) {}
    }
    if (rimLight && typeof rimLight.dispose === 'function') {
      try { rimLight.dispose(); } catch (_) {}
    }
    if (underGlowLight && typeof underGlowLight.dispose === 'function') {
      try { underGlowLight.dispose(); } catch (_) {}
    }
    if (renderer) {
      try { renderer.dispose(); } catch (_) {}
      renderer = null;
    }
    if (hostWrap && hostWrap.parentNode) {
      hostWrap.parentNode.removeChild(hostWrap);
    }
    canvas = null;
    hostWrap = null;
    scene = null;
    camera = null;
    turntableGroup = null;
    charSlotGroup = null;
    keyLight = null;
    rimLight = null;
    underGlowLight = null;
    activeContainer = null;
    activeAppearanceKey = '';
    currentW = 0;
    currentH = 0;
    initialized = false;
  }

  function dispose() {
    disposePoolResources();
    webglFailed = false;
    contextLost = false;
  }

  function stats() {
    return {
      initialized,
      webglFailed,
      contextLost,
      mounted: !!activeContainer && activeContainer.isConnected,
      running: rafId !== 0,
      skin: activeSkinId,
      pose: activePose,
      accent: '#' + accentColor.getHexString(),
      frames: frameCount,
      width: currentW,
      height: currentH,
      glb: glbRegistry ? glbRegistry.stats() : null,
    };
  }

  return {
    mount,
    setSkin,
    setAccent,
    setPose,
    unmount,
    stats,
    dispose,
  };
}

export const SkinStage3D = createSkinStage3D();

if (typeof window !== 'undefined') {
  window.SkinStage3D = SkinStage3D;
  try {
    window.dispatchEvent(new CustomEvent('switchyard:skinstage3d-ready', { detail: SkinStage3D }));
  } catch (_) {}
}
