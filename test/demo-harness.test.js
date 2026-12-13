'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { registry, inputFor, execute } = require('../sidecar/external-harness');
const { withModel } = require('../sidecar/harness-models');

test('documented demo works from a separate workspace without echoing the prompt', async t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'switchyard-demo-'));
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }));
  const file = path.join(cwd, 'registry.json');
  fs.writeFileSync(file, execFileSync(process.execPath, [require.resolve('../examples/demo-harness.cjs'), '--registry']));
  const spec = registry({ SWITCHYARD_HARNESSES_FILE: file, PATH: '' }).get('demo');
  assert.throws(() => withModel(spec, 'unlisted'), /does not offer/);
  const input = inputFor([{ role: 'user', content: 'The private demo prompt' }]);
  for (const id of ['', 'small', 'large']) {
    const reply = await execute(withModel(spec, id), { input, cwd, onEvent() {}, timeoutMs: 10000 });
    assert.equal(reply.text.trim(), 'Local demo received ' + Buffer.byteLength(input) + ' bytes using ' + (id || 'default') + '. No model was contacted.');
  }
});
