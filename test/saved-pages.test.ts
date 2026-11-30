// G09 saved-page acceptance cases; run with final G01-G13 integration acceptance.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:net';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
import { createClient } from '../src/client.js';
import { serve } from '../src/server.js';
import { SavedPages } from '../src/saved-pages.js';
import { pageShareTokenFromSlug } from '../src/ports/saved-page-contracts.js';
import { scriptedFixture, until } from './helpers.js';

async function fixture(t: test.TestContext) {
  const f = await scriptedFixture(() => fauxAssistantMessage(fauxToolCall('task_submit', { summary: 'Verified original page.', artifacts: ['original.html'] }), { stopReason: 'toolUse' }));
  await f.runtime.close();
  await writeFile(join(f.workspace, 'original.html'), '<main>ORIGINAL_PAGE_42<button>Local only</button></main>');
  const socket = createServer(); await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = (socket.address() as { port: number }).port; await new Promise<void>(resolve => socket.close(() => resolve()));
  const settings = { ...f.settings, port }, server = await serve(settings, { models: f.models });
  t.after(async () => { await server.close(); await f.close(); });
  const task = await server.runtime.create('Deliver the original page.', f.workspace);
  await until(() => server.runtime.status(task.id), value => value.status === 'completed');
  const status = await server.runtime.status(task.id), artifact = status.goal!.mechanical!.files.find(file => file.path.endsWith('original.html'))!;
  const input = { requestId: 'save-original', revision: 0, workspace: f.workspace, title: 'Original\n page', source: { taskId: task.id, index: 0, sha256: artifact.sha256 } };
  const client = createClient(settings);
  const saved = await client.request<{ id: string; revision: number; currentVersion: number }>('/v1/pages', 'POST', input);
  return { f, settings, server, client, task, input, saved, path: '/v1/pages/' + saved.id, query: '?workspace=' + encodeURIComponent(f.workspace) };
}

test('verified page versions survive source edits/reopen, reject stale requests and remain private until explicitly shared', async t => {
  const x = await fixture(t), { client, path, query } = x;
  const current = await client.request<{ title: string; visibility: string; versions: unknown[] }>(path + query);
  assert.equal(current.title, 'Original page'); assert.equal(current.visibility, 'private');
  assert.equal(current.versions.length, 1);
  assert.deepEqual(await client.request('/v1/pages', 'POST', x.input), x.saved);
  await assert.rejects(client.request('/v1/pages', 'POST', { ...x.input, title: 'Different request' }), /different content/);
  await writeFile(join(x.f.workspace, 'original.html'), '<main>UNVERIFIED_CHANGE_73</main>');
  assert.match((await client.request<{ source: string }>(path + '/source' + query)).source, /ORIGINAL_PAGE_42/);
  await assert.rejects(client.request('/v1/pages', 'POST', { ...x.input, id: x.saved.id, revision: 1, requestId: 'save-changed' }), /changed/);
  const key = (await readFile(join(x.settings.dataDir, 'token'), 'utf8')).trim();
  const reopened = new SavedPages(x.settings.dataDir, id => x.server.runtime.status(id), key);
  assert.match((await reopened.read(x.f.workspace, x.saved.id)).source, /ORIGINAL_PAGE_42/);
  const preview = await client.request<{ url: string }>(path + '/preview' + query, 'POST', {});
  const page = await fetch(preview.url + '/document', { headers: { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' } });
  assert.equal(page.status, 200); assert.match(page.headers.get('Content-Security-Policy')!, /connect-src 'none'/);
  assert.match(await page.text(), /ORIGINAL_PAGE_42/);
  await assert.rejects(client.request(path + '/link' + query, 'POST', { revision: 1 }), /enable/);
  await assert.rejects(client.request(path + '/changes' + query, 'POST', { requestId: 'stale-change', revision: 99, title: 'No' }), /changed/);
});

test('explicit bearer sharing and its preview are revoked by private/archive and by daemon-key rotation', async t => {
  const x = await fixture(t), { client, path, query } = x;
  const shared = await client.request<{ revision: number }>(path + '/changes' + query, 'POST', { requestId: 'enable-share', revision: 1, visibility: 'link' });
  const link = await client.request<{ url: string }>(path + '/link' + query, 'POST', { revision: shared.revision });
  const response = await fetch(link.url, { redirect: 'manual' }); assert.equal(response.status, 302);
  const preview = response.headers.get('location')!;
  assert.equal((await fetch(preview)).status, 200);
  assert.equal((await fetch('http://127.0.0.1:' + x.settings.port + '/v1/pages' + query)).status, 401);
  const list = JSON.stringify(await client.request('/v1/pages' + query));
  assert(!list.includes('shareUrl')); assert(!list.includes('enable-share')); assert(!list.includes('"hash"'));
  const token = pageShareTokenFromSlug(new URL(link.url).pathname.split('/').at(-1)!)!;
  const rotated = new SavedPages(x.settings.dataDir, id => x.server.runtime.status(id), '0'.repeat(64));
  await assert.rejects(rotated.shared(token), /unavailable/);
  const changed = await client.request<{ revision: number }>(path + '/changes' + query, 'POST', { requestId: 'revoke-share', revision: shared.revision, visibility: 'private' });
  assert.equal((await fetch(link.url, { redirect: 'manual' })).status, 404);
  assert.equal((await fetch(preview)).status, 404);
  const archived = await client.request<{ revision: number }>(path + '/changes' + query, 'POST', { requestId: 'archive-page', revision: changed.revision, archived: true });
  await assert.rejects(client.request(path + '/source' + query), /unavailable/);
  await assert.rejects(client.request(path + '/changes' + query, 'POST', { requestId: 'share-archived', revision: archived.revision, visibility: 'link' }), /Restore/);
  await client.request(path + '/changes' + query, 'POST', { requestId: 'restore-page', revision: archived.revision, archived: false });
  assert.equal((await fetch(link.url, { redirect: 'manual' })).status, 404);
  assert.match((await client.request<{ source: string }>(path + '/source' + query)).source, /ORIGINAL_PAGE_42/);
});
