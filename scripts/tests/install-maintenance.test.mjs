import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveNode, maintenancePlist } from '../install-maintenance.mjs';

test('runs the installer through a symlink', t => {
  const dir = mkdtempSync(join(process.cwd(), 'installer-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const link = join(dir, 'install.mjs');
  symlinkSync(fileURLToPath(new URL('../install-maintenance.mjs', import.meta.url)), link);
  // Stop at the platform guard before touching launchd or the user's checkout.
  const guard = "data:text/javascript,Object.defineProperty(process,'platform',{value:'linux'})";
  const result = spawnSync(process.execPath, ['--import', guard, link], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /This optional local scheduler uses macOS launchd/);
});

test('uses only a stable link to the same Node version', () => {
  const current = '/opt/homebrew/Cellar/node@24/24.1/bin/node';
  for (const link of ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/opt/homebrew/opt/node@24/bin/node']) {
    assert.equal(resolveNode(current, path => path === link ? current : path), link);
  }
  assert.equal(resolveNode(current, path => {
    if (path !== current) throw new Error('dangling');
    return current;
  }), current);
});
test('escapes launchd arguments and includes only configured settings', () => {
  const args = { nodeExecutable: '/bin/node', runner: '/A & B/run', state: '/state', checkout: '/<project>' };
  const xml = maintenancePlist(args);
  assert.match(xml, /<string>\/bin\/node<\/string><string>\/A &amp; B\/run<\/string>/);
  assert.match(xml, /&lt;project&gt;/);
  assert.match(xml, /Hour<\/key><integer>8.*Minute<\/key><integer>20/);
  assert.doesNotMatch(xml, /NOTICEBOARD_RELAY_URL/);
  assert.match(maintenancePlist({...args, relay:'https://your-relay.workers.dev'}), /NOTICEBOARD_RELAY_URL/);
});
