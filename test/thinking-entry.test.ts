import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';
import { ChatSession } from '../src/chat.js';
import { createClient } from '../src/client.js';
import { serve } from '../src/server.js';
import { VERSION } from '../src/version.js';
import { hasTool, scriptedFixture, until } from './helpers.js';

const ref = { provider: 'thinking-entry', modelId: 'reasoner' };
test('new owner API, chat and CLI tasks preserve exact thinking overrides while opinions validate a different model', async t => {
  const f = await scriptedFixture(() => assert.fail('Fallback model must not be used.'));
  await f.runtime.close();
  const provider = fauxProvider({ provider: ref.provider, models: [{ id: ref.modelId, reasoning: true }, { id: 'plain', reasoning: false }] });
  provider.setResponses(Array.from({ length: 32 }, () => (context, options, _state, model) => {
    const text = String(context.messages.find(message => message.role === 'user')?.content);
    const expected = model.id === 'plain' || text.includes('off') ? undefined : 'high';
    assert.equal(options?.reasoning, expected);
    if (hasTool(context, 'task_prepare') && text.includes('Seed')) return fauxAssistantMessage('Original source ready.');
    return fauxAssistantMessage(fauxToolCall(hasTool(context, 'task_prepare') ? 'task_prepare' : 'task_submit', hasTool(context, 'task_prepare')
      ? { outcome: 'Check native thinking.', deliverables: ['Text'], inputs: [], scope: ['Native options'], assumptions: [], questions: [], criteria: [{ text: 'Options checked', method: 'inspect' }] }
      : { summary: 'Native option checked.', artifacts: [] }), { stopReason: 'toolUse' });
  }));
  f.models.setProvider(provider.provider);
  const socket = createServer(); await new Promise<void>(done => socket.listen(0, '127.0.0.1', done));
  const port = (socket.address() as { port: number }).port; await new Promise<void>(done => socket.close(() => done()));
  const config = { ...f.settings, port, model: ref }, host = await serve(config, { models: f.models });
  t.after(async () => { await host.close(); await f.close(); });
  const client = createClient(config);
  assert.equal(await client.healthy('thinking-levels'), true);
  const source = await client.request<{ id: string; thinkingLevel: string }>('/v1/tasks', 'POST', { objective: 'Seed original high source.', workspace: f.workspace, mode: 'chat', thinkingLevel: 'high' });
  assert.equal(source.thinkingLevel, 'high');
  await until(() => host.runtime.status(source.id), row => row.status === 'answered');
  const request = { title: 'Different model', message: 'Use off on the plain model.', requestId: 'unsupported-inheritance', modelSelection: { ...ref, modelId: 'plain' } };
  await assert.rejects(host.runtime.startThread(source.id, request), /thinking|supports/i);
  const opinion = await host.runtime.startThread(source.id, { ...request, thinkingLevel: 'off' });
  assert.equal((await host.runtime.metadata(opinion.id)).thinkingLevel, 'off');
  const chat = new ChatSession(client, () => {}, f.workspace, undefined, undefined, undefined, undefined, 'high');
  await chat.handle('Seed another high chat.');
  assert.equal((await host.runtime.metadata(chat.taskId!)).thinkingLevel, 'high');
  const file = join(f.directory, 'thinking-config.json'); await writeFile(file, JSON.stringify(config));
  const result = await promisify(execFile)(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'run', 'Use off thinking.', '--thinking', 'off',
    '--workspace', f.workspace, '--yes', '--detach', '--config', file], { cwd: process.cwd() });
  const id = /Task: ([a-f0-9-]{36})/.exec(result.stdout)?.[1]; assert(id);
  assert.equal((await host.runtime.metadata(id)).thinkingLevel, 'off');
  const done = await until(() => host.runtime.status(id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed');
});

test('old daemons cannot silently discard an explicit thinking selection from CLI or ordinary chat', async t => {
  const f = await scriptedFixture(() => assert.fail('Unused.'));
  let writes = 0;
  const old = createServer((req, res) => {
    if (req.method !== 'GET') writes++;
    res.setHeader('Content-Type', 'application/json').end(req.url === '/health'
      ? JSON.stringify({ status: 'ok', version: VERSION, capabilities: ['ordinary-chat', 'named-assistants'] }) : '[]');
  });
  await new Promise<void>(done => old.listen(0, '127.0.0.1', done));
  t.after(async () => { old.closeAllConnections(); await new Promise<void>(done => old.close(() => done())); await f.close(); });
  const config = { ...f.settings, port: (old.address() as { port: number }).port }, file = join(f.directory, 'old-thinking.json');
  await writeFile(file, JSON.stringify(config)); await writeFile(join(f.directory, 'token'), 'old-thinking-fixture');
  await assert.rejects(promisify(execFile)(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'run', 'Explicit thinking.', '--thinking', 'high', '--detach', '--config', file]), /推理级别/);
  const events: string[] = [], chat = new ChatSession(createClient(config), event => events.push(event.text), f.workspace, undefined, undefined, undefined, undefined, 'high');
  await assert.rejects(chat.handle('Seed high chat.'), /推理级别/);
  assert.equal(writes, 0);
});
