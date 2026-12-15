/* SWITCHYARD 3D — cadet-3d.js
 * Iconic articulated 3D Switchyard Cadet & Multi-Agent Crew character rig.
 * Supports all 54 DATA.SKINS silhouettes/palettes/accessories, Overseer vs Specialist
 * identity accents, and procedural idle / walk / sit / type / sleep / await poses.
 *
 * Shared contract:
 *  - 1 WorldModel tile = 1.0 world unit, Y-up, feet strictly at y = 0.000, facing +Z.
 *  - Standing height ~1.06 units (well-proportioned against 1.0u tiles & 1.65u walls).
 *  - Accepts (THREE, matLib, appearance?) where appearance = { color, skin, isHero, role }.
 *  - Every structural mesh sets castShadow = true & receiveShadow = true.
 */

import { mergeGeometries } from '../vendor/three/BufferGeometryUtils.js';

const CYAN_HEX = 0x4ecedd;
const AMBER_HEX = 0xf2b354;
const BRASS_HEX = 0xc89646;
const GOLD_HEX = 0xe8b44c;

export const SKIN_PRESETS = {
  // Core Switchyard Cadets & Blank Variants
  blank:          { suit: 0xe3e7ee, trim: 0xbac3cf, visor: 0x070d14, eye: 0x4ecedd, metal: 0.08, rough: 0.42, acc: 'antenna' },
  station_minion: { suit: 0xe7ebf2, trim: 0xc2cbd6, visor: 0x081018, eye: 0x5ce2f0, metal: 0.08, rough: 0.40, acc: 'antenna' },
  minionchar:     { suit: 0xe7ebf2, trim: 0xc2cbd6, visor: 0x081018, eye: 0x5ce2f0, metal: 0.08, rough: 0.40, acc: 'antenna' },
  astronaut:      { suit: 0xe6e4dc, trim: 0xc89646, visor: 0x3b2a08, eye: 0xf6c453, metal: 0.14, rough: 0.40, acc: 'astro_gold' },
  blank_blue:     { suit: 0x4e79a8, trim: 0x2c4a6b, visor: 0x07101a, eye: 0x6ce8ff, metal: 0.18, rough: 0.42, acc: 'antenna' },
  blank_green:    { suit: 0x4b8764, trim: 0x2c573e, visor: 0x07140d, eye: 0x76f5b0, metal: 0.18, rough: 0.42, acc: 'antenna' },
  blank_red:      { suit: 0xa64642, trim: 0x692926, visor: 0x180909, eye: 0xff8a7a, metal: 0.18, rough: 0.42, acc: 'antenna' },
  blank_amber:    { suit: 0xc98d3c, trim: 0x80561f, visor: 0x160f06, eye: 0xffd573, metal: 0.18, rough: 0.42, acc: 'antenna' },

  // Mechanical / Sci-Fi / Tactical
  robot:          { suit: 0x7a8796, trim: 0x4a5562, visor: 0x0c141c, eye: 0x4ecedd, metal: 0.62, rough: 0.34, acc: 'robot_antennae' },
  crthead:        { suit: 0x4e555e, trim: 0xc89646, visor: 0x06161b, eye: 0x5bf2ff, metal: 0.42, rough: 0.44, acc: 'crt' },
  ultron:         { suit: 0x535c6b, trim: 0x2c323c, visor: 0x180708, eye: 0xff4c4c, metal: 0.72, rough: 0.28, acc: 'ultron_crest' },
  ultrondroid:    { suit: 0x444c59, trim: 0x707b8c, visor: 0x1a0808, eye: 0xff5a45, metal: 0.75, rough: 0.26, acc: 'ultron_crest' },
  endoskeleton:   { suit: 0x8d97a6, trim: 0x434a54, visor: 0x140606, eye: 0xff3b3b, metal: 0.85, rough: 0.22, acc: 'robot_antennae' },
  robocop:        { suit: 0x7e8a9c, trim: 0x2a313b, visor: 0x0d121a, eye: 0x78d6ff, metal: 0.78, rough: 0.24, acc: 'visor_tactical' },
  masterchief:    { suit: 0x4c6144, trim: 0x2e3b29, visor: 0x4a3409, eye: 0xf4bd47, metal: 0.36, rough: 0.44, acc: 'visor_tactical' },
  crewmate:       { suit: 0xb83c3c, trim: 0x7a2424, visor: 0x528ea6, eye: 0xc6f6ff, metal: 0.10, rough: 0.46, acc: 'crew_pack' },
  xenomorph:      { suit: 0x20252e, trim: 0x394252, visor: 0x0b0e14, eye: 0x82d8c8, metal: 0.48, rough: 0.26, acc: 'xeno_crest' },
  alien:          { suit: 0x5e8f66, trim: 0x37593d, visor: 0x08140d, eye: 0x8dff7a, metal: 0.12, rough: 0.46, acc: 'horns_alien' },
  reptilian:      { suit: 0x496b47, trim: 0x806a38, visor: 0x161206, eye: 0xf0c948, metal: 0.18, rough: 0.50, acc: 'horns_alien' },

  // Arcane / Dark / Masked
  voidwizard:     { suit: 0x383054, trim: 0xc89646, visor: 0x0c071a, eye: 0xb878ff, metal: 0.22, rough: 0.52, acc: 'wizard_hat' },
  plaguedoctor:   { suit: 0x2a2930, trim: 0xb58942, visor: 0x120f0a, eye: 0xf2b354, metal: 0.24, rough: 0.58, acc: 'plague_beak' },
  grimreaper:     { suit: 0x22242c, trim: 0x4c5261, visor: 0x08090d, eye: 0x7de8ff, metal: 0.20, rough: 0.62, acc: 'hood' },
  ghostface:      { suit: 0x1d1f26, trim: 0xdbe0e8, visor: 0x090a0e, eye: 0xdce4f0, metal: 0.14, rough: 0.60, acc: 'hood' },
  skeleton:       { suit: 0xdad7cc, trim: 0x282c34, visor: 0x0b0d11, eye: 0x7cf0ff, metal: 0.10, rough: 0.54, acc: 'skull_ribs' },
  caseyjones:     { suit: 0x3a404c, trim: 0xdadce0, visor: 0x12151c, eye: 0x82d8f0, metal: 0.24, rough: 0.52, acc: 'hockey_mask' },
  catwoman:       { suit: 0x262833, trim: 0x5c6278, visor: 0x0f121a, eye: 0x72f0c8, metal: 0.34, rough: 0.32, acc: 'ears_cat' },
  gothgirl:       { suit: 0x2c2636, trim: 0x8f4578, visor: 0x120b18, eye: 0xe66ec2, metal: 0.18, rough: 0.48, acc: 'crown' },

  // Noir / Agents / Suits
  secretagent:    { suit: 0x282e38, trim: 0x171b22, visor: 0x090c12, eye: 0x5ed6f0, metal: 0.26, rough: 0.46, acc: 'fedora' },
  heisenberg:     { suit: 0x383430, trim: 0xc29340, visor: 0x141008, eye: 0x62e2f5, metal: 0.18, rough: 0.52, acc: 'fedora' },
  morpheus:       { suit: 0x23262e, trim: 0x344a3c, visor: 0x07120c, eye: 0x5ee68a, metal: 0.28, rough: 0.38, acc: 'shades' },
  tonymontana:    { suit: 0xdadce0, trim: 0x8a2c32, visor: 0x140d0f, eye: 0xf0b858, metal: 0.14, rough: 0.48, acc: 'fedora' },
  drevil:         { suit: 0x5c626d, trim: 0x3c414a, visor: 0x0e1014, eye: 0x7cc8e8, metal: 0.20, rough: 0.50, acc: 'collar_high' },
  austinpowers:   { suit: 0x3e528a, trim: 0xe2dfd7, visor: 0x121626, eye: 0x82dcff, metal: 0.14, rough: 0.48, acc: 'glasses_round' },
  samaltman:      { suit: 0x3a4352, trim: 0x6e7c91, visor: 0x0b1018, eye: 0x5ee4f5, metal: 0.20, rough: 0.46, acc: 'antenna' },
  dario:          { suit: 0x46414d, trim: 0xc99662, visor: 0x100d14, eye: 0xf2b354, metal: 0.18, rough: 0.48, acc: 'glasses_round' },
  elonmusk:       { suit: 0x2b303a, trim: 0x9aa4b5, visor: 0x0a0d14, eye: 0x62e2ff, metal: 0.34, rough: 0.38, acc: 'collar_high' },
  tylerdurden:    { suit: 0x8c3535, trim: 0x2d2a2e, visor: 0x1a0b0d, eye: 0xf29f54, metal: 0.18, rough: 0.50, acc: 'shades' },
  rickybobby:     { suit: 0xdde0e6, trim: 0xc4423b, visor: 0x12141a, eye: 0xf4c44e, metal: 0.20, rough: 0.38, acc: 'visor_tactical' },

  // Creatures / Cartoons / Icons
  bear:           { suit: 0x7d5d42, trim: 0x523b28, visor: 0x140e09, eye: 0xf2c46d, metal: 0.08, rough: 0.68, acc: 'ears_bear' },
  freddyfazbear:  { suit: 0x735238, trim: 0x252024, visor: 0x140d08, eye: 0x62d4ff, metal: 0.22, rough: 0.54, acc: 'bear_tophat' },
  capybara:       { suit: 0x876c50, trim: 0x5c4835, visor: 0x14100b, eye: 0xebd18a, metal: 0.08, rough: 0.68, acc: 'ears_bear' },
  pepe:           { suit: 0x56824d, trim: 0x3b5978, visor: 0x0d170c, eye: 0x8cf298, metal: 0.10, rough: 0.54, acc: 'frog_eyes' },
  ninjaturtle:    { suit: 0x4d7845, trim: 0x7c5a34, visor: 0x0e180d, eye: 0x59d4f5, metal: 0.14, rough: 0.50, acc: 'bandana' },
  pikachu:        { suit: 0xd9b53d, trim: 0x9c6e22, visor: 0x181307, eye: 0xffe478, metal: 0.10, rough: 0.48, acc: 'ears_pika' },
  finn:           { suit: 0x4580b5, trim: 0xe6e8ed, visor: 0x0d141c, eye: 0x78e6ff, metal: 0.08, rough: 0.50, acc: 'ears_bear' },
  vaultboy:       { suit: 0x345e9c, trim: 0xe0b63f, visor: 0x0a1324, eye: 0x72f0ff, metal: 0.16, rough: 0.44, acc: 'antenna' },
  ricksanchez:    { suit: 0xdbe0e8, trim: 0x7eb6cc, visor: 0x0d1820, eye: 0x62f2ff, metal: 0.14, rough: 0.44, acc: 'spiky_crest' },
  harrypotter:    { suit: 0x2d2c36, trim: 0x9c3636, visor: 0x100d12, eye: 0xf4c453, metal: 0.14, rough: 0.54, acc: 'glasses_round' },
  catinthehat:    { suit: 0x24262e, trim: 0xc83e3b, visor: 0x0b0c10, eye: 0x82e6ff, metal: 0.12, rough: 0.52, acc: 'tall_hat' },
  yellowminion:   { suit: 0xd4b63c, trim: 0x3b5882, visor: 0x16140a, eye: 0x8ee8ff, metal: 0.14, rough: 0.46, acc: 'goggle_mono' },

  // Stylized Characters
  baddie:         { suit: 0x3d2e42, trim: 0xc9588a, visor: 0x140b16, eye: 0xff78b8, metal: 0.22, rough: 0.42, acc: 'crown' },
  candyprincess:  { suit: 0xd18ca8, trim: 0xe6c878, visor: 0x1a0e14, eye: 0xffe0f0, metal: 0.16, rough: 0.42, acc: 'crown' },
  bunnycutie:     { suit: 0xc7a3b5, trim: 0x433b4a, visor: 0x160f14, eye: 0xff9cd0, metal: 0.14, rough: 0.46, acc: 'ears_bunny' },
  bikini:         { suit: 0xc4956e, trim: 0x47a8b5, visor: 0x14100d, eye: 0x72f0ff, metal: 0.10, rough: 0.48, acc: 'shades' },
  animegirl:      { suit: 0x455880, trim: 0xd9739c, visor: 0x0e1320, eye: 0x8ce8ff, metal: 0.16, rough: 0.44, acc: 'headphones' },
};

const FALLBACK_SUITS = [
  { suit: 0xe3e7ee, trim: 0xbac3cf, visor: 0x070d14, eye: 0x4ecedd, metal: 0.08, rough: 0.42, acc: 'antenna' },
  { suit: 0x525d6e, trim: 0x343c48, visor: 0x090f16, eye: 0x5ee4f5, metal: 0.52, rough: 0.36, acc: 'antenna' },
  { suit: 0x53664c, trim: 0x33402e, visor: 0x0a120a, eye: 0xf2b354, metal: 0.28, rough: 0.44, acc: 'visor_tactical' },
  { suit: 0x463d5c, trim: 0x2c263b, visor: 0x0d0a16, eye: 0xb078ff, metal: 0.34, rough: 0.42, acc: 'antenna' },
  { suit: 0x8a7456, trim: 0x5c4c37, visor: 0x14100a, eye: 0xf4c453, metal: 0.26, rough: 0.46, acc: 'antenna' },
];

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function resolveSkinPreset(skinId) {
  const key = String(skinId || 'blank').toLowerCase().trim();
  if (SKIN_PRESETS[key]) return SKIN_PRESETS[key];
  return FALLBACK_SUITS[hashStr(key) % FALLBACK_SUITS.length];
}

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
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
  const cx = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cx, size * 0.06, cx, cx, size * 0.48);
  grad.addColorStop(0.0, 'rgba(2, 6, 10, 0.56)');
  grad.addColorStop(0.52, 'rgba(2, 6, 10, 0.28)');
  grad.addColorStop(0.82, 'rgba(2, 6, 10, 0.08)');
  grad.addColorStop(1.0, 'rgba(2, 6, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export function createCadet3D(THREE, matLib, appearance = null) {
  const ownedGeos = new Set();
  const ownedMats = [];
  const ownedTexs = [];

  function trackGeo(g) { ownedGeos.add(g); return g; }
  function trackMat(m) { ownedMats.push(m); return m; }
  function trackTex(t) { if (t) ownedTexs.push(t); return t; }

  const ml = matLib || {};
  const app = appearance && typeof appearance === 'object' ? appearance : {};
  const isHero = !!app.isHero;
  const preset = resolveSkinPreset(app.skin);

  // Determine per-agent accent color (Overseer keeps crisp cyan visor + brushed gold shoulder trim)
  const accentColor = new THREE.Color(preset.eye);
  if (!isHero && app.color) {
    try { accentColor.set(app.color); } catch (_) {}
  }
  const trimAccentHex = app.uniform ? 0xfaba50 : isHero ? GOLD_HEX : accentColor.getHex();

  // Primary suit armor material (matte ceramic white by default; distinct industrial finish per skin)
  const suitWhiteMat = trackMat(new THREE.MeshStandardMaterial({
    color: preset.suit,
    roughness: preset.rough,
    metalness: preset.metal,
  }));
  const suitTrimMat = trackMat(new THREE.MeshStandardMaterial({
    color: preset.trim,
    roughness: Math.min(0.8, preset.rough + 0.04),
    metalness: Math.min(0.9, preset.metal + 0.12),
  }));
  const shoulderAccentMat = trackMat(new THREE.MeshStandardMaterial({
    color: trimAccentHex,
    emissive: app.uniform ? 0x995411 : 0x000000,
    roughness: 0.34,
    metalness: isHero ? 0.78 : 0.45,
  }));
  const jointDarkMat = trackMat(
    ml.hullDark && typeof ml.hullDark.clone === 'function'
      ? ml.hullDark.clone()
      : new THREE.MeshStandardMaterial({ color: 0x222832, roughness: 0.44, metalness: 0.66 })
  );
  const packDarkMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x2b323e,
    roughness: 0.50,
    metalness: 0.58,
  }));
  const brassMat = trackMat(
    ml.brass && typeof ml.brass.clone === 'function'
      ? ml.brass.clone()
      : new THREE.MeshStandardMaterial({ color: BRASS_HEX, roughness: 0.35, metalness: 0.82 })
  );

  // Glossy obsidian recessed visor (supports MeshPhysicalMaterial clearcoat when available)
  const VisorCtor = typeof THREE.MeshPhysicalMaterial === 'function'
    ? THREE.MeshPhysicalMaterial
    : THREE.MeshStandardMaterial;
  const visorParams = {
    color: preset.visor,
    emissive: new THREE.Color(0x062028),
    emissiveIntensity: 0.12,
    roughness: 0.08,
    metalness: 0.82,
  };
  if (VisorCtor === THREE.MeshPhysicalMaterial) {
    visorParams.clearcoat = 1.0;
    visorParams.clearcoatRoughness = 0.05;
  }
  const visorMat = trackMat(new VisorCtor(visorParams));

  // Emissive optical eye readout + chest telemetry indicators
  const baseEyeColor = isHero ? new THREE.Color(CYAN_HEX) : accentColor.clone();
  const eyeMat = trackMat(new THREE.MeshStandardMaterial({
    color: baseEyeColor.clone().lerp(new THREE.Color(0xffffff), 0.35),
    emissive: baseEyeColor.clone(),
    emissiveIntensity: 1.75,
    roughness: 0.15,
    metalness: 0.05,
  }));
  const chestCyanMat = trackMat(new THREE.MeshStandardMaterial({
    color: baseEyeColor.clone().lerp(new THREE.Color(0xffffff), 0.25),
    emissive: baseEyeColor.clone(),
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.1,
  }));
  const chestAmberMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffd284,
    emissive: new THREE.Color(AMBER_HEX),
    emissiveIntensity: 1.25,
    roughness: 0.2,
    metalness: 0.1,
  }));

  function addMesh(parent, geo, mat, opts = {}) {
    trackGeo(geo);
    const mesh = new THREE.Mesh(geo, mat);
    if (opts.pos) mesh.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
    if (opts.rot) mesh.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
    if (opts.scale) mesh.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
    const noShadow = !!opts.noShadow;
    mesh.castShadow = opts.castShadow !== undefined ? opts.castShadow : !noShadow;
    mesh.receiveShadow = opts.receiveShadow !== undefined ? opts.receiveShadow : !noShadow;
    mesh.userData = { isCadet: true };
    parent.add(mesh);
    return mesh;
  }

  // Root group: feet strictly at y = 0.000, facing +Z by default
  const group = new THREE.Group();
  group.name = `switchyard_cadet_${String(app.skin || 'blank')}`;
  group.userData = { isCadet: true, skin: app.skin || 'blank', isHero };

  // Soft contact shadow disc at y = 0.005
  const shadowTex = trackTex(createContactShadowTexture(THREE));
  const shadowParams = {
    color: 0x000000,
    transparent: true,
    opacity: shadowTex ? 0.92 : 0.34,
    depthWrite: false,
  };
  if (shadowTex) shadowParams.map = shadowTex;
  const shadowMat = trackMat(new THREE.MeshBasicMaterial(shadowParams));
  const contactShadow = addMesh(group, new THREE.CircleGeometry(0.25, 24), shadowMat, {
    pos: [0, 0.005, 0],
    rot: [-Math.PI / 2, 0, 0],
    noShadow: true,
  });

  // Subtle selection / hover cyan ring on deck
  const selectRingMat = trackMat(new THREE.MeshBasicMaterial({
    color: isHero ? CYAN_HEX : accentColor.getHex(),
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  }));
  const selectRing = addMesh(group, new THREE.RingGeometry(0.23, 0.265, 28), selectRingMat, {
    pos: [0, 0.010, 0],
    rot: [-Math.PI / 2, 0, 0],
    noShadow: true,
  });
  selectRing.visible = false;

  // Pulsing amber approval halo ring for 'await' pose (hidden otherwise)
  const awaitRingMat = trackMat(new THREE.MeshBasicMaterial({
    color: AMBER_HEX,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
    depthWrite: false,
  }));
  const awaitRing = addMesh(group, new THREE.RingGeometry(0.27, 0.32, 32), awaitRingMat, {
    pos: [0, 0.014, 0],
    rot: [-Math.PI / 2, 0, 0],
    noShadow: true,
  });
  awaitRing.visible = false;

  /* ---------- Exact Standing Skeleton Constants ---------- */
  const PELVIS_STAND_Y = 0.445;
  const PELVIS_SIT_Y = 0.362;
  const PELVIS_SLEEP_Y = 0.49;
  const HIP_OFFSET_Y = -0.025;
  const L_THIGH = 0.165;
  const L_SHIN = 0.165;
  const L_BOOT = 0.090;

  // --- HIPS / PELVIS ---
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, PELVIS_STAND_Y, 0);
  group.add(pelvisGroup);

  addMesh(pelvisGroup, new THREE.BoxGeometry(0.21, 0.088, 0.145), suitWhiteMat, { pos: [0, 0.002, 0] });
  addMesh(pelvisGroup, new THREE.BoxGeometry(0.228, 0.034, 0.160), jointDarkMat, { pos: [0, 0.044, 0] });
  addMesh(pelvisGroup, new THREE.BoxGeometry(0.056, 0.030, 0.022), brassMat, { pos: [0, 0.044, 0.082] });
  for (const s of [-1, 1]) {
    addMesh(pelvisGroup, new THREE.BoxGeometry(0.028, 0.044, 0.068), packDarkMat, { pos: [s * 0.118, 0.036, 0.005] });
  }

  // --- TORSO ---
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.045, 0);
  pelvisGroup.add(torsoGroup);

  addMesh(torsoGroup, new THREE.BoxGeometry(0.245, 0.215, 0.155), suitWhiteMat, { pos: [0, 0.125, 0] });
  addMesh(torsoGroup, new THREE.BoxGeometry(0.262, 0.125, 0.168), suitWhiteMat, { pos: [0, 0.168, 0.005] });
  addMesh(torsoGroup, new THREE.CylinderGeometry(0.115, 0.105, 0.045, 14), suitTrimMat, { pos: [0, 0.242, 0] });

  // Hero / Specialist command shoulder collar & chest badge trim
  addMesh(torsoGroup, new THREE.BoxGeometry(0.268, 0.022, 0.172), shoulderAccentMat, { pos: [0, 0.224, 0.004] });

  // Compact chest telemetry plate
  addMesh(torsoGroup, new THREE.BoxGeometry(0.124, 0.086, 0.028), jointDarkMat, { pos: [0, 0.152, 0.092] });
  addMesh(torsoGroup, new THREE.BoxGeometry(0.106, 0.068, 0.010), packDarkMat, { pos: [0, 0.152, 0.104] });
  addMesh(torsoGroup, new THREE.BoxGeometry(0.052, 0.014, 0.010), chestCyanMat, { pos: [-0.016, 0.164, 0.109], noShadow: true });
  addMesh(torsoGroup, new THREE.BoxGeometry(0.016, 0.014, 0.010), chestAmberMat, { pos: [0.032, 0.164, 0.109], noShadow: true });
  addMesh(torsoGroup, new THREE.BoxGeometry(0.078, 0.008, 0.008), suitTrimMat, { pos: [0, 0.136, 0.109] });
  addMesh(torsoGroup, new THREE.BoxGeometry(0.020, 0.012, 0.010), brassMat, { pos: [-0.036, 0.124, 0.109] });

  // Sleek compact dark-accented life-support backpack
  const backpack = new THREE.Group();
  backpack.position.set(0, 0.132, -0.108);
  torsoGroup.add(backpack);
  addMesh(backpack, new THREE.BoxGeometry(0.20, 0.205, 0.082), suitWhiteMat, { pos: [0, 0, 0] });
  addMesh(backpack, new THREE.BoxGeometry(0.165, 0.155, 0.030), packDarkMat, { pos: [0, 0, -0.036] });
  for (const s of [-1, 1]) {
    addMesh(backpack, new THREE.CylinderGeometry(0.028, 0.028, 0.155, 10), suitTrimMat, { pos: [s * 0.052, -0.005, -0.044] });
    addMesh(backpack, new THREE.CylinderGeometry(0.022, 0.022, 0.022, 10), brassMat, { pos: [s * 0.052, 0.082, -0.044] });
  }
  addMesh(backpack, new THREE.BoxGeometry(0.044, 0.014, 0.010), chestCyanMat, { pos: [0, 0.068, -0.052], noShadow: true });

  // --- NECK & ICONIC ASTRONAUT HELMET ---
  const neckGroup = new THREE.Group();
  neckGroup.position.set(0, 0.255, 0);
  torsoGroup.add(neckGroup);
  addMesh(neckGroup, new THREE.CylinderGeometry(0.072, 0.088, 0.042, 14), jointDarkMat, { pos: [0, 0.014, 0] });
  addMesh(neckGroup, new THREE.TorusGeometry(0.082, 0.010, 8, 18), brassMat, { pos: [0, 0.004, 0], rot: [Math.PI / 2, 0, 0] });

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.030, 0);
  neckGroup.add(headGroup);

  const isCrtHead = preset.acc === 'crt';

  if (isCrtHead) {
    // Iconic blocky retro CRT monitor head!
    addMesh(headGroup, new THREE.BoxGeometry(0.29, 0.25, 0.26), suitWhiteMat, { pos: [0, 0.138, 0] });
    addMesh(headGroup, new THREE.BoxGeometry(0.24, 0.18, 0.03), visorMat, { pos: [0, 0.140, 0.125] });
    addMesh(headGroup, new THREE.BoxGeometry(0.30, 0.03, 0.28), suitTrimMat, { pos: [0, 0.268, 0] });
  } else {
    // Rounded astronaut helmet shell
    addMesh(headGroup, new THREE.SphereGeometry(0.148, 22, 18), suitWhiteMat, {
      pos: [0, 0.135, 0],
      scale: [1.03, 0.98, 1.02],
    });
    // Top crest stripe (carries hero gold or specialist accent color!)
    addMesh(headGroup, new THREE.BoxGeometry(0.048, 0.024, 0.18), isHero ? shoulderAccentMat : suitTrimMat, { pos: [0, 0.270, -0.012] });
    addMesh(headGroup, new THREE.BoxGeometry(0.145, 0.032, 0.045), suitTrimMat, { pos: [0, 0.036, 0.115] });

    // Dark gunmetal recessed visor bezel rim (SphereGeometry phi = PI/2 faces +Z directly!)
    addMesh(headGroup, new THREE.SphereGeometry(0.140, 22, 14, Math.PI * 0.5 - Math.PI * 0.34, Math.PI * 0.68, Math.PI * 0.25, Math.PI * 0.48), jointDarkMat, {
      pos: [0, 0.132, 0.017],
      scale: [1.02, 0.96, 1.02],
    });
    // Recessed glossy obsidian visor dome
    addMesh(headGroup, new THREE.SphereGeometry(0.138, 24, 16, Math.PI * 0.5 - Math.PI * 0.29, Math.PI * 0.58, Math.PI * 0.28, Math.PI * 0.42), visorMat, {
      pos: [0, 0.132, 0.022],
      scale: [1.01, 0.96, 1.02],
    });
  }

  // Glowing optical eye readout on visor surface
  const eyeRig = new THREE.Group();
  eyeRig.position.set(0, 0.136, isCrtHead ? 0.144 : 0.161);
  headGroup.add(eyeRig);

  const eyeLeft = addMesh(eyeRig, new THREE.BoxGeometry(0.036, 0.020, 0.010), eyeMat, {
    pos: [0.036, 0.004, -0.002],
    rot: [0, isCrtHead ? 0 : 0.22, 0],
    noShadow: true,
  });
  const eyeRight = addMesh(eyeRig, new THREE.BoxGeometry(0.036, 0.020, 0.010), eyeMat, {
    pos: [-0.036, 0.004, -0.002],
    rot: [0, isCrtHead ? 0 : -0.22, 0],
    noShadow: true,
  });
  addMesh(eyeRig, new THREE.BoxGeometry(0.056, 0.006, 0.008), eyeMat, {
    pos: [0, -0.020, 0.003],
    noShadow: true,
  });

  // Ear-comm pods with brass rings
  if (!isCrtHead) {
    for (const s of [-1, 1]) {
      addMesh(headGroup, new THREE.CylinderGeometry(0.044, 0.044, 0.032, 12), jointDarkMat, {
        pos: [s * 0.150, 0.132, -0.005],
        rot: [0, 0, Math.PI / 2],
      });
      addMesh(headGroup, new THREE.CylinderGeometry(0.026, 0.026, 0.036, 10), brassMat, {
        pos: [s * 0.152, 0.132, -0.005],
        rot: [0, 0, Math.PI / 2],
      });
    }
  }

  // --- Skin-Specific Distinct 3D Helmet / Head Accessories (covers all 54 skins!) ---
  const accGroup = new THREE.Group();
  headGroup.add(accGroup);

  function buildAccessory(accKey) {
    if (accKey === 'antenna' || accKey === 'astro_gold' || accKey === 'crew_pack') {
      addMesh(accGroup, new THREE.CylinderGeometry(0.006, 0.009, 0.095, 6), suitTrimMat, {
        pos: [0.156, 0.215, -0.018], rot: [-0.14, 0, -0.10],
      });
      addMesh(accGroup, new THREE.SphereGeometry(0.012, 8, 8), chestCyanMat, {
        pos: [0.162, 0.264, -0.025], noShadow: true,
      });
    } else if (accKey === 'crt' || accKey === 'robot_antennae') {
      for (const s of [-1, 1]) {
        addMesh(accGroup, new THREE.CylinderGeometry(0.006, 0.008, 0.12, 6), suitTrimMat, {
          pos: [s * 0.07, 0.30, -0.01], rot: [0, 0, -s * 0.38],
        });
        addMesh(accGroup, new THREE.SphereGeometry(0.015, 8, 8), chestCyanMat, {
          pos: [s * 0.095, 0.355, -0.01], noShadow: true,
        });
      }
    } else if (accKey === 'ultron_crest') {
      // Angular V-crown + brow ridge
      addMesh(accGroup, new THREE.BoxGeometry(0.24, 0.04, 0.10), suitTrimMat, { pos: [0, 0.24, 0.06], rot: [0.22, 0, 0] });
      for (const s of [-1, 1]) {
        addMesh(accGroup, new THREE.BoxGeometry(0.032, 0.11, 0.045), suitWhiteMat, { pos: [s * 0.11, 0.26, 0.02], rot: [0, 0, -s * 0.32] });
      }
    } else if (accKey === 'wizard_hat') {
      addMesh(accGroup, new THREE.CylinderGeometry(0.21, 0.22, 0.022, 18), suitWhiteMat, { pos: [0, 0.255, 0] });
      addMesh(accGroup, new THREE.CylinderGeometry(0.115, 0.125, 0.036, 16), brassMat, { pos: [0, 0.278, 0] });
      addMesh(accGroup, new THREE.ConeGeometry(0.125, 0.28, 16), suitWhiteMat, { pos: [0, 0.415, -0.02], rot: [-0.18, 0, 0] });
    } else if (accKey === 'plague_beak') {
      // Wide-brim hat + sculpted plague doctor beak
      addMesh(accGroup, new THREE.CylinderGeometry(0.21, 0.22, 0.022, 18), jointDarkMat, { pos: [0, 0.255, 0] });
      addMesh(accGroup, new THREE.CylinderGeometry(0.11, 0.125, 0.09, 14), suitWhiteMat, { pos: [0, 0.305, 0] });
      addMesh(accGroup, new THREE.ConeGeometry(0.048, 0.16, 10), suitTrimMat, { pos: [0, 0.11, 0.20], rot: [Math.PI * 0.54, 0, 0] });
      addMesh(accGroup, new THREE.TorusGeometry(0.032, 0.008, 8, 12), brassMat, { pos: [0.044, 0.145, 0.155] });
      addMesh(accGroup, new THREE.TorusGeometry(0.032, 0.008, 8, 12), brassMat, { pos: [-0.044, 0.145, 0.155] });
    } else if (accKey === 'hood') {
      addMesh(accGroup, new THREE.CylinderGeometry(0.155, 0.175, 0.24, 14, 1, true, -Math.PI * 0.2, Math.PI * 1.4), suitWhiteMat, {
        pos: [0, 0.15, -0.02], rot: [0, Math.PI * 0.5, 0],
      });
      addMesh(accGroup, new THREE.ConeGeometry(0.155, 0.14, 12), suitWhiteMat, { pos: [0, 0.30, -0.04], rot: [-0.35, 0, 0] });
    } else if (accKey === 'xeno_crest') {
      addMesh(accGroup, new THREE.SphereGeometry(0.125, 16, 12), suitWhiteMat, {
        pos: [0, 0.17, -0.10], scale: [0.85, 0.88, 1.75], rot: [0.22, 0, 0],
      });
    } else if (accKey === 'visor_tactical') {
      // Tactical armored brow hood over visor
      addMesh(accGroup, new THREE.BoxGeometry(0.24, 0.048, 0.12), suitWhiteMat, { pos: [0, 0.235, 0.085], rot: [0.18, 0, 0] });
      addMesh(accGroup, new THREE.BoxGeometry(0.05, 0.032, 0.22), shoulderAccentMat, { pos: [0, 0.275, -0.01] });
    } else if (accKey === 'fedora') {
      addMesh(accGroup, new THREE.CylinderGeometry(0.20, 0.20, 0.018, 18), suitWhiteMat, { pos: [0, 0.255, 0.01] });
      addMesh(accGroup, new THREE.CylinderGeometry(0.11, 0.125, 0.095, 16), suitWhiteMat, { pos: [0, 0.305, 0] });
      addMesh(accGroup, new THREE.CylinderGeometry(0.122, 0.124, 0.024, 16), suitTrimMat, { pos: [0, 0.272, 0] });
    } else if (accKey === 'ears_bear' || accKey === 'bear_tophat') {
      for (const s of [-1, 1]) {
        addMesh(accGroup, new THREE.SphereGeometry(0.052, 12, 10), suitWhiteMat, { pos: [s * 0.115, 0.255, 0], scale: [1, 1, 0.65] });
        addMesh(accGroup, new THREE.SphereGeometry(0.030, 10, 8), suitTrimMat, { pos: [s * 0.115, 0.255, 0.022], scale: [1, 1, 0.5] });
      }
      if (accKey === 'bear_tophat') {
        addMesh(accGroup, new THREE.CylinderGeometry(0.095, 0.095, 0.016, 14), jointDarkMat, { pos: [0, 0.285, 0] });
        addMesh(accGroup, new THREE.CylinderGeometry(0.055, 0.060, 0.09, 12), jointDarkMat, { pos: [0, 0.33, 0] });
      }
    } else if (accKey === 'ears_bunny') {
      for (const s of [-1, 1]) {
        addMesh(accGroup, new THREE.CylinderGeometry(0.026, 0.034, 0.19, 10), suitWhiteMat, {
          pos: [s * 0.068, 0.33, -0.01], rot: [-0.15, 0, -s * 0.16],
        });
      }
    } else if (accKey === 'ears_cat' || accKey === 'ears_pika') {
      const len = accKey === 'ears_pika' ? 0.17 : 0.11;
      for (const s of [-1, 1]) {
        addMesh(accGroup, new THREE.ConeGeometry(0.042, len, 6), suitWhiteMat, {
          pos: [s * 0.095, 0.26 + len * 0.35, 0], rot: [0, 0, -s * 0.35],
        });
        if (accKey === 'ears_pika') {
          addMesh(accGroup, new THREE.ConeGeometry(0.022, 0.055, 6), jointDarkMat, {
            pos: [s * 0.115, 0.26 + len * 0.68, 0], rot: [0, 0, -s * 0.35],
          });
        }
      }
    } else if (accKey === 'tall_hat') {
      addMesh(accGroup, new THREE.CylinderGeometry(0.19, 0.19, 0.018, 18), suitWhiteMat, { pos: [0, 0.255, 0] });
      for (let b = 0; b < 4; b++) {
        addMesh(accGroup, new THREE.CylinderGeometry(0.105, 0.11, 0.058, 16), b % 2 === 0 ? suitTrimMat : suitWhiteMat, {
          pos: [0, 0.29 + b * 0.058, 0],
        });
      }
    } else if (accKey === 'crown') {
      addMesh(accGroup, new THREE.CylinderGeometry(0.095, 0.088, 0.04, 12), brassMat, { pos: [0, 0.28, 0.01] });
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        addMesh(accGroup, new THREE.ConeGeometry(0.020, 0.055, 5), brassMat, {
          pos: [Math.sin(a) * 0.082, 0.315, 0.01 + Math.cos(a) * 0.082],
        });
      }
    } else if (accKey === 'bandana') {
      addMesh(accGroup, new THREE.TorusGeometry(0.150, 0.022, 8, 22), shoulderAccentMat, {
        pos: [0, 0.175, 0], rot: [Math.PI / 2, 0, 0],
      });
      addMesh(accGroup, new THREE.BoxGeometry(0.036, 0.11, 0.018), shoulderAccentMat, {
        pos: [0.03, 0.13, -0.17], rot: [0.35, 0, 0.22],
      });
      addMesh(accGroup, new THREE.BoxGeometry(0.032, 0.09, 0.018), shoulderAccentMat, {
        pos: [-0.03, 0.13, -0.17], rot: [0.35, 0, -0.22],
      });
    } else if (accKey === 'goggle_mono') {
      addMesh(accGroup, new THREE.TorusGeometry(0.058, 0.016, 10, 18), suitTrimMat, { pos: [0, 0.145, 0.155] });
      addMesh(accGroup, new THREE.CylinderGeometry(0.048, 0.048, 0.012, 16), chestCyanMat, {
        pos: [0, 0.145, 0.156], rot: [Math.PI / 2, 0, 0], noShadow: true,
      });
    } else if (accKey === 'glasses_round' || accKey === 'shades') {
      const m = accKey === 'shades' ? jointDarkMat : brassMat;
      for (const s of [-1, 1]) {
        addMesh(accGroup, new THREE.TorusGeometry(0.034, 0.007, 8, 14), m, { pos: [s * 0.044, 0.140, 0.162] });
      }
      addMesh(accGroup, new THREE.BoxGeometry(0.028, 0.008, 0.008), m, { pos: [0, 0.142, 0.164] });
    } else if (accKey === 'horns_alien') {
      for (const s of [-1, 1]) {
        addMesh(accGroup, new THREE.CylinderGeometry(0.008, 0.014, 0.11, 8), suitWhiteMat, {
          pos: [s * 0.075, 0.295, 0.02], rot: [0.18, 0, -s * 0.35],
        });
        addMesh(accGroup, new THREE.SphereGeometry(0.022, 8, 8), eyeMat, {
          pos: [s * 0.10, 0.345, 0.035], noShadow: true,
        });
      }
    } else if (accKey === 'frog_eyes') {
      for (const s of [-1, 1]) {
        addMesh(accGroup, new THREE.SphereGeometry(0.046, 12, 10), suitWhiteMat, { pos: [s * 0.068, 0.245, 0.075] });
      }
    } else if (accKey === 'spiky_crest') {
      for (let i = -2; i <= 2; i++) {
        addMesh(accGroup, new THREE.ConeGeometry(0.038, 0.12, 5), suitTrimMat, {
          pos: [i * 0.055, 0.285, -0.02], rot: [-0.25, 0, -i * 0.28],
        });
      }
    } else if (accKey === 'headphones') {
      addMesh(accGroup, new THREE.TorusGeometry(0.158, 0.016, 8, 22, Math.PI), suitTrimMat, { pos: [0, 0.145, 0] });
      for (const s of [-1, 1]) {
        addMesh(accGroup, new THREE.CylinderGeometry(0.052, 0.052, 0.038, 12), suitTrimMat, {
          pos: [s * 0.162, 0.135, 0], rot: [0, 0, Math.PI / 2],
        });
      }
    } else if (accKey === 'hockey_mask') {
      addMesh(accGroup, new THREE.BoxGeometry(0.15, 0.16, 0.024), suitTrimMat, { pos: [0, 0.125, 0.156] });
    } else if (accKey === 'collar_high') {
      addMesh(accGroup, new THREE.CylinderGeometry(0.13, 0.12, 0.07, 14, 1, true), suitTrimMat, { pos: [0, 0.02, 0] });
    } else if (accKey === 'skull_ribs') {
      for (let r = 0; r < 3; r++) {
        addMesh(torsoGroup, new THREE.BoxGeometry(0.19, 0.016, 0.018), suitTrimMat, { pos: [0, 0.08 + r * 0.042, 0.09] });
      }
    }
  }
  buildAccessory(preset.acc);

  // --- ARMS (Left = +X, Right = -X in character-facing-+Z space) ---
  function buildArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.158, 0.205, 0);
    torsoGroup.add(shoulder);

    addMesh(shoulder, new THREE.SphereGeometry(0.040, 12, 10), jointDarkMat);
    addMesh(shoulder, new THREE.SphereGeometry(0.048, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), suitWhiteMat, {
      pos: [side * 0.006, 0.010, 0],
      rot: [0, 0, -side * 0.35],
    });
    // Distinct hero gold or specialist color shoulder trim band
    addMesh(shoulder, new THREE.CylinderGeometry(0.038, 0.038, 0.020, 10), shoulderAccentMat, { pos: [0, -0.032, 0] });
    addMesh(shoulder, new THREE.CylinderGeometry(0.036, 0.032, 0.125, 10), suitWhiteMat, { pos: [0, -0.074, 0] });

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.142, 0);
    shoulder.add(elbow);

    addMesh(elbow, new THREE.SphereGeometry(0.032, 10, 8), jointDarkMat);
    addMesh(elbow, new THREE.CylinderGeometry(0.033, 0.030, 0.118, 10), suitWhiteMat, { pos: [0, -0.068, 0] });
    addMesh(elbow, new THREE.CylinderGeometry(0.034, 0.034, 0.020, 10), suitTrimMat, { pos: [0, -0.122, 0] });
    const hand = new THREE.Group();
    hand.position.set(0, -0.146, 0);
    elbow.add(hand);
    addMesh(hand, new THREE.SphereGeometry(0.032, 10, 8), jointDarkMat, { scale: [0.92, 1.05, 1.05] });
    addMesh(hand, new THREE.BoxGeometry(0.044, 0.032, 0.040), suitWhiteMat, { pos: [0, 0.006, 0.004] });

    return { shoulder, elbow, hand };
  }

  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);

  // --- LEGS ---
  function buildLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.068, HIP_OFFSET_Y, 0);
    pelvisGroup.add(hip);

    addMesh(hip, new THREE.SphereGeometry(0.042, 10, 8), jointDarkMat);
    addMesh(hip, new THREE.CylinderGeometry(0.046, 0.040, 0.142, 10), suitWhiteMat, { pos: [0, -0.082, 0] });

    const knee = new THREE.Group();
    knee.position.set(0, -L_THIGH, 0);
    hip.add(knee);

    addMesh(knee, new THREE.SphereGeometry(0.038, 10, 8), jointDarkMat);
    addMesh(knee, new THREE.BoxGeometry(0.050, 0.042, 0.024), suitTrimMat, { pos: [0, 0.002, 0.034] });
    addMesh(knee, new THREE.CylinderGeometry(0.042, 0.038, 0.145, 10), suitWhiteMat, { pos: [0, -0.082, 0] });

    const ankle = new THREE.Group();
    ankle.position.set(0, -L_SHIN, 0);
    knee.add(ankle);

    // Sturdy space boot — exact sole bottom sits strictly at y = -L_BOOT (-0.090)
    addMesh(ankle, new THREE.CylinderGeometry(0.036, 0.038, 0.036, 10), jointDarkMat, { pos: [0, -0.012, 0] });
    addMesh(ankle, new THREE.BoxGeometry(0.082, 0.046, 0.118), suitWhiteMat, { pos: [0, -0.046, 0.018] });
    addMesh(ankle, new THREE.SphereGeometry(0.040, 10, 8), suitWhiteMat, {
      pos: [0, -0.052, 0.064],
      scale: [1.0, 0.62, 0.85],
    });
    addMesh(ankle, new THREE.BoxGeometry(0.088, 0.024, 0.146), jointDarkMat, { pos: [0, -0.078, 0.020] });
    addMesh(ankle, new THREE.BoxGeometry(0.088, 0.012, 0.022), brassMat, { pos: [0, -0.026, 0.010] });

    return { hip, knee, ankle };
  }

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);

  // Batch rigid armor within each joint, preserving articulation. The eye
  // rig blinks independently and the root owns animated rings and shadows.
  function batchJoint(joint) {
    const buckets = new Map();
    for (const child of joint.children) {
      if (child.isGroup && child !== eyeRig) batchJoint(child);
      if (!child.isMesh || joint === group || child.material.transparent) continue;
      const key = [child.material.id, child.castShadow, child.receiveShadow].join(':');
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(child);
    }
    for (const parts of buckets.values()) {
      if (parts.length < 2) continue;
      const merged = mergeGeometries(parts.map(part => {
        part.updateMatrix();
        return part.geometry.clone().applyMatrix4(part.matrix);
      }));
      if (!merged) continue;
      const first = parts[0];
      addMesh(joint, merged, first.material, { castShadow: first.castShadow, receiveShadow: first.receiveShadow });
      for (const part of parts) {
        joint.remove(part);
        ownedGeos.delete(part.geometry);
        part.geometry.dispose();
      }
    }
  }
  batchJoint(group);

  /* ---------- Procedural Animation State ---------- */
  let walkPhase = 0;
  let headYaw = 0;
  let headPitch = 0;
  let highlighted = false;

  const suitHighlightEmissive = new THREE.Color(0x164452);
  const visorBaseEmissive = new THREE.Color(0x062028);
  const visorWorkEmissive = isHero ? new THREE.Color(0x2899ad) : baseEyeColor.clone().multiplyScalar(0.65);
  const visorAwaitEmissive = new THREE.Color(0xc48224);
  const amberColor = new THREE.Color(AMBER_HEX);
  const tmpLocalTarget = new THREE.Vector3();

  function footLowestFromPelvis(hipX, kneeX) {
    const thighEndY = HIP_OFFSET_Y - L_THIGH * Math.cos(hipX);
    const shinAngle = hipX + kneeX;
    const ankleY = thighEndY - L_SHIN * Math.cos(shinAngle);
    return ankleY - L_BOOT;
  }

  const api = {
    group,
    headAnchorY: 1.18,
    skin: app.skin || 'blank',

    setPose(mode, dt, now, opts = {}) {
      const m = mode || 'idle';
      const safeDt = clamp(typeof dt === 'number' && dt > 0 ? dt : 0.016, 0.001, 0.1);
      const tSec = (typeof now === 'number' ? now : 0) * 0.001;
      const speed = typeof opts.speed === 'number' ? opts.speed : 2.1;
      const workHeat = clamp(typeof opts.workHeat === 'number' ? opts.workHeat : (m === 'type' ? 0.75 : 0), 0, 1);
      const rate = 11;

      // Eye blink (or resting slit while sleeping)
      let blinkScaleY = 1.0;
      if (m === 'sleep') {
        blinkScaleY = 0.14;
      } else {
        const blinkPhase = tSec % 4.3;
        blinkScaleY = (blinkPhase > 4.14 && blinkPhase < 4.24) ? 0.14 : 1.0;
      }
      eyeLeft.scale.y = damp(eyeLeft.scale.y, blinkScaleY, 28, safeDt);
      eyeRight.scale.y = damp(eyeRight.scale.y, blinkScaleY, 28, safeDt);

      let tPelvisY = PELVIS_STAND_Y;
      let tPelvisZ = 0;
      let tPelvisPitch = 0;
      let tPelvisRoll = 0;
      let tTorsoYPos = 0.045;
      let tTorsoX = 0;
      let tTorsoY = 0;

      let lHipX = 0, rHipX = 0;
      let lHipZ = 0.03, rHipZ = -0.03;
      let lKneeX = 0, rKneeX = 0;
      let lAnkleX = 0, rAnkleX = 0;

      let lShX = 0, rShX = 0;
      let lShZ = 0.10, rShZ = -0.10;
      let lElbX = -0.14, rElbX = -0.14;
      let lHandX = 0, rHandX = 0;

      let tHeadYaw = 0;
      let tHeadPitch = 0;

      if (m === 'walk') {
        const cadence = Math.max(4.5, speed * 4.4);
        walkPhase += safeDt * cadence;
        const s = Math.sin(walkPhase);
        const c = Math.cos(walkPhase);
        const amp = clamp(0.42 + speed * 0.08, 0.38, 0.64);

        lHipX = -s * amp;
        rHipX = s * amp;
        lHipZ = 0.02;
        rHipZ = -0.02;

        lKneeX = Math.max(0, c) * 0.68 + Math.max(0, s) * 0.16;
        rKneeX = Math.max(0, -c) * 0.68 + Math.max(0, -s) * 0.16;

        lAnkleX = -(lHipX + lKneeX) * 0.55;
        rAnkleX = -(rHipX + rKneeX) * 0.55;

        lShX = s * amp * 0.78;
        rShX = -s * amp * 0.78;
        lShZ = 0.12;
        rShZ = -0.12;
        lElbX = -0.24 - Math.max(0, -s) * 0.36;
        rElbX = -0.24 - Math.max(0, s) * 0.36;

        tTorsoX = 0.09;
        tTorsoY = s * 0.09;
        tPelvisRoll = -s * 0.04;
        const bob = Math.abs(Math.sin(walkPhase)) * 0.026;
        const minFootRel = Math.min(footLowestFromPelvis(lHipX, lKneeX), footLowestFromPelvis(rHipX, rKneeX));
        tPelvisY = Math.max(-minFootRel, PELVIS_STAND_Y - 0.015) + bob;

        tHeadYaw = -s * 0.05;
        tHeadPitch = -0.03;
        api.headAnchorY = damp(api.headAnchorY, 1.18, 8, safeDt);
      } else if (m === 'sit' || m === 'type') {
        const isTyping = m === 'type';
        const breath = Math.sin(tSec * 2.1);

        tPelvisY = PELVIS_SIT_Y;
        tPelvisZ = isTyping ? 0.065 : 0.02;
        tTorsoX = isTyping ? (0.16 + breath * 0.012) : (0.04 + breath * 0.015);
        tTorsoY = isTyping ? Math.sin(tSec * 1.4) * 0.032 : 0;

        lHipX = -1.42;
        rHipX = -1.42;
        lHipZ = 0.06;
        rHipZ = -0.06;
        lKneeX = 1.45;
        rKneeX = 1.45;
        lAnkleX = -0.03;
        rAnkleX = -0.03;

        if (isTyping) {
          const pace = 12.5 + workHeat * 7.0;
          const tapL = Math.sin(tSec * pace) * 0.5 + Math.sin(tSec * pace * 1.73) * 0.5;
          const tapR = Math.sin(tSec * pace + 2.3) * 0.5 + Math.cos(tSec * pace * 1.41) * 0.5;

          lShX = -1.32 + tapL * 0.04;
          rShX = -1.32 + tapR * 0.04;
          lShZ = -0.18;
          rShZ = 0.18;
          lElbX = -0.84 - tapL * 0.12;
          rElbX = -0.84 - tapR * 0.12;
          lHandX = -tapL * 0.22;
          rHandX = -tapR * 0.22;

          tHeadYaw = Math.sin(tSec * 1.15) * 0.16;
          tHeadPitch = -0.06 + Math.sin(tSec * 0.7) * 0.04;
        } else {
          lShX = -0.44;
          rShX = -0.44;
          lShZ = 0.08;
          rShZ = -0.08;
          lElbX = -0.72;
          rElbX = -0.72;
          tHeadYaw = Math.sin(tSec * 0.65) * 0.22;
          tHeadPitch = -0.04;
        }
        api.headAnchorY = damp(api.headAnchorY, 1.06, 8, safeDt);
      } else if (m === 'sleep') {
        // Horizontal lying posture cleanly elevated onto bunk mattress height
        const slowBreath = Math.sin(tSec * 1.15);
        tPelvisY = PELVIS_SLEEP_Y + slowBreath * 0.005;
        tPelvisPitch = -Math.PI / 2;
        tTorsoX = slowBreath * 0.015;
        lHipX = -0.06;
        rHipX = -0.04;
        lKneeX = 0.10;
        rKneeX = 0.08;
        lShX = -0.18;
        rShX = -0.18;
        lShZ = 0.08;
        rShZ = -0.08;
        lElbX = -0.45;
        rElbX = -0.45;
        tHeadYaw = 0.12;
        tHeadPitch = 0.06;
        api.headAnchorY = damp(api.headAnchorY, 0.72, 8, safeDt);
      } else if (m === 'await') {
        // Upright alert stance awaiting Commander approval (with pulsing amber halo & visor)
        const breath = Math.sin(tSec * 2.6);
        tPelvisY = PELVIS_STAND_Y;
        tTorsoYPos = 0.045 + breath * 0.004;
        tTorsoX = -0.02;
        lShX = -0.34;
        rShX = -0.34;
        lShZ = 0.14;
        rShZ = -0.14;
        lElbX = -0.64;
        rElbX = -0.64;
        tHeadYaw = Math.sin(tSec * 1.1) * 0.18;
        tHeadPitch = -0.14;
        api.headAnchorY = damp(api.headAnchorY, 1.20, 8, safeDt);
      } else {
        // 'idle' — feet planted strictly at y = 0.000, gentle torso breathing + ambient scan
        const breath = Math.sin(tSec * 2.0);
        tPelvisY = PELVIS_STAND_Y;
        tTorsoYPos = 0.045 + breath * 0.005;
        tTorsoX = 0.015 + breath * 0.010;
        tTorsoY = Math.sin(tSec * 0.55) * 0.03;

        lShX = -0.02 + breath * 0.02;
        rShX = -0.02 - breath * 0.02;
        lShZ = 0.11 + breath * 0.014;
        rShZ = -0.11 - breath * 0.014;
        lElbX = -0.16;
        rElbX = -0.16;

        tHeadYaw = Math.sin(tSec * 0.62) * 0.24 + Math.sin(tSec * 0.27) * 0.12;
        tHeadPitch = Math.sin(tSec * 0.45) * 0.06 - 0.04;
        api.headAnchorY = damp(api.headAnchorY, 1.18, 8, safeDt);
      }

      // Eerie Switchyard look-up toward camera/cursor when lookTargetWorld is supplied
      if (opts.lookTargetWorld && (m === 'idle' || m === 'sit' || m === 'await')) {
        const lt = opts.lookTargetWorld;
        const wx = lt.x ?? 0;
        const wy = lt.y ?? 1.2;
        const wz = lt.z ?? 0;
        const dxW = wx - group.position.x;
        const dzW = wz - group.position.z;
        const headWorldY = group.position.y + pelvisGroup.position.y + 0.46;
        const dyW = wy - headWorldY;
        const cosY = Math.cos(-group.rotation.y);
        const sinY = Math.sin(-group.rotation.y);
        tmpLocalTarget.set(
          dxW * cosY + dzW * sinY,
          dyW,
          -dxW * sinY + dzW * cosY
        );
        const horiz = Math.hypot(tmpLocalTarget.x, tmpLocalTarget.z);
        if (horiz > 0.05) {
          tHeadYaw = clamp(Math.atan2(tmpLocalTarget.x, tmpLocalTarget.z), -0.95, 0.95);
          tHeadPitch = clamp(-Math.atan2(tmpLocalTarget.y, horiz), -0.62, 0.34);
        }
      }

      // Smoothly damp skeleton joints
      pelvisGroup.position.y = damp(pelvisGroup.position.y, tPelvisY, rate, safeDt);
      pelvisGroup.position.z = damp(pelvisGroup.position.z, tPelvisZ, rate, safeDt);
      pelvisGroup.rotation.x = damp(pelvisGroup.rotation.x, tPelvisPitch, rate, safeDt);
      pelvisGroup.rotation.z = damp(pelvisGroup.rotation.z, tPelvisRoll, rate, safeDt);

      torsoGroup.position.y = damp(torsoGroup.position.y, tTorsoYPos, rate, safeDt);
      torsoGroup.rotation.x = damp(torsoGroup.rotation.x, tTorsoX, rate, safeDt);
      torsoGroup.rotation.y = damp(torsoGroup.rotation.y, tTorsoY, rate, safeDt);

      leftLeg.hip.rotation.x = damp(leftLeg.hip.rotation.x, lHipX, rate, safeDt);
      rightLeg.hip.rotation.x = damp(rightLeg.hip.rotation.x, rHipX, rate, safeDt);
      leftLeg.hip.rotation.z = damp(leftLeg.hip.rotation.z, lHipZ, rate, safeDt);
      rightLeg.hip.rotation.z = damp(rightLeg.hip.rotation.z, rHipZ, rate, safeDt);
      leftLeg.knee.rotation.x = damp(leftLeg.knee.rotation.x, lKneeX, rate, safeDt);
      rightLeg.knee.rotation.x = damp(rightLeg.knee.rotation.x, rKneeX, rate, safeDt);
      leftLeg.ankle.rotation.x = damp(leftLeg.ankle.rotation.x, lAnkleX, rate, safeDt);
      rightLeg.ankle.rotation.x = damp(rightLeg.ankle.rotation.x, rAnkleX, rate, safeDt);

      leftArm.shoulder.rotation.x = damp(leftArm.shoulder.rotation.x, lShX, rate, safeDt);
      rightArm.shoulder.rotation.x = damp(rightArm.shoulder.rotation.x, rShX, rate, safeDt);
      leftArm.shoulder.rotation.z = damp(leftArm.shoulder.rotation.z, lShZ, rate, safeDt);
      rightArm.shoulder.rotation.z = damp(rightArm.shoulder.rotation.z, rShZ, rate, safeDt);
      leftArm.elbow.rotation.x = damp(leftArm.elbow.rotation.x, lElbX, rate, safeDt);
      rightArm.elbow.rotation.x = damp(rightArm.elbow.rotation.x, rElbX, rate, safeDt);
      leftArm.hand.rotation.x = damp(leftArm.hand.rotation.x, lHandX, rate * 1.4, safeDt);
      rightArm.hand.rotation.x = damp(rightArm.hand.rotation.x, rHandX, rate * 1.4, safeDt);

      headYaw = damp(headYaw, tHeadYaw, 7.5, safeDt);
      headPitch = damp(headPitch, tHeadPitch, 7.5, safeDt);
      headGroup.rotation.y = headYaw;
      headGroup.rotation.x = headPitch;

      // Ground contact shadow visibility & scale
      contactShadow.visible = m !== 'sleep';
      const shScale = (m === 'sit' || m === 'type') ? 0.85 : 1.0;
      contactShadow.scale.set(shScale, shScale, 1);

      // Awaiting approval pulsing amber halo + visor cue vs active typing cyan reflection
      if (m === 'await') {
        const pulse = 0.5 + 0.5 * Math.sin(tSec * 4.8);
        awaitRing.visible = true;
        const rScale = 0.96 + pulse * 0.16;
        awaitRing.scale.set(rScale, rScale, 1);
        awaitRingMat.opacity = 0.45 + pulse * 0.45;
        visorMat.emissive.copy(visorBaseEmissive).lerp(visorAwaitEmissive, 0.4 + pulse * 0.45);
        visorMat.emissiveIntensity = 0.25 + pulse * 0.45;
        eyeMat.emissive.copy(amberColor);
        eyeMat.emissiveIntensity = 1.65 + pulse * 0.85;
      } else {
        awaitRing.visible = false;
        eyeMat.emissive.copy(baseEyeColor);
        const glowTarget = m === 'type' ? (0.35 + workHeat * 0.55 + Math.sin(tSec * 9.0) * 0.06) : 0.0;
        visorMat.emissive.copy(visorBaseEmissive).lerp(visorWorkEmissive, clamp(glowTarget, 0, 1));
        visorMat.emissiveIntensity = m === 'sleep' ? 0.04 : (0.14 + glowTarget * 0.55);
        eyeMat.emissiveIntensity = m === 'sleep' ? 0.35 : (m === 'type' ? (1.85 + workHeat * 0.65) : 1.65);
      }
      chestCyanMat.emissiveIntensity = m === 'sleep' ? 0.4 : ((m === 'type' ? 1.8 : 1.35) + Math.sin(tSec * 3.0) * 0.25);
      chestAmberMat.emissiveIntensity = m === 'await' ? 2.1 : (0.9 + 0.4 * Math.sin(tSec * 1.8 + 1.1));
    },

    setHighlight(on) {
      const next = !!on;
      if (next === highlighted) return;
      highlighted = next;
      selectRing.visible = highlighted;
      if (highlighted) {
        suitWhiteMat.emissive.copy(suitHighlightEmissive);
        suitWhiteMat.emissiveIntensity = 0.24;
      } else {
        suitWhiteMat.emissive.setHex(0x000000);
        suitWhiteMat.emissiveIntensity = 0;
      }
    },

    dispose() {
      for (const g of ownedGeos) { try { g.dispose(); } catch (_) {} }
      for (const m of ownedMats) { try { m.dispose(); } catch (_) {} }
      for (const t of ownedTexs) { try { t.dispose(); } catch (_) {} }
      ownedGeos.clear();
      ownedMats.length = 0;
      ownedTexs.length = 0;
    },
  };

  return api;
}
