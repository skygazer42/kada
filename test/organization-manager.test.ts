// Deferred acceptance only; do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Organizations } from '../src/organizations.js';

test('invitation inbox and receipts follow the exact account; lost management does not erase the original receipt', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kada-org-manager-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const organizations = new Organizations(root, async () => {});
  const created = await organizations.create({ name: 'Synthetic team', ownerAccountId: 'owner', requestId: 'create' });
  const id = String(created.id);
  const change = async (requestId: string, value: Record<string, unknown>, actor?: string) => organizations.change(id, {
    revision: (await organizations.view(id)).revision, requestId, ...value,
  }, actor);
  await change('invite-admin', { action: 'invite', accountId: 'admin' });
  const invitations = await organizations.invitations('admin');
  assert.equal(invitations.length, 1);
  assert.deepEqual(await organizations.invitations('other'), []);
  await organizations.accept(id, { invitationId: invitations[0]!.invitationId, requestId: 'join' }, 'admin');
  assert.deepEqual(await organizations.invitations('admin'), []);
  await change('promote', { action: 'set-member-role', accountId: 'admin', role: 'admin' });
  const result = await change('demote-self', { action: 'set-member-role', accountId: 'admin', role: 'member' }, 'admin');
  assert.deepEqual(await organizations.operation(id, 'demote-self', 'admin'), { result });
  assert.deepEqual(await organizations.operation(id, 'demote-self', 'other'), { result: null });
  assert.deepEqual(await organizations.operation(null, 'create'), { result: created });
  assert.throws(() => organizations.operation(null, 'create', 'admin'), { status: 403 });
  await assert.rejects(organizations.accessFor(id, 'owner', 'admin'), { status: 403 });
  assert.deepEqual((await organizations.accessFor(id, 'admin', 'owner')).resources, []);
});
