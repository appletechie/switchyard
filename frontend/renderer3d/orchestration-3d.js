/* SWITCHYARD 3D — orchestration-3d.js
 * Real-time 3D multi-agent orchestration & factory floor machinery layer:
 *  - Topology-cached merged 3D blackened-steel conveyor belts (4-6 draw calls total!)
 *  - Pooled 3D work-item crates (inbound cyan/amber, result emerald-gold, slag crimson)
 *  - Holographic translucent cyan wireframe ghost crates
 *  - Physical intake queue-jam stacks & outbox shipped result pallets
 *  - Arched glowing 3D delegation summon links with traveling pulse beads
 *  - Parabolic flying handoff data packets & outbox->inbox sendTo product crates
 *  - Crimson distress pulse rings over errored desks
 *
 * Coordinate contract: 1 WorldModel tile = 1.0u, floor y = 0, +X east, +Z south.
 * Local world px (px, py) at T = snapshot.T || 12 maps to (px / T, 0, py / T).
 */
import { mergeGeometries } from '../vendor/three/BufferGeometryUtils.js';

const DIR_VEC = {
  E: [1, 0],
  W: [-1, 0],
  S: [0, 1],
  N: [0, -1],
};
const DIR_ORDER = ['E', 'S', 'W', 'N'];
// Rotation around Y that maps local +Z (south) to belt travel direction
const DIR_YAW = {
  S: 0,
  N: Math.PI,
  E: Math.PI / 2,
  W: -Math.PI / 2,
};

const CYAN_HEX = 0x4ecedd;
const AMBER_HEX = 0xf2b354;
const EMERALD_HEX = 0x57bd8b;
const CRIMSON_HEX = 0xe84d42;
const BRASS_HEX = 0xc89646;

const LID_COLORS = {
  ore:        0x4ecedd, // inbound work (crisp cyan)
  inbound:    0x4ecedd,
  data:       0x50b4c8,
  product:    0x57bd8b, // finished result (emerald-gold)
  result:     0x57bd8b,
  slag:       0xdc5c45, // wasted / errored (crimson-amber)
  error:      0xdc5c45,
  waste:      0xdc5c45,
  command:    0xd97254,
  money:      0xe5c852,
  production: 0xc99f4c,
  utility:    0x9aa8a3,
};

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

/* ---------- Procedural Repeating Belt Slat Canvas Textures ---------- */

function createBeltTreadTexture(THREE, live) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');

  // Deep blackened-steel roller bed
  ctx.fillStyle = '#12181c';
  ctx.fillRect(0, 0, size, size);

  // Horizontal ribbed metallic slats (4 slats per tile)
  const slats = 4;
  const step = size / slats;
  for (let i = 0; i < slats; i++) {
    const y0 = i * step;
    // Recessed dark groove
    ctx.fillStyle = '#090d10';
    ctx.fillRect(0, y0, size, 5);
    // Raised graphite steel tread bar
    ctx.fillStyle = live ? '#27353d' : '#242b31';
    ctx.fillRect(4, y0 + 5, size - 8, step - 9);
    // Machined metallic leading bevel highlight
    ctx.fillStyle = live ? '#415b66' : '#3a424a';
    ctx.fillRect(4, y0 + 5, size - 8, 3);
    // Subtle worn amber side witness wear
    ctx.fillStyle = '#735b32';
    ctx.fillRect(8, y0 + 10, 8, step - 17);
    ctx.fillRect(size - 16, y0 + 10, 8, step - 17);

    // Directional chevron pointing toward +V (+Z travel direction!)
    ctx.strokeStyle = live ? '#4ecedd' : '#695c40';
    ctx.lineWidth = live ? 4 : 3;
    ctx.beginPath();
    ctx.moveTo(size * 0.34, y0 + 9);
    ctx.lineTo(size * 0.50, y0 + step - 8);
    ctx.lineTo(size * 0.66, y0 + 9);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(cv);
  if ('SRGBColorSpace' in THREE) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/* ---------- Coordinate Helpers ---------- */

function toWorldCoord(val, T, isPxHint) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  // Explicit px flag or values well above typical local tile indices (> 80) when T > 1
  if (isPxHint) return val / T;
  return val;
}

function isLiveBelt(beltLiveSet, x, y) {
  if (!beltLiveSet) return false;
  const k = `${x},${y}`;
  if (typeof beltLiveSet.has === 'function') return beltLiveSet.has(k);
  if (typeof beltLiveSet === 'object') return !!beltLiveSet[k];
  return false;
}

function resolveLidKind(item) {
  if (!item) return 'ore';
  const p = item.payload || item;
  if (typeof p.kind === 'string' && LID_COLORS[p.kind]) return p.kind;
  if (typeof p.box === 'string' && LID_COLORS[p.box]) return p.box;
  if (typeof p.role === 'string' && LID_COLORS[p.role]) return p.role;
  if (p.slag || p.error || p.failed) return 'slag';
  if (p.outbound || p.result || p.product) return 'product';
  return 'ore';
}

/* ---------- Main Orchestration Layer Factory ---------- */

export function createOrchestrationLayer(THREE, matLib) {
  const ownedGeos = [];
  const ownedMats = [];
  const ownedTexs = [];

  function trackGeo(g) { ownedGeos.push(g); return g; }
  function trackMat(m) { ownedMats.push(m); return m; }
  function trackTex(t) { if (t) ownedTexs.push(t); return t; }

  const ml = matLib || {};
  const group = new THREE.Group();
  group.name = 'switchyard_orchestration_3d';

  const beltGroup = new THREE.Group();
  beltGroup.name = 'orch_belts';
  const crateGroup = new THREE.Group();
  crateGroup.name = 'orch_crates';
  const ghostGroup = new THREE.Group();
  ghostGroup.name = 'orch_ghost_crates';
  const stackGroup = new THREE.Group();
  stackGroup.name = 'orch_stacks';
  const fxGroup = new THREE.Group();
  fxGroup.name = 'orch_fx';

  group.add(beltGroup, crateGroup, ghostGroup, stackGroup, fxGroup);

  /* ---------- Shared Materials & Geometries ---------- */
  const railMat = trackMat(
    ml.hullDark && typeof ml.hullDark.clone === 'function'
      ? ml.hullDark.clone()
      : new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.56, metalness: 0.66 })
  );
  const frameMat = trackMat(
    ml.metal && typeof ml.metal.clone === 'function'
      ? ml.metal.clone()
      : new THREE.MeshStandardMaterial({ color: 0x2e3640, roughness: 0.50, metalness: 0.72 })
  );
  const brassMat = trackMat(
    ml.brass && typeof ml.brass.clone === 'function'
      ? ml.brass.clone()
      : new THREE.MeshStandardMaterial({ color: BRASS_HEX, roughness: 0.36, metalness: 0.80 })
  );

  const treadIdleTex = trackTex(createBeltTreadTexture(THREE, false));
  const treadLiveTex = trackTex(createBeltTreadTexture(THREE, true));

  const treadIdleParams = { color: 0xd0d4da, roughness: 0.64, metalness: 0.45 };
  if (treadIdleTex) treadIdleParams.map = treadIdleTex;
  else treadIdleParams.color = 0x222930;
  const treadIdleMat = trackMat(new THREE.MeshStandardMaterial(treadIdleParams));

  const treadLiveParams = {
    color: 0xe6f6fa,
    emissive: new THREE.Color(0x16444e),
    emissiveIntensity: 0.55,
    roughness: 0.52,
    metalness: 0.45,
  };
  if (treadLiveTex) {
    treadLiveParams.map = treadLiveTex;
    treadLiveParams.emissiveMap = treadLiveTex;
  } else {
    treadLiveParams.color = 0x29444e;
  }
  const treadLiveMat = trackMat(new THREE.MeshStandardMaterial(treadLiveParams));

  const stripIdleMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x454e54, roughness: 0.5, metalness: 0.5,
  }));
  const stripLiveMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x8ef5ff, emissive: new THREE.Color(CYAN_HEX), emissiveIntensity: 1.75, roughness: 0.2, metalness: 0.1,
  }));

  // Crate shared materials (pale warm-alloy body so crates read crisply on blackened-steel belts!)
  const crateBodyMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xbcb6a4, roughness: 0.56, metalness: 0.24,
  }));
  const crateStrapMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x38342c, roughness: 0.64, metalness: 0.42,
  }));
  const lidMats = {};
  for (const [k, hex] of Object.entries(LID_COLORS)) {
    lidMats[k] = trackMat(new THREE.MeshStandardMaterial({
      color: hex,
      emissive: new THREE.Color(hex),
      emissiveIntensity: 0.26,
      roughness: 0.36,
      metalness: 0.24,
    }));
  }

  const ghostCoreMat = trackMat(new THREE.MeshBasicMaterial({
    color: CYAN_HEX, transparent: true, opacity: 0.20, depthWrite: false,
  }));
  const ghostEdgeMat = trackMat(new THREE.LineBasicMaterial({
    color: 0x8cf6ff, transparent: true, opacity: 0.88,
  }));

  // Shared unit geometries
  const beltBedGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.055, 0.96));
  const beltTreadGeo = trackGeo(new THREE.PlaneGeometry(0.76, 0.96));
  beltTreadGeo.rotateX(-Math.PI / 2);
  const beltRailHGeo = trackGeo(new THREE.BoxGeometry(0.96, 0.052, 0.085));
  const beltRailVGeo = trackGeo(new THREE.BoxGeometry(0.085, 0.052, 0.96));
  const beltStripHGeo = trackGeo(new THREE.BoxGeometry(0.74, 0.014, 0.026));
  const beltStripVGeo = trackGeo(new THREE.BoxGeometry(0.026, 0.014, 0.74));

  const crateBodyGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.22, 0.44));
  const crateLidGeo = trackGeo(new THREE.BoxGeometry(0.51, 0.085, 0.47));
  const crateLatchGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.07, 0.46));
  const ghostBoxGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.28, 0.44));
  const ghostEdgesGeo = trackGeo(new THREE.EdgesGeometry(ghostBoxGeo));

  const miniCrateBodyGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.17, 0.30));
  const miniCrateLidGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.06, 0.32));
  const palletBaseGeo = trackGeo(new THREE.BoxGeometry(0.84, 0.045, 0.78));

  const handoffCubeGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.24));
  const pulseBeadGeo = trackGeo(new THREE.SphereGeometry(0.085, 10, 8));
  const deskRingGeo = trackGeo(new THREE.RingGeometry(0.56, 0.72, 32));
  deskRingGeo.rotateX(-Math.PI / 2);

  /* ---------- 1. Topology-Cached Merged 3D Conveyor Belts (4-6 draw calls total!) ---------- */
  let cachedBeltSig = '';
  let beltMergedGeos = [];

  function disposeBeltMerged() {
    while (beltGroup.children.length > 0) {
      beltGroup.remove(beltGroup.children[0]);
    }
    for (let i = 0; i < beltMergedGeos.length; i++) {
      try { beltMergedGeos[i].dispose(); } catch (_) {}
    }
    beltMergedGeos = [];
  }

  function cloneTransformed(baseGeo, x, y, z, yaw = 0) {
    const g = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo.clone();
    if (yaw) g.rotateY(yaw);
    g.translate(x, y, z);
    return g;
  }

  function addMergedBucket(geos, mat, castShadow, receiveShadow) {
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    for (let i = 0; i < geos.length; i++) geos[i].dispose();
    if (!merged) return;
    beltMergedGeos.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    beltGroup.add(mesh);
  }

  function normalizeBelts(rawBelts) {
    if (!rawBelts) return [];
    if (Array.isArray(rawBelts)) return rawBelts;
    if (typeof rawBelts === 'object') {
      const out = [];
      for (const k of Object.keys(rawBelts)) {
        const parts = k.split(',');
        if (parts.length !== 2) continue;
        const x = Number(parts[0]);
        const y = Number(parts[1]);
        const dir = rawBelts[k];
        if (Number.isFinite(x) && Number.isFinite(y) && DIR_VEC[dir]) {
          out.push({ x, y, dir });
        }
      }
      return out;
    }
    return [];
  }

  function rebuildBelts(belts, liveSet) {
    disposeBeltMerged();
    if (!belts.length) return;

    const dirMap = new Map();
    for (const b of belts) {
      if (DIR_VEC[b.dir]) dirMap.set(`${b.x},${b.y}`, b.dir);
    }

    const bedGeos = [];
    const railGeos = [];
    const treadIdleGeos = [];
    const treadLiveGeos = [];
    const stripIdleGeos = [];
    const stripLiveGeos = [];

    for (const b of belts) {
      if (!DIR_VEC[b.dir]) continue;
      const cx = b.x + 0.5;
      const cz = b.y + 0.5;
      const live = isLiveBelt(liveSet, b.x, b.y);

      // Bed slab
      bedGeos.push(cloneTransformed(beltBedGeo, cx, 0.036, cz, 0));

      // Directional scrolling tread top (pre-rotated so UV offset.y scrolls along travel dir!)
      const treadG = cloneTransformed(beltTreadGeo, cx, 0.068, cz, DIR_YAW[b.dir] || 0);
      (live ? treadLiveGeos : treadIdleGeos).push(treadG);

      // Determine open neighbor ports (outgoing + any neighbor flowing into this tile)
      const openPorts = new Set([b.dir]);
      for (const fromDir of DIR_ORDER) {
        const dv = DIR_VEC[fromDir];
        if (dirMap.get(`${b.x - dv[0]},${b.y - dv[1]}`) === fromDir) {
          const side = fromDir === 'E' ? 'W' : fromDir === 'W' ? 'E' : fromDir === 'N' ? 'S' : 'N';
          openPorts.add(side);
        }
      }
      if (openPorts.size === 1) {
        const back = b.dir === 'E' ? 'W' : b.dir === 'W' ? 'E' : b.dir === 'N' ? 'S' : 'N';
        openPorts.add(back);
      }

      for (const edge of DIR_ORDER) {
        if (openPorts.has(edge)) continue;
        const horiz = edge === 'N' || edge === 'S';
        const dx = edge === 'W' ? -0.44 : (edge === 'E' ? 0.44 : 0);
        const dz = edge === 'N' ? -0.44 : (edge === 'S' ? 0.44 : 0);
        railGeos.push(cloneTransformed(horiz ? beltRailHGeo : beltRailVGeo, cx + dx, 0.072, cz + dz, 0));
        const stripG = cloneTransformed(horiz ? beltStripHGeo : beltStripVGeo, cx + dx, 0.101, cz + dz, 0);
        (live ? stripLiveGeos : stripIdleGeos).push(stripG);
      }
    }

    addMergedBucket(bedGeos, frameMat, true, true);
    addMergedBucket(railGeos, railMat, true, true);
    addMergedBucket(treadIdleGeos, treadIdleMat, false, true);
    addMergedBucket(treadLiveGeos, treadLiveMat, false, true);
    addMergedBucket(stripIdleGeos, stripIdleMat, false, false);
    addMergedBucket(stripLiveGeos, stripLiveMat, false, false);
  }

  /* ---------- 2. Pooled 3D Moving Crates & Ghost Crates ---------- */
  const cratePool = [];
  function acquireCrate(index) {
    while (cratePool.length <= index) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(crateBodyGeo, crateBodyMat);
      body.position.y = 0.11;
      body.castShadow = true;
      body.receiveShadow = true;

      const lid = new THREE.Mesh(crateLidGeo, lidMats.ore);
      lid.position.y = 0.255;
      lid.castShadow = true;
      lid.receiveShadow = true;

      const latch = new THREE.Mesh(crateLatchGeo, crateStrapMat);
      latch.position.y = 0.16;
      latch.castShadow = true;

      g.add(body, lid, latch);
      g.visible = false;
      crateGroup.add(g);
      cratePool.push({ group: g, lid });
    }
    return cratePool[index];
  }

  const ghostPool = [];
  function acquireGhost(index) {
    while (ghostPool.length <= index) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(ghostBoxGeo, ghostCoreMat);
      core.position.y = 0.15;
      const wire = new THREE.LineSegments(ghostEdgesGeo, ghostEdgeMat);
      wire.position.y = 0.15;
      g.add(core, wire);
      g.visible = false;
      ghostGroup.add(g);
      ghostPool.push(g);
    }
    return ghostPool[index];
  }

  /* ---------- 3. Pooled Queue Jams & Shipped Pallets ---------- */
  const stackPool = [];
  function acquireStack(index) {
    while (stackPool.length <= index) {
      const g = new THREE.Group();
      const pallet = new THREE.Mesh(palletBaseGeo, frameMat);
      pallet.position.y = 0.022;
      pallet.castShadow = true;
      pallet.receiveShadow = true;
      g.add(pallet);

      const slots = [
        [-0.19, 0.045, -0.17],
        [0.19, 0.045, -0.17],
        [-0.19, 0.045, 0.17],
        [0.19, 0.045, 0.17],
        [0.0, 0.275, -0.02],
        [0.0, 0.505, 0.02],
      ];
      const crates = [];
      for (const pos of slots) {
        const cg = new THREE.Group();
        cg.position.set(pos[0], pos[1], pos[2]);
        const b = new THREE.Mesh(miniCrateBodyGeo, crateBodyMat);
        b.position.y = 0.085;
        b.castShadow = true;
        b.receiveShadow = true;
        const l = new THREE.Mesh(miniCrateLidGeo, lidMats.product);
        l.position.y = 0.195;
        l.castShadow = true;
        cg.add(b, l);
        cg.visible = false;
        g.add(cg);
        crates.push({ group: cg, lid: l });
      }
      g.visible = false;
      stackGroup.add(g);
      stackPool.push({ group: g, pallet, crates });
    }
    return stackPool[index];
  }

  /* ---------- 4. Pooled Delegation Summon Links ---------- */
  const ARC_SEGS = 24;
  const linkPool = [];
  function acquireLink(index) {
    while (linkPool.length <= index) {
      const g = new THREE.Group();
      const posArr = new Float32Array((ARC_SEGS + 1) * 3);
      const lineGeo = trackGeo(new THREE.BufferGeometry());
      lineGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      const lineMat = trackMat(new THREE.LineBasicMaterial({
        color: CYAN_HEX, transparent: true, opacity: 0.9,
      }));
      const line = new THREE.Line(lineGeo, lineMat);

      const glowPosArr = new Float32Array((ARC_SEGS + 1) * 3);
      const glowGeo = trackGeo(new THREE.BufferGeometry());
      glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPosArr, 3));
      const glowMat = trackMat(new THREE.LineBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.45,
      }));
      const glowLine = new THREE.Line(glowGeo, glowMat);

      const beadMat = trackMat(new THREE.MeshBasicMaterial({
        color: 0xe6fbff, transparent: true, opacity: 0.96,
      }));
      const bead = new THREE.Mesh(pulseBeadGeo, beadMat);

      g.name = 'delegation-link';
      g.add(line, glowLine, bead);
      g.visible = false;
      fxGroup.add(g);
      linkPool.push({ group: g, lineGeo, glowGeo, lineMat, glowMat, bead, beadMat });
    }
    return linkPool[index];
  }

  /* ---------- 5. Pooled Flying Handoff Packets & SendTo Crates ---------- */
  const handoffPool = [];
  function acquireHandoff(index) {
    while (handoffPool.length <= index) {
      const m = trackMat(new THREE.MeshStandardMaterial({
        color: CYAN_HEX, emissive: new THREE.Color(CYAN_HEX), emissiveIntensity: 1.5, roughness: 0.25, metalness: 0.2,
      }));
      const mesh = new THREE.Mesh(handoffCubeGeo, m);
      mesh.name = 'delegation-packet';
      mesh.castShadow = false;
      mesh.visible = false;
      fxGroup.add(mesh);
      handoffPool.push({ mesh, mat: m });
    }
    return handoffPool[index];
  }

  const sendPool = [];
  function acquireSendCrate(index) {
    while (sendPool.length <= index) {
      const g = new THREE.Group();
      const crateHolder = new THREE.Group();
      const body = new THREE.Mesh(crateBodyGeo, crateBodyMat);
      body.position.y = 0.11;
      body.castShadow = true;
      const lid = new THREE.Mesh(crateLidGeo, lidMats.product);
      lid.position.y = 0.255;
      crateHolder.add(body, lid);
      crateHolder.scale.setScalar(0.82);

      const posArr = new Float32Array((ARC_SEGS + 1) * 3);
      const arcGeo = trackGeo(new THREE.BufferGeometry());
      arcGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      const arcMat = trackMat(new THREE.LineBasicMaterial({
        color: EMERALD_HEX, transparent: true, opacity: 0.55,
      }));
      const arcLine = new THREE.Line(arcGeo, arcMat);

      g.add(arcLine, crateHolder);
      g.visible = false;
      fxGroup.add(g);
      sendPool.push({ group: g, crateHolder, arcGeo, arcMat });
    }
    return sendPool[index];
  }

  /* ---------- 6. Pooled Desk Error Distress Flashes ---------- */
  const flashPool = [];
  function acquireDeskFlash(index) {
    while (flashPool.length <= index) {
      const g = new THREE.Group();
      const ringMat = trackMat(new THREE.MeshBasicMaterial({
        color: CRIMSON_HEX, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false,
      }));
      const ring = new THREE.Mesh(deskRingGeo, ringMat);
      ring.position.y = 0.025;

      const beamMat = trackMat(new THREE.MeshBasicMaterial({
        color: CRIMSON_HEX, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false,
      }));
      const beam = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.45, 0.58, 1.15, 16, 1, true)), beamMat);
      beam.position.y = 0.60;

      g.add(ring, beam);
      g.visible = false;
      fxGroup.add(g);
      flashPool.push({ group: g, ring, ringMat, beamMat });
    }
    return flashPool[index];
  }

  /* ---------- Helper: Compute Quadratic 3D Arc Points ---------- */
  function fillArcBuffer(geo, x1, y1, z1, x2, y2, z2, apexY, progressLimit = 1.0) {
    const attr = geo.attributes.position;
    const arr = attr.array;
    const mx = (x1 + x2) * 0.5;
    const mz = (z1 + z2) * 0.5;
    const lim = clamp(progressLimit, 0.02, 1.0);
    for (let i = 0; i <= ARC_SEGS; i++) {
      const t = (i / ARC_SEGS) * lim;
      const u = 1 - t;
      arr[i * 3]     = u * u * x1 + 2 * u * t * mx + t * t * x2;
      arr[i * 3 + 1] = u * u * y1 + 2 * u * t * apexY + t * t * y2;
      arr[i * 3 + 2] = u * u * z1 + 2 * u * t * mz + t * t * z2;
    }
    attr.needsUpdate = true;
    geo.computeBoundingSphere();
  }

  /* ---------- Frame Update ---------- */
  function update(snapshot, dt, now, reducedMotion = !!snapshot?.reducedMotion) {
    const snap = snapshot || {};
    const T = snap.T || 12;
    const tDt = clamp(typeof dt === 'number' && dt > 0 ? dt : 0.016, 0.001, 0.1);
    const tNow = typeof now === 'number' ? now : (typeof snap.now === 'number' ? snap.now : 0);

    // Lookup maps for bodies & props (for ID-based links/flashes/stacks)
    const bodyMap = new Map();
    if (Array.isArray(snap.bodies)) {
      for (const b of snap.bodies) {
        if (b && b.id != null) bodyMap.set(b.id, b);
      }
    }
    const propMap = new Map();
    if (Array.isArray(snap.props)) {
      for (const p of snap.props) {
        if (p && p.id != null) propMap.set(p.id, p);
      }
    }

    // --- 1. Animated Merged Conveyor Belts (4-6 draw calls for entire network!) ---
    const conv = snap.conveyor || {};
    const belts = normalizeBelts(conv.belts);
    const liveSet = conv.beltLiveSet || null;
    let sig = '';
    for (let i = 0; i < belts.length; i++) {
      const b = belts[i];
      sig += `${b.x},${b.y},${b.dir},${isLiveBelt(liveSet, b.x, b.y) ? 1 : 0};`;
    }
    if (sig !== cachedBeltSig) {
      cachedBeltSig = sig;
      rebuildBelts(belts, liveSet);
    }

    // Scroll live belt tread texture continuously in +Z direction (offset.y decreases -> texture moves +V/+Z!)
    if (treadLiveTex && !snap.reducedMotion) {
      treadLiveTex.offset.y = (treadLiveTex.offset.y - tDt * 1.7) % 1;
    }
    stripLiveMat.emissiveIntensity = 1.45 + 0.45 * Math.sin(tNow * 0.006);

    // --- 2. Moving Work-Item Crates & Ghost Boxes ---
    let crateCount = 0;
    let ghostCount = 0;
    const rawBoxes = Array.isArray(conv.boxes) ? conv.boxes : [];
    const rawGhosts = Array.isArray(conv.ghostBoxes) ? conv.ghostBoxes : [];

    function placeBoxPosition(bx) {
      if (typeof bx.wx === 'number' && typeof bx.wz === 'number') {
        return [bx.wx, bx.wz];
      }
      if (typeof bx.px === 'number' && typeof bx.py === 'number') {
        return [bx.px / T, bx.py / T];
      }
      const dv = DIR_VEC[bx.dir] || [0, 0];
      const prog = typeof bx.prog === 'number' ? bx.prog : 0.5;
      const wx = (bx.x || 0) + 0.5 + (prog - 0.5) * dv[0];
      const wz = (bx.y || 0) + 0.5 + (prog - 0.5) * dv[1];
      return [wx, wz];
    }

    for (let i = 0; i < rawBoxes.length; i++) {
      const bx = rawBoxes[i];
      if (!bx) continue;
      const isGhost = !!(bx.ghost || (bx.payload && bx.payload.ghost));
      const [wx, wz] = placeBoxPosition(bx);
      const bob = Math.sin(tNow * 0.012 + i * 1.3) * 0.008;

      if (isGhost) {
        const gg = acquireGhost(ghostCount++);
        gg.position.set(wx, 0.085 + bob, wz);
        gg.rotation.y = DIR_YAW[bx.dir] || 0;
        gg.visible = true;
      } else {
        const slot = acquireCrate(crateCount++);
        const kind = resolveLidKind(bx);
        slot.lid.material = lidMats[kind] || lidMats.ore;
        const sinkK = bx.sink ? clamp(typeof bx.sinkProg === 'number' ? bx.sinkProg : 0.5, 0, 1) : 0;
        const scale = (typeof bx.scale === 'number' ? bx.scale : 1.0) * (1 - sinkK * 0.45);
        slot.group.position.set(wx, 0.072 + bob - sinkK * 0.06, wz);
        slot.group.rotation.y = DIR_YAW[bx.dir] || 0;
        slot.group.scale.setScalar(Math.max(0.05, scale));
        slot.group.visible = true;
      }
    }

    for (let i = 0; i < rawGhosts.length; i++) {
      const gb = rawGhosts[i];
      if (!gb) continue;
      const [wx, wz] = placeBoxPosition(gb);
      const gg = acquireGhost(ghostCount++);
      gg.position.set(wx, 0.09 + Math.sin(tNow * 0.01 + i) * 0.012, wz);
      gg.rotation.y = DIR_YAW[gb.dir] || 0;
      gg.visible = true;
    }

    for (let i = crateCount; i < cratePool.length; i++) cratePool[i].group.visible = false;
    for (let i = ghostCount; i < ghostPool.length; i++) ghostPool[i].visible = false;

    // --- 3. Queue Jams & Shipped Pallets ---
    let stackIdx = 0;
    function renderStacks(list, lidMat, offsetZ) {
      if (!list) return;
      const items = Array.isArray(list)
        ? list
        : Object.entries(list).map(([propId, count]) => ({ propId, count }));
      for (const item of items) {
        if (!item) continue;
        const count = Math.min(6, Math.max(0, (item.count ?? item.n ?? 0) | 0));
        if (count <= 0) continue;
        let wx = null, wz = null;
        if (typeof item.wx === 'number' && typeof item.wz === 'number') {
          wx = item.wx; wz = item.wz;
        } else if (typeof item.px === 'number' && typeof item.py === 'number') {
          wx = item.px / T; wz = item.py / T;
        } else if (typeof item.x === 'number' && typeof item.y === 'number') {
          wx = item.x + 0.5; wz = item.y + 0.5;
        } else if (item.propId && propMap.has(item.propId)) {
          const pr = propMap.get(item.propId);
          wx = (pr.x || 0) + (pr.w || 2) * 0.5;
          wz = (pr.y || 0) + (pr.h || 2) + offsetZ;
        }
        if (wx == null || wz == null) continue;
        const st = acquireStack(stackIdx++);
        st.group.position.set(wx, 0, wz);
        st.group.visible = true;
        for (let c = 0; c < st.crates.length; c++) {
          st.crates[c].group.visible = c < count;
          st.crates[c].lid.material = lidMat;
        }
      }
    }
    renderStacks(conv.queueJams, lidMats.ore, 0.48);
    renderStacks(conv.shippedPallets, lidMats.product, 0.48);
    for (let i = stackIdx; i < stackPool.length; i++) stackPool[i].group.visible = false;

    // --- 4. Delegation Summon Links ---
    const orch = snap.orchestration || {};
    const links = Array.isArray(orch.summonLinks) ? orch.summonLinks : [];
    let linkIdx = 0;
    for (let i = 0; i < links.length; i++) {
      const k = links[i];
      if (!k) continue;
      let x1 = null, z1 = null, x2 = null, z2 = null;
      // Follow both live agent bodies. The floor's legacy event has pixel
      // coordinates even when both agents are within 40px of the left wall.
      const from = bodyMap.get(k.fromId), to = bodyMap.get(k.toId);
      if (from && to && [from.px, from.py, to.px, to.py].every(Number.isFinite)) {
        x1 = from.px / T; z1 = from.py / T;
        x2 = to.px / T; z2 = to.py / T;
      } else if (typeof k.x1 === 'number' && typeof k.z1 === 'number' && typeof k.x2 === 'number' && typeof k.z2 === 'number') {
        x1 = k.x1; z1 = k.z1; x2 = k.x2; z2 = k.z2;
      } else if (typeof k.fromX === 'number' && typeof k.fromY === 'number' && typeof k.toX === 'number' && typeof k.toY === 'number') {
        const isPx = k.inPx !== false && (k.fromId != null || Math.abs(k.fromX) > 40 || Math.abs(k.toX) > 40 || k.inPx === true);
        x1 = toWorldCoord(k.fromX, T, isPx);
        z1 = toWorldCoord(k.fromY, T, isPx);
        x2 = toWorldCoord(k.toX, T, isPx);
        z2 = toWorldCoord(k.toY, T, isPx);
      } else {
        const fromB = k.fromId != null ? bodyMap.get(k.fromId) : (snap.bodies && snap.bodies[0]);
        const toB = k.toId != null ? bodyMap.get(k.toId) : null;
        if (fromB && toB) {
          x1 = (fromB.px || 0) / T; z1 = (fromB.py || 0) / T;
          x2 = (toB.px || 0) / T;   z2 = (toB.py || 0) / T;
        }
      }
      if (x1 == null || x2 == null) continue;

      const dist = Math.hypot(x2 - x1, z2 - z1);
      const apex = clamp(0.85 + dist * 0.14, 0.85, 2.2);
      const age = k.t0 != null ? Math.max(0, tNow - k.t0) : 1000;
      const grow = reducedMotion ? 1 : clamp(age / 450, 0.08, 1.0);
      const returning = !!k.tEnd;
      const endAge = returning ? Math.max(0, tNow - k.tEnd) : 0;
      const alpha = returning ? clamp(1 - Math.max(0, endAge - 900) / 700, 0, 1) : 1;
      if (alpha <= 0.02) continue;

      const slot = acquireLink(linkIdx++);
      const colHex = returning ? (k.endCol || EMERALD_HEX) : (k.color || CYAN_HEX);
      slot.lineMat.color.set(colHex);
      slot.lineMat.opacity = 0.9 * alpha;
      slot.glowMat.color.set(colHex).lerp(new THREE.Color(0xffffff), 0.45);
      slot.glowMat.opacity = 0.42 * alpha;

      fillArcBuffer(slot.lineGeo, x1, 0.58, z1, x2, 0.58, z2, apex, grow);
      fillArcBuffer(slot.glowGeo, x1, 0.62, z1, x2, 0.62, z2, apex + 0.05, grow);

      // Traveling energy pulse bead along the arched conduit
      const uBead = reducedMotion ? 0.5 : returning
        ? clamp(1 - endAge / 900, 0, 1)
        : ((tNow * 0.0011 + i * 0.37) % 1.0) * grow;
      const u1 = 1 - uBead;
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      slot.bead.position.set(
        u1 * u1 * x1 + 2 * u1 * uBead * mx + uBead * uBead * x2,
        u1 * u1 * 0.58 + 2 * u1 * uBead * apex + uBead * uBead * 0.58,
        u1 * u1 * z1 + 2 * u1 * uBead * mz + uBead * uBead * z2
      );
      slot.beadMat.color.set(returning ? EMERALD_HEX : 0xe4fcff);
      slot.beadMat.opacity = alpha;
      slot.group.visible = true;
    }
    for (let i = linkIdx; i < linkPool.length; i++) linkPool[i].group.visible = false;

    // --- 5. Flying Handoff Data Packets ---
    const handoffs = Array.isArray(orch.handoffBoxes) ? orch.handoffBoxes : [];
    let handoffIdx = 0;
    for (let i = 0; i < handoffs.length; i++) {
      const h = handoffs[i];
      if (!h || reducedMotion) continue;
      const prog = typeof h.progress === 'number'
        ? clamp(h.progress, 0, 1)
        : clamp((tNow - (h.t0 || 0)) / 720, 0, 1);
      if (prog >= 1) continue;
      const e = prog < 0.5 ? 2 * prog * prog : 1 - Math.pow(-2 * prog + 2, 2) / 2;
      const isPx = h.inPx !== false && (typeof h.fromX === 'number' && (Math.abs(h.fromX) > 40 || Math.abs(h.toX) > 40 || h.inPx === true));
      const x1 = toWorldCoord(h.x1 ?? h.fromX ?? 0, T, isPx);
      const z1 = toWorldCoord(h.z1 ?? h.fromY ?? 0, T, isPx);
      const x2 = toWorldCoord(h.x2 ?? h.toX ?? 0, T, isPx);
      const z2 = toWorldCoord(h.z2 ?? h.toY ?? 0, T, isPx);

      const slot = acquireHandoff(handoffIdx++);
      slot.mesh.position.set(
        x1 + (x2 - x1) * e,
        0.58 + Math.sin(prog * Math.PI) * 1.15,
        z1 + (z2 - z1) * e
      );
      slot.mesh.rotation.set(tNow * 0.005 + i, tNow * 0.007, 0);
      if (h.color) {
        slot.mat.color.set(h.color);
        slot.mat.emissive.set(h.color);
      } else {
        slot.mat.color.setHex(CYAN_HEX);
        slot.mat.emissive.setHex(CYAN_HEX);
      }
      slot.mesh.visible = true;
    }
    for (let i = handoffIdx; i < handoffPool.length; i++) handoffPool[i].mesh.visible = false;

    // --- 6. Flying Outbox -> Inbox SendTo Crates ---
    const sends = Array.isArray(orch.sendCrates) ? orch.sendCrates : [];
    let sendIdx = 0;
    for (let i = 0; i < sends.length; i++) {
      const sc = sends[i];
      if (!sc) continue;
      if (sc.held || (sc.t0 === 0 && typeof sc.progress !== 'number')) continue;
      const prog = typeof sc.progress === 'number'
        ? clamp(sc.progress, 0, 1)
        : (typeof sc.k === 'number' ? clamp(sc.k, 0, 1) : clamp((tNow - (sc.t0 || 0)) / 950, 0, 1));
      if (prog >= 1) continue;

      let x1 = null, z1 = null, x2 = null, z2 = null;
      if (typeof sc.x1 === 'number' && typeof sc.z1 === 'number' && typeof sc.x2 === 'number' && typeof sc.z2 === 'number') {
        x1 = sc.x1; z1 = sc.z1; x2 = sc.x2; z2 = sc.z2;
      } else if (sc.ob && sc.ib) {
        x1 = (sc.ob.x || 0) + (sc.ob.w || 2) * 0.5;
        z1 = (sc.ob.y || 0) + (sc.ob.h || 2) * 0.5;
        x2 = (sc.ib.x || 0) + (sc.ib.w || 2) * 0.5;
        z2 = (sc.ib.y || 0) + (sc.ib.h || 2) * 0.5;
      } else if (typeof sc.ax === 'number' && typeof sc.bx === 'number') {
        x1 = sc.ax / T; z1 = sc.ay / T; x2 = sc.bx / T; z2 = sc.by / T;
      }
      if (x1 == null || x2 == null) continue;

      const dist = Math.hypot(x2 - x1, z2 - z1);
      const apex = clamp(1.6 + dist * 0.16, 1.6, 3.2);
      const e = prog < 0.5 ? 2 * prog * prog : 1 - Math.pow(-2 * prog + 2, 2) / 2;
      const u = 1 - e;
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;

      const slot = acquireSendCrate(sendIdx++);
      fillArcBuffer(slot.arcGeo, x1, 0.55, z1, x2, 0.55, z2, apex, 1.0);
      slot.crateHolder.position.set(
        u * u * x1 + 2 * u * e * mx + e * e * x2,
        u * u * 0.55 + 2 * u * e * apex + e * e * 0.55,
        u * u * z1 + 2 * u * e * mz + e * e * z2
      );
      slot.crateHolder.rotation.y = Math.atan2(x2 - x1, z2 - z1);
      slot.group.visible = true;
    }
    for (let i = sendIdx; i < sendPool.length; i++) sendPool[i].group.visible = false;

    // --- 7. Crimson Desk Error Distress Flashes ---
    const flashes = Array.isArray(orch.deskFlashes) ? orch.deskFlashes : [];
    let flashIdx = 0;
    for (let i = 0; i < flashes.length; i++) {
      const f = flashes[i];
      if (!f) continue;
      let wx = null, wz = null;
      if (typeof f.wx === 'number' && typeof f.wz === 'number') {
        wx = f.wx; wz = f.wz;
      } else if (typeof f.x === 'number' && typeof f.y === 'number') {
        wx = f.x + (f.w || 2) * 0.5;
        wz = f.y + (f.h || 1) * 0.5;
      } else if (f.propId && propMap.has(f.propId)) {
        const pr = propMap.get(f.propId);
        wx = (pr.x || 0) + (pr.w || 2) * 0.5;
        wz = (pr.y || 0) + (pr.h || 1) * 0.5;
      } else if (f.agentId && Array.isArray(snap.props)) {
        const pr = snap.props.find(p => p && p.agentId === f.agentId);
        if (pr) {
          wx = (pr.x || 0) + (pr.w || 2) * 0.5;
          wz = (pr.y || 0) + (pr.h || 1) * 0.5;
        }
      }
      if (wx == null || wz == null) continue;

      const k = typeof f.intensity === 'number'
        ? clamp(f.intensity, 0, 1)
        : clamp(1 - (tNow - (f.at || 0)) / 1400, 0, 1);
      if (k <= 0.02) continue;

      const slot = acquireDeskFlash(flashIdx++);
      slot.group.position.set(wx, 0, wz);
      const col = f.color || CRIMSON_HEX;
      slot.ringMat.color.set(col);
      slot.beamMat.color.set(col);
      const expand = 1.0 + (1 - k) * 0.95;
      slot.ring.scale.set(expand, expand, 1);
      slot.ringMat.opacity = 0.85 * k;
      slot.beamMat.opacity = 0.30 * k * (0.65 + 0.35 * Math.sin(tNow * 0.022));
      slot.group.visible = true;
    }
    for (let i = flashIdx; i < flashPool.length; i++) flashPool[i].group.visible = false;
  }

  function dispose() {
    disposeBeltMerged();
    for (const g of ownedGeos) { try { g.dispose(); } catch (_) {} }
    for (const m of ownedMats) { try { m.dispose(); } catch (_) {} }
    for (const t of ownedTexs) { try { t.dispose(); } catch (_) {} }
    ownedGeos.length = 0;
    ownedMats.length = 0;
    ownedTexs.length = 0;
  }

  function stats() {
    return {
      links: linkPool.filter(slot => slot.group.visible).length,
      packets: handoffPool.filter(slot => slot.mesh.visible).length,
    };
  }
  return { group, update, dispose, stats };
}
