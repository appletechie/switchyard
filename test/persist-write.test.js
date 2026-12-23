'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeAtomic } = require('../sidecar/persist/write');

test('a late storage error keeps the previous save and removes the temporary file', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'persist-write-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'save.json');
  writeAtomic({ fs, path }, file, 'previous');
  for (const failSync of [false, true]) {
    let closes = 0;
    const disk = {
      ...fs,
      fsyncSync(fd) {
        if (failSync) throw Object.assign(new Error('sync failed'), { code: 'EIO' });
        fs.fsyncSync(fd);
      },
      closeSync(fd) {
        closes++;
        fs.closeSync(fd);
        throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      }
    };
    assert.throws(() => writeAtomic({ fs: disk, path }, file, 'next'), { code: failSync ? 'EIO' : 'ENOSPC' });
    assert.equal(closes, 1);
    assert.equal(fs.readFileSync(file, 'utf8'), 'previous');
    assert.deepEqual(fs.readdirSync(root), ['save.json']);
  }
  writeAtomic({ fs, path }, file, 'recovered');
  assert.equal(fs.readFileSync(file, 'utf8'), 'recovered');
});
