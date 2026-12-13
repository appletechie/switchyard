// SWITCHYARD — frontend/renderer3d/build-overlay-3d.js
// 3D REFIT Build Mode holographic overlay layer rendered directly inside the shared Three.js scene.
// Pure ES module (receives THREE and optional matLib; zero bare imports, 100% offline/CSP-safe).

const COLOR_CYAN = 0x4ecedd;
const COLOR_AMBER = 0xf2b354;
const COLOR_GREEN = 0x57d69a;
const COLOR_RED = 0xff4d5a;

const DIR_YAW = {
  S: 0,
  E: Math.PI * 0.5,
  N: Math.PI,
  W: -Math.PI * 0.5,
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function disposeSubtree(root) {
  const toRemove = root.children.slice();
  for (const child of toRemove) {
    root.remove(child);
    child.traverse((obj) => {
      if (obj.geometry && typeof obj.geometry.dispose === 'function' && !obj.userData?.sharedGeo) {
        try { obj.geometry.dispose(); } catch (_) {}
      }
      if (obj.material && !obj.userData?.sharedMat) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && typeof m.dispose === 'function') {
            try { m.dispose(); } catch (_) {}
          }
        }
      }
    });
  }
}

function extractOrigin(buildState) {
  const o = (buildState && buildState.origin) || (buildState && buildState.geo && buildState.geo.origin) || null;
  return {
    ox: o && Number.isFinite(o.tx) ? o.tx : 0,
    oy: o && Number.isFinite(o.ty) ? o.ty : 0,
  };
}

function computeGeoBounds(geo) {
  if (!geo) return { minX: 0, maxX: 20, minZ: 0, maxZ: 14, centerX: 10, centerZ: 7 };
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  if (Array.isArray(geo.allRects) && geo.allRects.length) {
    for (const r of geo.allRects) {
      if (!r) continue;
      if (r.x1 < minX) minX = r.x1;
      if (r.x2 + 1 > maxX) maxX = r.x2 + 1;
      if (r.y1 < minZ) minZ = r.y1;
      if (r.y2 + 1 > maxZ) maxZ = r.y2 + 1;
    }
  } else if (geo.zones && typeof geo.zones === 'object') {
    for (const r of Object.values(geo.zones)) {
      if (!r) continue;
      if (r.x1 < minX) minX = r.x1;
      if (r.x2 + 1 > maxX) maxX = r.x2 + 1;
      if (r.y1 < minZ) minZ = r.y1;
      if (r.y2 + 1 > maxZ) maxZ = r.y2 + 1;
    }
  }
  if (!Number.isFinite(minX)) {
    const c = geo.COLS || 24, rr = geo.ROWS || 18;
    minX = 0; maxX = c; minZ = 0; maxZ = rr;
  }
  return {
    minX, maxX, minZ, maxZ,
    centerX: (minX + maxX) * 0.5,
    centerZ: (minZ + maxZ) * 0.5,
  };
}

// Convert any flexible rect shape (world or local) into continuous local 3D bounds { x1, z1, x2, z2 }.
function normRectLocal(raw, ox, oy, forceLocal = false) {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw.rect && typeof raw.rect === 'object' ? raw.rect : raw;
  const isLocal = forceLocal || !!raw.local || !!r.local;
  const dx = isLocal ? 0 : ox;
  const dz = isLocal ? 0 : oy;

  if (Number.isFinite(r.x1) && Number.isFinite(r.y1) && Number.isFinite(r.x2) && Number.isFinite(r.y2)) {
    const a = Math.min(r.x1, r.x2), b = Math.max(r.x1, r.x2);
    const c = Math.min(r.y1, r.y2), d = Math.max(r.y1, r.y2);
    return { x1: a - dx, z1: c - dz, x2: b + 1 - dx, z2: d + 1 - dz };
  }
  if (Number.isFinite(r.minX) && Number.isFinite(r.minY) && Number.isFinite(r.maxX) && Number.isFinite(r.maxY)) {
    const a = Math.min(r.minX, r.maxX), b = Math.max(r.minX, r.maxX);
    const c = Math.min(r.minY, r.maxY), d = Math.max(r.minY, r.maxY);
    return { x1: a - dx, z1: c - dz, x2: b + 1 - dx, z2: d + 1 - dz };
  }
  if (Number.isFinite(r.x) && Number.isFinite(r.y)) {
    const w = Math.max(1, Number.isFinite(r.w) ? r.w : 1);
    const h = Math.max(1, Number.isFinite(r.h) ? r.h : 1);
    return { x1: r.x - dx, z1: r.y - dz, x2: r.x + w - dx, z2: r.y + h - dz };
  }
  return null;
}

function normTileLocal(raw, ox, oy, forceLocal = false) {
  if (raw == null) return null;
  if (typeof raw === 'string') {
    const parts = raw.split(',');
    if (parts.length >= 2) {
      const tx = Number(parts[0]), ty = Number(parts[1]);
      if (Number.isFinite(tx) && Number.isFinite(ty)) {
        return { x: forceLocal ? tx : tx - ox, z: forceLocal ? ty : ty - oy };
      }
    }
    return null;
  }
  if (Array.isArray(raw) && raw.length >= 2) {
    const tx = Number(raw[0]), ty = Number(raw[1]);
    if (Number.isFinite(tx) && Number.isFinite(ty)) {
      return { x: forceLocal ? tx : tx - ox, z: forceLocal ? ty : ty - oy };
    }
    return null;
  }
  if (typeof raw === 'object') {
    const isLocal = forceLocal || !!raw.local;
    const dx = isLocal ? 0 : ox;
    const dz = isLocal ? 0 : oy;
    const tx = Number.isFinite(raw.tx) ? raw.tx : (Number.isFinite(raw.x) ? raw.x : NaN);
    const ty = Number.isFinite(raw.ty) ? raw.ty : (Number.isFinite(raw.y) ? raw.y : (Number.isFinite(raw.z) ? raw.z : NaN));
    if (Number.isFinite(tx) && Number.isFinite(ty)) {
      return { x: tx - dx, z: ty - dz };
    }
  }
  return null;
}

function ghostColorHex(obj) {
  if (!obj) return COLOR_CYAN;
  if (obj.ok === false || (obj.v && obj.v.ok === false)) return COLOR_RED;
  if (obj.warn === true) return COLOR_AMBER;
  return COLOR_CYAN;
}

/**
 * Create the 3D REFIT Build Mode overlay controller.
 * @param {object} THREE
 * @param {object} [_matLib]
 */
export function createBuildOverlay3D(THREE, _matLib) {
  const group = new THREE.Group();
  group.name = 'build-overlay-3d';
  group.visible = false;

  const sharedGeos = [];
  const sharedMats = [];
  const trackGeo = (g) => { sharedGeos.push(g); return g; };
  const trackMat = (m) => { sharedMats.push(m); return m; };

  /* ==========================================================================
   *  1. Shader-Based Anti-Aliased 3D Tile Grid (1 single quad, zero z-fighting)
   * ========================================================================== */
  const gridUniforms = {
    uTime: { value: 0 },
    uBoundsMin: { value: new THREE.Vector2(3, 3) },
    uBoundsMax: { value: new THREE.Vector2(21, 14) },
    uHoverXZ: { value: new THREE.Vector2(-9999, -9999) },
    uMinorColor: { value: new THREE.Color(COLOR_CYAN) },
    uMajorColor: { value: new THREE.Color(COLOR_AMBER) },
  };
  const gridMat = trackMat(new THREE.ShaderMaterial({
    uniforms: gridUniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vWorldXZ;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec2 uBoundsMin;
      uniform vec2 uBoundsMax;
      uniform vec2 uHoverXZ;
      uniform vec3 uMinorColor;
      uniform vec3 uMajorColor;
      varying vec2 vWorldXZ;

      float gridFactor(vec2 coord, float stepSize, float thickness) {
        vec2 p = coord / stepSize;
        vec2 grid = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(0.0005));
        float line = min(grid.x, grid.y);
        return 1.0 - smoothstep(thickness * 0.5, thickness * 1.4, line);
      }

      void main() {
        // Signed distance outside station footprint bounds
        vec2 dLo = uBoundsMin - vWorldXZ;
        vec2 dHi = vWorldXZ - uBoundsMax;
        vec2 outV = max(max(dLo, dHi), vec2(0.0));
        float distOut = length(outV);

        // Smooth concentric buildable margin fade (crisp near station, dissolves into deep space)
        float outerFade = 1.0 - smoothstep(2.5, 13.5, distOut);
        if (outerFade <= 0.002) discard;

        // Subtle local lift around active cursor tile
        float hoverDist = length(vWorldXZ - uHoverXZ);
        float hoverGlow = exp(-hoverDist * hoverDist * 0.14);

        float minorLine = gridFactor(vWorldXZ, 1.0, 0.95);
        float majorLine = gridFactor(vWorldXZ, 5.0, 1.25);

        // Crisp little cross dots at every integer tile corner near station/hover
        vec2 cellFrac = abs(fract(vWorldXZ + 0.5) - 0.5);
        float crossDot = (1.0 - smoothstep(0.05, 0.11, max(cellFrac.x, cellFrac.y))) * 0.45;

        float inStation = 1.0 - smoothstep(0.0, 0.25, distOut);
        float baseAlpha = mix(0.16, 0.24, inStation) + hoverGlow * 0.22;

        vec3 col = mix(uMinorColor, uMajorColor, majorLine * 0.85);
        float lineAlpha = max(minorLine * baseAlpha, majorLine * (baseAlpha * 1.45));
        lineAlpha = max(lineAlpha, crossDot * (0.14 + hoverGlow * 0.35));

        // Gentle breathing floor blueprint sheen in buildable margin
        float pulse = 0.94 + 0.06 * sin(uTime * 2.2);
        float finalAlpha = clamp(lineAlpha * outerFade * pulse, 0.0, 0.72);
        if (finalAlpha <= 0.004) discard;

        gl_FragColor = vec4(col, finalAlpha);
      }
    `,
  }));

  const gridGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  gridGeo.rotateX(-Math.PI / 2);
  const gridMesh = new THREE.Mesh(gridGeo, gridMat);
  gridMesh.name = 'build-grid-plane';
  gridMesh.position.set(12, 0.014, 8.5);
  gridMesh.scale.set(50, 1, 44);
  gridMesh.renderOrder = 2;
  gridMesh.userData.sharedGeo = true;
  gridMesh.userData.sharedMat = true;
  group.add(gridMesh);

  /* ==========================================================================
   *  2. Persistent Reusable Hover Tile Reticle (zero allocation per move)
   * ========================================================================== */
  const hoverGroup = new THREE.Group();
  hoverGroup.name = 'build-hover-reticle';
  hoverGroup.visible = false;

  const hoverFillMat = trackMat(new THREE.MeshBasicMaterial({
    color: COLOR_CYAN,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const hoverBarMat = trackMat(new THREE.MeshBasicMaterial({
    color: COLOR_CYAN,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  }));

  const hoverFillGeo = trackGeo(new THREE.PlaneGeometry(0.94, 0.94));
  hoverFillGeo.rotateX(-Math.PI / 2);
  const hoverFillMesh = new THREE.Mesh(hoverFillGeo, hoverFillMat);
  hoverFillMesh.position.y = 0.020;
  hoverFillMesh.renderOrder = 4;
  hoverGroup.add(hoverFillMesh);

  // Crisp 4-corner L-brackets framing the 1x1 hovered tile
  const cornerLen = 0.26, cornerThick = 0.042, cornerH = 0.036;
  const hBarGeo = trackGeo(new THREE.BoxGeometry(cornerLen, cornerH, cornerThick));
  const vBarGeo = trackGeo(new THREE.BoxGeometry(cornerThick, cornerH, cornerLen));
  const half = 0.48;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const hb = new THREE.Mesh(hBarGeo, hoverBarMat);
      hb.position.set(sx * (half - cornerLen * 0.5), 0.028, sz * half);
      hb.renderOrder = 5;
      const vb = new THREE.Mesh(vBarGeo, hoverBarMat);
      vb.position.set(sx * half, 0.028, sz * (half - cornerLen * 0.5));
      vb.renderOrder = 5;
      hoverGroup.add(hb, vb);
    }
  }
  // Hairline outer perimeter square
  const hoverEdgePts = [
    -0.5, 0.024, -0.5,  0.5, 0.024, -0.5,
     0.5, 0.024, -0.5,  0.5, 0.024,  0.5,
     0.5, 0.024,  0.5, -0.5, 0.024,  0.5,
    -0.5, 0.024,  0.5, -0.5, 0.024, -0.5,
  ];
  const hoverEdgeGeo = trackGeo(new THREE.BufferGeometry());
  hoverEdgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(hoverEdgePts, 3));
  const hoverLineMat = trackMat(new THREE.LineBasicMaterial({
    color: COLOR_CYAN,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  }));
  const hoverEdgeLine = new THREE.LineSegments(hoverEdgeGeo, hoverLineMat);
  hoverEdgeLine.renderOrder = 5;
  hoverGroup.add(hoverEdgeLine);
  group.add(hoverGroup);

  /* ==========================================================================
   *  3. Dynamic Signature-Cached Sub-Layers (Ghosts, Selection, Belts, Arcs, Validation)
   * ========================================================================== */
  const ghostGroup = new THREE.Group();
  ghostGroup.name = 'build-ghosts';
  const selectionGroup = new THREE.Group();
  selectionGroup.name = 'build-selection';
  const beltGroup = new THREE.Group();
  beltGroup.name = 'build-belt-preview';
  const sendGroup = new THREE.Group();
  sendGroup.name = 'build-send-links';
  const validationGroup = new THREE.Group();
  validationGroup.name = 'build-validation';
  group.add(ghostGroup, selectionGroup, beltGroup, sendGroup, validationGroup);

  // Shared unit geometries for repeated lightweight accents (chevron arrows, beads, rings)
  const chevronGeo = trackGeo((() => {
    // Sleek 3D directional chevron arrow pointing toward +Z (south) in XZ plane
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.28);
    shape.lineTo(0.24, -0.06);
    shape.lineTo(0.11, -0.06);
    shape.lineTo(0.11, -0.24);
    shape.lineTo(-0.11, -0.24);
    shape.lineTo(-0.11, -0.06);
    shape.lineTo(-0.24, -0.06);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.028, bevelEnabled: false });
    g.rotateX(Math.PI / 2); // Shape +Y maps to +Z, extrusion depth along -Y
    g.translate(0, 0.028, 0);
    return g;
  })());

  const beadGeo = trackGeo(new THREE.OctahedronGeometry(0.085, 0));
  const ringUnitGeo = trackGeo((() => {
    const g = new THREE.RingGeometry(0.32, 0.44, 24);
    g.rotateX(-Math.PI / 2);
    return g;
  })());

  // Dynamic animated references refreshed only on rebuild
  let animatedSendArcs = []; // [{ curve, beads: [Mesh, ...], speed }]
  let animatedValMats = [];  // [{ mat, baseOpacity, isError, phase }]
  let animatedGhostMats = []; // [{ mat, baseOpacity }]
  let animatedBeltMats = [];  // [{ mat, baseOpacity }]

  // Helpers for building crisp 3D holographic boxes/edges inside dynamic groups
  function addHoloBox(parent, cx, cy, cz, sx, sy, sz, colorHex, fillOpacity, edgeOpacity) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    const fm = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: fillOpacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(g, fm);
    m.position.set(cx, cy, cz);
    m.renderOrder = 6;
    parent.add(m);
    animatedGhostMats.push({ mat: fm, baseOpacity: fillOpacity });

    if (edgeOpacity > 0) {
      const eg = new THREE.EdgesGeometry(g);
      const lm = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: edgeOpacity,
        depthWrite: false,
      });
      const lines = new THREE.LineSegments(eg, lm);
      lines.position.set(cx, cy, cz);
      lines.renderOrder = 7;
      parent.add(lines);
    }
    return m;
  }

  function addFloorOutline(parent, x1, z1, x2, z2, y, colorHex, opacity) {
    const pts = [
      x1, y, z1,  x2, y, z1,
      x2, y, z1,  x2, y, z2,
      x2, y, z2,  x1, y, z2,
      x1, y, z2,  x1, y, z1,
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const m = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const line = new THREE.LineSegments(g, m);
    line.renderOrder = 7;
    parent.add(line);
    return line;
  }

  function addFacingArrow(parent, cx, y, cz, yaw, colorHex, scale = 1.0) {
    const m = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(chevronGeo, m);
    mesh.userData.sharedGeo = true;
    mesh.position.set(cx, y, cz);
    mesh.rotation.y = yaw;
    mesh.scale.setScalar(scale);
    mesh.renderOrder = 8;
    parent.add(mesh);
    return mesh;
  }

  // Build 3D translucent floor + cutaway wall preview for a room or hallway ghost
  function addStructureGhost(parent, ghostObj, isHall, ox, oy) {
    const col = ghostColorHex(ghostObj);
    const ok = ghostObj.ok !== false && !(ghostObj.v && ghostObj.v.ok === false);
    const fillOp = ok ? 0.16 : 0.14;
    const wallOp = ok ? 0.14 : 0.11;
    const edgeOp = ok ? 0.90 : 0.88;
    const wallH = isHall ? 1.24 : 1.48;
    const southH = 0.42;
    const wallT = 0.14;

    const rawRects = Array.isArray(ghostObj.rects) && ghostObj.rects.length ? ghostObj.rects : [ghostObj];
    for (const rr of rawRects) {
      const r = normRectLocal(rr, ox, oy, !!ghostObj.local);
      if (!r) continue;
      const w = r.x2 - r.x1, d = r.z2 - r.z1;
      if (w <= 0 || d <= 0) continue;
      const cx = (r.x1 + r.x2) * 0.5, cz = (r.z1 + r.z2) * 0.5;

      // Translucent extruded deck slab
      addHoloBox(parent, cx, 0.045, cz, w, 0.05, d, col, fillOp, edgeOp);

      // Cutaway 3D holographic perimeter walls (tall N/W/E, low cutaway S so interior reads cleanly)
      addHoloBox(parent, cx, 0.07 + wallH * 0.5, r.z1 - wallT * 0.5, w + wallT * 2, wallH, wallT, col, wallOp, edgeOp * 0.8);
      addHoloBox(parent, r.x1 - wallT * 0.5, 0.07 + wallH * 0.5, cz, wallT, wallH, d, col, wallOp, edgeOp * 0.72);
      addHoloBox(parent, r.x2 + wallT * 0.5, 0.07 + wallH * 0.5, cz, wallT, wallH, d, col, wallOp, edgeOp * 0.72);
      addHoloBox(parent, cx, 0.07 + southH * 0.5, r.z2 + wallT * 0.5, w + wallT * 2, southH, wallT, col, wallOp, edgeOp * 0.85);

      // 4 glowing corner vertical beacon posts
      const postGeo = new THREE.BoxGeometry(0.10, wallH + 0.14, 0.10);
      const postMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.78, depthWrite: false });
      for (const [px, pz, ph] of [
        [r.x1, r.z1, wallH],
        [r.x2, r.z1, wallH],
        [r.x1, r.z2, southH],
        [r.x2, r.z2, southH],
      ]) {
        const pm = new THREE.Mesh(postGeo, postMat);
        pm.position.set(px, 0.07 + ph * 0.5, pz);
        pm.scale.y = (ph + 0.06) / (wallH + 0.14);
        pm.renderOrder = 8;
        pm.userData.sharedGeo = true;
        pm.userData.sharedMat = true;
        parent.add(pm);
      }
      // Attach cleanup ownership on first corner post via a dedicated holder mesh? Better: track per rebuild cleanly!
      const cleanupHolder = new THREE.Mesh(postGeo, postMat);
      cleanupHolder.visible = false;
      parent.add(cleanupHolder);
    }
  }

  // Build 3D translucent prop volume + directional facing arrow
  function addPropGhostMesh(parent, propObj, ox, oy) {
    const r = normRectLocal(propObj, ox, oy, !!propObj.local);
    if (!r) return;
    const col = ghostColorHex(propObj);
    const w = r.x2 - r.x1, d = r.z2 - r.z1;
    const cx = (r.x1 + r.x2) * 0.5, cz = (r.z1 + r.z2) * 0.5;
    const yBase = propObj.mount === 'surface' ? 0.56 : 0.025;
    const isFlat = !!propObj.flat || propObj.block === false;
    const hBox = isFlat ? 0.10 : (w >= 2 && d >= 2 ? 1.18 : 0.88);
    const inset = 0.06;

    addHoloBox(
      parent,
      cx, yBase + hBox * 0.5, cz,
      Math.max(0.2, w - inset), hBox, Math.max(0.2, d - inset),
      col, 0.22, 0.94
    );
    addFloorOutline(parent, r.x1, r.z1, r.x2, r.z2, 0.028, col, 0.92);

    // Facing chevron arrow respecting r (quarter-turns clockwise, r=0 faces +Z south)
    const rot = Number.isFinite(propObj.r) ? ((propObj.r | 0) & 3) : 0;
    const yaw = -rot * Math.PI * 0.5;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const arrowOff = Math.min(w, d) * 0.5 + 0.24;
    addFacingArrow(parent, cx + fx * arrowOff, yBase + 0.04, cz + fz * arrowOff, yaw, col, 0.88);
  }

  function rebuildGhosts(buildState, ox, oy) {
    disposeSubtree(ghostGroup);
    animatedGhostMats = [];
    if (!buildState) return;

    if (buildState.roomGhost) {
      addStructureGhost(ghostGroup, buildState.roomGhost, false, ox, oy);
    }
    if (buildState.hallGhost) {
      addStructureGhost(ghostGroup, buildState.hallGhost, true, ox, oy);
    }
    if (buildState.propGhost) {
      addPropGhostMesh(ghostGroup, buildState.propGhost, ox, oy);
    }
    if (buildState.clipGhost) {
      const clip = buildState.clipGhost;
      const col = ghostColorHex(clip);
      const baseX = Number.isFinite(clip.x) ? clip.x : (Number.isFinite(clip.originX) ? clip.originX : 0);
      const baseY = Number.isFinite(clip.y) ? clip.y : (Number.isFinite(clip.originY) ? clip.originY : 0);
      const cr = normRectLocal(clip, ox, oy, !!clip.local);
      if (cr) {
        addFloorOutline(ghostGroup, cr.x1, cr.z1, cr.x2, cr.z2, 0.032, col, 0.92);
        addHoloBox(
          ghostGroup,
          (cr.x1 + cr.x2) * 0.5, 0.035, (cr.z1 + cr.z2) * 0.5,
          cr.x2 - cr.x1, 0.03, cr.z2 - cr.z1,
          col, 0.10, 0
        );
      }
      const nodes = Array.isArray(clip.nodes) ? clip.nodes : (Array.isArray(clip.props) ? clip.props : []);
      const isRel = clip.relative !== false && Number.isFinite(clip.x) && Number.isFinite(clip.y);
      for (const n of nodes) {
        if (!n) continue;
        const nx = (isRel && !n.absolute ? baseX + (n.x || 0) : (n.x || 0));
        const ny = (isRel && !n.absolute ? baseY + (n.y || 0) : (n.y || 0));
        addPropGhostMesh(ghostGroup, {
          x: nx, y: ny, w: n.w || 1, h: n.h || 1, r: n.r || 0,
          ok: clip.ok, warn: clip.warn, local: clip.local,
        }, ox, oy);
      }
      const cBelts = Array.isArray(clip.belts) ? clip.belts : [];
      for (const b of cBelts) {
        if (!b) continue;
        const bx = (isRel && !b.absolute ? baseX + (b.x || 0) : (b.x || 0)) - (clip.local ? 0 : ox);
        const bz = (isRel && !b.absolute ? baseY + (b.y || 0) : (b.y || 0)) - (clip.local ? 0 : oy);
        const dir = b.dir || b.d || 'E';
        addHoloBox(ghostGroup, bx + 0.5, 0.04, bz + 0.5, 0.78, 0.035, 0.78, col, 0.22, 0.75);
        addFacingArrow(ghostGroup, bx + 0.5, 0.06, bz + 0.5, DIR_YAW[dir] ?? 0, col, 0.78);
      }
    }
  }

  function rebuildSelection(buildState, ox, oy) {
    disposeSubtree(selectionGroup);
    if (!buildState) return;
    const geo = buildState.geo;

    // 1. Selected room highlight (crisp amber perimeter rail + corner beacon posts)
    if (buildState.selectedRoomId && geo) {
      const rid = buildState.selectedRoomId;
      let rects = [];
      if (Array.isArray(geo.allRects)) {
        rects = geo.allRects.filter(r => r && r.z === rid);
      }
      if (!rects.length && geo.zones && geo.zones[rid]) {
        rects = [geo.zones[rid]];
      }
      for (const r of rects) {
        const x1 = r.x1, z1 = r.y1, x2 = r.x2 + 1, z2 = r.y2 + 1;
        const w = x2 - x1, d = z2 - z1;
        const cx = (x1 + x2) * 0.5, cz = (z1 + z2) * 0.5;
        // Subtle floor highlight & crisp perimeter rail
        const fg = new THREE.PlaneGeometry(w, d);
        fg.rotateX(-Math.PI / 2);
        const fm = new THREE.MeshBasicMaterial({
          color: COLOR_AMBER, transparent: true, opacity: 0.08, depthWrite: false,
        });
        const fmesh = new THREE.Mesh(fg, fm);
        fmesh.position.set(cx, 0.022, cz);
        fmesh.renderOrder = 4;
        selectionGroup.add(fmesh);

        addFloorOutline(selectionGroup, x1, z1, x2, z2, 0.032, COLOR_AMBER, 0.95);
        addFloorOutline(selectionGroup, x1 + 0.08, z1 + 0.08, x2 - 0.08, z2 - 0.08, 0.032, COLOR_AMBER, 0.45);

        // 4 glowing vertical corner posts
        for (const [px, pz] of [[x1, z1], [x2, z1], [x1, z2], [x2, z2]]) {
          const pg = new THREE.BoxGeometry(0.10, 0.68, 0.10);
          const pm = new THREE.MeshBasicMaterial({ color: COLOR_AMBER, transparent: true, opacity: 0.78, depthWrite: false });
          const post = new THREE.Mesh(pg, pm);
          post.position.set(px, 0.36, pz);
          post.renderOrder = 7;
          selectionGroup.add(post);
        }
      }
    }

    // 2. Selected prop highlights (supports IDs resolved via geo.props OR direct prop objects)
    const selProps = buildState.selectedPropIds;
    if (selProps) {
      const list = Array.isArray(selProps) ? selProps : (typeof selProps[Symbol.iterator] === 'function' ? [...selProps] : []);
      const propMap = new Map();
      if (geo && Array.isArray(geo.props)) {
        for (const p of geo.props) if (p && p.id != null) propMap.set(p.id, p);
      }
      for (const item of list) {
        let r = null;
        if (typeof item === 'string' || typeof item === 'number') {
          const lp = propMap.get(item);
          if (lp) r = { x1: lp.x, z1: lp.y, x2: lp.x + (lp.w || 1), z2: lp.y + (lp.h || 1) };
        } else if (item && typeof item === 'object') {
          r = normRectLocal(item, ox, oy, !!item.local);
        }
        if (!r) continue;
        const pad = 0.05;
        const x1 = r.x1 - pad, z1 = r.z1 - pad, x2 = r.x2 + pad, z2 = r.z2 + pad;
        addFloorOutline(selectionGroup, x1, z1, x2, z2, 0.036, COLOR_CYAN, 0.96);

        // Glowing corner vertical brackets
        for (const [px, pz] of [[x1, z1], [x2, z1], [x1, z2], [x2, z2]]) {
          const bg = new THREE.BoxGeometry(0.065, 0.26, 0.065);
          const bm = new THREE.MeshBasicMaterial({ color: COLOR_CYAN, transparent: true, opacity: 0.85, depthWrite: false });
          const post = new THREE.Mesh(bg, bm);
          post.position.set(px, 0.15, pz);
          post.renderOrder = 8;
          selectionGroup.add(post);
        }
      }
    }

    // 3. Drag marquee selectBox
    if (buildState.selectBox) {
      const sb = normRectLocal(buildState.selectBox, ox, oy, !!buildState.selectBox.local);
      if (sb) {
        const w = Math.max(0.1, sb.x2 - sb.x1);
        const d = Math.max(0.1, sb.z2 - sb.z1);
        const cx = (sb.x1 + sb.x2) * 0.5, cz = (sb.z1 + sb.z2) * 0.5;
        const g = new THREE.BoxGeometry(w, 0.14, d);
        const fm = new THREE.MeshBasicMaterial({
          color: COLOR_CYAN, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide,
        });
        const m = new THREE.Mesh(g, fm);
        m.position.set(cx, 0.09, cz);
        m.renderOrder = 6;
        selectionGroup.add(m);

        const eg = new THREE.EdgesGeometry(g);
        const lm = new THREE.LineBasicMaterial({ color: COLOR_CYAN, transparent: true, opacity: 0.95, depthWrite: false });
        const lines = new THREE.LineSegments(eg, lm);
        lines.position.set(cx, 0.09, cz);
        lines.renderOrder = 7;
        selectionGroup.add(lines);
      }
    }
  }

  function rebuildBelts(buildState, ox, oy) {
    disposeSubtree(beltGroup);
    animatedBeltMats = [];
    if (!buildState || !buildState.beltPreview) return;

    const bp = buildState.beltPreview;
    const rawTiles = Array.isArray(bp)
      ? bp
      : (Array.isArray(bp.tiles) ? bp.tiles : (Array.isArray(bp.path) ? bp.path : []));
    if (!rawTiles.length) return;

    const ok = bp.ok !== false;
    const col = bp.color != null ? new THREE.Color(bp.color).getHex() : (ok ? COLOR_GREEN : COLOR_RED);
    const isLocal = !!bp.local;

    const padMat = new THREE.MeshBasicMaterial({
      color: col, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide,
    });
    const arrowMat = new THREE.MeshBasicMaterial({
      color: col, transparent: true, opacity: 0.90, depthWrite: false,
    });
    animatedBeltMats.push({ mat: padMat, baseOpacity: 0.24 });
    animatedBeltMats.push({ mat: arrowMat, baseOpacity: 0.90 });

    const padGeo = new THREE.BoxGeometry(0.80, 0.036, 0.80);
    // Track padGeo/padMat/arrowMat ownership via hidden holder so disposeSubtree cleans them once
    const holderA = new THREE.Mesh(padGeo, padMat);
    holderA.visible = false;
    beltGroup.add(holderA);
    const holderB = new THREE.Mesh(chevronGeo, arrowMat);
    holderB.userData.sharedGeo = true;
    holderB.visible = false;
    beltGroup.add(holderB);

    for (const tile of rawTiles) {
      const pt = normTileLocal(tile, ox, oy, isLocal);
      if (!pt) continue;
      const dir = (tile && (tile.dir || tile.d)) || 'E';
      const cx = pt.x + 0.5, cz = pt.z + 0.5;

      const pad = new THREE.Mesh(padGeo, padMat);
      pad.userData.sharedGeo = true;
      pad.userData.sharedMat = true;
      pad.position.set(cx, 0.036, cz);
      pad.renderOrder = 6;
      beltGroup.add(pad);

      const arrow = new THREE.Mesh(chevronGeo, arrowMat);
      arrow.userData.sharedGeo = true;
      arrow.userData.sharedMat = true;
      arrow.position.set(cx, 0.056, cz);
      arrow.rotation.y = DIR_YAW[dir] ?? 0;
      arrow.scale.setScalar(0.82);
      arrow.renderOrder = 7;
      beltGroup.add(arrow);
    }
  }

  function rebuildSendLinks(buildState, ox, oy) {
    disposeSubtree(sendGroup);
    animatedSendArcs = [];
    if (!buildState || !Array.isArray(buildState.sendLinks) || !buildState.sendLinks.length) return;

    for (const link of buildState.sendLinks) {
      if (!link) continue;
      const isLocal = !!link.local;
      const dx = isLocal ? 0 : ox;
      const dz = isLocal ? 0 : oy;
      let ax, az, bx, bz;

      if (link.from && link.to) {
        const fw = Number.isFinite(link.from.w) ? link.from.w : 1;
        const fh = Number.isFinite(link.from.h) ? link.from.h : 1;
        const tw = Number.isFinite(link.to.w) ? link.to.w : 1;
        const th = Number.isFinite(link.to.h) ? link.to.h : 1;
        ax = (link.from.x || 0) + fw * 0.5 - dx;
        az = (link.from.y || 0) + fh * 0.5 - dz;
        bx = (link.to.x || 0) + tw * 0.5 - dx;
        bz = (link.to.y || 0) + th * 0.5 - dz;
      } else if (Number.isFinite(link.x1) && Number.isFinite(link.y1) && Number.isFinite(link.x2) && Number.isFinite(link.y2)) {
        ax = link.x1 + 0.5 - dx;
        az = link.y1 + 0.5 - dz;
        bx = link.x2 + 0.5 - dx;
        bz = link.y2 + 0.5 - dz;
      } else {
        continue;
      }

      const dist = Math.hypot(bx - ax, bz - az);
      if (dist < 0.1) continue;
      const isLive = link.live !== false && link.ok !== false;
      const colHex = link.color != null
        ? new THREE.Color(link.color).getHex()
        : (isLive ? COLOR_GREEN : COLOR_RED);

      const yEnd = 0.42;
      const yPeak = clamp(0.95 + dist * 0.12, 1.05, 2.75);
      const p0 = new THREE.Vector3(ax, yEnd, az);
      const p1 = new THREE.Vector3((ax + bx) * 0.5, yPeak, (az + bz) * 0.5);
      const p2 = new THREE.Vector3(bx, yEnd, bz);
      const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
      const pts = curve.getPoints(28);

      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineDashedMaterial({
        color: colHex,
        dashSize: 0.34,
        gapSize: 0.18,
        transparent: true,
        opacity: isLive ? 0.88 : 0.78,
        depthWrite: false,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      line.computeLineDistances();
      line.renderOrder = 8;
      sendGroup.add(line);

      // Endpoint anchor rings on Outbox & Inbox
      const ringMat = new THREE.MeshBasicMaterial({
        color: colHex, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide,
      });
      const rA = new THREE.Mesh(ringUnitGeo, ringMat);
      rA.userData.sharedGeo = true;
      rA.position.set(ax, 0.04, az);
      rA.scale.setScalar(1.35);
      rA.renderOrder = 7;
      const rB = new THREE.Mesh(ringUnitGeo, ringMat);
      rB.userData.sharedGeo = true;
      rB.userData.sharedMat = true;
      rB.position.set(bx, 0.04, bz);
      rB.scale.setScalar(1.35);
      rB.renderOrder = 7;
      sendGroup.add(rA, rB);

      // Animated traveling transfer beads marching from Outbox -> Inbox
      const beadCount = clamp(Math.round(dist / 3.5), 2, 4);
      const beads = [];
      const beadMat = new THREE.MeshBasicMaterial({
        color: colHex, transparent: true, opacity: 0.95, depthWrite: false,
      });
      for (let i = 0; i < beadCount; i++) {
        const bm = new THREE.Mesh(beadGeo, beadMat);
        bm.userData.sharedGeo = true;
        if (i > 0) bm.userData.sharedMat = true;
        bm.renderOrder = 9;
        sendGroup.add(bm);
        beads.push(bm);
      }
      animatedSendArcs.push({
        curve,
        beads,
        speed: isLive ? 0.32 : 0.14,
      });
    }
  }

  function rebuildValidation(buildState, ox, oy) {
    disposeSubtree(validationGroup);
    animatedValMats = [];
    if (!buildState || !buildState.validation) return;
    const val = buildState.validation;
    const geo = buildState.geo;

    const propMap = new Map();
    if (geo && Array.isArray(geo.props)) {
      for (const p of geo.props) if (p && p.id != null) propMap.set(p.id, p);
    }

    const markers = [];
    const seen = new Set();

    function pushMarker(cx, cz, radius, isError, explicitColor) {
      const k = `${cx.toFixed(2)},${cz.toFixed(2)},${isError ? 1 : 0}`;
      if (seen.has(k)) return;
      seen.add(k);
      markers.push({
        cx, cz, radius, isError,
        colorHex: explicitColor != null ? new THREE.Color(explicitColor).getHex() : (isError ? COLOR_RED : COLOR_AMBER),
      });
    }

    const isErrObj = (o) => !!(
      o && (
        o.level === 'error' || o.severity === 'error' || o.kind === 'error' ||
        o.blocking === true || o.fatal === true
      )
    );

    if (Array.isArray(val.badTiles)) {
      for (const bt of val.badTiles) {
        const pt = normTileLocal(bt, ox, oy, !!(bt && bt.local));
        if (!pt) continue;
        const isErr = bt && typeof bt === 'object'
          ? (isErrObj(bt) || (bt.level !== 'warn' && bt.level !== 'advice' && bt.severity !== 'warn' && bt.severity !== 'advice' && bt.blocking !== false))
          : true;
        pushMarker(pt.x + 0.5, pt.z + 0.5, 0.52, isErr, bt && bt.color);
      }
    }

    if (Array.isArray(val.badNodes)) {
      for (const bn of val.badNodes) {
        if (!bn) continue;
        const isErr = isErrObj(bn) || (bn.level == null && bn.severity == null);
        const pid = bn.id || bn.propId;
        if (pid != null && propMap.has(pid)) {
          const lp = propMap.get(pid);
          const w = lp.w || 1, h = lp.h || 1;
          pushMarker(lp.x + w * 0.5, lp.y + h * 0.5, Math.max(w, h) * 0.58, isErr, bn.color);
          continue;
        }
        const r = normRectLocal(bn, ox, oy, !!bn.local);
        if (r) {
          const w = r.x2 - r.x1, d = r.z2 - r.z1;
          pushMarker((r.x1 + r.x2) * 0.5, (r.z1 + r.z2) * 0.5, Math.max(w, d) * 0.58, isErr, bn.color);
        }
      }
    }

    if (Array.isArray(val.nags)) {
      for (const nag of val.nags) {
        if (!nag || typeof nag !== 'object') continue;
        const isErr = isErrObj(nag);
        const pid = nag.propId || nag.id;
        if (pid != null && propMap.has(pid)) {
          const lp = propMap.get(pid);
          const w = lp.w || 1, h = lp.h || 1;
          pushMarker(lp.x + w * 0.5, lp.y + h * 0.5, Math.max(w, h) * 0.56, isErr, nag.color);
          continue;
        }
        const pt = normTileLocal(nag.tile || nag, ox, oy, !!nag.local);
        if (pt) pushMarker(pt.x + 0.5, pt.z + 0.5, 0.52, isErr, nag.color);
      }
    }

    for (let i = 0; i < markers.length; i++) {
      const mk = markers[i];
      const ringMat = new THREE.MeshBasicMaterial({
        color: mk.colorHex, transparent: true, opacity: 0.90, depthWrite: false, side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringUnitGeo, ringMat);
      ring.userData.sharedGeo = true;
      ring.position.set(mk.cx, 0.034, mk.cz);
      ring.scale.setScalar(mk.radius * 2.15);
      ring.renderOrder = 8;
      validationGroup.add(ring);

      // Translucent vertical warning aura cylinder
      const cylGeo = new THREE.CylinderGeometry(mk.radius * 0.85, mk.radius * 0.92, 0.54, 16, 1, true);
      const cylMat = new THREE.MeshBasicMaterial({
        color: mk.colorHex, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide,
      });
      const cyl = new THREE.Mesh(cylGeo, cylMat);
      cyl.position.set(mk.cx, 0.29, mk.cz);
      cyl.renderOrder = 7;
      validationGroup.add(cyl);

      animatedValMats.push({ mat: ringMat, baseOpacity: 0.90, isError: mk.isError, phase: i * 0.9 });
      animatedValMats.push({ mat: cylMat, baseOpacity: 0.16, isError: mk.isError, phase: i * 0.9 });
    }
  }

  /* ==========================================================================
   *  Signature Caching + Public Controller API
   * ========================================================================== */
  let lastGridSig = '';
  let lastGhostSig = '';
  let lastSelSig = '';
  let lastBeltSig = '';
  let lastSendSig = '';
  let lastValSig = '';
  let elapsed = 0;

  function sigReplacer(_k, v) {
    if (v instanceof Set) return Array.from(v);
    if (v instanceof Map) return Array.from(v.entries());
    return v;
  }

  function safeSig(val) {
    if (val == null) return '';
    try { return JSON.stringify(val, sigReplacer); } catch (_) { return String(Math.random()); }
  }

  function setVisible(on) {
    group.visible = !!on;
  }

  function update(buildState, dt, _now) {
    const step = (Number.isFinite(dt) && dt > 0 && dt < 1.0) ? dt : 0.016;
    elapsed += step;

    if (!buildState) {
      hoverGroup.visible = false;
      gridUniforms.uHoverXZ.value.set(-9999, -9999);
      if (lastGhostSig) { disposeSubtree(ghostGroup); animatedGhostMats = []; lastGhostSig = ''; }
      if (lastSelSig) { disposeSubtree(selectionGroup); lastSelSig = ''; }
      if (lastBeltSig) { disposeSubtree(beltGroup); animatedBeltMats = []; lastBeltSig = ''; }
      if (lastSendSig) { disposeSubtree(sendGroup); animatedSendArcs = []; lastSendSig = ''; }
      if (lastValSig) { disposeSubtree(validationGroup); animatedValMats = []; lastValSig = ''; }
      return;
    }

    const { ox, oy } = extractOrigin(buildState);

    // 1. Update grid bounds when station geometry changes
    const bounds = computeGeoBounds(buildState.geo);
    const gridSig = `${buildState.geoVer ?? ''}|${bounds.minX},${bounds.maxX},${bounds.minZ},${bounds.maxZ}`;
    if (gridSig !== lastGridSig) {
      lastGridSig = gridSig;
      const margin = 16;
      const spanW = (bounds.maxX - bounds.minX) + margin * 2;
      const spanD = (bounds.maxZ - bounds.minZ) + margin * 2;
      gridMesh.position.set(bounds.centerX, 0.014, bounds.centerZ);
      gridMesh.scale.set(spanW, 1, spanD);
      gridUniforms.uBoundsMin.value.set(bounds.minX, bounds.minZ);
      gridUniforms.uBoundsMax.value.set(bounds.maxX, bounds.maxZ);
    }
    gridUniforms.uTime.value = elapsed;

    // 2. Update hover tile reticle (zero allocations)
    const ht = normTileLocal(buildState.hoverTile, ox, oy, false);
    if (ht) {
      hoverGroup.visible = true;
      hoverGroup.position.set(ht.x + 0.5, 0, ht.z + 0.5);
      gridUniforms.uHoverXZ.value.set(ht.x + 0.5, ht.z + 0.5);
      const tool = buildState.activeTool || '';
      const isWarmTool = tool === 'belt' || tool === 'paint' || tool === 'reclaim' || tool === 'delete';
      const targetHex = tool === 'reclaim' || tool === 'delete' ? COLOR_RED : (isWarmTool ? COLOR_AMBER : COLOR_CYAN);
      hoverFillMat.color.setHex(targetHex);
      hoverBarMat.color.setHex(targetHex);
      hoverLineMat.color.setHex(targetHex);
      const pulse = 0.80 + 0.20 * Math.sin(elapsed * 4.2);
      hoverFillMat.opacity = 0.11 * pulse;
      hoverBarMat.opacity = 0.78 + 0.22 * pulse;
    } else {
      hoverGroup.visible = false;
      gridUniforms.uHoverXZ.value.set(-9999, -9999);
    }

    // 3. Rebuild ghosts only when changed
    const ghostSig = `${ox},${oy}|${safeSig(buildState.roomGhost)}|${safeSig(buildState.hallGhost)}|${safeSig(buildState.propGhost)}|${safeSig(buildState.clipGhost)}`;
    if (ghostSig !== lastGhostSig) {
      lastGhostSig = ghostSig;
      rebuildGhosts(buildState, ox, oy);
    }

    // 4. Rebuild selection & marquee box only when changed
    const selSig = `${buildState.geoVer ?? ''}|${ox},${oy}|${buildState.selectedRoomId ?? ''}|${safeSig(buildState.selectedPropIds)}|${safeSig(buildState.selectBox)}`;
    if (selSig !== lastSelSig) {
      lastSelSig = selSig;
      rebuildSelection(buildState, ox, oy);
    }

    // 5. Rebuild belt preview only when changed
    const beltSig = `${ox},${oy}|${safeSig(buildState.beltPreview)}`;
    if (beltSig !== lastBeltSig) {
      lastBeltSig = beltSig;
      rebuildBelts(buildState, ox, oy);
    }

    // 6. Rebuild sendTo links only when changed
    const sendSig = `${ox},${oy}|${safeSig(buildState.sendLinks)}`;
    if (sendSig !== lastSendSig) {
      lastSendSig = sendSig;
      rebuildSendLinks(buildState, ox, oy);
    }

    // 7. Rebuild validation markers only when changed
    const valSig = `${buildState.geoVer ?? ''}|${ox},${oy}|${safeSig(buildState.validation)}`;
    if (valSig !== lastValSig) {
      lastValSig = valSig;
      rebuildValidation(buildState, ox, oy);
    }

    // 8. Lightweight per-frame animations (beads, pulses, breath)
    const ghostBreath = 0.85 + 0.15 * Math.sin(elapsed * 3.4);
    for (let i = 0; i < animatedGhostMats.length; i++) {
      animatedGhostMats[i].mat.opacity = animatedGhostMats[i].baseOpacity * ghostBreath;
    }

    const beltBreath = 0.82 + 0.18 * Math.sin(elapsed * 5.0);
    for (let i = 0; i < animatedBeltMats.length; i++) {
      animatedBeltMats[i].mat.opacity = animatedBeltMats[i].baseOpacity * beltBreath;
    }

    for (let i = 0; i < animatedSendArcs.length; i++) {
      const arc = animatedSendArcs[i];
      const n = arc.beads.length;
      for (let j = 0; j < n; j++) {
        const t = (elapsed * arc.speed + j / n) % 1.0;
        arc.curve.getPoint(t, arc.beads[j].position);
        const s = 0.75 + 0.35 * Math.sin(t * Math.PI);
        arc.beads[j].scale.setScalar(s);
      }
    }

    for (let i = 0; i < animatedValMats.length; i++) {
      const vm = animatedValMats[i];
      const freq = vm.isError ? 6.2 : 2.8;
      const pulse = 0.55 + 0.45 * Math.sin(elapsed * freq + vm.phase);
      vm.mat.opacity = vm.baseOpacity * (0.55 + 0.45 * pulse);
    }
  }

  function dispose() {
    disposeSubtree(ghostGroup);
    disposeSubtree(selectionGroup);
    disposeSubtree(beltGroup);
    disposeSubtree(sendGroup);
    disposeSubtree(validationGroup);
    animatedSendArcs = [];
    animatedValMats = [];
    animatedGhostMats = [];
    animatedBeltMats = [];

    for (const g of sharedGeos) {
      try { g.dispose(); } catch (_) {}
    }
    for (const m of sharedMats) {
      try { m.dispose(); } catch (_) {}
    }
    sharedGeos.length = 0;
    sharedMats.length = 0;
  }

  return { group, setVisible, update, dispose };
}
