/* Model discovery never starts an agent turn. Only built-ins have list commands.
   Custom adapters can opt in with a fixed set of model IDs and a fixed flag. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('./child-env.js').guardChildProcess(require('node:child_process'));
const { stationChildEnv } = require('./child-env.js');

function validId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/@+\[\]-]{0,159}$/.test(id) &&
    !id.includes('..') && !id.includes('//');
}

function customOptions({ models, modelFlag = '--model' }) {
  if (models === undefined) return null;
  if (!Array.isArray(models) || !models.length || models.length > 500 || !models.every(validId) ||
      typeof modelFlag !== 'string' || !/^--?[A-Za-z][A-Za-z0-9-]*$/.test(modelFlag)) {
    throw new Error('Invalid local harness models or model flag.');
  }
  return { models: [...new Set(models)], flag: modelFlag };
}

function withModel(spec, id) {
  if (id === undefined || id === '') return spec;
  if (!validId(id)) throw new Error('Invalid harness model ID.');
  if (!spec.selection || (spec.selection.models && !spec.selection.models.includes(id))) {
    throw new Error('This harness does not offer the selected model. Choose another model or CLI default.');
  }
  const args = spec.args.slice();
  // Codex reads its prompt from the final "-" positional argument.
  args.splice(spec.id === 'codex' ? args.length - 1 : args.length, 0, spec.selection.flag, id);
  return { ...spec, args, model: id };
}

const LIST = new Map([
  ['pi', ['--list-models', '--no-extensions', '--no-skills']],
  ['omp', ['models', '--json', '--no-extensions']],
  ['antigravity', ['models']]
]);
const pending = new Map();
function listOutput(spec) {
  const key = JSON.stringify([spec.id, spec.file]);
  if (pending.has(key)) return pending.get(key);
  const task = new Promise((resolve, reject) => {
    const cwd = os.homedir();
    const child = execFile(spec.file, LIST.get(spec.id), {
      cwd, env: { ...stationChildEnv(), PWD: cwd, NO_COLOR: '1', PI_SKIP_VERSION_CHECK: '1' },
      shell: false, windowsHide: true, timeout: 7000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024
    }, (error, out) => error ? reject(error) : resolve(out));
    child.stdin?.end();
  }).finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

function parseList(id, output) {
  if (id === 'omp') {
    const rows = JSON.parse(output);
    return (Array.isArray(rows) ? rows : rows.models).filter(row => row && row.provider && row.id)
      .map(row => row.selector || row.provider + '/' + row.id);
  }
  const lines = output.replace(/\x1b\[[0-9;]*m/g, '').trim().split(/\r?\n/);
  if (id === 'pi') {
    const start = lines.findIndex(line => /^\s*provider\s+model\s+/i.test(line));
    if (start < 0) return [];
    return lines.slice(start + 1).flatMap(line => {
      const [provider, model, context] = line.trim().split(/\s+/);
      return context && validId(provider) && validId(model) ? [provider + '/' + model] : [];
    });
  }
  // agy models prints one slug followed by its human-readable name.
  return lines.flatMap(line => {
    const hit = /^\s*([\w.-]+)\s{2,}\S/.exec(line);
    return hit && !/^(model|slug|id)$/i.test(hit[1]) ? [hit[1]] : [];
  });
}

async function choices(spec) {
  if (!spec.selection) return { models: [], manual: false, source: 'fixed' };
  if (spec.selection.models) return { models: spec.selection.models, manual: false, source: 'registry' };
  if (spec.id === 'claude-code') return { models: ['opus', 'sonnet', 'haiku', 'fable'], manual: true, source: 'aliases' };
  let ids = [], source = 'cli';
  try {
    if (spec.id === 'codex') {
      const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
      const data = JSON.parse(await fs.readFile(path.join(home, 'models_cache.json'), 'utf8'));
      ids = data.models.filter(row => row.visibility === 'list').map(row => row.slug);
      source = 'cache';
    } else if (LIST.has(spec.id)) {
      ids = parseList(spec.id, await listOutput(spec));
    }
  } catch { /* Keep manual entry available. CLI diagnostics may contain private configuration. */ }
  const models = Array.from(new Set(ids.filter(validId))).slice(0, 2000);
  if (!models.length && spec.id === 'codex') {
    const suggestions = require('./providers/codex.js').STATIC_MODELS.map(row => row.id);
    return { models: suggestions, manual: true, source: 'suggestions' };
  }
  return { models, manual: true, source: models.length ? source : 'unavailable' };
}

module.exports = { validId, choices, customOptions, withModel, parseList };
