import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import test from 'node:test';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
import { createClient } from '../src/client.js';
import { serve } from '../src/server.js';
import { hasTool, scriptedFixture, until } from './helpers.js';

const source = '<!doctype html><meta charset="utf-8"><h1>报价摘要</h1><p>¥1,250</p>';
const call = (name: string, args: Record<string, unknown>) =>
  fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

test('the scoped workbench reconnects to a real Pi conversation and opens its original verified delivery', async t => {
  const fixture = await scriptedFixture(context => {
    if (!hasTool(context, 'task_submit')) {
      const input = context.messages.findLast(message => message.role === 'user');
      if (!JSON.stringify(input?.content).includes('报价')) return fauxAssistantMessage('工作区已就绪。');
      return call('task_prepare', {
        outcome: '整理供应商报价', deliverables: ['报价摘要.html'], inputs: [], scope: ['仅操作工作区'],
        assumptions: [], questions: [], criteria: [{ text: '报价摘要可核对', method: 'inspect' }],
        checks: [{ type: 'file_exists', path: '报价摘要.html' }],
        budget: { maxEstimatedCostUsd: .25, maxDurationMs: 30000 },
      });
    }
    if (!context.messages.some(message => message.role === 'toolResult' && message.toolName === 'write')) {
      return call('write', { path: '报价摘要.html', content: source });
    }
    return call('task_submit', {
      summary: '三份报价已核对。', artifacts: ['报价摘要.html'],
      criteria: [{ id: 1, status: 'passed', evidence: '核对了报价摘要中的原始金额' }],
    });
  });
  await fixture.runtime.close();
  const socket = createServer();
  await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = (socket.address() as { port: number }).port;
  await new Promise<void>(resolve => socket.close(() => resolve()));
  const config = { ...fixture.settings, port };
  const daemon = await serve(config, { models: fixture.models });
  t.after(async () => { await daemon.close(); await fixture.close(); });
  const origin = 'http://127.0.0.1:' + port;
  const client = createClient(config);
  const other = join(fixture.directory, 'other');
  await mkdir(other);
  const outside = await daemon.runtime.create('其他项目会话', other, [], { chat: true, prepare: true });

  const shell = await fetch(origin + '/workbench');
  assert.equal(shell.status, 200);
  assert.match(shell.headers.get('content-security-policy') ?? '', /script-src 'nonce-/);
  assert.match(await shell.text(), /快速预览/);
  const { url } = await client.request<{ url: string }>('/v1/workbench/link', 'POST', { workspace: fixture.workspace });
  const ticket = new URL(url).hash.slice(1);
  const post = (path: string, value: unknown, token?: string, caller = origin) => fetch(origin + path, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: caller, ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(value),
  });
  assert.equal((await post('/workbench/session', { ticket }, undefined, 'https://elsewhere.invalid')).status, 403);
  const session = await post('/workbench/session', { ticket });
  assert.equal(session.status, 200);
  const { token } = await session.json() as { token: string };
  assert.equal((await post('/workbench/session', { ticket })).status, 401);
  const get = (path: string) => fetch(origin + path, { headers: { authorization: 'Bearer ' + token } });
  assert.equal((await get('/v1/tasks')).status, 401);
  assert.equal((await get('/workbench/threads/' + outside.id)).status, 404);
  const id = randomUUID();
  const start = { id, message: '你好', workspace: other };
  assert.equal((await post('/workbench/threads', start, token)).status, 201);
  assert.equal((await post('/workbench/threads', start, token)).status, 201);
  assert.equal((await daemon.runtime.metadata(id)).workspace, fixture.workspace);
  const route = '/workbench/threads/' + id;
  const snapshot = async () => {
    const response = await get(route);
    assert.equal(response.status, 200);
    return response.json();
  };
  const replied = await until(snapshot, value => value.status === 'answered');
  assert(replied.messages.some((message: { text: string }) => message.text === '工作区已就绪。'));
  const input = { message: '把报价整理成对比页。', requestId: randomUUID() };
  assert.equal((await post(route + '/messages', input, token)).status, 200);
  assert.equal((await post(route + '/messages', input, token)).status, 200);
  const pending = await until(snapshot, value => value.status === 'awaiting_confirmation');
  assert.equal(pending.brief.budget.maxEstimatedCostUsd, .25);
  assert.equal(pending.messages.filter((message: { text: string }) => message.text === input.message).length, 1);
  const confirm = { revision: pending.brief.revision, digest: pending.briefDigest };
  assert.equal((await post(route + '/confirm', { ...confirm, digest: 'old' }, token)).ok, false);
  assert.equal((await post(route + '/confirm', confirm, token)).status, 200);
  const delivered = await until(snapshot, value => value.status === 'completed');
  assert.equal(delivered.files[0]?.name, '报价摘要.html');
  assert.equal(await readFile(join(fixture.workspace, '报价摘要.html'), 'utf8'), source);
  const previewRoute = route + '/files/0/preview';
  const preview = await post(previewRoute, { sha256: delivered.files[0]?.sha256 }, token);
  assert.equal(preview.status, 200);
  const result = await preview.json();
  assert.equal(result.kind, 'page');
  assert.equal(result.url, result.openUrl + '/document');
  const frame = await fetch(new URL(result.url, origin), { headers: { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin' } });
  assert.equal(frame.status, 200);
  assert.match(frame.headers.get('content-security-policy') ?? '', /sandbox allow-scripts/);
  assert.match(await frame.text(), /报价摘要/);
  await writeFile(join(fixture.workspace, '报价摘要.html'), 'modified after verification');
  assert.equal((await post(previewRoute, { sha256: delivered.files[0]?.sha256 }, token)).status, 409);
  const directory = await (await get('/workbench/threads')).json();
  assert.equal(directory.project, fixture.workspace);
  assert.deepEqual(directory.threads.map((thread: { id: string }) => thread.id), [id]);
});
