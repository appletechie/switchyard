'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

test('repo inventory assigns first matching rule and reports unclaimed roots', async () => {
  const { areaOf } = await import('../scripts/repo-audit.mjs');
  assert.equal(areaOf('frontend/app/headquarters.js'), 'web-shell');
  assert.equal(areaOf('frontend/renderer3d/foundry-3d.js'), 'scene');
  assert.equal(areaOf('sidecar/index.js'), 'host');
  assert.equal(areaOf('sidecar/remote/client.js'), 'integrations');
  assert.equal(areaOf('shared/turnkinds.js'), 'contracts');
  assert.equal(areaOf('new-service/index.js'), 'unassigned');
});

test('repo guard follows literal imports, resolves relative paths and ignores comments and tests', async () => {
  const { browserImports } = await import('../scripts/repo-audit.mjs');
  const edges = browserImports([
    ['sidecar/services/example.js', `
      // require('../../frontend/app/old.js');
      /* import '../../frontend/app/ignored.js'; */
      const helper = require('../lib/helper');
      const a = require('../../frontend/app/a');
      const b = require.resolve('../../frontend/app/b.js');
      const c = require(path.join(__dirname, '..','..', 'frontend', 'app', 'c.js'));
      const d = require('../../frontend/app/a.js');
    `],
    ['relay/example.mjs', `import {views} from '../frontend/app/views.js';`],
    ['bin/lib/app-modules.js', "const cli = req('cli.js');"],
    ['shared/common.mjs', `export{x}from'../frontend/app/x.js'; import('../frontend/app/z.js?v=2');`],
    ['frontend/index.js', "require('./app/within-frontend.js')"],
    ['test/smoke.test.js', "require('../frontend/app/fake.js')"],
  ]);
  assert.deepEqual([...edges], [
    'bin/lib/app-modules.js -> frontend/app/cli.js',
    'relay/example.mjs -> frontend/app/views.js',
    'shared/common.mjs -> frontend/app/x.js',
    'shared/common.mjs -> frontend/app/z.js',
    'sidecar/services/example.js -> frontend/app/a.js',
    'sidecar/services/example.js -> frontend/app/b.js',
    'sidecar/services/example.js -> frontend/app/c.js',
  ]);
});
