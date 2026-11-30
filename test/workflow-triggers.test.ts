// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { LocalRoutines, type RoutineInput } from '../src/routines.js';
import { parseWorkflowSave, validateWorkflowTriggerBinding, workflowRoute, type TeamWorkflow } from '../src/team-workflows.js';

const taskId = '00000000-0000-4000-8000-000000000001', teamId = '00000000-0000-4000-8000-000000000002';
const workflow: TeamWorkflow = { id: 'message-flow', revision: 1, roomRevision: 1, title: 'Original flow', maxVisits: 8,
  steps: [{ type: 'trigger', title: 'New human input', triggerType: 'message', next: 1 }, { type: 'end', title: 'End', status: 'completed', message: '' }] };

async function fixture(t: TestContext, source: () => Promise<number> = async () => 10) {
  const root = await mkdtemp(join(tmpdir(), 'kada-workflow-trigger-')); t.after(() => rm(root, { recursive: true, force: true }));
  const service = new LocalRoutines({ dataDir: root, validateMessageSource: source, validateRoom: async () => {}, validateWorkflow: async () => {},
    execute: async occurrence => ({ status: 'started', room: { ...occurrence.room!, turnId: occurrence.id } }) });
  t.after(() => service.close());
  const input: RoutineInput = { id: 'original-message-rule', action: 'room', workspace: root, objective: 'Use only original permissions.',
    room: { id: teamId, revision: 1, memberId: taskId }, workflow: { id: workflow.id, revision: 1 },
    schedule: { kind: 'event' }, message: { taskId, keyword: 'deploy' }, budget: { maxEstimatedCostUsd: 0.1, maxDurationMs: 60000 } };
  return { service, input };
}

test('trigger nodes use native routing and an exact matching automatic binding; saving a manual marker does not imply a schedule', () => {
  const { roomRevision, ...definition } = workflow;
  const parsed = parseWorkflowSave({ ...definition, revision: 0, team_id: teamId, room_revision: roomRevision });
  assert.equal(parsed.steps[0]!.type, 'trigger');
  assert.deepEqual(workflowRoute(workflow, 0, ''), { next: 1 });
  validateWorkflowTriggerBinding(workflow, { schedule: { kind: 'event' }, message: { taskId, keyword: 'deploy' } });
  assert.throws(() => validateWorkflowTriggerBinding(workflow, { schedule: { kind: 'daily', time: '09:00', timeZone: 'UTC' } }));
  assert.throws(() => validateWorkflowTriggerBinding({ steps: [{ type: 'trigger', title: 'Manual', triggerType: 'manual' }] }, { schedule: { kind: 'event' } }));
});

test('original message proof, input baseline, keyword result and native occurrence receipts prevent API spoofing and replay', async t => {
  const { service, input } = await fixture(t), saved = await service.create(input);
  assert.equal((await service.messageSource(saved.id))!.cursor, 10);
  const observation = { taskId, submissionId: 11, text: 'Please deploy the original change.' };
  const event = { source: 'message', type: 'user.message', eventId: 'message-' + createHash('sha256').update(JSON.stringify([taskId, 11])).digest('hex'), data: { chatId: taskId, keywordMatched: true } };
  await assert.rejects(service.receiveEvent(saved.id, event, saved.revision), { status: 400 });
  const accepted = await service.receiveEvent(saved.id, event, saved.revision, undefined, observation);
  const duplicate = await service.receiveEvent(saved.id, event, saved.revision, undefined, observation);
  assert.equal(accepted.outcome, 'accepted'); assert.equal(accepted.receipt!.id, duplicate.receipt!.id);
  assert.equal((await service.messageSource(saved.id))!.cursor, 11);
  assert.equal(accepted.receipt!.event!.message!.text, observation.text);
  const wrong = { ...observation, submissionId: 12, text: 'No matching request.' };
  await assert.rejects(service.receiveEvent(saved.id, { ...event, eventId: 'message-' + createHash('sha256').update(JSON.stringify([taskId, 12])).digest('hex') }, saved.revision, undefined, wrong), { status: 400 });
});

test('retiring an unknown creation fences a late commit without deleting accepted rules or history', async t => {
  let release!: () => void, entered!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; }), started = new Promise<void>(resolve => { entered = resolve; });
  const { service, input } = await fixture(t, async () => { entered(); await waiting; return 10; });
  const creating = service.create(input);
  await started;
  const retired = await service.retireOperation(input.id!, 'original-request', true);
  assert.equal(retired.routine, null); release();
  await assert.rejects(creating, { status: 409 }); assert.deepEqual(await service.list(), []);
});
