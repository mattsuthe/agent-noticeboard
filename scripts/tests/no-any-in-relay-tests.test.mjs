import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const suite of ['relay', 'tasks', 'conversations', 'live-widgets']) {
  test(suite + ' uses typed Worker bindings', () => {
    const source = readFileSync('tests/' + suite + '.test.ts', 'utf8');
    assert.doesNotMatch(source, /\bas\s+any\b/);
    assert.match(source, /\btestEnv\(/);
  });
}
