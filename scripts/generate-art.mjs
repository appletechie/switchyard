// Draw the public edition's 2D and terminal assets from primitives. No image inputs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { SKIN_PRESETS } from '../frontend/renderer3d/cadet-3d.js';

const root = new URL('../frontend/assets/', import.meta.url);
function save(file, data) {
  const path = new URL(file, root);
  mkdirSync(new URL('.', path), { recursive: true });
  writeFileSync(path, data);
}
const ink = '#142332', steel = '#54748a', light = '#adc6d2', signal = '#77f5de';
const hex = n => '#' + n.toString(16).padStart(6, '0');
function tile(width, height, draw) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  draw((x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  });
  return canvas.toBuffer('image/png');
}

function robot(palette, pose, direction, frame) {
  const { suit, trim, visor, eye } = palette;
  const shell = hex(suit), edge = hex(trim), led = hex(eye);
  const side = direction === 'east' ? 1 : direction === 'west' ? -1 : 0;
  const step = pose === 'walk' ? [0, 5, 5, 0, -5, -5][frame] : 0;
  const sit = pose === 'sit' || pose === 'type';
  const y = sit ? 9 : step ? 2 : 4;
  return tile(80, 84, r => {
    for (const sign of [-1, 1]) {
      const foot = 40 + sign * (9 + step) + (sit ? 6 * side : 0);
      const lift = Math.max(0, step * sign);
      r(foot - 6, 62, 12, 14 - lift, ink);
      r(foot - 7, 71 - lift, 14, 9, ink);
      r(foot - 5, 71 - lift, 10, 6, edge);
    }
    r(23, y + 34, 34, 30, ink);
    r(26, y + 37, 28, 22, edge);
    r(30, y + 40, 20, 14, shell);
    r(35, y + 43, 10, 7, ink);
    r(37, y + 45, 6, 3, led);
    for (const sign of [-1, 1]) {
      const x = 40 + sign * 22;
      const dy = pose === 'type' ? -8 + sign * [0, 6, 0, -6][frame] : sign * step;
      r(x - 5, y + 39 + dy, 10, 21, ink);
      r(x - 4, y + 40 + dy, 8, 12, shell);
      r(x - 3, y + 55 + dy, 6, 4, edge);
    }
    r(38, y + 1, 4, 10, ink);
    r(36, y, 8, 5, led);
    r(16, y + 12, 48, 22, ink);
    r(21, y + 8, 38, 30, ink);
    r(19, y + 14, 42, 17, edge);
    r(23, y + 11, 34, 24, shell);
    r(26, y + 11, 28, 2, '#ffffff');
    if (direction === 'north') {
      for (let x = 32; x < 50; x += 5) r(x, y + 23, 3, 6, edge);
      r(47, y + 15, 6, 3, led);
    } else {
      r(24 + side * 5, y + 16, 32, 15, hex(visor));
      for (const x of [31, 45]) r(x + side * 6, y + 20, 5, 7, led);
    }
  });
}

const sprites = {};
const data = readFileSync(new URL('../frontend/app/data-shim.js', import.meta.url), 'utf8');
for (const [, key, json] of data.matchAll(/^  (\w+): (\{"name":.*\}),$/gm)) {
  const { set } = JSON.parse(json);
  if (!/^approved_\w+$/.test(set)) throw new Error('Unexpected sprite set ' + set);
  const track = (pose, dir, count = 1) => {
    sprites[set + '.' + pose + '.' + dir] = Array.from({ length: count }, (_, i) => {
      const suffix = pose === 'rot' ? '' : '_' + (pose === 'sit' ? 4 : i + 1);
      const file = set + '/' + pose + '_' + dir + suffix + '.png';
      save('sprites/' + file, robot(SKIN_PRESETS[key] || SKIN_PRESETS.blank, pose, dir, i));
      return file;
    });
  };
  for (const dir of ['north', 'south', 'east', 'west']) track('rot', dir);
  for (const dir of ['north', 'south']) track('sit', dir);
  for (const dir of ['east', 'west']) track('walk', dir, 6);
  track('type', 'north', 4);
}
save('sprites/manifest.json', JSON.stringify({ sprites }, null, 2) + '\n');

const pieces = {
  desk: [144, 72], chair: [48, 48], screens: [128, 72], whiteboard: [112, 80],
  console: [96, 64], rack: [60, 100], couch: [144, 60], coffee: [52, 56],
  plant: [48, 72], crate: [48, 44], boxes: [68, 52]
};
for (const [name, [w, h]] of Object.entries(pieces)) {
  save('furniture/' + name + '.png', tile(w, h, r => {
    const panel = (x, y, width, height, color) => {
      r(x, y, width, height, ink);
      r(x + 3, y + 3, width - 6, height - 6, color);
      r(x + 3, y + 3, width - 6, 2, light);
    };
    if (name === 'plant') {
      for (let n = 0; n < 5; n++) r(n * 8, 10 + (n % 3) * 6, 11, 30, n % 2 ? '#41a884' : '#89d276');
      panel(8, 38, 32, 34, steel);
    } else if (name === 'desk') {
      for (const x of [8, w - 26]) panel(x, 34, 18, h - 34, steel);
      panel(0, 22, w, 26, light);
      panel(42, 0, 60, 30, ink);
      r(48, 8, 30, 4, signal);
      r(54, 34, 38, 6, steel);
    } else if (name === 'chair' || name === 'couch') {
      panel(3, 0, w - 6, h, steel);
      for (let x = 0; x < w; x += 48) panel(x, h / 2, 48, h / 2, '#7496a6');
    } else {
      panel(0, 0, w, h, name === 'whiteboard' ? '#d7e2dd' : steel);
      if (name === 'crate' || name === 'boxes') {
        for (const x of [7, w - 13]) r(x, 0, 6, h, light);
        r(0, h / 2 - 3, w, 6, ink);
      } else {
        for (let y = 9; y < h - 10; y += 15) {
          r(8, y, w - 16, 10, ink);
          r(12, y + 2, y % 2 ? w / 2 : 6, 5, signal);
        }
      }
    }
  }));
}
