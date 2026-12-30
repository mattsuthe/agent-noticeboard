import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const [name, size] of [['icon', 1024], ['splash-icon', 1024], ['favicon', 48]]) {
  test('Obsidian Bento ' + name + ' is a square PNG at the required size', () => {
    const bytes = readFileSync('app/assets/' + name + '.png');
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes.toString('ascii', 12, 16), 'IHDR');
    assert.equal(bytes.readUInt32BE(16), size);
    assert.equal(bytes.readUInt32BE(20), size);
  });
}
