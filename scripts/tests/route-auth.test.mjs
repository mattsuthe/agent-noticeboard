import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('each handler has a central method and path policy', () => {
  const index = readFileSync('relay/src/index.ts', 'utf8');
  const policies = readFileSync('relay/src/route-auth.ts', 'utf8');
  assert.doesNotMatch(index, /BOT_TOKEN|NOTIFY_TOKEN|headers.get\("authorization"/);
  assert.ok(index.includes('await authorize(req, env)'));
  assert.ok(index.indexOf('await authorize(req, env)') < index.indexOf('await writeBudget('));
  const routes = [...index.matchAll(/path(?: === |\.startsWith\()"([^"]+)"\)? && method === "(\w+)"/g)];
  assert.ok(routes.length >= 25);
  for (const [, path, method] of routes)
    assert.ok(policies.includes('"' + method + ' ' + path.replace(/\/$/, '/:id') + '":'), method + ' ' + path);
  for (const route of ['GET /tasks', 'POST /tasks', 'POST /tasks/sync', 'GET /tasks/operations/:id',
    'GET /tasks/:id', 'PATCH /tasks/:id', 'DELETE /tasks/:id',
    ...['move','areas','close','reopen','edit','send'].map(action => 'POST /tasks/:id/' + action)])
    assert.ok(policies.includes('"' + route + '":'), route);
  assert.deepEqual([...policies.matchAll(/"([^"]+)": "notify"/g)].map(m => m[1]), ['POST /notify']);
});
