// G04 acceptance cases; run in the final G01-G13 integrated phase.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { createRemoteHandler } from '../src/remote.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { scriptedFixture, until } from './helpers.js';

async function fixture(t: TestContext) {
  const contexts: string[] = [];
  const f = await scriptedFixture(context => {
    contexts.push(JSON.stringify(context.messages));
    return fauxAssistantMessage('NAMED_CHANNEL_REPLY_' + contexts.length);
  });
  t.after(() => f.close());
  const devices = new RemoteDevices(f.settings.dataDir);
  const phone = await devices.pair('owner', 'phone'), desktop = await devices.pair('owner', 'desktop');
  const role = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Original channel assistant', instructions: 'NAMED_CHANNEL_ROLE', tools: ['read'] });
  const task = await f.runtime.create('OWNER_CHANNEL_HISTORY_37', f.workspace, [], { chat: true, assistant: { id: role.id, revision: role.revision } });
  await until(() => f.runtime.status(task.id), row => row.status === 'answered');
  let handler: ReturnType<typeof createRemoteHandler>;
  const server = createServer((request, response) => {
    void handler(request, response).then(handled => { if (!handled) response.writeHead(404).end(); }).catch(() => response.destroy());
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done())));
  const address = server.address(); assert(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  handler = createRemoteHandler(f.runtime, { directory: join(f.settings.dataDir, 'remote'), origin,
    devices: () => devices.credentials(), sharedDevices: devices });
  const call = (token: string, path: string, init?: RequestInit) => fetch(origin + '/remote/api' + path, {
    ...init, headers: { Authorization: 'Bearer ' + token, ...init?.headers },
  });
  const share = async (deviceId: string) => {
    await devices.setSharedThread('owner', deviceId, task.id, true, 'view');
    await devices.setSharedThread('owner', deviceId, task.id, true, 'replies');
  };
  return { ...f, contexts, devices, phone, desktop, role, task, call, share, path: '/assistant-threads/' + task.id };
}
const message = (messageId: string, text: string, attachmentIds: string[] = []) => ({ method: 'POST',
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId, text, attachmentIds }) });

test('two paired channels continue the exact named chat and native history; old shares alone do not allow input', async t => {
  const f = await fixture(t);
  await f.share('phone'); await f.share('desktop');
  assert.equal((await f.call(f.phone.token, f.path + '/messages', message('before-binding', 'Denied.'))).status, 404);
  await f.devices.bindAssistantChat('owner', 'phone', f.task.id);
  await f.devices.bindAssistantChat('owner', 'desktop', f.task.id);
  const initial = await (await f.call(f.phone.token, f.path)).json();
  assert.equal(initial.taskId, f.task.id); assert.match(JSON.stringify(initial.messages), /OWNER_CHANNEL_HISTORY_37/);
  assert.equal(initial.task.brief, null); assert.deepEqual(initial.task.controls, []);
  const request = message('same-platform-id', 'PHONE_INPUT_29');
  const accepted = await f.call(f.phone.token, f.path + '/messages', request); assert.equal(accepted.status, 202);
  const receipt = await accepted.json(); assert.equal(receipt.taskId, f.task.id);
  await until(() => f.runtime.status(f.task.id), row => row.status === 'answered' && row.messages.some(item => JSON.stringify(item).includes('PHONE_INPUT_29')));
  const calls = f.contexts.length;
  assert.equal((await f.call(f.phone.token, f.path + '/messages', request)).status, 200);
  assert.equal(f.contexts.length, calls);
  assert.equal((await f.call(f.phone.token, f.path + '/messages', message('same-platform-id', 'Changed.'))).status, 409);
  assert.equal((await f.call(f.desktop.token, f.path + '/messages', message('same-platform-id', 'DESKTOP_INPUT_47'))).status, 202);
  await until(() => f.runtime.status(f.task.id), row => row.status === 'answered' && row.messages.some(item => JSON.stringify(item).includes('DESKTOP_INPUT_47')));
  assert.match(f.contexts.at(-1)!, /OWNER_CHANNEL_HISTORY_37/); assert.match(f.contexts.at(-1)!, /PHONE_INPUT_29/);
  assert.equal((await f.runtime.metadata(f.task.id)).assistant!.id, f.role.id);
  await f.devices.setSharedThread('owner', 'phone', f.task.id, false, 'replies');
  assert.equal((await f.call(f.phone.token, f.path + '/messages', message('revoked', 'Denied.'))).status, 404);
  assert.equal((await (await f.call(f.phone.token, '/session')).json()).assistantChatTaskId, null);
  assert.equal((await f.call(f.desktop.token, f.path)).status, 200);
  assert.equal((await f.call(f.phone.token, '/conversations/assistant:' + f.task.id)).status, 404);
});

test('bound attachments enter the original workspace; downloads need their separate current grant', async t => {
  const f = await fixture(t); await f.share('phone'); await f.devices.bindAssistantChat('owner', 'phone', f.task.id);
  const bytes = Buffer.from('ORIGINAL_CHANNEL_FILE_61');
  const uploaded = await f.call(f.phone.token, f.path + '/uploads', { method: 'POST', body: bytes,
    headers: { 'Content-Type': 'text/plain', 'X-Kada-Filename': 'context.txt', 'X-Kada-Sha256': createHash('sha256').update(bytes).digest('hex') } });
  assert.equal(uploaded.status, 201); const file = await uploaded.json();
  assert.equal((await f.call(f.phone.token, f.path + '/messages', message('with-file', 'Read this file.', [file.id]))).status, 202);
  await until(() => f.runtime.status(f.task.id), row => row.status === 'answered' && row.messages.some(item => JSON.stringify(item).includes('attachments/' + file.id)));
  assert.deepEqual(await readFile(join(f.workspace, 'attachments', file.id, 'context.txt')), bytes);
  const attachmentPath = f.path + '/attachments/with-file/' + file.id;
  assert.equal((await f.call(f.phone.token, attachmentPath)).status, 403);
  const hidden = await (await f.call(f.phone.token, f.path)).json();
  assert.deepEqual(hidden.messages.find((row: { attachments?: unknown[] }) => row.attachments)?.attachments, []);
  await f.devices.setSharedThread('owner', 'phone', f.task.id, true, 'files');
  assert.deepEqual(Buffer.from(await (await f.call(f.phone.token, attachmentPath)).arrayBuffer()), bytes);
  await f.devices.setSharedThread('owner', 'phone', f.task.id, false, 'files');
  assert.equal((await f.call(f.phone.token, attachmentPath)).status, 403);
  await f.devices.revoke('owner', 'phone');
  assert.equal((await f.call(f.phone.token, f.path)).status, 401);
});
