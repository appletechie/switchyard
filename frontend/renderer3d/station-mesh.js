// SWITCHYARD — frontend/renderer3d/station-mesh.js
// Procedural 3D dark-industrial miniature diorama architecture & deep-space backdrop.
// Pure ES module (receives THREE as a parameter; zero bare imports, 100% offline/CSP-safe).

const WALL_THICK = 0.44;      // Exterior armored bulkhead thickness (extrudes outward into void margin)
const WALL_INNER_SPLIT = 0.24; // Inner bulkhead slab thickness; remainder is outer hull armor
const INT_WALL_THICK = 0.18;  // Interior partition wall thickness (centered on tile seam)
const H_TALL = 1.65;          // Full architectural cutaway wall height
const H_LOW = 0.42;           // Sculpted low front cutaway height
const CHAMFER = 0.42;         // 45-degree corner chamfer cut (leaves 0.41u clearance from corner tile center)
const SLAB_DEPTH = 0.28;      // Upper structural deck slab thickness (y = 0 down to -0.28)
const SKIRT_DEPTH = 0.62;     // Tapered lower hull armor skirt bottom
const KEEL_DEPTH = 0.88;      // Underside structural truss & keel depth
const FLOOR_UV_SCALE = 0.5;   // 2 world tiles per texture repeat
const WALL_UV_SCALE = 0.5;
const MITER_K = Math.SQRT2 - 1; // tan(22.5 deg) = 0.41421356 — exact constant-thickness chamfer miter

/**
 * Convert tile coordinates (tx, ty) to 3D world center coordinates.
 * Coordinate system: 1 tile = 1.0 world unit, Y-up, floor at y = 0, +X east, +Z south.
 */
export function tileToWorld(tx, ty, y = 0) {
  return { x: tx + 0.5, y, z: ty + 0.5 };
}

/**
 * Convert 3D world coordinates (wx, wz) to integer tile coordinates.
 */
export function worldToTile(wx, wz) {
  return { tx: Math.floor(wx), ty: Math.floor(wz) };
}

// A fixed 0.1 near plane loses enough depth precision at station scale for
// deck seams, grates and decals to fight. Use a fraction of the empty space
// above the deck, leaving four tiles for props and keeping close-ups intact.
export function updateStationDepth(camera) {
  const near = Math.max(0.1, Math.min((camera.position.y - 4) * 0.25, camera.far * 0.1));
  if (camera.near === near) return;
  camera.near = near;
  camera.updateProjectionMatrix();
}

/* ============================================================================
 *  Lightweight Indexed BufferGeometry Batcher (keeps entire station ~20 draws)
 * ============================================================================ */

function createBatcher() {
  const batches = new Map();

  function get(matKey) {
    let b = batches.get(matKey);
    if (!b) {
      b = { pos: [], norm: [], uv: [], idx: [], count: 0 };
      batches.set(matKey, b);
    }
    return b;
  }

  function pushVert(b, x, y, z, nx, ny, nz, u, v) {
    b.pos.push(x, y, z);
    b.norm.push(nx, ny, nz);
    b.uv.push(u, v);
    return b.count++;
  }

  function addQuadRaw(b, p0, p1, p2, p3, nx, ny, nz, u0, v0, u1, v1, u2, v2, u3, v3) {
    const i0 = pushVert(b, p0[0], p0[1], p0[2], nx, ny, nz, u0, v0);
    const i1 = pushVert(b, p1[0], p1[1], p1[2], nx, ny, nz, u1, v1);
    const i2 = pushVert(b, p2[0], p2[1], p2[2], nx, ny, nz, u2, v2);
    const i3 = pushVert(b, p3[0], p3[1], p3[2], nx, ny, nz, u3, v3);
    b.idx.push(i0, i1, i2, i0, i2, i3);
  }

  // Quad with automatic outward normal (CCW p0->p1->p2->p3) and crisp planar world UVs.
  function addQuad(matKey, p0, p1, p2, p3, uvScale = WALL_UV_SCALE) {
    const b = get(matKey);
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    const absY = Math.abs(ny);
    const uvOf = (p) => {
      if (absY > 0.72) return [p[0] * uvScale, p[2] * uvScale];
      if (Math.abs(nx) > Math.abs(nz)) return [p[2] * uvScale, p[1] * uvScale];
      return [p[0] * uvScale, p[1] * uvScale];
    };
    const t0 = uvOf(p0), t1 = uvOf(p1), t2 = uvOf(p2), t3 = uvOf(p3);
    addQuadRaw(b, p0, p1, p2, p3, nx, ny, nz, t0[0], t0[1], t1[0], t1[1], t2[0], t2[1], t3[0], t3[1]);
  }

  // Axis-aligned box centered at (cx, cy, cz) with size (sx, sy, sz).
  function addBox(matKey, cx, cy, cz, sx, sy, sz, uvScale = WALL_UV_SCALE, skipFaces = 0) {
    const x0 = cx - sx * 0.5, x1 = cx + sx * 0.5;
    const y0 = cy - sy * 0.5, y1 = cy + sy * 0.5;
    const z0 = cz - sz * 0.5, z1 = cz + sz * 0.5;
    const b = get(matKey);
    const s = uvScale;
    // Bit flags for skipFaces: 1=+Y, 2=-Y, 4=+Z, 8=-Z, 16=+X, 32=-X
    if (!(skipFaces & 1)) {
      addQuadRaw(b, [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0],
        0, 1, 0, x0 * s, z0 * s, x0 * s, z1 * s, x1 * s, z1 * s, x1 * s, z0 * s);
    }
    if (!(skipFaces & 2)) {
      addQuadRaw(b, [x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1],
        0, -1, 0, x0 * s, z1 * s, x0 * s, z0 * s, x1 * s, z0 * s, x1 * s, z1 * s);
    }
    if (!(skipFaces & 4)) {
      addQuadRaw(b, [x0, y1, z1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1],
        0, 0, 1, x0 * s, y1 * s, x0 * s, y0 * s, x1 * s, y0 * s, x1 * s, y1 * s);
    }
    if (!(skipFaces & 8)) {
      addQuadRaw(b, [x1, y1, z0], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0],
        0, 0, -1, x1 * s, y1 * s, x1 * s, y0 * s, x0 * s, y0 * s, x0 * s, y1 * s);
    }
    if (!(skipFaces & 16)) {
      addQuadRaw(b, [x1, y1, z1], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0],
        1, 0, 0, z1 * s, y1 * s, z1 * s, y0 * s, z0 * s, y0 * s, z0 * s, y1 * s);
    }
    if (!(skipFaces & 32)) {
      addQuadRaw(b, [x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1],
        -1, 0, 0, z0 * s, y1 * s, z0 * s, y0 * s, z1 * s, y0 * s, z1 * s, y1 * s);
    }
  }

  // Y-rotated box centered at (cx, cy, cz) with local dims (sx, sy, sz) and yaw radians around Y.
  function addRotatedBox(matKey, cx, cy, cz, sx, sy, sz, yaw, uvScale = WALL_UV_SCALE) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const xform = (lx, ly, lz) => [cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c];
    const b = get(matKey);
    const us = uvScale;

    const faces = [
      // +Y
      { n: [0, 1, 0], pts: [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]],
        uvs: [[0, 0], [0, sz * us], [sx * us, sz * us], [sx * us, 0]] },
      // -Y
      { n: [0, -1, 0], pts: [[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]],
        uvs: [[0, sz * us], [0, 0], [sx * us, 0], [sx * us, sz * us]] },
      // +Z
      { n: [s, 0, c], pts: [[-hx, hy, hz], [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz]],
        uvs: [[0, sy * us], [0, 0], [sx * us, 0], [sx * us, sy * us]] },
      // -Z
      { n: [-s, 0, -c], pts: [[hx, hy, -hz], [hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz]],
        uvs: [[sx * us, sy * us], [sx * us, 0], [0, 0], [0, sy * us]] },
      // +X
      { n: [c, 0, -s], pts: [[hx, hy, hz], [hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz]],
        uvs: [[sz * us, sy * us], [sz * us, 0], [0, 0], [0, sy * us]] },
      // -X
      { n: [-c, 0, s], pts: [[-hx, hy, -hz], [-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz]],
        uvs: [[0, sy * us], [0, 0], [sz * us, 0], [sz * us, sy * us]] },
    ];
    for (const f of faces) {
      const p0 = xform(...f.pts[0]);
      const p1 = xform(...f.pts[1]);
      const p2 = xform(...f.pts[2]);
      const p3 = xform(...f.pts[3]);
      addQuadRaw(b, p0, p1, p2, p3, f.n[0], f.n[1], f.n[2],
        f.uvs[0][0], f.uvs[0][1], f.uvs[1][0], f.uvs[1][1], f.uvs[2][0], f.uvs[2][1], f.uvs[3][0], f.uvs[3][1]);
    }
  }

  // Ensure a 2D XZ polygon is wound CCW when viewed from +Y (negative signed area in X-right, Z-down).
  function ensureCCWTop(ptsXZ) {
    let area2 = 0;
    for (let i = 0; i < ptsXZ.length; i++) {
      const a = ptsXZ[i], b = ptsXZ[(i + 1) % ptsXZ.length];
      area2 += a[0] * b[1] - b[0] * a[1];
    }
    return area2 > 0 ? ptsXZ.slice().reverse() : ptsXZ;
  }

  // Extrude any convex 2D XZ polygon between yBot and yTop with guaranteed outward normals.
  function addPolygonPrism(matKey, rawPtsXZ, yBot, yTop, uvScale = WALL_UV_SCALE, opts = {}) {
    if (!rawPtsXZ || rawPtsXZ.length < 3) return;
    const pts = ensureCCWTop(rawPtsXZ);
    const b = get(matKey);
    const n = pts.length;
    const s = uvScale;
    const doTop = opts.top !== false;
    const doBot = opts.bottom !== false;
    const doSides = opts.sides !== false;

    if (doTop) {
      const base = b.count;
      for (let i = 0; i < n; i++) {
        const [x, z] = pts[i];
        pushVert(b, x, yTop, z, 0, 1, 0, x * s, z * s);
      }
      for (let i = 1; i < n - 1; i++) b.idx.push(base, base + i, base + i + 1);
    }

    if (doBot) {
      const base = b.count;
      for (let i = 0; i < n; i++) {
        const [x, z] = pts[i];
        pushVert(b, x, yBot, z, 0, -1, 0, x * s, z * s);
      }
      for (let i = 1; i < n - 1; i++) b.idx.push(base, base + i + 1, base + i);
    }

    if (doSides && yTop > yBot + 1e-6) {
      let runU = 0;
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const c = pts[(i + 1) % n];
        const dx = c[0] - a[0], dz = c[1] - a[1];
        const segLen = Math.hypot(dx, dz);
        if (segLen < 1e-6) continue;
        // For CCW from +Y, outward normal of edge a->c is (-dz, 0, dx) normalized.
        const nx = -dz / segLen;
        const nz = dx / segLen;
        const u0 = runU * s;
        const u1 = (runU + segLen) * s;
        addQuadRaw(
          b,
          [a[0], yTop, a[1]], [a[0], yBot, a[1]], [c[0], yBot, c[1]], [c[0], yTop, c[1]],
          nx, 0, nz,
          u0, yTop * s, u0, yBot * s, u1, yBot * s, u1, yTop * s
        );
        runU += segLen;
      }
    }
  }

  // Tapered frustum between two matching-order convex XZ polygons at yBot and yTop.
  function addBeveledPrism(matKey, rawTopXZ, rawBotXZ, yBot, yTop, uvScale = WALL_UV_SCALE, opts = {}) {
    if (!rawTopXZ || rawTopXZ.length < 3 || rawTopXZ.length !== rawBotXZ.length) return;
    let area2 = 0;
    for (let i = 0; i < rawTopXZ.length; i++) {
      const a = rawTopXZ[i], c = rawTopXZ[(i + 1) % rawTopXZ.length];
      area2 += a[0] * c[1] - c[0] * a[1];
    }
    const topPts = area2 > 0 ? rawTopXZ.slice().reverse() : rawTopXZ;
    const botPts = area2 > 0 ? rawBotXZ.slice().reverse() : rawBotXZ;
    const n = topPts.length;
    const b = get(matKey);
    const s = uvScale;

    if (opts.top !== false) {
      const base = b.count;
      for (let i = 0; i < n; i++) {
        pushVert(b, topPts[i][0], yTop, topPts[i][1], 0, 1, 0, topPts[i][0] * s, topPts[i][1] * s);
      }
      for (let i = 1; i < n - 1; i++) b.idx.push(base, base + i, base + i + 1);
    }
    if (opts.bottom !== false) {
      const base = b.count;
      for (let i = 0; i < n; i++) {
        pushVert(b, botPts[i][0], yBot, botPts[i][1], 0, -1, 0, botPts[i][0] * s, botPts[i][1] * s);
      }
      for (let i = 1; i < n - 1; i++) b.idx.push(base, base + i + 1, base + i);
    }
    if (opts.sides !== false) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const p0 = [topPts[i][0], yTop, topPts[i][1]];
        const p1 = [botPts[i][0], yBot, botPts[i][1]];
        const p2 = [botPts[j][0], yBot, botPts[j][1]];
        const p3 = [topPts[j][0], yTop, topPts[j][1]];
        addQuad(matKey, p0, p1, p2, p3, uvScale);
      }
    }
  }

  // Straight cylindrical conduit/strut segment from A to B with crisp hexagonal/octagonal cross-section.
  function addPipe(matKey, ax, ay, az, bx, by, bz, radius, segs = 6, capEnds = true) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-5) return;
    const tx = dx / len, ty = dy / len, tz = dz / len;
    // Build orthonormal basis (u, v) perpendicular to axis t
    let refX = 0, refY = 1, refZ = 0;
    if (Math.abs(ty) > 0.92) { refX = 1; refY = 0; refZ = 0; }
    let ux = refY * tz - refZ * ty;
    let uy = refZ * tx - refX * tz;
    let uz = refX * ty - refY * tx;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen; uy /= uLen; uz /= uLen;
    const vx = ty * uz - tz * uy;
    const vy = tz * ux - tx * uz;
    const vz = tx * uy - ty * ux;

    const b = get(matKey);
    const ringA = [], ringB = [], norms = [];
    for (let i = 0; i < segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const nx = ux * ca + vx * sa;
      const ny = uy * ca + vy * sa;
      const nz = uz * ca + vz * sa;
      norms.push([nx, ny, nz]);
      ringA.push([ax + nx * radius, ay + ny * radius, az + nz * radius]);
      ringB.push([bx + nx * radius, by + ny * radius, bz + nz * radius]);
    }
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      const u0 = i / segs, u1 = (i + 1) / segs;
      const n0 = norms[i], n1 = norms[j];
      const i0 = pushVert(b, ringA[i][0], ringA[i][1], ringA[i][2], n0[0], n0[1], n0[2], u0, 0);
      const i1 = pushVert(b, ringB[i][0], ringB[i][1], ringB[i][2], n0[0], n0[1], n0[2], u0, len);
      const i2 = pushVert(b, ringB[j][0], ringB[j][1], ringB[j][2], n1[0], n1[1], n1[2], u1, len);
      const i3 = pushVert(b, ringA[j][0], ringA[j][1], ringA[j][2], n1[0], n1[1], n1[2], u1, 0);
      b.idx.push(i0, i1, i2, i0, i2, i3);
    }
    if (capEnds) {
      const cA = pushVert(b, ax, ay, az, -tx, -ty, -tz, 0.5, 0.5);
      const startA = b.count;
      for (let i = 0; i < segs; i++) pushVert(b, ringA[i][0], ringA[i][1], ringA[i][2], -tx, -ty, -tz, 0.5, 0.5);
      for (let i = 0; i < segs; i++) b.idx.push(cA, startA + ((i + 1) % segs), startA + i);

      const cB = pushVert(b, bx, by, bz, tx, ty, tz, 0.5, 0.5);
      const startB = b.count;
      for (let i = 0; i < segs; i++) pushVert(b, ringB[i][0], ringB[i][1], ringB[i][2], tx, ty, tz, 0.5, 0.5);
      for (let i = 0; i < segs; i++) b.idx.push(cB, startB + i, startB + ((i + 1) % segs));
    }
  }

  function flush(THREE, parentGroup, resolveMat, shadowPolicy, ownedGeos, namePrefix = 'mesh') {
    const meshes = [];
    for (const [matKey, b] of batches.entries()) {
      if (b.idx.length === 0) continue;
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geom.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      geom.setIndex(b.idx);
      geom.computeBoundingSphere();
      geom.computeBoundingBox();
      ownedGeos.push(geom);

      const mat = resolveMat(matKey);
      const mesh = new THREE.Mesh(geom, mat);
      mesh.name = `${namePrefix}:${matKey}`;
      const sp = shadowPolicy ? shadowPolicy(matKey) : { cast: true, receive: true };
      mesh.castShadow = !!sp.cast;
      mesh.receiveShadow = !!sp.receive;
      parentGroup.add(mesh);
      meshes.push(mesh);
    }
    return meshes;
  }

  return { addQuad, addBox, addRotatedBox, addPolygonPrism, addBeveledPrism, addPipe, flush };
}

/* ============================================================================
 *  Safe Dark-Industrial Material Resolver (never disposes shared matLib slots)
 * ============================================================================ */

function createMaterialResolver(THREE, matLib) {
  const lib = matLib || {};
  const ownedMats = [];
  const floorCache = new Map();

  function own(mat) {
    ownedMats.push(mat);
    return mat;
  }

  function stdFallback(hex, roughness, metalness, extra = null) {
    const opts = { color: hex, roughness, metalness };
    if (extra) Object.assign(opts, extra);
    return own(new THREE.MeshStandardMaterial(opts));
  }

  const baseSlots = {
    wall:       lib.wall       || stdFallback(0x2c323c, 0.62, 0.46),
    wallTrim:   lib.wallTrim   || stdFallback(0x1c212a, 0.48, 0.72),
    hull:       lib.hull       || stdFallback(0x232934, 0.54, 0.68),
    hullDark:   lib.hullDark   || stdFallback(0x151921, 0.68, 0.56),
    metal:      lib.metal      || stdFallback(0x3a4352, 0.36, 0.82),
    metalLight: lib.metalLight || stdFallback(0x5c677a, 0.30, 0.86),
    brass:      lib.brass      || stdFallback(0xc29244, 0.36, 0.84),
    hazard:     lib.hazard     || stdFallback(0xc89535, 0.56, 0.28),
    deckPaint:  stdFallback(0xd99c50, 0.74, 0.14, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    grateDark:  stdFallback(0x0c0f14, 0.86, 0.25),
    floorSeam:  stdFallback(0x13171f, 0.76, 0.45, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    grateRail:  stdFallback(0x2f3744, 0.44, 0.78, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    // Dedicated owned animated emissive materials so update() pulses cleanly without mutating shared matLib
    sconceWarm: own(new THREE.MeshStandardMaterial({
      color: 0xffe4b8,
      emissive: new THREE.Color(0xf4b254),
      emissiveIntensity: 2.0,
      roughness: 0.25,
      metalness: 0.1,
    })),
    sconceCyan: own(new THREE.MeshStandardMaterial({
      color: 0xbef5ff,
      emissive: new THREE.Color(0x4ecedd),
      emissiveIntensity: 1.9,
      roughness: 0.25,
      metalness: 0.1,
    })),
    doorStrip: own(new THREE.MeshStandardMaterial({
      color: 0x8ef2ff,
      emissive: new THREE.Color(0x4ecedd),
      emissiveIntensity: 1.25,
      roughness: 0.3,
      metalness: 0.2,
    })),
    sealedAmber: own(new THREE.MeshStandardMaterial({
      color: 0xffd280,
      emissive: new THREE.Color(0xf2a438),
      emissiveIntensity: 1.75,
      roughness: 0.28,
      metalness: 0.15,
    })),
    sealedRed: own(new THREE.MeshStandardMaterial({
      color: 0xff8a80,
      emissive: new THREE.Color(0xff3830),
      emissiveIntensity: 2.2,
      roughness: 0.24,
      metalness: 0.15,
    })),
    navRed: own(new THREE.MeshStandardMaterial({
      color: 0xff857a,
      emissive: new THREE.Color(0xff382e),
      emissiveIntensity: 2.1,
      roughness: 0.2,
      metalness: 0.1,
    })),
    navCyan: own(new THREE.MeshStandardMaterial({
      color: 0x9cf7ff,
      emissive: new THREE.Color(0x36e6f5),
      emissiveIntensity: 2.1,
      roughness: 0.2,
      metalness: 0.1,
    })),
    navAmber: own(new THREE.MeshStandardMaterial({
      color: 0xffd78e,
      emissive: new THREE.Color(0xf5a638),
      emissiveIntensity: 2.0,
      roughness: 0.2,
      metalness: 0.1,
    })),
  };

  function resolveFloor(matId, baseHex) {
    const key = `${matId || 'plate'}::${baseHex || '#343842'}`;
    if (floorCache.has(key)) return floorCache.get(key);
    let mat = null;
    if (typeof lib.floorMatFor === 'function') {
      try { mat = lib.floorMatFor(matId, baseHex); } catch (_) { mat = null; }
    }
    if (!mat && lib.floor) mat = lib.floor;
    if (!mat) {
      const col = new THREE.Color(baseHex || '#343842');
      // Slightly enrich dark industrial tone for PBR readability under directional + sconce lights
      col.lerp(new THREE.Color(0x282e38), 0.22);
      mat = own(new THREE.MeshStandardMaterial({
        color: col,
        roughness: matId === 'tile' || matId === 'ceramic' ? 0.42 : matId === 'resin' ? 0.56 : 0.72,
        metalness: matId === 'tread' || matId === 'alloy' || matId === 'plate' ? 0.48 : 0.30,
      }));
    }
    floorCache.set(key, mat);
    return mat;
  }

  function resolve(matKey) {
    if (matKey.startsWith('floor::')) {
      const rest = matKey.slice(7);
      const sep = rest.indexOf('::');
      return resolveFloor(rest.slice(0, sep), rest.slice(sep + 2));
    }
    return baseSlots[matKey] || baseSlots.wall;
  }

  return { resolve, slots: baseSlots, ownedMats };
}

/* ============================================================================
 *  Geometry Analysis Helpers (tiles, chamfers, wall runs, doorways)
 * ============================================================================ */

function getTilePolygonXZ(tx, ty, chamferMap) {
  const kinds = chamferMap.get(`${tx},${ty}`);
  const c = CHAMFER;
  // Build corners starting from NW going CCW when viewed from +Y: NW -> SW -> SE -> NE
  const pts = [];
  const hasTL = kinds && kinds.has('tl');
  const hasBL = kinds && kinds.has('bl');
  const hasBR = kinds && kinds.has('br');
  const hasTR = kinds && kinds.has('tr');

  // NW corner (tx, ty)
  if (hasTL) {
    pts.push([tx + c, ty]);
    pts.push([tx, ty + c]);
  } else {
    pts.push([tx, ty]);
  }
  // SW corner (tx, ty + 1)
  if (hasBL) {
    pts.push([tx, ty + 1 - c]);
    pts.push([tx + c, ty + 1]);
  } else {
    pts.push([tx, ty + 1]);
  }
  // SE corner (tx + 1, ty + 1)
  if (hasBR) {
    pts.push([tx + 1 - c, ty + 1]);
    pts.push([tx + 1, ty + 1 - c]);
  } else {
    pts.push([tx + 1, ty + 1]);
  }
  // NE corner (tx + 1, ty)
  if (hasTR) {
    pts.push([tx + 1, ty + c]);
    pts.push([tx + 1 - c, ty]);
  } else {
    pts.push([tx + 1, ty]);
  }
  return pts;
}

function buildStationAnalysis(geo) {
  const COLS = geo.COLS || 0;
  const ROWS = geo.ROWS || 0;
  const zg = geo.zoneGrid || [];
  const idx = typeof geo.idx === 'function' ? geo.idx : (x, y) => y * COLS + x;
  const zoneAt = (x, y) => (x < 0 || y < 0 || x >= COLS || y >= ROWS) ? null : zg[idx(x, y)];
  const isVoid = (x, y) => zoneAt(x, y) == null;
  const isCor = (z) => (typeof geo.isCorridor === 'function' ? !!geo.isCorridor(z) : false);
  const kindOf = (z) => (typeof geo.kindOf === 'function' ? geo.kindOf(z) : null);
  const canStep = (x1, y1, x2, y2) => {
    if (typeof geo.canStep === 'function') return !!geo.canStep(x1, y1, x2, y2);
    const a = zoneAt(x1, y1), b = zoneAt(x2, y2);
    return a != null && a === b;
  };

  // Bounding box of occupied floor tiles
  let minTx = Infinity, maxTx = -Infinity, minTy = Infinity, maxTy = -Infinity;
  const occupiedTiles = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const z = zoneAt(x, y);
      if (z == null) continue;
      occupiedTiles.push({ x, y, z });
      if (x < minTx) minTx = x;
      if (x > maxTx) maxTx = x;
      if (y < minTy) minTy = y;
      if (y > maxTy) maxTy = y;
    }
  }
  const bounds = Number.isFinite(minTx)
    ? {
        minX: minTx,
        maxX: maxTx + 1,
        minZ: minTy,
        maxZ: maxTy + 1,
        width: maxTx - minTx + 1,
        depth: maxTy - minTy + 1,
        centerX: (minTx + maxTx + 1) * 0.5,
        centerZ: (minTy + maxTy + 1) * 0.5,
      }
    : { minX: 0, maxX: COLS || 10, minZ: 0, maxZ: ROWS || 10, width: COLS || 10, depth: ROWS || 10, centerX: (COLS || 10) * 0.5, centerZ: (ROWS || 10) * 0.5 };

  // Chamfer lookup
  const chamferMap = new Map();
  const chamfers = Array.isArray(geo.chamfers) ? geo.chamfers : [];
  for (const ch of chamfers) {
    if (!ch || ch.length < 3) continue;
    const [cx, cy, kind] = ch;
    if (zoneAt(cx, cy) == null) continue;
    const k = `${cx},${cy}`;
    if (!chamferMap.has(k)) chamferMap.set(k, new Set());
    chamferMap.get(k).add(kind);
  }
  const hasChamfer = (x, y, kind) => {
    const s = chamferMap.get(`${x},${y}`);
    return !!(s && s.has(kind));
  };

  // Prop-blocked tiles (used to keep floor grates and wall sconces clear of furniture)
  const blockedTiles = new Set();
  if (geo.blockedTiles && typeof geo.blockedTiles.forEach === 'function') {
    geo.blockedTiles.forEach(k => blockedTiles.add(k));
  }
  const propEdgeTiles = new Set();
  if (Array.isArray(geo.props)) {
    for (const p of geo.props) {
      const w = p.w || 1, h = p.h || 1;
      for (let yy = p.y; yy < p.y + h; yy++) {
        for (let xx = p.x; xx < p.x + w; xx++) {
          blockedTiles.add(`${xx},${yy}`);
          // Mark tiles holding tall/solid props so sconces prefer clear bulkhead bays
          if (p.block !== false) propEdgeTiles.add(`${xx},${yy}`);
        }
      }
    }
  }

  // Merge exterior straight wall runs along N, S, W, E boundaries
  const extRuns = { n: [], s: [], w: [], e: [] };
  // Horizontal exterior runs (North & South)
  for (let y = 0; y < ROWS; y++) {
    for (const side of ['n', 's']) {
      const dy = side === 'n' ? -1 : 1;
      let x = 0;
      while (x < COLS) {
        const z = zoneAt(x, y);
        if (z == null || !isVoid(x, y + dy)) { x++; continue; }
        let x2 = x;
        while (x2 + 1 < COLS && zoneAt(x2 + 1, y) != null && isVoid(x2 + 1, y + dy)) x2++;
        extRuns[side].push({ y, x1: x, x2, z });
        x = x2 + 1;
      }
    }
  }
  // Vertical exterior runs (West & East)
  for (let x = 0; x < COLS; x++) {
    for (const side of ['w', 'e']) {
      const dx = side === 'w' ? -1 : 1;
      let y = 0;
      while (y < ROWS) {
        const z = zoneAt(x, y);
        if (z == null || !isVoid(x + dx, y)) { y++; continue; }
        let y2 = y;
        while (y2 + 1 < ROWS && zoneAt(x, y2 + 1) != null && isVoid(x + dx, y2 + 1)) y2++;
        extRuns[side].push({ x, y1: y, y2, z });
        y = y2 + 1;
      }
    }
  }

  // Detect sealed airlock rooms ('closed' | 'jammed') from geo.props (plus optional geo.sealedZones)
  const sealedZones = new Map();
  if (geo.sealedZones && typeof geo.sealedZones === 'object') {
    for (const [zid, st] of Object.entries(geo.sealedZones)) {
      if (st === 'closed' || st === 'jammed') sealedZones.set(zid, st);
    }
  }
  if (Array.isArray(geo.props)) {
    for (const p of geo.props) {
      if (!p || p.t !== 'airlock') continue;
      if (p.door !== 'closed' && p.door !== 'jammed') continue;
      const zid = zoneAt(p.x, p.y);
      if (!zid) continue;
      // 'jammed' takes visual precedence over 'closed'
      if (sealedZones.get(zid) !== 'jammed') sealedZones.set(zid, p.door);
    }
  }
  const sealStateForPair = (zA, zB) => {
    const sA = sealedZones.get(zA), sB = sealedZones.get(zB);
    if (sA === 'jammed' || sB === 'jammed') return 'jammed';
    if (sA === 'closed' || sB === 'closed') return 'closed';
    return null;
  };

  // Interior solid partition runs (different zones, !canStep), sealed airlock doors, and open doorway runs
  const intWallRuns = [];    // { orient: 'h'|'v', line, a1, a2, zA, zB }
  const sealedDoorRuns = []; // { orient: 'h'|'v', line, a1, a2, zA, zB, state: 'closed'|'jammed', southAdjacent }
  const doorRuns = [];       // { orient: 'h'|'v', line, a1, a2, zA, zB, isArch, southAdjacent }

  // Horizontal seams between row (y - 1) and row y -> line z = y
  for (let y = 1; y < ROWS; y++) {
    const seamType = (x) => {
      const a = zoneAt(x, y - 1), b = zoneAt(x, y);
      if (a == null || b == null || a === b) return 0;
      return (canStep(x, y - 1, x, y) || canStep(x, y, x, y - 1)) ? 1 : 2;
    };
    const isWallLike = (x) => {
      const a = zoneAt(x, y - 1), b = zoneAt(x, y);
      if (a === b) return false;
      if (a == null || b == null) return true;
      return !(canStep(x, y - 1, x, y) || canStep(x, y, x, y - 1));
    };

    let x = 0;
    while (x < COLS) {
      const st = seamType(x);
      if (st === 0) { x++; continue; }
      let x2 = x;
      while (x2 + 1 < COLS && seamType(x2 + 1) === st) x2++;
      const zA = zoneAt(x, y - 1), zB = zoneAt(x, y);
      const flankLeftSouth = x > 0 && zoneAt(x - 1, y - 1) != null && isVoid(x - 1, y);
      const flankRightSouth = x2 + 1 < COLS && zoneAt(x2 + 1, y - 1) != null && isVoid(x2 + 1, y);
      if (st === 2) {
        const sealState = sealStateForPair(zA, zB);
        if (sealState) {
          sealedDoorRuns.push({
            orient: 'h', line: y, a1: x, a2: x2, zA, zB, state: sealState,
            southAdjacent: flankLeftSouth || flankRightSouth,
          });
        } else {
          intWallRuns.push({ orient: 'h', line: y, a1: x, a2: x2, zA, zB });
        }
      } else {
        const span = x2 - x + 1;
        let wLo = 0, wHi = 0;
        for (let c = x - 1; c >= 0 && isWallLike(c); c--) wLo++;
        for (let c = x2 + 1; c < COLS && isWallLike(c); c++) wHi++;
        const corTransition = isCor(zA) !== isCor(zB);
        const isArch = corTransition || (wLo > 0 && wHi > 0 && span <= Math.max(4, wLo + wHi - 1)) || span <= 3;
        doorRuns.push({
          orient: 'h', line: y, a1: x, a2: x2, zA, zB, isArch,
          southAdjacent: flankLeftSouth || flankRightSouth,
        });
      }
      x = x2 + 1;
    }
  }

  // Vertical seams between col (x - 1) and col x -> line x = x
  for (let x = 1; x < COLS; x++) {
    const seamType = (y) => {
      const a = zoneAt(x - 1, y), b = zoneAt(x, y);
      if (a == null || b == null || a === b) return 0;
      return (canStep(x - 1, y, x, y) || canStep(x, y, x - 1, y)) ? 1 : 2;
    };
    const isWallLike = (y) => {
      const a = zoneAt(x - 1, y), b = zoneAt(x, y);
      if (a === b) return false;
      if (a == null || b == null) return true;
      return !(canStep(x - 1, y, x, y) || canStep(x, y, x - 1, y));
    };

    let y = 0;
    while (y < ROWS) {
      const st = seamType(y);
      if (st === 0) { y++; continue; }
      let y2 = y;
      while (y2 + 1 < ROWS && seamType(y2 + 1) === st) y2++;
      const zA = zoneAt(x - 1, y), zB = zoneAt(x, y);
      if (st === 2) {
        const sealState = sealStateForPair(zA, zB);
        if (sealState) {
          sealedDoorRuns.push({
            orient: 'v', line: x, a1: y, a2: y2, zA, zB, state: sealState,
            southAdjacent: false,
          });
        } else {
          intWallRuns.push({ orient: 'v', line: x, a1: y, a2: y2, zA, zB });
        }
      } else {
        const span = y2 - y + 1;
        let wLo = 0, wHi = 0;
        for (let c = y - 1; c >= 0 && isWallLike(c); c--) wLo++;
        for (let c = y2 + 1; c < ROWS && isWallLike(c); c++) wHi++;
        const corTransition = isCor(zA) !== isCor(zB);
        const isArch = corTransition || (wLo > 0 && wHi > 0 && span <= Math.max(4, wLo + wHi - 1)) || span <= 3;
        doorRuns.push({
          orient: 'v', line: x, a1: y, a2: y2, zA, zB, isArch,
          southAdjacent: false,
        });
      }
      y = y2 + 1;
    }
  }

  return {
    COLS, ROWS, bounds, occupiedTiles, chamferMap, chamfers, hasChamfer,
    zoneAt, isVoid, isCor, kindOf, canStep, blockedTiles, propEdgeTiles,
    extRuns, intWallRuns, sealedDoorRuns, doorRuns,
  };
}

/* ============================================================================
 *  Detailed Wall, Chamfer, Hull, Floor, Sconce & Doorway Builders
 * ============================================================================ */

function isCoolZone(kind) {
  return kind === 'lab' || kind === 'bridge';
}

// Compute outer and inner endpoint X coordinates for a horizontal exterior wall run (north or south)
function computeHorizExtInterval(run, side, analysis, thick) {
  const { y, x1, x2 } = run;
  const dy = side === 'n' ? -1 : 1;
  const chStart = side === 'n' ? 'tl' : 'bl';
  const chEnd = side === 'n' ? 'tr' : 'br';
  const miter = thick * MITER_K;

  let inA = x1, outA = x1;
  if (analysis.hasChamfer(x1, y, chStart)) {
    inA = x1 + CHAMFER;
    outA = x1 + CHAMFER - miter;
  } else if (analysis.isVoid(x1 - 1, y) && analysis.isVoid(x1 - 1, y + dy)) {
    // Unchamfered convex 90-deg corner: N/S walls extend outward to own the corner square
    inA = x1;
    outA = x1 - thick;
  }

  let inB = x2 + 1, outB = x2 + 1;
  if (analysis.hasChamfer(x2, y, chEnd)) {
    inB = x2 + 1 - CHAMFER;
    outB = x2 + 1 - CHAMFER + miter;
  } else if (analysis.isVoid(x2 + 1, y) && analysis.isVoid(x2 + 1, y + dy)) {
    inB = x2 + 1;
    outB = x2 + 1 + thick;
  }

  return { inA, inB, outA, outB };
}

// Compute outer and inner endpoint Z coordinates for a vertical exterior wall run (west or east)
function computeVertExtInterval(run, side, analysis, thick) {
  const { x, y1, y2 } = run;
  const dx = side === 'w' ? -1 : 1;
  const chStart = side === 'w' ? 'tl' : 'tr';
  const chEnd = side === 'w' ? 'bl' : 'br';
  const miter = thick * MITER_K;

  let inA = y1, outA = y1;
  let concaveStart = false;
  if (analysis.hasChamfer(x, y1, chStart)) {
    inA = y1 + CHAMFER;
    outA = y1 + CHAMFER - miter;
  } else if (!analysis.isVoid(x + dx, y1 - 1)) {
    // Concave junction against a perpendicular north/south exterior wall: pull back flush so zero z-fighting
    inA = y1 + thick;
    outA = y1 + thick;
    concaveStart = true;
  }

  let inB = y2 + 1, outB = y2 + 1;
  let concaveEnd = false;
  if (analysis.hasChamfer(x, y2, chEnd)) {
    inB = y2 + 1 - CHAMFER;
    outB = y2 + 1 - CHAMFER + miter;
  } else if (!analysis.isVoid(x + dx, y2 + 1)) {
    inB = y2 + 1 - thick;
    outB = y2 + 1 - thick;
    concaveEnd = true;
  }

  return { inA, inB, outA, outB, concaveStart, concaveEnd };
}

// Build trapezoid polygon in XZ for a wall slice between offset d0 and d1 outward from the floor edge.
function horizSlicePoly(zEdge, dirZ, inA, inB, chStart, chEnd, convexStart, convexEnd, d0, d1, convexSpan = WALL_THICK) {
  const m0 = d0 * MITER_K, m1 = d1 * MITER_K;
  const a0 = chStart ? inA - m0 : (convexStart ? inA - convexSpan : inA);
  const a1 = chStart ? inA - m1 : (convexStart ? inA - convexSpan : inA);
  const b0 = chEnd ? inB + m0 : (convexEnd ? inB + convexSpan : inB);
  const b1 = chEnd ? inB + m1 : (convexEnd ? inB + convexSpan : inB);
  const z0 = zEdge + dirZ * d0;
  const z1 = zEdge + dirZ * d1;
  return [[a0, z0], [b0, z0], [b1, z1], [a1, z1]];
}

function vertSlicePoly(xEdge, dirX, inA, inB, chStart, chEnd, d0, d1, padStart = 0, padEnd = 0) {
  const m0 = d0 * MITER_K, m1 = d1 * MITER_K;
  const sA = inA + padStart;
  const sB = inB - padEnd;
  const a0 = chStart ? sA - m0 : sA;
  const a1 = chStart ? sA - m1 : sA;
  const b0 = chEnd ? sB + m0 : sB;
  const b1 = chEnd ? sB + m1 : sB;
  const x0 = xEdge + dirX * d0;
  const x1 = xEdge + dirX * d1;
  return [[x0, a0], [x0, b0], [x1, b1], [x1, a1]];
}

// Build chamfer corner trapezoidal slice from perpendicular distance d0 to d1 outward from inner 45-deg face.
function chamferSlicePoly(tx, ty, kind, d0, d1) {
  const c = CHAMFER;
  const m0 = d0 * MITER_K, m1 = d1 * MITER_K;
  if (kind === 'tl') {
    return [
      [tx + c - m0, ty - d0],
      [tx - d0,     ty + c - m0],
      [tx - d1,     ty + c - m1],
      [tx + c - m1, ty - d1],
    ];
  }
  if (kind === 'tr') {
    return [
      [tx + 1 + d0,     ty + c - m0],
      [tx + 1 - c + m0, ty - d0],
      [tx + 1 - c + m1, ty - d1],
      [tx + 1 + d1,     ty + c - m1],
    ];
  }
  if (kind === 'bl') {
    return [
      [tx - d0,     ty + 1 - c + m0],
      [tx + c - m0, ty + 1 + d0],
      [tx + c - m1, ty + 1 + d1],
      [tx - d1,     ty + 1 - c + m1],
    ];
  }
  // 'br'
  return [
    [tx + 1 - c + m0, ty + 1 + d0],
    [tx + 1 + d0,     ty + 1 - c + m0],
    [tx + 1 + d1,     ty + 1 - c + m1],
    [tx + 1 - c + m1, ty + 1 + d1],
  ];
}

// Choose well-spaced sconce positions along a wall run, nudging away from tall props when possible.
function pickSconcePositions(tileStart, tileEnd, isClearTile, maxSpacing = 5.5) {
  const span = tileEnd - tileStart + 1;
  if (span < 3) return [];
  const count = span >= 14 ? 3 : span >= 7 ? 2 : 1;
  const out = [];
  const margin = 1.6;
  const lo = tileStart + margin;
  const hi = tileEnd + 1 - margin;
  if (hi < lo) return [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    let ideal = lo + (hi - lo) * t;
    // Snap near a tile center (x + 0.5) and gently nudge +/-1 tile if a tall prop blocks that wall tile
    let bestT = Math.floor(ideal);
    if (!isClearTile(bestT)) {
      if (bestT + 1 <= tileEnd - 1 && isClearTile(bestT + 1)) bestT = bestT + 1;
      else if (bestT - 1 >= tileStart + 1 && isClearTile(bestT - 1)) bestT = bestT - 1;
    }
    const coord = bestT + 0.5;
    if (out.every(prev => Math.abs(prev - coord) >= Math.min(3.0, maxSpacing * 0.6))) {
      out.push(coord);
    }
  }
  return out;
}

// Emit a detailed 3D recessed industrial wall sconce housing + glowing diffuser bar.
function addWallSconce(batch, x, z, inNx, inNz, isCool) {
  // Position slightly protruding inward from the wall plane at y = 1.14
  const cy = 1.14;
  const yaw = Math.atan2(inNx, inNz); // Local +Z faces into the room
  const off = 0.028;
  const cx = x + inNx * off;
  const cz = z + inNz * off;

  // Dark armored back housing
  batch.addRotatedBox('hullDark', cx, cy, cz, 0.58, 0.22, 0.055, yaw);
  // Top & bottom beveled glare hoods
  batch.addRotatedBox('wallTrim', cx + inNx * 0.02, cy + 0.095, cz + inNz * 0.02, 0.62, 0.042, 0.095, yaw);
  batch.addRotatedBox('wallTrim', cx + inNx * 0.015, cy - 0.095, cz + inNz * 0.015, 0.60, 0.036, 0.08, yaw);
  // Side armored brackets + brass fasteners
  const tx = inNz, tz = -inNx; // tangent along wall
  batch.addRotatedBox('metal', cx + tx * 0.27 + inNx * 0.015, cy, cz + tz * 0.27 + inNz * 0.015, 0.055, 0.21, 0.08, yaw);
  batch.addRotatedBox('metal', cx - tx * 0.27 + inNx * 0.015, cy, cz - tz * 0.27 + inNz * 0.015, 0.055, 0.21, 0.08, yaw);
  batch.addRotatedBox('brass', cx + tx * 0.27 + inNx * 0.045, cy, cz + tz * 0.27 + inNz * 0.045, 0.028, 0.09, 0.028, yaw);
  batch.addRotatedBox('brass', cx - tx * 0.27 + inNx * 0.045, cy, cz - tz * 0.27 + inNz * 0.045, 0.028, 0.09, 0.028, yaw);
  // Glowing diffuser bar
  batch.addRotatedBox(isCool ? 'sconceCyan' : 'sconceWarm', cx + inNx * 0.025, cy, cz + inNz * 0.025, 0.44, 0.092, 0.045, yaw);
  // Thin dark louver rib across center of sconce for industrial texture
  batch.addRotatedBox('wallTrim', cx + inNx * 0.045, cy, cz + inNz * 0.045, 0.45, 0.016, 0.02, yaw);
}

// Emit sculpted architectural wall details along a straight exterior wall segment.
function buildStraightExteriorWall(opts) {
  const {
    orient, side, line, inA, inB, chStart, chEnd, convexStart, convexEnd,
    concaveStart, concaveEnd, alwaysBatch, highBatch, lowCapBatch, analysis, fixtures, zoneId,
  } = opts;
  const runLen = inB - inA;
  if (runLen < 0.05) return;

  const isHoriz = orient === 'h';
  const dir = (side === 'n' || side === 'w') ? -1 : 1; // Outward normal sign
  const inDir = -dir; // Inward room normal sign

  const slicePoly = (d0, d1, span = WALL_THICK, apronPad = 0) => isHoriz
    ? horizSlicePoly(line, dir, inA, inB, chStart, chEnd, convexStart, convexEnd, d0, d1, span)
    : vertSlicePoly(line, dir, inA, inB, chStart, chEnd, d0, d1, concaveStart ? apronPad : 0, concaveEnd ? apronPad : 0);

  /* ---- 1. LOWER COURSE (y = 0 .. H_LOW = 0.42) — always visible ---- */
  // Inner bulkhead slab (0 .. WALL_INNER_SPLIT) & outer hull armor slab (WALL_INNER_SPLIT .. WALL_THICK)
  alwaysBatch.addPolygonPrism('wall', slicePoly(0, WALL_INNER_SPLIT), 0, H_LOW, WALL_UV_SCALE, { bottom: false });
  alwaysBatch.addPolygonPrism('hull', slicePoly(WALL_INNER_SPLIT, WALL_THICK), 0, H_LOW, WALL_UV_SCALE, { bottom: false });

  // Interior baseboard plinth (0 .. 0.13) + muted brass reveal trim (0.13 .. 0.155)
  const trimInA = inA + (chStart ? 0.02 : 0.04);
  const trimInB = inB - (chEnd ? 0.02 : 0.04);
  const trimLen = trimInB - trimInA;
  const trimMid = (trimInA + trimInB) * 0.5;
  if (trimLen > 0.1) {
    if (isHoriz) {
      alwaysBatch.addBox('wallTrim', trimMid, 0.065, line + inDir * 0.014, trimLen, 0.13, 0.028);
      alwaysBatch.addBox('brass', trimMid, 0.142, line + inDir * 0.018, trimLen, 0.022, 0.022);
      // Lower horizontal conduit pipe inside room
      alwaysBatch.addPipe('metal', trimInA + 0.08, 0.27, line + inDir * 0.022, trimInB - 0.08, 0.27, line + inDir * 0.022, 0.018, 6);
    } else {
      alwaysBatch.addBox('wallTrim', line + inDir * 0.014, 0.065, trimMid, 0.028, 0.13, trimLen);
      alwaysBatch.addBox('brass', line + inDir * 0.018, 0.142, trimMid, 0.022, 0.022, trimLen);
      alwaysBatch.addPipe('metal', line + inDir * 0.022, 0.27, trimInA + 0.08, line + inDir * 0.022, 0.27, trimInB - 0.08, 0.018, 6);
    }
  }

  // Exterior hull apron band (y = -SLAB_DEPTH .. 0.0) & tapered lower belly (y = -SKIRT_DEPTH .. -SLAB_DEPTH)
  const apronSpan = WALL_THICK + 0.11;
  const apronPad = (!isHoriz && runLen > 0.35) ? 0.11 : 0;
  alwaysBatch.addPolygonPrism('hull', slicePoly(0, apronSpan, apronSpan, apronPad), -SLAB_DEPTH, 0.0, WALL_UV_SCALE);
  // Crisp metallic bumper trim ribs around deck slab exterior edge
  alwaysBatch.addPolygonPrism('wallTrim', slicePoly(WALL_THICK + 0.09, WALL_THICK + 0.14, WALL_THICK + 0.14, apronPad), -0.055, 0.015, WALL_UV_SCALE);
  alwaysBatch.addPolygonPrism('metal', slicePoly(WALL_THICK + 0.09, WALL_THICK + 0.13, WALL_THICK + 0.13, apronPad), -SLAB_DEPTH + 0.01, -SLAB_DEPTH + 0.055, WALL_UV_SCALE);

  // Tapered underside armor skirt
  const skirtTop = slicePoly(0, WALL_THICK + 0.09, WALL_THICK + 0.09, apronPad);
  const skirtBot = slicePoly(0, Math.max(0.14, WALL_THICK - 0.22), Math.max(0.14, WALL_THICK - 0.22), apronPad);
  alwaysBatch.addBeveledPrism('hullDark', skirtTop, skirtBot, -SKIRT_DEPTH, -SLAB_DEPTH, WALL_UV_SCALE, { top: false });

  // Recessed exterior docking lights and articulated armor, in the same
  // material batches as the airlocks. Keep the dark gaps at the corners.
  const segments = Math.floor(trimLen / 2);
  for (let i = 0; i < segments; i++) {
    const span = trimLen / segments;
    const mid = trimInA + (i + 0.5) * span;
    const panel = (batch, mat, offset, y, w, h, d) => {
      const edge = line + dir * offset;
      if (isHoriz) batch.addBox(mat, mid, y, edge, w, h, d);
      else batch.addBox(mat, edge, y, mid, d, h, w);
    };
    const end = i === 0 || i === segments - 1;
    panel(alwaysBatch, 'metalLight', WALL_THICK + 0.05, 0.19, span - 0.21, 0.35, 0.12);
    panel(alwaysBatch, 'hullDark', WALL_THICK + 0.12, 0.19, span - 0.35, 0.20, 0.07);
    panel(alwaysBatch, end ? 'sealedAmber' : 'doorStrip', WALL_THICK + 0.16, 0.20, span * (end ? 0.52 : 0.29), 0.066, 0.02);
    panel(alwaysBatch, 'metalLight', WALL_THICK - 0.02, -0.39, span - 0.28, 0.32, 0.10);
    panel(highBatch, 'metalLight', -0.025, 1.31, span - 0.28, 0.13, 0.08);
    panel(highBatch, 'sconceCyan', -0.072, 1.32, span * 0.62, 0.044, 0.025);
    panel(highBatch, 'metalLight', WALL_THICK * 0.5, H_TALL + 0.03, span - 0.34, 0.045, 0.30);
    panel(highBatch, 'hullDark', WALL_THICK * 0.5, H_TALL + 0.054, span - 0.44, 0.012, 0.16);
    panel(lowCapBatch, 'metalLight', WALL_THICK * 0.5, H_LOW + 0.052, span - 0.62, 0.022, 0.26);
  }

  // Exterior lower buttresses + exterior coolant pipes every 2 tiles
  const startRib = Math.ceil(inA + 0.45);
  const endRib = Math.floor(inB - 0.45);
  const outFace = line + dir * WALL_THICK;
  if (trimLen > 0.4) {
    // Under-deck horizontal coolant pipe along the hull skirt
    const pipeOut = line + dir * (WALL_THICK + 0.06);
    if (isHoriz) {
      alwaysBatch.addPipe('metal', trimInA, -0.37, pipeOut, trimInB, -0.37, pipeOut, 0.028, 6);
      alwaysBatch.addPipe('hull', trimInA, -0.47, line + dir * (WALL_THICK - 0.02), trimInB, -0.47, line + dir * (WALL_THICK - 0.02), 0.024, 6);
    } else {
      alwaysBatch.addPipe('metal', pipeOut, -0.37, trimInA, pipeOut, -0.37, trimInB, 0.028, 6);
      alwaysBatch.addPipe('hull', line + dir * (WALL_THICK - 0.02), -0.47, trimInA, line + dir * (WALL_THICK - 0.02), -0.47, trimInB, 0.024, 6);
    }
  }

  for (let p = startRib; p <= endRib; p += 2) {
    // Exterior hull gusset buttress descending from wall base down to skirt bottom
    if (isHoriz) {
      alwaysBatch.addBox('wallTrim', p, 0.18, outFace + dir * 0.05, 0.18, 0.46, 0.11);
      alwaysBatch.addBox('wallTrim', p, -0.22, outFace + dir * 0.075, 0.20, 0.44, 0.15);
      alwaysBatch.addBox('metal', p, -0.47, outFace + dir * 0.02, 0.16, 0.24, 0.12);
      // Brass pipe collar clamp on the hull coolant line
      alwaysBatch.addBox('brass', p, -0.37, line + dir * (WALL_THICK + 0.065), 0.07, 0.08, 0.08);
    } else {
      alwaysBatch.addBox('wallTrim', outFace + dir * 0.05, 0.18, p, 0.11, 0.46, 0.18);
      alwaysBatch.addBox('wallTrim', outFace + dir * 0.075, -0.22, p, 0.15, 0.44, 0.20);
      alwaysBatch.addBox('metal', outFace + dir * 0.02, -0.47, p, 0.12, 0.24, 0.16);
      alwaysBatch.addBox('brass', line + dir * (WALL_THICK + 0.065), -0.37, p, 0.08, 0.08, 0.07);
    }
  }

  /* ---- 2. LOW CUTAWAY CAP (y = H_LOW .. H_LOW + 0.045) — visible when wall is LOW ---- */
  lowCapBatch.addPolygonPrism('wallTrim', slicePoly(-0.02, WALL_THICK + 0.02), H_LOW, H_LOW + 0.036, WALL_UV_SCALE);
  lowCapBatch.addPolygonPrism('hullDark', slicePoly(0.08, WALL_THICK - 0.08), H_LOW + 0.036, H_LOW + 0.046, WALL_UV_SCALE, { bottom: false });
  // Sculpted brass / worn hazard cutaway cross-section tabs spaced along the low wall top
  for (let p = Math.ceil(inA + 0.2); p <= Math.floor(inB - 0.2); p += 2) {
    const midOff = line + dir * (WALL_THICK * 0.5);
    const matTab = (p % 4 === 0) ? 'hazard' : 'brass';
    if (isHoriz) {
      lowCapBatch.addBox(matTab, p, H_LOW + 0.044, midOff, 0.46, 0.018, 0.14);
      lowCapBatch.addBox('metalLight', p, H_LOW + 0.040, line + dir * 0.03, 0.56, 0.014, 0.04);
    } else {
      lowCapBatch.addBox(matTab, midOff, H_LOW + 0.044, p, 0.14, 0.018, 0.46);
      lowCapBatch.addBox('metalLight', line + dir * 0.03, H_LOW + 0.040, p, 0.04, 0.014, 0.56);
    }
  }

  /* ---- 3. UPPER TALL BULKHEAD (y = H_LOW .. H_TALL = 1.65) — visible when wall is TALL ---- */
  highBatch.addPolygonPrism('wall', slicePoly(0, WALL_INNER_SPLIT), H_LOW, H_TALL - 0.11, WALL_UV_SCALE, { bottom: false, top: false });
  highBatch.addPolygonPrism('hull', slicePoly(WALL_INNER_SPLIT, WALL_THICK), H_LOW, H_TALL - 0.11, WALL_UV_SCALE, { bottom: false, top: false });

  // Mid-wall horizontal utility service belt (y = 0.42 .. 0.52) with twin steel pipes
  if (trimLen > 0.15) {
    if (isHoriz) {
      highBatch.addBox('hullDark', trimMid, 0.47, line + inDir * 0.012, trimLen, 0.10, 0.024);
      highBatch.addPipe('metal', trimInA + 0.04, 0.45, line + inDir * 0.030, trimInB - 0.04, 0.45, line + inDir * 0.030, 0.016, 6);
      highBatch.addPipe('metal', trimInA + 0.04, 0.495, line + inDir * 0.030, trimInB - 0.04, 0.495, line + inDir * 0.030, 0.015, 6);
      // Upper conduit rail beneath crown
      highBatch.addPipe('metal', trimInA + 0.04, 1.40, line + inDir * 0.028, trimInB - 0.04, 1.40, line + inDir * 0.028, 0.020, 6);
      // Exterior service pipes
      highBatch.addPipe('metal', trimInA, 0.86, outFace + dir * 0.045, trimInB, 0.86, outFace + dir * 0.045, 0.024, 6);
      highBatch.addPipe('metal', trimInA, 1.24, outFace + dir * 0.045, trimInB, 1.24, outFace + dir * 0.045, 0.022, 6);
    } else {
      highBatch.addBox('hullDark', line + inDir * 0.012, 0.47, trimMid, 0.024, 0.10, trimLen);
      highBatch.addPipe('metal', line + inDir * 0.030, 0.45, trimInA + 0.04, line + inDir * 0.030, 0.45, trimInB - 0.04, 0.016, 6);
      highBatch.addPipe('metal', line + inDir * 0.030, 0.495, trimInA + 0.04, line + inDir * 0.030, 0.495, trimInB - 0.04, 0.015, 6);
      highBatch.addPipe('metal', line + inDir * 0.028, 1.40, trimInA + 0.04, line + inDir * 0.028, 1.40, trimInB - 0.04, 0.020, 6);
      highBatch.addPipe('metal', outFace + dir * 0.045, 0.86, trimInA, outFace + dir * 0.045, 0.86, trimInB, 0.024, 6);
      highBatch.addPipe('metal', outFace + dir * 0.045, 1.24, trimInA, outFace + dir * 0.045, 1.24, trimInB, 0.022, 6);
    }
  }

  // Heavy vertical rib stanchions (interior + exterior armor buttresses) + alternating louver panels
  for (let p = startRib; p <= endRib; p += 2) {
    if (isHoriz) {
      // Interior vertical bulkhead stanchion
      highBatch.addBox('wallTrim', p, 0.96, line + inDir * 0.034, 0.14, 1.08, 0.068);
      highBatch.addBox('metal', p, 0.96, line + inDir * 0.064, 0.06, 0.96, 0.022);
      highBatch.addBox('brass', p, 0.47, line + inDir * 0.055, 0.08, 0.09, 0.035);
      // Exterior vertical armor rib buttress
      highBatch.addBox('wallTrim', p, 0.96, outFace + dir * 0.048, 0.18, 1.08, 0.105);
      highBatch.addBox('metal', p, 1.24, outFace + dir * 0.088, 0.10, 0.36, 0.045);
      // Top crown bolt clamp plate
      highBatch.addBox('wallTrim', p, H_TALL + 0.022, line + dir * (WALL_THICK * 0.5), 0.24, 0.032, WALL_THICK + 0.04);
      highBatch.addBox('brass', p, H_TALL + 0.040, line + dir * (WALL_THICK * 0.5), 0.09, 0.016, 0.14);
    } else {
      highBatch.addBox('wallTrim', line + inDir * 0.034, 0.96, p, 0.068, 1.08, 0.14);
      highBatch.addBox('metal', line + inDir * 0.064, 0.96, p, 0.022, 0.96, 0.06);
      highBatch.addBox('brass', line + inDir * 0.055, 0.47, p, 0.035, 0.09, 0.08);
      highBatch.addBox('wallTrim', outFace + dir * 0.048, 0.96, p, 0.105, 1.08, 0.18);
      highBatch.addBox('metal', outFace + dir * 0.088, 1.24, p, 0.045, 0.36, 0.10);
      highBatch.addBox('wallTrim', line + dir * (WALL_THICK * 0.5), H_TALL + 0.022, p, WALL_THICK + 0.04, 0.032, 0.24);
      highBatch.addBox('brass', line + dir * (WALL_THICK * 0.5), H_TALL + 0.040, p, 0.14, 0.016, 0.09);
    }

    // Recessed mechanical louver vents in alternating interior bays between stanchions
    const bayMid = p + 1.0;
    if (bayMid + 0.55 < inB && (Math.round(p) % 4 === 0)) {
      if (isHoriz) {
        highBatch.addBox('grateDark', bayMid, 0.80, line + inDir * 0.01, 0.72, 0.30, 0.022);
        for (let s = -2; s <= 2; s++) {
          highBatch.addBox('metal', bayMid, 0.80 + s * 0.052, line + inDir * 0.024, 0.66, 0.018, 0.022);
        }
      } else {
        highBatch.addBox('grateDark', line + inDir * 0.01, 0.80, bayMid, 0.022, 0.30, 0.72);
        for (let s = -2; s <= 2; s++) {
          highBatch.addBox('metal', line + inDir * 0.024, 0.80 + s * 0.052, bayMid, 0.022, 0.018, 0.66);
        }
      }
    }
  }

  // Layered stepped dark-metallic architectural crown cap (prominent from 3/4 overhead camera!)
  highBatch.addPolygonPrism('wallTrim', slicePoly(-0.03, WALL_THICK + 0.03), H_TALL - 0.11, H_TALL - 0.03, WALL_UV_SCALE);
  highBatch.addPolygonPrism('metal', slicePoly(0.02, WALL_THICK - 0.02), H_TALL - 0.03, H_TALL + 0.015, WALL_UV_SCALE, { bottom: false });
  highBatch.addPolygonPrism('hullDark', slicePoly(0.11, WALL_THICK - 0.11), H_TALL + 0.015, H_TALL + 0.028, WALL_UV_SCALE, { bottom: false });

  /* ---- 4. PRACTICAL WALL SCONCES + ROOM FIXTURE LIGHT ANCHORS ---- */
  const tileLo = Math.ceil(inA);
  const tileHi = Math.floor(inB) - 1;
  const isClear = (t) => isHoriz
    ? !analysis.propEdgeTiles.has(`${t},${side === 'n' ? line : line - 1}`)
    : !analysis.propEdgeTiles.has(`${side === 'w' ? line : line - 1},${t}`);

  const sconceCoords = pickSconcePositions(tileLo, tileHi, isClear);
  const roomKind = analysis.kindOf(zoneId);
  const cool = isCoolZone(roomKind);
  const cor = analysis.isCor(zoneId);

  for (const coord of sconceCoords) {
    const sx = isHoriz ? coord : line;
    const sz = isHoriz ? line : coord;
    const inNx = isHoriz ? 0 : inDir;
    const inNz = isHoriz ? inDir : 0;
    addWallSconce(highBatch, sx, sz, inNx, inNz, cool);

    // South wall is hidden in default 'smart' cutaway mode, so only register practical lights on N/W/E walls
    if (side !== 's') {
      fixtures.push({
        x: sx + inNx * 0.58,
        y: 1.18,
        z: sz + inNz * 0.58,
        color: cool ? 0x52d8eb : (cor ? 0xe8a64c : 0xf4b258),
        intensity: cor ? 2.25 : (cool ? 4.4 : 5.6),
        distance: cor ? 5.8 : 7.8,
        zone: zoneId,
      });
    }
  }
}

// Emit sculpted 45-degree chamfer corner wall + hull apron + exterior nav light pod.
function buildChamferCorner(tx, ty, kind, opts) {
  const { alwaysBatch, highBatch, lowCapBatch, navLightSpecs } = opts;

  const poly = (d0, d1) => chamferSlicePoly(tx, ty, kind, d0, d1);

  // Lower wall course (0 .. H_LOW)
  alwaysBatch.addPolygonPrism('wall', poly(0, WALL_INNER_SPLIT), 0, H_LOW, WALL_UV_SCALE, { bottom: false });
  alwaysBatch.addPolygonPrism('hull', poly(WALL_INNER_SPLIT, WALL_THICK), 0, H_LOW, WALL_UV_SCALE, { bottom: false });

  // Hull apron & tapered belly matching straight walls seamlessly
  alwaysBatch.addPolygonPrism('hull', poly(0, WALL_THICK + 0.11), -SLAB_DEPTH, 0.0, WALL_UV_SCALE);
  alwaysBatch.addPolygonPrism('wallTrim', poly(WALL_THICK + 0.09, WALL_THICK + 0.14), -0.055, 0.015, WALL_UV_SCALE);
  alwaysBatch.addPolygonPrism('metal', poly(WALL_THICK + 0.09, WALL_THICK + 0.13), -SLAB_DEPTH + 0.01, -SLAB_DEPTH + 0.055, WALL_UV_SCALE);
  alwaysBatch.addBeveledPrism('hullDark', poly(0, WALL_THICK + 0.09), poly(0, Math.max(0.14, WALL_THICK - 0.22)), -SKIRT_DEPTH, -SLAB_DEPTH, WALL_UV_SCALE, { top: false });

  // Low cutaway cap (matches straight cutaway dark channel + restrained brass corner accent)
  lowCapBatch.addPolygonPrism('wallTrim', poly(-0.02, WALL_THICK + 0.02), H_LOW, H_LOW + 0.036, WALL_UV_SCALE);
  lowCapBatch.addPolygonPrism('hullDark', poly(0.08, WALL_THICK - 0.08), H_LOW + 0.036, H_LOW + 0.046, WALL_UV_SCALE, { bottom: false });
  lowCapBatch.addPolygonPrism('brass', poly(0.17, WALL_THICK - 0.17), H_LOW + 0.044, H_LOW + 0.052, WALL_UV_SCALE, { bottom: false });

  // Upper tall corner bulkhead + layered mitered crown
  highBatch.addPolygonPrism('wall', poly(0, WALL_INNER_SPLIT), H_LOW, H_TALL - 0.11, WALL_UV_SCALE, { bottom: false, top: false });
  highBatch.addPolygonPrism('hull', poly(WALL_INNER_SPLIT, WALL_THICK), H_LOW, H_TALL - 0.11, WALL_UV_SCALE, { bottom: false, top: false });
  highBatch.addPolygonPrism('wallTrim', poly(-0.03, WALL_THICK + 0.03), H_TALL - 0.11, H_TALL - 0.03, WALL_UV_SCALE);
  highBatch.addPolygonPrism('metal', poly(0.02, WALL_THICK - 0.02), H_TALL - 0.03, H_TALL + 0.015, WALL_UV_SCALE, { bottom: false });
  highBatch.addPolygonPrism('hullDark', poly(0.11, WALL_THICK - 0.11), H_TALL + 0.015, H_TALL + 0.028, WALL_UV_SCALE, { bottom: false });

  // Center of outer 45-deg face for corner armor rib + exterior running nav light pod
  const outPoly = poly(WALL_THICK, WALL_THICK + 0.01);
  const midX = (outPoly[0][0] + outPoly[1][0]) * 0.5;
  const midZ = (outPoly[0][1] + outPoly[1][1]) * 0.5;
  const outNx = (kind === 'tl' || kind === 'bl') ? -Math.SQRT1_2 : Math.SQRT1_2;
  const outNz = (kind === 'tl' || kind === 'tr') ? -Math.SQRT1_2 : Math.SQRT1_2;
  const yaw = Math.atan2(outNx, outNz);

  // Diagonal exterior corner armor bumper rib (lower + upper)
  alwaysBatch.addRotatedBox('wallTrim', midX + outNx * 0.05, 0.16, midZ + outNz * 0.05, 0.24, 0.44, 0.11, yaw);
  alwaysBatch.addRotatedBox('wallTrim', midX + outNx * 0.07, -0.22, midZ + outNz * 0.07, 0.26, 0.42, 0.14, yaw);
  highBatch.addRotatedBox('wallTrim', midX + outNx * 0.05, 1.00, midZ + outNz * 0.05, 0.24, 1.06, 0.11, yaw);
  highBatch.addRotatedBox('brass', midX + outNx * 0.095, 1.38, midZ + outNz * 0.095, 0.12, 0.16, 0.035, yaw);

  // Interior corner angled baseboard & brass accent strip
  const inPoly = poly(0, 0.01);
  const inMidX = (inPoly[0][0] + inPoly[1][0]) * 0.5;
  const inMidZ = (inPoly[0][1] + inPoly[1][1]) * 0.5;
  const inLen = Math.hypot(inPoly[1][0] - inPoly[0][0], inPoly[1][1] - inPoly[0][1]);
  alwaysBatch.addRotatedBox('wallTrim', inMidX - outNx * 0.015, 0.065, inMidZ - outNz * 0.015, inLen * 0.94, 0.13, 0.028, yaw);
  alwaysBatch.addRotatedBox('brass', inMidX - outNx * 0.018, 0.142, inMidZ - outNz * 0.018, inLen * 0.94, 0.022, 0.022, yaw);

  // Exterior running navigation light pod mounted at y = 0.20 (stays visible in all cutaway modes!)
  const podX = midX + outNx * 0.12;
  const podZ = midZ + outNz * 0.12;
  alwaysBatch.addRotatedBox('metal', podX, 0.20, podZ, 0.18, 0.11, 0.14, yaw);
  alwaysBatch.addRotatedBox('brass', podX + outNx * 0.03, 0.20, podZ + outNz * 0.03, 0.11, 0.08, 0.09, yaw);

  const navKind = (kind === 'tl' || kind === 'bl') ? 'red' : (kind === 'tr' || kind === 'br') ? 'cyan' : 'amber';
  navLightSpecs.push({
    x: podX + outNx * 0.085,
    y: 0.20,
    z: podZ + outNz * 0.085,
    yaw,
    navKind,
    phase: (tx * 0.7 + ty * 1.1) % (Math.PI * 2),
  });
}

// Build sculpted cutaway transition trim where a tall west/east side wall meets a low south corner in 'smart' mode.
function buildSmartStepDownShoulder(xEdge, dirX, zSouthEnd, chEnd, batch) {
  if (chEnd) {
    // Follow the exact 22.5-degree chamfer miter plane cleanly with dark steel & brass cross-section trim
    const xIn = xEdge, xOut = xEdge + dirX * WALL_THICK;
    const zIn = zSouthEnd, zOut = zSouthEnd + WALL_THICK * MITER_K;
    const strip = (dz0, dz1) => [
      [xIn,  zIn + dz0],
      [xOut, zOut + dz0],
      [xOut, zOut + dz1],
      [xIn,  zIn + dz1],
    ];
    batch.addPolygonPrism('wallTrim', strip(-0.04, 0.015), H_LOW + 0.01, H_TALL + 0.015, WALL_UV_SCALE);
    batch.addPolygonPrism('brass', strip(-0.01, 0.025), H_LOW + 0.03, H_LOW + 0.085, WALL_UV_SCALE);
    batch.addPolygonPrism('metalLight', strip(-0.03, 0.02), H_TALL - 0.02, H_TALL + 0.025, WALL_UV_SCALE);
  } else {
    const cx = xEdge + dirX * (WALL_THICK * 0.5);
    batch.addBox('wallTrim', cx, 1.03, zSouthEnd - 0.02, WALL_THICK + 0.04, 1.24, 0.06);
    batch.addBox('brass', cx, 0.46, zSouthEnd + 0.01, WALL_THICK * 0.65, 0.045, 0.05);
    batch.addBox('metalLight', cx, 1.64, zSouthEnd - 0.02, WALL_THICK + 0.02, 0.04, 0.07);
  }
}

// Build an interior solid partition wall (between two rooms where !canStep).
function buildInteriorPartitionWall(run, alwaysBatch, highBatch, lowCapBatch) {
  const isHoriz = run.orient === 'h';
  const len = run.a2 - run.a1 + 1;
  const mid = (run.a1 + run.a2 + 1) * 0.5;
  const t = INT_WALL_THICK;

  if (isHoriz) {
    alwaysBatch.addBox('wall', mid, H_LOW * 0.5, run.line, len, H_LOW, t);
    alwaysBatch.addBox('wallTrim', mid, 0.06, run.line, len, 0.12, t + 0.03);
    alwaysBatch.addBox('brass', mid, 0.135, run.line, len, 0.02, t + 0.035);

    lowCapBatch.addBox('wallTrim', mid, H_LOW + 0.02, run.line, len, 0.04, t + 0.04);
    lowCapBatch.addBox('brass', mid, H_LOW + 0.044, run.line, len * 0.85, 0.015, t * 0.45);

    highBatch.addBox('wall', mid, (H_LOW + H_TALL - 0.10) * 0.5, run.line, len, H_TALL - 0.10 - H_LOW, t);
    highBatch.addBox('wallTrim', mid, H_TALL - 0.06, run.line, len, 0.09, t + 0.05);
    highBatch.addBox('metal', mid, H_TALL, run.line, len, 0.04, t + 0.02);
    for (let p = run.a1 + 1; p <= run.a2; p += 2) {
      highBatch.addBox('wallTrim', p, 0.96, run.line, 0.12, 1.06, t + 0.07);
    }
  } else {
    alwaysBatch.addBox('wall', run.line, H_LOW * 0.5, mid, t, H_LOW, len);
    alwaysBatch.addBox('wallTrim', run.line, 0.06, mid, t + 0.03, 0.12, len);
    alwaysBatch.addBox('brass', run.line, 0.135, mid, t + 0.035, 0.02, len);

    lowCapBatch.addBox('wallTrim', run.line, H_LOW + 0.02, mid, t + 0.04, 0.04, len);
    lowCapBatch.addBox('brass', run.line, H_LOW + 0.044, mid, t * 0.45, 0.015, len * 0.85);

    highBatch.addBox('wall', run.line, (H_LOW + H_TALL - 0.10) * 0.5, mid, t, H_TALL - 0.10 - H_LOW, len);
    highBatch.addBox('wallTrim', run.line, H_TALL - 0.06, mid, t + 0.05, 0.09, len);
    highBatch.addBox('metal', run.line, H_TALL, mid, t + 0.02, 0.04, len);
    for (let p = run.a1 + 1; p <= run.a2; p += 2) {
      highBatch.addBox('wallTrim', run.line, 0.96, p, t + 0.07, 1.06, 0.12);
    }
  }
}

// Build crisp open doorway frame: armored threshold sill, glowing guide strip, jambs, and overhead lintel archway.
function buildDoorwayFrame(door, alwaysBatch, lintelBatch) {
  const isHoriz = door.orient === 'h';
  const span = door.a2 - door.a1 + 1;
  const mid = (door.a1 + door.a2 + 1) * 0.5;
  const sillDepth = 0.34;

  // Threshold sill plate & subtle illuminated guide strip (always visible at floor level)
  if (isHoriz) {
    alwaysBatch.addBox('wallTrim', mid, 0.005, door.line, span, 0.010, sillDepth);
    alwaysBatch.addBox('metal', mid, 0.009, door.line, Math.max(0.2, span - 0.24), 0.008, 0.18);
    alwaysBatch.addBox('doorStrip', mid, 0.013, door.line, Math.max(0.2, span - 0.32), 0.006, 0.045);
    alwaysBatch.addBox('hazard', mid, 0.008, door.line - sillDepth * 0.38, Math.max(0.2, span - 0.22), 0.006, 0.055);
    alwaysBatch.addBox('hazard', mid, 0.008, door.line + sillDepth * 0.38, Math.max(0.2, span - 0.22), 0.006, 0.055);
  } else {
    alwaysBatch.addBox('wallTrim', door.line, 0.005, mid, sillDepth, 0.010, span);
    alwaysBatch.addBox('metal', door.line, 0.009, mid, 0.18, 0.008, Math.max(0.2, span - 0.24));
    alwaysBatch.addBox('doorStrip', door.line, 0.013, mid, 0.045, 0.006, Math.max(0.2, span - 0.32));
    alwaysBatch.addBox('hazard', door.line - sillDepth * 0.38, 0.008, mid, 0.055, 0.006, Math.max(0.2, span - 0.22));
    alwaysBatch.addBox('hazard', door.line + sillDepth * 0.38, 0.008, mid, 0.055, 0.006, Math.max(0.2, span - 0.22));
  }

  if (!door.isArch) return;

  const jambW = 0.15;
  const jambD = 0.30;
  const jA = door.a1 + jambW * 0.5;
  const jB = door.a2 + 1 - jambW * 0.5;
  const lintelBot = 1.36; // Clean headroom above 1.05u Cadet
  const lintelH = H_TALL - lintelBot;

  // Lower jamb stubs (0 .. H_LOW) — always visible
  for (const jp of [jA, jB]) {
    if (isHoriz) {
      alwaysBatch.addBox('wallTrim', jp, H_LOW * 0.5, door.line, jambW, H_LOW, jambD);
      alwaysBatch.addBox('brass', jp, 0.14, door.line, jambW + 0.02, 0.03, jambD + 0.02);
    } else {
      alwaysBatch.addBox('wallTrim', door.line, H_LOW * 0.5, jp, jambD, H_LOW, jambW);
      alwaysBatch.addBox('brass', door.line, 0.14, jp, jambD + 0.02, 0.03, jambW + 0.02);
    }
  }

  // Upper jambs + heavy overhead armored bulkhead lintel archway (toggled by cutaway mode)
  for (const jp of [jA, jB]) {
    if (isHoriz) {
      lintelBatch.addBox('wallTrim', jp, (H_LOW + H_TALL) * 0.5, door.line, jambW, H_TALL - H_LOW, jambD);
      lintelBatch.addBox('metal', jp, 0.92, door.line, jambW + 0.025, 0.32, jambD - 0.06);
      lintelBatch.addBox('sconceCyan', jp, 1.06, door.line, jambW + 0.03, 0.04, 0.06);
    } else {
      lintelBatch.addBox('wallTrim', door.line, (H_LOW + H_TALL) * 0.5, jp, jambD, H_TALL - H_LOW, jambW);
      lintelBatch.addBox('metal', door.line, 0.92, jp, jambD - 0.06, 0.32, jambW + 0.025);
      lintelBatch.addBox('sconceCyan', door.line, 1.06, jp, 0.06, 0.04, jambW + 0.03);
    }
  }

  // Overhead lintel header beam + chamfered crown + recessed underside cyan status bar
  if (isHoriz) {
    lintelBatch.addBox('wallTrim', mid, lintelBot + lintelH * 0.5, door.line, span + 0.06, lintelH, jambD + 0.06);
    lintelBatch.addBox('metal', mid, H_TALL + 0.005, door.line, span + 0.02, 0.045, jambD + 0.02);
    lintelBatch.addBox('brass', mid, lintelBot + 0.055, door.line, span - 0.24, 0.025, jambD + 0.08);
    lintelBatch.addBox('doorStrip', mid, lintelBot - 0.01, door.line, Math.max(0.3, span - 0.38), 0.022, 0.075);
  } else {
    lintelBatch.addBox('wallTrim', door.line, lintelBot + lintelH * 0.5, mid, jambD + 0.06, lintelH, span + 0.06);
    lintelBatch.addBox('metal', door.line, H_TALL + 0.005, mid, jambD + 0.02, 0.045, span + 0.02);
    lintelBatch.addBox('brass', door.line, lintelBot + 0.055, mid, jambD + 0.08, 0.025, span - 0.24);
    lintelBatch.addBox('doorStrip', door.line, lintelBot - 0.01, mid, 0.075, 0.022, Math.max(0.3, span - 0.38));
  }
}

// Build a sealed/jammed armored bulkhead blast door with amber ('closed') or pulsing red ('jammed') hazard bars.
function buildSealedAirlockDoor(door, alwaysBatch, highBatch, lowCapBatch) {
  const isHoriz = door.orient === 'h';
  const span = door.a2 - door.a1 + 1;
  const mid = (door.a1 + door.a2 + 1) * 0.5;
  const statusMat = door.state === 'jammed' ? 'sealedRed' : 'sealedAmber';
  const jambW = 0.16;
  const jambD = 0.32;
  const leafD = 0.16;
  const innerSpan = Math.max(0.24, span - jambW * 2);
  const jA = door.a1 + jambW * 0.5;
  const jB = door.a2 + 1 - jambW * 0.5;
  const lintelBot = 1.36;
  const lintelH = H_TALL - lintelBot;

  // Floor hazard threshold + glowing amber/red lock bar (always visible)
  if (isHoriz) {
    alwaysBatch.addBox('wallTrim', mid, 0.006, door.line, span, 0.012, 0.36);
    alwaysBatch.addBox('hazard', mid, 0.011, door.line - 0.14, innerSpan, 0.008, 0.07);
    alwaysBatch.addBox('hazard', mid, 0.011, door.line + 0.14, innerSpan, 0.008, 0.07);
    alwaysBatch.addBox(statusMat, mid, 0.015, door.line - 0.11, Math.max(0.2, innerSpan - 0.12), 0.008, 0.032);
    alwaysBatch.addBox(statusMat, mid, 0.015, door.line + 0.11, Math.max(0.2, innerSpan - 0.12), 0.008, 0.032);
    // Lower sealed blast shutter (0 .. H_LOW)
    alwaysBatch.addBox('hull', mid, H_LOW * 0.5, door.line, innerSpan, H_LOW, leafD);
    alwaysBatch.addBox('wallTrim', mid, 0.22, door.line, innerSpan, 0.07, leafD + 0.04);
    alwaysBatch.addBox(statusMat, mid, 0.32, door.line, Math.max(0.2, innerSpan - 0.16), 0.042, leafD + 0.055);
    // Low cutaway cap
    lowCapBatch.addBox('wallTrim', mid, H_LOW + 0.022, door.line, span, 0.044, jambD + 0.02);
    lowCapBatch.addBox('hazard', mid, H_LOW + 0.046, door.line, innerSpan, 0.014, 0.12);
    // Upper blast door shutter + horizontal steel lock bars + lintel
    highBatch.addBox('hull', mid, (H_LOW + lintelBot) * 0.5, door.line, innerSpan, lintelBot - H_LOW, leafD);
    highBatch.addBox('wallTrim', mid, 0.78, door.line, innerSpan, 0.08, leafD + 0.045);
    highBatch.addBox('wallTrim', mid, 1.12, door.line, innerSpan, 0.08, leafD + 0.045);
    highBatch.addBox('metal', mid, (H_LOW + lintelBot) * 0.5, door.line, 0.055, lintelBot - H_LOW, leafD + 0.05);
    highBatch.addBox(statusMat, mid, 0.95, door.line, Math.max(0.24, innerSpan - 0.20), 0.058, leafD + 0.06);
    highBatch.addBox('wallTrim', mid, lintelBot + lintelH * 0.5, door.line, span + 0.06, lintelH, jambD + 0.06);
    highBatch.addBox('metal', mid, H_TALL + 0.005, door.line, span + 0.02, 0.045, jambD + 0.02);
    highBatch.addBox(statusMat, mid, lintelBot + 0.08, door.line, Math.max(0.24, innerSpan - 0.24), 0.048, jambD + 0.08);
  } else {
    alwaysBatch.addBox('wallTrim', door.line, 0.006, mid, 0.36, 0.012, span);
    alwaysBatch.addBox('hazard', door.line - 0.14, 0.011, mid, 0.07, 0.008, innerSpan);
    alwaysBatch.addBox('hazard', door.line + 0.14, 0.011, mid, 0.07, 0.008, innerSpan);
    alwaysBatch.addBox(statusMat, door.line - 0.11, 0.015, mid, 0.032, 0.008, Math.max(0.2, innerSpan - 0.12));
    alwaysBatch.addBox(statusMat, door.line + 0.11, 0.015, mid, 0.032, 0.008, Math.max(0.2, innerSpan - 0.12));
    alwaysBatch.addBox('hull', door.line, H_LOW * 0.5, mid, leafD, H_LOW, innerSpan);
    alwaysBatch.addBox('wallTrim', door.line, 0.22, mid, leafD + 0.04, 0.07, innerSpan);
    alwaysBatch.addBox(statusMat, door.line, 0.32, mid, leafD + 0.055, 0.042, Math.max(0.2, innerSpan - 0.16));
    lowCapBatch.addBox('wallTrim', door.line, H_LOW + 0.022, mid, jambD + 0.02, 0.044, span);
    lowCapBatch.addBox('hazard', door.line, H_LOW + 0.046, mid, 0.12, 0.014, innerSpan);
    highBatch.addBox('hull', door.line, (H_LOW + lintelBot) * 0.5, mid, leafD, lintelBot - H_LOW, innerSpan);
    highBatch.addBox('wallTrim', door.line, 0.78, mid, leafD + 0.045, 0.08, innerSpan);
    highBatch.addBox('wallTrim', door.line, 1.12, mid, leafD + 0.045, 0.08, innerSpan);
    highBatch.addBox('metal', door.line, (H_LOW + lintelBot) * 0.5, mid, leafD + 0.05, lintelBot - H_LOW, 0.055);
    highBatch.addBox(statusMat, door.line, 0.95, mid, leafD + 0.06, 0.058, Math.max(0.24, innerSpan - 0.20));
    highBatch.addBox('wallTrim', door.line, lintelBot + lintelH * 0.5, mid, jambD + 0.06, lintelH, span + 0.06);
    highBatch.addBox('metal', door.line, H_TALL + 0.005, mid, jambD + 0.02, 0.045, span + 0.02);
    highBatch.addBox(statusMat, door.line, lintelBot + 0.08, mid, jambD + 0.08, 0.048, Math.max(0.24, innerSpan - 0.24));
  }

  // Heavy flanking jamb pillars
  for (const jp of [jA, jB]) {
    if (isHoriz) {
      alwaysBatch.addBox('wallTrim', jp, H_LOW * 0.5, door.line, jambW, H_LOW, jambD);
      highBatch.addBox('wallTrim', jp, (H_LOW + H_TALL) * 0.5, door.line, jambW, H_TALL - H_LOW, jambD);
    } else {
      alwaysBatch.addBox('wallTrim', door.line, H_LOW * 0.5, jp, jambD, H_LOW, jambW);
      highBatch.addBox('wallTrim', door.line, (H_LOW + H_TALL) * 0.5, jp, jambD, H_TALL - H_LOW, jambW);
    }
  }
}

// Build floor decks, deck slab underside, structural floor expansion joints, recessed deck grates, and underside trusses.
function buildFloorsAndUnderside(geo, analysis, floorBatch, alwaysBatch, pickBatch) {
  const { occupiedTiles, chamferMap, blockedTiles } = analysis;

  // 1. Per-tile floor deck (grouped by matId + baseHex) + exact raycast pick mesh + solid upper slab
  for (const { x, y, z } of occupiedTiles) {
    const matId = (typeof geo.matOf === 'function' ? geo.matOf(z) : null) || 'plate';
    const baseHex = (typeof geo.baseColorOf === 'function' ? geo.baseColorOf(z, x, y) : null) || '#343842';
    const floorMatKey = `floor::${matId}::${baseHex}`;
    const poly = getTilePolygonXZ(x, y, chamferMap);

    // Top walkable deck at y = 0.0 (receiveShadow=true, castShadow=false)
    floorBatch.addPolygonPrism(floorMatKey, poly, -0.02, 0.0, FLOOR_UV_SCALE, { bottom: false, sides: false });
    // Exact silhouette pick surface at y = 0.001
    pickBatch.addPolygonPrism('pick', poly, 0.0, 0.001, 1.0, { bottom: false, sides: false });
    // Solid structural slab beneath floor (y = -SLAB_DEPTH .. -0.01) + underside keel cap (y = -SKIRT_DEPTH)
    alwaysBatch.addPolygonPrism('hullDark', poly, -SLAB_DEPTH, -0.01, FLOOR_UV_SCALE, { top: false, sides: false });
    alwaysBatch.addPolygonPrism('hullDark', poly, -SKIRT_DEPTH - 0.04, -SKIRT_DEPTH, FLOOR_UV_SCALE, { top: false, sides: false });
  }

  // 2. Floor micro-architecture per room: recessed perimeter expansion seams + structural grates on open tiles
  const zones = geo.zones || {};
  for (const zId of Object.keys(zones)) {
    const r = zones[zId];
    if (!r) continue;
    const rw = r.x2 - r.x1 + 1;
    const rh = r.y2 - r.y1 + 1;
    const cor = analysis.isCor(zId);

    // Recessed perimeter expansion joint ring inset 1.0 tile from room walls (only on non-corridor rooms >= 6x6)
    if (!cor && rw >= 7 && rh >= 7) {
      const ix1 = r.x1 + 1.02, ix2 = r.x2 - 0.02;
      const iz1 = r.y1 + 1.02, iz2 = r.y2 - 0.02;
      const seamY = 0.0015;
      // Draw subtle segmented expansion joints ONLY over open walkable tiles so seams never cut under props
      for (let tx = r.x1 + 1; tx <= r.x2 - 1; tx++) {
        if (!blockedTiles.has(`${tx},${r.y1 + 1}`) && analysis.zoneAt(tx, r.y1 + 1) === zId) {
          floorBatch.addBox('floorSeam', tx + 0.5, seamY, iz1, 0.96, 0.003, 0.036, 1, 2);
        }
        if (!blockedTiles.has(`${tx},${r.y2 - 1}`) && analysis.zoneAt(tx, r.y2 - 1) === zId) {
          floorBatch.addBox('floorSeam', tx + 0.5, seamY, iz2, 0.96, 0.003, 0.036, 1, 2);
        }
      }
      for (let ty = r.y1 + 1; ty <= r.y2 - 1; ty++) {
        if (!blockedTiles.has(`${r.x1 + 1},${ty}`) && analysis.zoneAt(r.x1 + 1, ty) === zId) {
          floorBatch.addBox('floorSeam', ix1, seamY, ty + 0.5, 0.036, 0.003, 0.96, 1, 2);
        }
        if (!blockedTiles.has(`${r.x2 - 1},${ty}`) && analysis.zoneAt(r.x2 - 1, ty) === zId) {
          floorBatch.addBox('floorSeam', ix2, seamY, ty + 0.5, 0.036, 0.003, 0.96, 1, 2);
        }
      }

      // Painted service lanes and the Switchyard rail mark on open industrial decks.
      // These are flush decals only, with no change to the walk or pick mesh.
      const material = geo.matOf?.(zId) || 'plate';
      const industrial = ['plate', 'panel', 'spine', 'tread', 'resin'].includes(material);
      const mx = (r.x1 + r.x2 + 1) / 2, mz = (r.y1 + r.y2 + 1) / 2;
      const clear = (x, z) => analysis.zoneAt(Math.floor(x), Math.floor(z)) === zId &&
        !blockedTiles.has(Math.floor(x) + ',' + Math.floor(z));
      if (industrial) {
        for (const side of [-1, 1]) {
          for (let i = 1; i < rw - 1; i++) {
            const x = r.x1 + i + 0.5, z = mz + side * (rh / 2 - 1.22);
            if (clear(x, z)) floorBatch.addBox('deckPaint', x, 0.004, z, 0.87, 0.003, 0.055);
          }
          for (let i = 1; i < rh - 1; i++) {
            const x = mx + side * (rw / 2 - 1.22), z = r.y1 + i + 0.5;
            if (clear(x, z)) floorBatch.addBox('deckPaint', x, 0.004, z, 0.055, 0.003, 0.87);
          }
        }
      }
      let markClear = industrial && rw >= 10 && rh >= 9;
      for (let x = mx - 2; markClear && x <= mx + 2; x++) {
        for (let z = mz - 2; z <= mz + 2; z++) {
          if (!clear(x, z)) markClear = false;
        }
      }
      if (markClear) {
        // A flush turntable inlay anchors the mark. Use the same three
        // material batches as the vents and service lines, with gaps between
        // rings to keep their surfaces disjoint even at extreme zoom.
        const stamp = (mat, points) => floorBatch.addPolygonPrism(mat, points, .002, .004, 1,
          { sides: false, bottom: false });
        const polar = (radius, angle) => [mx + radius * Math.cos(angle), mz + radius * Math.sin(angle)];
        const step = Math.PI / 32;
        for (let i = 0; i < 64; i++) {
          const a = i * step, b = a + step;
          stamp('grateRail', [polar(1.84, a), polar(1.84, b), polar(2.04, b), polar(2.04, a)]);
          if (i % 16 > 1 && i % 16 < 14) {
            stamp('deckPaint', [polar(2.07, a), polar(2.07, b), polar(2.12, b), polar(2.12, a)]);
          } else {
            stamp('floorSeam', [polar(2.07, a), polar(2.07, a + .045), polar(2.24, a + .045), polar(2.24, a)]);
          }
        }
        // Inlaid tracks point to the two machine banks. Keep a whole tile
        // of clearance around occupied workstations and room boundaries.
        for (const side of [-1, 1]) {
          for (let i = 3; i < rw / 2 - 1.8; i++) {
            const x = mx + side * i;
            if (![x - .49, x + .49].every(px => clear(px, mz - .39) && clear(px, mz + .39))) break;
            for (const rail of [-1, 1]) {
              const z = mz + rail * .34;
              floorBatch.addBox('grateRail', x, .003, z, .97, .002, .12, 1, 2);
              floorBatch.addBox('floorSeam', x, .003, z + rail * .13, .97, .002, .05, 1, 2);
              if (i % 2) stamp('deckPaint', [[x, mz], [x - side * .17, mz + rail * .19],
                [x - side * .03, mz + rail * .19], [x + side * .14, mz]]);
            }
          }
        }
        // Follow switchyard.svg with strips in the existing deck-paint batch.
        // Flat continuous edges avoid hairline cracks between curve segments.
        const point = (x, y) => [mx + (x - 50) * .034, mz + (y - 50) * .034];
        function rail(x, z, start, c1, c2, end, endZ, stop) {
          const pts = x === start ? [] : [point(x,z)];
          for (let i = 0; i <= 12; i++) {
            const t = i / 12, u = 1 - t;
            pts.push(point(start*u**3 + 3*c1*t*u*u + 3*c2*t*t*u + end*t**3,
              z*u**3 + 3*z*t*u*u + 3*endZ*t*t*u + endZ*t**3));
          }
          if (stop > end) pts.push(point(stop,endZ));
          let prev;
          for (let i = 0; i < pts.length; i++) {
            const a = pts[Math.max(i-1,0)], b = pts[Math.min(i+1,pts.length-1)];
            const theta = Math.atan2(b[1]-a[1], b[0]-a[0]);
            const dx = .15 * Math.sin(theta), dz = .15 * Math.cos(theta);
            const [cx,cz] = pts[i], next = [[cx-dx,cz+dz],[cx+dx,cz-dz]];
            if (prev) floorBatch.addPolygonPrism('deckPaint', [prev[0], next[0], next[1], prev[1]],
              .003, .005, 1, { sides: false, bottom: false });
            prev = next;
          }
        }
        rail(12, 74, 23, 43, 48, 70, 26, 87);
        rail(12, 49, 19, 37, 37, 54, 26, 54);
        rail(46, 74, 46, 62, 63, 81, 51, 88);
      }

      // Symmetrical recessed deck ventilation grates on clear interior tiles (like bridge-reference.png)
      const candidates = [
        [r.x1 + 2, r.y2 - 2],
        [r.x2 - 2, r.y2 - 2],
        [r.x1 + 2, r.y1 + 2],
        [r.x2 - 2, r.y1 + 2],
        ...(!markClear ? [[Math.floor(mx - 0.5), Math.floor(mz - 0.5) + 1]] : []),
      ];
      const used = new Set();
      for (const [gx, gy] of candidates) {
        const k = `${gx},${gy}`;
        if (used.has(k) || analysis.zoneAt(gx, gy) !== zId || blockedTiles.has(k)) continue;
        used.add(k);
        const cx = gx + 0.5, cz = gy + 0.5;
        // Dark recessed pit + brushed steel surround + 5 thin industrial grate slats
        floorBatch.addBox('grateDark', cx, 0.0012, cz, 0.68, 0.0024, 0.68, 1, 2);
        floorBatch.addBox('grateRail', cx, 0.0022, cz - 0.34, 0.74, 0.004, 0.045, 1, 2);
        floorBatch.addBox('grateRail', cx, 0.0022, cz + 0.34, 0.74, 0.004, 0.045, 1, 2);
        floorBatch.addBox('grateRail', cx - 0.34, 0.0022, cz, 0.045, 0.004, 0.64, 1, 2);
        floorBatch.addBox('grateRail', cx + 0.34, 0.0022, cz, 0.045, 0.004, 0.64, 1, 2);
        for (let s = -2; s <= 2; s++) {
          floorBatch.addBox('grateRail', cx, 0.0025, cz + s * 0.115, 0.64, 0.004, 0.032, 1, 2);
        }
      }
    }

    // 3. Underside structural I-beam truss grid & mechanical keel pods beneath each room (y = -0.62 down to -0.88)
    const minX = r.x1 + 0.4, maxX = r.x2 + 0.6;
    const minZ = r.y1 + 0.4, maxZ = r.y2 + 0.6;
    const spanX = maxX - minX, spanZ = maxZ - minZ;
    const midX = (minX + maxX) * 0.5, midZ = (minZ + maxZ) * 0.5;

    // Longitudinal keel girders along X
    const zStep = Math.max(2.5, spanZ / Math.max(2, Math.round(spanZ / 3.5)));
    for (let z = minZ + 0.3; z <= maxZ - 0.25; z += zStep) {
      alwaysBatch.addBox('wallTrim', midX, -0.71, z, spanX, 0.16, 0.12);
      alwaysBatch.addBox('metal', midX, -0.80, z, spanX, 0.04, 0.20);
    }
    // Transverse keel girders along Z
    const xStep = Math.max(2.5, spanX / Math.max(2, Math.round(spanX / 3.5)));
    for (let x = minX + 0.3; x <= maxX - 0.25; x += xStep) {
      alwaysBatch.addBox('wallTrim', x, -0.71, midZ, 0.12, 0.16, spanZ);
      alwaysBatch.addBox('metal', x, -0.80, midZ, 0.20, 0.04, spanZ);
    }
    // Diagonal perimeter truss cross-braces + central mechanical core module
    if (!cor && spanX >= 4 && spanZ >= 4) {
      alwaysBatch.addPipe('metal', minX + 0.5, -0.66, minZ + 0.5, midX, -0.84, midZ, 0.045, 6);
      alwaysBatch.addPipe('metal', maxX - 0.5, -0.66, minZ + 0.5, midX, -0.84, midZ, 0.045, 6);
      alwaysBatch.addPipe('metal', minX + 0.5, -0.66, maxZ - 0.5, midX, -0.84, midZ, 0.045, 6);
      alwaysBatch.addPipe('metal', maxX - 0.5, -0.66, maxZ - 0.5, midX, -0.84, midZ, 0.045, 6);

      // Central underside keel reactor/gyro core housing
      const coreW = Math.min(3.4, spanX * 0.32);
      const coreD = Math.min(2.6, spanZ * 0.32);
      alwaysBatch.addBox('hull', midX, -0.76, midZ, coreW, 0.24, coreD);
      alwaysBatch.addBox('wallTrim', midX, -0.86, midZ, coreW * 0.78, 0.08, coreD * 0.78);
      alwaysBatch.addBox('brass', midX, -0.80, midZ, coreW + 0.08, 0.045, coreD * 0.55);
      // Four underside attitude-thruster / docking capacitor pods
      const podOffX = Math.max(1.2, spanX * 0.30);
      const podOffZ = Math.max(1.0, spanZ * 0.28);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const px = midX + sx * podOffX, pz = midZ + sz * podOffZ;
          alwaysBatch.addPipe('wallTrim', px, -0.62, pz, px, -KEEL_DEPTH, pz, 0.26, 8);
          alwaysBatch.addPipe('brass', px, -0.82, pz, px, -0.86, pz, 0.28, 8);
        }
      }
    }
  }
}

/* ============================================================================
 *  Main Export: createStationMesh(THREE, geo, matLib)
 * ============================================================================ */

export function createStationMesh(THREE, geo, matLib) {
  const safeGeo = geo || { COLS: 0, ROWS: 0, zoneGrid: [], chamfers: [], doorDefs: [], zones: {} };
  const analysis = buildStationAnalysis(safeGeo);
  const mats = createMaterialResolver(THREE, matLib);
  const ownedGeos = [];

  const root = new THREE.Group();
  root.name = 'station-root';

  // Merged cutaway toggle groups (groups that share identical visibility states are merged to minimize draw calls!)
  const alwaysGroup = new THREE.Group();
  alwaysGroup.name = 'station-always';
  const upperTallGroup = new THREE.Group();
  upperTallGroup.name = 'station-upper-tall';
  const upperLowCapGroup = new THREE.Group();
  upperLowCapGroup.name = 'station-upper-low-cap';
  const sidesSmartTransitionGroup = new THREE.Group();
  sidesSmartTransitionGroup.name = 'station-sides-smart-transition';
  const southHighGroup = new THREE.Group();
  southHighGroup.name = 'station-south-high';
  const southLowCapGroup = new THREE.Group();
  southLowCapGroup.name = 'station-south-low-cap';

  root.add(
    alwaysGroup,
    upperTallGroup, upperLowCapGroup,
    sidesSmartTransitionGroup,
    southHighGroup, southLowCapGroup
  );

  // Consolidated batchers per cutaway visibility state (~20-26 visible draw calls even on multi-room stations)
  const floorBatch = createBatcher();
  const pickBatch = createBatcher();
  const alwaysBatch = createBatcher();
  const upperTallBatch = createBatcher();
  const upperLowCapBatch = createBatcher();
  const sidesSmartTransBatch = createBatcher();
  const southHighBatch = createBatcher();
  const southLowCapBatch = createBatcher();

  const fixtures = [];
  const navLightSpecs = [];

  // 1. Floors, floor micro-architecture, pick silhouette, and underside hull keel/trusses
  buildFloorsAndUnderside(safeGeo, analysis, floorBatch, alwaysBatch, pickBatch);

  // 2. Exterior straight walls (N, S, W, E)
  for (const side of ['n', 's']) {
    const highBatch = side === 'n' ? upperTallBatch : southHighBatch;
    const lowCapBatch = side === 'n' ? upperLowCapBatch : southLowCapBatch;
    const dy = side === 'n' ? -1 : 1;
    const chStartKey = side === 'n' ? 'tl' : 'bl';
    const chEndKey = side === 'n' ? 'tr' : 'br';

    for (const run of analysis.extRuns[side]) {
      const iv = computeHorizExtInterval(run, side, analysis, WALL_THICK);
      const chStart = analysis.hasChamfer(run.x1, run.y, chStartKey);
      const chEnd = analysis.hasChamfer(run.x2, run.y, chEndKey);
      const convexStart = !chStart && analysis.isVoid(run.x1 - 1, run.y) && analysis.isVoid(run.x1 - 1, run.y + dy);
      const convexEnd = !chEnd && analysis.isVoid(run.x2 + 1, run.y) && analysis.isVoid(run.x2 + 1, run.y + dy);
      buildStraightExteriorWall({
        orient: 'h',
        side,
        line: side === 'n' ? run.y : run.y + 1,
        inA: iv.inA,
        inB: iv.inB,
        chStart,
        chEnd,
        convexStart,
        convexEnd,
        alwaysBatch,
        highBatch,
        lowCapBatch,
        analysis,
        fixtures,
        zoneId: run.z,
      });
    }
  }

  for (const side of ['w', 'e']) {
    const chStartKey = side === 'w' ? 'tl' : 'tr';
    const chEndKey = side === 'w' ? 'bl' : 'br';
    const dirX = side === 'w' ? -1 : 1;
    for (const run of analysis.extRuns[side]) {
      const iv = computeVertExtInterval(run, side, analysis, WALL_THICK);
      const chStart = analysis.hasChamfer(run.x, run.y1, chStartKey);
      const chEnd = analysis.hasChamfer(run.x, run.y2, chEndKey);
      const xEdge = side === 'w' ? run.x : run.x + 1;
      buildStraightExteriorWall({
        orient: 'v',
        side,
        line: xEdge,
        inA: iv.inA,
        inB: iv.inB,
        chStart,
        chEnd,
        convexStart: false,
        convexEnd: false,
        concaveStart: iv.concaveStart,
        concaveEnd: iv.concaveEnd,
        alwaysBatch,
        highBatch: upperTallBatch,
        lowCapBatch: upperLowCapBatch,
        analysis,
        fixtures,
        zoneId: run.z,
      });
      // Add sculpted cutaway end-shoulder at the south end of tall W/E walls for 'smart' mode
      if (chEnd || analysis.isVoid(run.x, run.y2 + 1)) {
        buildSmartStepDownShoulder(xEdge, dirX, iv.inB, chEnd, sidesSmartTransBatch);
      }
    }
  }

  // 3. Exterior 45-degree chamfered corner walls + exterior nav light pods
  for (const ch of analysis.chamfers) {
    if (!ch || ch.length < 3) continue;
    const [tx, ty, kind] = ch;
    if (analysis.zoneAt(tx, ty) == null) continue;
    const isSouthCorner = kind === 'bl' || kind === 'br';
    buildChamferCorner(tx, ty, kind, {
      alwaysBatch,
      highBatch: isSouthCorner ? southHighBatch : upperTallBatch,
      lowCapBatch: isSouthCorner ? southLowCapBatch : upperLowCapBatch,
      navLightSpecs,
    });
  }

  // 4. Interior solid partition walls
  for (const run of analysis.intWallRuns) {
    buildInteriorPartitionWall(run, alwaysBatch, upperTallBatch, upperLowCapBatch);
  }

  // 4b. Sealed/jammed armored airlock blast doors (amber closed / crimson-red jammed hazard bars)
  for (const sdoor of analysis.sealedDoorRuns) {
    buildSealedAirlockDoor(
      sdoor,
      alwaysBatch,
      sdoor.southAdjacent ? southHighBatch : upperTallBatch,
      sdoor.southAdjacent ? southLowCapBatch : upperLowCapBatch
    );
  }

  // 5. Open doorway frames & overhead bulkhead archways
  for (const door of analysis.doorRuns) {
    buildDoorwayFrame(
      door,
      alwaysBatch,
      door.southAdjacent ? southHighBatch : upperTallBatch
    );
  }

  // 6. Flush consolidated batched meshes into cutaway groups with shadow policy
  const isEmissiveMat = (k) => (
    k === 'sconceWarm' || k === 'sconceCyan' || k === 'doorStrip' ||
    k === 'sealedAmber' || k === 'sealedRed' ||
    k === 'navRed' || k === 'navCyan' || k === 'navAmber'
  );
  const floorShadowPolicy = () => ({ cast: false, receive: true });
  const structShadowPolicy = (k) => isEmissiveMat(k) ? { cast: false, receive: false } : { cast: true, receive: true };

  floorBatch.flush(THREE, alwaysGroup, mats.resolve, floorShadowPolicy, ownedGeos, 'floor');
  alwaysBatch.flush(THREE, alwaysGroup, mats.resolve, structShadowPolicy, ownedGeos, 'struct');
  upperTallBatch.flush(THREE, upperTallGroup, mats.resolve, structShadowPolicy, ownedGeos, 'upper-tall');
  upperLowCapBatch.flush(THREE, upperLowCapGroup, mats.resolve, structShadowPolicy, ownedGeos, 'upper-low');
  sidesSmartTransBatch.flush(THREE, sidesSmartTransitionGroup, mats.resolve, structShadowPolicy, ownedGeos, 'sides-trans');
  southHighBatch.flush(THREE, southHighGroup, mats.resolve, structShadowPolicy, ownedGeos, 'south-high');
  southLowCapBatch.flush(THREE, southLowCapGroup, mats.resolve, structShadowPolicy, ownedGeos, 'south-low');

  // 7. Build invisible zero-draw-cost raycast floorPickMesh
  const pickMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  });
  mats.ownedMats.push(pickMat);
  const pickMeshes = pickBatch.flush(THREE, root, () => pickMat, () => ({ cast: false, receive: false }), ownedGeos, 'floor-pick');
  let floorPickMesh = pickMeshes[0] || null;
  if (!floorPickMesh) {
    // Degenerate empty-geo fallback plane
    const fbGeo = new THREE.PlaneGeometry(analysis.bounds.width, analysis.bounds.depth);
    fbGeo.rotateX(-Math.PI / 2);
    ownedGeos.push(fbGeo);
    floorPickMesh = new THREE.Mesh(fbGeo, pickMat);
    floorPickMesh.position.set(analysis.bounds.centerX, 0.001, analysis.bounds.centerZ);
    root.add(floorPickMesh);
  }
  floorPickMesh.name = 'station-floor-pick';

  // 8. Build instanced exterior running navigation light pods (grouped by color -> max 2-3 draw calls!)
  const navLights = [];
  const navInstMeshes = [];
  if (navLightSpecs.length > 0) {
    const navGeo = new THREE.BoxGeometry(0.095, 0.055, 0.06);
    ownedGeos.push(navGeo);
    const byKind = { red: [], cyan: [], amber: [] };
    for (const spec of navLightSpecs) {
      (byKind[spec.navKind] || byKind.amber).push(spec);
    }
    const dummy = new THREE.Object3D();
    const kindMeta = {
      red:   { mat: mats.slots.navRed,   hex: 0xff3b30, phase: 0.0 },
      cyan:  { mat: mats.slots.navCyan,  hex: 0x36e6f5, phase: 1.9 },
      amber: { mat: mats.slots.navAmber, hex: 0xf5a638, phase: 3.7 },
    };
    for (const kind of ['red', 'cyan', 'amber']) {
      const specs = byKind[kind];
      if (!specs.length) continue;
      const meta = kindMeta[kind];
      const inst = new THREE.InstancedMesh(navGeo, meta.mat, specs.length);
      inst.name = `nav-lights-${kind}`;
      inst.castShadow = false;
      inst.receiveShadow = false;
      for (let i = 0; i < specs.length; i++) {
        const sp = specs[i];
        dummy.position.set(sp.x, sp.y, sp.z);
        dummy.rotation.set(0, sp.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        navLights.push({
          mesh: inst,
          instanceIndex: i,
          material: meta.mat,
          color: meta.hex,
          kind,
          phase: sp.phase,
          position: { x: sp.x, y: sp.y, z: sp.z },
        });
      }
      inst.instanceMatrix.needsUpdate = true;
      alwaysGroup.add(inst);
      navInstMeshes.push({ inst, mat: meta.mat, phase: meta.phase });
    }
  }

  // Ensure every room has at least one fallback fixture light (e.g., if a tiny room had no straight N/W/E wall >= 3)
  const litZones = new Set(fixtures.map(f => f.zone));
  for (const zId of Object.keys(safeGeo.zones || {})) {
    if (litZones.has(zId)) continue;
    const r = safeGeo.zones[zId];
    if (!r) continue;
    const cool = isCoolZone(analysis.kindOf(zId));
    fixtures.push({
      x: (r.x1 + r.x2 + 1) * 0.5,
      y: 1.35,
      z: (r.y1 + r.y2 + 1) * 0.5,
      color: cool ? 0x52d8eb : 0xf4b258,
      intensity: analysis.isCor(zId) ? 1.4 : 1.9,
      distance: 6.5,
      zone: zId,
    });
  }

  // Cap practical fixtures cleanly at 8 (round-robin across zones) so every room stays well-lit in WebGL2
  if (fixtures.length > 8) {
    const byZone = new Map();
    for (const f of fixtures) {
      if (!byZone.has(f.zone)) byZone.set(f.zone, []);
      byZone.get(f.zone).push(f);
    }
    const kept = [];
    let round = 0;
    while (kept.length < 8) {
      let added = false;
      for (const arr of byZone.values()) {
        if (round < arr.length && kept.length < 8) {
          kept.push(arr[round]);
          added = true;
        }
      }
      if (!added) break;
      round++;
    }
    fixtures.length = 0;
    for (const f of kept) fixtures.push(f);
  }

  // Cutaway mode switcher: 'smart' | 'low' | 'full'
  let cutawayMode = 'smart';
  function setCutawayMode(mode) {
    const m = (mode === 'low' || mode === 'full' || mode === 'smart') ? mode : 'smart';
    cutawayMode = m;
    const upperTall = m !== 'low';
    const southTall = m === 'full';

    upperTallGroup.visible = upperTall;
    upperLowCapGroup.visible = !upperTall;
    sidesSmartTransitionGroup.visible = (m === 'smart');

    southHighGroup.visible = southTall;
    southLowCapGroup.visible = !southTall;
    return cutawayMode;
  }
  setCutawayMode('smart');

  // Subtle living animation for nav running lights, doorway guide strips, sealed airlocks, and sconce warmth
  let elapsed = 0;
  function update(dt, _now) {
    const step = (Number.isFinite(dt) && dt > 0 && dt < 1.0) ? dt : 0.016;
    elapsed += step;

    for (let i = 0; i < navInstMeshes.length; i++) {
      const nl = navInstMeshes[i];
      const cycle = (elapsed * 0.65 + nl.phase) % (Math.PI * 2);
      const baseBreath = 0.72 + 0.38 * Math.sin(elapsed * 2.1 + nl.phase);
      const p1 = Math.exp(-Math.pow((cycle - 0.55) * 7.0, 2));
      const p2 = Math.exp(-Math.pow((cycle - 0.95) * 7.0, 2)) * 0.75;
      nl.mat.emissiveIntensity = 0.65 + baseBreath * 0.7 + (p1 + p2) * 1.9;
    }

    mats.slots.doorStrip.emissiveIntensity = 1.05 + 0.32 * Math.sin(elapsed * 2.4);
    mats.slots.sealedAmber.emissiveIntensity = 1.45 + 0.45 * Math.sin(elapsed * 2.0);
    // Sharp urgent jam blink for jammed airlock doors
    const jamPulse = 0.5 + 0.5 * Math.sin(elapsed * 6.5);
    mats.slots.sealedRed.emissiveIntensity = 0.85 + Math.pow(jamPulse, 2) * 2.15;
    mats.slots.sconceWarm.emissiveIntensity = 1.92 + 0.12 * Math.sin(elapsed * 1.3);
    mats.slots.sconceCyan.emissiveIntensity = 1.85 + 0.14 * Math.sin(elapsed * 1.7 + 1.1);
  }

  function dispose() {
    for (const ni of navInstMeshes) {
      try { if (typeof ni.inst.dispose === 'function') ni.inst.dispose(); } catch (_) {}
    }
    for (const g of ownedGeos) {
      try { g.dispose(); } catch (_) {}
    }
    for (const m of mats.ownedMats) {
      try { m.dispose(); } catch (_) {}
    }
    navInstMeshes.length = 0;
    ownedGeos.length = 0;
    mats.ownedMats.length = 0;
  }

  return {
    group: root,
    floorPickMesh,
    bounds: analysis.bounds,
    fixtures,
    navLights,
    update,
    setCutawayMode,
    dispose,
  };
}

/* ============================================================================
 *  Deep-Space Backdrop: Dark Nebula Void Dome + 3-Layer Parallax Starfield
 * ============================================================================ */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Seamless, seeded fractal texture shared by the dust lanes and cloud decks.
// Bake once rather than evaluating multiple octaves per pixel per frame.
function cloudMap(THREE) {
  const random = mulberry32(0xaced);
  const n = 512;
  const field = new Float32Array(n * n);
  const smooth = x => x * x * (3 - 2 * x);
  for (let size = 4, gain = 0.48; size <= n; size *= 2, gain *= 0.59) {
    const grid = Float32Array.from({ length: size * size }, random);
    for (let y = 0; y < n; y++) {
      const v = y * size / n;
      const a = Math.floor(v) * size, b = (a + size) % grid.length;
      const fy = smooth(v % 1);
      for (let x = 0; x < n; x++) {
        const u = x * size / n;
        const l = Math.floor(u), r = (l + 1) % size;
        const fx = smooth(u % 1);
        const top = grid[a + l] * (1 - fx) + grid[a + r] * fx;
        const bottom = grid[b + l] * (1 - fx) + grid[b + r] * fx;
        field[y * n + x] += gain * (top * (1 - fy) + bottom * fy - 0.5);
      }
    }
  }
  const bytes = Uint8Array.from(field, v => Math.min(255, Math.max(0, 128 + v * 310)));
  const tex = new THREE.DataTexture(bytes, n, n, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createSpaceBackdrop(THREE) {
  const group = new THREE.Group();
  group.name = 'space-backdrop';
  const ownedGeos = [];
  const ownedMats = [];

  // 1. Deep-Space Nebula Void Dome (subtle dark indigo/teal/amber dust wisps so station pops cleanly)
  const domeGeo = new THREE.SphereGeometry(165, 32, 24);
  ownedGeos.push(domeGeo);
  const clouds = cloudMap(THREE);
  const domeUniforms = { uTime: { value: 0 }, uClouds: { value: clouds }, uOrbit: { value: 1 } };
  // Camera-relative horizon. Both the dome and stars use the same projected
  // limb, so stars cannot shine through the planet. Landed biomes opt out.
  const horizon = `
    uniform float uOrbit;
    vec2 skyPoint(vec4 clip) {
      vec2 p = clip.xy / clip.w;
      p.x *= projectionMatrix[1][1] / projectionMatrix[0][0];
      return p + vec2(1.38, 3.32) + 0.16 * vec2(viewMatrix[0][2], viewMatrix[1][2]);
    }
  `;
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: domeUniforms,
    vertexShader: `
      varying vec3 vDir;
      varying vec4 vClip;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vClip = gl_Position;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uClouds;
      uniform mat4 projectionMatrix;
      varying vec3 vDir;
      varying vec4 vClip;
      ${horizon}
      float noiseAt(vec2 p) { return texture2D(uClouds, p).r; }
      void main() {
        vec3 d = normalize(vDir);
        vec2 p = skyPoint(vClip);
        vec2 uv = d.xz * 1.45 + d.y * 0.4;
        float dust = noiseAt(uv + 0.16 * noiseAt(uv * 2.0));
        float band = exp(-abs(p.y - 3.58 - 0.38 * p.x + dust * 0.6) * 2.6);
        vec3 col = vec3(0.004, 0.008, 0.024);
        col += mix(vec3(0.065, 0.034, 0.15), vec3(0.012, 0.105, 0.21), noiseAt(uv * 0.64))
          * (0.1 + band) * dust * dust;
        float radius = 3.01;
        float h = length(p) - radius;
        if (uOrbit > 0.5) {
          // Spherical foreshortening, thin sunlit limb and blue atmospheric scatter.
          float sun = 0.16 + 0.84 * exp(-abs(p.x - 0.86) * 1.8);
          vec3 air = vec3(0.038, 0.34, 0.90) * sun;
          col += air * (0.4 * exp(-abs(h) * 12.0) + 1.2 * exp(-abs(h) * 85.0));
          if (h < 0.0) {
            float depth = sqrt(max(0.0, radius * radius - dot(p,p)));
            vec2 q = vec2(atan(p.x,p.y) * 2.2 + uTime * 0.0007, depth * 0.36);
            float curl = noiseAt(q * 2.8);
            float weather = noiseAt(q + curl * 0.18) * 0.75 + noiseAt(q * 5.0) * 0.25;
            float cloud = smoothstep(0.40, 0.72, weather);
            vec3 ocean = mix(vec3(0.005, 0.038, 0.12), vec3(0.26, 0.51, 0.74), cloud);
            col += ocean * sun * exp(3.2 * h) + air * exp(7.0 * h);
          }
          col += vec3(0.6, 1.1, 1.4) * sun * exp(-abs(h) * 280.0);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  ownedMats.push(domeMat);
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.name = 'space-void-dome';
  domeMesh.renderOrder = -20;
  group.add(domeMesh);

  // 2. Three-layer anti-aliased 3D parallax starfield with soft circular stars & gentle twinkle
  const starUniforms = {
    uOrbit: domeUniforms.uOrbit,
    uTime: { value: 0 },
    uPixelRatio: { value: Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2) },
  };
  const starVertexShader = `
    ${horizon}
    attribute float aSize;
    attribute float aPhase;
    attribute vec3 aColor;
    uniform float uTime;
    uniform float uPixelRatio;
    varying vec3 vColor;
    varying float vAlpha;

    void main() {
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      float twinkle = 0.72 + 0.28 * sin(uTime * (0.9 + fract(aPhase * 1.7) * 1.4) + aPhase * 6.2831);
      vColor = aColor;
      vAlpha = twinkle;
      gl_PointSize = clamp(aSize * uPixelRatio * (180.0 / max(10.0, -mvPos.z)), 1.0, 7.0);
      gl_Position = projectionMatrix * mvPos;
      vAlpha *= mix(1.0, smoothstep(3.01, 3.06, length(skyPoint(gl_Position))), uOrbit);
    }
  `;
  const starFragmentShader = `
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      float r2 = dot(c, c);
      if (r2 > 0.25) discard;
      float core = exp(-r2 * 22.0);
      float halo = exp(-r2 * 7.5) * 0.35;
      float a = clamp(core + halo, 0.0, 1.0) * vAlpha;
      gl_FragColor = vec4(vColor, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;

  const rng = mulberry32(0x57A84E7);
  const palette = [
    [0.82, 0.91, 1.00], // cool blue-white
    [0.98, 0.95, 0.88], // warm white
    [0.64, 0.89, 0.98], // faint phosphor cyan
    [1.00, 0.83, 0.62], // distant amber star
    [0.72, 0.78, 0.92], // slate star
  ];

  function createStarLayer(name, count, rMin, rMax, sizeMin, sizeMax, opacity) {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // Uniform distribution on sphere with slight concentration near galactic plane
      const u = rng() * 2 - 1;
      const theta = rng() * Math.PI * 2;
      const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
      const r = rMin + rng() * (rMax - rMin);
      pos[i * 3]     = r * sinPhi * Math.cos(theta);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * sinPhi * Math.sin(theta);

      const tint = palette[Math.floor(rng() * palette.length)];
      const bright = 0.55 + rng() * 0.45;
      col[i * 3]     = tint[0] * bright * opacity;
      col[i * 3 + 1] = tint[1] * bright * opacity;
      col[i * 3 + 2] = tint[2] * bright * opacity;

      size[i] = sizeMin + Math.pow(rng(), 2.2) * (sizeMax - sizeMin);
      phase[i] = rng();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    ownedGeos.push(geo);

    const mat = new THREE.ShaderMaterial({
      uniforms: starUniforms,
      vertexShader: starVertexShader,
      fragmentShader: starFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    ownedMats.push(mat);

    const pts = new THREE.Points(geo, mat);
    pts.name = name;
    pts.frustumCulled = false;
    pts.renderOrder = -10;
    return pts;
  }

  const deepStars = createStarLayer('stars-deep', 6400, 95, 145, 1.1, 2.8, 0.67);
  const midStars = createStarLayer('stars-mid', 950, 62, 100, 1.4, 3.4, 0.90);
  const nearStars = createStarLayer('stars-near', 140, 44, 72, 1.3, 2.8, 0.65);
  group.add(deepStars, midStars, nearStars);

  let elapsed = 0;
  function update(dt, _now) {
    const step = (Number.isFinite(dt) && dt > 0 && dt < 1.0) ? dt : 0.016;
    elapsed += step;
    domeUniforms.uTime.value = elapsed;
    starUniforms.uTime.value = elapsed;
    // Ultra-slow glacial starfield drift for subtle orbital immersion
    deepStars.rotation.y = elapsed * 0.0022;
    midStars.rotation.y = elapsed * 0.0038;
    nearStars.rotation.y = elapsed * 0.0052;
    nearStars.rotation.x = Math.sin(elapsed * 0.02) * 0.015;
  }

  function dispose() {
    clouds.dispose();
    for (const g of ownedGeos) {
      try { g.dispose(); } catch (_) {}
    }
    for (const m of ownedMats) {
      try { m.dispose(); } catch (_) {}
    }
    ownedGeos.length = 0;
    ownedMats.length = 0;
  }

  return { group, update, dispose, setOrbitVisible(on) { domeUniforms.uOrbit.value = on ? 1 : 0; } };
}
