import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

test('every migrated table is probed on public health and verified on backup', () => {
  const health = readFileSync('relay/src/reliability.ts', 'utf8').split('await env.DB.batch([')[1].split(']);')[0];
  const backup = readFileSync('scripts/backup-d1.mjs', 'utf8').split('for (const name of ')[1].split(')')[0];
  const sql = readdirSync('relay/migrations').filter(f => f.endsWith('.sql'))
    .map(f => readFileSync('relay/migrations/' + f, 'utf8')).join('\n');
  const tables = [...sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?(\w+)/gi)].map(m => m[1]);
  assert.ok(tables.includes('live_widgets'));
  for (const table of tables) {
    assert.ok(health.includes('FROM ' + table + ' LIMIT'), 'health missing ' + table);
    assert.ok(backup.includes("'" + table + "'"), 'backup missing ' + table);
  }
});
