#!/usr/bin/env node
// Local, read-only inventory and directed import guard. No app modules execute.
import { execFileSync } from 'node:child_process';
import { readFileSync, lstatSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { stripJsComments, extractModuleSpecifiers } from './validate-3d-assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const areas = [
  ['release', /^(?:\.github\/workflows\/|\.gitattributes$|\.gitignore$|\.npmrc$|package(?:-lock)?\.json$)/],
  ['docs', /^(?:\.github\/media\/|docs\/|[^/]+\.md$|LICENSE$)/],
  ['deploy', /^(?:\.dockerignore$|deploy\/|Dockerfile(?:\.|$)|compose(?:\.|$))/],
  ['tests', /^(?:scripts\/qa\/|test\/|examples\/)/],
  ['tooling', /^scripts\//],
  ['contracts', /^shared\//],
  ['terminal', /^bin\//],
  ['desktop', /^src-tauri\//],
  ['relay', /^relay\//],
  ['web-shell', /^frontend\/(?:index\.html$|app\/(?:headquarters|app|onboarding|harness-picker|mission-control|bootguard)\.js$)/],
  ['presentation', /^frontend\/css\//],
  ['artwork', /^frontend\/assets\//],
  ['vendor', /^frontend\/vendor\//],
  ['scene', /^frontend\/(?:renderer3d\/|3d-prototype\.html$)/],
  ['floor', /^frontend\/(?:js\/|app\/(?:world|prop|station|spacebg|terrain|backdrop|build|authored-|conveyor|linewatch|industrialtextures))/],
  ['windows', /^frontend\/(?:plugin-kit\/|app\/(?:windows\/|recipe-catalog\/|workspace-ui\.js$|marketplace\.js$|workhub\.js$))/],
  ['client', /^frontend\/app\//],
  ['host', /^sidecar\/index\.js$/],
  ['runtimes', /^sidecar\/(?:acp\/|providers\/|runtime-|external-harness|harness-|execution-|openai-compat)/],
  ['operations', /^sidecar\/(?:operations-|business[.-]|autonomy-|observer\.|completion-evidence|deliverable-|runstore|quest-|journey-)/],
  ['scheduling', /^sidecar\/(?:routing\/|cron|loop|night|workshop|workflow|unattended-|overseer|away-)/],
  ['safety', /^sidecar\/(?:capability\/|net\/|apiauth|apitickets|authority-|budget|child-env|consent|credential|deskproof|egress|halt|input|pathtrust|perm|untrusted)/],
  ['state', /^sidecar\/(?:persist\/|checkpoint|transcript|workspace-|recover|memory-|durable-|station-|backup|context|forget-|turn-|run-|threads-)/],
  ['tools', /^sidecar\/(?:tools\/|mcp\/|skills\/|app-template\/|plugin|browser-|computer-|connector)/],
  ['integrations', /^sidecar\/(?:channels\/|remote\/|spotify\/|maps\/|remote-|voice-|local-voice|native-stt|edgetts)/],
  ['services', /^sidecar\/[^/]+$/],
];

const backend = /^(?:sidecar|shared|bin|relay)\//;
const code = /\.[cm]?[jt]sx?$/i;
export const areaOf = file => areas.find(([, re]) => re.test(file))?.[0] ?? 'unassigned';
const absolute = file => resolve(root, file);
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
const split = buf => buf.toString().split('\0').filter(Boolean);
const literal = /['"\x60]([^'"\x60\n]+)['"\x60]/g;

// Track importers AND targets. One removed import never pays for a new one.
// Include the two CLI wrappers and the VM loader that read browser scripts.
export function moduleTargets(file, source) {
  const text = stripJsComments(source);
  const out = new Set();
  const add = spec => {
    if (!spec.startsWith('.') || spec.includes('$' + '{')) return;
    const path = posix.join(posix.dirname(file), spec.split(/[?#]/, 1)[0]);
    if (path.startsWith('../')) return;
    out.add(posix.extname(path) ? path : path + '.js');
  };
  for (const { specifier } of extractModuleSpecifiers(text)) add(specifier);
  // Also cover compact forms such as export{x}from'./module.js'.
  for (const m of text.matchAll(/\b(?:import|export)\s*(?:[^;'"\x60]*?\bfrom\s*)?(['"])([^'"\n]+)\1/g)) add(m[2]);
  for (const m of text.matchAll(/\b(?:require(?:\s*\.\s*resolve)?|import|new\s+URL)\s*\(\s*(['"\x60])([^'"\x60\n]+)\1\s*[,)]/g)) add(m[2]);
  for (const m of text.matchAll(/\brequire\s*\(\s*(?:path|require\(['"](?:node:)?path['"]\))\.(?:join|resolve)\s*\(\s*(__dirname|REPO|APP_DIR)\s*,\s*((?:['"\x60][^'"\x60\n]+['"\x60]\s*,?\s*)+)\)/g)) {
    const parts = [...m[2].matchAll(literal)].map(x => x[1]);
    const base = { __dirname: posix.dirname(file), REPO: '.', APP_DIR: 'frontend/app' }[m[1]];
    out.add(posix.join(base, ...parts));
  }
  if (file === 'bin/lib/app-modules.js' || file === 'bin/lib/dashboard.js') {
    for (const m of text.matchAll(/\b(?:req|pageGlobal|appModule|path\.join\(\s*APP_DIR\s*,)\s*\(?\s*['"]([^'"]+\.js)['"]/g)) {
      out.add(posix.join('frontend/app', m[1]));
    }
  }
  return [...out].sort();
}

export function browserImports(files) {
  const edges = new Set();
  for (const [file, source] of files) {
    if (!backend.test(file) || !code.test(file)) continue;
    for (const target of moduleTargets(file, source)) {
      if (target.startsWith('frontend/')) edges.add(file + ' -> ' + target);
    }
  }
  return new Set([...edges].sort());
}

function readBase(ref) {
  const sha = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').toString().trim();
  const paths = split(git('ls-tree', '-rz', '--name-only', sha, '--', 'sidecar', 'shared', 'bin', 'relay'))
    .filter(file => code.test(file));
  if (!paths.length) return [];
  const data = execFileSync('git', ['cat-file', '--batch'], {
    cwd: root, input: paths.map(p => sha + ':' + p + '\n').join(''), maxBuffer: 64 * 1024 * 1024,
  });
  let at = 0;
  return paths.map(file => {
    const begin = data.indexOf(10, at) + 1;
    const size = Number(data.toString('ascii', at, begin - 1).split(' ')[2]);
    if (!begin || !Number.isInteger(size)) throw new Error('Cannot read base file ' + file);
    at = begin + size + 1;
    return [file, data.toString('utf8', begin, at - 1)];
  });
}

export function audit(base) {
  const previous = browserImports(readBase(base));
  const counts = {}, unassigned = [], boundaries = {}, current = new Set(), inventory = [];
  const register = readFileSync(absolute('docs/repository-audit.md'), 'utf8');
  const paths = split(git('ls-files', '-z', '--cached', '--others', '--exclude-standard')).sort();
  for (const file of paths) {
    const st = lstatSync(absolute(file), { throwIfNoEntry: false });
    if (!st) continue;
    const area = areaOf(file);
    inventory.push({ file, area });
    counts[area] = (counts[area] || 0) + 1;
    if (area === 'unassigned') unassigned.push(file);
    if (!st.isFile() || !code.test(file) || !/^(?:frontend|sidecar|bin|shared|relay)\//.test(file) || area === 'vendor') continue;
    const source = readFileSync(absolute(file), 'utf8');
    for (const target of moduleTargets(file, source)) {
      const pair = area + ' -> ' + areaOf(target);
      if (area !== areaOf(target)) boundaries[pair] = (boundaries[pair] || 0) + 1;
      if (backend.test(file) && target.startsWith('frontend/')) current.add(file + ' -> ' + target);
    }
  }
  const undocumented = Object.keys(counts).filter(id => !register.includes('| ' + id + ' |'));
  return {
    base, total: inventory.length, counts, unassigned, undocumented, boundaries,
    browserImports: [...current].sort(),
    added: [...current].filter(x => !previous.has(x)),
    removed: [...previous].filter(x => !current.has(x)), inventory,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    base: { type: 'string', default: 'HEAD' }, check: { type: 'boolean' }, json: { type: 'boolean' },
  } });
  const report = audit(values.base);
  if (values.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(report.total + ' files across ' + Object.keys(report.counts).length + ' areas');
    console.table(report.counts);
    console.log('Cross-area static dependencies');
    console.table(report.boundaries);
    console.log(report.browserImports.length + ' server/CLI/shared imports of browser files. ' +
      report.removed.length + ' removed, ' + report.added.length + ' added versus ' + report.base + '.');
    for (const edge of report.added) console.log('New browser dependency: ' + edge);
    for (const file of report.unassigned) console.log('Unassigned: ' + file);
    for (const name of report.undocumented) console.log('Missing register entry: ' + name);
  }
  if (values.check && (report.added.length || report.unassigned.length || report.undocumented.length)) process.exitCode = 1;
}
