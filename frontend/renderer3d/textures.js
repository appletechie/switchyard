/**
 * Switchyard 3D Procedural PBR Material Library
 *
 * Canvas-baked dark-industrial PBR textures (albedo, tangent-space normal,
 * roughness, metalness) anchored to docs/station-remaster/DIRECTION.md and
 * docs/station-remaster/bridge-reference.png:
 *   - Near-black gunmetal & charcoal armored deck plates (#1a1e26–#282e3a)
 *   - Ribbed/panelled bulkheads, brushed dark & cool steel, aged brass (#c89646)
 *   - Worn diagonal caution hazard striping
 *   - Bounded cyan (#4ecedd) and amber (#f2b354) phosphor displays & diffusers
 *
 * Pure ES module; takes `THREE` as an argument so it stays path-agnostic.
 */

const PALETTE = Object.freeze({
  gunmetalDeep: '#141820',
  gunmetal: '#1d222c',
  gunmetalMid: '#252b37',
  charcoalDeck: '#212630',
  steelDark: '#303744',
  steelLight: '#606c7d',
  brass: '#c89646',
  hazardAmber: '#cfa042',
  hazardDark: '#191d25',
  cyanPhosphor: '#4ecedd',
  amberPhosphor: '#f2b354',
  lampWarmCore: '#ffefc8',
  lampCyanCore: '#dcfbff',
  foliageBase: '#315237',
});

// Maps all 28 Switchyard WorldModel FLOOR_MATERIALS onto distinct procedural bakers.
const FLOOR_FAMILY_MAP = Object.freeze({
  plate: 'plate',
  alloy: 'plate',
  flightdeck: 'plate',
  habitat: 'plate',
  maggrid: 'plate',
  spine: 'spine',
  panel: 'panel',
  tread: 'tread',
  treadway: 'tread',
  diamond: 'tread',
  cargo: 'tread',
  runner: 'tread',
  grate: 'grate',
  meshway: 'grate',
  slotted: 'grate',
  tile: 'tile',
  ceramic: 'tile',
  octile: 'tile',
  lunar: 'tile',
  terrazzo: 'tile',
  resin: 'resin',
  rubber: 'resin',
  hex: 'hex',
  soft: 'soft',
  plank: 'plank',
  parquet: 'plank',
  basalt: 'basalt',
  turf: 'turf',
});

const FLOOR_DEFAULT_HEX = Object.freeze({
  plate: '#282e3a',
  spine: '#252b36',
  panel: '#242c39',
  tread: '#2e2926',
  grate: '#1e222a',
  tile: '#2f353b',
  resin: '#262b33',
  hex: '#2a3038',
  soft: '#28362c',
  plank: '#3b2b20',
  basalt: '#2c2e33',
  turf: '#2c3d24',
});

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp255(v) {
  return v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0;
}

function parseHex(hex, fallback = '#252b37') {
  if (typeof hex === 'number' && Number.isFinite(hex)) {
    return {
      r: (hex >>> 16) & 255,
      g: (hex >>> 8) & 255,
      b: hex & 255,
    };
  }
  let s = typeof hex === 'string' ? hex.trim() : '';
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s)) s = fallback;
  let body = s.slice(1);
  if (body.length === 3) {
    body = body[0] + body[0] + body[1] + body[1] + body[2] + body[2];
  }
  const n = parseInt(body, 16);
  return { r: (n >>> 16) & 255, g: (n >>> 8) & 255, b: n & 255 };
}

function normalizeHex(hex, fallback) {
  const { r, g, b } = parseHex(hex, fallback);
  return (
    '#' +
    r.toString(16).padStart(2, '0') +
    g.toString(16).padStart(2, '0') +
    b.toString(16).padStart(2, '0')
  );
}

function rgba(r, g, b, a = 1) {
  return `rgba(${clamp255(r)},${clamp255(g)},${clamp255(b)},${a})`;
}

function makeCanvas(w, h) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  return null;
}

/**
 * Generates a seamlessly tileable periodic smooth value-noise field in [0, 1].
 */
function tileableValueNoise(size, freq, seed) {
  const rand = mulberry32(seed);
  const grid = new Float32Array(freq * freq);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();

  const out = new Float32Array(size * size);
  const scale = freq / size;
  for (let y = 0; y < size; y++) {
    const gy = y * scale;
    const y0 = Math.floor(gy) % freq;
    const y1 = (y0 + 1) % freq;
    const ty = gy - Math.floor(gy);
    const sy = ty * ty * (3 - 2 * ty);
    const row0 = y0 * freq;
    const row1 = y1 * freq;
    const outRow = y * size;
    for (let x = 0; x < size; x++) {
      const gx = x * scale;
      const x0 = Math.floor(gx) % freq;
      const x1 = (x0 + 1) % freq;
      const tx = gx - Math.floor(gx);
      const sx = tx * tx * (3 - 2 * tx);

      const a = grid[row0 + x0];
      const b = grid[row0 + x1];
      const c = grid[row1 + x0];
      const d = grid[row1 + x1];
      const ab = a + (b - a) * sx;
      const cd = c + (d - c) * sx;
      out[outRow + x] = ab + (cd - ab) * sy;
    }
  }
  return out;
}

/**
 * Seamlessly tileable multi-octave fBm in [0, 1].
 */
function tileableFbm(size, baseFreq, octaves, seed) {
  const acc = new Float32Array(size * size);
  let amp = 0.5;
  let ampSum = 0;
  let freq = baseFreq;
  for (let o = 0; o < octaves; o++) {
    const layer = tileableValueNoise(size, Math.min(size, freq), seed + o * 1013);
    for (let i = 0; i < acc.length; i++) acc[i] += layer[i] * amp;
    ampSum += amp;
    amp *= 0.5;
    freq *= 2;
  }
  const inv = 1 / (ampSum || 1);
  for (let i = 0; i < acc.length; i++) acc[i] *= inv;
  return acc;
}

/**
 * Generates seamless directional brushed streaks along X (or Y when vertical=true).
 */
function brushedField(size, seed, vertical = false) {
  const rand = mulberry32(seed);
  const lineBase = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    lineBase[i] = 0.5 + (rand() - 0.5) * 0.65;
  }
  // Light 3-tap blur across lines so streaks don't alias harshly.
  const smoothLine = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const prev = lineBase[(i - 1 + size) % size];
    const next = lineBase[(i + 1) % size];
    smoothLine[i] = prev * 0.2 + lineBase[i] * 0.6 + next * 0.2;
  }
  const grain = tileableValueNoise(size, Math.max(8, size >> 4), seed + 79);
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const band = vertical ? smoothLine[x] : smoothLine[y];
      out[idx] = clamp(band * 0.72 + grain[idx] * 0.28, 0, 1);
    }
  }
  return out;
}

/**
 * Converts a tileable [0, 1] heightmap into a tangent-space RGB normal map canvas.
 * Matches Three.js OpenGL normal convention (flipY = true on CanvasTexture):
 *   +X right => nx = -dh/dx
 *   +V up (decreasing canvas y) => ny = +dh/dy
 */
function heightToNormalImageData(height, size, strength) {
  const data = new Uint8ClampedArray(size * size * 4);
  const mask = size - 1;
  const isPow2 = (size & mask) === 0;
  const at = isPow2
    ? (x, y) => height[((y & mask) * size) + (x & mask)]
    : (x, y) => height[((((y % size) + size) % size) * size) + (((x % size) + size) % size)];

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const p = (row + x) * 4;
      data[p] = clamp255((nx * 0.5 + 0.5) * 255);
      data[p + 1] = clamp255((ny * 0.5 + 0.5) * 255);
      data[p + 2] = clamp255((nz * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }
  return data;
}

function scalarToImageData(field, size) {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < field.length; i++) {
    const v = clamp255(field[i] * 255);
    const p = i * 4;
    data[p] = v;
    data[p + 1] = v;
    data[p + 2] = v;
    data[p + 3] = 255;
  }
  return data;
}

function imageDataToTexture(THREE, rgbaBytes, w, h, opts, track) {
  const surf = makeCanvas(w, h);
  let tex;
  if (surf) {
    const img = surf.ctx.createImageData(w, h);
    img.data.set(rgbaBytes);
    surf.ctx.putImageData(img, 0, 0);
    tex = new THREE.CanvasTexture(surf.canvas);
  } else {
    // Headless Node fallback without DOM canvas.
    tex = new THREE.DataTexture(rgbaBytes, w, h, THREE.RGBAFormat);
  }
  return finalizeTexture(THREE, tex, opts, track);
}

function canvasToTexture(THREE, canvas, opts, track) {
  const tex = new THREE.CanvasTexture(canvas);
  return finalizeTexture(THREE, tex, opts, track);
}

function finalizeTexture(THREE, tex, opts, track) {
  const {
    srgb = false,
    clampEdges = false,
    anisotropy = 8,
    mipmaps = true,
  } = opts || {};

  tex.colorSpace = srgb
    ? (THREE.SRGBColorSpace || 'srgb')
    : (THREE.NoColorSpace !== undefined ? THREE.NoColorSpace : '');
  const wrap = clampEdges ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = mipmaps;
  tex.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  if (track) track.add(tex);
  return tex;
}

function makeFallbackSolidTexture(THREE, hex, opts, track) {
  const { r, g, b } = parseHex(hex, '#808080');
  const bytes = new Uint8Array([r, g, b, 255]);
  const tex = new THREE.DataTexture(bytes, 1, 1, THREE.RGBAFormat);
  return finalizeTexture(THREE, tex, opts, track);
}

/**
 * Draws a rivet/bolt depression + raised hex head directly into height/albedo/roughness/metalness.
 */
function stampRivet(fields, size, cx, cy, radius, tint) {
  const { h, rBuf, gBuf, bBuf, rough, metal } = fields;
  const rOut = radius + 2;
  for (let dy = -rOut; dy <= rOut; dy++) {
    const y = (cy + dy + size) % size;
    const row = y * size;
    for (let dx = -rOut; dx <= rOut; dx++) {
      const dist = Math.hypot(dx, dy);
      if (dist > rOut) continue;
      const x = (cx + dx + size) % size;
      const i = row + x;
      if (dist > radius) {
        // Recessed pocket around fastener
        h[i] = Math.min(h[i], 0.18);
        rBuf[i] *= 0.58;
        gBuf[i] *= 0.58;
        bBuf[i] *= 0.58;
        rough[i] = Math.max(rough[i], 0.85);
        metal[i] = Math.min(metal[i], 0.25);
      } else if (dist > radius * 0.42) {
        // Raised chamfered fastener cap
        h[i] = Math.max(h[i], 0.78);
        rBuf[i] = tint.r * 1.18;
        gBuf[i] = tint.g * 1.18;
        bBuf[i] = tint.b * 1.22;
        rough[i] = 0.34;
        metal[i] = 0.86;
      } else {
        // Center hex socket indentation
        h[i] = 0.32;
        rBuf[i] = tint.r * 0.48;
        gBuf[i] = tint.g * 0.48;
        bBuf[i] = tint.b * 0.52;
        rough[i] = 0.78;
        metal[i] = 0.45;
      }
    }
  }
}

/**
 * Helper to create coordinated RGBA + height + roughness + metalness float buffers.
 */
function createPbrBuffers(size, baseRgb, baseRough, baseMetal, baseHeight = 0.58) {
  const len = size * size;
  const h = new Float32Array(len);
  const rBuf = new Float32Array(len);
  const gBuf = new Float32Array(len);
  const bBuf = new Float32Array(len);
  const rough = new Float32Array(len);
  const metal = new Float32Array(len);
  h.fill(baseHeight);
  rBuf.fill(baseRgb.r);
  gBuf.fill(baseRgb.g);
  bBuf.fill(baseRgb.b);
  rough.fill(baseRough);
  metal.fill(baseMetal);
  return { size, h, rBuf, gBuf, bBuf, rough, metal };
}

function packAlbedoBytes(buf) {
  const { size, rBuf, gBuf, bBuf } = buf;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < rBuf.length; i++) {
    const p = i * 4;
    data[p] = clamp255(rBuf[i]);
    data[p + 1] = clamp255(gBuf[i]);
    data[p + 2] = clamp255(bBuf[i]);
    data[p + 3] = 255;
  }
  return data;
}

function bakeBuffersToMaps(THREE, buf, normalStrength, anisotropy, track) {
  const { size, h, rough, metal } = buf;
  const map = imageDataToTexture(
    THREE,
    packAlbedoBytes(buf),
    size,
    size,
    { srgb: true, anisotropy },
    track
  );
  const normalMap = imageDataToTexture(
    THREE,
    heightToNormalImageData(h, size, normalStrength),
    size,
    size,
    { srgb: false, anisotropy },
    track
  );
  const roughnessMap = imageDataToTexture(
    THREE,
    scalarToImageData(rough, size),
    size,
    size,
    { srgb: false, anisotropy },
    track
  );
  const metalnessMap = imageDataToTexture(
    THREE,
    scalarToImageData(metal, size),
    size,
    size,
    { srgb: false, anisotropy },
    track
  );
  return { map, normalMap, roughnessMap, metalnessMap };
}

/**
 * Stamps a recessed seam groove with bright worn bevel lips on both sides.
 */
function carveSeam(buf, x, y, depth = 0.08, bevel = 0) {
  const { size, h, rBuf, gBuf, bBuf, rough, metal } = buf;
  const i = y * size + x;
  if (bevel === 0) {
    h[i] = Math.min(h[i], depth);
    rBuf[i] *= 0.34;
    gBuf[i] *= 0.34;
    bBuf[i] *= 0.37;
    rough[i] = Math.max(rough[i], 0.88);
    metal[i] = Math.min(metal[i], 0.16);
  } else {
    // Subtle worn chamfer highlight along seam rim
    h[i] = Math.max(h[i], 0.66);
    const lift = 1 + bevel * 0.22;
    rBuf[i] = Math.min(255, rBuf[i] * lift + 5 * bevel);
    gBuf[i] = Math.min(255, gBuf[i] * lift + 6 * bevel);
    bBuf[i] = Math.min(255, bBuf[i] * lift + 8 * bevel);
    rough[i] = Math.min(rough[i], 0.38);
    metal[i] = Math.max(metal[i], 0.78);
  }
}

/**
 * Bakes the hero dark-industrial deck plate texture (512x512, 2x2 modular bays).
 * Inspired directly by bridge-reference.png: charcoal gunmetal plates, recessed
 * seams, corner bolts, one recessed drainage louver grate, restrained warm dust
 * patina and worn cool-steel bevel lips.
 */
function bakeHeroDeck(THREE, anisotropy, track) {
  const size = 512;
  const base = parseHex(PALETTE.charcoalDeck);
  const buf = createPbrBuffers(size, base, 0.60, 0.52, 0.58);
  const fbm = tileableFbm(size, 8, 4, 101);
  const micro = tileableFbm(size, 32, 2, 202);
  const wear = tileableFbm(size, 16, 3, 303);
  const half = size >> 1;

  // Per-plate subtle tonal shift so the 2x2 grid reads as independent bolted plates.
  const plateShift = [0.96, 1.04, 1.02, 0.94];

  for (let y = 0; y < size; y++) {
    const py = y < half ? 0 : 1;
    const ly = y % half;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const px = x < half ? 0 : 1;
      const lx = x % half;
      const i = row + x;

      const shift = plateShift[py * 2 + px];
      const n = (fbm[i] - 0.5) * 0.16 + (micro[i] - 0.5) * 0.08;
      const m = shift + n;

      buf.rBuf[i] = base.r * m;
      buf.gBuf[i] = base.g * m;
      buf.bBuf[i] = base.b * (m + 0.015);
      buf.h[i] = 0.58 + (micro[i] - 0.5) * 0.03;
      buf.rough[i] = clamp(0.58 + (fbm[i] - 0.5) * 0.22 + (micro[i] - 0.5) * 0.08, 0.36, 0.84);
      buf.metal[i] = clamp(0.52 + (0.5 - fbm[i]) * 0.16, 0.32, 0.72);

      // Subtle warm industrial patina dust specks near edges (very restrained)
      const edgeDist = Math.min(lx, half - 1 - lx, ly, half - 1 - ly);
      if (edgeDist < 22 && wear[i] > 0.69) {
        const w = (wear[i] - 0.69) * 2.2 * (1 - edgeDist / 22);
        buf.rBuf[i] += 26 * w;
        buf.gBuf[i] += 18 * w;
        buf.bBuf[i] += 6 * w;
        buf.rough[i] = clamp(buf.rough[i] + 0.22 * w, 0.4, 0.92);
        buf.metal[i] = clamp(buf.metal[i] - 0.28 * w, 0.12, 0.75);
      }

      // Main 2x2 recessed plate seams + bevel lips
      if (edgeDist <= 2) {
        carveSeam(buf, x, y, 0.06, 0);
      } else if (edgeDist <= 5) {
        carveSeam(buf, x, y, 0.58, (6 - edgeDist) * 0.45);
      }

      // Subtle inner inset service sub-frame on each plate
      if (
        (lx >= 28 && lx <= half - 29 && (ly === 28 || ly === half - 29)) ||
        (ly >= 28 && ly <= half - 29 && (lx === 28 || lx === half - 29))
      ) {
        buf.h[i] = 0.42;
        buf.rBuf[i] *= 0.74;
        buf.gBuf[i] *= 0.74;
        buf.bBuf[i] *= 0.76;
        buf.rough[i] = 0.76;
      }

      // Recessed rectangular floor grate panel in quadrant (1, 1) — echoes bridge-reference.png
      if (px === 1 && py === 1 && lx >= 44 && lx <= 128 && ly >= 44 && ly <= 128) {
        const gx = lx - 44;
        const gy = ly - 44;
        const border = gx < 4 || gx > 80 || gy < 4 || gy > 80;
        if (border) {
          buf.h[i] = 0.46;
          buf.rBuf[i] *= 0.85;
          buf.gBuf[i] *= 0.85;
          buf.bBuf[i] *= 0.88;
          buf.rough[i] = 0.48;
          buf.metal[i] = 0.72;
        } else {
          const sx = gx % 14;
          const sy = gy % 14;
          if (sx >= 4 && sx <= 10 && sy >= 4 && sy <= 10) {
            // Deep sub-deck grate slot
            buf.h[i] = 0.04;
            buf.rBuf[i] = 8;
            buf.gBuf[i] = 10;
            buf.bBuf[i] = 13;
            buf.rough[i] = 0.94;
            buf.metal[i] = 0.08;
          } else {
            // Raised steel grate bar
            buf.h[i] = 0.64;
            buf.rBuf[i] *= 1.12;
            buf.gBuf[i] *= 1.14;
            buf.bBuf[i] *= 1.18;
            buf.rough[i] = 0.40;
            buf.metal[i] = 0.80;
          }
        }
      }
    }
  }

  // Corner hex bolts in each of the 4 deck plates
  const rivetTint = { r: base.r + 14, g: base.g + 16, b: base.b + 20 };
  for (let py = 0; py < 2; py++) {
    for (let px = 0; px < 2; px++) {
      const ox = px * half;
      const oy = py * half;
      for (const [rx, ry] of [
        [16, 16],
        [half - 17, 16],
        [16, half - 17],
        [half - 17, half - 17],
      ]) {
        stampRivet(buf, size, ox + rx, oy + ry, 4, rivetTint);
      }
    }
  }

  return bakeBuffersToMaps(THREE, buf, 2.2, anisotropy, track);
}

/**
 * Bakes a neutral-luminance (mean ~0.82) tileable deck PBR set for a floor family,
 * designed to be multiplied cleanly by `material.color` in `floorMatFor(matId, baseHex)`.
 */
function bakeFloorFamily(THREE, family, anisotropy, track) {
  const size = 256;
  const neutral = { r: 212, g: 214, b: 218 };
  const buf = createPbrBuffers(size, neutral, 0.60, 0.50, 0.58);
  const fbm = tileableFbm(size, 8, 4, 400 + family.charCodeAt(0) * 17 + family.length * 31);
  const micro = tileableFbm(size, 24, 2, 900 + family.charCodeAt(0) * 13);

  const half = size >> 1;

  if (family === 'plate' || family === 'spine' || family === 'panel') {
    const plateShift = [0.96, 1.03, 1.01, 0.95];
    for (let y = 0; y < size; y++) {
      const py = y < half ? 0 : 1;
      const ly = y % half;
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const px = x < half ? 0 : 1;
        const lx = x % half;
        const i = row + x;
        const m = plateShift[py * 2 + px] + (fbm[i] - 0.5) * 0.14 + (micro[i] - 0.5) * 0.06;
        buf.rBuf[i] = neutral.r * m;
        buf.gBuf[i] = neutral.g * m;
        buf.bBuf[i] = neutral.b * m;
        buf.h[i] = 0.58 + (micro[i] - 0.5) * 0.03;
        buf.rough[i] = clamp(0.56 + (fbm[i] - 0.5) * 0.22, 0.36, 0.84);
        buf.metal[i] = clamp(0.52 + (0.5 - fbm[i]) * 0.14, 0.34, 0.74);

        const edgeDist =
          family === 'panel'
            ? Math.min(x, size - 1 - x, ly, half - 1 - ly)
            : Math.min(lx, half - 1 - lx, ly, half - 1 - ly);

        if (edgeDist <= 1) {
          carveSeam(buf, x, y, 0.08, 0);
        } else if (edgeDist <= 3) {
          carveSeam(buf, x, y, 0.58, (4 - edgeDist) * 0.45);
        }

        // Spine: central recessed conduit runner band along X
        if (family === 'spine' && y >= half - 18 && y <= half + 18) {
          const dy = Math.abs(y - half);
          if (dy === 18 || dy === 17) {
            carveSeam(buf, x, y, 0.14, 0);
          } else if (dy <= 14) {
            const rib = (x % 16) < 4;
            buf.h[i] = rib ? 0.64 : 0.44;
            const k = rib ? 1.06 : 0.82;
            buf.rBuf[i] *= k;
            buf.gBuf[i] *= k;
            buf.bBuf[i] *= k;
            buf.rough[i] = rib ? 0.42 : 0.72;
            buf.metal[i] = rib ? 0.74 : 0.42;
          }
        }

        // Panel: crisp inset telemetry deck border
        if (family === 'panel' && (lx === 14 || lx === half - 15 || ly === 14 || ly === half - 15)) {
          buf.h[i] = 0.46;
          buf.rBuf[i] *= 0.78;
          buf.gBuf[i] *= 0.78;
          buf.bBuf[i] *= 0.80;
          buf.rough[i] = 0.72;
        }
      }
    }
    for (let py = 0; py < 2; py++) {
      for (let px = 0; px < 2; px++) {
        const ox = px * half;
        const oy = py * half;
        for (const [rx, ry] of [
          [10, 10],
          [half - 11, 10],
          [10, half - 11],
          [half - 11, half - 11],
        ]) {
          stampRivet(buf, size, ox + rx, oy + ry, 2, neutral);
        }
      }
    }
  } else if (family === 'tread') {
    for (let y = 0; y < size; y++) {
      const ly = y % half;
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const lx = x % half;
        const i = row + x;
        const m = 0.92 + (fbm[i] - 0.5) * 0.14;
        buf.rBuf[i] = neutral.r * m;
        buf.gBuf[i] = neutral.g * m;
        buf.bBuf[i] = neutral.b * m;
        buf.h[i] = 0.48;
        buf.rough[i] = clamp(0.62 + (fbm[i] - 0.5) * 0.16, 0.44, 0.84);
        buf.metal[i] = 0.62;

        // Alternating 45° diamond tread lugs
        const cellX = Math.floor(x / 16);
        const cellY = Math.floor(y / 16);
        const cx = (x % 16) - 8;
        const cy = (y % 16) - 8;
        const alt = (cellX + cellY) & 1;
        const u = alt ? (cx + cy) * 0.7071 : (cx - cy) * 0.7071;
        const v = alt ? (cy - cx) * 0.7071 : (cx + cy) * 0.7071;
        const lug = Math.abs(u) / 5.4 + Math.abs(v) / 2.2;
        if (lug < 1.0) {
          const ridge = 1 - lug;
          buf.h[i] = 0.52 + ridge * 0.40;
          const lift = 1 + ridge * 0.24;
          buf.rBuf[i] = Math.min(255, buf.rBuf[i] * lift);
          buf.gBuf[i] = Math.min(255, buf.gBuf[i] * lift);
          buf.bBuf[i] = Math.min(255, buf.bBuf[i] * lift);
          buf.rough[i] = 0.34 + lug * 0.18;
          buf.metal[i] = 0.84;
        }

        const edgeDist = Math.min(lx, half - 1 - lx, ly, half - 1 - ly);
        if (edgeDist <= 1) carveSeam(buf, x, y, 0.08, 0);
      }
    }
  } else if (family === 'grate') {
    for (let y = 0; y < size; y++) {
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const i = row + x;
        const frame = x < 6 || x >= size - 6 || y < 6 || y >= size - 6 ||
          Math.abs(x - half) < 4 || Math.abs(y - half) < 4;
        const gx = x % 16;
        const gy = y % 16;
        const bar = frame || gx < 4 || gy < 4;
        if (bar) {
          const m = 0.98 + (fbm[i] - 0.5) * 0.12;
          buf.rBuf[i] = neutral.r * m;
          buf.gBuf[i] = neutral.g * m;
          buf.bBuf[i] = neutral.b * m;
          buf.h[i] = frame ? 0.76 : 0.68;
          buf.rough[i] = clamp(0.38 + (fbm[i] - 0.5) * 0.14, 0.26, 0.58);
          buf.metal[i] = 0.84;
        } else {
          buf.rBuf[i] = 28;
          buf.gBuf[i] = 30;
          buf.bBuf[i] = 34;
          buf.h[i] = 0.04;
          buf.rough[i] = 0.95;
          buf.metal[i] = 0.08;
        }
      }
    }
  } else if (family === 'tile') {
    const step = size >> 2; // 4x4 clean lab tiles
    for (let y = 0; y < size; y++) {
      const ty = Math.floor(y / step);
      const ly = y % step;
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const tx = Math.floor(x / step);
        const lx = x % step;
        const i = row + x;
        const tone = ((tx + ty) & 1) ? 1.02 : 0.97;
        const m = tone + (fbm[i] - 0.5) * 0.07 + (micro[i] - 0.5) * 0.04;
        buf.rBuf[i] = neutral.r * m;
        buf.gBuf[i] = neutral.g * m;
        buf.bBuf[i] = neutral.b * m;
        buf.h[i] = 0.62;
        buf.rough[i] = clamp(0.40 + (fbm[i] - 0.5) * 0.12, 0.30, 0.56);
        buf.metal[i] = 0.16;

        const edgeDist = Math.min(lx, step - 1 - lx, ly, step - 1 - ly);
        if (edgeDist <= 1) {
          buf.h[i] = 0.18;
          buf.rBuf[i] *= 0.45;
          buf.gBuf[i] *= 0.45;
          buf.bBuf[i] *= 0.48;
          buf.rough[i] = 0.86;
          buf.metal[i] = 0.05;
        } else if (edgeDist === 2) {
          buf.h[i] = 0.52;
        }
      }
    }
  } else if (family === 'resin') {
    for (let y = 0; y < size; y++) {
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const i = row + x;
        const m = 0.96 + (fbm[i] - 0.5) * 0.10 + (micro[i] - 0.5) * 0.06;
        buf.rBuf[i] = neutral.r * m;
        buf.gBuf[i] = neutral.g * m;
        buf.bBuf[i] = neutral.b * m;
        buf.h[i] = 0.58 + (micro[i] - 0.5) * 0.04;
        buf.rough[i] = clamp(0.62 + (fbm[i] - 0.5) * 0.16, 0.46, 0.82);
        buf.metal[i] = 0.16;
        if (x <= 1 || x >= size - 2 || y <= 1 || y >= size - 2) {
          carveSeam(buf, x, y, 0.22, 0);
        }
      }
    }
  } else if (family === 'hex') {
    // True seamless honeycomb via two offset rectangular sub-lattices (toroidal Voronoi).
    const cols = 8;
    const rows = 8;
    const cw = size / cols;
    const ch = size / rows;
    for (let y = 0; y < size; y++) {
      const row = y * size;
      const sy = y / ch;
      for (let x = 0; x < size; x++) {
        const i = row + x;
        const sx = x / cw;
        // Two staggered sub-lattices: A at integer (ix, iy), B at (ix+0.5, iy+0.5)
        const ax = sx - Math.round(sx);
        const ay = sy - Math.round(sy);
        const bx = (sx - 0.5) - Math.round(sx - 0.5);
        const by = (sy - 0.5) - Math.round(sy - 0.5);
        const da = Math.hypot(ax, ay * 1.1547);
        const db = Math.hypot(bx, by * 1.1547);
        const d1 = Math.min(da, db);
        const d2 = Math.max(da, db);
        const edge = d2 - d1; // 0 exactly on Voronoi hex seam, >0 inside cell
        const m = 0.97 + (fbm[i] - 0.5) * 0.12;
        buf.rBuf[i] = neutral.r * m;
        buf.gBuf[i] = neutral.g * m;
        buf.bBuf[i] = neutral.b * m;
        buf.h[i] = 0.60;
        buf.rough[i] = clamp(0.48 + (fbm[i] - 0.5) * 0.16, 0.34, 0.70);
        buf.metal[i] = 0.58;
        if (edge < 0.08) {
          carveSeam(buf, x, y, 0.10, 0);
        } else if (edge < 0.15) {
          carveSeam(buf, x, y, 0.60, 0.7);
        }
      }
    }
  } else if (family === 'soft') {
    for (let y = 0; y < size; y++) {
      const py = y < half ? 0 : 1;
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const px = x < half ? 0 : 1;
        const i = row + x;
        const horiz = ((px + py) & 1) === 0;
        const rib = horiz ? Math.sin((y / size) * Math.PI * 64) : Math.sin((x / size) * Math.PI * 64);
        const m = 0.94 + rib * 0.045 + (fbm[i] - 0.5) * 0.10;
        buf.rBuf[i] = neutral.r * m;
        buf.gBuf[i] = neutral.g * m;
        buf.bBuf[i] = neutral.b * m;
        buf.h[i] = 0.52 + rib * 0.06 + (micro[i] - 0.5) * 0.05;
        buf.rough[i] = clamp(0.88 + (micro[i] - 0.5) * 0.08, 0.80, 0.96);
        buf.metal[i] = 0.02;
        if (x % half === 0 || y % half === 0) {
          buf.h[i] = 0.34;
          buf.rBuf[i] *= 0.75;
          buf.gBuf[i] *= 0.75;
          buf.bBuf[i] *= 0.75;
        }
      }
    }
  } else if (family === 'plank') {
    const plankH = 32;
    const grain = brushedField(size, 612, false);
    for (let y = 0; y < size; y++) {
      const plankRow = Math.floor(y / plankH);
      const ly = y % plankH;
      const offset = (plankRow * 96) % size;
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const lx = (x + offset) % size;
        const plankCol = Math.floor(lx / half);
        const tx = lx % half;
        const i = row + x;
        const plankTone = 0.90 + (((plankRow * 7 + plankCol * 13) % 5) * 0.045);
        const wood = 0.88 + grain[i] * 0.24 + (fbm[i] - 0.5) * 0.10;
        const m = plankTone * wood;
        buf.rBuf[i] = neutral.r * m;
        buf.gBuf[i] = neutral.g * m;
        buf.bBuf[i] = neutral.b * m;
        buf.h[i] = 0.58 + (grain[i] - 0.5) * 0.07;
        buf.rough[i] = clamp(0.66 + (0.5 - grain[i]) * 0.18, 0.50, 0.84);
        buf.metal[i] = 0.04;
        if (ly === 0 || ly === plankH - 1 || tx === 0 || tx === half - 1) {
          buf.h[i] = 0.16;
          buf.rBuf[i] *= 0.42;
          buf.gBuf[i] *= 0.42;
          buf.bBuf[i] *= 0.42;
          buf.rough[i] = 0.90;
        }
      }
    }
  } else if (family === 'basalt') {
    const slabH = 64;
    for (let y = 0; y < size; y++) {
      const sr = Math.floor(y / slabH);
      const ly = y % slabH;
      const offset = (sr & 1) ? 64 : 0;
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const lx = (x + offset) % half;
        const i = row + x;
        const m = 0.94 + (fbm[i] - 0.5) * 0.20 + (micro[i] - 0.5) * 0.10;
        buf.rBuf[i] = neutral.r * m;
        buf.gBuf[i] = neutral.g * m;
        buf.bBuf[i] = neutral.b * m;
        buf.h[i] = 0.56 + (fbm[i] - 0.5) * 0.16 + (micro[i] - 0.5) * 0.06;
        buf.rough[i] = clamp(0.78 + (fbm[i] - 0.5) * 0.14, 0.62, 0.92);
        buf.metal[i] = 0.06;
        if (ly <= 1 || lx <= 1) {
          buf.h[i] = 0.14;
          buf.rBuf[i] *= 0.45;
          buf.gBuf[i] *= 0.45;
          buf.bBuf[i] *= 0.47;
          buf.rough[i] = 0.92;
        }
      }
    }
  } else {
    // 'turf'
    const blades = tileableFbm(size, 48, 3, 777);
    for (let y = 0; y < size; y++) {
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const i = row + x;
        const m = 0.88 + (fbm[i] - 0.5) * 0.22 + (blades[i] - 0.5) * 0.24;
        buf.rBuf[i] = neutral.r * m;
        buf.gBuf[i] = neutral.g * m * 1.04;
        buf.bBuf[i] = neutral.b * m * 0.92;
        buf.h[i] = 0.40 + blades[i] * 0.34;
        buf.rough[i] = clamp(0.90 + (0.5 - blades[i]) * 0.10, 0.82, 0.98);
        buf.metal[i] = 0.0;
      }
    }
  }

  return bakeBuffersToMaps(THREE, buf, family === 'tread' || family === 'grate' ? 2.6 : 1.9, anisotropy, track);
}

/**
 * Bakes ribbed/panelled dark-industrial bulkhead wall PBR textures (512x512).
 */
function bakeBulkheadWall(THREE, anisotropy, track) {
  const size = 512;
  const base = parseHex('#202631');
  const buf = createPbrBuffers(size, base, 0.58, 0.56, 0.56);
  const fbm = tileableFbm(size, 8, 4, 515);
  const micro = tileableFbm(size, 32, 2, 616);
  const brush = brushedField(size, 717, false);
  const half = size >> 1;

  for (let y = 0; y < size; y++) {
    const row = y * size;
    // Vertical architectural bands (y=0 top of wall, y=511 floor kickplate)
    const isHeader = y < 68;
    const isUpperRib = y >= 68 && y < 126;
    const isConduitGroove = y >= 332 && y < 356;
    const isKickplate = y >= 416;

    for (let x = 0; x < size; x++) {
      const i = row + x;
      const lx = x % half;
      const n = (fbm[i] - 0.5) * 0.14 + (micro[i] - 0.5) * 0.06 + (brush[i] - 0.5) * 0.08;
      let shade = 1.0 + n;
      let hVal = 0.56 + (micro[i] - 0.5) * 0.025;
      let rVal = 0.56 + (fbm[i] - 0.5) * 0.18;
      let mVal = 0.56 + (0.5 - fbm[i]) * 0.14;

      if (isHeader) {
        shade *= 0.86;
        hVal = 0.68;
        rVal = 0.46;
        mVal = 0.68;
        if (y === 66 || y === 67) {
          hVal = 0.10;
          shade *= 0.35;
          rVal = 0.88;
          mVal = 0.15;
        }
      } else if (isUpperRib) {
        // Horizontal structural ventilation ribs
        const ribPhase = (y - 68) % 12;
        if (ribPhase < 5) {
          hVal = 0.22;
          shade *= 0.46;
          rVal = 0.84;
          mVal = 0.25;
        } else {
          hVal = 0.74;
          shade *= 1.12;
          rVal = 0.40;
          mVal = 0.76;
        }
      } else if (isConduitGroove) {
        // Recessed horizontal service channel with slim steel pipe bar
        const gy = y - 332;
        if (gy <= 2 || gy >= 21) {
          hVal = 0.12;
          shade *= 0.38;
          rVal = 0.88;
        } else if (gy >= 9 && gy <= 14) {
          // Conduit pipe running horizontally
          const round = 1 - Math.abs(gy - 11.5) / 3.2;
          hVal = 0.46 + round * 0.32;
          shade *= 0.96 + round * 0.25;
          rVal = 0.36;
          mVal = 0.80;
        } else {
          hVal = 0.22;
          shade *= 0.52;
          rVal = 0.82;
          mVal = 0.24;
        }
      } else if (isKickplate) {
        shade *= 0.78;
        hVal = 0.64;
        rVal = 0.62;
        mVal = 0.60;
        if (y === 416 || y === 417) {
          hVal = 0.10;
          shade *= 0.35;
        }
      }

      // Vertical bulkhead structural pilasters every half-tile (256px)
      const distCol = Math.min(lx, half - 1 - lx);
      if (distCol < 16) {
        hVal = Math.max(hVal, 0.78);
        shade = 0.92 + (brush[i] - 0.5) * 0.08;
        rVal = 0.44;
        mVal = 0.72;
        if (distCol <= 2) {
          hVal = 0.12;
          shade *= 0.34;
          rVal = 0.88;
          mVal = 0.16;
        } else if (distCol === 15 || distCol === 14) {
          hVal = 0.28;
          shade *= 0.55;
        }
      }

      buf.rBuf[i] = base.r * shade;
      buf.gBuf[i] = base.g * shade;
      buf.bBuf[i] = base.b * (shade + 0.015);
      buf.h[i] = hVal;
      buf.rough[i] = clamp(rVal, 0.28, 0.92);
      buf.metal[i] = clamp(mVal, 0.12, 0.88);
    }
  }

  // Structural flange bolts on pilasters and kickplate
  const boltTint = { r: base.r + 18, g: base.g + 20, b: base.b + 24 };
  for (const bx of [8, half - 9, half + 8, size - 9]) {
    for (const by of [32, 160, 290, 456]) {
      stampRivet(buf, size, bx, by, 3, boltTint);
    }
  }

  return bakeBuffersToMaps(THREE, buf, 2.4, anisotropy, track);
}

/**
 * Bakes heavy exterior armored station hull cladding (512x512).
 */
function bakeHullArmor(THREE, anisotropy, track) {
  const size = 512;
  const base = parseHex('#1d232d');
  const buf = createPbrBuffers(size, base, 0.56, 0.62, 0.58);
  const fbm = tileableFbm(size, 8, 4, 808);
  const micro = tileableFbm(size, 32, 2, 909);
  const rowH = 128;
  const colW = 256;

  for (let y = 0; y < size; y++) {
    const rBand = Math.floor(y / rowH);
    const ly = y % rowH;
    const xOff = (rBand & 1) ? 128 : 0;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const lx = (x + xOff) % colW;
      const i = row + x;
      const panelShift = ((rBand + Math.floor(((x + xOff) % size) / colW)) & 1) ? 1.04 : 0.95;
      const n = (fbm[i] - 0.5) * 0.16 + (micro[i] - 0.5) * 0.08;
      const m = panelShift + n;

      buf.rBuf[i] = base.r * m;
      buf.gBuf[i] = base.g * m;
      buf.bBuf[i] = base.b * (m + 0.02);
      buf.h[i] = 0.60 + (micro[i] - 0.5) * 0.03;
      buf.rough[i] = clamp(0.54 + (fbm[i] - 0.5) * 0.22, 0.34, 0.84);
      buf.metal[i] = clamp(0.64 + (0.5 - fbm[i]) * 0.16, 0.42, 0.82);

      const edgeDist = Math.min(lx, colW - 1 - lx, ly, rowH - 1 - ly);
      if (edgeDist <= 2) {
        carveSeam(buf, x, y, 0.05, 0);
      } else if (edgeDist <= 5) {
        carveSeam(buf, x, y, 0.60, (6 - edgeDist) * 0.42);
      }
    }
  }

  const rivetTint = { r: base.r + 18, g: base.g + 22, b: base.b + 26 };
  for (let rBand = 0; rBand < 4; rBand++) {
    const xOff = (rBand & 1) ? 128 : 0;
    const oy = rBand * rowH;
    for (let c = 0; c < 2; c++) {
      const ox = (c * colW + xOff) % size;
      for (const [rx, ry] of [
        [14, 14],
        [colW - 15, 14],
        [14, rowH - 15],
        [colW - 15, rowH - 15],
      ]) {
        stampRivet(buf, size, (ox + rx) % size, oy + ry, 3, rivetTint);
      }
    }
  }

  return bakeBuffersToMaps(THREE, buf, 2.5, anisotropy, track);
}

/**
 * Bakes brushed structural metal (used for wallTrim, hullDark, metal, metalLight, brass).
 */
function bakeBrushedMetal(THREE, opts, anisotropy, track) {
  const {
    hex,
    patinaHex = null,
    roughBase = 0.42,
    metalBase = 0.78,
    grooves = 0,
    seed = 111,
    vertical = false,
  } = opts;
  const size = 256;
  const base = parseHex(hex);
  const patina = patinaHex ? parseHex(patinaHex) : null;
  const buf = createPbrBuffers(size, base, roughBase, metalBase, 0.58);
  const brush = brushedField(size, seed, vertical);
  const fbm = tileableFbm(size, 8, 3, seed + 55);

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      const streak = (brush[i] - 0.5) * 0.22 + (fbm[i] - 0.5) * 0.12;
      let r = base.r * (1 + streak);
      let g = base.g * (1 + streak);
      let b = base.b * (1 + streak);
      let h = 0.58 + (brush[i] - 0.5) * 0.06;
      let rough = clamp(roughBase + (0.5 - brush[i]) * 0.14 + (fbm[i] - 0.5) * 0.12, 0.20, 0.85);
      let metal = clamp(metalBase + (brush[i] - 0.5) * 0.10, 0.35, 0.94);

      // Optional restrained warm patina in mottled pockets
      if (patina && fbm[i] > 0.64) {
        const t = (fbm[i] - 0.64) * 1.4;
        r = r * (1 - t) + patina.r * t;
        g = g * (1 - t) + patina.g * t;
        b = b * (1 - t) + patina.b * t;
        rough = clamp(rough + t * 0.22, 0.22, 0.90);
        metal = clamp(metal - t * 0.20, 0.30, 0.92);
      }

      // Optional horizontal milled trim grooves (e.g., wallTrim / hullDark), symmetric across wrap
      if (grooves > 0) {
        const period = Math.max(8, Math.round(size / grooves));
        const gy = y % period;
        const dist = Math.min(gy, period - 1 - gy);
        if (dist <= 1) {
          h = 0.16;
          r *= 0.40;
          g *= 0.40;
          b *= 0.44;
          rough = 0.84;
          metal = 0.25;
        } else if (dist === 2) {
          h = 0.68;
          r *= 1.16;
          g *= 1.16;
          b *= 1.18;
          rough = Math.max(0.24, roughBase - 0.10);
          metal = Math.min(0.92, metalBase + 0.08);
        }
      }

      buf.rBuf[i] = r;
      buf.gBuf[i] = g;
      buf.bBuf[i] = b;
      buf.h[i] = h;
      buf.rough[i] = rough;
      buf.metal[i] = metal;
    }
  }

  return bakeBuffersToMaps(THREE, buf, grooves > 0 ? 2.0 : 1.1, anisotropy, track);
}

/**
 * Bakes worn seamless 45-degree industrial caution hazard stripes (256x256).
 */
function bakeHazardStripes(THREE, anisotropy, track) {
  const size = 256;
  const amber = parseHex(PALETTE.hazardAmber);
  const dark = parseHex(PALETTE.hazardDark);
  const steel = parseHex('#2a313e');
  const buf = createPbrBuffers(size, dark, 0.62, 0.35, 0.56);
  const wear = tileableFbm(size, 12, 4, 1234);
  const scratches = tileableFbm(size, 32, 2, 5678);
  const period = 64; // divides 256 evenly -> 100% seamless 45° wrap

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      const phase = (x + y) % period;
      const isAmber = phase < period * 0.48;
      const distEdge = Math.min(phase, Math.abs(phase - period * 0.48), period - phase);
      const chip = (wear[i] * 0.7 + scratches[i] * 0.3);
      const chipped = chip > 0.72 || (distEdge < 3 && chip > 0.56);

      if (chipped) {
        // Worn through paint to underlying brushed gunmetal steel
        const m = 0.92 + (scratches[i] - 0.5) * 0.20;
        buf.rBuf[i] = steel.r * m;
        buf.gBuf[i] = steel.g * m;
        buf.bBuf[i] = steel.b * m;
        buf.h[i] = 0.44;
        buf.rough[i] = 0.40;
        buf.metal[i] = 0.76;
      } else {
        const src = isAmber ? amber : dark;
        const grime = 1 - Math.max(0, wear[i] - 0.45) * 0.42;
        buf.rBuf[i] = src.r * grime;
        buf.gBuf[i] = src.g * grime;
        buf.bBuf[i] = src.b * grime;
        buf.h[i] = isAmber ? 0.62 : 0.56;
        buf.rough[i] = clamp(0.60 + (wear[i] - 0.5) * 0.22, 0.44, 0.86);
        buf.metal[i] = isAmber ? 0.14 : 0.22;
      }

      // Subtle border framing line along horizontal stripe edges
      if (y < 5 || y >= size - 5) {
        buf.rBuf[i] *= 0.52;
        buf.gBuf[i] *= 0.52;
        buf.bBuf[i] *= 0.56;
        buf.h[i] = 0.28;
        buf.rough[i] = 0.78;
      }
    }
  }

  return bakeBuffersToMaps(THREE, buf, 1.8, anisotropy, track);
}

/**
 * Bakes organic botanical leaf/foliage texture (256x256).
 */
function bakeFoliage(THREE, anisotropy, track) {
  const size = 256;
  const base = parseHex(PALETTE.foliageBase);
  const buf = createPbrBuffers(size, base, 0.74, 0.02, 0.52);
  const fbm = tileableFbm(size, 8, 4, 2468);
  const micro = tileableFbm(size, 32, 2, 1357);

  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const i = row + x;
      const vein = Math.abs(Math.sin(((x + y * 0.65) / size) * Math.PI * 12));
      const veinMask = Math.pow(1 - vein, 5);
      const m = 0.84 + fbm[i] * 0.34 + (micro[i] - 0.5) * 0.12 + veinMask * 0.16;
      buf.rBuf[i] = base.r * m * 0.96;
      buf.gBuf[i] = base.g * m * 1.06;
      buf.bBuf[i] = base.b * m * 0.92;
      buf.h[i] = 0.50 + veinMask * 0.24 + (fbm[i] - 0.5) * 0.12;
      buf.rough[i] = clamp(0.72 + (0.5 - fbm[i]) * 0.18 - veinMask * 0.08, 0.56, 0.90);
      buf.metal[i] = 0.02;
    }
  }

  return bakeBuffersToMaps(THREE, buf, 1.5, anisotropy, track);
}

/**
 * Bakes a frosted industrial light-fixture diffuser emissive texture (128x64).
 */
function bakeLampDiffuser(THREE, coreHex, rimHex, anisotropy, track) {
  const w = 128;
  const h = 64;
  const surf = makeCanvas(w, h);
  if (!surf) return makeFallbackSolidTexture(THREE, coreHex, { srgb: true, clampEdges: true, anisotropy }, track);

  const { canvas, ctx } = surf;
  const core = parseHex(coreHex);
  const rim = parseHex(rimHex);

  ctx.fillStyle = '#0c0f14';
  ctx.fillRect(0, 0, w, h);

  // Soft interior luminaire gradient
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, w * 0.55);
  grad.addColorStop(0, rgba(core.r, core.g, core.b, 1));
  grad.addColorStop(0.65, rgba(rim.r, rim.g, rim.b, 0.96));
  grad.addColorStop(1, rgba(rim.r * 0.55, rim.g * 0.55, rim.b * 0.55, 1));
  ctx.fillStyle = grad;
  ctx.fillRect(5, 5, w - 10, h - 10);

  // Subtle translucent louver ribs across diffuser
  ctx.fillStyle = 'rgba(18, 22, 28, 0.22)';
  for (let y = 11; y < h - 8; y += 8) {
    ctx.fillRect(6, y, w - 12, 2);
  }

  // Dark housing bezel frame
  ctx.strokeStyle = 'rgba(16, 20, 26, 0.85)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  return canvasToTexture(THREE, canvas, { srgb: true, clampEdges: true, anisotropy }, track);
}

/**
 * Paints phosphor display graphics onto a canvas context.
 */
function paintScreenCanvas(ctx, w, h, opts = {}) {
  const accentHex = opts.accent || opts.color || PALETTE.cyanPhosphor;
  const accent = parseHex(accentHex, PALETTE.cyanPhosphor);
  const bg = parseHex(
    opts.bg || (accent.r > accent.b ? '#140c04' : '#051218'),
    '#051218'
  );
  const mode = String(opts.mode || opts.variant || 'telemetry').toLowerCase();
  const rand = mulberry32(Number.isFinite(opts.seed) ? opts.seed : 42);
  const scanlines = opts.scanlines !== false;

  // Deep CRT glass substrate
  ctx.fillStyle = rgba(bg.r, bg.g, bg.b, 1);
  ctx.fillRect(0, 0, w, h);

  // Subtle internal phosphor ambient glow
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.5, 4, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
  glow.addColorStop(0, rgba(accent.r, accent.g, accent.b, 0.22));
  glow.addColorStop(1, rgba(bg.r, bg.g, bg.b, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Faint coordinate grid
  ctx.strokeStyle = rgba(accent.r, accent.g, accent.b, 0.14);
  ctx.lineWidth = 1;
  const step = Math.max(12, Math.round(w / 14));
  ctx.beginPath();
  for (let x = step; x < w; x += step) {
    ctx.moveTo(x + 0.5, 8);
    ctx.lineTo(x + 0.5, h - 8);
  }
  for (let y = step; y < h; y += step) {
    ctx.moveTo(8, y + 0.5);
    ctx.lineTo(w - 8, y + 0.5);
  }
  ctx.stroke();

  // Outer HUD frame + top title bar
  ctx.strokeStyle = rgba(accent.r, accent.g, accent.b, 0.65);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(6, 6, w - 12, h - 12);

  const headerH = Math.max(16, Math.round(h * 0.14));
  ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.18);
  ctx.fillRect(7, 7, w - 14, headerH);
  ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.92);
  ctx.fillRect(11, 11, 5, Math.max(5, headerH - 8));

  if (opts.title) {
    ctx.font = `bold ${Math.max(8, Math.round(headerH * 0.58))}px monospace`;
    ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.95);
    ctx.textBaseline = 'middle';
    ctx.fillText(String(opts.title).slice(0, 26), 21, 7 + headerH * 0.52);
  } else {
    // Crisp abstract header segments
    ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.72);
    ctx.fillRect(22, 7 + headerH * 0.36, w * 0.28, 3);
    ctx.fillRect(w - 42, 7 + headerH * 0.36, 28, 3);
  }

  const contentTop = 10 + headerH;
  const contentH = h - contentTop - 10;

  if (mode === 'radar' || mode === 'tactical') {
    const cx = w * 0.5;
    const cy = contentTop + contentH * 0.5;
    const maxR = Math.min(w * 0.36, contentH * 0.44);

    ctx.strokeStyle = rgba(accent.r, accent.g, accent.b, 0.55);
    ctx.lineWidth = 1.25;
    for (const frac of [0.32, 0.65, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crosshairs
    ctx.beginPath();
    ctx.moveTo(cx - maxR - 8, cy);
    ctx.lineTo(cx + maxR + 8, cy);
    ctx.moveTo(cx, cy - maxR - 6);
    ctx.lineTo(cx, cy + maxR + 6);
    ctx.stroke();

    // Sweep wedge
    ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.20);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, maxR, -0.85, -0.15);
    ctx.closePath();
    ctx.fill();

    // Orbital blips
    ctx.fillStyle = rgba(Math.min(255, accent.r + 60), Math.min(255, accent.g + 60), Math.min(255, accent.b + 60), 0.95);
    for (let k = 0; k < 5; k++) {
      const ang = rand() * Math.PI * 2;
      const rr = (0.22 + rand() * 0.68) * maxR;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (mode === 'engineering' || mode === 'bars') {
    // Oscilloscope waveform on top half
    const waveMid = contentTop + contentH * 0.28;
    const waveAmp = contentH * 0.18;
    ctx.strokeStyle = rgba(accent.r, accent.g, accent.b, 0.92);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    const freqA = 0.08 + rand() * 0.04;
    const phaseA = rand() * 6;
    for (let x = 14; x < w - 14; x += 2) {
      const y = waveMid + Math.sin(x * freqA + phaseA) * waveAmp * Math.cos(x * 0.025);
      if (x === 14) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Vertical segmented power bars on bottom half
    const barCount = 8;
    const barBaseY = h - 14;
    const barMaxH = contentH * 0.42;
    const barSpan = (w - 30) / barCount;
    for (let b = 0; b < barCount; b++) {
      const level = 0.25 + rand() * 0.72;
      const bh = Math.round(barMaxH * level);
      const bx = Math.round(16 + b * barSpan);
      const bw = Math.max(6, Math.round(barSpan * 0.64));
      ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.20);
      ctx.fillRect(bx, barBaseY - barMaxH, bw, barMaxH);
      ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.85);
      ctx.fillRect(bx, barBaseY - bh, bw, bh);
    }
  } else if (mode === 'terminal' || mode === 'code') {
    const customLines = Array.isArray(opts.lines) ? opts.lines : null;
    if (customLines && customLines.length) {
      const fontSize = Math.max(8, Math.round(contentH / Math.max(6, customLines.length + 1)));
      ctx.font = `${fontSize}px monospace`;
      ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.90);
      ctx.textBaseline = 'top';
      customLines.slice(0, 8).forEach((ln, idx) => {
        ctx.fillText(String(ln).slice(0, 32), 14, contentTop + 4 + idx * (fontSize + 3));
      });
    } else {
      const rows = 7;
      const lh = Math.max(8, Math.floor(contentH / rows));
      for (let r = 0; r < rows; r++) {
        const y = contentTop + 4 + r * lh;
        const indent = (r % 3 === 1 ? 14 : r % 3 === 2 ? 26 : 0);
        const segW = Math.round((w - 36 - indent) * (0.28 + rand() * 0.65));
        ctx.fillStyle = rgba(accent.r, accent.g, accent.b, r === rows - 1 ? 0.95 : 0.65);
        ctx.fillRect(14 + indent, y, segW, Math.max(3, lh * 0.45));
      }
    }
  } else if (mode === 'standby' || mode === 'idle') {
    ctx.strokeStyle = rgba(accent.r, accent.g, accent.b, 0.42);
    ctx.lineWidth = 1.2;
    const bw = w * 0.46;
    const bh = contentH * 0.34;
    ctx.strokeRect((w - bw) * 0.5, contentTop + (contentH - bh) * 0.5, bw, bh);
    ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.65);
    ctx.fillRect(w * 0.5 - 18, contentTop + contentH * 0.5 - 2, 36, 4);
  } else {
    // 'telemetry' default: radar reticle left + status bars/text right (bridge-reference.png)
    const cx = w * 0.33;
    const cy = contentTop + contentH * 0.50;
    const maxR = Math.min(w * 0.24, contentH * 0.42);
    ctx.strokeStyle = rgba(accent.r, accent.g, accent.b, 0.72);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = rgba(accent.r, accent.g, accent.b, 0.42);
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 0.52, 0, Math.PI * 2);
    ctx.moveTo(cx - maxR - 5, cy);
    ctx.lineTo(cx + maxR + 5, cy);
    ctx.moveTo(cx, cy - maxR - 5);
    ctx.lineTo(cx, cy + maxR + 5);
    ctx.stroke();

    // Right column telemetry readouts
    const rx = Math.round(w * 0.62);
    const rw = w - rx - 14;
    const bars = 5;
    const stepY = contentH / (bars + 0.5);
    for (let b = 0; b < bars; b++) {
      const y = Math.round(contentTop + 4 + b * stepY);
      const frac = 0.30 + rand() * 0.65;
      ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.22);
      ctx.fillRect(rx, y, rw, 5);
      ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.85);
      ctx.fillRect(rx, y, Math.round(rw * frac), 5);
    }
  }

  // Optional live progress bar along bottom edge
  if (typeof opts.progress === 'number' && Number.isFinite(opts.progress)) {
    const p = clamp(opts.progress, 0, 1);
    const py = h - 13;
    ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.20);
    ctx.fillRect(12, py, w - 24, 4);
    ctx.fillStyle = rgba(accent.r, accent.g, accent.b, 0.96);
    ctx.fillRect(12, py, Math.round((w - 24) * p), 4);
  }

  // Subtle CRT scanlines + edge bezel vignette
  if (scanlines) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    for (let y = 0; y < h; y += 3) {
      ctx.fillRect(0, y, w, 1);
    }
  }

  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.48)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Creates Switchyard's dark-industrial procedural PBR material library.
 *
 * @param {object} THREE - Vendored Three.js module namespace
 * @param {object} [options]
 * @param {object} [options.renderer] - Optional WebGLRenderer to query max anisotropy
 * @param {number} [options.anisotropy] - Desired texture anisotropy (default 8, clamped by WebGL)
 */
export function createMaterialLibrary(THREE, options = {}) {
  if (!THREE) {
    throw new Error('createMaterialLibrary(THREE): THREE module is required');
  }

  let anisotropy = Number.isFinite(options.anisotropy) ? options.anisotropy : 8;
  if (
    options.renderer &&
    options.renderer.capabilities &&
    typeof options.renderer.capabilities.getMaxAnisotropy === 'function'
  ) {
    anisotropy = Math.min(anisotropy, Math.max(1, options.renderer.capabilities.getMaxAnisotropy()));
  }

  const textures = new Set();
  const materials = new Set();
  const floorPatternCache = new Map();
  const floorMaterialCache = new Map();
  let disposed = false;

  const trackMat = (mat) => {
    materials.add(mat);
    return mat;
  };

  function createScreenCanvasTexture(opts = {}) {
    const w = Math.max(32, (opts.width | 0) || 256);
    const h = Math.max(32, (opts.height | 0) || 160);
    const surf = makeCanvas(w, h);
    if (!surf) {
      return makeFallbackSolidTexture(
        THREE,
        opts.accent || opts.color || PALETTE.cyanPhosphor,
        { srgb: true, clampEdges: true, anisotropy, mipmaps: false },
        textures
      );
    }
    paintScreenCanvas(surf.ctx, w, h, opts);
    const tex = canvasToTexture(
      THREE,
      surf.canvas,
      { srgb: true, clampEdges: true, anisotropy, mipmaps: true },
      textures
    );
    tex.userData = Object.assign({}, tex.userData, {
      redraw(nextOpts = {}) {
        paintScreenCanvas(surf.ctx, w, h, Object.assign({}, opts, nextOpts));
        tex.needsUpdate = true;
      },
    });
    return tex;
  }

  // --- Core Architectural PBR Materials ---
  const heroFloorMaps = bakeHeroDeck(THREE, anisotropy, textures);
  const floor = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_FLOOR_DEFAULT',
      map: heroFloorMaps.map,
      normalMap: heroFloorMaps.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: heroFloorMaps.roughnessMap,
      metalnessMap: heroFloorMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    })
  );

  const wallMaps = bakeBulkheadWall(THREE, anisotropy, textures);
  const wall = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_WALL_BULKHEAD',
      map: wallMaps.map,
      normalMap: wallMaps.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: wallMaps.roughnessMap,
      metalnessMap: wallMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    })
  );

  const wallTrimMaps = bakeBrushedMetal(
    THREE,
    { hex: '#1c222d', roughBase: 0.38, metalBase: 0.78, grooves: 4, seed: 311 },
    anisotropy,
    textures
  );
  const wallTrim = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_WALL_TRIM',
      map: wallTrimMaps.map,
      normalMap: wallTrimMaps.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: wallTrimMaps.roughnessMap,
      metalnessMap: wallTrimMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    })
  );

  const hullMaps = bakeHullArmor(THREE, anisotropy, textures);
  const hull = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_HULL_ARMOR',
      map: hullMaps.map,
      normalMap: hullMaps.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: hullMaps.roughnessMap,
      metalnessMap: hullMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    })
  );

  const hullDarkMaps = bakeBrushedMetal(
    THREE,
    { hex: PALETTE.gunmetalDeep, roughBase: 0.60, metalBase: 0.56, grooves: 8, seed: 412, vertical: true },
    anisotropy,
    textures
  );
  const hullDark = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_HULL_DARK',
      map: hullDarkMaps.map,
      normalMap: hullDarkMaps.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: hullDarkMaps.roughnessMap,
      metalnessMap: hullDarkMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    })
  );

  // --- Prop & Hardware PBR Materials ---
  const metalMaps = bakeBrushedMetal(
    THREE,
    { hex: PALETTE.steelDark, patinaHex: '#4a3a2a', roughBase: 0.42, metalBase: 0.78, seed: 513 },
    anisotropy,
    textures
  );
  const metal = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_METAL_DARK',
      map: metalMaps.map,
      normalMap: metalMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: metalMaps.roughnessMap,
      metalnessMap: metalMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    })
  );

  const metalLightMaps = bakeBrushedMetal(
    THREE,
    { hex: PALETTE.steelLight, patinaHex: '#63533e', roughBase: 0.38, metalBase: 0.72, seed: 614 },
    anisotropy,
    textures
  );
  const metalLight = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_METAL_LIGHT',
      map: metalLightMaps.map,
      normalMap: metalLightMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: metalLightMaps.roughnessMap,
      metalnessMap: metalLightMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    })
  );

  const brassMaps = bakeBrushedMetal(
    THREE,
    { hex: PALETTE.brass, patinaHex: '#6e5022', roughBase: 0.34, metalBase: 0.84, seed: 715 },
    anisotropy,
    textures
  );
  const brass = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_BRASS_TRIM',
      map: brassMaps.map,
      normalMap: brassMaps.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughnessMap: brassMaps.roughnessMap,
      metalnessMap: brassMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    })
  );

  const hazardMaps = bakeHazardStripes(THREE, anisotropy, textures);
  const hazard = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_HAZARD_STRIPE',
      map: hazardMaps.map,
      normalMap: hazardMaps.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: hazardMaps.roughnessMap,
      metalnessMap: hazardMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
    })
  );

  const GlassCtor = THREE.MeshPhysicalMaterial || THREE.MeshStandardMaterial;
  const glass = trackMat(
    new GlassCtor(
      Object.assign(
        {
          name: 'MAT_GLASS',
          color: 0x8bc2d4,
          transparent: true,
          opacity: 0.28,
          roughness: 0.08,
          metalness: 0.12,
          depthWrite: false,
        },
        THREE.MeshPhysicalMaterial
          ? { clearcoat: 1.0, clearcoatRoughness: 0.06, reflectivity: 0.9 }
          : {}
      )
    )
  );

  // --- Phosphor Screens & Practical Lamp Emitters ---
  const screenCyanTex = createScreenCanvasTexture({
    width: 256,
    height: 160,
    accent: PALETTE.cyanPhosphor,
    mode: 'telemetry',
    title: 'NAV // LINK',
    seed: 101,
  });
  const screenCyan = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_SCREEN_CYAN',
      color: 0x0b1820,
      map: screenCyanTex,
      emissive: 0xffffff,
      emissiveMap: screenCyanTex,
      emissiveIntensity: 1.35,
      roughness: 0.18,
      metalness: 0.12,
    })
  );

  const screenAmberTex = createScreenCanvasTexture({
    width: 256,
    height: 160,
    accent: PALETTE.amberPhosphor,
    mode: 'engineering',
    title: 'SYS // PWR',
    seed: 202,
  });
  const screenAmber = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_SCREEN_AMBER',
      color: 0x1a1208,
      map: screenAmberTex,
      emissive: 0xffffff,
      emissiveMap: screenAmberTex,
      emissiveIntensity: 1.30,
      roughness: 0.18,
      metalness: 0.12,
    })
  );

  const lampWarmTex = bakeLampDiffuser(THREE, PALETTE.lampWarmCore, PALETTE.amberPhosphor, anisotropy, textures);
  const lampWarm = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_LAMP_WARM',
      color: 0x261c10,
      map: lampWarmTex,
      emissive: 0xffffff,
      emissiveMap: lampWarmTex,
      emissiveIntensity: 2.1,
      roughness: 0.25,
      metalness: 0.05,
    })
  );

  const lampCyanTex = bakeLampDiffuser(THREE, PALETTE.lampCyanCore, PALETTE.cyanPhosphor, anisotropy, textures);
  const lampCyan = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_LAMP_CYAN',
      color: 0x0a1c22,
      map: lampCyanTex,
      emissive: 0xffffff,
      emissiveMap: lampCyanTex,
      emissiveIntensity: 1.9,
      roughness: 0.25,
      metalness: 0.05,
    })
  );

  const foliageMaps = bakeFoliage(THREE, anisotropy, textures);
  const foliage = trackMat(
    new THREE.MeshStandardMaterial({
      name: 'MAT_FOLIAGE',
      map: foliageMaps.map,
      normalMap: foliageMaps.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: foliageMaps.roughnessMap,
      metalnessMap: foliageMaps.metalnessMap,
      roughness: 1.0,
      metalness: 1.0,
      side: THREE.DoubleSide,
    })
  );

  /**
   * Returns a cached MeshStandardMaterial for a Switchyard (matId, baseHex) floor pair.
   * Reuses per-family GPU textures across all room hues.
   */
  function floorMatFor(matId, baseHex) {
    const keyRaw = typeof matId === 'string' ? matId.trim().toLowerCase() : 'plate';
    const family = FLOOR_FAMILY_MAP[keyRaw] || 'plate';
    const fallbackHex = FLOOR_DEFAULT_HEX[family] || FLOOR_DEFAULT_HEX.plate;
    const hex = normalizeHex(baseHex, fallbackHex);
    const cacheKey = `${family}:${hex}`;

    const existing = floorMaterialCache.get(cacheKey);
    if (existing) return existing;

    let maps = floorPatternCache.get(family);
    if (!maps) {
      maps = bakeFloorFamily(THREE, family, anisotropy, textures);
      floorPatternCache.set(family, maps);
    }

    // Neutral detail map averages ~0.82 luminance; compensate gently so rendered deck
    // honors Switchyard's dark substrate baseHex without crushing to black.
    const rgb = parseHex(hex, fallbackHex);
    const tint = new THREE.Color().setRGB(
      clamp((rgb.r / 255) * 1.12, 0, 1),
      clamp((rgb.g / 255) * 1.12, 0, 1),
      clamp((rgb.b / 255) * 1.12, 0, 1),
      THREE.SRGBColorSpace || 'srgb'
    );

    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        name: `MAT_FLOOR_${family.toUpperCase()}_${hex.slice(1)}`,
        color: tint,
        map: maps.map,
        normalMap: maps.normalMap,
        normalScale: new THREE.Vector2(
          family === 'tread' || family === 'grate' ? 0.95 : 0.75,
          family === 'tread' || family === 'grate' ? 0.95 : 0.75
        ),
        roughnessMap: maps.roughnessMap,
        metalnessMap: maps.metalnessMap,
        roughness: 1.0,
        metalness: 1.0,
      })
    );

    floorMaterialCache.set(cacheKey, mat);
    return mat;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const mat of materials) {
      if (mat && typeof mat.dispose === 'function') mat.dispose();
    }
    for (const tex of textures) {
      if (tex && typeof tex.dispose === 'function') tex.dispose();
    }
    materials.clear();
    textures.clear();
    floorPatternCache.clear();
    floorMaterialCache.clear();
  }

  return {
    floor,
    floorMatFor,
    wall,
    wallTrim,
    hull,
    hullDark,
    metal,
    metalLight,
    brass,
    hazard,
    glass,
    screenCyan,
    screenAmber,
    lampWarm,
    lampCyan,
    foliage,
    createScreenCanvasTexture,
    dispose,
  };
}
