// SpaceBG owns the same animated layers, worker and artwork as the appearance
// swatches. Keep sky pixels behind the scene, without projecting them onto a
// ground plane. Finite surfaces use the native 3D terrain instead.
import { TERRAIN_THEMES } from './terrain-3d.js';

const skies = new Set(['galaxy', 'belt', 'nursery']);
export function backdropState(id) {
  if (id === 'foundry') return { id, terrain: null, sky: null };
  const terrain = TERRAIN_THEMES.includes(id) ? id : null;
  const sky = skies.has(id) ? id : null;
  return { id: terrain || sky || 'void', terrain, sky };
}

export function createSkySurface(THREE, scene, makeCanvas = () => document.createElement('canvas')) {
  const original = scene.background;
  let texture, ctx, lastId, lastDraw = -Infinity, ready = false;
  let lastX, lastY;
  function clear() {
    if (!texture) return;
    scene.background = original;
    texture.dispose();
    texture = ctx = lastId = null;
    ready = false;
  }
  function draw(sky, id, width, height, now, panX, panY, reduced) {
    if (!id || !sky || sky.getBackdrop() !== id || width < 2 || height < 2) {
      clear();
      return false;
    }
    // Cap the dynamic upload cost independently of retina DPR. Quantize to
    // avoid replacing a GPU texture on every pixel of a panel divider drag.
    const ratio = Math.min(1, 1280 / Math.max(width, height));
    const w = Math.ceil(width * ratio / 32) * 32;
    const h = Math.ceil(height * ratio / 32) * 32;
    if (texture && (ctx.canvas.width !== w || ctx.canvas.height !== h)) clear();
    if (!texture) {
      const cv = makeCanvas();
      cv.width = w;
      cv.height = h;
      ctx = cv.getContext('2d', { alpha: false });
      if (!ctx) return false;
      texture = new THREE.CanvasTexture(cv);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
    }
    if (lastId === id && ready) {
      if (reduced && lastX === panX && lastY === panY) return true;
      if (now - lastDraw < 1000 / 30) return true;
    }
    const painted = sky.draw(ctx, w, h, reduced ? 8000 : now, { panX, panY, scale: 1 });
    // The first request for an artwork starts a worker. Leave the orbit in
    // place until its replacement is ready, including in reduced motion mode.
    ready = !!painted;
    if (ready) {
      texture.needsUpdate = true;
      scene.background = texture;
      lastId = id;
      lastDraw = now;
      lastX = panX;
      lastY = panY;
    } else {
      scene.background = original;
    }
    return ready;
  }
  return { draw, dispose: clear };
}
