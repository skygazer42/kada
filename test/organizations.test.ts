// G05 acceptance scenarios; execution is deferred to the whole G01-G13 integration phase.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import test, { type TestContext } from 'node:test';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { Organizations } from '../src/organizations.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { createRemoteHandler } from '../src/remote.js';
import { scriptedFixture, until } from './helpers.js';

async function directory(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'kada-org-port-')); t.after(() => rm(root, { recursive: true, force: true }));
  const checked: string[] = [], organizations = new Organizations(root, async (scope, id) => { checked.push(scope + ':' + id); });
  const created = await organizations.create({ name: 'Synthetic organization', ownerAccountId: 'boss', requestId: 'create-org' }), id = String(created.id);
  let sequence = 0;
  const change = async (value: Record<string, unknown>, actor?: string) => organizations.change(id, {
    revision: (await organizations.view(id)).revision, requestId: 'change-' + ++sequence, ...value,
  }, actor);
  const invite = async (accountId: string, actor?: string) => {
    const result = await change({ action: 'invite', accountId }, actor); return result.invitation as { id: string };
  };
  const joinMember = async (accountId: string) => {
    const invitation = await invite(accountId);
    await organizations.accept(id, { invitationId: invitation.id, requestId: 'accept-' + accountId }, accountId); return invitation;
  };
  return { root, organizations, id, checked, change, invite, joinMember };
}

test('current department/account policy fences old native grants, including chat input and action approval, and removal cannot be replayed into membership', async t => {
  const f = await directory(t), invitation = await f.joinMember('bob'); await f.joinMember('carol');
  const parent = String((await f.change({ action: 'save-department', name: 'Research', members: ['bob'] })).departmentId);
  await f.change({ action: 'save-department', name: 'Review', parentId: parent, members: ['carol'] });
  const taskId = randomUUID(), devices = new RemoteDevices(f.root, f.organizations), pair = await devices.pair('bob', 'phone');
  await devices.setSharedThread('bob', 'phone', taskId, true, 'view'); await devices.setSharedThread('bob', 'phone', taskId, true, 'replies');
  await devices.setSharedThread('bob', 'phone', taskId, true, 'controls'); await devices.bindAssistantChat('bob', 'phone', taskId);
  await devices.setSharedApproval('bob', 'phone', { taskId, approvalId: '1', digest: 'a'.repeat(64) }, true);
  const raw = await devices.credentials();
  await f.change({ action: 'register-resource', resource: { scope: 'shared-threads', id: taskId, label: 'Original research chat',
    maximum: { role: 'participant', files: true, controls: true, assistantInput: true, approvals: true } } });
  const native = async () => devices.withPairedDevice(raw[0]!.tokenHash, async device => device, 'shared-threads');
  assert.deepEqual((await native())!.sharedThreads, []);
  await f.change({ action: 'save-grant', scope: 'shared-threads', resourceId: taskId, audience: { kind: 'organization' }, decision: 'allow', access: { role: 'viewer' } });
  const inherited = { action: 'save-grant', scope: 'shared-threads', resourceId: taskId,
    audience: { kind: 'department', departmentId: parent, descendants: true }, decision: 'allow', access: { role: 'participant', files: true } };
  await f.change(inherited);
  let current = (await native())!; assert.equal(current.sharedThreads![0]!.replies, true); assert.equal(current.sharedThreads![0]!.files, true);
  assert.equal(current.sharedThreads![0]!.controls, undefined); assert.equal(current.assistantChatTaskId, undefined); assert.deepEqual(current.sharedApprovals, []);
  await f.organizations.withBindings('carol', async bindings => { assert.equal(bindings[0]!.access!.role, 'participant'); });
  await f.change({ action: 'save-grant', scope: 'shared-threads', resourceId: taskId, audience: { kind: 'account', accountId: 'carol' }, decision: 'deny' });
  await f.organizations.withBindings('carol', async bindings => { assert.equal(bindings[0]!.access, null); });
  await f.change({ ...inherited, access: { role: 'participant', assistantInput: true, approvals: true } });
  current = (await native())!; assert.equal(current.assistantChatTaskId, taskId); assert.equal(current.sharedApprovals!.length, 1);
  const second = await devices.pair('bob', 'organization-only');
  await devices.bindAssistantChat('bob', 'organization-only', taskId);
  const secondDevice = (await devices.credentials()).find(row => row.deviceId === second.deviceId)!;
  assert.equal((await devices.withPairedDevice(secondDevice.tokenHash, async device => device))!.assistantChatTaskId, taskId);
  await f.change({ action: 'remove-member', accountId: 'bob' }, 'boss');
  current = (await native())!; assert.deepEqual(current.sharedThreads, []); assert.equal(current.assistantChatTaskId, undefined); assert.deepEqual(current.sharedApprovals, []);
  await assert.rejects(f.organizations.accept(f.id, { invitationId: invitation.id, requestId: 'accept-bob' }, 'bob'), { status: 409 });
  await f.joinMember('bob'); current = (await native())!;
  assert.equal(current.sharedThreads![0]!.replies, undefined); assert.equal(current.assistantChatTaskId, undefined);
  assert.deepEqual((await devices.credentials()).find(row => row.deviceId === 'phone'), raw[0]); assert.equal(pair.accountId, 'bob');
});

test('organization administration preserves the owner, blocks remote resource enrollment, cancels demoted inviter links and rejects cycles without writing', async t => {
  const f = await directory(t); await f.joinMember('admin'); await f.change({ action: 'set-member-role', accountId: 'admin', role: 'admin' });
  const invitation = await f.invite('new-person', 'admin');
  await assert.rejects(f.change({ action: 'remove-member', accountId: 'boss' }, 'admin'), { status: 400 });
  await assert.rejects(f.change({ action: 'register-resource', resource: { scope: 'shared-threads', id: randomUUID(), label: 'Unregistered private chat', maximum: { role: 'viewer' } } }, 'admin'), { status: 403 });
  assert.equal(f.checked.length, 0);
  await assert.rejects(f.change({ action: 'register-resource', resource: { scope: 'shared-threads', id: 'ABCDEFAB-CDEF-4ABC-8DEF-ABCDEFABCDEF', label: 'Noncanonical ID', maximum: { role: 'viewer' } } }), { status: 400 });
  assert.equal(f.checked.length, 0);
  await f.change({ action: 'set-member-role', accountId: 'admin', role: 'member' });
  await assert.rejects(f.organizations.accept(f.id, { invitationId: invitation.id, requestId: 'old-invitation' }, 'new-person'), { status: 404 });
  const parent = String((await f.change({ action: 'save-department', name: 'Parent' })).departmentId);
  const child = String((await f.change({ action: 'save-department', name: 'Child', parentId: parent })).departmentId);
  const before = await readFile(join(f.root, 'organizations.json'), 'utf8');
  await assert.rejects(f.change({ action: 'save-department', id: parent, name: 'Parent', parentId: child }), { status: 409 });
  assert.equal(await readFile(join(f.root, 'organizations.json'), 'utf8'), before);
});

test('paired invitation acceptance and original named-chat access use current organization policy through the real remote routes', async t => {
  const f = await scriptedFixture(() => fauxAssistantMessage('Original organization chat answer.')); t.after(() => f.close());
  const organizations = new Organizations(f.settings.dataDir, async (_scope, id) => { assert.equal((await f.runtime.metadata(id)).id, id); });
  const devices = new RemoteDevices(f.settings.dataDir, organizations), pairing = await devices.pair('member', 'phone');
  const role = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Organization assistant', instructions: 'Read the original organization context.', tools: ['read'] });
  const task = await f.runtime.create('ORG_ORIGINAL_CONTEXT_83', f.workspace, [], { chat: true, assistant: { id: role.id, revision: role.revision } });
  await until(() => f.runtime.status(task.id), row => row.status === 'answered');
  await devices.setSharedThread('member', 'phone', task.id, true, 'view'); await devices.setSharedThread('member', 'phone', task.id, true, 'replies');
  await devices.bindAssistantChat('member', 'phone', task.id);
  const org = await organizations.create({ name: 'Original organization', ownerAccountId: 'owner', requestId: 'org' }), id = String(org.id);
  let sequence = 0;
  const change = async (input: Record<string, unknown>) => organizations.change(id, { revision: (await organizations.view(id)).revision, requestId: 'route-change-' + ++sequence, ...input });
  await change({ action: 'register-resource', resource: { scope: 'shared-threads', id: task.id, label: 'Original chat', maximum: { role: 'participant', assistantInput: true } } });
  const invitation = (await change({ action: 'invite', accountId: 'member' })).invitation as { id: string };
  await change({ action: 'save-grant', scope: 'shared-threads', resourceId: task.id, audience: { kind: 'organization' }, decision: 'allow', access: { role: 'participant', assistantInput: true } });
  let handler: ReturnType<typeof createRemoteHandler>;
  const server = createServer((request, response) => { void handler(request, response).catch(() => response.destroy()); });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done)); t.after(() => new Promise<void>(done => server.close(() => done())));
  const address = server.address(); assert(address && typeof address !== 'string'); const origin = 'http://127.0.0.1:' + address.port;
  handler = createRemoteHandler(f.runtime, { origin, directory: join(f.settings.dataDir, 'remote'), devices: () => devices.credentials(), sharedDevices: devices, organizations });
  const call = (path: string, input?: object) => fetch(origin + '/remote/api' + path, { method: input ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + pairing.token, ...(input ? { 'Content-Type': 'application/json' } : {}) }, body: input ? JSON.stringify(input) : undefined });
  assert.equal((await call('/shared-threads/' + task.id)).status, 404);
  assert.equal((await call('/organizations/' + id + '/accept', { invitationId: invitation.id, requestId: 'route-accept' })).status, 200);
  const history = await call('/assistant-threads/' + task.id); assert.equal(history.status, 200); assert.match(JSON.stringify(await history.json()), /ORG_ORIGINAL_CONTEXT_83/);
  assert.equal((await call('/organizations/' + id + '/changes', { revision: (await organizations.view(id)).revision, requestId: 'escalate', action: 'set-member-role', accountId: 'member', role: 'admin' })).status, 403);
  await change({ action: 'remove-member', accountId: 'member' });
  assert.equal((await call('/shared-threads/' + task.id)).status, 404); assert.equal((await call('/assistant-threads/' + task.id)).status, 404);
  assert.equal((await (await call('/session')).json()).assistantChatTaskId, null);
  assert.match(JSON.stringify(await f.runtime.conversationHistory(task.id)), /ORG_ORIGINAL_CONTEXT_83/);
});
