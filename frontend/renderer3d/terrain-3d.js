// SWITCHYARD — frontend/renderer3d/terrain-3d.js
// Phase 3: 3D Landed Terrain & Planetary Environments (forest, moon, mars, ice, volcanic, ocean, city).
// Pure ES module (receives THREE and optional matLib; zero bare imports, zero external URLs, Node + WebGL2 safe).

export const TERRAIN_THEMES = Object.freeze([
  'forest',
  'moon',
  'mars',
  'ice',
  'volcanic',
  'ocean',
  'city',
]);

const THEME_ALIASES = Object.freeze({
  forest: 'forest',
  lush: 'forest',
  woods: 'forest',
  pine: 'forest',
  jungle: 'forest',
  moon: 'moon',
  lunar: 'moon',
  regolith: 'moon',
  mare: 'moon',
  mars: 'mars',
  red: 'mars',
  dust: 'mars',
  desert: 'mars',
  arid: 'mars',
  ice: 'ice',
  glacier: 'ice',
  arctic: 'ice',
  snow: 'ice',
  europa: 'ice',
  cryo: 'ice',
  volcanic: 'volcanic',
  basalt: 'volcanic',
  lava: 'volcanic',
  obsidian: 'volcanic',
  magma: 'volcanic',
  ocean: 'ocean',
  sea: 'ocean',
  water: 'ocean',
  city: 'city',
  nightcity: 'city',
  rooftop: 'city',
  metro: 'city',
});

const GROUND_Y = -0.92;   // Sits flush beneath station-mesh underside keel (y = -0.88)
const PAD_TOP_Y = -0.84;  // Armored landing pad plinth deck height
const DISC_RADIUS = 126;  // Wide planetary horizon disc fading smoothly into night sky

export function normalizeTerrainTheme(themeId) {
  if (typeof themeId !== 'string') return null;
  const k = themeId.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!k || k === 'none' || k === 'off' || k === 'void' || k === 'space' || k === 'orbit') return null;
  return THEME_ALIASES[k] || 'moon';
}

/* ============================================================================
 *  Deterministic Spatial Hash & Value Noise (zero runtime Math.random)
 * ============================================================================ */

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function h01(ix, iz, salt) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(salt | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function wrapNoise(N, salt) {
  return (u, v) => {
    const fx = u * N, fy = v * N;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const x0 = ((ix % N) + N) % N, y0 = ((iy % N) + N) % N;
    const x1 = (x0 + 1) % N, y1 = (y0 + 1) % N;
    const tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = h01(x0, y0, salt), b = h01(x1, y0, salt);
    const c = h01(x0, y1, salt), d = h01(x1, y1, salt);
    const top = a + (b - a) * sx, bot = c + (d - c) * sx;
    return top + (bot - top) * sy;
  };
}

function vnoise(x, z, salt) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = h01(ix, iz, salt), b = h01(ix + 1, iz, salt);
  const c = h01(ix, iz + 1, salt), d = h01(ix + 1, iz + 1, salt);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sz;
}

function mix3(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/* ============================================================================
 *  Procedural PBR DataTexture Baker (works identically in WebGL2 & Node)
 * ============================================================================ */

function bakeGroundTextures(THREE, theme, repeat) {
  const S = 192;
  const albedo = new Uint8Array(S * S * 4);
  const rough = new Uint8Array(S * S * 4);
  const height = new Float32Array(S * S);
  const hasEmissive = theme === 'volcanic' || theme === 'city';
  const emissive = hasEmissive ? new Uint8Array(S * S * 4) : null;

  const n1 = wrapNoise(6, 101 + theme.charCodeAt(0));
  const n2 = wrapNoise(16, 211 + theme.charCodeAt(0));
  const n3 = wrapNoise(40, 307 + theme.charCodeAt(0));

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const idx = y * S + x;
      const p = idx * 4;
      const f1 = n1(u, v), f2 = n2(u, v), f3 = n3(u, v);
      const grain = h01(x, y, 503);
      const fbm = f1 * 0.50 + f2 * 0.32 + f3 * 0.18;

      let rgb = [28, 30, 34];
      let hVal = fbm;
      let rVal = 0.88;
      let em = null;

      if (theme === 'forest') {
        // Dark old-growth forest duff, damp moss, pine litter (honors terrain.js FOREST palette)
        const mossMask = smoothstep(0.46, 0.72, f1 * 0.7 + f2 * 0.3);
        const duff = mix3([13, 18, 12], [32, 41, 24], clamp(fbm * 1.15 + (grain - 0.5) * 0.18, 0, 1));
        const moss = mix3([18, 34, 18], [40, 62, 32], f2 * 0.7 + f3 * 0.3);
        rgb = mix3(duff, moss, mossMask * 0.78);
        if (grain > 0.90 && f2 > 0.45) rgb = mix3(rgb, [58, 46, 30], 0.55); // leaf litter fleck
        hVal = fbm * 0.75 + grain * 0.25;
        rVal = clamp(0.84 + (1 - mossMask) * 0.12 - grain * 0.06, 0.65, 0.98);
      } else if (theme === 'moon') {
        // Dark mare basalt regolith: cool dark shade -> warm sunlit dust (honors terrain.js MOON)
        const streak = n1((u * 0.5 + v * 0.35) % 1, (v * 1.4) % 1);
        const t = clamp(fbm * 0.68 + streak * 0.20 + (grain - 0.5) * 0.14, 0, 1);
        rgb = mix3([22, 22, 27], [78, 74, 68], t);
        // Micro impact pits baked into heightfield
        const pit = grain > 0.985 ? -0.45 : (grain < 0.015 ? 0.25 : 0);
        hVal = clamp(fbm * 0.6 + grain * 0.25 + pit, 0, 1);
        rVal = clamp(0.88 + (1 - t) * 0.08, 0.78, 0.98);
      } else if (theme === 'mars') {
        // Wind-rippled iron-oxide dust and dark basaltic regolith
        const ripple = 0.5 + 0.5 * Math.sin((u * 14 + v * 6 + f1 * 2.2) * Math.PI * 2);
        const t = clamp(fbm * 0.62 + ripple * 0.24 + (grain - 0.5) * 0.14, 0, 1);
        rgb = mix3([34, 18, 14], [108, 52, 34], t);
        hVal = fbm * 0.55 + ripple * 0.35 + grain * 0.10;
        rVal = clamp(0.86 + (1 - ripple) * 0.10, 0.76, 0.97);
      } else if (theme === 'ice') {
        // Dark glacial blue-slate ice with pale frost veins and glossy shear planes
        const crack = Math.abs(f2 - 0.5) * 2.0;
        const vein = 1.0 - smoothstep(0.0, 0.14, crack);
        const base = mix3([20, 34, 48], [62, 92, 114], clamp(fbm * 1.1, 0, 1));
        rgb = mix3(base, [132, 174, 198], vein * 0.65);
        hVal = fbm * 0.65 - vein * 0.35 + grain * 0.08;
        rVal = clamp(0.28 + f3 * 0.36 + vein * 0.22, 0.18, 0.82);
      } else if (theme === 'volcanic') {
        // Fractured dark obsidian basalt crust with glowing molten lava fissures
        const ridge = Math.abs(f1 * 0.6 + f2 * 0.4 - 0.5) * 2.0;
        const crack = 1.0 - smoothstep(0.0, 0.085, ridge);
        rgb = mix3([16, 15, 19], [42, 38, 42], clamp(fbm * 0.85 + grain * 0.15, 0, 1));
        hVal = clamp(fbm * 0.72 - crack * 0.45 + grain * 0.15, 0, 1);
        rVal = clamp(0.74 + (1 - crack) * 0.18, 0.45, 0.95);
        if (crack > 0.15) {
          const heat = smoothstep(0.15, 0.92, crack * (0.65 + 0.55 * f3));
          em = [Math.round(255 * heat), Math.round(92 * heat * heat), Math.round(18 * heat * heat)];
          rgb = mix3(rgb, [90, 32, 14], heat * 0.7);
        }
      } else if (theme === 'ocean') {
        // Deep midnight ocean wave swells
        const w1 = 0.5 + 0.5 * Math.sin((u * 10 + f1 * 1.6) * Math.PI * 2);
        const w2 = 0.5 + 0.5 * Math.cos((v * 14 - u * 4 + f2 * 1.4) * Math.PI * 2);
        const wave = w1 * 0.55 + w2 * 0.45;
        rgb = mix3([8, 20, 34], [22, 52, 74], wave * 0.75 + f3 * 0.25);
        hVal = wave * 0.75 + f3 * 0.25;
        rVal = clamp(0.18 + (1 - wave) * 0.14, 0.12, 0.42);
      } else {
        // 'city' — dark industrial megastructure sub-deck grid with faint amber/cyan skylights
        const gx = (x % 32) < 2 || (y % 32) < 2;
        const sub = (x % 16) === 0 || (y % 16) === 0;
        const blockHash = h01(x >> 5, y >> 5, 709);
        rgb = mix3([18, 22, 29], [36, 42, 52], blockHash * 0.65 + f2 * 0.35);
        if (gx) rgb = [10, 12, 16];
        else if (sub) rgb = mix3(rgb, [14, 17, 22], 0.55);
        hVal = gx ? 0.15 : (sub ? 0.38 : 0.62 + blockHash * 0.22);
        rVal = gx ? 0.85 : clamp(0.45 + f2 * 0.32, 0.32, 0.82);
        const winCell = (x % 32) >= 10 && (x % 32) <= 21 && (y % 32) >= 12 && (y % 32) <= 15;
        if (winCell && blockHash > 0.62) {
          em = blockHash > 0.82 ? [62, 185, 205] : [215, 148, 56];
        }
      }

      albedo[p] = clamp(Math.round(rgb[0]), 0, 255);
      albedo[p + 1] = clamp(Math.round(rgb[1]), 0, 255);
      albedo[p + 2] = clamp(Math.round(rgb[2]), 0, 255);
      albedo[p + 3] = 255;

      const rv = clamp(Math.round(rVal * 255), 0, 255);
      rough[p] = rv; rough[p + 1] = rv; rough[p + 2] = rv; rough[p + 3] = 255;
      height[idx] = hVal;

      if (emissive) {
        emissive[p] = em ? em[0] : 0;
        emissive[p + 1] = em ? em[1] : 0;
        emissive[p + 2] = em ? em[2] : 0;
        emissive[p + 3] = 255;
      }
    }
  }

  // Sobel tangent-space normal map from seamless wrapping heightfield
  const normal = new Uint8Array(S * S * 4);
  const strength = theme === 'ocean' ? 2.2 : theme === 'moon' || theme === 'volcanic' ? 3.2 : 2.6;
  const hAt = (x, y) => height[(((y % S) + S) % S) * S + (((x % S) + S) % S)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const nx = -dx, ny = -dy, nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const p = (y * S + x) * 4;
      normal[p] = clamp(Math.round((nx * inv * 0.5 + 0.5) * 255), 0, 255);
      normal[p + 1] = clamp(Math.round((ny * inv * 0.5 + 0.5) * 255), 0, 255);
      normal[p + 2] = clamp(Math.round((nz * inv * 0.5 + 0.5) * 255), 0, 255);
      normal[p + 3] = 255;
    }
  }

  function makeTex(data, isColor) {
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    if (isColor && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  const map = makeTex(albedo, true);
  const normalMap = makeTex(normal, false);
  const roughnessMap = makeTex(rough, false);
  const emissiveMap = emissive ? makeTex(emissive, true) : null;
  return { map, normalMap, roughnessMap, emissiveMap };
}

/* ============================================================================
 *  Sculpted Ground Disc with Station Clearing & Radial Horizon Darkening
 * ============================================================================ */

function evalReliefY(theme, wx, wz, clr) {
  if (theme === 'ocean' || theme === 'city') return 0;
  // Signed distance outside the flat graded station clearing pad
  const dx = Math.max(clr.minX - wx, 0, wx - clr.maxX);
  const dz = Math.max(clr.minZ - wz, 0, wz - clr.maxZ);
  const distOut = Math.hypot(dx, dz);
  const flatMask = smoothstep(1.2, 8.5, distOut);
  if (flatMask <= 0.001) return 0;

  const nLow = vnoise(wx * 0.045, wz * 0.045, 811) - 0.5;
  const nMid = vnoise(wx * 0.11, wz * 0.11, 823) - 0.5;

  let amp = 1.4;
  if (theme === 'moon') {
    // Broad mare wrinkle ridges + gentle basin undulations
    const ridge = Math.sin(wx * 0.075 + wz * 0.045 + nLow * 2.5) * 0.42;
    return (nLow * 1.15 + nMid * 0.45 + ridge) * flatMask;
  }
  if (theme === 'mars') amp = 2.0;
  else if (theme === 'ice') amp = 1.75;
  else if (theme === 'volcanic') amp = 1.65;
  else if (theme === 'forest') amp = 1.5;

  return (nLow * amp + nMid * amp * 0.36) * flatMask;
}

function buildGroundDiscGeometry(THREE, theme, bounds, clr) {
  // Polar-grid disc: higher resolution near station, smooth circular outer horizon edge
  const rings = 46;
  const segs = 72;
  const cx = bounds.centerX, cz = bounds.centerZ;

  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  // Center vertex
  const yCenter = GROUND_Y + evalReliefY(theme, cx, cz, clr);
  positions.push(cx, yCenter, cz);
  uvs.push(0.5, 0.5);
  colors.push(1, 1, 1);

  const uvSpan = DISC_RADIUS * 2;
  const fadeStart = Math.max(36, Math.max(bounds.width, bounds.depth) * 1.45 + 18);
  const fadeEnd = DISC_RADIUS * 0.96;

  for (let rIdx = 1; rIdx <= rings; rIdx++) {
    // Nonlinear radial spacing: crisp detail around the station, wider rings toward the far horizon
    const t = rIdx / rings;
    const rad = DISC_RADIUS * Math.pow(t, 1.38);
    const horizonFade = 1.0 - smoothstep(fadeStart, fadeEnd, rad);

    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const wx = cx + Math.cos(ang) * rad;
      const wz = cz + Math.sin(ang) * rad;
      const wy = GROUND_Y + evalReliefY(theme, wx, wz, clr);
      positions.push(wx, wy, wz);
      uvs.push((wx - cx) / uvSpan + 0.5, (wz - cz) / uvSpan + 0.5);

      // Smooth radial darkening into cosmic night horizon so the disc edge dissolves seamlessly
      const c = 0.015 + 0.985 * horizonFade * horizonFade;
      colors.push(c, c, c);
    }
  }

  // Center fan
  for (let s = 0; s < segs; s++) {
    const a = 1 + s;
    const b = 1 + ((s + 1) % segs);
    indices.push(0, b, a);
  }
  // Concentric rings
  for (let rIdx = 1; rIdx < rings; rIdx++) {
    const row0 = 1 + (rIdx - 1) * segs;
    const row1 = 1 + rIdx * segs;
    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      const i00 = row0 + s, i01 = row0 + sNext;
      const i10 = row1 + s, i11 = row1 + sNext;
      indices.push(i00, i01, i11, i00, i11, i10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/* ============================================================================
 *  Industrial Landing Pad Plinth, Stabilizer Struts & Perimeter Beacons
 * ============================================================================ */

function mergeBoxList(THREE, boxes) {
  const pos = [], norm = [], uv = [], idx = [];
  let vOff = 0;
  const pushFace = (p0, p1, p2, p3, nx, ny, nz) => {
    pos.push(...p0, ...p1, ...p2, ...p3);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uv.push(0, 0, 0, 1, 1, 1, 1, 0);
    idx.push(vOff, vOff + 1, vOff + 2, vOff, vOff + 2, vOff + 3);
    vOff += 4;
  };
  for (const b of boxes) {
    const [cx, cy, cz, sx, sy, sz] = b;
    const x0 = cx - sx * 0.5, x1 = cx + sx * 0.5;
    const y0 = cy - sy * 0.5, y1 = cy + sy * 0.5;
    const z0 = cz - sz * 0.5, z1 = cz + sz * 0.5;
    pushFace([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], 0, 1, 0);
    pushFace([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], 0, -1, 0);
    pushFace([x0, y1, z1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], 0, 0, 1);
    pushFace([x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], 0, 0, -1);
    pushFace([x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], 1, 0, 0);
    pushFace([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], -1, 0, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function buildLandingFoundation(THREE, theme, bounds, matLib, group, ownedGeos, ownedMats) {
  const padMargin = 1.25;
  const x0 = bounds.minX - padMargin, x1 = bounds.maxX + padMargin;
  const z0 = bounds.minZ - padMargin, z1 = bounds.maxZ + padMargin;
  const pw = x1 - x0, pd = z1 - z0;
  const cx = bounds.centerX, cz = bounds.centerZ;
  const padH = PAD_TOP_Y - GROUND_Y;

  const padBoxes = [
    // Main armored blast-pad slab resting flush on ground
    [cx, GROUND_Y + padH * 0.5, cz, pw, padH, pd],
    // Stepped perimeter curb beams around the pad
    [cx, PAD_TOP_Y + 0.025, z0 + 0.18, pw, 0.05, 0.36],
    [cx, PAD_TOP_Y + 0.025, z1 - 0.18, pw, 0.05, 0.36],
    [x0 + 0.18, PAD_TOP_Y + 0.025, cz, 0.36, 0.05, pd - 0.72],
    [x1 - 0.18, PAD_TOP_Y + 0.025, cz, 0.36, 0.05, pd - 0.72],
  ];

  // Heavy industrial landing legs / stabilizer feet anchoring the station hull onto the planet pad
  const strutBoxes = [];
  const legCorners = [
    [bounds.minX + 0.6, bounds.minZ + 0.6],
    [bounds.maxX - 0.6, bounds.minZ + 0.6],
    [bounds.minX + 0.6, bounds.maxZ - 0.6],
    [bounds.maxX - 0.6, bounds.maxZ - 0.6],
  ];
  // Add mid-span support legs on larger multi-room footprints
  if (bounds.width >= 24) {
    legCorners.push([cx, bounds.minZ + 0.6], [cx, bounds.maxZ - 0.6]);
  }
  if (bounds.depth >= 18) {
    legCorners.push([bounds.minX + 0.6, cz], [bounds.maxX - 0.6, cz]);
  }
  for (const [lx, lz] of legCorners) {
    const outX = lx < cx ? -0.55 : (lx > cx ? 0.55 : 0);
    const outZ = lz < cz ? -0.55 : (lz > cz ? 0.55 : 0);
    const fx = lx + outX, fz = lz + outZ;
    // Heavy armored footplate grounded on pad
    padBoxes.push([fx, PAD_TOP_Y + 0.06, fz, 0.92, 0.12, 0.92]);
    // Hydraulic shock strut column connecting footplate up to underside hull belly
    strutBoxes.push([fx, PAD_TOP_Y + 0.24, fz, 0.34, 0.36, 0.34]);
    strutBoxes.push([(fx + lx) * 0.5, -0.54, (fz + lz) * 0.5, 0.42, 0.28, 0.42]);
    if (theme === 'ocean') {
      // Deep sea platform pilings plunging down into the dark water
      strutBoxes.push([fx, GROUND_Y - 1.2, fz, 0.55, 2.4, 0.55]);
    }
  }

  const padGeo = mergeBoxList(THREE, padBoxes);
  ownedGeos.push(padGeo);
  const padMat = (matLib && matLib.hullDark) || (() => {
    const m = new THREE.MeshStandardMaterial({ color: 0x1a1e26, roughness: 0.78, metalness: 0.48 });
    ownedMats.push(m);
    return m;
  })();
  const padMesh = new THREE.Mesh(padGeo, padMat);
  padMesh.name = 'terrain-landing-pad';
  padMesh.castShadow = true;
  padMesh.receiveShadow = true;
  group.add(padMesh);

  const strutGeo = mergeBoxList(THREE, strutBoxes);
  ownedGeos.push(strutGeo);
  const strutMat = (matLib && matLib.metal) || (() => {
    const m = new THREE.MeshStandardMaterial({ color: 0x3b4454, roughness: 0.42, metalness: 0.78 });
    ownedMats.push(m);
    return m;
  })();
  const strutMesh = new THREE.Mesh(strutGeo, strutMat);
  strutMesh.name = 'terrain-landing-struts';
  strutMesh.castShadow = true;
  strutMesh.receiveShadow = true;
  group.add(strutMesh);

  // Perimeter landing pad beacons (2 InstancedMeshes = 2 draw calls total!)
  const beaconPts = [
    [x0 + 0.32, z0 + 0.32],
    [x1 - 0.32, z0 + 0.32],
    [x0 + 0.32, z1 - 0.32],
    [x1 - 0.32, z1 - 0.32],
    [cx, z0 + 0.28],
    [cx, z1 - 0.28],
    [x0 + 0.28, cz],
    [x1 - 0.28, cz],
  ];
  const postGeo = new THREE.CylinderGeometry(0.085, 0.115, 0.30, 8);
  const lensGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.075, 8);
  ownedGeos.push(postGeo, lensGeo);

  const postMat = (matLib && matLib.wallTrim) || (() => {
    const m = new THREE.MeshStandardMaterial({ color: 0x202630, roughness: 0.52, metalness: 0.72 });
    ownedMats.push(m);
    return m;
  })();
  const beaconHex = (theme === 'ice' || theme === 'ocean') ? 0x4ecedd : 0xf2b354;
  const lensMat = new THREE.MeshStandardMaterial({
    color: beaconHex,
    emissive: new THREE.Color(beaconHex),
    emissiveIntensity: 1.85,
    roughness: 0.25,
    metalness: 0.1,
  });
  ownedMats.push(lensMat);

  const postInst = new THREE.InstancedMesh(postGeo, postMat, beaconPts.length);
  postInst.name = 'terrain-beacon-posts';
  postInst.castShadow = true;
  postInst.receiveShadow = true;

  const lensInst = new THREE.InstancedMesh(lensGeo, lensMat, beaconPts.length);
  lensInst.name = 'terrain-beacon-lenses';
  lensInst.castShadow = false;
  lensInst.receiveShadow = false;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < beaconPts.length; i++) {
    const [bx, bz] = beaconPts[i];
    dummy.position.set(bx, PAD_TOP_Y + 0.16, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(bx, PAD_TOP_Y + 0.33, bz);
    dummy.updateMatrix();
    lensInst.setMatrixAt(i, dummy.matrix);
  }
  postInst.instanceMatrix.needsUpdate = true;
  lensInst.instanceMatrix.needsUpdate = true;
  group.add(postInst, lensInst);

  return { beaconLensMat: lensMat };
}

/* ============================================================================
 *  Sculpted Biome Archetype Geometries (InstancedMesh — 1 draw call per kind!)
 * ============================================================================ */

function buildCraterBowlGeo(THREE) {
  // Lathe profile: sunken flat-ish bowl center -> raised sharp crater rim -> gradual ejecta slope to 0
  const pts = [
    new THREE.Vector2(0.00, -0.22),
    new THREE.Vector2(0.35, -0.20),
    new THREE.Vector2(0.62, -0.10),
    new THREE.Vector2(0.82,  0.14),
    new THREE.Vector2(0.95,  0.22), // crest of rim
    new THREE.Vector2(1.16,  0.11),
    new THREE.Vector2(1.42,  0.02),
    new THREE.Vector2(1.60, -0.02),
  ];
  const g = new THREE.LatheGeometry(pts, 18);
  g.computeVertexNormals();
  return g;
}

function buildBoulderGeo(THREE, seed = 1) {
  const g = new THREE.DodecahedronGeometry(0.65, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = 0.78 + 0.38 * h01(Math.round(x * 13), Math.round(z * 13) + Math.round(y * 7), 900 + seed);
    pos.setXYZ(i, x * k, y * k * 0.72, z * k);
  }
  g.computeVertexNormals();
  return g;
}

function buildConiferCrownGeo(THREE) {
  // 3 stacked tapered pine tiers merged into a single crisp BufferGeometry
  const tiers = [
    { rBot: 1.05, rTop: 0.22, h: 1.25, yBase: 0.55 },
    { rBot: 0.84, rTop: 0.16, h: 1.15, yBase: 1.40 },
    { rBot: 0.58, rTop: 0.02, h: 1.05, yBase: 2.20 },
  ];
  const pos = [], norm = [], idx = [];
  let vOff = 0;
  const segs = 7;
  for (const t of tiers) {
    const cy = t.yBase + t.h * 0.5;
    const cg = new THREE.CylinderGeometry(t.rTop, t.rBot, t.h, segs, 1, false);
    cg.translate(0, cy, 0);
    const p = cg.getAttribute('position');
    const n = cg.getAttribute('normal');
    const ind = cg.getIndex();
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      norm.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    for (let i = 0; i < ind.count; i++) idx.push(ind.getX(i) + vOff);
    vOff += p.count;
    cg.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

function buildBroadleafCrownGeo(THREE) {
  // Multi-lobed old-growth canopy cluster (5 offset faceted lobes — cauliflower silhouette, never one smooth ball!)
  const lobes = [
    [ 0.00, 2.35,  0.00, 1.08],
    [ 0.62, 2.02,  0.34, 0.78],
    [-0.58, 2.08,  0.42, 0.82],
    [ 0.26, 1.98, -0.64, 0.80],
    [-0.45, 1.95, -0.46, 0.74],
  ];
  const pos = [], norm = [], idx = [];
  let vOff = 0;
  for (const [lx, ly, lz, r] of lobes) {
    const sg = new THREE.IcosahedronGeometry(r, 0);
    sg.scale(1.05, 0.76, 1.05);
    sg.translate(lx, ly, lz);
    const p = sg.getAttribute('position');
    const n = sg.getAttribute('normal');
    const ind = sg.getIndex();
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      norm.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    if (ind) {
      for (let i = 0; i < ind.count; i++) idx.push(ind.getX(i) + vOff);
    } else {
      for (let i = 0; i < p.count; i++) idx.push(vOff + i);
    }
    vOff += p.count;
    sg.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

function buildFernClusterGeo(THREE) {
  // 5 arcing low dark-emerald fern fronds radiating from center
  const pos = [], norm = [], idx = [];
  let vOff = 0;
  for (let k = 0; k < 5; k++) {
    const ang = (k / 5) * Math.PI * 2 + 0.2;
    const fg = new THREE.BoxGeometry(0.18, 0.05, 0.75);
    fg.translate(0, 0.16, 0.34);
    fg.rotateX(-0.32);
    fg.rotateY(ang);
    const p = fg.getAttribute('position');
    const n = fg.getAttribute('normal');
    const ind = fg.getIndex();
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      norm.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    for (let i = 0; i < ind.count; i++) idx.push(ind.getX(i) + vOff);
    vOff += p.count;
    fg.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

function buildCrystalClusterGeo(THREE) {
  // 3 tilted hexagonal glacial ice spires emerging from one base
  const spires = [
    { r: 0.24, h: 1.85, rx: 0.08, rz: -0.06, ox: 0.0, oz: 0.0 },
    { r: 0.18, h: 1.25, rx: -0.26, rz: 0.24, ox: 0.20, oz: -0.14 },
    { r: 0.15, h: 0.95, rx: 0.22, rz: 0.28, ox: -0.18, oz: 0.16 },
  ];
  const pos = [], norm = [], idx = [];
  let vOff = 0;
  for (const s of spires) {
    const cg = new THREE.CylinderGeometry(0.02, s.r, s.h, 6, 1, false);
    cg.translate(0, s.h * 0.45, 0);
    cg.rotateX(s.rx);
    cg.rotateZ(s.rz);
    cg.translate(s.ox, 0, s.oz);
    const p = cg.getAttribute('position');
    const n = cg.getAttribute('normal');
    const ind = cg.getIndex();
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      norm.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    for (let i = 0; i < ind.count; i++) idx.push(ind.getX(i) + vOff);
    vOff += p.count;
    cg.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

/* ============================================================================
 *  Deterministic Instanced Biome Scatter Builder (Total Terrain Draws < 15)
 * ============================================================================ */

function populateBiomeScatter(THREE, theme, bounds, clr, group, ownedGeos, ownedMats) {
  const cx = bounds.centerX, cz = bounds.centerZ;
  const maxRad = 62;
  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();
  const animated = { volcanicMat: null, canopyMeshes: [] };

  const insideRect = (r, x, z) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ;
  const distOutsideClearing = (x, z) => {
    const dx = Math.max(clr.minX - x, 0, x - clr.maxX);
    const dz = Math.max(clr.minZ - z, 0, z - clr.maxZ);
    return Math.hypot(dx, dz);
  };

  function emitInstanced(name, geo, mat, transforms, castShadow = true, receiveShadow = true) {
    if (!transforms.length) {
      geo.dispose();
      return null;
    }
    ownedGeos.push(geo);
    const inst = new THREE.InstancedMesh(geo, mat, transforms.length);
    inst.name = name;
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    for (let i = 0; i < transforms.length; i++) {
      const tr = transforms[i];
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(tr.rx || 0, tr.ry || 0, tr.rz || 0);
      dummy.scale.set(tr.sx, tr.sy, tr.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      if (tr.color) {
        colorTmp.setHex(tr.color);
        inst.setColorAt(i, colorTmp);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
    return inst;
  }

  if (theme === 'forest') {
    // Old-growth dark forest: dense canopy framing clearing + undergrowth right up to pad edge
    const trunks = [], conifers = [], broadleaf = [], ferns = [], rocks = [];
    const padRect = { minX: bounds.minX - 1.6, maxX: bounds.maxX + 1.6, minZ: bounds.minZ - 1.6, maxZ: bounds.maxZ + 1.6 };
    const step = 3.2;
    const minCellX = Math.floor((cx - maxRad) / step), maxCellX = Math.ceil((cx + maxRad) / step);
    const minCellZ = Math.floor((cz - maxRad) / step), maxCellZ = Math.ceil((cz + maxRad) / step);

    const coniferPalette = [0x112521, 0x17312a, 0x1d3b32, 0x142c26];
    const leafPalette = [0x182e1d, 0x223d24, 0x2c4b2b, 0x1c3621, 0x355732];

    for (let iz = minCellZ; iz <= maxCellZ; iz++) {
      for (let ix = minCellX; ix <= maxCellX; ix++) {
        const wx = (ix + 0.15 + h01(ix, iz, 11) * 0.7) * step;
        const wz = (iz + 0.15 + h01(ix, iz, 12) * 0.7) * step;
        const rad = Math.hypot(wx - cx, wz - cz);
        if (rad > maxRad || insideRect(padRect, wx, wz)) continue;

        const dClr = distOutsideClearing(wx, wz);
        const yGround = GROUND_Y + evalReliefY(theme, wx, wz, clr);
        const dens = vnoise(wx * 0.08, wz * 0.08, 21) * 0.65 + vnoise(wx * 0.19, wz * 0.19, 22) * 0.35;
        const edgeBoost = dClr > 0 && dClr < 8.0 ? (1.0 - dClr / 8.0) * 0.38 : 0;
        const horizonThin = 1.0 - smoothstep(38, maxRad, rad) * 0.6;

        // Trees outside the clearing (thickened along clearing rim!)
        if (!insideRect(clr, wx, wz) && h01(ix, iz, 13) < (dens * 0.78 + edgeBoost) * horizonThin) {
          const isConifer = (vnoise(wx * 0.09, wz * 0.09, 25) > 0.52) ? (h01(ix, iz, 14) < 0.72) : (h01(ix, iz, 14) < 0.35);
          const sc = (0.72 + h01(ix, iz, 15) * 0.75) * (dClr < 5 ? 0.92 : 1.08);
          const ry = h01(ix, iz, 16) * Math.PI * 2;
          trunks.push({ x: wx, y: yGround + 0.65 * sc, z: wz, ry, sx: 0.22 * sc, sy: 1.45 * sc, sz: 0.22 * sc });
          if (isConifer) {
            const col = coniferPalette[Math.floor(h01(ix, iz, 17) * coniferPalette.length)];
            conifers.push({ x: wx, y: yGround, z: wz, ry, sx: sc, sy: sc * (0.95 + h01(ix, iz, 18) * 0.3), sz: sc, color: col });
          } else {
            const col = leafPalette[Math.floor(h01(ix, iz, 17) * leafPalette.length)];
            broadleaf.push({ x: wx, y: yGround, z: wz, ry, sx: sc * 1.05, sy: sc * (0.88 + h01(ix, iz, 18) * 0.28), sz: sc * 1.05, color: col });
          }
        } else if (h01(ix, iz, 19) < (0.48 + edgeBoost * 0.9) * horizonThin) {
          // Undergrowth ferns & mossy rocks (allowed inside clearing margin around pad!)
          const pick = h01(ix, iz, 20);
          const ry = h01(ix, iz, 21) * Math.PI * 2;
          if (pick < 0.72) {
            const sc = 0.65 + h01(ix, iz, 22) * 0.85;
            ferns.push({ x: wx, y: yGround, z: wz, ry, sx: sc, sy: sc, sz: sc, color: leafPalette[Math.floor(h01(ix, iz, 23) * leafPalette.length)] });
          } else {
            const sc = 0.45 + h01(ix, iz, 24) * 0.95;
            rocks.push({ x: wx, y: yGround + 0.16 * sc, z: wz, ry, sx: sc * 1.2, sy: sc * 0.75, sz: sc });
          }
        }
      }
    }

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x291f16, roughness: 0.92, metalness: 0.04 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.04 });
    const fernMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.04 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x2e3430, roughness: 0.88, metalness: 0.14 });
    ownedMats.push(trunkMat, canopyMat, fernMat, rockMat);

    emitInstanced('forest-trunks', new THREE.CylinderGeometry(0.45, 0.75, 1.0, 6), trunkMat, trunks, true, true);
    const cInst = emitInstanced('forest-conifers', buildConiferCrownGeo(THREE), canopyMat, conifers, true, true);
    const bInst = emitInstanced('forest-broadleaf', buildBroadleafCrownGeo(THREE), canopyMat, broadleaf, true, true);
    emitInstanced('forest-ferns', buildFernClusterGeo(THREE), fernMat, ferns, false, true);
    emitInstanced('forest-rocks', buildBoulderGeo(THREE, 2), rockMat, rocks, true, true);
    if (cInst) animated.canopyMeshes.push(cInst);
    if (bInst) animated.canopyMeshes.push(bInst);
    return animated;
  }

  if (theme === 'moon') {
    // Lunar mare plain: multi-scale crater hierarchy + sharp dark-grey lunar boulders
    const craters = [], rocks = [];
    const padRect = { minX: bounds.minX - 2.0, maxX: bounds.maxX + 2.0, minZ: bounds.minZ - 2.0, maxZ: bounds.maxZ + 2.0 };
    const craterTones = [0x3d3c42, 0x4b494d, 0x5c5855, 0x35353b];
    const rockTones = [0x3a3a42, 0x4e4c50, 0x625e5a];

    // Large + medium craters
    for (const grid of [
      { step: 13.5, prob: 0.42, rMin: 2.2, rMax: 4.8, salt: 31 },
      { step: 6.2,  prob: 0.36, rMin: 0.65, rMax: 1.85, salt: 41 },
    ]) {
      const x0 = Math.floor((cx - maxRad) / grid.step), x1 = Math.ceil((cx + maxRad) / grid.step);
      const z0 = Math.floor((cz - maxRad) / grid.step), z1 = Math.ceil((cz + maxRad) / grid.step);
      for (let iz = z0; iz <= z1; iz++) {
        for (let ix = x0; ix <= x1; ix++) {
          if (h01(ix, iz, grid.salt) > grid.prob) continue;
          const wx = (ix + 0.15 + h01(ix, iz, grid.salt + 1) * 0.7) * grid.step;
          const wz = (iz + 0.15 + h01(ix, iz, grid.salt + 2) * 0.7) * grid.step;
          const rad = Math.hypot(wx - cx, wz - cz);
          if (rad > maxRad || insideRect(clr, wx, wz)) continue;
          const rSc = grid.rMin + h01(ix, iz, grid.salt + 3) * (grid.rMax - grid.rMin);
          const yGround = GROUND_Y + evalReliefY(theme, wx, wz, clr);
          const col = craterTones[Math.floor(h01(ix, iz, grid.salt + 4) * craterTones.length)];
          craters.push({ x: wx, y: yGround + 0.03, z: wz, ry: h01(ix, iz, grid.salt + 5) * Math.PI * 2, sx: rSc, sy: rSc * 0.42, sz: rSc, color: col });
        }
      }
    }

    // Angular ejecta boulders
    const bStep = 4.6;
    for (let iz = Math.floor((cz - maxRad) / bStep); iz <= Math.ceil((cz + maxRad) / bStep); iz++) {
      for (let ix = Math.floor((cx - maxRad) / bStep); ix <= Math.ceil((cx + maxRad) / bStep); ix++) {
        if (h01(ix, iz, 51) > 0.34) continue;
        const wx = (ix + 0.1 + h01(ix, iz, 52) * 0.8) * bStep;
        const wz = (iz + 0.1 + h01(ix, iz, 53) * 0.8) * bStep;
        const rad = Math.hypot(wx - cx, wz - cz);
        if (rad > maxRad || insideRect(padRect, wx, wz)) continue;
        const sc = 0.28 + Math.pow(h01(ix, iz, 54), 1.8) * 1.35;
        const yGround = GROUND_Y + evalReliefY(theme, wx, wz, clr);
        const col = rockTones[Math.floor(h01(ix, iz, 55) * rockTones.length)];
        rocks.push({ x: wx, y: yGround + sc * 0.22, z: wz, ry: h01(ix, iz, 56) * Math.PI * 2, sx: sc * 1.15, sy: sc * 0.82, sz: sc, color: col });
      }
    }

    const craterMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0.06 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.12 });
    ownedMats.push(craterMat, rockMat);

    emitInstanced('moon-craters', buildCraterBowlGeo(THREE), craterMat, craters, true, true);
    emitInstanced('moon-boulders', buildBoulderGeo(THREE, 7), rockMat, rocks, true, true);
    return animated;
  }

  if (theme === 'mars') {
    const craters = [], mesas = [], rocks = [];
    const padRect = { minX: bounds.minX - 2.0, maxX: bounds.maxX + 2.0, minZ: bounds.minZ - 2.0, maxZ: bounds.maxZ + 2.0 };
    const tones = [0x6e3624, 0x5c2d1e, 0x82422b, 0x4c251a];

    // Scattered mesas + craters + red boulders
    const step = 5.4;
    for (let iz = Math.floor((cz - maxRad) / step); iz <= Math.ceil((cz + maxRad) / step); iz++) {
      for (let ix = Math.floor((cx - maxRad) / step); ix <= Math.ceil((cx + maxRad) / step); ix++) {
        const wx = (ix + 0.15 + h01(ix, iz, 61) * 0.7) * step;
        const wz = (iz + 0.15 + h01(ix, iz, 62) * 0.7) * step;
        const rad = Math.hypot(wx - cx, wz - cz);
        if (rad > maxRad || insideRect(padRect, wx, wz)) continue;
        const yGround = GROUND_Y + evalReliefY(theme, wx, wz, clr);
        const pick = h01(ix, iz, 63);
        const col = tones[Math.floor(h01(ix, iz, 64) * tones.length)];
        const ry = h01(ix, iz, 65) * Math.PI * 2;
        if (!insideRect(clr, wx, wz) && pick < 0.12 && rad > 14) {
          const sc = 1.6 + h01(ix, iz, 66) * 2.4;
          mesas.push({ x: wx, y: yGround + sc * 0.42, z: wz, ry, sx: sc * 1.35, sy: sc * 0.85, sz: sc * 1.15, color: col });
        } else if (!insideRect(clr, wx, wz) && pick < 0.28) {
          const rSc = 1.0 + h01(ix, iz, 67) * 2.6;
          craters.push({ x: wx, y: yGround + 0.03, z: wz, ry, sx: rSc, sy: rSc * 0.36, sz: rSc, color: col });
        } else if (pick < 0.62) {
          const sc = 0.32 + Math.pow(h01(ix, iz, 68), 1.6) * 1.3;
          rocks.push({ x: wx, y: yGround + sc * 0.22, z: wz, ry, sx: sc * 1.2, sy: sc * 0.72, sz: sc, color: col });
        }
      }
    }

    const marsMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.90, metalness: 0.08 });
    ownedMats.push(marsMat);
    emitInstanced('mars-mesas', new THREE.CylinderGeometry(0.62, 1.05, 1.0, 7), marsMat, mesas, true, true);
    emitInstanced('mars-craters', buildCraterBowlGeo(THREE), marsMat, craters, true, true);
    emitInstanced('mars-boulders', buildBoulderGeo(THREE, 11), marsMat, rocks, true, true);
    return animated;
  }

  if (theme === 'ice') {
    const crystals = [], ridges = [], rocks = [];
    const padRect = { minX: bounds.minX - 2.0, maxX: bounds.maxX + 2.0, minZ: bounds.minZ - 2.0, maxZ: bounds.maxZ + 2.0 };
    const step = 4.8;
    for (let iz = Math.floor((cz - maxRad) / step); iz <= Math.ceil((cz + maxRad) / step); iz++) {
      for (let ix = Math.floor((cx - maxRad) / step); ix <= Math.ceil((cx + maxRad) / step); ix++) {
        const wx = (ix + 0.15 + h01(ix, iz, 71) * 0.7) * step;
        const wz = (iz + 0.15 + h01(ix, iz, 72) * 0.7) * step;
        const rad = Math.hypot(wx - cx, wz - cz);
        if (rad > maxRad || insideRect(padRect, wx, wz)) continue;
        const yGround = GROUND_Y + evalReliefY(theme, wx, wz, clr);
        const pick = h01(ix, iz, 73);
        const ry = h01(ix, iz, 74) * Math.PI * 2;
        if (!insideRect(clr, wx, wz) && pick < 0.24) {
          const sc = 0.75 + h01(ix, iz, 75) * 1.45;
          crystals.push({ x: wx, y: yGround, z: wz, ry, sx: sc, sy: sc * (0.9 + h01(ix, iz, 76) * 0.5), sz: sc });
        } else if (!insideRect(clr, wx, wz) && pick < 0.44) {
          const sc = 1.0 + h01(ix, iz, 77) * 1.8;
          ridges.push({ x: wx, y: yGround + sc * 0.22, z: wz, ry, sx: sc * 1.6, sy: sc * 0.62, sz: sc * 0.9 });
        } else if (pick < 0.64) {
          const sc = 0.35 + h01(ix, iz, 78) * 0.95;
          rocks.push({ x: wx, y: yGround + sc * 0.18, z: wz, ry, sx: sc, sy: sc * 0.7, sz: sc });
        }
      }
    }

    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x82d2e8,
      emissive: new THREE.Color(0x1b5a72),
      emissiveIntensity: 0.48,
      roughness: 0.18,
      metalness: 0.15,
    });
    const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x3a5b74, roughness: 0.38, metalness: 0.12 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x26323e, roughness: 0.76, metalness: 0.22 });
    ownedMats.push(crystalMat, ridgeMat, rockMat);

    emitInstanced('ice-crystals', buildCrystalClusterGeo(THREE), crystalMat, crystals, true, true);
    emitInstanced('ice-ridges', buildBoulderGeo(THREE, 15), ridgeMat, ridges, true, true);
    emitInstanced('ice-rocks', buildBoulderGeo(THREE, 19), rockMat, rocks, true, true);
    return animated;
  }

  if (theme === 'volcanic') {
    const columns = [], rocks = [], vents = [];
    const padRect = { minX: bounds.minX - 2.0, maxX: bounds.maxX + 2.0, minZ: bounds.minZ - 2.0, maxZ: bounds.maxZ + 2.0 };
    const step = 4.6;
    for (let iz = Math.floor((cz - maxRad) / step); iz <= Math.ceil((cz + maxRad) / step); iz++) {
      for (let ix = Math.floor((cx - maxRad) / step); ix <= Math.ceil((cx + maxRad) / step); ix++) {
        const wx = (ix + 0.15 + h01(ix, iz, 81) * 0.7) * step;
        const wz = (iz + 0.15 + h01(ix, iz, 82) * 0.7) * step;
        const rad = Math.hypot(wx - cx, wz - cz);
        if (rad > maxRad || insideRect(padRect, wx, wz)) continue;
        const yGround = GROUND_Y + evalReliefY(theme, wx, wz, clr);
        const pick = h01(ix, iz, 83);
        const ry = h01(ix, iz, 84) * Math.PI * 2;
        if (!insideRect(clr, wx, wz) && pick < 0.26) {
          const h = 0.9 + h01(ix, iz, 85) * 2.4;
          const r = 0.45 + h01(ix, iz, 86) * 0.75;
          columns.push({ x: wx, y: yGround + h * 0.45, z: wz, ry, sx: r, sy: h, sz: r });
        } else if (!insideRect(clr, wx, wz) && pick < 0.34) {
          const r = 0.7 + h01(ix, iz, 87) * 1.3;
          vents.push({ x: wx, y: yGround + 0.04, z: wz, ry, sx: r, sy: 1, sz: r });
        } else if (pick < 0.62) {
          const sc = 0.35 + h01(ix, iz, 88) * 1.1;
          rocks.push({ x: wx, y: yGround + sc * 0.22, z: wz, ry, sx: sc * 1.15, sy: sc * 0.85, sz: sc });
        }
      }
    }

    const basaltMat = new THREE.MeshStandardMaterial({ color: 0x221f26, roughness: 0.82, metalness: 0.24 });
    const ventMat = new THREE.MeshStandardMaterial({
      color: 0xff7728,
      emissive: new THREE.Color(0xff4a12),
      emissiveIntensity: 1.9,
      roughness: 0.4,
      metalness: 0.05,
    });
    ownedMats.push(basaltMat, ventMat);
    animated.volcanicMat = ventMat;

    emitInstanced('volcanic-columns', new THREE.CylinderGeometry(0.88, 1.0, 1.0, 6), basaltMat, columns, true, true);
    emitInstanced('volcanic-rocks', buildBoulderGeo(THREE, 23), basaltMat, rocks, true, true);
    const ventGeo = new THREE.CircleGeometry(0.65, 12);
    ventGeo.rotateX(-Math.PI / 2);
    emitInstanced('volcanic-vents', ventGeo, ventMat, vents, false, false);
    return animated;
  }

  if (theme === 'ocean') {
    // Sea stacks & dark offshore marker buoys
    const stacks = [], buoys = [];
    const step = 11.0;
    for (let iz = Math.floor((cz - maxRad) / step); iz <= Math.ceil((cz + maxRad) / step); iz++) {
      for (let ix = Math.floor((cx - maxRad) / step); ix <= Math.ceil((cx + maxRad) / step); ix++) {
        const wx = (ix + 0.2 + h01(ix, iz, 91) * 0.6) * step;
        const wz = (iz + 0.2 + h01(ix, iz, 92) * 0.6) * step;
        const rad = Math.hypot(wx - cx, wz - cz);
        if (rad > maxRad || insideRect(clr, wx, wz)) continue;
        const pick = h01(ix, iz, 93);
        if (pick < 0.22) {
          const sc = 1.0 + h01(ix, iz, 94) * 2.2;
          stacks.push({ x: wx, y: GROUND_Y + sc * 0.28, z: wz, ry: h01(ix, iz, 95) * Math.PI * 2, sx: sc * 1.1, sy: sc * 0.9, sz: sc });
        } else if (pick < 0.34) {
          buoys.push({ x: wx, y: GROUND_Y + 0.22, z: wz, sx: 0.28, sy: 0.55, sz: 0.28 });
        }
      }
    }
    const stackMat = new THREE.MeshStandardMaterial({ color: 0x1b242c, roughness: 0.72, metalness: 0.18 });
    const buoyMat = new THREE.MeshStandardMaterial({ color: 0xc89038, emissive: new THREE.Color(0x523210), emissiveIntensity: 0.6, roughness: 0.45, metalness: 0.65 });
    ownedMats.push(stackMat, buoyMat);
    emitInstanced('ocean-stacks', buildBoulderGeo(THREE, 29), stackMat, stacks, true, true);
    emitInstanced('ocean-buoys', new THREE.CylinderGeometry(0.45, 0.7, 1.0, 8), buoyMat, buoys, true, true);
    return animated;
  }

  // 'city' — surrounding industrial dark rooftop blocks & vents below station horizon
  const towers = [], beacons = [];
  const step = 9.0;
  for (let iz = Math.floor((cz - maxRad) / step); iz <= Math.ceil((cz + maxRad) / step); iz++) {
    for (let ix = Math.floor((cx - maxRad) / step); ix <= Math.ceil((cx + maxRad) / step); ix++) {
      const wx = (ix + 0.2 + h01(ix, iz, 101) * 0.6) * step;
      const wz = (iz + 0.2 + h01(ix, iz, 102) * 0.6) * step;
      const rad = Math.hypot(wx - cx, wz - cz);
      if (rad > maxRad || insideRect(clr, wx, wz)) continue;
      if (h01(ix, iz, 103) > 0.44) continue;
      const w = 2.2 + h01(ix, iz, 104) * 3.8;
      const d = 2.2 + h01(ix, iz, 105) * 3.8;
      const h = 0.65 + h01(ix, iz, 106) * 2.1;
      towers.push({ x: wx, y: GROUND_Y + h * 0.5, z: wz, sx: w, sy: h, sz: d });
      if (h > 1.7) {
        beacons.push({ x: wx, y: GROUND_Y + h + 0.10, z: wz, sx: 0.16, sy: 0.16, sz: 0.16 });
      }
    }
  }
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x1c212b, roughness: 0.66, metalness: 0.52 });
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0xff5a4e, emissive: new THREE.Color(0xff382e), emissiveIntensity: 2.0, roughness: 0.25 });
  ownedMats.push(towerMat, beaconMat);
  emitInstanced('city-structures', new THREE.BoxGeometry(1, 1, 1), towerMat, towers, true, true);
  emitInstanced('city-beacons', new THREE.BoxGeometry(1, 1, 1), beaconMat, beacons, false, false);
  return animated;
}

/* ============================================================================
 *  Main Export: createTerrain3D(THREE, matLib)
 * ============================================================================ */

export function createTerrain3D(THREE, matLib) {
  const group = new THREE.Group();
  group.name = 'terrain-3d';
  group.visible = false;

  let ownedGeos = [];
  let ownedMats = [];
  let ownedTexs = [];
  let curTheme = null;
  let curKey = '';
  let groundMat = null;
  let groundMaps = null;
  let beaconLensMat = null;
  let scatterAnim = null;
  let elapsed = 0;

  function clearBuilt() {
    while (group.children.length > 0) {
      const ch = group.children[group.children.length - 1];
      group.remove(ch);
      if (ch.isInstancedMesh && typeof ch.dispose === 'function') {
        try { ch.dispose(); } catch (_) {}
      }
    }
    for (const g of ownedGeos) {
      try { g.dispose(); } catch (_) {}
    }
    for (const m of ownedMats) {
      try { m.dispose(); } catch (_) {}
    }
    for (const t of ownedTexs) {
      try { t.dispose(); } catch (_) {}
    }
    ownedGeos = [];
    ownedMats = [];
    ownedTexs = [];
    groundMat = null;
    groundMaps = null;
    beaconLensMat = null;
    scatterAnim = null;
  }

  function normBounds(b) {
    if (!b || !Number.isFinite(b.minX) || !Number.isFinite(b.maxX)) {
      return { minX: 3, maxX: 21, minZ: 3, maxZ: 14, width: 18, depth: 11, centerX: 12, centerZ: 8.5 };
    }
    const width = Number.isFinite(b.width) ? b.width : (b.maxX - b.minX);
    const depth = Number.isFinite(b.depth) ? b.depth : (b.maxZ - b.minZ);
    return {
      minX: b.minX,
      maxX: b.maxX,
      minZ: b.minZ,
      maxZ: b.maxZ,
      width,
      depth,
      centerX: Number.isFinite(b.centerX) ? b.centerX : (b.minX + b.maxX) * 0.5,
      centerZ: Number.isFinite(b.centerZ) ? b.centerZ : (b.minZ + b.maxZ) * 0.5,
    };
  }

  function setTheme(themeId, stationBounds) {
    const canon = normalizeTerrainTheme(themeId);
    if (!canon) {
      curTheme = null;
      curKey = '';
      group.visible = false;
      return null;
    }

    const bounds = normBounds(stationBounds);
    const key = `${canon}|${bounds.minX.toFixed(1)},${bounds.maxX.toFixed(1)},${bounds.minZ.toFixed(1)},${bounds.maxZ.toFixed(1)}`;
    if (key === curKey && groundMat) {
      group.visible = true;
      return canon;
    }

    clearBuilt();
    curTheme = canon;
    curKey = key;

    // Station clearing box (matches terrain.js clearing law: station footprint + generous margin)
    const clrMargin = canon === 'forest' ? 2.6 : 2.8;
    const clr = {
      minX: bounds.minX - clrMargin,
      maxX: bounds.maxX + clrMargin,
      minZ: bounds.minZ - clrMargin,
      maxZ: bounds.maxZ + clrMargin,
    };

    // 1. Procedural PBR ground textures (albedo + normal + roughness + optional emissive)
    const repeat = canon === 'city' ? 26 : canon === 'ocean' ? 22 : 20;
    const maps = bakeGroundTextures(THREE, canon, repeat);
    groundMaps = maps;
    ownedTexs.push(maps.map, maps.normalMap, maps.roughnessMap);
    if (maps.emissiveMap) ownedTexs.push(maps.emissiveMap);

    const gMatOpts = {
      map: maps.map,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: maps.roughnessMap,
      roughness: 1.0,
      metalness: canon === 'ice' ? 0.16 : canon === 'ocean' ? 0.24 : canon === 'city' ? 0.34 : 0.06,
      vertexColors: true,
    };
    if (maps.emissiveMap) {
      gMatOpts.emissive = new THREE.Color(canon === 'volcanic' ? 0xff6220 : 0xffffff);
      gMatOpts.emissiveMap = maps.emissiveMap;
      gMatOpts.emissiveIntensity = canon === 'volcanic' ? 1.35 : 0.85;
    }
    groundMat = new THREE.MeshStandardMaterial(gMatOpts);
    ownedMats.push(groundMat);

    const groundGeo = buildGroundDiscGeometry(THREE, canon, bounds, clr);
    ownedGeos.push(groundGeo);
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.name = `terrain-ground-${canon}`;
    groundMesh.castShadow = false;
    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    // 2. Industrial armored landing pad, stabilizer struts & perimeter beacons
    const padRefs = buildLandingFoundation(THREE, canon, bounds, matLib, group, ownedGeos, ownedMats);
    beaconLensMat = padRefs.beaconLensMat;

    // 3. Deterministic instanced 3D planetary biome scatter
    scatterAnim = populateBiomeScatter(THREE, canon, bounds, clr, group, ownedGeos, ownedMats);

    group.visible = true;
    return canon;
  }

  function setVisible(on) {
    group.visible = !!on && !!curTheme;
  }

  function update(dt, _now) {
    if (!group.visible || !curTheme) return;
    const step = (Number.isFinite(dt) && dt > 0 && dt < 1.0) ? dt : 0.016;
    elapsed += step;

    // Gentle landing pad beacon pulse
    if (beaconLensMat) {
      beaconLensMat.emissiveIntensity = 1.35 + 0.65 * Math.sin(elapsed * 2.6);
    }

    // Biome-specific living motion
    if (curTheme === 'ocean' && groundMaps) {
      groundMaps.map.offset.x = (elapsed * 0.018) % 1;
      groundMaps.map.offset.y = (elapsed * 0.011) % 1;
      groundMaps.normalMap.offset.x = (elapsed * 0.024) % 1;
      groundMaps.normalMap.offset.y = (-elapsed * 0.015) % 1;
    } else if (curTheme === 'volcanic') {
      const magmaBreath = 1.15 + 0.55 * Math.sin(elapsed * 1.8);
      if (groundMat) groundMat.emissiveIntensity = magmaBreath;
      if (scatterAnim && scatterAnim.volcanicMat) {
        scatterAnim.volcanicMat.emissiveIntensity = 1.4 + 0.75 * Math.sin(elapsed * 2.1 + 0.7);
      }
    } else if (curTheme === 'forest' && scatterAnim && scatterAnim.canopyMeshes.length) {
      // Subtle forest canopy wind sway
      const sway = Math.sin(elapsed * 0.85) * 0.012;
      for (const cm of scatterAnim.canopyMeshes) {
        cm.position.x = sway;
      }
    }
  }

  function dispose() {
    clearBuilt();
    curTheme = null;
    curKey = '';
  }

  return { group, setTheme, setVisible, update, dispose };
}
