import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app, pool } from '../src/server.js';

let server;
let baseUrl;
const testSlug = `test-note-${Date.now()}`;

test.before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  await pool.query('DELETE FROM notes WHERE slug = $1', [testSlug]);
  await pool.end();
  server.close();
});

test('POST -> duplicate 409 -> GET -> PATCH -> DELETE -> 404', async () => {
  const createRes = await fetch(`${baseUrl}/api/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: testSlug, title: 'Verify 23505 handling', severity: 'high' }),
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.status, 'open');

  const dupRes = await fetch(`${baseUrl}/api/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug: testSlug, title: 'Duplicate slug', severity: 'low' }),
  });
  assert.equal(dupRes.status, 409);

  const listRes = await fetch(`${baseUrl}/api/notes?severity=high`);
  assert.equal(listRes.status, 200);
  const list = await listRes.json();
  assert.ok(list.some((n) => n.id === created.id));

  const patchRes = await fetch(`${baseUrl}/api/notes/${created.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'mitigated' }),
  });
  assert.equal(patchRes.status, 200);
  const patched = await patchRes.json();
  assert.equal(patched.status, 'mitigated');

  const delRes = await fetch(`${baseUrl}/api/notes/${created.id}`, { method: 'DELETE' });
  assert.equal(delRes.status, 204);

  const missingRes = await fetch(`${baseUrl}/api/notes/${created.id}`, { method: 'DELETE' });
  assert.equal(missingRes.status, 404);
});
