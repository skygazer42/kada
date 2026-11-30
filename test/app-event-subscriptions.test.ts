// G06 integration cases; run in the final G01-G13 acceptance phase.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { AppEventSubscriptions } from '../src/app-event-subscriptions.js';
import { LocalRoutines, type RoutineOccurrence } from '../src/routines.js';
import { BrokerError, type AppTriggerBroker, type BrokerEvent, type BrokerInventory, type BrokerTriggerType } from '../src/ports/app-trigger-broker.js';
import { until } from './helpers.js';

async function fixture(t: TestContext, lostCreate = false) {
  const root = await mkdtemp(join(tmpdir(), 'kada-app-events-')); t.after(() => rm(root, { recursive: true, force: true }));
  const tokenEnv = 'KADA_TEST_APP_EVENT_TOKEN', previous = process.env[tokenEnv]; process.env[tokenEnv] = 'synthetic-app-service-credential';
  t.after(() => { if (previous === undefined) delete process.env[tokenEnv]; else process.env[tokenEnv] = previous; });
  const runs: RoutineOccurrence[] = [], routines = new LocalRoutines({ dataDir: root, execute: async occurrence => { runs.push(occurrence); return { status: 'notified' }; } });
  t.after(() => routines.close());
  const rule = await routines.create({ id: 'app-notify', action: 'notify', objective: 'Notify only the approved object change.', schedule: { kind: 'event' },
    event: { source: 'webhook', type: 'app.object.changed', equals: { objectId: 'object-17' } } });
  const type: BrokerTriggerType = { slug: 'APP_OBJECT_CHANGED', toolkit: 'exampleapp', name: 'Object changed', description: 'Synthetic app event',
    config: { properties: { label: { type: 'string' } }, required: ['label'] }, payload: {} };
  const bindings = new Map<string, BrokerInventory['triggers'][number]>([['foreign', { triggerId: 'foreign', slug: 'FOREIGN', toolkit: 'otherapp',
    connectedAccountId: 'ca_other', enabled: true, remote: { state: 'enabled', config: {} }, dropped: {} }]]);
  const operations: string[] = [], events: BrokerEvent[] = []; let creates = 0, reads = 0;
  const broker: AppTriggerBroker = {
    async triggerTypes() { return { exampleapp: { types: [type] } }; }, async triggerType() { return type; },
    async create(input) {
      creates++; bindings.set('owned', { triggerId: 'owned', slug: input.slug, toolkit: type.toolkit, connectedAccountId: input.connectedAccountId,
        enabled: true, remote: { state: 'enabled', config: input.config }, dropped: {} });
      if (lostCreate) throw new BrokerError('Synthetic accepted create with lost response.', 0);
      return { triggerId: 'owned' };
    },
    async setEnabled(id, enabled) { operations.push('enable:' + id + ':' + enabled); const binding = bindings.get(id)!; binding.enabled = enabled; binding.remote!.state = enabled ? 'enabled' : 'disabled'; },
    async remove(id) { operations.push('remove:' + id); bindings.delete(id); },
    async inventory() { reads++; return { triggers: structuredClone([...bindings.values()]), unbound: [], limits: { plan: 'desktop', eventsPerDay: 100 }, usage: { eventsToday: events.length } }; },
    async poll({ after }) { const batch = events.filter(event => event.seq > after); return { events: structuredClone(batch), cursor: batch.at(-1)?.seq ?? after }; },
    async testEvent() { assert.fail('No external test event is requested.'); },
  };
  const service = new AppEventSubscriptions(root, routines, { url: 'https://apps.example.test', tokenEnv }, broker); t.after(() => service.close());
  const input = { requestId: 'save-app-event', name: 'Approved object events', enabled: true, spec: { routineId: rule.id, routineRevision: rule.revision,
    toolkit: type.toolkit, slug: type.slug, connectedAccountId: 'ca_owned', config: { label: 'approved' },
    fields: { objectId: '/data/id', detail: '/data/password' } } };
  const saved = await service.save(input), id = saved.id;
  return { root, service, routines, id, input, bindings, operations, events, runs, creates: () => creates, reads: () => reads, tokenEnv };
}

test('a provider registration reaches native Pi event receipts; cursor replay does not duplicate execution and pause/remove preserve other remote subscriptions', async t => {
  const f = await fixture(t); await f.service.synchronize(); assert.equal(f.creates(), 1);
  f.events.push({ seq: 1, id: 'original-provider-delivery', kind: 'message', triggerId: 'owned', receivedAt: Date.now() + 1000,
    event: { data: { id: 'object-17', password: 'SYNTHETIC_PRIVATE_73', unselected: 'NEVER_DELIVER_51' } } });
  await f.service.synchronize(); await until(() => f.routines.history('app-notify'), rows => rows.some(row => row.status === 'notified'));
  assert.equal(f.runs.length, 1); assert.equal(f.runs[0]!.objective, 'Notify only the approved object change.');
  assert.equal(f.runs[0]!.event!.webhook!.data.detail, '[credential]');
  assert(!JSON.stringify(f.runs).includes('SYNTHETIC_PRIVATE_73')); assert(!JSON.stringify(f.runs).includes('NEVER_DELIVER_51'));
  const path = join(f.root, 'app-event-subscriptions.json'), state = JSON.parse(await readFile(path, 'utf8'));
  for (const value of Object.values(state.cursors) as { after: number }[]) value.after = 0;
  await writeFile(path, JSON.stringify(state)); await f.service.synchronize(); assert.equal(f.runs.length, 1);
  const paused = await f.service.save({ ...f.input, id: f.id, revision: (await f.service.inspect(f.id)).revision, requestId: 'pause-app-events', enabled: false });
  await f.service.synchronize(); assert.equal(f.bindings.get('owned')!.enabled, false);
  await f.service.remove(f.id, { revision: paused.revision, requestId: 'remove-app-events' }); await f.service.synchronize();
  assert(!f.bindings.has('owned')); assert(f.bindings.has('foreign')); assert(!f.operations.some(op => op.includes('foreign')));
  const calls = f.operations.length; await f.service.synchronize(); assert.equal(f.operations.length, calls);
});

test('unknown registration is never recreated blindly; reviewed adoption, account fences and credential changes retain their original scope', async t => {
  const f = await fixture(t, true); await f.service.synchronize(); await f.service.synchronize();
  assert.equal(f.creates(), 1); assert.equal((await f.service.inspect(f.id)).state, 'unknown');
  const inventory = await f.service.inventory(), binding = inventory.triggers.find(row => row.triggerId === 'owned')!;
  await f.service.adopt(f.id, { revision: 1, requestId: 'adopt-reviewed', remoteId: 'owned', bindingHash: binding.bindingHash });
  await f.service.synchronize(); assert.equal((await f.service.inspect(f.id)).state, 'active'); assert.equal(f.creates(), 1);
  f.bindings.get('owned')!.connectedAccountId = 'ca_someone_else'; const calls = f.operations.length;
  await f.service.synchronize(); assert.equal((await f.service.inspect(f.id)).problem, 'remote_binding_mismatch'); assert.equal(f.operations.length, calls);
  process.env[f.tokenEnv] = 'synthetic-rotated-service-credential'; const reads = f.reads();
  await assert.rejects(f.service.synchronize(false), { status: 409 }); assert.equal(f.reads(), reads);
});

test('pausing a stale native task binding preserves its original spec and receipt without authorizing reactivation', async t => {
  const f = await fixture(t);
  await f.routines.pause('app-notify');
  const request = { revision: 1, requestId: 'pause-stale-binding', enabled: false };
  const paused = await f.service.setEnabled(f.id, request);
  assert.deepEqual(await f.service.setEnabled(f.id, request), paused);
  assert.deepEqual(await f.service.operation(request.requestId), { result: paused });
  const current = await f.service.inspect(f.id);
  assert.equal(current.enabled, false);
  assert.deepEqual(current.spec, f.input.spec);
  await assert.rejects(f.service.setEnabled(f.id, { revision: paused.revision, requestId: 'enable-stale-binding', enabled: true }), { status: 409 });
  assert.deepEqual(await f.service.operation('enable-stale-binding'), { result: null });
  assert.equal(f.creates(), 0);
});
