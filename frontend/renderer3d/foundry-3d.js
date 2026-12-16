// Revenue workshops are a read-only apron around the user's blueprint. Building,
// saving and pathfinding only see the original rooms, props and crew.
const lanes = [
  ['dropship', 'Dropship'], ['pod', 'Print'], ['affiliate', 'Affiliate'],
  ['arbitrage', 'Arbitrage'], ['marketing', 'Marketing'],
];
const lamps = { running: 0x42f6f3, blocked: 0xff6347, review: 0xffbd4f, idle: 0x647b91 };
const steel = 0x415364, graphite = 0x192733, black = 0x0a141d, zinc = 0x8396a3;
const brass = 0xe99932, cream = 0xffe4a2, blue = 0x73deeb;
const enamel = { dropship: 0xe86d29, pod: 0xdb5983, affiliate: 0x8d8ae6,
  arbitrage: 0x39c2af, marketing: 0xeeb048 };
const depth = 4.25, gap = 0.7;
const cartCenter = (side, bounds) => -side * bounds.width * .23;

export function planFoundry(b) {
  // Flank the main hall with two banks of machinery. On an already wide
  // blueprint move the banks to the long walls. Never reflow the building
  // under the user when an inspector opens or the viewport changes size.
  const flanked = b.width < b.depth + 12;
  const width = 5.65, pitch = (flanked ? depth : width) + .24;
  const offset = ((flanked ? b.width + width : b.depth + depth) / 2) + gap;
  const bays = lanes.map(([id, title], index) => {
    const side = index < 3 ? -1 : 1;
    const along = (index < 3 ? index - 1 : index === 3 ? -1 : 1) * pitch;
    return {
      id, title, index, side, flanked, width, depth,
      x: b.centerX + (flanked ? side * offset : along),
      z: b.centerZ + (flanked ? along : side * offset),
    };
  });
  const breadth = flanked ? 2 * offset + width : Math.max(b.width, 3 * pitch);
  const length = flanked ? Math.max(b.depth, 3 * pitch) : 2 * offset + depth;
  return { bays, flanked, offset, bounds: { ...b, width: breadth, depth: length,
    minX: b.centerX - breadth / 2, maxX: b.centerX + breadth / 2,
    minZ: b.centerZ - length / 2, maxZ: b.centerZ + length / 2 } };
}

// A specialist and a lead may share a lane. Prioritise the person who needs
// attention, then running work. Never manufacture a person for an empty bay.
export function operatorForLane(operations, lane) {
  const priority = { blocked: 4, review: 3, running: 2, idle: 1 };
  let agent = null, best = -1;
  for (const a of operations?.agents || []) {
    if (!a?.id || a.lane !== lane) continue;
    if (a.id === operations.selectedId) return a;
    const n = priority[a.status] || 0;
    if (n > best) { best = n; agent = a; }
  }
  return agent;
}

// A single light-baked yard atlas, centred in world space. Paint contact
// shadows and fixture spill here instead of adding point lights per bay.
function concreteMap(THREE, base, bounds, bays) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  const tile = ctx.createImageData(512, 512);
  let seed = 153;
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const k = (y * 512 + x) * 4;
      const seam = Math.min(x % 128, y % 128);
      const value = 21 + (seed >>> 28) + (seam < 2 ? -16 : seam === 2 ? 9 : 0)
        + (Math.floor(y / 128) + Math.floor(x / 128)) % 3 * 2;
      tile.data[k] = value;
      tile.data[k + 1] = value + 4;
      tile.data[k + 2] = value + 8;
      tile.data[k + 3] = 255;
    }
  }
  ctx.putImageData(tile, 0, 0);
  for (let y = 0; y < 512; y += 128) for (let x = 0; x < 512; x += 128) {
    ctx.fillStyle = '#101820';
    for (const i of [8, 120]) for (const j of [8, 120]) ctx.fillRect(x + i, y + j, 2, 2);
    ctx.fillStyle = '#526271';
    ctx.fillRect(x + 120, y + 116, 14, 1);
    ctx.fillRect(x + 116, y + 120, 1, 14);
  }
  const yard = document.createElement('canvas');
  yard.width = yard.height = 1536;
  const c = yard.getContext('2d');
  if (!c) return null;
  const span = Math.max(bounds.width, bounds.depth, 24) + 26;
  const scale = yard.width / span;
  c.translate(yard.width / 2, yard.height / 2);
  c.scale(scale, scale);
  for (let x = -span/2; x < span/2; x += 10) for (let z = -span/2; z < span/2; z += 10)
    c.drawImage(cv, x, z, 10, 10);

  function pool(x, z, radius, color) {
    const g = c.createRadialGradient(x, z, 0, x, z, radius);
    g.addColorStop(0, color);
    g.addColorStop(1, '#00000000');
    c.fillStyle = g;
    c.fillRect(x-radius, z-radius, radius*2, radius*2);
  }
  c.globalCompositeOperation = 'lighter';
  for (const s of [-1, 1]) {
    const track = s * (bounds.width / 2 + 3.9);
    for (let i = -13; i <= 13; i += 2) pool(track + s * .86, i * 3.2, 2.75, '#d57a23a0');
    const line = s * (bounds.depth / 2 + 2.25);
    for (let x = -bounds.width / 2; x < bounds.width / 2; x += 6)
      pool(x, line, 2.5, '#4db5d34a');
    for (let x = -base.width / 2; x < base.width / 2; x += 4)
      pool(x, s * (base.depth / 2 + .45), 2.3, '#69d7f638');
    const cart = cartCenter(s, bounds);
    for (const end of [-1, 1]) pool(cart + end * 2, line, 2.4, '#ea8a3099');
    c.fillStyle = '#c37e3455';
    for (let i = -4; i <= 4; i++) c.fillRect(cart + i * .52, line + s * 1.16, .35, .09);
  }
  for (const bay of bays) {
    const x = bay.x - base.centerX, z = bay.z - base.centerZ;
    pool(x + (bay.flanked ? bay.side * bay.width / 2 : 0),
      z + (bay.flanked ? 0 : bay.side * bay.depth / 2), 3, '#ffb04b57');
  }
  c.globalCompositeOperation = 'source-over';
  c.shadowColor = '#00040bea';
  c.shadowBlur = scale * .8;
  c.fillStyle = '#030810';
  c.fillRect(-base.width/2, -base.depth/2, base.width, base.depth);
  for (const b of bays)
    c.fillRect(b.x - base.centerX - b.width/2, b.z - base.centerZ - depth/2, b.width, depth);
  c.shadowBlur = 0;
  const fade = c.createRadialGradient(0, 0, .19 * span, 0, 0, .5 * span);
  fade.addColorStop(0, '#06090f00');
  fade.addColorStop(.72, '#06090f9b');
  fade.addColorStop(1, '#06090f');
  c.fillStyle = fade;
  c.fillRect(-span/2, -span/2, span, span);

  const texture = new THREE.CanvasTexture(yard);
  const repeat = 768 / span;
  texture.repeat.set(repeat, repeat);
  texture.offset.set((1 - repeat) / 2, (1 - repeat) / 2);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// A shallow rolled edge catches the room lights without subdividing each
// cuboid. All instanced machine parts share this one tangent-space normal.
function panelNormal(THREE) {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  function slope(i) {
    const edge = Math.min(i, size - 1 - i);
    return [.68, .36, .12][edge] * (i < size/2 ? -1 : 1) || 0;
  }
  for (let i = 0; i < size * size; i++) {
    const x = slope(i % size), y = slope(Math.floor(i / size));
    data[i*4] = 128 + x * 127;
    data[i*4+1] = 128 + y * 127;
    data[i*4+2] = 128 + Math.sqrt(1 - x*x - y*y) * 127;
    data[i*4+3] = 255;
  }
  const map = new THREE.DataTexture(data, size, size);
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Bake local ambient occlusion and task light pools into the common bench
// floor. This keeps mobile and lite mode on the same small light budget.
function bayFloor(THREE, bays) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 384;
  const c = cv.getContext('2d');
  if (!c) return null;
  c.fillStyle = '#48535c';
  c.fillRect(0, 0, cv.width, cv.height);
  for (let x = 0; x < 512; x += 64) for (let z = 0; z < 384; z += 64) {
    c.strokeStyle = '#25313d';
    c.strokeRect(x, z, 64, 64);
    c.fillStyle = '#748795';
    c.fillRect(x + 4, z + 4, 2, 2);
    c.fillRect(x + 58, z + 58, 2, 2);
  }
  for (const x of [62,450]) {
    const lamp = c.createRadialGradient(x, 40, 0, x, 40, 175);
    lamp.addColorStop(0, '#ffb154c9');
    lamp.addColorStop(.43, '#faa63b73');
    lamp.addColorStop(1, '#ffffff00');
    c.fillStyle = lamp; c.fillRect(0, 0, 512, 245);
    c.fillStyle = '#1c2938';
    for (let j = 0; j < 8; j++) c.fillRect(x - 19, 250 + j * 6, 38, 4);
  }
  c.strokeStyle = '#fdbb60a3';
  c.lineWidth = 3;
  c.strokeRect(19, 20, 474, 298);
  c.strokeStyle = '#f3e1bcb8';
  c.lineWidth = 2;
  c.setLineDash([10, 5]);
  c.strokeRect(145, 34, 222, 291);
  c.fillStyle = '#1c2938';
  c.shadowColor = '#050e1e';
  c.shadowBlur = 24;
  c.fillRect(155, 50, 202, 272);
  c.fillRect(58, 113, 102, 79);
  c.fillRect(381, 84, 87, 70);
  c.fillRect(375, 214, 70, 58);
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const deck = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({
    map, roughness: .78, metalness: .13,
  }), bays.length);
  deck.receiveShadow = true;
  const panel = new THREE.Object3D();
  bays.forEach((b, i) => {
    panel.position.set(b.x, -.014, b.z);
    panel.rotation.x = -Math.PI/2;
    panel.scale.set(b.width - .19, depth - .18, 1);
    panel.updateMatrix();
    deck.setMatrixAt(i, panel.matrix);
  });
  return deck;
}

export function createFoundry(THREE, base, cosmetics = []) {
  const { bounds, bays, offset, flanked } = planFoundry(base);
  const group = new THREE.Group();
  group.name = 'switchyard-foundry';
  const yard = new THREE.Group();
  yard.name = 'industrial-yard';
  group.add(yard);
  const floorMap = concreteMap(THREE, base, bounds, bays);
  const normalMap = panelNormal(THREE);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(768, 768),
    new THREE.MeshStandardMaterial({ color: floorMap ? 0x969ea8 : 0x202934, map: floorMap, roughness: .95 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(base.centerX, -1.35, base.centerZ);
  ground.receiveShadow = true;
  yard.add(ground);

  // Batch by material and primitive. Only the lamp buffer changes with activity.
  const batches = { structure: [], rollers: [], lighting: [], signals: [], yard: [], runway: [] };
  const pivot = new THREE.Object3D();
  const local = new THREE.Object3D();
  let batch = 'structure';
  function origin(x, z, yaw = 0) {
    pivot.position.set(x, 0, z);
    pivot.rotation.set(0, yaw, 0);
    pivot.updateMatrix();
  }
  function add(key, color, x, y, z, w, h, d, ry = 0, rz = 0) {
    local.position.set(x, y, z);
    local.scale.set(w, h, d);
    local.rotation.set(0, ry, rz);
    local.updateMatrix();
    const parts = batches[key];
    parts.push({ color, matrix: new THREE.Matrix4().multiplyMatrices(pivot.matrix, local.matrix) });
    return parts.length - 1;
  }
  const box = (...a) => add(batch, ...a);
  const light = (...a) => add(batch === 'yard' ? 'runway' : 'lighting', ...a);
  const cylinder = (color, x, y, z, dia, h, flat = false) =>
    add('rollers', color, x, y, z, dia, h, dia, 0, flat ? Math.PI / 2 : 0);

  function stripes(x, z, width, y) {
    box(black, x, y, z, width, .04, .23);
    for (let i = .14; i < width - .1; i += .31)
      box(brass, x + i - width / 2, y + .026, z, .14, .014, .26, .52);
  }
  function parcel(x, y, z, w) {
    box(0xba793b, x, y + w * .4, z, w, w * .8, w * .82);
    box(0xffc578, x, y + w * .41, z, w * .18, w * .84, w * .83);
    box(0xf4e8d3, x - w * .26, y + w * .51, z + w * .42, w * .24, w * .22, .02);
    box(0xffebbf, x + w * .22, y + w * .81, z + w * .06, w * .24, .016, w * .32);
  }
  function monitor(x, y, z, w, accent) {
    box(black, x, y, z, w, w * .68, .11);
    box(0x10364b, x, y, z + .059, w * .91, w * .57, .015);
    for (let i = 0; i < 4; i++) {
      const len = w * [.68, .39, .56, .26][i];
      light(i === 0 ? accent : 0x5595ac, x - w * .37 + len * .5, y + w * (.17 - i * .1), z + .071, len, .027, .01);
    }
  }
  function bayEquipment(id) {
    // Each bay has its own silhouette, so it remains identifiable with tags hidden.
    if (id === 'dropship') {
      // Warehouse pallet racking with a lower roller table.
      for (const x of [-.78, .78]) {
        for (const z of [-1, -.12]) box(enamel[id], x, 1.08, z, .09, 2.18, .09);
        box(steel, x * .69, .19, .79, .09, .34, 1.51);
      }
      for (const y of [.14, .81, 1.48]) {
        box(zinc, 0, y, -.56, 1.64, .09, .89);
        box(enamel[id], 0, y, -.09, 1.6, .1, .09);
        parcel(-.36, y + .05, -.51, .62);
        parcel(.34, y + .05, -.51, .56);
      }
      for (let i = 0; i < 8; i++) cylinder(zinc, 0, .29, .14 + i * .18, .15, 1, true);
      parcel(-.03, .37, .82, .72);
    } else if (id === 'pod') {
      box(graphite, 0, .49, 0, 1.5, .96, 1.14);
      box(zinc, 0, 1, 0, 1.8, .19, 1.15);
      for (const x of [-.78, .78]) box(enamel[id], x, 1.25, -.25, .16, .68, .64);
      cylinder(0xeceee4, 0, 1.39, -.28, .44, 1.46, true);
      box(0xeceee4, 0, 1.13, .34, 1.14, .05, .78);
      // Large ink reservoirs, paper feed and a four-colour proof.
      for (let i = 0; i < 4; i++) {
        const ink = [0x32d6e5, 0xe53a8b, 0xfabd36, black][i];
        box(ink, -.39 + .26 * i, 1.17, .4, .22, .04, .47);
        cylinder(ink, -.57 + i * .38, .59, -1, .32, 1.15);
        cylinder(zinc, -.57 + i * .38, 1.19, -1, .24, .08);
      }
      box(black, 0, .66, .59, 1.26, .19, .07);
      light(blue, 0, .63, .64, 1.15, .04, .025);
      box(steel, 0, .38, .9, 1.26, .1, .72);
      box(0xf0e5d9, 0, .48, .89, 1.12, .09, .62);
      box(enamel[id], .07, .54, .91, .69, .024, .38);
    } else if (id === 'affiliate') {
      for (const x of [-.51, .19]) {
        box(black, x, 1, -.15, .65, 1.94, .86);
        for (let j = -1; j <= 1; j++) box(steel, x, 1.99, -.16 + j*.18, .46, .06, .09);
        light(enamel[id], x, 1.88, .3, .54, .05, .03);
        for (let j = 0; j < 7; j++) {
          const y = .27 + j * .24;
          box(steel, x, y, .3, .59, .18, .11);
          light(j % 4 ? blue : cream, x - .18, y, .36, .075, .06, .02);
          box(black, x + .09, y, .36, .28, .07, .02);
        }
      }
      cylinder(zinc, .68, 1.13, 0, .065, 2.28);
      for (let i = 0; i < 3; i++) cylinder(blue, .68, 1.88 + i * .15, .28 - i * .05, .06);
      for (let i = 0; i < 3; i++) {
        cylinder(graphite, -.56 + .55*i, .34, .93, .47, .6);
        cylinder(enamel[id], -.56 + .55*i, .6, .93, .49, .09);
        cylinder(zinc, -.56 + .55*i, .68, .93, .38, .08);
      }
    } else if (id === 'arbitrage') {
      box(steel, 0, .22, .07, 1.68, .42, 1.9);
      for (let i = 0; i < 12; i++) cylinder(zinc, 0, .45, -.83 + i * .16, .135, 1.55, true);
      for (const x of [-.76, .76]) {
        box(enamel[id], x, 1, -.06, .17, 1.2, .37);
        box(black, x, .62, -.06, .24, .26, .47);
        light(blue, x, 1.1, .132, .04, .52, .024);
      }
      box(enamel[id], 0, 1.68, -.06, 1.7, .22, .38);
      box(graphite, 0, 1.78, -.06, .93, .18, .42);
      for (let i = -2; i <= 2; i++) box(steel, i * .15, 1.88, -.06, .08, .03, .28);
      light(blue, 0, 1.54, 0, 1.41, .04, .26);
      parcel(.03, .54, .19, .81);
    } else {
      // A seamless sweep, sample plinth and a camera on its tripod.
      box(0xf1e6d1, 0, 1.08, -1.02, 1.95, 2.08, .09);
      box(0xe4dbc4, 0, .15, -.38, 1.95, .06, 1.3);
      box(enamel[id], 0, 2.13, -1.02, 2, .11, .15);
      cylinder(zinc, 0, .28, -.48, 1, .22);
      cylinder(0xed6543, 0, .77, -.48, .44, .76);
      cylinder(black, 0, 1.18, -.48, .31, .1);
      for (const dx of [-1, 1]) box(steel, dx * .16, .41, .89, .07, .84, .07, 0, dx * .39);
      box(black, 0, .9, .9, .43, .33, .55);
      box(zinc, 0, .9, .57, .29, .29, .16);
      light(0x89daeb, -.04, .91, 1.18, .25, .17, .02);
      light(0xff7356, .16, .98, 1.18, .065, .065, .02);
      for (const x of [-.8, .8]) {
        cylinder(steel, x, .8, .38, .045, 1.6);
        box(graphite, x, 1.4, .38, .56, .76, .18, -x * .65);
        light(cream, x * .93, 1.4, .28, .5, .7, .06, -x * .65);
      }
    }
  }
  for (const bay of bays) {
    origin(bay.x, bay.z);
    const edge = bay.width / 2;
    const accent = enamel[bay.id];
    box(black, 0, -.76, 0, bay.width, 1.07, depth);
    // Service bridges to the main production hall, below the editable floor.
    const bridge = -bay.side * ((flanked ? bay.width : depth) / 2 + gap / 2);
    if (flanked) {
      box(graphite, bridge, -.43, 0, gap, .54, depth - .4);
      for (let i = -5; i <= 5; i++) box(steel, bridge, -.14, i * .3, gap, .06, .09);
    } else {
      box(graphite, 0, -.43, bridge, bay.width - .36, .54, gap);
      for (let i = -6; i <= 6; i++) box(steel, i * .3, -.14, bridge, .09, .06, gap);
    }
    box(steel, 0, -.21, 0, bay.width, .25, depth);
    box(0x314152, 0, -.088, 0, bay.width - .19, .1, depth - .18);
    box(graphite, 0, .018, 0, 2.14, .05, 3.23);
    stripes(0, 1.82, bay.width - .43, .022);
    // Service rails and amber task lights on cantilevered posts.
    bay.edgeLights = [];
    for (const s of [-1, 1]) {
      box(black, s * (edge - .12), .045, 0, .18, .17, depth);
      bay.edgeLights.push(add('signals', graphite, s * (edge - .12), .15, 0, .105, .03, 2.68));
      box(brass, s * (edge - .2), 1, -1.52, .12, 2.06, .14);
      box(steel, s * (edge - .58), 1.97, -1.52, .92, .14, .24);
      box(graphite, s * (edge - .58), 2.06, -1.52, .97, .07, .32);
      light(0xffcd77, s * (edge - .58), 1.98, -1.36, .8, .085, .05);
      light(cream, s * (edge - .58), 1.9, -1.4, .79, .09, .12);
      box(steel, s * (edge - .21), .4, -1.52, .22, .66, .25);
      box(accent, s * (edge - .21), .76, -1.52, .24, .12, .26);
      for (const t of [-1, 1]) {
        const dx = s * (edge - .51);
        const dz = t * 2.03;
        box(steel, dx, -.56, dz, .44, .89, .39);
        box(graphite, dx, -.44, dz, .5, .11, .46);
        light(blue, dx, -.65, dz + t * .21, .28, .04, .044);
        bay.edgeLights.push(add('signals', graphite, s * (edge - .62), .061, t * 2.03, .98, .04, .1));
      }
      box(zinc, s * (edge - .12), .28, 1.42, .25, .64, .25);
      box(brass, s * (edge - .12), .57, 0, .064, .056, 2.97);
      for (const z of [-1.61, 1.64]) box(zinc, s * (edge - .17), -.55, z, .3, 1.35, .41);
      if (cosmetics.includes('lights')) light(blue, s * (edge - .12), .56, 0, .083, .041, 2.22);
    }
    // Counter, input console, drawer fronts and keyboard.
    box(black, -1.62, .44, -.47, 1.32, .85, .88);
    for (let j = 0; j < 3; j++) {
      box(steel, -1.62, .19 + j * .22, -.01, 1.18, .16, .045);
      box(black, -1.62, .20 + j * .22, .021, .42, .048, .04);
    }
    box(zinc, -1.62, .91, -.45, 1.53, .12, 1.05);
    monitor(-1.62, 1.34, -.76, 1.08, accent);
    box(graphite, -1.62, .998, -.24, .76, .05, .27);
    for (let i = -1; i <= 1; i++) box(steel, -1.62, 1.031, -.24 + .08*i, .67, .012, .05);
    box(accent, -1.62, .84, .064, 1.43, .05, .04);
    if (cosmetics.includes('equipment')) {
      monitor(-1.62, 2.05, -.74, .92, cream);
      box(brass, -1.63, 1.64, -.84, .11, .79, .14);
    }
    bayEquipment(bay.id);
    // Power pack with the same status indicated on its beacon and front fascia.
    box(graphite, 1.74, .52, -.81, .84, 1.02, .83);
    for (let i = 0; i < 6; i++) box(black, 1.74, .23 + .1 * i, -.39, .71, .06, .04);
    cylinder(black, 1.74, 1.18, -.81, .25, .45);
    bay.signals = [
      add('signals', lamps.idle, 1.74, 1.51, -.81, .23, .28, .23),
      add('signals', lamps.idle, 0, -.17, 2.14, 2.56, .12, .045),
      add('signals', lamps.idle, 1.74, .92, -.38, .64, .07, .04),
    ];
    // A moving read-head follows real in-flight work. This is an activity
    // indicator, never an invented completion percentage or handoff.
    bay.segments = Array.from({ length: 8 }, (_, i) =>
      add('signals', black, -.875 + i * .25, .057, 1.58, .18, .014, .08));
    box(accent, 1.68, .27, .55, .66, .56, .58);
    box(black, 1.68, .58, .55, .7, .1, .58);
    for (const x of [1.45, 1.91]) box(zinc, x, .62, .55, .07, .09, .6);
    box(steel, 1.68, .68, .55, .26, .06, .07);
    if (cosmetics.includes('floor')) {
      for (const s of [-1, 1]) box(0x276b76, 1.22 * s, .009, 1.1, .265, .027, .85);
      box(zinc, 0, -.28, -2.31, bay.width - .14, .16, .44);
    }
    bay.hit = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(bay.x, 1, bay.z),
      new THREE.Vector3(bay.width, 2.1, depth));
  }

  // A sixth, unlabelled service dock with a forklift and cargo. It represents
  // scenery, never an unreported work item or an invented run.
  origin(base.centerX + (flanked ? offset : 0), base.centerZ + (flanked ? 0 : offset));
  const dockWidth = bays[0].width;
  box(black, 0, -.72, 0, dockWidth, 1.14, depth);
  box(steel, 0, -.1, 0, dockWidth - .09, .13, depth - .08);
  for (const x of [-2, .24, 2.21]) box(brass, x, .001, 0, .08, .017, 3.4);
  for (let i = 0; i < 7; i++) box(zinc, 1.34, .008, -.13 + i*.12, 1.15, .061, .081);
  for (let i = 0; i < 4; i++) box(graphite, -.7, 1.92, -.55 + .24 * i, 1.07, .035, .13);
  stripes(0, 1.85, dockWidth - .38, .012);
  box(brass, -.68, .42, -.2, 1.18, .65, 1.85);
  for (const x of [-1.26, -.1]) for (const z of [-.73, .34]) {
    cylinder(black, x, .34, z, .68, .25, true);
    cylinder(zinc, x, .34, z, .32, .29, true);
    box(black, x, 1.24, z, .078, 1.08, .078);
  }
  box(brass, -.68, 1.83, -.17, 1.5, .16, 1.48);
  box(graphite, -.68, .88, -.3, .8, .47, .58);
  for (const x of [-1.05, -.31]) {
    box(graphite, x, 1.13, .81, .13, 2.32, .14);
    box(zinc, x, .14, 1.32, .16, .08, 1.12);
  }
  for (let i = 0; i < 3; i++) parcel(1.32, i * .68, -.68, .82);
  parcel(1.32, 0, .31, .82);

  // Surrounding service yard. Mipmapped concrete, recessed rails, expansion
  // seams and runway edge lights stay stable during trackpad zoom.
  origin(base.centerX, base.centerZ);
  batch = 'yard';
  for (const side of [-1, 1]) {
    const x = side * (bounds.width / 2 + 3.9);
    box(black, x, -1.29, 0, 1.1, .1, 116);
    for (const dx of [-.41, .41]) box(steel, x + dx, -1.19, 0, .09, .16, 116);
    for (let i = -24; i <= 24; i++) box(0x33404b, x, -1.19, i * 1.1, .67, .08, .24);
    for (let i = -14; i <= 14; i++) {
      box(0x966625, x - side * 1.29, -1.32, i * 3.2, .09, .018, 1.94);
      if (i % 2) {
        box(black, x + side * .86, -.89, i * 3.2, .36, .91, .36);
        light(0xffb651, x + side * .86, -.42, i * 3.2, .21, .09, .21);
      }
    }
    const z = side * (bounds.depth / 2 + 2.25);
    box(graphite, 0, -1.26, z, bounds.width + 3, .16, .58);
    for (const dz of [-.14, .14]) box(steel, 0, -1.15, z + dz, bounds.width + 3, .16, .16);
    for (let x = -bounds.width / 2; x < bounds.width / 2; x += 3) {
      box(brass, x, -1.13, z, .17, .27, .6);
      light(0x8ed1de, x, -.983, z, .13, .035, .38);
    }
    // Parked transfer cart. Kept in the yard batch so alternate backdrops
    // remove its chassis and lamps together, independent of activity.
    const cart = cartCenter(side, bounds);
    box(graphite, cart, -.77, z, 4.16, .29, 1.42);
    box(steel, cart, -.59, z, 4.1, .09, 1.37);
    for (const end of [-1, 1]) {
      box(black, cart + end * 1.34, -.98, z, .86, .24, .81);
      box(brass, cart + end * 1.95, -.51, z, .12, .28, 1.55);
      light(0xffc576, cart + end * 2.04, -.49, z, .09, .12, 1.12);
      const cx = cart + end * .93;
      const h = end === side ? .91 : .65;
      box(end === side ? 0xb95722 : steel, cx, -.53 + h/2, z, 1.65, h, 1.15);
      for (const latch of [-.6,.6]) box(black, cx + latch, -.53 + h/2, z, .09, h+.04, 1.19);
      for (let i = -2; i <= 2; i++) box(graphite, cx + i * .18, h - .51, z, .1, .045, .89);
      box(zinc, cx, h - .81, z + .58, .51, .13, .032);
    }
  }
  const objects = {};
  const panels = bayFloor(THREE, bays);
  if (panels) {
    objects.panels = panels;
    group.add(panels);
  }
  for (const [key, parts] of Object.entries(batches)) {
    const emissive = ['signals', 'lighting', 'runway'].includes(key);
    const geometry = key === 'rollers' ? new THREE.CylinderGeometry(.5, .5, 1, 12) : new THREE.BoxGeometry();
    const material = emissive ? new THREE.MeshBasicMaterial({ toneMapped: false }) :
      new THREE.MeshStandardMaterial({ color: key === 'yard' ? 0x979da3 : 0xd4d5d4,
        roughness: .54, metalness: .49, normalMap: key === 'structure' ? normalMap : null });
    const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
    mesh.name = 'foundry-' + key;
    mesh.castShadow = !emissive && key !== 'yard';
    mesh.receiveShadow = !emissive;
    parts.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new THREE.Color(color));
    });
    (key === 'yard' || key === 'runway' ? yard : group).add(mesh);
    objects[key] = mesh;
  }
  const color = new THREE.Color();
  const hit = new THREE.Vector3();
  function update(operations, time, still, hoverLane) {
    let changed = false;
    for (const bay of bays) {
      const a = operatorForLane(operations, bay.id);
      bay.agent = a;
      const status = a?.status || 'idle';
      const edge = bay.id === hoverLane ? 0xffedd0 :
        a && a.id === operations.selectedId ? 0xffae39 : graphite;
      if (bay.edge !== edge) {
        bay.edge = edge;
        color.set(edge);
        for (const i of bay.edgeLights) objects.signals.setColorAt(i, color);
        changed = true;
      }
      const pulse = status === 'running' && !still ? .82 + .18 * Math.sin(time * .006) : 1;
      if (bay.status === status && pulse === bay.pulse) continue;
      bay.status = status;
      bay.pulse = pulse;
      color.set(lamps[status] || lamps.idle).multiplyScalar(pulse);
      for (const i of bay.signals) objects.signals.setColorAt(i, color);
      for (const [k, i] of bay.segments.entries()) {
        const active = status === 'running' && (still || Math.floor(time / 170) % 8 === k);
        objects.signals.setColorAt(i, color.set(active ? lamps.running : black));
      }
      changed = true;
    }
    if (changed) objects.signals.instanceColor.needsUpdate = true;
  }
  function pick(ray) {
    let closest = Infinity, picked = null;
    if (!group.visible) return null;
    for (const bay of bays) {
      if (!ray.intersectBox(bay.hit, hit)) continue;
      const d = ray.origin.distanceToSquared(hit);
      if (d < closest) { closest = d; picked = bay; }
    }
    return picked;
  }
  function dispose() {
    for (const mesh of [ground, ...Object.values(objects)]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose?.();
    }
    panels?.material.map.dispose();
    floorMap?.dispose();
    normalMap.dispose();
    group.clear();
  }
  return { group, yard, bays, bounds, update, pick, dispose };
}
