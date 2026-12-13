/* SWITCHYARD 3D — props-3d.js
 * High-craft dark-industrial miniature PBR 3D prop catalog for Switchyard.
 *
 * Shared contract:
 *  - 1 WorldModel tile = 1.0 world unit, Y-up, floor at y = 0, +X east, +Z south.
 *  - Every prop group sits at ((x + w/2), 0, (y + h/2)) with yaw -(r || 0) * PI / 2.
 *  - Local space covers [-localW/2, +localW/2] x [0, height] x [-localH/2, +localH/2],
 *    front facing +Z (south) at r = 0.
 *  - Accepts (THREE, propDoc, matLib) with built-in dark-industrial PBR fallbacks.
 *  - Every structural mesh sets castShadow = true & receiveShadow = true
 *    (except small emissive screen/LED/reticle planes).
 */
import { mergeGeometries } from '../vendor/three/BufferGeometryUtils.js';

export const PROP_LABELS = {
  desk: 'WORKSTATION · COMPUTER',
  desk2: 'DUAL WORKSTATION · COMPUTER',
  console: 'CONSOLE · COMPUTER',
  consoleL: 'COMMAND CONSOLE · COMPUTER',
  pixelrig: 'PIXEL RIG · COMPUTER',
  bench: 'OPS BENCH · COMPUTER',
  war_intelcab: 'INTEL CABINET · FILES',
  safe: 'ARCHIVE SAFE · FILES',
  vault: 'DATA VAULT · FILES',
  rack: 'ARCHIVE RACK · FILES',
  shelf: 'STORAGE SHELF · FILES',
  gigs_servercart: 'SERVER CART · COMPUTE',
  bridge_relaystack: 'RELAY STACK · MEMORY',
  core: 'MEMORY CORE · MEMORY',
  comms_dish: 'CHAT ARRAY · NETWORK',
  comms_uplink: 'CHAT UPLINK · NETWORK',
  comms_beacon: 'CHAT BEACON · NETWORK',
  workbench: 'WORKBENCH · SHELL',
  studio: 'MEDIA STUDIO · CREATIVE',
  plant: 'STATION FLORA · DECOR',
  tallplant: 'STATION FLORA · DECOR',
  monstera: 'MONSTERA · DECOR',
  bay: 'DOCKING BAY · TEAM',
  intake: 'INBOX CHUTE · WORKFLOW',
  outbox: 'OUTBOX CHUTE · WORKFLOW',
  filter: 'FILTER SCANNER · WORKFLOW',
  splitter: 'FLOW SPLITTER · WORKFLOW',
  merger: 'FLOW MERGER · WORKFLOW',
  joiner: 'BRANCH JOINER · WORKFLOW',
  loop: 'LOOP GATE · WORKFLOW',
  missionboard: 'MISSION BOARD · COMMAND',
  trophycase: 'TROPHY CASE · COMMAND',
  connector_portal: 'CONNECTOR PORTAL · LIVE TOOLS',
  plugin_terminal: 'PLUGIN TERMINAL · TOOLS',
  bigscreen: 'TACTICAL WALL SCREEN',
  holotable: 'HOLOGRAPHIC TABLE',
  bridge_tacticaltable: 'TACTICAL TABLE',
  wartable: 'OPERATIONS WAR TABLE',
  deskterminal: 'DESK TERMINAL',
  arcade: 'ARCADE CABINET · LOUNGE',
  arcade2: 'ARCADE II · LOUNGE',
  coffee: 'ESPRESSO BREWER · DECOR',
  bookshelf: 'ARCHIVE BOOKSHELF',
  tv: 'STATION MONITOR · LOUNGE',
  sidetable: 'SIDE TABLE · SURFACE',
  loungetable: 'LOUNGE TABLE · SURFACE',
  longtable: 'LONG TABLE · SURFACE',
  lowtable: 'LOW TABLE · SURFACE',
  glasstable: 'GLASS TABLE · SURFACE',
  airlock: 'AIRLOCK SEAL · ISOLATION',
  chair: 'OPERATOR CHAIR',
  stool: 'UTILITY STOOL',
  couch: 'TEAM LOUNGE SOFA',
  bunk: 'TEAM BUNK · REST',
  bed: 'TEAM BUNK · REST',
  crate: 'CARGO CRATE · STORAGE',
  boxes: 'SUPPLY BOXES · STORAGE',
  rug: 'STATION RUG · DECOR',
  rug_small: 'SMALL RUG · DECOR',
  rug_large: 'LARGE RUG · DECOR',
  cablerun: 'CABLE CHANNEL · DECOR',
  hazardpad: 'HAZARD PAD · DECOR',
};

const CYAN_HEX = 0x4ecedd;
const AMBER_HEX = 0xf2b354;
const BRASS_HEX = 0xc89646;
const MAGENTA_HEX = 0xd65ca8;
const VIOLET_HEX = 0xa864f5;
const EMERALD_HEX = 0x57bd8b;
const CRIMSON_HEX = 0xe8524a;

export const SURFACE_MOUNT_Y = 0.56;

const FLAT_PROP_TYPES = new Set([
  'rug', 'rug_small', 'rug_large', 'cablerun', 'hazardpad',
  'bridge_deckperimeter', 'industrial_floorvent', 'industrial_cabletray',
]);

/* ---------- Cached Projection-Correction Manifest (Zero 404 Hybrid Fallback) ---------- */

const SPRITE_ROOT = 'assets/industrial/projection-correction/';
let _manifestPromise = null;
const _spriteTexCache = new Map();

function getSpriteManifest() {
  if (_manifestPromise) return _manifestPromise;
  if (typeof window === 'undefined' || typeof fetch !== 'function' || new URLSearchParams(window.location.search).get('textures') !== 'industrial') {
    _manifestPromise = Promise.resolve(null);
    return _manifestPromise;
  }
  _manifestPromise = fetch(SPRITE_ROOT + 'manifest.json')
    .then(r => (r && r.ok ? r.json() : null))
    .catch(() => null);
  return _manifestPromise;
}

function loadHybridSpriteTexture(THREE, imageFile) {
  if (_spriteTexCache.has(imageFile)) return _spriteTexCache.get(imageFile);
  if (typeof Image === 'undefined') return Promise.resolve(null);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const tex = new THREE.Texture(img);
        if ('SRGBColorSpace' in THREE) tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        resolve({ tex, width: img.naturalWidth || img.width || 128, height: img.naturalHeight || img.height || 128 });
      } catch (_) {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = SPRITE_ROOT + imageFile;
  });
  _spriteTexCache.set(imageFile, p);
  return p;
}

/* ---------- Dynamic Canvas Screen Renderer ---------- */

function createDynamicScreen(THREE, mode, opts = {}) {
  const width = opts.width || 256;
  const height = opts.height || 144;
  const hasDoc = typeof document !== 'undefined' && typeof document.createElement === 'function';
  if (!hasDoc) {
    const fallbackMat = new THREE.MeshStandardMaterial({
      color: 0x0b1c22,
      emissive: new THREE.Color(opts.accentHex || CYAN_HEX),
      emissiveIntensity: 0.75,
      roughness: 0.2,
      metalness: 0.1,
    });
    return { material: fallbackMat, texture: null, redraw() {} };
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  if ('SRGBColorSpace' in THREE) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;

  const material = new THREE.MeshStandardMaterial({
    color: 0x0b161b,
    map: texture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: texture,
    emissiveIntensity: opts.baseEmissive ?? 0.9,
    roughness: 0.62,
    metalness: 0.02,
  });

  let lastDrawMs = -1e9;

  function drawScanlines(alpha = 0.14) {
    ctx.fillStyle = `rgba(0, 6, 10, ${alpha})`;
    for (let y = 0; y < height; y += 3) {
      ctx.fillRect(0, y, width, 1);
    }
  }

  function redraw(nowMs, state) {
    const work = !!(state && state.work);
    const heat = Math.max(0, Math.min(1, (state && state.heat) || 0));
    const interval = work ? 85 : 420;
    if (nowMs - lastDrawMs < interval) return;
    lastDrawMs = nowMs;

    const t = nowMs * 0.001;
    ctx.clearRect(0, 0, width, height);

    if (mode === 'workstation') {
      // Deep CRT phosphor background
      ctx.fillStyle = work ? '#061920' : '#051116';
      ctx.fillRect(0, 0, width, height);

      // Subtle phosphor grid
      ctx.strokeStyle = work ? 'rgba(78, 206, 221, 0.14)' : 'rgba(78, 206, 221, 0.09)';
      ctx.lineWidth = 1;
      for (let gx = 16; gx < width; gx += 24) {
        ctx.beginPath(); ctx.moveTo(gx, 18); ctx.lineTo(gx, height - 10); ctx.stroke();
      }
      for (let gy = 26; gy < height - 10; gy += 20) {
        ctx.beginPath(); ctx.moveTo(10, gy); ctx.lineTo(width - 10, gy); ctx.stroke();
      }

      // Header bar
      ctx.fillStyle = work ? 'rgba(78, 206, 221, 0.24)' : 'rgba(78, 206, 221, 0.12)';
      ctx.fillRect(8, 7, width - 16, 13);
      ctx.fillStyle = work ? '#88f4ff' : '#3a8b96';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(work ? 'SWITCHYARD OS // EXEC ACTIVE' : 'SWITCHYARD OS // STANDBY', 13, 17);

      // Amber status pill top right
      ctx.fillStyle = work ? '#f2b354' : '#6c5834';
      ctx.fillRect(width - 36, 10, 22, 7);

      if (work) {
        // Scrolling code / telemetry lines on left
        const scroll = Math.floor(t * 9);
        for (let row = 0; row < 7; row++) {
          const y = 30 + row * 11;
          const seed = (row + scroll) * 37;
          const indent = ((seed % 3) * 8);
          const seg1 = 22 + ((seed * 13) % 58);
          const seg2 = 14 + ((seed * 7) % 36);
          ctx.fillStyle = row === 6 ? '#a8fbff' : (row % 3 === 0 ? '#f2b354' : '#4ecedd');
          ctx.fillRect(14 + indent, y, seg1, 4);
          if (14 + indent + seg1 + 6 + seg2 < width * 0.64) {
            ctx.fillStyle = 'rgba(78, 206, 221, 0.58)';
            ctx.fillRect(14 + indent + seg1 + 6, y, seg2, 4);
          }
        }
        // Blinking active cursor
        if (Math.floor(t * 5) % 2 === 0) {
          ctx.fillStyle = '#c4fdff';
          ctx.fillRect(14, 107, 7, 5);
        }

        // Right-side activity bar spectrum
        const bx0 = Math.floor(width * 0.68);
        ctx.strokeStyle = 'rgba(78, 206, 221, 0.35)';
        ctx.strokeRect(bx0, 26, width - bx0 - 10, 52);
        const bars = 6;
        const bw = Math.floor((width - bx0 - 22) / bars);
        for (let i = 0; i < bars; i++) {
          const hNorm = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(t * (3.4 + i * 0.9) + i * 1.4)) * (0.65 + 0.35 * heat);
          const bh = Math.round(hNorm * 40);
          ctx.fillStyle = hNorm > 0.78 ? '#f2b354' : '#4ecedd';
          ctx.fillRect(bx0 + 5 + i * (bw + 1), 74 - bh, bw - 1, bh);
        }

        // Bottom live waveform trace
        ctx.strokeStyle = '#7bf2ff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let x = 12; x < width - 12; x += 3) {
          const ph = x * 0.09 + t * 8.5;
          const amp = (7 + heat * 6) * Math.sin(x * 0.03 + t * 2.1);
          const wy = height - 20 + Math.sin(ph) * amp * 0.65 + Math.cos(ph * 2.1) * 2.4;
          if (x === 12) ctx.moveTo(x, wy); else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      } else {
        // Standby graticule reticle
        const cx = width * 0.5, cy = height * 0.55;
        ctx.strokeStyle = 'rgba(78, 206, 221, 0.42)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(cx, cy, 28, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 38, cy); ctx.lineTo(cx + 38, cy);
        ctx.moveTo(cx, cy - 34); ctx.lineTo(cx, cy + 34);
        ctx.stroke();

        // Slow standby sweep hand
        const ang = t * 0.6;
        ctx.strokeStyle = 'rgba(126, 240, 255, 0.7)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(ang) * 27, cy + Math.sin(ang) * 27);
        ctx.stroke();

        // Blinking ready prompt
        if (Math.floor(t * 2) % 2 === 0) {
          ctx.fillStyle = '#4ecedd';
          ctx.fillRect(14, height - 18, 8, 5);
        }
      }

      // Inner phosphor vignette frame
      ctx.strokeStyle = work ? 'rgba(110, 232, 245, 0.48)' : 'rgba(78, 206, 221, 0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(4, 4, width - 8, height - 8);
      drawScanlines(0.16);
      material.emissiveIntensity = work ? (1.15 + heat * 0.45) : 0.52;
    } else if (mode === 'subpanel') {
      // Compact side monitor readout
      ctx.fillStyle = work ? '#071820' : '#051015';
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = work ? 'rgba(242, 179, 84, 0.55)' : 'rgba(78, 206, 221, 0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(4, 4, width - 8, height - 8);

      const accent = opts.amber ? '#f2b354' : '#4ecedd';
      for (let i = 0; i < 6; i++) {
        const y = 16 + i * 18;
        const pct = 0.22 + 0.7 * (0.5 + 0.5 * Math.sin(t * (work ? 3.2 : 0.7) + i * 1.3));
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(14, y, width - 28, 8);
        ctx.fillStyle = (i === 1 && work) ? '#f2b354' : accent;
        ctx.fillRect(14, y, (width - 28) * pct, 8);
      }
      drawScanlines(0.18);
      material.emissiveIntensity = work ? 1.05 : 0.48;
    } else if (mode === 'oscilloscope') {
      // Workbench diagnostic oscilloscope
      ctx.fillStyle = '#061717';
      ctx.fillRect(0, 0, width, height);
      ctx.strokeStyle = 'rgba(78, 206, 221, 0.18)';
      ctx.lineWidth = 1;
      for (let x = 20; x < width; x += 24) {
        ctx.beginPath(); ctx.moveTo(x, 8); ctx.lineTo(x, height - 8); ctx.stroke();
      }
      for (let y = 18; y < height; y += 22) {
        ctx.beginPath(); ctx.moveTo(8, y); ctx.lineTo(width - 8, y); ctx.stroke();
      }
      // Primary cyan wave
      ctx.strokeStyle = '#5ee8f5';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      const freq = work ? 0.085 : 0.045;
      const spd = work ? 7.0 : 2.1;
      for (let x = 10; x < width - 10; x += 3) {
        const y = height * 0.46 + Math.sin(x * freq + t * spd) * (work ? 30 : 18) + Math.sin(x * freq * 2.7 - t * 3.1) * 7;
        if (x === 10) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      // Secondary amber harmonic wave
      ctx.strokeStyle = '#f2b354';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let x = 10; x < width - 10; x += 4) {
        const y = height * 0.56 + Math.cos(x * 0.06 - t * (work ? 5.2 : 1.5)) * 14;
        if (x === 10) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(78, 206, 221, 0.45)';
      ctx.lineWidth = 2;
      ctx.strokeRect(4, 4, width - 8, height - 8);
      drawScanlines(0.16);
      material.emissiveIntensity = work ? 1.25 : 0.78;
    } else if (mode === 'radar') {
      // Comms dish / bay polar telemetry radar
      ctx.fillStyle = '#06151c';
      ctx.fillRect(0, 0, width, height);
      const cx = width * 0.42, cy = height * 0.52, r = Math.min(width, height) * 0.36;
      ctx.strokeStyle = 'rgba(78, 206, 221, 0.34)';
      ctx.lineWidth = 1.2;
      for (const frac of [0.35, 0.68, 1.0]) {
        ctx.beginPath(); ctx.arc(cx, cy, r * frac, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
      ctx.stroke();

      const sweep = t * (work ? 2.6 : 1.1);
      ctx.strokeStyle = '#7bf2ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweep) * r, cy + Math.sin(sweep) * r);
      ctx.stroke();

      // Blips
      for (let b = 0; b < 3; b++) {
        const ba = b * 2.1 + 0.5;
        const br = r * (0.38 + b * 0.22);
        ctx.fillStyle = b === 1 ? '#f2b354' : '#7bf2ff';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ba) * br, cy + Math.sin(ba) * br, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Signal strength bars on right
      const sx = width * 0.74;
      for (let i = 0; i < 6; i++) {
        const active = (Math.sin(t * 2.2 + i) * 0.5 + 0.5) > 0.25;
        ctx.fillStyle = active ? (i < 2 ? '#f2b354' : '#4ecedd') : 'rgba(78, 206, 221, 0.16)';
        ctx.fillRect(sx, 22 + i * 16, 36, 9);
      }
      drawScanlines(0.16);
      material.emissiveIntensity = work ? 1.25 : 0.75;
    } else if (mode === 'studio_main') {
      // Creative preview monitor: starscape + vector mountains + CMY/amber calibration bars
      const grad = ctx.createLinearGradient(0, 0, 0, height * 0.68);
      grad.addColorStop(0, '#0a1929');
      grad.addColorStop(0.55, '#192c40');
      grad.addColorStop(1, '#3b2c3d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Stylized orbital sun / planet disc
      ctx.fillStyle = '#f2b354';
      ctx.beginPath();
      ctx.arc(width * 0.64, height * 0.36, 18 + Math.sin(t * 1.4) * 1.2, 0, Math.PI * 2);
      ctx.fill();

      // Vector wireframe mountain horizon
      ctx.fillStyle = '#0c1821';
      ctx.beginPath();
      ctx.moveTo(0, height * 0.72);
      ctx.lineTo(width * 0.24, height * 0.44);
      ctx.lineTo(width * 0.48, height * 0.64);
      ctx.lineTo(width * 0.76, height * 0.40);
      ctx.lineTo(width, height * 0.66);
      ctx.lineTo(width, height);
      ctx.lineTo(0, height);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#4ecedd';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, height * 0.72);
      ctx.lineTo(width * 0.24, height * 0.44);
      ctx.lineTo(width * 0.48, height * 0.64);
      ctx.lineTo(width * 0.76, height * 0.40);
      ctx.lineTo(width, height * 0.66);
      ctx.stroke();

      // Bottom studio timeline + CMY swatches
      ctx.fillStyle = '#081217';
      ctx.fillRect(0, height - 28, width, 28);
      const sw = ['#4ecedd', '#d65ca8', '#f2b354'];
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = sw[i];
        ctx.fillRect(12 + i * 20, height - 19, 14, 10);
      }
      // Scrubber track
      ctx.fillStyle = 'rgba(78, 206, 221, 0.24)';
      ctx.fillRect(82, height - 16, width - 96, 4);
      const scrubX = 82 + ((t * (work ? 44 : 14)) % (width - 102));
      ctx.fillStyle = '#f2b354';
      ctx.fillRect(scrubX, height - 21, 4, 14);

      drawScanlines(0.14);
      material.emissiveIntensity = work ? 1.25 : 0.82;
    } else if (mode === 'studio_wave') {
      // Studio side audio/spectrum waveform monitor
      ctx.fillStyle = '#07141a';
      ctx.fillRect(0, 0, width, height);
      const col = opts.amber ? '#f2b354' : '#4ecedd';
      const cols = 14;
      const bw = Math.floor((width - 28) / cols);
      for (let i = 0; i < cols; i++) {
        const amp = 0.18 + 0.74 * Math.abs(Math.sin(t * (work ? 4.5 : 1.4) + i * 0.65));
        const bh = Math.round(amp * (height - 36));
        ctx.fillStyle = amp > 0.78 ? '#f2b354' : col;
        ctx.fillRect(14 + i * bw, height - 16 - bh, bw - 3, bh);
      }
      ctx.strokeStyle = 'rgba(242, 179, 84, 0.38)';
      ctx.lineWidth = 2;
      ctx.strokeRect(4, 4, width - 8, height - 8);
      drawScanlines(0.16);
      material.emissiveIntensity = work ? 1.18 : 0.72;
    }

    texture.needsUpdate = true;
  }

  // Initial paint so first frame is never blank
  redraw(0, { work: false, heat: 0 });
  return { material, texture, redraw };
}

/* ---------- Material Factory & Resource Tracker ---------- */

function createPropContext(THREE, propDoc, matLib) {
  const ownedGeometries = [];
  const ownedMaterials = [];
  const ownedTextures = [];
  const highlightTargets = [];

  const propId = propDoc.id || '';
  const type = propDoc.t || propDoc.type || 'crate';

  function trackGeo(g) { ownedGeometries.push(g); return g; }
  function trackMat(m, highlightable = false) {
    ownedMaterials.push(m);
    if (highlightable) {
      highlightTargets.push({
        mat: m,
        baseEmissive: m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
        baseIntensity: typeof m.emissiveIntensity === 'number' ? m.emissiveIntensity : 0,
      });
    }
    return m;
  }
  function trackTex(t) { if (t) ownedTextures.push(t); return t; }

  function cloneOrMake(slotMat, fallbackParams, highlightable = false) {
    if (slotMat && typeof slotMat.clone === 'function') {
      const cloned = slotMat.clone();
      return trackMat(cloned, highlightable);
    }
    return trackMat(new THREE.MeshStandardMaterial(fallbackParams), highlightable);
  }

  const ml = matLib || {};
  const mats = {
    chassis: cloneOrMake(ml.hullDark, { color: 0x222831, roughness: 0.58, metalness: 0.62 }, true),
    metal: cloneOrMake(ml.metal, { color: 0x343c48, roughness: 0.46, metalness: 0.72 }, true),
    metalLight: cloneOrMake(ml.metalLight, { color: 0x566272, roughness: 0.36, metalness: 0.78 }, true),
    panelDark: trackMat(new THREE.MeshStandardMaterial({ color: 0x1a1f27, roughness: 0.66, metalness: 0.48 }), true),
    brass: cloneOrMake(ml.brass, { color: BRASS_HEX, roughness: 0.36, metalness: 0.82 }, false),
    hazard: cloneOrMake(ml.hazard, { color: 0xd49a34, roughness: 0.55, metalness: 0.22 }, false),
    upholstery: trackMat(new THREE.MeshStandardMaterial({ color: 0x252c35, roughness: 0.82, metalness: 0.08 }), true),
    rubber: trackMat(new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.9, metalness: 0.05 }), false),
    glass: cloneOrMake(ml.glass, {
      color: 0x7fdce8, roughness: 0.08, metalness: 0.15, transparent: true, opacity: 0.24,
    }, false),
    soil: trackMat(new THREE.MeshStandardMaterial({ color: 0x241d17, roughness: 0.95, metalness: 0.02 }), false),
    foliage: cloneOrMake(ml.foliage, {
      color: 0x295640, roughness: 0.74, metalness: 0.04, side: THREE.DoubleSide,
    }, true),
    foliageLight: trackMat(new THREE.MeshStandardMaterial({
      color: 0x356e51, roughness: 0.72, metalness: 0.04, side: THREE.DoubleSide,
    }), true),
    cyanLed: trackMat(new THREE.MeshStandardMaterial({
      color: CYAN_HEX, emissive: CYAN_HEX, emissiveIntensity: 1.5, roughness: 0.2, metalness: 0.1,
    }), false),
    amberLed: trackMat(new THREE.MeshStandardMaterial({
      color: AMBER_HEX, emissive: AMBER_HEX, emissiveIntensity: 1.4, roughness: 0.2, metalness: 0.1,
    }), false),
    magentaLed: trackMat(new THREE.MeshStandardMaterial({
      color: MAGENTA_HEX, emissive: MAGENTA_HEX, emissiveIntensity: 1.2, roughness: 0.2, metalness: 0.1,
    }), false),
    lampWarm: cloneOrMake(ml.lampWarm, {
      color: 0xffe4b0, emissive: AMBER_HEX, emissiveIntensity: 1.9, roughness: 0.18, metalness: 0.05,
    }, false),
    lampCyan: cloneOrMake(ml.lampCyan, {
      color: 0xc2f8ff, emissive: CYAN_HEX, emissiveIntensity: 1.7, roughness: 0.18, metalness: 0.05,
    }, false),
  };

  // Ensure foliage is double-sided even if cloned from matLib
  mats.foliage.side = THREE.DoubleSide;

  function addMesh(parent, geo, mat, opts = {}) {
    trackGeo(geo);
    const mesh = new THREE.Mesh(geo, mat);
    if (opts.pos) mesh.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
    if (opts.rot) mesh.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
    if (opts.scale) mesh.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
    const isEmissive = !!opts.emissive;
    mesh.castShadow = opts.castShadow !== undefined ? opts.castShadow : !isEmissive;
    mesh.receiveShadow = opts.receiveShadow !== undefined ? opts.receiveShadow : !isEmissive;
    mesh.userData = { propId, propType: type, isProp: true };
    if (opts.name) mesh.name = opts.name;
    parent.add(mesh);
    return mesh;
  }

  function addBox(parent, w, h, d, mat, pos, rot, opts = {}) {
    return addMesh(parent, new THREE.BoxGeometry(w, h, d), mat, { pos, rot, ...opts });
  }

  function addCyl(parent, rt, rb, h, segs, mat, pos, rot, opts = {}) {
    return addMesh(parent, new THREE.CylinderGeometry(rt, rb, h, segs), mat, { pos, rot, ...opts });
  }

  function makeLedMat(hex, intensity = 1.2) {
    return trackMat(new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: intensity,
      roughness: 0.22,
      metalness: 0.1,
    }), false);
  }

  function addScreen(mode, opts) {
    const scr = createDynamicScreen(THREE, mode, opts);
    trackMat(scr.material, false);
    trackTex(scr.texture);
    return scr;
  }

  return {
    THREE, propId, type, mats, addMesh, addBox, addCyl,
    trackGeo, trackMat, trackTex, makeLedMat, addScreen,
    highlightTargets,
    dispose() {
      for (const g of ownedGeometries) { try { g.dispose(); } catch (_) {} }
      for (const m of ownedMaterials) { try { m.dispose(); } catch (_) {} }
      for (const t of ownedTextures) { try { t.dispose(); } catch (_) {} }
      ownedGeometries.length = 0;
      ownedMaterials.length = 0;
      ownedTextures.length = 0;
    },
  };
}

/* ---------- Shared Sub-Assemblies ---------- */

/**
 * Dark-steel 5-star swivel operator chair.
 * Front faces +Z in its own local space. Seat cushion top at y = 0.32.
 * Reclined lumbar mid-back clears the Cadet's life-support backpack with zero clipping.
 */
function buildSwivelChair(ctx, parent, pos = [0, 0, 0], yaw = 0) {
  const { THREE, mats, addBox, addCyl, addMesh } = ctx;
  const chairGroup = new THREE.Group();
  chairGroup.userData.dynamic = true;
  chairGroup.position.set(pos[0], pos[1], pos[2]);
  chairGroup.rotation.y = yaw;
  parent.add(chairGroup);

  // 5-star caster spider base (resting cleanly at y = 0.00)
  const baseHub = addCyl(chairGroup, 0.045, 0.055, 0.06, 10, mats.chassis, [0, 0.075, 0]);
  void baseHub;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 5;
    const armLen = 0.23;
    const cx = Math.sin(a) * (armLen * 0.5);
    const cz = Math.cos(a) * (armLen * 0.5);
    addBox(chairGroup, 0.032, 0.024, armLen, mats.chassis, [cx, 0.055, cz], [0, a, 0]);
    // Caster yoke & wheel at tip touching y = 0
    const tipX = Math.sin(a) * (armLen - 0.015);
    const tipZ = Math.cos(a) * (armLen - 0.015);
    addCyl(chairGroup, 0.014, 0.014, 0.026, 8, mats.metalLight, [tipX, 0.036, tipZ]);
    addCyl(chairGroup, 0.020, 0.020, 0.024, 10, mats.chassis, [tipX, 0.020, tipZ], [0, a, Math.PI / 2]);
  }

  // Pneumatic center lift cylinder
  addCyl(chairGroup, 0.028, 0.032, 0.14, 10, mats.chassis, [0, 0.14, 0]);
  addCyl(chairGroup, 0.020, 0.020, 0.08, 10, mats.metalLight, [0, 0.23, 0]);

  // Swiveling upper assembly
  const upper = new THREE.Group();
  upper.userData.dynamic = true;
  upper.position.set(0, 0.27, 0);
  chairGroup.add(upper);

  // Under-seat mechanical tilt box + adjustment lever
  addBox(upper, 0.22, 0.035, 0.22, mats.chassis, [0, 0, 0]);
  addCyl(upper, 0.007, 0.007, 0.11, 6, mats.brass, [0.13, -0.005, 0.02], [0, 0, Math.PI / 2]);

  // Sculpted seat pan + dark ribbed cushion (top strictly at y = 0.27 + 0.05 = 0.32)
  addBox(upper, 0.42, 0.026, 0.36, mats.metal, [0, 0.022, 0.01]);
  addBox(upper, 0.40, 0.030, 0.34, mats.upholstery, [0, 0.038, 0.01]);
  // Front waterfall cushion bolster
  addCyl(upper, 0.016, 0.016, 0.39, 8, mats.upholstery, [0, 0.036, 0.175], [0, 0, Math.PI / 2]);

  // Side armrests (x = ±0.235 — wide enough for Cadet torso/arms!)
  for (const s of [-1, 1]) {
    addBox(upper, 0.026, 0.15, 0.036, mats.metal, [s * 0.232, 0.095, -0.02]);
    addBox(upper, 0.044, 0.024, 0.22, mats.upholstery, [s * 0.232, 0.175, 0.01]);
    addBox(upper, 0.012, 0.012, 0.18, mats.brass, [s * 0.252, 0.168, 0.01]);
  }

  // Curved steel spine bracket + reclined ergonomic lumbar backrest
  // Positioned behind z = -0.18 (reclined back) so Cadet backpack has clear room
  addBox(upper, 0.068, 0.028, 0.12, mats.metal, [0, 0.018, -0.17]);
  addBox(upper, 0.062, 0.26, 0.028, mats.metal, [0, 0.14, -0.225], [-0.18, 0, 0]);
  // Lumbar backrest shell + ribbed cushion pads (top at y ≈ 0.66 world)
  const backGroup = new THREE.Group();
  backGroup.position.set(0, 0.23, -0.215);
  backGroup.rotation.x = -0.18;
  upper.add(backGroup);
  addBox(backGroup, 0.38, 0.28, 0.036, mats.chassis, [0, 0, -0.014]);
  // 3 horizontal dark upholstery cushion ribs
  for (let r = 0; r < 3; r++) {
    addBox(backGroup, 0.34, 0.072, 0.034, mats.upholstery, [0, -0.08 + r * 0.082, 0.008]);
  }
  // Subtle metallic top trim bar
  addBox(backGroup, 0.36, 0.018, 0.022, mats.metalLight, [0, 0.145, -0.006]);
  void addMesh;

  batchStaticPropMeshes(THREE, upper, ctx);
  batchStaticPropMeshes(THREE, chairGroup, ctx);

  return { chairGroup, upper };
}

/**
 * Miniature Switchyard industrial ribbed cargo crate (inspired by approved crate.png).
 */
function buildIndustrialCrate(ctx, parent, w, h, d, pos = [0, 0, 0]) {
  const { THREE, mats, addBox } = ctx;
  const g = new THREE.Group();
  g.position.set(pos[0], pos[1], pos[2]);
  parent.add(g);

  // Feet rails
  addBox(g, w * 0.94, 0.03, d * 0.22, mats.panelDark, [0, 0.015, -d * 0.34]);
  addBox(g, w * 0.94, 0.03, d * 0.22, mats.panelDark, [0, 0.015, d * 0.34]);

  // Main cool-steel body
  addBox(g, w * 0.92, h * 0.78, d * 0.90, mats.metal, [0, 0.03 + h * 0.39, 0]);

  // Horizontal armor ribs along front/back/sides
  for (let i = 0; i < 3; i++) {
    const ry = 0.03 + h * (0.18 + i * 0.24);
    addBox(g, w * 0.96, h * 0.065, d * 0.94, mats.metalLight, [0, ry, 0]);
  }

  // Vertical reinforcing straps + brass latch clasps
  for (const sx of [-w * 0.30, w * 0.30]) {
    addBox(g, w * 0.09, h * 0.84, d * 0.96, mats.chassis, [sx, 0.03 + h * 0.42, 0]);
    addBox(g, w * 0.06, h * 0.14, 0.022, mats.brass, [sx, 0.03 + h * 0.64, d * 0.48]);
  }

  // Beveled stepped lid
  addBox(g, w * 0.96, h * 0.12, d * 0.94, mats.metalLight, [0, 0.03 + h * 0.84, 0]);
  addBox(g, w * 0.80, h * 0.05, d * 0.76, mats.chassis, [0, 0.03 + h * 0.925, 0]);
  return g;
}

/**
 * Subtle diegetic hover/selection corner-bracket floor reticle.
 */
function buildHighlightReticle(ctx, parent, w, h) {
  const { THREE, addBox, makeLedMat } = ctx;
  const reticle = new THREE.Group();
  reticle.userData.dynamic = true;
  reticle.position.y = 0.012;
  reticle.visible = false;
  parent.add(reticle);

  const mat = makeLedMat(CYAN_HEX, 1.85);
  mat.transparent = true;
  mat.opacity = 0.88;

  const hw = w * 0.5 + 0.06;
  const hh = h * 0.5 + 0.06;
  const len = Math.min(0.32, Math.min(w, h) * 0.32);
  const thick = 0.030;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(reticle, len, 0.008, thick, mat, [sx * (hw - len * 0.5), 0, sz * hh], null, { emissive: true });
      addBox(reticle, thick, 0.008, len, mat, [sx * hw, 0, sz * (hh - len * 0.5)], null, { emissive: true });
    }
  }
  batchStaticPropMeshes(THREE, reticle, ctx);
  return { reticle, mat };
}

/* ---------- Hero Prop Builders ---------- */

/** 1. WORKSTATION DESK (2x1) — Hero centerpiece with hooded multi-panel CRT + paired swivel chair */
function buildDesk(ctx, localW, localH) {
  const { THREE, mats, addBox, addCyl, makeLedMat, addScreen } = ctx;
  const root = new THREE.Group();
  const sx = localW / 2;

  // Heavy floor anchor skids
  addBox(root, 0.42 * sx, 0.032, 0.84, mats.panelDark, [-0.68 * sx, 0.016, 0]);
  addBox(root, 0.42 * sx, 0.032, 0.84, mats.panelDark, [0.68 * sx, 0.016, 0]);
  // Rear cable duct & modesty bulkhead (keeps center leg bay open & realistic)
  addBox(root, 1.12 * sx, 0.40, 0.045, mats.chassis, [0, 0.25, -0.37]);
  addCyl(root, 0.018, 0.018, 1.06 * sx, 8, mats.metalLight, [0, 0.14, -0.34], [0, 0, Math.PI / 2]);
  addCyl(root, 0.014, 0.014, 1.06 * sx, 8, mats.brass, [0, 0.20, -0.34], [0, 0, Math.PI / 2]);

  // Left utility drawer pedestal (x = -0.68)
  addBox(root, 0.42 * sx, 0.47, 0.78, mats.chassis, [-0.68 * sx, 0.265, 0]);
  addBox(root, 0.44 * sx, 0.03, 0.80, mats.metal, [-0.68 * sx, 0.495, 0]);
  for (let d = 0; d < 3; d++) {
    const dy = 0.12 + d * 0.135;
    addBox(root, 0.34 * sx, 0.105, 0.026, mats.metal, [-0.68 * sx, dy, 0.39]);
    addBox(root, 0.14 * sx, 0.016, 0.022, mats.brass, [-0.68 * sx, dy + 0.015, 0.41]);
  }

  // Right side compute tower integrated into pedestal (x = +0.68)
  addBox(root, 0.42 * sx, 0.47, 0.78, mats.chassis, [0.68 * sx, 0.265, 0]);
  addBox(root, 0.35 * sx, 0.40, 0.025, mats.panelDark, [0.68 * sx, 0.265, 0.39]);
  // Cooling intake vent slats on compute tower front
  for (let v = 0; v < 5; v++) {
    addBox(root, 0.28 * sx, 0.016, 0.018, mats.metalLight, [0.68 * sx, 0.12 + v * 0.034, 0.405]);
  }
  // Optical / drive bay bezel + brass eject detail
  addBox(root, 0.29 * sx, 0.048, 0.020, mats.metal, [0.68 * sx, 0.34, 0.402]);
  addBox(root, 0.22 * sx, 0.010, 0.014, mats.panelDark, [0.68 * sx, 0.34, 0.412]);
  // Tower & console amber + cyan diagnostic LEDs (2 batched pulse banks!)
  const towerAmberMat = makeLedMat(AMBER_HEX, 1.3);
  const towerCyanMat = makeLedMat(CYAN_HEX, 1.3);
  const towerLeds = [towerAmberMat, towerCyanMat];
  addBox(root, 0.038, 0.018, 0.012, towerAmberMat, [0.58 * sx, 0.415, 0.408], null, { emissive: true });
  addBox(root, 0.038, 0.018, 0.012, towerAmberMat, [0.58 * sx + 0.075, 0.415, 0.408], null, { emissive: true });
  addBox(root, 0.038, 0.018, 0.012, towerCyanMat, [0.58 * sx + 0.150, 0.415, 0.408], null, { emissive: true });
  // External brass cooling ribs on right flank
  for (let f = 0; f < 4; f++) {
    addBox(root, 0.022, 0.32, 0.028, mats.metalLight, [0.90 * sx, 0.26, -0.22 + f * 0.14]);
  }

  // Sculpted beveled desk tabletop (y = 0.50..0.56)
  addBox(root, 1.88 * sx, 0.048, 0.86, mats.metal, [0, 0.528, 0]);
  addBox(root, 1.80 * sx, 0.016, 0.80, mats.chassis, [0, 0.556, -0.01]);
  // Chamfered side bumper rails with muted brass edge inlays
  for (const side of [-1, 1]) {
    addBox(root, 0.055, 0.068, 0.88, mats.metalLight, [side * 0.93 * sx, 0.535, 0]);
    addBox(root, 0.020, 0.020, 0.84, mats.brass, [side * 0.955 * sx, 0.542, 0]);
  }
  // Front beveled edge strip
  addBox(root, 1.84 * sx, 0.022, 0.030, mats.metalLight, [0, 0.538, 0.435]);

  // --- Hooded Multi-Panel CRT / Console Monitor ---
  const monStand = new THREE.Group();
  monStand.position.set(0, 0.56, -0.22);
  root.add(monStand);

  // Heavy articulated base + twin struts
  addBox(monStand, 0.42, 0.032, 0.24, mats.chassis, [0, 0.016, 0.02]);
  addCyl(monStand, 0.026, 0.032, 0.12, 8, mats.metalLight, [-0.10, 0.075, -0.02]);
  addCyl(monStand, 0.026, 0.032, 0.12, 8, mats.metalLight, [0.10, 0.075, -0.02]);

  // Center CRT armored housing (angled gently back to face operator)
  const crtGroup = new THREE.Group();
  crtGroup.position.set(0, 0.29, 0.01);
  crtGroup.rotation.x = -0.14;
  monStand.add(crtGroup);

  // Main rear bustle & armored outer bezel
  addBox(crtGroup, 0.92, 0.40, 0.18, mats.chassis, [0, 0, -0.07]);
  addBox(crtGroup, 0.72, 0.30, 0.14, mats.panelDark, [0, 0.01, -0.19]); // CRT rear tube bustle
  // Top overhanging glare hood & angled cheek shields
  addBox(crtGroup, 0.96, 0.036, 0.24, mats.metalLight, [0, 0.195, -0.01]);
  addBox(crtGroup, 0.044, 0.39, 0.22, mats.metal, [-0.46, 0, -0.02]);
  addBox(crtGroup, 0.044, 0.39, 0.22, mats.metal, [0.46, 0, -0.02]);
  // Lower chin bar + brass corner rivets
  addBox(crtGroup, 0.96, 0.052, 0.20, mats.metal, [0, -0.185, -0.02]);
  for (const rx of [-0.44, 0.44]) {
    addCyl(crtGroup, 0.014, 0.014, 0.02, 8, mats.brass, [rx, 0.16, 0.088], [Math.PI / 2, 0, 0]);
    addCyl(crtGroup, 0.014, 0.014, 0.02, 8, mats.brass, [rx, -0.16, 0.082], [Math.PI / 2, 0, 0]);
  }
  // Recessed dark screen bezel well
  addBox(crtGroup, 0.85, 0.31, 0.02, mats.panelDark, [0, 0.012, 0.018]);

  // Live animated cyan phosphor main display (etched anti-glare CRT finish, zero specular hotspot)
  const mainScreen = addScreen('workstation', { width: 256, height: 128 });
  ctx.addMesh(crtGroup, new THREE.PlaneGeometry(0.81, 0.285), mainScreen.material, {
    pos: [0, 0.012, 0.032], emissive: true,
  });

  // Lower monitor chin LED indicators (share batched desk LED banks)
  addBox(crtGroup, 0.045, 0.014, 0.014, towerCyanMat, [0.34, -0.185, 0.084], null, { emissive: true });
  addBox(crtGroup, 0.032, 0.014, 0.014, towerAmberMat, [0.28, -0.185, 0.084], null, { emissive: true });

  // Flanking angled side telemetry displays (left & right wings)
  const leftSub = addScreen('subpanel', { width: 128, height: 128, amber: false });
  const rightSub = addScreen('subpanel', { width: 128, height: 128, amber: true });
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.65 * sx, 0.24, 0.06);
    wing.rotation.set(-0.14, -side * 0.34, 0);
    monStand.add(wing);
    addBox(wing, 0.34, 0.30, 0.10, mats.chassis, [0, 0, -0.04]);
    addBox(wing, 0.36, 0.028, 0.14, mats.metalLight, [0, 0.145, -0.01]);
    addBox(wing, 0.36, 0.028, 0.12, mats.metal, [0, -0.145, -0.02]);
    ctx.addMesh(wing, new THREE.PlaneGeometry(0.28, 0.23), side < 0 ? leftSub.material : rightSub.material, {
      pos: [0, 0, 0.015], emissive: true,
    });
  }

  // --- Tactile Keyboard Deck + Mouse Pad + Station Mug ---
  const kbGroup = new THREE.Group();
  kbGroup.position.set(0, 0.585, 0.26);
  kbGroup.rotation.x = 0.14;
  root.add(kbGroup);
  addBox(kbGroup, 0.64, 0.028, 0.21, mats.chassis, [0, 0, 0]);
  addBox(kbGroup, 0.60, 0.012, 0.17, mats.panelDark, [0, 0.014, 0]);
  // Subtle backlit phosphor under-glow strip
  const kbGlowMat = makeLedMat(CYAN_HEX, 0.9);
  addBox(kbGroup, 0.58, 0.008, 0.155, kbGlowMat, [0, 0.017, 0], null, { emissive: true });
  // Sculpted keycap rows
  for (let row = 0; row < 4; row++) {
    const kz = -0.056 + row * 0.037;
    addBox(kbGroup, 0.54, 0.012, 0.024, mats.metalLight, [0, 0.024, kz]);
  }
  // Spacebar accent
  addBox(kbGroup, 0.24, 0.014, 0.024, mats.brass, [-0.02, 0.025, 0.068]);

  // Right mouse pad + sculpted mouse
  addBox(root, 0.24, 0.008, 0.22, mats.panelDark, [0.46 * sx, 0.568, 0.22]);
  addBox(root, 0.062, 0.024, 0.095, mats.metalLight, [0.46 * sx, 0.582, 0.22]);
  addBox(root, 0.014, 0.008, 0.022, towerCyanMat, [0.46 * sx, 0.594, 0.195], null, { emissive: true });

  // Left data-slate & small gunmetal station mug with brass rim
  addBox(root, 0.22, 0.016, 0.16, mats.chassis, [-0.56 * sx, 0.572, 0.22], [0, 0.18, 0]);
  addBox(root, 0.16, 0.006, 0.10, towerAmberMat, [-0.56 * sx, 0.582, 0.22], [0, 0.18, 0], { emissive: true });
  addCyl(root, 0.034, 0.030, 0.068, 10, mats.metalLight, [-0.76 * sx, 0.598, 0.14]);
  addCyl(root, 0.036, 0.036, 0.010, 10, mats.brass, [-0.76 * sx, 0.630, 0.14]);

  // --- Paired Dark-Steel Swivel Operator Chair at front seat anchor ---
  // Chair faces -Z (toward the desk monitor/keyboard); tucks neatly to z = +0.68 when occupied
  const chair = buildSwivelChair(ctx, root, [0, 0, 0.74], Math.PI);
  let chairTargetZ = 0.74;

  return {
    root,
    lightAnchor: { x: 0, y: 0.88, z: 0.36, color: CYAN_HEX, intensity: 1.65, distance: 3.4 },
    seatAnchor: { x: 0, y: 0, z: 0.68, facingYaw: Math.PI, seatHeight: 0.32 },
    update(dt, now, state) {
      const work = !!(state && state.work);
      const heat = Math.max(0, Math.min(1, (state && state.heat) || 0));
      const occupied = !!(state && state.occupied);

      mainScreen.redraw(now, state);
      leftSub.redraw(now, state);
      rightSub.redraw(now, state);

      // Keyboard backlight & monitor LED boost when active
      kbGlowMat.emissiveIntensity = work ? (1.15 + heat * 0.55 + Math.sin(now * 0.012) * 0.12) : 0.35;

      // Tower & bezel drive activity LEDs
      for (let i = 0; i < towerLeds.length; i++) {
        const pulse = Math.sin(now * (work ? 0.011 : 0.003) + i * 2.1);
        towerLeds[i].emissiveIntensity = work ? (0.85 + Math.max(0, pulse) * 1.35) : (0.45 + Math.max(0, pulse) * 0.45);
      }

      // Chair tucks cleanly up to keyboard when occupied and pulls gently back when vacant
      chairTargetZ = occupied ? 0.68 : 0.75;
      const lerpK = Math.min(1, (dt || 0.016) * 8.0);
      chair.chairGroup.position.z += (chairTargetZ - chair.chairGroup.position.z) * lerpK;
      const targetSwivel = occupied ? 0 : Math.sin(now * 0.0004) * 0.05;
      chair.upper.rotation.y += (targetSwivel - chair.upper.rotation.y) * lerpK;
    },
  };
}

/** 2. INTEL CABINET (1x2) — Tall armored archive vault (~1.48u) with drawers, status strips & cable bundle */
function buildIntelCab(ctx) {
  const { THREE, mats, addBox, addCyl, makeLedMat, addScreen } = ctx;
  const root = new THREE.Group();

  // Heavy bolted deck plinth spanning the 1x2 footprint
  addBox(root, 0.88, 0.06, 1.78, mats.panelDark, [0, 0.03, -0.04]);
  for (const sx of [-0.42, 0.42]) {
    for (const sz of [-0.84, 0.76]) {
      addCyl(root, 0.028, 0.032, 0.04, 6, mats.brass, [sx, 0.04, sz]);
    }
  }

  // --- Front Armored Archive Drawer Vault (z: -0.24..+0.80, h = 1.46u) ---
  addBox(root, 0.82, 1.38, 1.02, mats.chassis, [0, 0.75, 0.28]);
  // Corner vertical armor pilasters with chamfer step
  for (const sx of [-0.39, 0.39]) {
    addBox(root, 0.075, 1.40, 0.08, mats.metalLight, [sx, 0.76, 0.76]);
    addBox(root, 0.075, 1.40, 0.08, mats.metal, [sx, 0.76, -0.20]);
  }
  // 4 stacked heavy recessed steel file drawers on +Z face (2 alternating LED banks)
  const drawerCyanMat = makeLedMat(CYAN_HEX, 1.25);
  const drawerAmberMat = makeLedMat(AMBER_HEX, 1.25);
  const drawerLeds = [drawerCyanMat, drawerAmberMat];
  for (let i = 0; i < 4; i++) {
    const dy = 0.22 + i * 0.28;
    // Recessed drawer well
    addBox(root, 0.68, 0.24, 0.03, mats.panelDark, [0, dy, 0.785]);
    // Steel drawer face plate
    addBox(root, 0.64, 0.21, 0.038, mats.metal, [0, dy, 0.805]);
    // Brushed brass pull handle & side brackets
    addBox(root, 0.28, 0.022, 0.030, mats.brass, [0, dy + 0.045, 0.835]);
    // Recessed index label plate
    addBox(root, 0.16, 0.042, 0.012, mats.metalLight, [0, dy - 0.035, 0.828]);
    // Per-drawer security status LED (batched per bank)
    addBox(root, 0.032, 0.016, 0.012, i % 2 === 0 ? drawerCyanMat : drawerAmberMat, [0.24, dy + 0.045, 0.828], null, { emissive: true });
  }

  // Top slanted security diagnostic header & live mini status screen
  addBox(root, 0.84, 0.16, 0.98, mats.metal, [0, 1.38, 0.26]);
  const topScr = addScreen('subpanel', { width: 128, height: 64, amber: false });
  ctx.addMesh(root, new THREE.PlaneGeometry(0.54, 0.085), topScr.material, {
    pos: [0, 1.375, 0.765], rot: [-0.22, 0, 0], emissive: true,
  });

  // East & West side armored ribs + vertical glowing cyan/amber status strips (looks awesome from 3/4 view!)
  const sideStripMat = makeLedMat(CYAN_HEX, 1.35);
  for (const side of [-1, 1]) {
    for (let r = 0; r < 3; r++) {
      addBox(root, 0.032, 1.18, 0.048, mats.metalLight, [side * 0.42, 0.72, 0.02 + r * 0.26]);
    }
    addBox(root, 0.018, 0.92, 0.026, sideStripMat, [side * 0.425, 0.74, 0.62], null, { emissive: true });
  }

  // --- Rear Armored Cooling Tower & Cable Bundle (z: -0.88..-0.24) ---
  addBox(root, 0.76, 1.22, 0.64, mats.panelDark, [0, 0.67, -0.56]);
  // Stacked horizontal cooling heatsink fins
  for (let f = 0; f < 7; f++) {
    addBox(root, 0.82, 0.032, 0.60, mats.metal, [0, 0.22 + f * 0.15, -0.56]);
  }
  // Armored top cooling manifold with dual brass cylindrical pressure drums & fan grilles
  addBox(root, 0.78, 0.14, 0.76, mats.metalLight, [0, 1.48, 0.16]);
  addCyl(root, 0.12, 0.12, 0.56, 12, mats.chassis, [-0.18, 1.36, -0.56], [Math.PI / 2, 0, 0]);
  addCyl(root, 0.12, 0.12, 0.56, 12, mats.chassis, [0.18, 1.36, -0.56], [Math.PI / 2, 0, 0]);
  addCyl(root, 0.128, 0.128, 0.05, 12, mats.brass, [-0.18, 1.36, -0.32], [Math.PI / 2, 0, 0]);
  addCyl(root, 0.128, 0.128, 0.05, 12, mats.brass, [0.18, 1.36, -0.32], [Math.PI / 2, 0, 0]);

  // Heavy side cable bundle (3 curved conduits along east flank into floor junction)
  for (let c = 0; c < 3; c++) {
    const cx = 0.43 + c * 0.022;
    const cz = -0.36 - c * 0.06;
    addCyl(root, 0.016, 0.016, 1.10, 8, c === 1 ? mats.brass : mats.rubber, [cx, 0.60, cz]);
  }
  // Cable clamp brackets
  for (const cy of [0.35, 0.85]) {
    addBox(root, 0.09, 0.04, 0.22, mats.brass, [0.44, cy, -0.42]);
  }

  return {
    root,
    lightAnchor: { x: 0, y: 1.34, z: 0.86, color: CYAN_HEX, intensity: 0.85, distance: 2.2 },
    update(dt, now, state) {
      const work = !!(state && state.work);
      topScr.redraw(now, state);
      const speed = work ? 0.008 : 0.0024;
      for (let i = 0; i < drawerLeds.length; i++) {
        const wave = 0.5 + 0.5 * Math.sin(now * speed - i * 1.1);
        drawerLeds[i].emissiveIntensity = (work ? 0.9 : 0.5) + wave * (work ? 1.35 : 0.65);
      }
      sideStripMat.emissiveIntensity = 0.85 + 0.45 * Math.sin(now * 0.002) + (work ? 0.5 : 0);
    },
  };
}

/** 3. SERVER CART (1x1) — Rolling compute rack on 4 casters, 4 server blades, blinking LEDs */
function buildServerCart(ctx) {
  const { THREE, mats, addBox, addCyl, makeLedMat } = ctx;
  const root = new THREE.Group();

  // 4 industrial swivel casters touching y = 0.00
  for (const sx of [-0.30, 0.30]) {
    for (const sz of [-0.28, 0.28]) {
      addBox(root, 0.06, 0.018, 0.06, mats.metalLight, [sx, 0.068, sz]);
      addCyl(root, 0.012, 0.012, 0.032, 6, mats.brass, [sx, 0.050, sz]);
      addCyl(root, 0.030, 0.030, 0.032, 10, mats.panelDark, [sx, 0.030, sz], [0, 0, Math.PI / 2]);
    }
  }

  // Heavy lower chassis deck + corner rubber bumpers
  addBox(root, 0.76, 0.055, 0.72, mats.chassis, [0, 0.105, 0]);
  addBox(root, 0.78, 0.026, 0.032, mats.hazard, [0, 0.105, 0.36]);

  // 4 vertical steel tubular rack posts
  for (const sx of [-0.34, 0.34]) {
    for (const sz of [-0.31, 0.31]) {
      addBox(root, 0.044, 0.80, 0.044, mats.metalLight, [sx, 0.52, sz]);
    }
  }

  // Side armored perforated shroud panels
  addBox(root, 0.024, 0.72, 0.60, mats.chassis, [-0.355, 0.50, 0]);
  addBox(root, 0.024, 0.72, 0.60, mats.chassis, [0.355, 0.50, 0]);
  addBox(root, 0.68, 0.72, 0.028, mats.panelDark, [0, 0.50, -0.32]);

  // 4 stacked hot-swap server blades with slotted front vent grilles + 4 asynchronous blinking LED banks (16 LEDs -> 4 draw calls!)
  const ledBanks = [
    { mat: makeLedMat(CYAN_HEX, 1.3), phase: 0.4, rate: 0.0062 },
    { mat: makeLedMat(CYAN_HEX, 1.3), phase: 2.1, rate: 0.0085 },
    { mat: makeLedMat(AMBER_HEX, 1.3), phase: 3.7, rate: 0.0074 },
    { mat: makeLedMat(CYAN_HEX, 1.3), phase: 5.0, rate: 0.0098 },
  ];
  const leds = ledBanks;
  for (let b = 0; b < 4; b++) {
    const by = 0.22 + b * 0.175;
    // Blade body
    addBox(root, 0.64, 0.145, 0.58, mats.metal, [0, by, 0.02]);
    // Recessed dark front bezel
    addBox(root, 0.60, 0.125, 0.024, mats.panelDark, [0, by, 0.31]);
    // Slotted horizontal front vent grille
    for (let s = 0; s < 3; s++) {
      addBox(root, 0.32, 0.015, 0.014, mats.metalLight, [-0.08, by - 0.032 + s * 0.032, 0.325]);
    }
    // Left brass hot-swap cam latch
    addBox(root, 0.028, 0.095, 0.026, mats.brass, [-0.275, by, 0.328]);
    // 4 activity LEDs per blade distributed across the 4 asynchronous pulse banks
    for (let k = 0; k < 4; k++) {
      const bankIdx = (k === 3 || (b === 1 && k === 1)) ? 2 : ((b + k) % 3 === 0 ? 0 : ((b + k) % 2 === 0 ? 1 : 3));
      addBox(root, 0.024, 0.016, 0.012, ledBanks[bankIdx].mat, [0.13 + k * 0.044, by + 0.016, 0.326], null, { emissive: true });
    }
  }

  // Bolted top utility tray + small angled diagnostic readout
  addBox(root, 0.76, 0.042, 0.72, mats.metal, [0, 0.90, 0]);
  addBox(root, 0.68, 0.016, 0.64, mats.panelDark, [0, 0.925, 0]);
  // Mini slanted diagnostic console on top tray (shares bank 0 cyan LED)
  addBox(root, 0.28, 0.08, 0.16, mats.chassis, [0.14, 0.96, -0.08], [0.22, 0, 0]);
  addBox(root, 0.22, 0.048, 0.010, ledBanks[0].mat, [0.14, 0.972, -0.002], [-0.45, 0, 0], { emissive: true });

  // Ergonomic rear angled push handle
  for (const sx of [-0.30, 0.30]) {
    addCyl(root, 0.016, 0.016, 0.20, 8, mats.metalLight, [sx, 0.98, -0.37], [-0.55, 0, 0]);
  }
  addCyl(root, 0.018, 0.018, 0.66, 10, mats.brass, [0, 1.055, -0.425], [0, 0, Math.PI / 2]);

  return {
    root,
    lightAnchor: { x: 0, y: 0.56, z: 0.42, color: CYAN_HEX, intensity: 0.78, distance: 2.0 },
    update(dt, now, state) {
      const work = !!(state && state.work);
      const speedMul = work ? 2.4 : 1.0;
      for (const l of leds) {
        const v = Math.sin(now * l.rate * speedMul + l.phase) * Math.cos(now * l.rate * 0.43 + l.phase);
        l.mat.emissiveIntensity = v > 0.12 ? (work ? 2.1 : 1.35) : 0.32;
      }
    },
  };
}

/** 4. CHAT DISH (2x2) — Octagonal pedestal, diagnostic screen, gimbal yoke & sweeping concave parabolic dish */
function buildCommsDish(ctx) {
  const { THREE, mats, addBox, addCyl, addMesh, makeLedMat, addScreen } = ctx;
  const root = new THREE.Group();

  // Heavy stepped octagonal armored pedestal base
  addCyl(root, 0.84, 0.92, 0.16, 8, mats.chassis, [0, 0.08, 0], [0, Math.PI / 8, 0]);
  addCyl(root, 0.74, 0.82, 0.18, 8, mats.metal, [0, 0.25, 0], [0, Math.PI / 8, 0]);
  // Brushed brass trim collar
  addCyl(root, 0.77, 0.77, 0.036, 16, mats.brass, [0, 0.17, 0]);

  // 4 cardinal bolted deck foot lugs with amber hazard accents
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + Math.PI * 0.25;
    const fx = Math.sin(a) * 0.84;
    const fz = Math.cos(a) * 0.84;
    addBox(root, 0.24, 0.10, 0.16, mats.hazard, [fx, 0.06, fz], [0, a, 0]);
    addCyl(root, 0.028, 0.028, 0.04, 6, mats.brass, [Math.sin(a) * 0.90, 0.115, Math.cos(a) * 0.90]);
  }

  // Mid transceiver electronics drum
  addCyl(root, 0.50, 0.56, 0.44, 8, mats.chassis, [0, 0.55, 0], [0, Math.PI / 8, 0]);
  addCyl(root, 0.54, 0.54, 0.045, 16, mats.metalLight, [0, 0.76, 0]);

  // Front-left angled diagnostic console box with live radar canvas
  const diag = new THREE.Group();
  diag.position.set(-0.24, 0.56, 0.56);
  diag.rotation.set(-0.26, -0.20, 0);
  root.add(diag);
  addBox(diag, 0.40, 0.30, 0.16, mats.metal, [0, 0, -0.05]);
  const radarScr = addScreen('radar', { width: 192, height: 128 });
  addMesh(diag, new THREE.PlaneGeometry(0.32, 0.21), radarScr.material, { pos: [0, 0.01, 0.034], emissive: true });
  addBox(diag, 0.045, 0.018, 0.016, mats.amberLed, [0.12, -0.115, 0.034], null, { emissive: true });

  // --- Rotating Azimuth Turret + Gimbal Yoke ---
  const azimuthGroup = new THREE.Group();
  azimuthGroup.userData.dynamic = true;
  azimuthGroup.position.set(0, 0.78, 0);
  root.add(azimuthGroup);

  // Brass azimuth slewing gear ring
  addCyl(azimuthGroup, 0.44, 0.46, 0.08, 20, mats.brass, [0, 0.04, 0]);
  addCyl(azimuthGroup, 0.36, 0.40, 0.14, 12, mats.metal, [0, 0.13, 0]);

  // Twin angled dark-steel gimbal yoke arms
  for (const side of [-1, 1]) {
    addBox(azimuthGroup, 0.11, 0.48, 0.18, mats.metal, [side * 0.34, 0.34, 0], [0, 0, -side * 0.18]);
    // Brass trunnion pivot axle caps at y = 0.54
    addCyl(azimuthGroup, 0.075, 0.075, 0.06, 12, mats.brass, [side * 0.41, 0.52, 0], [0, 0, Math.PI / 2]);
  }
  addCyl(azimuthGroup, 0.045, 0.045, 0.80, 12, mats.chassis, [0, 0.52, 0], [0, 0, Math.PI / 2]);

  // --- Sculpted Concave Parabolic Dish Assembly (pivots in elevation) ---
  const elevGroup = new THREE.Group();
  elevGroup.userData.dynamic = true;
  elevGroup.position.set(0, 0.52, 0);
  elevGroup.rotation.x = -0.58; // Aims gracefully skyward & forward
  azimuthGroup.add(elevGroup);

  // Rear counterweight & drive motor housing
  addBox(elevGroup, 0.34, 0.24, 0.24, mats.chassis, [0, 0, -0.14]);
  addCyl(elevGroup, 0.08, 0.08, 0.18, 10, mats.metalLight, [0, -0.02, -0.28], [Math.PI / 2, 0, 0]);

  // True concave parabolic dish sculpted via LatheGeometry (Y-axis -> rotated +PI/2 around X to face +Z)
  const dishPts = [];
  const R = 0.66;
  const depth = 0.22;
  const steps = 10;
  // Front concave curve (center to rim)
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const rad = Math.max(0.002, u * R);
    const y = depth * u * u;
    dishPts.push(new THREE.Vector2(rad, y));
  }
  // Rim thickness + back convex curve (rim back to hub)
  for (let i = steps; i >= 0; i--) {
    const u = i / steps;
    const rad = Math.max(0.002, u * R);
    const thickness = 0.028 + (1 - u) * 0.028;
    const y = depth * u * u - thickness;
    dishPts.push(new THREE.Vector2(rad, y));
  }
  const dishGeo = new THREE.LatheGeometry(dishPts, 28);
  dishGeo.rotateX(Math.PI / 2); // Dish concavity now faces +Z!
  addMesh(elevGroup, dishGeo, mats.metalLight, { pos: [0, 0, 0.04] });

  // Outer brushed brass collector ring around parabolic rim
  const rimGeo = new THREE.TorusGeometry(R, 0.022, 8, 28);
  addMesh(elevGroup, rimGeo, mats.brass, { pos: [0, 0, 0.04 + depth] });

  // 8 radial structural stiffening ribs across dish interior/exterior
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rx = Math.cos(a) * (R * 0.48);
    const ry = Math.sin(a) * (R * 0.48);
    addBox(elevGroup, R * 0.88, 0.024, 0.022, mats.chassis, [rx, ry, 0.07], [0, 0, a]);
  }

  // 3 slender tripod feed struts converging cleanly to the central feed horn
  const hornZ = 0.46;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const pStart = new THREE.Vector3(Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86, 0.04 + depth * 0.74);
    const pEnd = new THREE.Vector3(0, 0, hornZ);
    const mid = pStart.clone().add(pEnd).multiplyScalar(0.5);
    const len = pStart.distanceTo(pEnd);
    const strutGeo = new THREE.CylinderGeometry(0.012, 0.015, len, 6);
    const strut = addMesh(elevGroup, strutGeo, mats.metal, { pos: [mid.x, mid.y, mid.z] });
    strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pEnd.clone().sub(pStart).normalize());
  }

  // Central transceiver feed horn + brass waveguide + glowing cyan beacon tip
  addCyl(elevGroup, 0.042, 0.068, 0.14, 12, mats.chassis, [0, 0, hornZ], [Math.PI / 2, 0, 0]);
  addCyl(elevGroup, 0.052, 0.052, 0.032, 12, mats.brass, [0, 0, hornZ + 0.04], [Math.PI / 2, 0, 0]);
  const beaconMat = makeLedMat(CYAN_HEX, 1.8);
  addMesh(elevGroup, new THREE.SphereGeometry(0.036, 12, 10), beaconMat, {
    pos: [0, 0, hornZ + 0.088], emissive: true,
  });

  // Batch static sub-meshes inside moving dish & gimbal turret independently!
  batchStaticPropMeshes(THREE, elevGroup, ctx);
  batchStaticPropMeshes(THREE, azimuthGroup, ctx);

  return {
    root,
    lightAnchor: { x: 0, y: 1.56, z: 0.24, color: CYAN_HEX, intensity: 0.95, distance: 2.8 },
    update(dt, now, state) {
      const work = !!(state && state.work);
      const heat = Math.max(0, Math.min(1, (state && state.heat) || 0));
      radarScr.redraw(now, state);

      const azSpeed = work ? 0.00075 : 0.00028;
      azimuthGroup.rotation.y = Math.sin(now * azSpeed) * 0.62 + Math.cos(now * azSpeed * 0.43) * 0.18;
      elevGroup.rotation.x = -0.56 + Math.sin(now * (work ? 0.0011 : 0.00042)) * 0.16;

      const pulse = 0.5 + 0.5 * Math.sin(now * (work ? 0.009 : 0.0032));
      beaconMat.emissiveIntensity = (work ? 1.5 : 0.9) + pulse * (work ? 1.4 + heat * 0.6 : 0.7);
    },
  };
}

/** 5. WORKBENCH (2x1) — Steel frame bench, lower tool crate, oscilloscope, vise & warm amber overhead task lamp */
function buildWorkbench(ctx, localW) {
  const { THREE, mats, addBox, addCyl, addMesh, makeLedMat, addScreen } = ctx;
  const root = new THREE.Group();
  const sx = localW / 2;

  // Heavy steel I-beam end frames + flanged floor feet
  for (const side of [-1, 1]) {
    const lx = side * 0.85 * sx;
    addBox(root, 0.08, 0.03, 0.84, mats.panelDark, [lx, 0.015, 0]);
    addBox(root, 0.055, 0.56, 0.065, mats.metal, [lx, 0.30, -0.36]);
    addBox(root, 0.055, 0.56, 0.065, mats.metal, [lx, 0.30, 0.36]);
    // Side cross rail + hazard toe stripe
    addBox(root, 0.045, 0.05, 0.74, mats.chassis, [lx, 0.17, 0]);
    addBox(root, 0.064, 0.05, 0.072, mats.hazard, [lx, 0.06, 0.36]);
  }
  // Rear cross-brace beam
  addBox(root, 1.68 * sx, 0.055, 0.04, mats.chassis, [0, 0.17, -0.36]);

  // Lower steel stowage shelf (y = 0.18)
  addBox(root, 1.66 * sx, 0.026, 0.72, mats.chassis, [0, 0.18, 0]);
  // Detailed ribbed steel tool crate resting on left of lower shelf
  buildIndustrialCrate(ctx, root, 0.58 * sx, 0.25, 0.44, [-0.42 * sx, 0.193, 0.02]);
  // Spare alloy supply drums / parts bin on right of lower shelf
  addCyl(root, 0.095, 0.095, 0.22, 12, mats.metalLight, [0.32 * sx, 0.30, -0.05]);
  addCyl(root, 0.10, 0.10, 0.026, 12, mats.brass, [0.32 * sx, 0.39, -0.05]);
  addBox(root, 0.28 * sx, 0.16, 0.32, mats.panelDark, [0.58 * sx, 0.273, 0.06]);
  addBox(root, 0.22 * sx, 0.025, 0.02, mats.brass, [0.58 * sx, 0.31, 0.225]);

  // Thick brushed metallic fabrication worktop (y = 0.56..0.63)
  addBox(root, 1.88 * sx, 0.058, 0.88, mats.metalLight, [0, 0.59, 0]);
  addBox(root, 1.82 * sx, 0.014, 0.82, mats.metal, [0, 0.625, 0]);
  // Protective dark bumper edge + corner brass rivets
  addBox(root, 1.90 * sx, 0.028, 0.026, mats.chassis, [0, 0.595, 0.442]);
  for (const rx of [-0.88 * sx, 0.88 * sx]) {
    addCyl(root, 0.016, 0.016, 0.012, 6, mats.brass, [rx, 0.634, 0.38]);
    addCyl(root, 0.016, 0.016, 0.012, 6, mats.brass, [rx, 0.634, -0.38]);
  }

  // --- Hardware Fixtures on Worktop ---
  // Heavy bench vise (front-left)
  addBox(root, 0.16, 0.04, 0.14, mats.chassis, [-0.66 * sx, 0.65, 0.24]);
  addBox(root, 0.14, 0.09, 0.045, mats.metalLight, [-0.66 * sx, 0.695, 0.20]);
  addBox(root, 0.14, 0.09, 0.045, mats.metalLight, [-0.66 * sx, 0.695, 0.29]);
  addCyl(root, 0.012, 0.012, 0.14, 8, mats.brass, [-0.66 * sx, 0.68, 0.34], [Math.PI / 2, 0, 0]);
  addCyl(root, 0.008, 0.008, 0.11, 6, mats.brass, [-0.66 * sx, 0.68, 0.405], [0, 0, Math.PI / 2]);

  // Circuit assembly mat + prototype board under work (center-left)
  addBox(root, 0.44 * sx, 0.008, 0.32, mats.panelDark, [-0.22 * sx, 0.636, 0.14]);
  addBox(root, 0.24 * sx, 0.012, 0.17, mats.foliage, [-0.24 * sx, 0.644, 0.14], [0, 0.08, 0]);
  addBox(root, 0.05, 0.014, 0.05, mats.chassis, [-0.24 * sx, 0.654, 0.14]);
  addBox(root, 0.09, 0.010, 0.02, mats.brass, [-0.14 * sx, 0.651, 0.18]);

  // Compact diagnostic oscilloscope monitor (center-right)
  const scope = new THREE.Group();
  scope.position.set(0.32 * sx, 0.63, -0.14);
  scope.rotation.y = -0.18;
  root.add(scope);
  addBox(scope, 0.46, 0.30, 0.28, mats.chassis, [0, 0.15, 0]);
  addBox(scope, 0.48, 0.028, 0.30, mats.metalLight, [0, 0.305, 0]);
  const scopeScr = addScreen('oscilloscope', { width: 192, height: 128 });
  addMesh(scope, new THREE.PlaneGeometry(0.28, 0.20), scopeScr.material, {
    pos: [-0.06, 0.16, 0.144], emissive: true,
  });
  // Oscilloscope brass rotary knobs
  for (let k = 0; k < 3; k++) {
    addCyl(scope, 0.018, 0.020, 0.022, 8, mats.brass, [0.15, 0.08 + k * 0.072, 0.145], [Math.PI / 2, 0, 0]);
  }
  const scopeLed = makeLedMat(AMBER_HEX, 1.4);
  addBox(scope, 0.024, 0.014, 0.012, scopeLed, [0.15, 0.27, 0.144], null, { emissive: true });

  // Right small hardware tray & wrench peg stand
  addBox(root, 0.22 * sx, 0.06, 0.24, mats.metal, [0.72 * sx, 0.66, 0.16]);
  addBox(root, 0.16 * sx, 0.03, 0.18, mats.brass, [0.72 * sx, 0.68, 0.16]);

  // --- Overhead Cantilevered Warm Amber Task Lamp Bar ---
  for (const side of [-1, 1]) {
    const gx = side * 0.80 * sx;
    // Rear upright gantry column
    addBox(root, 0.048, 0.78, 0.052, mats.chassis, [gx, 1.00, -0.37]);
    // Forward cantilevered arm
    addBox(root, 0.044, 0.044, 0.46, mats.metalLight, [gx, 1.38, -0.16]);
    // Brass corner gusset joint
    addBox(root, 0.056, 0.09, 0.09, mats.brass, [gx, 1.35, -0.35]);
  }
  // Rear pegboard crossbar
  addBox(root, 1.58 * sx, 0.24, 0.025, mats.panelDark, [0, 0.96, -0.37]);
  addBox(root, 1.56 * sx, 0.022, 0.034, mats.brass, [0, 1.07, -0.365]);

  // Angled overhead lamp hood + glowing warm amber LED diffuser bar
  const lampHood = new THREE.Group();
  lampHood.position.set(0, 1.37, 0.05);
  lampHood.rotation.x = 0.18;
  root.add(lampHood);
  addBox(lampHood, 1.62 * sx, 0.055, 0.16, mats.chassis, [0, 0.025, 0]);
  addBox(lampHood, 1.66 * sx, 0.024, 0.18, mats.metalLight, [0, 0.058, 0]);
  const taskLightMat = makeLedMat(AMBER_HEX, 2.0);
  addBox(lampHood, 1.44 * sx, 0.018, 0.095, taskLightMat, [0, -0.008, 0], null, { emissive: true });

  return {
    root,
    lightAnchor: { x: 0, y: 1.24, z: 0.06, color: AMBER_HEX, intensity: 1.4, distance: 3.1 },
    update(dt, now, state) {
      const work = !!(state && state.work);
      const heat = Math.max(0, Math.min(1, (state && state.heat) || 0));
      scopeScr.redraw(now, state);
      taskLightMat.emissiveIntensity = work ? (2.25 + heat * 0.55) : 1.7;
      scopeLed.emissiveIntensity = work ? (1.4 + 0.7 * Math.sin(now * 0.01)) : 0.85;
    },
  };
}

/** 6. MEDIA STUDIO (2x2) — Wrap-around acoustic baffles, triple monitor array, mixing faders, boom mic & key light */
function buildStudio(ctx) {
  const { THREE, mats, addBox, addCyl, addMesh, makeLedMat, addScreen } = ctx;
  const root = new THREE.Group();

  // Floor isolation deck mat
  addBox(root, 1.88, 0.028, 1.82, mats.panelDark, [0, 0.014, 0]);
  addBox(root, 1.82, 0.008, 1.76, mats.chassis, [0, 0.030, 0]);

  // --- Wrap-Around Acoustic Baffle Frame (rear + angled left/right wings; open front & top) ---
  // Rear acoustic bulkhead
  addBox(root, 1.76, 1.20, 0.10, mats.chassis, [0, 0.62, -0.82]);
  addBox(root, 1.80, 0.048, 0.14, mats.metalLight, [0, 1.23, -0.82]);
  // Ribbed acoustic slats on rear wall
  for (let i = -7; i <= 7; i++) {
    addBox(root, 0.065, 1.06, 0.042, mats.upholstery, [i * 0.11, 0.62, -0.75]);
  }
  // Angled Left & Right side acoustic wing baffles
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.86, 0.58, -0.44);
    wing.rotation.y = -side * 0.24;
    root.add(wing);
    addBox(wing, 0.085, 1.12, 0.82, mats.chassis, [0, 0, 0]);
    addBox(wing, 0.10, 0.042, 0.84, mats.brass, [0, 0.57, 0]);
    for (let s = -2; s <= 2; s++) {
      addBox(wing, 0.032, 0.96, 0.09, mats.upholstery, [-side * 0.052, 0, s * 0.145]);
    }
  }

  // Overhead warm studio "ON AIR / KEY" indicator housing
  addBox(root, 0.56, 0.085, 0.12, mats.metal, [0, 1.28, -0.76]);
  const keyLampMat = makeLedMat(AMBER_HEX, 1.9);
  addBox(root, 0.44, 0.040, 0.025, keyLampMat, [0, 1.28, -0.695], null, { emissive: true });
  const recLedMat = makeLedMat(MAGENTA_HEX, 1.35);
  addBox(root, 0.045, 0.034, 0.022, recLedMat, [0.24, 1.28, -0.695], null, { emissive: true });

  // --- Production Bay Console Desk ---
  for (const sx of [-0.72, 0.72]) {
    addBox(root, 0.10, 0.52, 0.76, mats.chassis, [sx, 0.28, -0.14]);
    addBox(root, 0.12, 0.04, 0.80, mats.metalLight, [sx, 0.05, -0.14]);
  }
  // Main console worktop & angled side wings
  addBox(root, 1.62, 0.052, 0.92, mats.metal, [0, 0.54, -0.14]);
  addBox(root, 1.56, 0.016, 0.84, mats.panelDark, [0, 0.572, -0.14]);
  // Raised back monitor bridge shelf
  addBox(root, 1.54, 0.065, 0.30, mats.chassis, [0, 0.60, -0.44]);

  // --- Triple Monitor Array (center creative preview + cyan/amber waveform wings) ---
  const mainScr = addScreen('studio_main', { width: 256, height: 144 });
  const leftScr = addScreen('studio_wave', { width: 160, height: 128, amber: false });
  const rightScr = addScreen('studio_wave', { width: 160, height: 128, amber: true });

  // Center wide monitor
  const cMon = new THREE.Group();
  cMon.position.set(0, 0.85, -0.44);
  cMon.rotation.x = -0.10;
  root.add(cMon);
  addBox(cMon, 0.68, 0.38, 0.075, mats.chassis, [0, 0, -0.03]);
  addBox(cMon, 0.70, 0.028, 0.10, mats.metalLight, [0, 0.195, -0.01]);
  addMesh(cMon, new THREE.PlaneGeometry(0.61, 0.32), mainScr.material, { pos: [0, 0, 0.012], emissive: true });
  addCyl(cMon, 0.022, 0.026, 0.12, 8, mats.metalLight, [0, -0.22, -0.03]);

  // Left & Right canted wing monitors
  for (const side of [-1, 1]) {
    const mGroup = new THREE.Group();
    mGroup.position.set(side * 0.54, 0.83, -0.34);
    mGroup.rotation.set(-0.10, -side * 0.42, 0);
    root.add(mGroup);
    addBox(mGroup, 0.44, 0.33, 0.07, mats.chassis, [0, 0, -0.03]);
    addBox(mGroup, 0.46, 0.024, 0.09, mats.metal, [0, 0.168, -0.01]);
    addMesh(mGroup, new THREE.PlaneGeometry(0.38, 0.27), side < 0 ? leftScr.material : rightScr.material, {
      pos: [0, 0, 0.010], emissive: true,
    });
  }

  // Pair of compact reference monitor speakers perched on outer bridge corners
  for (const side of [-1, 1]) {
    const spk = new THREE.Group();
    spk.position.set(side * 0.70, 0.72, -0.16);
    spk.rotation.y = -side * 0.48;
    root.add(spk);
    addBox(spk, 0.16, 0.22, 0.17, mats.panelDark, [0, 0, 0]);
    addCyl(spk, 0.048, 0.048, 0.014, 12, mats.brass, [0, -0.035, 0.086], [Math.PI / 2, 0, 0]);
    addCyl(spk, 0.024, 0.024, 0.014, 10, mats.metalLight, [0, 0.055, 0.086], [Math.PI / 2, 0, 0]);
  }

  // --- Slanted Tactile Mixing Console with Faders & Transport Pads ---
  const mixer = new THREE.Group();
  mixer.position.set(-0.06, 0.605, 0.06);
  mixer.rotation.x = 0.22;
  root.add(mixer);
  addBox(mixer, 0.96, 0.052, 0.38, mats.chassis, [0, 0, 0]);
  addBox(mixer, 0.90, 0.014, 0.34, mats.panelDark, [0, 0.028, 0]);

  // 8 fader channels grouped into 2 smooth motorized banks (cuts 8 draw calls -> 2 while staying animated!)
  const faderBankA = new THREE.Group();
  faderBankA.userData.dynamic = true;
  const faderBankB = new THREE.Group();
  faderBankB.userData.dynamic = true;
  mixer.add(faderBankA, faderBankB);
  const faderCaps = [
    { mesh: faderBankA, baseZ: 0, phase: 0.4 },
    { mesh: faderBankB, baseZ: 0, phase: 2.3 },
  ];
  for (let i = 0; i < 8; i++) {
    const fx = -0.35 + i * 0.075;
    // Recessed fader track
    addBox(mixer, 0.014, 0.008, 0.16, mats.panelDark, [fx, 0.036, 0.04]);
    // Metallic fader slider cap inside 2 alternating motorized banks (1 draw call per bank!)
    const isEven = i % 2 === 0;
    addBox(isEven ? faderBankA : faderBankB, 0.032, 0.018, 0.026, isEven ? mats.metalLight : mats.brass, [fx, 0.045, 0.02 + (i % 3 - 1) * 0.02]);
    // EQ rotary knob above fader
    addCyl(mixer, 0.014, 0.016, 0.018, 8, mats.brass, [fx, 0.042, -0.095]);
  }
  batchStaticPropMeshes(THREE, faderBankA, ctx);
  batchStaticPropMeshes(THREE, faderBankB, ctx);
  // Glowing transport / CMY creative pads on right edge of mixer (reuses key/rec/cyan mats!)
  const cyanPadMat = makeLedMat(CYAN_HEX, 1.3);
  addBox(mixer, 0.055, 0.016, 0.045, cyanPadMat, [0.34, 0.040, -0.07], null, { emissive: true });
  addBox(mixer, 0.055, 0.016, 0.045, recLedMat, [0.34, 0.040, -0.002], null, { emissive: true });
  addBox(mixer, 0.055, 0.016, 0.045, keyLampMat, [0.34, 0.040, 0.066], null, { emissive: true });
  const padMats = [cyanPadMat];

  // --- Articulated Boom Mic Arm (right desk mount) ---
  const boom = new THREE.Group();
  boom.position.set(0.62, 0.58, 0.16);
  root.add(boom);
  addCyl(boom, 0.035, 0.040, 0.05, 8, mats.brass, [0, 0.025, 0]);
  // Lower arm rising upward & slightly back
  addCyl(boom, 0.011, 0.011, 0.34, 8, mats.metalLight, [0, 0.19, -0.04], [-0.26, 0, 0.20]);
  addMesh(boom, new THREE.SphereGeometry(0.022, 8, 8), mats.brass, { pos: [-0.04, 0.34, -0.09] });
  // Upper arm extending left toward operator
  addCyl(boom, 0.010, 0.010, 0.38, 8, mats.metalLight, [-0.20, 0.36, 0.01], [0.42, 0, 1.38]);
  // Shock mount + condenser microphone capsule + pop filter
  addCyl(boom, 0.026, 0.022, 0.11, 10, mats.chassis, [-0.37, 0.32, 0.10], [0.35, 0, 0.25]);
  addCyl(boom, 0.028, 0.028, 0.036, 10, mats.brass, [-0.36, 0.36, 0.09], [0.35, 0, 0.25]);
  addCyl(boom, 0.048, 0.048, 0.008, 14, mats.panelDark, [-0.34, 0.34, 0.18], [Math.PI / 2, 0, 0]);

  return {
    root,
    lightAnchor: { x: 0, y: 1.18, z: 0.0, color: AMBER_HEX, intensity: 1.15, distance: 3.1 },
    update(dt, now, state) {
      const work = !!(state && state.work);
      mainScr.redraw(now, state);
      leftScr.redraw(now, state);
      rightScr.redraw(now, state);

      keyLampMat.emissiveIntensity = work ? 2.4 : 1.55;
      recLedMat.emissiveIntensity = work ? (1.2 + 1.1 * (0.5 + 0.5 * Math.sin(now * 0.007))) : 0.65;

      // Motorized faders gently glide when studio is active
      if (work) {
        for (const f of faderCaps) {
          f.mesh.position.z = f.baseZ + Math.sin(now * 0.0022 + f.phase) * 0.05;
        }
      }
      for (let i = 0; i < padMats.length; i++) {
        padMats[i].emissiveIntensity = work ? (1.1 + 0.65 * Math.sin(now * 0.006 + i * 1.4)) : 0.72;
      }
    },
  };
}

/** 7. STATION FLORA / PLANT (1x1) — Gunmetal & brass planter pot with layered curved emerald fronds */
function buildPlant(ctx) {
  const { THREE, mats, addCyl, addMesh, makeLedMat } = ctx;
  const root = new THREE.Group();

  // Heavy cylindrical gunmetal planter base + 3 short stabilizing feet
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    addCyl(root, 0.032, 0.038, 0.032, 8, mats.chassis, [Math.sin(a) * 0.19, 0.016, Math.cos(a) * 0.19]);
  }
  addCyl(root, 0.24, 0.22, 0.06, 16, mats.chassis, [0, 0.055, 0]);
  // Main tapered gunmetal pot body
  addCyl(root, 0.30, 0.23, 0.30, 16, mats.metal, [0, 0.23, 0]);
  // Two brushed brass retention rings
  addCyl(root, 0.255, 0.250, 0.028, 20, mats.brass, [0, 0.13, 0]);
  addCyl(root, 0.312, 0.304, 0.034, 20, mats.brass, [0, 0.365, 0]);
  // Vertical machined armor ribs around pot exterior
  for (let r = 0; r < 8; r++) {
    const a = (r / 8) * Math.PI * 2;
    ctx.addBox(root, 0.022, 0.26, 0.026, mats.chassis, [Math.sin(a) * 0.27, 0.23, Math.cos(a) * 0.27], [0, a, 0]);
  }
  // Tiny cyan hydration status LED on front collar
  const hydroLed = makeLedMat(CYAN_HEX, 1.2);
  ctx.addBox(root, 0.028, 0.014, 0.012, hydroLed, [0, 0.365, 0.312], null, { emissive: true });

  // Recessed dark organic soil bed
  addCyl(root, 0.27, 0.25, 0.04, 16, mats.soil, [0, 0.355, 0]);

  // Sculpted curved botanical frond BufferGeometry helper (arching tapered leaf with central midrib crease!)
  function createCurvedFrondGeo(length, width, archHeight, droop) {
    const segs = 6;
    const positions = [];
    const indices = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = t * length;
      const y = Math.sin(t * Math.PI * 0.78) * archHeight - (t * t) * droop;
      const wProfile = Math.sin(Math.pow(t, 0.65) * Math.PI) * width * 0.5;
      const midCrease = -wProfile * 0.22; // crisp V-channel midrib
      positions.push(-wProfile, y, z);
      positions.push(0, y + midCrease, z);
      positions.push(wProfile, y, z);
      if (i < segs) {
        const b = i * 3;
        const n = (i + 1) * 3;
        indices.push(b, b + 1, n, b + 1, n + 1, n);
        indices.push(b + 1, b + 2, n + 1, b + 2, n + 2, n + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // Layered foliage assembly (3 radial tiers batched into 2 gently-swaying organic tiers -> 2 draw calls instead of 30!)
  const foliageGroup = new THREE.Group();
  foliageGroup.userData.dynamic = true;
  foliageGroup.position.set(0, 0.36, 0);
  root.add(foliageGroup);

  const outerTierGroup = new THREE.Group();
  outerTierGroup.userData.dynamic = true;
  const innerTierGroup = new THREE.Group();
  innerTierGroup.userData.dynamic = true;
  foliageGroup.add(outerTierGroup, innerTierGroup);

  const tiers = [
    // Outer spreading fronds
    { group: outerTierGroup, count: 6, len: 0.48, w: 0.16, arch: 0.26, droop: 0.14, pitch: -0.35, yawOff: 0.0, mat: mats.foliage },
    // Mid arching hero fronds
    { group: innerTierGroup, count: 5, len: 0.42, w: 0.145, arch: 0.36, droop: 0.08, pitch: -0.68, yawOff: 0.55, mat: mats.foliageLight },
    // Inner upright shoots
    { group: innerTierGroup, count: 4, len: 0.32, w: 0.11, arch: 0.22, droop: 0.03, pitch: -0.82, yawOff: 1.1, mat: mats.foliageLight },
  ];

  for (const tier of tiers) {
    for (let i = 0; i < tier.count; i++) {
      const yaw = (i / tier.count) * Math.PI * 2 + tier.yawOff;
      const pivot = new THREE.Group();
      pivot.rotation.set(0, yaw, 0);
      tier.group.add(pivot);

      const leafHolder = new THREE.Group();
      leafHolder.rotation.x = tier.pitch;
      pivot.add(leafHolder);

      // Woody stem base
      addCyl(leafHolder, 0.009, 0.014, 0.12, 5, tier.mat, [0, 0.03, 0.04], [Math.PI / 2 - 0.35, 0, 0]);
      // Curved frond blade
      const geo = createCurvedFrondGeo(tier.len, tier.w, tier.arch, tier.droop);
      addMesh(leafHolder, geo, tier.mat, { pos: [0, 0.02, 0.02] });
    }
  }
  batchStaticPropMeshes(THREE, outerTierGroup, ctx);
  batchStaticPropMeshes(THREE, innerTierGroup, ctx);

  return {
    root,
    lightAnchor: null,
    update(dt, now) {
      const t = now * 0.0012;
      outerTierGroup.rotation.x = Math.sin(t) * 0.028;
      outerTierGroup.rotation.z = Math.cos(t * 0.85) * 0.024;
      innerTierGroup.rotation.x = Math.sin(t * 1.15 + 1.2) * 0.036;
      innerTierGroup.rotation.z = Math.cos(t * 0.92 + 0.7) * 0.030;
      hydroLed.emissiveIntensity = 0.8 + 0.35 * Math.sin(now * 0.002);
    },
  };
}

/** 8. DOCKING BAY (2x2) — Hazard docking pad, bolted gantry arms, nameplate bezel & status beacon */
function buildBay(ctx) {
  const { THREE, mats, addBox, addCyl, addMesh, makeLedMat, addScreen } = ctx;
  const root = new THREE.Group();

  // Heavy chamfered steel docking pad
  addBox(root, 1.92, 0.08, 1.92, mats.chassis, [0, 0.04, 0]);
  addBox(root, 1.76, 0.06, 1.76, mats.metal, [0, 0.10, 0]);
  // Perimeter yellow-amber hazard warning frame strips
  addBox(root, 1.80, 0.016, 0.12, mats.hazard, [0, 0.135, 0.80]);
  addBox(root, 1.80, 0.016, 0.12, mats.hazard, [0, 0.135, -0.80]);
  addBox(root, 0.12, 0.016, 1.50, mats.hazard, [-0.80, 0.135, 0]);
  addBox(root, 0.12, 0.016, 1.50, mats.hazard, [0.80, 0.135, 0]);

  // Glowing floor docking berth chevron
  const padGlowMat = makeLedMat(CYAN_HEX, 1.2);
  addBox(root, 0.72, 0.010, 0.045, padGlowMat, [0, 0.134, 0.36], null, { emissive: true });
  addBox(root, 0.44, 0.010, 0.045, padGlowMat, [0, 0.134, 0.16], null, { emissive: true });
  addBox(root, 0.72, 0.010, 0.045, padGlowMat, [0, 0.134, -0.36], null, { emissive: true });

  // Twin bolted guide-arm gantry pylons
  for (const side of [-1, 1]) {
    const px = side * 0.78;
    addBox(root, 0.24, 0.06, 0.34, mats.metalLight, [px, 0.15, -0.26]);
    addBox(root, 0.14, 1.12, 0.18, mats.chassis, [px, 0.72, -0.26]);
    addBox(root, 0.16, 0.16, 0.20, mats.hazard, [px, 0.34, -0.26]);
    addBox(root, 0.16, 0.06, 0.20, mats.brass, [px, 1.08, -0.26]);
  }

  // Overhead gantry arch beam + recessed nameplate display + status beacons
  addBox(root, 1.76, 0.16, 0.22, mats.metal, [0, 1.30, -0.26]);
  addBox(root, 1.80, 0.036, 0.24, mats.metalLight, [0, 1.39, -0.26]);
  const bayScr = addScreen('radar', { width: 192, height: 64 });
  addMesh(root, new THREE.PlaneGeometry(0.92, 0.105), bayScr.material, {
    pos: [0, 1.30, -0.145], emissive: true,
  });

  const beaconMat = makeLedMat(AMBER_HEX, 1.8);
  for (const side of [-1, 1]) {
    addCyl(root, 0.055, 0.065, 0.04, 10, mats.brass, [side * 0.74, 1.42, -0.26]);
    addCyl(root, 0.042, 0.048, 0.09, 10, beaconMat, [side * 0.74, 1.48, -0.26], null, { emissive: true });
  }

  return {
    root,
    lightAnchor: { x: 0, y: 1.34, z: 0.0, color: CYAN_HEX, intensity: 0.95, distance: 2.8 },
    update(dt, now, state) {
      const work = !!(state && state.work);
      bayScr.redraw(now, state);
      const pulse = 0.5 + 0.5 * Math.sin(now * (work ? 0.008 : 0.0028));
      beaconMat.emissiveIntensity = (work ? 1.5 : 0.9) + pulse * 1.1;
      padGlowMat.emissiveIntensity = (work ? 1.5 : 0.85) + pulse * 0.45;
    },
  };
}

/** 9. STANDALONE OPERATOR CHAIR (1x1) */
function buildStandaloneChair(ctx) {
  const { THREE } = ctx;
  const root = new THREE.Group();
  const chair = buildSwivelChair(ctx, root, [0, 0, 0], 0);
  return {
    root,
    lightAnchor: null,
    seatAnchor: { x: 0, y: 0, z: 0, facingYaw: 0, seatHeight: 0.32 },
    update(dt, now, state) {
      const occupied = !!(state && state.occupied);
      const target = occupied ? 0 : Math.sin(now * 0.0005) * 0.06;
      chair.upper.rotation.y += (target - chair.upper.rotation.y) * Math.min(1, (dt || 0.016) * 4);
    },
  };
}

/** 10. TEAM LOUNGE COUCH (adapts cleanly to localW x localH, default 2x1 up to 5x1) */
function buildCouch(ctx, localW, localH) {
  const { THREE, mats, addBox, addCyl, makeLedMat } = ctx;
  const root = new THREE.Group();
  const w = Math.max(1.4, localW - 0.14);
  const d = Math.max(0.76, Math.min(1.0, localH - 0.14));

  // Heavy industrial dark-steel frame & brass-tipped legs
  addBox(root, w, 0.075, d, mats.chassis, [0, 0.14, 0]);
  for (const sx of [-w * 0.44, w * 0.44]) {
    for (const sz of [-d * 0.38, d * 0.38]) {
      addCyl(root, 0.026, 0.020, 0.11, 8, mats.metalLight, [sx, 0.055, sz]);
      addCyl(root, 0.022, 0.022, 0.024, 8, mats.brass, [sx, 0.012, sz]);
    }
  }
  // Subtle warm recessed floor under-strip
  const stripMat = makeLedMat(AMBER_HEX, 0.9);
  addBox(root, w * 0.78, 0.014, 0.02, stripMat, [0, 0.105, d * 0.44], null, { emissive: true });

  // Segmented matte charcoal-slate cushions
  const segCount = Math.max(2, Math.round(localW));
  const innerW = w - 0.26;
  const segW = innerW / segCount;
  for (let i = 0; i < segCount; i++) {
    const cx = -innerW * 0.5 + segW * (i + 0.5);
    addBox(root, segW - 0.03, 0.16, d * 0.78, mats.upholstery, [cx, 0.26, 0.05]);
    addBox(root, segW - 0.03, 0.34, 0.15, mats.upholstery, [cx, 0.48, -d * 0.32], [-0.14, 0, 0]);
  }
  // Armored back shell + padded steel armrests with brass trim
  addBox(root, w, 0.48, 0.08, mats.metal, [0, 0.42, -d * 0.44]);
  for (const side of [-1, 1]) {
    addBox(root, 0.13, 0.36, d * 0.96, mats.chassis, [side * (w * 0.5 - 0.065), 0.34, 0]);
    addBox(root, 0.11, 0.045, d * 0.88, mats.upholstery, [side * (w * 0.5 - 0.065), 0.53, 0]);
    addBox(root, 0.018, 0.022, d * 0.86, mats.brass, [side * (w * 0.5 + 0.002), 0.48, 0]);
  }

  return {
    root,
    lightAnchor: null,
    update() {},
  };
}

/** 11. WORKFLOW INBOX / OUTBOX CHUTE (2x2) */
function buildWorkflowChute(ctx, isOutbox) {
  const { THREE, mats, addBox, addCyl, makeLedMat } = ctx;
  const root = new THREE.Group();
  const accent = isOutbox ? AMBER_HEX : CYAN_HEX;

  // Armored deck apron + hazard ramp
  addBox(root, 1.88, 0.08, 1.88, mats.chassis, [0, 0.04, 0]);
  addBox(root, 1.72, 0.02, 0.24, mats.hazard, [0, 0.085, 0.78]);

  // Heavy chute hopper body
  addBox(root, 1.54, 0.78, 1.24, mats.metal, [0, 0.47, -0.14]);
  addBox(root, 1.60, 0.06, 1.30, mats.metalLight, [0, 0.88, -0.14]);
  // Recessed dark delivery bay opening
  addBox(root, 1.12, 0.46, 0.12, mats.panelDark, [0, 0.36, 0.44]);
  // Steel roller bars along chute mouth
  for (let r = 0; r < 3; r++) {
    addCyl(root, 0.028, 0.028, 1.10, 8, mats.brass, [0, 0.12, 0.52 + r * 0.10], [0, 0, Math.PI / 2]);
  }
  // Glowing dispatch header strip & top beacon
  const glowMat = makeLedMat(accent, 1.6);
  addBox(root, 1.06, 0.065, 0.03, glowMat, [0, 0.72, 0.485], null, { emissive: true });
  addCyl(root, 0.07, 0.08, 0.14, 10, glowMat, [0.56, 0.98, -0.14], null, { emissive: true });

  return {
    root,
    lightAnchor: { x: 0, y: 0.96, z: 0.42, color: accent, intensity: 0.9, distance: 2.5 },
    update(dt, now, state) {
      const work = !!(state && state.work);
      glowMat.emissiveIntensity = (work ? 1.8 : 1.05) + 0.55 * Math.sin(now * (work ? 0.009 : 0.003));
    },
  };
}

/** 12. TEAM BUNK / BED (2x2) */
function buildBunk(ctx, localW, localH) {
  const { THREE, mats, addBox, makeLedMat } = ctx;
  const root = new THREE.Group();
  const w = Math.max(1.2, localW - 0.18);
  const d = Math.max(1.4, localH - 0.18);

  // Heavy steel bunk base with under-bed stowage drawers
  addBox(root, w, 0.28, d, mats.chassis, [0, 0.14, 0]);
  for (const dx of [-w * 0.24, w * 0.24]) {
    addBox(root, w * 0.42, 0.16, 0.03, mats.metal, [dx, 0.14, d * 0.5 + 0.01]);
    addBox(root, 0.14, 0.02, 0.024, mats.brass, [dx, 0.16, d * 0.5 + 0.03]);
  }
  // Mattress & folded slate-teal thermal blanket + pillow
  addBox(root, w * 0.92, 0.16, d * 0.90, mats.metalLight, [0, 0.36, 0]);
  addBox(root, w * 0.94, 0.17, d * 0.58, mats.upholstery, [0, 0.37, d * 0.16]);
  addBox(root, w * 0.54, 0.10, 0.28, mats.metalLight, [0, 0.48, -d * 0.30]);
  // Armored bulkhead headboard + warm amber reading lamp strip
  addBox(root, w * 1.02, 0.78, 0.10, mats.metal, [0, 0.42, -d * 0.48]);
  const lampMat = makeLedMat(AMBER_HEX, 1.5);
  addBox(root, w * 0.52, 0.032, 0.03, lampMat, [0, 0.70, -d * 0.42], null, { emissive: true });

  return {
    root,
    lightAnchor: { x: 0, y: 0.72, z: -d * 0.34, color: AMBER_HEX, intensity: 0.75, distance: 2.2 },
    update() {},
  };
}

/** 13. WORKFLOW JUNCTIONS (1x1 — filter, splitter, merger, joiner, loop) */
function buildFilterArch(ctx) {
  const { THREE, mats, addBox, addCyl, makeLedMat } = ctx;
  const root = new THREE.Group();

  // Low belt-compatible armored side bases (keep center lane clear at y=0..0.10!)
  for (const s of [-1, 1]) {
    addBox(root, 0.14, 0.05, 0.56, mats.panelDark, [s * 0.42, 0.025, 0]);
    addBox(root, 0.10, 0.58, 0.14, mats.chassis, [s * 0.42, 0.34, 0]);
    addBox(root, 0.12, 0.08, 0.16, mats.hazard, [s * 0.42, 0.13, 0]);
    addBox(root, 0.12, 0.04, 0.16, mats.brass, [s * 0.42, 0.58, 0]);
  }
  // Overhead optical scanner gantry hood
  addBox(root, 0.94, 0.14, 0.24, mats.metal, [0, 0.66, 0]);
  addBox(root, 0.96, 0.032, 0.26, mats.metalLight, [0, 0.74, 0]);
  // Emitter optical bar + status lamps
  const emitterMat = makeLedMat(VIOLET_HEX, 1.5);
  addBox(root, 0.68, 0.03, 0.08, emitterMat, [0, 0.585, 0], null, { emissive: true });
  const topLedMat = makeLedMat(CYAN_HEX, 1.4);
  addBox(root, 0.44, 0.028, 0.03, topLedMat, [0, 0.67, 0.125], null, { emissive: true });
  addCyl(root, 0.032, 0.036, 0.06, 8, mats.brass, [0.34, 0.78, 0]);

  // Animated translucent violet/cyan scanning laser curtain
  const beamMat = ctx.trackMat(new THREE.MeshBasicMaterial({
    color: VIOLET_HEX,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  }));
  const beam = ctx.addMesh(root, new THREE.PlaneGeometry(0.72, 0.48), beamMat, {
    pos: [0, 0.34, 0], emissive: true,
  });
  const scanBarMat = makeLedMat(CYAN_HEX, 2.0);
  const scanBar = addBox(root, 0.70, 0.018, 0.018, scanBarMat, [0, 0.34, 0], null, { emissive: true });

  return {
    root,
    lightAnchor: { x: 0, y: 0.56, z: 0.14, color: VIOLET_HEX, intensity: 0.8, distance: 2.0 },
    update(dt, now, state) {
      const scan = !!(state && (state.scanning || state.work));
      const t = now * (scan ? 0.012 : 0.003);
      beam.visible = true;
      beamMat.opacity = scan ? (0.38 + 0.18 * Math.sin(t * 1.5)) : 0.09;
      beamMat.color.setHex(scan && Math.sin(t) > 0 ? CYAN_HEX : VIOLET_HEX);
      scanBar.visible = scan;
      scanBar.position.y = 0.18 + (0.5 + 0.5 * Math.sin(t * 2.2)) * 0.36;
      emitterMat.emissiveIntensity = scan ? 2.4 : 0.9;
      topLedMat.emissiveIntensity = scan ? 2.1 : 0.85;
    },
  };
}

function buildFlowManifold(ctx, kind) {
  const { THREE, mats, addBox, addCyl, makeLedMat } = ctx;
  const root = new THREE.Group();
  const accent = kind === 'loop' ? AMBER_HEX : (kind === 'joiner' ? EMERALD_HEX : CYAN_HEX);

  // Low heavy blackened-steel collar frame straddling the belt tile cleanly
  addBox(root, 0.94, 0.055, 0.94, mats.panelDark, [0, 0.028, 0]);
  for (const s of [-1, 1]) {
    addBox(root, 0.13, 0.22, 0.76, mats.chassis, [s * 0.41, 0.15, 0]);
    addBox(root, 0.15, 0.036, 0.78, mats.metalLight, [s * 0.41, 0.26, 0]);
    addBox(root, 0.03, 0.08, 0.18, mats.brass, [s * 0.48, 0.16, 0.22]);
  }
  // Directional brass diverter vanes / convergence couplers
  if (kind === 'splitter') {
    addBox(root, 0.04, 0.14, 0.34, mats.brass, [-0.14, 0.14, 0.08], [0, 0.42, 0]);
    addBox(root, 0.04, 0.14, 0.34, mats.brass, [0.14, 0.14, 0.08], [0, -0.42, 0]);
  } else if (kind === 'merger') {
    addBox(root, 0.04, 0.14, 0.34, mats.brass, [-0.16, 0.14, -0.06], [0, -0.42, 0]);
    addBox(root, 0.04, 0.14, 0.34, mats.brass, [0.16, 0.14, -0.06], [0, 0.42, 0]);
  } else if (kind === 'joiner') {
    addBox(root, 0.88, 0.10, 0.16, mats.metal, [0, 0.32, -0.26]);
    addCyl(root, 0.065, 0.065, 0.14, 10, mats.brass, [0, 0.36, -0.26]);
  } else if (kind === 'loop') {
    // Compact return-loop arch on back half
    addBox(root, 0.90, 0.09, 0.14, mats.metal, [0, 0.46, -0.28]);
    for (const s of [-1, 1]) {
      addBox(root, 0.09, 0.26, 0.12, mats.chassis, [s * 0.41, 0.34, -0.28]);
    }
    addBox(root, 0.46, 0.03, 0.04, mats.hazard, [0, 0.46, -0.20]);
  }

  // Directional status lamp strip on rear crossbar & side beacons
  const statusMat = makeLedMat(accent, 1.5);
  const barY = kind === 'loop' ? 0.51 : 0.28;
  addBox(root, 0.42, 0.026, 0.05, statusMat, [0, barY, -0.28], null, { emissive: true });
  const pipMat = makeLedMat(AMBER_HEX, 1.2);
  addBox(root, 0.04, 0.03, 0.24, pipMat, [0.48, 0.22, -0.10], null, { emissive: true });
  addBox(root, 0.04, 0.03, 0.24, pipMat, [-0.48, 0.22, -0.10], null, { emissive: true });

  return {
    root,
    lightAnchor: { x: 0, y: barY + 0.08, z: 0, color: accent, intensity: 0.65, distance: 1.8 },
    update(dt, now, state) {
      const work = !!(state && (state.work || state.scanning));
      const pulse = 0.5 + 0.5 * Math.sin(now * (work ? 0.009 : 0.0028));
      statusMat.emissiveIntensity = (work ? 1.5 : 0.9) + pulse * 0.9;
      pipMat.emissiveIntensity = (work ? 1.2 : 0.6) + (1 - pulse) * 0.7;
    },
  };
}

/** 14. MISSION BOARD (3x1 default, scales to localW) */
function buildMissionBoard(ctx, localW) {
  const { THREE, mats, addBox, addCyl, makeLedMat } = ctx;
  const root = new THREE.Group();
  const w = Math.max(1.6, localW - 0.16);

  // Heavy flanged legs + lower crossbar
  for (const s of [-1, 1]) {
    addBox(root, 0.12, 0.04, 0.52, mats.panelDark, [s * (w * 0.44), 0.02, 0]);
    addBox(root, 0.075, 1.42, 0.085, mats.chassis, [s * (w * 0.44), 0.73, -0.04]);
    addCyl(root, 0.024, 0.024, 0.03, 6, mats.brass, [s * (w * 0.44), 0.045, 0.20]);
  }
  addBox(root, w * 0.88, 0.06, 0.06, mats.metal, [0, 0.24, -0.04]);

  // Armored dark magnetic display board frame
  addBox(root, w, 1.02, 0.12, mats.chassis, [0, 0.94, -0.04]);
  addBox(root, w + 0.04, 0.055, 0.16, mats.metalLight, [0, 1.46, -0.02]);
  addBox(root, w + 0.04, 0.055, 0.15, mats.metal, [0, 0.42, -0.02]);
  // Dark recessed pinboard bed
  addBox(root, w - 0.18, 0.86, 0.03, mats.panelDark, [0, 0.94, 0.015]);

  // Illuminated cyan header banner
  const headMat = makeLedMat(CYAN_HEX, 1.6);
  addBox(root, w - 0.28, 0.075, 0.02, headMat, [0, 1.31, 0.036], null, { emissive: true });

  // Physical pinned quest cards + glowing amber/cyan pin stubs (2 batched pulse banks)
  const pinAmberMat = makeLedMat(AMBER_HEX, 1.6);
  const pinCyanMat = makeLedMat(CYAN_HEX, 1.6);
  const pinMats = [pinAmberMat, pinCyanMat];
  const cols = Math.max(3, Math.floor(w * 2.1));
  const usableW = w - 0.36;
  for (let i = 0; i < cols; i++) {
    const cx = -usableW * 0.5 + (i + 0.5) * (usableW / cols);
    for (let row = 0; row < 2; row++) {
      if ((i + row) % 3 === 2 && row === 1) continue; // organic asymmetric layout
      const cy = 1.06 - row * 0.34;
      const tilt = ((i * 7 + row * 3) % 5 - 2) * 0.025;
      addBox(root, 0.26, 0.22, 0.014, mats.metalLight, [cx, cy, 0.038], [0, 0, tilt]);
      addBox(root, 0.20, 0.022, 0.010, mats.panelDark, [cx, cy - 0.02, 0.046], [0, 0, tilt]);
      addBox(root, 0.14, 0.018, 0.010, mats.panelDark, [cx - 0.02, cy - 0.06, 0.046], [0, 0, tilt]);
      addCyl(root, 0.020, 0.020, 0.032, 8, (i + row) % 2 === 0 ? pinAmberMat : pinCyanMat, [cx, cy + 0.08, 0.052], [Math.PI / 2, 0, 0], { emissive: true });
    }
  }

  return {
    root,
    lightAnchor: { x: 0, y: 1.28, z: 0.26, color: CYAN_HEX, intensity: 0.9, distance: 2.6 },
    update(dt, now, state) {
      const work = !!(state && state.work);
      headMat.emissiveIntensity = work ? 2.0 : 1.35;
      for (let i = 0; i < pinMats.length; i++) {
        pinMats[i].emissiveIntensity = 1.15 + 0.55 * Math.sin(now * 0.003 + i * 1.1);
      }
    },
  };
}

/** 15. TROPHY CASE (2x2 — glass-fronted vitrine with shelves, brass trophies & tier beacons) */
function buildTrophyCase(ctx, localW, localH) {
  const { THREE, mats, addBox, addCyl, addMesh, makeLedMat } = ctx;
  const root = new THREE.Group();
  const w = Math.max(1.4, localW - 0.24);
  const d = Math.max(1.0, Math.min(1.45, localH - 0.34));

  // Heavy stepped base plinth
  addBox(root, w + 0.08, 0.22, d + 0.08, mats.chassis, [0, 0.11, 0]);
  addBox(root, w, 0.04, d, mats.brass, [0, 0.24, 0]);

  // 4 armored corner posts + dark back panel + crown cornice
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(root, 0.09, 1.22, 0.09, mats.metal, [sx * (w * 0.46), 0.87, sz * (d * 0.46)]);
    }
  }
  addBox(root, w * 0.94, 1.18, 0.06, mats.panelDark, [0, 0.85, -d * 0.44]);
  addBox(root, w + 0.10, 0.10, d + 0.10, mats.metalLight, [0, 1.50, 0]);
  // Internal warm cabinet top light bar
  const topLight = makeLedMat(AMBER_HEX, 1.7);
  addBox(root, w * 0.76, 0.025, 0.12, topLight, [0, 1.43, 0], null, { emissive: true });

  // 2 internal display shelves + miniature metallic/brass/cyan trophies & tier beacons
  const beaconMats = [];
  const shelfYs = [0.56, 0.96];
  for (let s = 0; s < shelfYs.length; s++) {
    const sy = shelfYs[s];
    addBox(root, w * 0.88, 0.028, d * 0.78, mats.metalLight, [0, sy, 0]);
    for (let k = -1; k <= 1; k++) {
      const tx = k * (w * 0.26);
      // Trophy pedestal + sculpted emblem
      addCyl(root, 0.065, 0.075, 0.05, 8, mats.chassis, [tx, sy + 0.04, 0]);
      if ((s + k + 2) % 3 === 0) {
        addCyl(root, 0.06, 0.03, 0.16, 10, mats.brass, [tx, sy + 0.145, 0]);
      } else if ((s + k + 2) % 3 === 1) {
        addMesh(root, new THREE.OctahedronGeometry(0.085, 0), mats.brass, { pos: [tx, sy + 0.15, 0] });
      } else {
        const bm = makeLedMat(s === 0 ? CYAN_HEX : AMBER_HEX, 1.7);
        addMesh(root, new THREE.OctahedronGeometry(0.075, 0), bm, { pos: [tx, sy + 0.15, 0], emissive: true });
        beaconMats.push(bm);
      }
    }
  }

  // Front & side crisp glass vitrine panes
  const vitrineGlass = ctx.trackMat(new THREE.MeshStandardMaterial({
    color: 0xaadce6, roughness: 0.18, metalness: 0.08, transparent: true, opacity: 0.18, depthWrite: false,
  }));
  addBox(root, w * 0.88, 1.16, 0.018, vitrineGlass, [0, 0.85, d * 0.45], null, { emissive: true });
  addBox(root, 0.018, 1.16, d * 0.84, vitrineGlass, [-w * 0.45, 0.85, 0], null, { emissive: true });
  addBox(root, 0.018, 1.16, d * 0.84, vitrineGlass, [w * 0.45, 0.85, 0], null, { emissive: true });

  return {
    root,
    lightAnchor: { x: 0, y: 1.32, z: 0.18, color: AMBER_HEX, intensity: 0.95, distance: 2.8 },
    update(dt, now) {
      for (let i = 0; i < beaconMats.length; i++) {
        beaconMats[i].emissiveIntensity = 1.3 + 0.65 * Math.sin(now * 0.003 + i * 1.5);
      }
      topLight.emissiveIntensity = 1.55 + 0.25 * Math.sin(now * 0.0018);
    },
  };
}

/** 16. CONNECTOR PORTAL / PLUGIN TERMINAL (1x2 — twin pylons + spinning vertical cyan portal ring) */
function buildConnectorPortal(ctx, doc) {
  const { THREE, mats, addBox, addCyl, addMesh, makeLedMat } = ctx;
  const root = new THREE.Group();
  const isBound = !!(doc.connectorId || doc.pluginId || doc.agentId);

  // Heavy bolted circular/stepped pedestal deck
  addBox(root, 0.86, 0.10, 1.54, mats.chassis, [0, 0.05, 0]);
  addBox(root, 0.78, 0.03, 0.22, mats.hazard, [0, 0.11, 0.64]);
  addCyl(root, 0.36, 0.40, 0.08, 16, mats.metal, [0, 0.14, -0.04]);

  // Twin curved dark-industrial conduit pylons framing the vertical portal ring
  for (const s of [-1, 1]) {
    addBox(root, 0.13, 1.16, 0.24, mats.chassis, [s * 0.36, 0.72, -0.04]);
    addBox(root, 0.15, 0.08, 0.26, mats.brass, [s * 0.36, 0.36, -0.04]);
    addBox(root, 0.15, 0.08, 0.26, mats.brass, [s * 0.36, 1.14, -0.04]);
  }
  addBox(root, 0.88, 0.12, 0.26, mats.metalLight, [0, 1.36, -0.04]);

  // Outer armored torus frame + glowing vertical portal energy ring
  addMesh(root, new THREE.TorusGeometry(0.32, 0.042, 10, 24), mats.metalLight, { pos: [0, 0.82, -0.04] });
  const ringMat = makeLedMat(isBound ? CYAN_HEX : AMBER_HEX, isBound ? 2.1 : 1.0);
  const innerRing = addMesh(root, new THREE.TorusGeometry(0.25, 0.022, 8, 24), ringMat, {
    pos: [0, 0.82, -0.04], emissive: true,
  });
  const coreMat = ctx.trackMat(new THREE.MeshBasicMaterial({
    color: isBound ? CYAN_HEX : AMBER_HEX,
    transparent: true,
    opacity: isBound ? 0.28 : 0.08,
    side: THREE.DoubleSide,
    depthWrite: false,
  }));
  const coreDisc = addMesh(root, new THREE.CircleGeometry(0.24, 24), coreMat, {
    pos: [0, 0.82, -0.04], emissive: true,
  });

  // Side armored fiber conduit dropping to deck
  addCyl(root, 0.024, 0.024, 0.84, 8, mats.brass, [0.42, 0.48, -0.44], [0.22, 0, 0]);

  return {
    root,
    lightAnchor: { x: 0, y: 0.86, z: 0.26, color: isBound ? CYAN_HEX : AMBER_HEX, intensity: 1.1, distance: 2.6 },
    update(dt, now, state) {
      const active = isBound || !!(state && state.work);
      innerRing.rotation.z = now * (active ? 0.0024 : 0.0007);
      const pulse = 0.5 + 0.5 * Math.sin(now * (active ? 0.007 : 0.0025));
      ringMat.color.setHex(active ? CYAN_HEX : AMBER_HEX);
      ringMat.emissive.setHex(active ? CYAN_HEX : AMBER_HEX);
      ringMat.emissiveIntensity = (active ? 1.7 : 0.7) + pulse * (active ? 1.1 : 0.4);
      coreMat.color.setHex(active ? CYAN_HEX : AMBER_HEX);
      coreMat.opacity = active ? (0.20 + pulse * 0.16) : 0.06;
      coreDisc.scale.setScalar(0.94 + pulse * 0.08);
    },
  };
}

/** 17. OPERATIONS CONSOLE BANK (console / consoleL / bench — scales to localW x 1) */
function buildConsoleBank(ctx, localW) {
  const { THREE, mats, addBox, addMesh, makeLedMat, addScreen } = ctx;
  const root = new THREE.Group();
  const w = Math.max(1.75, localW - 0.12);

  // Heavy sloped industrial console hull
  addBox(root, w, 0.52, 0.78, mats.chassis, [0, 0.26, -0.02]);
  addBox(root, w + 0.04, 0.045, 0.84, mats.metalLight, [0, 0.53, 0]);
  // Front recessed louvered panels
  const bays = Math.max(2, Math.round(localW));
  const bayW = (w - 0.24) / bays;
  for (let i = 0; i < bays; i++) {
    const bx = -(w - 0.24) * 0.5 + bayW * (i + 0.5);
    addBox(root, bayW - 0.08, 0.34, 0.03, mats.panelDark, [bx, 0.26, 0.38]);
    addBox(root, bayW - 0.14, 0.022, 0.02, mats.brass, [bx, 0.40, 0.40]);
  }
  // Sloped illuminated tactile switch deck
  addBox(root, w - 0.14, 0.05, 0.32, mats.panelDark, [0, 0.575, 0.18], [0.22, 0, 0]);
  const keyStrip = makeLedMat(AMBER_HEX, 1.3);
  addBox(root, w - 0.34, 0.014, 0.08, keyStrip, [0, 0.605, 0.18], [0.22, 0, 0], { emissive: true });

  // Multi-screen angled upper instrument hood
  const screens = [];
  const monCount = Math.min(3, Math.max(2, Math.round(localW)));
  const monSpan = (w - 0.24) / monCount;
  for (let i = 0; i < monCount; i++) {
    const mx = -(w - 0.24) * 0.5 + monSpan * (i + 0.5);
    const scr = addScreen(i === 0 ? 'workstation' : 'subpanel', { width: 192, height: 112, amber: i === monCount - 1 });
    screens.push(scr);
    const mg = new THREE.Group();
    mg.position.set(mx, 0.79, -0.22);
    mg.rotation.x = -0.18;
    root.add(mg);
    addBox(mg, monSpan - 0.06, 0.38, 0.14, mats.chassis, [0, 0, -0.05]);
    addBox(mg, monSpan - 0.04, 0.032, 0.18, mats.metalLight, [0, 0.195, -0.01]);
    addMesh(mg, new THREE.PlaneGeometry(monSpan - 0.16, 0.27), scr.material, { pos: [0, 0.005, 0.026], emissive: true });
  }

  return {
    root,
    lightAnchor: { x: 0, y: 0.86, z: 0.30, color: CYAN_HEX, intensity: 1.25, distance: 3.0 },
    seatAnchor: { x: 0, y: 0, z: 0.72, facingYaw: Math.PI, seatHeight: 0.32 },
    update(dt, now, state) {
      const work = !!(state && state.work);
      for (const s of screens) s.redraw(now, state);
      keyStrip.emissiveIntensity = work ? 1.65 : 0.75;
    },
  };
}

/** 18. BIG SCREEN (scales to localW x 1) */
function buildBigScreen(ctx, localW) {
  const { THREE, mats, addBox, addMesh, addScreen } = ctx;
  const root = new THREE.Group();
  const w = Math.max(1.8, localW - 0.16);

  // Twin armored support stanchions + wide overhead tactical screen
  for (const s of [-1, 1]) {
    addBox(root, 0.16, 0.05, 0.44, mats.panelDark, [s * (w * 0.40), 0.025, 0]);
    addBox(root, 0.10, 1.48, 0.10, mats.chassis, [s * (w * 0.40), 0.76, -0.10]);
  }
  addBox(root, w, 0.94, 0.14, mats.chassis, [0, 1.04, -0.06]);
  addBox(root, w + 0.06, 0.055, 0.20, mats.metalLight, [0, 1.52, -0.03]);
  addBox(root, w + 0.06, 0.055, 0.18, mats.metal, [0, 0.56, -0.04]);
  for (const sx of [-w * 0.47, w * 0.47]) {
    addBox(root, 0.06, 0.14, 0.18, mats.brass, [sx, 1.46, -0.03]);
    addBox(root, 0.06, 0.14, 0.18, mats.brass, [sx, 0.62, -0.03]);
  }
  const scr = addScreen('workstation', { width: 384, height: 144 });
  addMesh(root, new THREE.PlaneGeometry(w - 0.22, 0.76), scr.material, { pos: [0, 1.04, 0.018], emissive: true });

  return {
    root,
    lightAnchor: { x: 0, y: 1.06, z: 0.35, color: CYAN_HEX, intensity: 1.15, distance: 3.6 },
    update(dt, now, state) { scr.redraw(now, state); },
  };
}

/** 19. HOLOGRAPHIC COMMAND TABLE (holotable / bridge_tacticaltable / wartable) */
function buildHoloTable(ctx, localW, localH) {
  const { THREE, mats, addBox, addCyl, addMesh, makeLedMat } = ctx;
  const root = new THREE.Group();
  const w = Math.max(1.6, localW - 0.20);
  const d = Math.max(1.3, localH - 0.20);

  // Heavy recessed armored pedestal + beveled console table rim (inspired by bridge-reference.png!)
  addBox(root, w * 0.72, 0.40, d * 0.72, mats.panelDark, [0, 0.20, 0]);
  addBox(root, w, 0.18, d, mats.chassis, [0, 0.49, 0]);
  addBox(root, w * 0.96, 0.06, d * 0.96, mats.metalLight, [0, 0.60, 0]);
  // Perimeter amber key strips along console bezel
  const keyMat = makeLedMat(AMBER_HEX, 1.35);
  addBox(root, w * 0.66, 0.018, 0.05, keyMat, [0, 0.635, d * 0.42], null, { emissive: true });
  addBox(root, w * 0.66, 0.018, 0.05, keyMat, [0, 0.635, -d * 0.42], null, { emissive: true });
  // Recessed glowing cyan tactical grid emitter well
  const bedMat = makeLedMat(CYAN_HEX, 1.4);
  addBox(root, w * 0.74, 0.014, d * 0.68, bedMat, [0, 0.625, 0], null, { emissive: true });

  // Floating rotating 3D holographic orbital projection above table!
  const holoGroup = new THREE.Group();
  holoGroup.userData.dynamic = true;
  holoGroup.position.set(0, 0.92, 0);
  root.add(holoGroup);
  const holoWireMat = ctx.trackMat(new THREE.MeshBasicMaterial({
    color: CYAN_HEX, wireframe: true, transparent: true, opacity: 0.65,
  }));
  const holoAccentMat = ctx.trackMat(new THREE.MeshBasicMaterial({
    color: AMBER_HEX, wireframe: true, transparent: true, opacity: 0.72,
  }));
  const rSphere = Math.min(w, d) * 0.16;
  const globe = addMesh(holoGroup, new THREE.IcosahedronGeometry(rSphere, 1), holoWireMat, { emissive: true });
  const ring1 = addMesh(holoGroup, new THREE.TorusGeometry(rSphere * 1.55, 0.012, 6, 28), holoWireMat, {
    rot: [Math.PI * 0.42, 0.2, 0], emissive: true,
  });
  const ring2 = addMesh(holoGroup, new THREE.TorusGeometry(rSphere * 1.95, 0.010, 6, 28), holoAccentMat, {
    rot: [Math.PI * 0.56, -0.35, 0], emissive: true,
  });
  void addCyl;

  return {
    root,
    lightAnchor: { x: 0, y: 0.96, z: 0, color: CYAN_HEX, intensity: 1.25, distance: 3.4 },
    update(dt, now, state) {
      const spd = state && state.work ? 0.0018 : 0.0008;
      globe.rotation.y = now * spd;
      ring1.rotation.z = -now * spd * 1.2;
      ring2.rotation.z = now * spd * 0.85;
      holoGroup.position.y = 0.92 + Math.sin(now * 0.0022) * 0.03;
      bedMat.emissiveIntensity = (state && state.work ? 1.7 : 1.1) + 0.25 * Math.sin(now * 0.003);
    },
  };
}

/** 20. COMPACT DESK TERMINAL (1x1 — tabletop-friendly) */
function buildDeskTerminal(ctx) {
  const { THREE, mats, addBox, addMesh, addScreen } = ctx;
  const root = new THREE.Group();
  addBox(root, 0.42, 0.04, 0.34, mats.chassis, [0, 0.02, 0]);
  addBox(root, 0.40, 0.28, 0.26, mats.metal, [0, 0.18, -0.04]);
  addBox(root, 0.42, 0.026, 0.30, mats.metalLight, [0, 0.33, -0.02]);
  const scr = addScreen('subpanel', { width: 128, height: 96, amber: false });
  addMesh(root, new THREE.PlaneGeometry(0.32, 0.20), scr.material, { pos: [0, 0.19, 0.095], emissive: true });
  addBox(root, 0.36, 0.025, 0.14, mats.panelDark, [0, 0.04, 0.18], [0.16, 0, 0]);
  addBox(root, 0.30, 0.010, 0.08, mats.brass, [0, 0.056, 0.18], [0.16, 0, 0]);
  return {
    root,
    lightAnchor: { x: 0, y: 0.26, z: 0.22, color: CYAN_HEX, intensity: 0.65, distance: 1.8 },
    update(dt, now, state) { scr.redraw(now, state); },
  };
}

/** 21. RETRO ARCADE CABINET (arcade / arcade2, 1x2) */
function buildArcade(ctx, isAlt) {
  const { THREE, mats, addBox, addCyl, addMesh, makeLedMat, addScreen } = ctx;
  const root = new THREE.Group();
  const accent = isAlt ? MAGENTA_HEX : CYAN_HEX;

  // Tall dark-industrial cabinet shell
  addBox(root, 0.78, 1.36, 0.76, mats.chassis, [0, 0.68, -0.04]);
  for (const s of [-1, 1]) {
    addBox(root, 0.045, 1.38, 0.80, mats.metal, [s * 0.39, 0.69, -0.04]);
  }
  // Marquee header
  const marqMat = makeLedMat(accent, 1.8);
  addBox(root, 0.72, 0.16, 0.06, marqMat, [0, 1.24, 0.35], null, { emissive: true });
  // Angled CRT screen
  const scr = addScreen('studio_wave', { width: 160, height: 128, amber: !isAlt });
  addMesh(root, new THREE.PlaneGeometry(0.58, 0.42), scr.material, {
    pos: [0, 0.86, 0.33], rot: [-0.26, 0, 0], emissive: true,
  });
  // Control deck + joystick + glowing buttons
  addBox(root, 0.74, 0.10, 0.32, mats.panelDark, [0, 0.56, 0.44], [0.14, 0, 0]);
  addCyl(root, 0.012, 0.012, 0.09, 6, mats.metalLight, [-0.18, 0.64, 0.46]);
  addMesh(root, new THREE.SphereGeometry(0.028, 8, 8), mats.amberLed, { pos: [-0.18, 0.69, 0.46], emissive: true });
  addCyl(root, 0.024, 0.024, 0.02, 8, mats.cyanLed, [0.10, 0.615, 0.46], null, { emissive: true });
  addCyl(root, 0.024, 0.024, 0.02, 8, mats.magentaLed, [0.19, 0.615, 0.44], null, { emissive: true });
  // Coin door brass accents
  addBox(root, 0.24, 0.28, 0.03, mats.panelDark, [0, 0.26, 0.35]);
  addBox(root, 0.05, 0.04, 0.02, mats.amberLed, [-0.04, 0.32, 0.365], null, { emissive: true });

  return {
    root,
    lightAnchor: { x: 0, y: 1.05, z: 0.48, color: accent, intensity: 0.9, distance: 2.3 },
    update(dt, now, state) {
      scr.redraw(now, state);
      marqMat.emissiveIntensity = (state && state.work ? 2.1 : 1.35) + 0.3 * Math.sin(now * 0.004);
    },
  };
}

/** 22. INDUSTRIAL COFFEE BREWER (1x1 — tabletop-friendly) */
function buildCoffee(ctx) {
  const { THREE, mats, addBox, addCyl, makeLedMat } = ctx;
  const root = new THREE.Group();
  addBox(root, 0.34, 0.05, 0.36, mats.chassis, [0, 0.025, 0]);
  addBox(root, 0.30, 0.34, 0.16, mats.metal, [0, 0.21, -0.09]);
  addBox(root, 0.32, 0.08, 0.32, mats.metalLight, [0, 0.38, -0.01]);
  // Dark glass carafe + brass lid
  addCyl(root, 0.085, 0.095, 0.16, 12, mats.panelDark, [0, 0.13, 0.07]);
  addCyl(root, 0.092, 0.092, 0.02, 12, mats.brass, [0, 0.21, 0.07]);
  // Warm amber brew pilot LED + station mug beside it
  const pilotMat = makeLedMat(AMBER_HEX, 1.6);
  addBox(root, 0.045, 0.02, 0.016, pilotMat, [0.09, 0.38, 0.156], null, { emissive: true });
  addCyl(root, 0.042, 0.038, 0.085, 10, mats.metalLight, [0.24, 0.043, 0.08]);
  addCyl(root, 0.044, 0.044, 0.012, 10, mats.brass, [0.24, 0.084, 0.08]);
  return {
    root,
    lightAnchor: null,
    update(dt, now) { pilotMat.emissiveIntensity = 1.2 + 0.4 * Math.sin(now * 0.003); },
  };
}

/** 23. ARCHIVE BOOKSHELF (scales to localW x 1) */
function buildBookshelf(ctx, localW) {
  const { THREE, mats, addBox, makeLedMat } = ctx;
  const root = new THREE.Group();
  const w = Math.max(0.86, localW - 0.12);
  const d = 0.56;

  // Riveted steel side uprights + back panel + top cap
  addBox(root, 0.06, 1.34, d, mats.chassis, [-w * 0.47, 0.67, 0]);
  addBox(root, 0.06, 1.34, d, mats.chassis, [w * 0.47, 0.67, 0]);
  addBox(root, w, 1.34, 0.045, mats.panelDark, [0, 0.67, -d * 0.46]);
  addBox(root, w + 0.04, 0.045, d + 0.04, mats.metalLight, [0, 1.36, 0]);

  const binderMats = [mats.metal, mats.metalLight, mats.upholstery, mats.brass, mats.foliage];
  const shelfYs = [0.10, 0.42, 0.74, 1.06];
  for (let s = 0; s < shelfYs.length; s++) {
    const sy = shelfYs[s];
    addBox(root, w - 0.08, 0.032, d - 0.06, mats.metal, [0, sy, 0]);
    if (s < 3) {
      const innerW = w - 0.22;
      const count = Math.max(4, Math.floor(innerW * 10));
      const bw = innerW / count;
      for (let b = 0; b < count; b++) {
        if ((b + s * 3) % 7 === 0) continue; // natural shelf gap
        const bh = 0.19 + ((b * 13 + s * 7) % 5) * 0.018;
        const bx = -innerW * 0.5 + (b + 0.5) * bw;
        addBox(root, bw * 0.82, bh, 0.24, binderMats[(b + s) % binderMats.length], [bx, sy + 0.016 + bh * 0.5, 0.04]);
      }
    }
  }
  const stripMat = makeLedMat(AMBER_HEX, 1.2);
  addBox(root, w - 0.24, 0.014, 0.025, stripMat, [0, 1.32, 0.16], null, { emissive: true });

  return { root, lightAnchor: null, update() {} };
}

/** 24. LOUNGE TV / MONITOR CONSOLE (scales to localW x 1) */
function buildTV(ctx, localW) {
  const { THREE, mats, addBox, addMesh, addScreen } = ctx;
  const root = new THREE.Group();
  const w = Math.max(1.5, localW - 0.16);

  // Low armored media credenza
  addBox(root, w, 0.36, 0.58, mats.chassis, [0, 0.18, 0]);
  addBox(root, w + 0.04, 0.035, 0.62, mats.metalLight, [0, 0.375, 0]);
  // Wide monitor housing on pedestal
  addBox(root, 0.26, 0.14, 0.14, mats.metal, [0, 0.45, -0.08]);
  addBox(root, w * 0.92, 0.62, 0.12, mats.chassis, [0, 0.80, -0.06]);
  addBox(root, w * 0.94, 0.035, 0.15, mats.metalLight, [0, 1.12, -0.05]);
  const scr = addScreen('studio_main', { width: 256, height: 144 });
  addMesh(root, new THREE.PlaneGeometry(w * 0.84, 0.50), scr.material, { pos: [0, 0.80, 0.008], emissive: true });

  return {
    root,
    lightAnchor: { x: 0, y: 0.82, z: 0.30, color: CYAN_HEX, intensity: 0.85, distance: 2.6 },
    update(dt, now, state) { scr.redraw(now, state); },
  };
}

/** 25. FLAT-TOP SURFACE TABLES (sidetable, loungetable, longtable, lowtable, glasstable — exact top y = 0.56!) */
function buildSurfaceTable(ctx, localW, localH, isGlass) {
  const { THREE, mats, addBox, addCyl } = ctx;
  const root = new THREE.Group();
  const w = Math.max(0.84, localW - 0.12);
  const d = Math.max(0.76, localH - 0.12);
  const topY = SURFACE_MOUNT_Y;

  // 4 tubular corner legs with brass foot ferrules
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = sx * (w * 0.43);
      const lz = sz * (d * 0.41);
      addCyl(root, 0.028, 0.024, topY - 0.04, 8, mats.chassis, [lx, (topY - 0.04) * 0.5, lz]);
      addCyl(root, 0.026, 0.028, 0.04, 8, mats.brass, [lx, 0.02, lz]);
    }
  }
  // Under-frame perimeter apron + lower cross stretcher
  addBox(root, w * 0.86, 0.04, d * 0.82, mats.panelDark, [0, topY - 0.055, 0]);
  addBox(root, w * 0.82, 0.024, 0.036, mats.metal, [0, 0.16, 0]);

  // Flat top surface strictly ending at y = SURFACE_MOUNT_Y (0.56)!
  if (isGlass) {
    const glassTopMat = ctx.trackMat(new THREE.MeshStandardMaterial({
      color: 0x6ecad8, roughness: 0.22, metalness: 0.12, transparent: true, opacity: 0.42,
    }));
    addBox(root, w, 0.028, d, glassTopMat, [0, topY - 0.014, 0]);
    // Perimeter brass rim framing the glass slab
    addBox(root, w + 0.02, 0.030, 0.03, mats.brass, [0, topY - 0.015, d * 0.5]);
    addBox(root, w + 0.02, 0.030, 0.03, mats.brass, [0, topY - 0.015, -d * 0.5]);
  } else {
    addBox(root, w, 0.036, d, mats.metal, [0, topY - 0.018, 0]);
    addBox(root, w + 0.02, 0.018, 0.025, mats.brass, [0, topY - 0.020, d * 0.5]);
  }

  return { root, lightAnchor: null, update() {} };
}

/** 26. AIRLOCK FLOOR SEAL (1x1) */
function buildAirlock(ctx, doc) {
  const { THREE, mats, addBox, makeLedMat } = ctx;
  const root = new THREE.Group();
  const doorState = doc.door || 'open';
  const col = doorState === 'jammed' ? CRIMSON_HEX : (doorState === 'closed' ? AMBER_HEX : EMERALD_HEX);

  addBox(root, 0.96, 0.035, 0.96, mats.chassis, [0, 0.018, 0]);
  addBox(root, 0.90, 0.015, 0.14, mats.hazard, [0, 0.038, 0.36]);
  addBox(root, 0.90, 0.015, 0.14, mats.hazard, [0, 0.038, -0.36]);
  const stripMat = makeLedMat(col, 1.6);
  addBox(root, 0.72, 0.018, 0.06, stripMat, [0, 0.042, 0], null, { emissive: true });
  for (const s of [-1, 1]) {
    addBox(root, 0.12, 0.24, 0.16, mats.metal, [s * 0.42, 0.14, 0]);
    addBox(root, 0.04, 0.06, 0.18, mats.brass, [s * 0.42, 0.22, 0]);
  }
  return {
    root,
    lightAnchor: { x: 0, y: 0.24, z: 0, color: col, intensity: 0.65, distance: 1.8 },
    update(dt, now) {
      if (doorState === 'jammed') {
        stripMat.emissiveIntensity = 1.2 + 1.2 * Math.abs(Math.sin(now * 0.012));
      }
    },
  };
}

/** 27. FLUSH FLOOR DECALS (flat props: rug, cablerun, hazardpad, vents — y = 0.008) */
function buildFlatDecal(ctx, type, localW, localH) {
  const { THREE, mats, addBox } = ctx;
  const root = new THREE.Group();
  const w = Math.max(0.84, localW - 0.08);
  const d = Math.max(0.84, localH - 0.08);

  if (type === 'hazardpad' || type === 'bridge_deckperimeter') {
    addBox(root, w, 0.010, d, mats.panelDark, [0, 0.005, 0], null, { castShadow: false, receiveShadow: true });
    addBox(root, w, 0.012, 0.12, mats.hazard, [0, 0.006, d * 0.5 - 0.06], null, { castShadow: false, receiveShadow: true });
    addBox(root, w, 0.012, 0.12, mats.hazard, [0, 0.006, -d * 0.5 + 0.06], null, { castShadow: false, receiveShadow: true });
  } else if (type === 'cablerun' || type === 'industrial_cabletray' || type === 'industrial_floorvent') {
    addBox(root, w, 0.014, d * 0.66, mats.chassis, [0, 0.007, 0], null, { castShadow: false, receiveShadow: true });
    addBox(root, w * 0.92, 0.016, 0.06, mats.brass, [0, 0.008, -0.08], null, { castShadow: false, receiveShadow: true });
    addBox(root, w * 0.92, 0.016, 0.06, mats.metalLight, [0, 0.008, 0.08], null, { castShadow: false, receiveShadow: true });
  } else {
    // Woven muted industrial rug with subtle border
    const rugColor = type === 'rug_small' ? 0x4d3a2c : (type === 'rug_large' ? 0x3b2b44 : 0x56282a);
    const rugMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: rugColor, roughness: 0.94, metalness: 0.02 }), true);
    const borderMat = ctx.trackMat(new THREE.MeshStandardMaterial({ color: 0x7a6544, roughness: 0.88, metalness: 0.05 }), false);
    // A full backing plate only 0.002 below the fabric flickers through it
    // when zoomed out. Tile the surface edge-to-edge and batch the four hems.
    const hem = 0.08;
    const innerW = w - 2 * hem, innerD = d - 2 * hem;
    const patch = (width, depth, mat, x, z) =>
      addBox(root, width, 0.014, depth, mat, [x, 0.007, z], null, { castShadow: false, receiveShadow: true });
    patch(innerW, innerD, rugMat, 0, 0);
    for (const side of [-1, 1]) {
      patch(w, hem, borderMat, 0, side * (d - hem) / 2);
      patch(hem, innerD, borderMat, side * (w - hem) / 2, 0);
    }
  }
  return { root, lightAnchor: null, update() {} };
}

/** 28. HYBRID 2D-SPRITE BILLBOARD FALLBACK (manifest-verified PNG cutout on gunmetal plinth, instant crate fallback) */
function buildHybridOrFallback(ctx, type, localW, localH, isDisposedFn) {
  const { THREE, mats, addBox, addMesh, makeLedMat } = ctx;
  const root = new THREE.Group();
  const fallbackHolder = new THREE.Group();
  fallbackHolder.userData.dynamic = true;
  root.add(fallbackHolder);

  const w = Math.max(0.68, localW - 0.18);
  const d = Math.max(0.68, localH - 0.18);
  const h = Math.min(0.92, Math.max(0.58, Math.min(w, d) * 0.78));

  buildIndustrialCrate(ctx, fallbackHolder, w, h, d, [0, 0, 0]);
  const ledMat = makeLedMat(AMBER_HEX, 1.2);
  addBox(fallbackHolder, Math.min(0.24, w * 0.28), 0.05, 0.022, mats.panelDark, [0, h * 0.76, d * 0.46]);
  addBox(fallbackHolder, Math.min(0.14, w * 0.16), 0.022, 0.014, ledMat, [0, h * 0.76, d * 0.474], null, { emissive: true });

  // Asynchronously check projection-correction manifest (NEVER triggers 404 requests!)
  if (typeof window !== 'undefined' && type !== 'crate' && type !== 'boxes' && type !== 'goldcrate') {
    const resolveImageFile = () => {
      // Check already-loaded PropRemaster global first if available
      if (typeof window.PropRemaster !== 'undefined' && typeof window.PropRemaster.viewGeometry === 'function') {
        try {
          const vg = window.PropRemaster.viewGeometry(type, 's');
          if (vg && vg.spec && vg.spec.image) return Promise.resolve(vg.spec.image);
        } catch (_) {}
      }
      return getSpriteManifest().then((mf) => {
        const entry = mf && mf.props && mf.props[type];
        const view = entry && entry.views && entry.views.s;
        return view && view.image ? view.image : null;
      });
    };

    resolveImageFile().then((imgFile) => {
      if (!imgFile || isDisposedFn()) return;
      return loadHybridSpriteTexture(THREE, imgFile).then((loaded) => {
        if (!loaded || isDisposedFn()) return;
        const aspect = loaded.width / Math.max(1, loaded.height);
        const quadW = Math.min(localW * 0.96, Math.max(0.72, localW * 0.90));
        const quadH = Math.min(1.65, Math.max(0.62, quadW / Math.max(0.35, aspect)));

        fallbackHolder.visible = false;

        // Grounded dark-gunmetal plinth under the sprite cutout
        const plinth = new THREE.Group();
        addBox(plinth, Math.max(0.55, localW - 0.14), 0.042, Math.max(0.55, localH - 0.14), mats.chassis, [0, 0.021, 0]);
        addBox(plinth, Math.max(0.48, localW - 0.22), 0.012, Math.max(0.48, localH - 0.22), mats.brass, [0, 0.045, 0]);

        const spriteMat = ctx.trackMat(new THREE.MeshStandardMaterial({
          map: loaded.tex,
          alphaTest: 0.45,
          roughness: 0.62,
          metalness: 0.18,
          side: THREE.DoubleSide,
        }), true);
        addMesh(plinth, new THREE.PlaneGeometry(quadW, quadH), spriteMat, {
          pos: [0, 0.045 + quadH * 0.48, 0],
          rot: [-0.18, 0, 0],
        });
        root.add(plinth);
      });
    }).catch(() => {});
  }

  return {
    root,
    lightAnchor: null,
    update(dt, now, state) {
      const work = !!(state && state.work);
      ledMat.emissiveIntensity = work ? (1.4 + 0.6 * Math.sin(now * 0.008)) : 0.75;
    },
  };
}

/* ---------- BufferGeometryUtils Static Sub-Mesh Geometry Batcher (Phase 4) ---------- */

function normalizeForMerge(THREE, geo, matrix) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(matrix);
  if (!g.attributes.normal) g.computeVertexNormals();
  const posAttr = g.attributes.position;
  if (!posAttr) { g.dispose(); return null; }
  const count = posAttr.count;
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Keep strictly { position, normal, uv } so mergeGeometries never rejects attribute mismatches
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  return g;
}

function batchStaticPropMeshes(THREE, targetRoot, ctx) {
  if (!targetRoot || !ctx) return;
  const { propId, type, trackGeo } = ctx;

  targetRoot.updateMatrixWorld(true);
  const invRoot = targetRoot.matrixWorld.clone().invert();
  const buckets = new Map();
  const toRemove = [];

  function collect(node) {
    if (!node) return;
    if (node !== targetRoot && node.userData && node.userData.dynamic) return;
    if (node.isMesh && node.geometry && node.material && !Array.isArray(node.material)) {
      const key = `${node.material.uuid}|${node.castShadow ? 1 : 0}|${node.receiveShadow ? 1 : 0}`;
      let list = buckets.get(key);
      if (!list) {
        list = { mat: node.material, castShadow: node.castShadow, receiveShadow: node.receiveShadow, meshes: [] };
        buckets.set(key, list);
      }
      list.meshes.push(node);
      return;
    }
    const children = node.children;
    for (let i = 0; i < children.length; i++) collect(children[i]);
  }
  collect(targetRoot);

  const relMat = new THREE.Matrix4();
  for (const bucket of buckets.values()) {
    if (bucket.meshes.length < 2) continue;
    const geos = [];
    for (const m of bucket.meshes) {
      relMat.multiplyMatrices(invRoot, m.matrixWorld);
      const norm = normalizeForMerge(THREE, m.geometry, relMat);
      if (!norm) continue;
      geos.push(norm);
      toRemove.push(m);
    }
    if (geos.length < 2) {
      for (const g of geos) g.dispose();
      continue;
    }

    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    trackGeo(merged);

    const mesh = new THREE.Mesh(merged, bucket.mat);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    mesh.userData = { propId, propType: type, isProp: true, batched: true };
    targetRoot.add(mesh);
  }

  for (const m of toRemove) {
    if (m.parent) m.parent.remove(m);
    if (m.geometry) { try { m.geometry.dispose(); } catch (_) {} }
  }
}

/* ---------- Public Factory ---------- */

export function createProp3D(THREE, propDoc, matLib) {
  const doc = propDoc || {};
  const propId = doc.id || '';
  const type = doc.t || doc.type || 'crate';
  const w = Math.max(1, doc.w || 1);
  const h = Math.max(1, doc.h || 1);
  const r = ((doc.r | 0) % 4 + 4) % 4;
  const isFlat = !!doc.flat || FLAT_PROP_TYPES.has(type);
  const isSurfaceMounted = doc.mount === 'surface' && !isFlat;
  // In WorldModel, w/h on doc are effective turned dims; recover canonical local dims before yaw
  const localW = (r % 2 === 1) ? h : w;
  const localH = (r % 2 === 1) ? w : h;

  const ctx = createPropContext(THREE, doc, matLib);
  let disposed = false;

  const group = new THREE.Group();
  group.name = `prop_${type}_${propId || 'anon'}`;
  group.position.set((doc.x || 0) + w * 0.5, 0, (doc.y || 0) + h * 0.5);
  group.rotation.y = -r * (Math.PI / 2);
  group.userData = { propId, propType: type, isProp: true, w, h, r };

  let built;
  if (isFlat) {
    built = buildFlatDecal(ctx, type, localW, localH);
  } else {
    switch (type) {
      case 'desk':
      case 'desk2':
      case 'pixelrig':
        built = buildDesk(ctx, localW, localH);
        break;
      case 'console':
      case 'consoleL':
      case 'bench':
        built = buildConsoleBank(ctx, localW);
        break;
      case 'war_intelcab':
      case 'safe':
      case 'vault':
      case 'rack':
        built = buildIntelCab(ctx);
        break;
      case 'gigs_servercart':
      case 'bridge_relaystack':
      case 'core':
        built = buildServerCart(ctx);
        break;
      case 'comms_dish':
      case 'comms_uplink':
      case 'comms_beacon':
        built = buildCommsDish(ctx);
        break;
      case 'workbench':
        built = buildWorkbench(ctx, localW);
        break;
      case 'studio':
        built = buildStudio(ctx);
        break;
      case 'plant':
      case 'tallplant':
      case 'monstera':
        built = buildPlant(ctx);
        break;
      case 'bay':
        built = buildBay(ctx);
        break;
      case 'filter':
        built = buildFilterArch(ctx);
        break;
      case 'splitter':
      case 'merger':
      case 'joiner':
      case 'loop':
        built = buildFlowManifold(ctx, type);
        break;
      case 'missionboard':
        built = buildMissionBoard(ctx, localW);
        break;
      case 'trophycase':
        built = buildTrophyCase(ctx, localW, localH);
        break;
      case 'connector_portal':
      case 'plugin_terminal':
        built = buildConnectorPortal(ctx, doc);
        break;
      case 'bigscreen':
        built = buildBigScreen(ctx, localW);
        break;
      case 'holotable':
      case 'bridge_tacticaltable':
      case 'wartable':
        built = buildHoloTable(ctx, localW, localH);
        break;
      case 'deskterminal':
        built = buildDeskTerminal(ctx);
        break;
      case 'arcade':
        built = buildArcade(ctx, false);
        break;
      case 'arcade2':
        built = buildArcade(ctx, true);
        break;
      case 'coffee':
        built = buildCoffee(ctx);
        break;
      case 'bookshelf':
      case 'shelf':
        built = buildBookshelf(ctx, localW);
        break;
      case 'tv':
        built = buildTV(ctx, localW);
        break;
      case 'sidetable':
      case 'loungetable':
      case 'longtable':
      case 'lowtable':
      case 'industrial_roundtable':
        built = buildSurfaceTable(ctx, localW, localH, false);
        break;
      case 'glasstable':
        built = buildSurfaceTable(ctx, localW, localH, true);
        break;
      case 'airlock':
        built = buildAirlock(ctx, doc);
        break;
      case 'chair':
      case 'stool':
        built = buildStandaloneChair(ctx);
        break;
      case 'couch':
      case 'industrial_bench':
      case 'booth':
        built = buildCouch(ctx, localW, localH);
        break;
      case 'intake':
        built = buildWorkflowChute(ctx, false);
        break;
      case 'outbox':
        built = buildWorkflowChute(ctx, true);
        break;
      case 'bunk':
      case 'bed':
        built = buildBunk(ctx, localW, localH);
        break;
      default:
        built = buildHybridOrFallback(ctx, type, localW, localH, () => disposed);
        break;
    }
  }

  // Batch static same-material structural geometry inside this prop (cuts draw calls ~5x!)
  batchStaticPropMeshes(THREE, built.root, ctx);

  // Lift tabletop-mounted props cleanly onto exact table surface height!
  if (isSurfaceMounted) {
    built.root.position.y = SURFACE_MOUNT_Y;
  }

  group.add(built.root);
  const { reticle } = buildHighlightReticle(ctx, group, localW, localH);
  if (isSurfaceMounted) reticle.position.y = SURFACE_MOUNT_Y + 0.012;

  // Expanding phosphor pulse ring for capability tool_call bursts (hidden when idle)
  const pulseBaseR = Math.max(localW, localH) * 0.52 + 0.08;
  const pulseRingMat = ctx.trackMat(new THREE.MeshBasicMaterial({
    color: CYAN_HEX,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  }));
  const pulseRing = ctx.addMesh(group, new THREE.RingGeometry(pulseBaseR * 0.84, pulseBaseR, 32), pulseRingMat, {
    pos: [0, isSurfaceMounted ? SURFACE_MOUNT_Y + 0.014 : 0.016, 0],
    rot: [-Math.PI / 2, 0, 0],
    emissive: true,
  });
  pulseRing.visible = false;

  let highlighted = false;
  let pulseLevel = 0;
  let pulsePhase = 0;
  const hiColor = new THREE.Color(0x1b6d7c);
  const pulseColor = new THREE.Color(CYAN_HEX);
  const tmpEmissive = new THREE.Color();

  function applyChassisTint() {
    const pAmt = Math.max(0, Math.min(1, pulseLevel));
    for (const item of ctx.highlightTargets) {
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
    const val = typeof intensity === 'number' ? Math.max(0, Math.min(1, intensity)) : (intensity ? 1 : 0);
    if (color != null) pulseColor.set(color);
    else pulseColor.setHex(CYAN_HEX);
    if (val > pulseLevel) pulsePhase = 0;
    pulseLevel = val;
    if (pulseLevel <= 0.01) {
      pulseRing.visible = false;
    } else {
      pulseRing.visible = true;
      pulseRingMat.color.copy(pulseColor);
    }
    applyChassisTint();
  }

  function update(dt, now, state) {
    const tNow = typeof now === 'number' ? now : 0;
    const tDt = typeof dt === 'number' ? dt : 0.016;
    const st = state || {};

    // Support declarative state.pulsed from FrameSnapshot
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
      const scale = 0.85 + wave * 0.52;
      pulseRing.visible = true;
      pulseRing.scale.set(scale, scale, 1);
      pulseRingMat.opacity = Math.max(0, (1 - wave) * 0.82 * pulseLevel);
      applyChassisTint();
    } else if (pulseRing.visible) {
      pulseRing.visible = false;
      applyChassisTint();
    }

    if (built && typeof built.update === 'function') {
      built.update(tDt, tNow, st);
    }
  }

  function dispose() {
    disposed = true;
    ctx.dispose();
  }

  const lightAnchor = built.lightAnchor
    ? {
        ...built.lightAnchor,
        y: built.lightAnchor.y + (isSurfaceMounted ? SURFACE_MOUNT_Y : 0),
      }
    : null;

  return {
    group,
    propId,
    type,
    lightAnchor,
    seatAnchor: built.seatAnchor || null,
    update,
    setHighlight,
    setPulse,
    dispose,
  };
}
