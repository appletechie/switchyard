#!/usr/bin/env node
/* stage-frontend-dist.mjs — stage the SHIPPED frontend for the desktop bundle.
 *
 * Tauri embeds application code from `frontend-embed`; media ships once in the
 * `frontend-dist` resource tree shared with the sidecar browser mirror.
 * Public builds ship procedural material defaults. Optional texture packs
 * are filtered to the subdirectories read by the renderer.
 */
import { cpSync, rmSync, mkdirSync, existsSync, statSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertBundleSources } from './lib/bundle-source-integrity.mjs';
import { assertEngineFloor } from './lib/engine-floor.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, '..');
export const SRC = join(ROOT, 'frontend');
export const DEST = join(ROOT, 'src-tauri', 'frontend-dist');
export const EMBED = join(ROOT, 'src-tauri', 'frontend-embed');

// industrial subfolders the runtime requests (see header). Root-level files under assets/industrial always ship.
export const KEEP_INDUSTRIAL = Object.freeze(['projection-correction', 'remaster', 'complete-sheet', 'approved-sheet', 'calibration']);

/** Should this frontend-relative path (posix separators) be staged into the bundle? */
export function shouldStage(rel) {
  const p = String(rel).split('\\').join('/').replace(/^\/+/, '');
  const m = p.match(/^assets\/industrial\/([^/]+)(\/|$)/);
  if (!m) return true;                       // everything outside assets/industrial ships verbatim
  const first = m[1];
  if (!m[2]) return true;                     // a root-level file (shell.png, wall-*.png, *.md) ships
  return KEEP_INDUSTRIAL.includes(first);     // a subfolder ships only when the runtime loads from it
}

function walk(dir, rel, onFile) {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name), r = rel ? rel + '/' + name : name;
    const st = statSync(abs);
    if (st.isDirectory()) walk(abs, r, onFile);
    else onFile(r, st.size);
  }
}

const browserModules = ['specialties.js', 'autonomy.js', 'runoutcome.js', 'line-verdict.js', 'goalloop.js', 'pipeline.js', 'turnkinds.js', 'paper-screen.js'];
export function plan(src = SRC, shared = join(ROOT, 'shared')) {
  for (const mod of browserModules) {
    const file = join(shared, mod);
    if (!existsSync(file) || !statSync(file).isFile()) throw new Error('Missing shared module ' + mod);
  }
  const kept = { files: 0, bytes: 0 }, dropped = { files: 0, bytes: 0, dirs: new Map() };
  walk(src, '', (rel, size) => {
    if (browserModules.includes(rel.replace(/^shared\//, '')) && rel.startsWith('shared/')) return; // staging replaces any stale copy with the authority
    if (shouldStage(rel)) { kept.files++; kept.bytes += size; return; }
    dropped.files++; dropped.bytes += size;
    const dir = rel.split('/').slice(0, 3).join('/');
    dropped.dirs.set(dir, (dropped.dirs.get(dir) || 0) + size);
  });
  for (const mod of browserModules) { kept.files++; kept.bytes += statSync(join(shared, mod)).size; }
  return { kept, dropped };
}

export function stage({ src = SRC, dest = DEST, embed = dest === DEST ? EMBED : dest + '-embed', shared = join(ROOT, 'shared'), log = console.log } = {}) {
  if (!existsSync(src)) throw new Error('frontend source missing: ' + src);
  for (const asset of ['sprites/manifest.json', 'furniture/chair.png', 'models3d/manifest.json']) {
    if (!existsSync(join(src, 'assets', asset))) throw new Error('Missing runtime asset ' + asset);
  }
  const p = plan(src, shared); // dry-run and build share the same preflight and exact byte accounting
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, {
    recursive: true,
    filter: (s) => {
      const rel = relative(src, s);
      if (!rel) return true;
      const posix = rel.split(sep).join('/');
      // a dropped FOLDER must not be created empty: ask the rule with a trailing slash so
      // `assets/industrial/batch03` is judged as the subfolder it is, not as a root-level file.
      return shouldStage(statSync(s).isDirectory() ? posix + '/' : posix);
    }
  });
  // Boot data is embedded alongside the page, not fetched from the engine port.
  // Copy from the shared authority on EVERY build; do not maintain a second catalog.
  mkdirSync(join(dest, 'shared'), { recursive: true });
  for (const mod of browserModules) cpSync(join(shared, mod), join(dest, 'shared', mod));
  const embedded = stageEmbedded(dest, embed);
  log(`embedded application: ${embedded.bytes} bytes; loose media: ${embedded.mediaBytes} bytes (one copy)`);
  const mb = (b) => (b / 1048576).toFixed(1) + ' MB';
  log('stage-frontend-dist: ' + p.kept.files + ' file(s) / ' + mb(p.kept.bytes) + ' staged → ' + dest);
  log('  dropped review/source art: ' + p.dropped.files + ' file(s) / ' + mb(p.dropped.bytes));
  for (const [dir, bytes] of [...p.dropped.dirs].sort((a, b) => b[1] - a[1]).slice(0, 12)) log('    - ' + dir + '  ' + mb(bytes));
  return p;
}

// HTML/scripts stay embedded so Tauri still performs its normal CSP/nonces and
// local-origin IPC setup. Large media is read from the SAME resource tree used
// by the browser mirror. The build-time allowlist prevents arbitrary file reads.
export function stageEmbedded(staged = DEST, embed = EMBED) {
  rmSync(embed, { recursive: true, force: true });
  mkdirSync(embed, { recursive: true });
  cpSync(staged, embed, { recursive: true, filter: file => {
    const rel = relative(staged, file).split(sep).join('/');
    return rel !== 'assets' && !rel.startsWith('assets/');
  } });
  const keys = [];
  let mediaBytes = 0, bytes = 0;
  walk(staged, '', (rel, size) => {
    if (rel.startsWith('assets/')) { keys.push('/' + rel); mediaBytes += size; }
    else bytes += size;
  });
  writeFileSync(join(embed, 'loose-assets.json'), JSON.stringify(keys.sort()) + '\n');
  return { bytes, mediaBytes, keys };
}

const isMain = (() => { try { return process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href; } catch { return false; } })();
if (isMain) {
  if (process.argv.includes('--check')) {
    const p = plan();
    const mb = (b) => (b / 1048576).toFixed(1) + ' MB';
    console.log('would stage ' + p.kept.files + ' file(s) / ' + mb(p.kept.bytes) + '; would drop ' + p.dropped.files + ' file(s) / ' + mb(p.dropped.bytes));
    for (const [dir, bytes] of [...p.dropped.dirs].sort((a, b) => b[1] - a[1])) console.log('  - ' + dir + '  ' + mb(bytes));
  } else {
    // every bundle path (desktop:build, desktop:dev, both CI workflows) stages here, before `tauri build` copies the
    // tauri.conf.json resource trees verbatim: an empty or missing module stops the build instead of shipping (85f602c4)
    const integrity = assertBundleSources({ root: ROOT });
    console.log('bundle sources: no empty or missing code file in ' + integrity.trees.join(', ')
      + (integrity.gitChecked ? ' (checked against git)' : ' (git unavailable: empty code files only)')
      + (integrity.thirdParty.length ? '; third-party, not held to the empty-file rule: ' + integrity.thirdParty.join(', ') : ''));
    // the one web-engine floor (scripts/lib/engine-floor.json): a tauri.conf.json minimum or a bootguard.js FLOOR that
    // disagrees with it stops the build, naming the file and the floor's value
    const engine = assertEngineFloor({ root: ROOT });
    console.log('engine floor: Safari ' + engine.safari + ' / macOS ' + engine.macos + ' (tauri.conf.json and bootguard.js agree; probes ' + engine.probes.join(', ') + ')');
    stage();
  }
}
