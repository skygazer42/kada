// G08 execution cases are prepared for the final integrated acceptance phase.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall, getCurrentTools, validateToolArguments } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { readRoomTurn } from '../src/assistant-rooms.js';
import { parseWorkflowSave, workflowSaveSchema } from '../src/team-workflows.js';
import { scriptedFixture, until } from './helpers.js';

const budget = { maxEstimatedCostUsd: 1, maxDurationMs: 30_000, maxTotalTokens: 20_000 };

test('native condition/LLM/approval/action/end nodes keep their snapshot and original tools across recovery', async t => {
  const calls: number[] = [];
  const f = await scriptedFixture(context => {
    const input = JSON.parse(String(context.messages.findLast(message => message.role === 'user')?.content));
    calls.push(input.workflow.step);
    if (input.workflow.step === 1) {
      assert.equal(getCurrentTools(context.messages).length, 0);
      return fauxAssistantMessage('{"total":42}');
    }
    assert.equal(input.workflow.step, 3); assert.equal(input.workflow.revision, 1);
    assert(input.message.includes('ORIGINAL_WRITE_42'));
    assert(getCurrentTools(context.messages).some(tool => tool.name === 'write'));
    return context.messages.slice(context.messages.findLastIndex(message => message.role === 'user')).some(message => message.role === 'toolResult')
      ? fauxAssistantMessage('{"written":true}')
      : fauxAssistantMessage(fauxToolCall('write', { path: 'node-result.txt', content: 'Original node result 42.' }), { stopReason: 'toolUse' });
  });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await f.close(); });
  const member = await runtime.assistants.create({ workspace: f.workspace, name: 'Original node member', instructions: 'Perform only original work.', tools: ['write'] });
  const other = await runtime.assistants.create({ workspace: f.workspace, name: 'Idle member', instructions: 'Do not run unselected work.', tools: [] });
  const room = await runtime.createRoom({ workspace: f.workspace, title: 'Native nodes', members: [member, other].map(({ id, revision }) => ({ id, revision, workspace: f.workspace })) });
  const definition = { requestId: 'save-nodes', id: 'nodes', revision: 0, room_revision: 1, title: 'Native nodes', context: true, maxVisits: 5, steps: [
    { type: 'condition', title: 'Original input', target: 'input.allowed', operator: 'equals', value: 'true', onTrue: 1, onFalse: 4 },
    { type: 'llm', title: 'Model only', memberId: member.id, instructions: 'Extract the original total.', next: 2 },
    { type: 'approval', title: 'Review', prompt: 'Approve total {{steps.1.json.total}}?', timeoutMinutes: 10, onApprove: 3, onReject: 4 },
    { type: 'action', title: 'Write', memberId: member.id, instructions: 'ORIGINAL_WRITE_42 {{steps.1.json.total}}', next: 4 },
    { type: 'end', title: 'Original completion', status: 'completed', message: 'Original complete.' },
  ] };
  await runtime.saveBrowserRoomWorkflow(f.workspace, room.id, definition);
  assert.equal(calls.length, 0);
  const work = { requestId: 'run-nodes', revision: 1, memberId: member.id, message: 'Run original nodes.', workflow: { id: 'nodes', revision: 1 }, input: { allowed: true }, budget };
  const accepted = await runtime.browserRoomWork(f.workspace, room.id, work);
  const approval = (await until(() => runtime.roomWorkflowApprovals(room.id), rows => rows.length === 1))[0]!;
  assert.deepEqual(calls, [1]); assert.match(approval.prompt, /42/);
  await assert.rejects(readFile(join(f.workspace, 'node-result.txt')), { code: 'ENOENT' });
  await runtime.saveBrowserRoomWorkflow(f.workspace, room.id, { ...definition, revision: 1, requestId: 'future-nodes', steps: definition.steps.map(step => step.type === 'action' ? { ...step, instructions: 'FUTURE_ONLY_73' } : step) });
  await runtime.close(); runtime = new LocalRuntime(f.settings, { models: f.models }); await runtime.recover();
  assert.equal((await runtime.roomWorkflowApprovals(room.id))[0]!.digest, approval.digest);
  await runtime.decideRoomWorkflow(room.id, approval.turnId, approval.id, 'approve', approval.digest);
  const completed = await until(() => runtime.roomWorkResults(room.id, [approval.turnId]), rows => rows[0]?.status === 'answered');
  assert.equal(await readFile(join(f.workspace, 'node-result.txt'), 'utf8'), 'Original node result 42.');
  assert.deepEqual(completed[0]!.workflow?.results.map(row => row.step), [0, 1, 2, 3, 4]);
  const replay = await runtime.browserRoomWork(f.workspace, room.id, work);
  assert.equal(replay.requestId, accepted.requestId);
  assert.equal(calls.filter(step => step === 1).length, 1);
});

test('pure control loops stop at their original visit bound and failed ends never invoke a member or report success', async t => {
  const f = await scriptedFixture(() => { assert.fail('Control nodes must not invoke a model.'); });
  t.after(() => f.close());
  const a = await f.runtime.assistants.create({ workspace: f.workspace, name: 'A', instructions: 'Idle.', tools: [] });
  const b = await f.runtime.assistants.create({ workspace: f.workspace, name: 'B', instructions: 'Idle.', tools: [] });
  const room = await f.runtime.createRoom({ workspace: f.workspace, title: 'Control only', members: [a, b].map(({ id, revision }) => ({ id, revision })) });
  for (const [id, steps, maxVisits] of [
    ['loop', [{ type: 'condition', title: 'Original loop', target: 'input.ok', operator: 'equals', value: 'true', onTrue: 0, onFalse: null }], 2],
    ['failure', [{ type: 'end', title: 'Original failure', status: 'failed', message: 'Cannot complete the original request.' }], 1],
  ] as const) {
    await f.runtime.saveBrowserRoomWorkflow(f.workspace, room.id, { requestId: 'save-' + id, id, revision: 0, room_revision: 1, title: id, context: true, maxVisits, steps });
    const receipt = await f.runtime.browserRoomWork(f.workspace, room.id, { requestId: 'run-' + id, revision: 1, memberId: a.id, message: 'Run original controls.', workflow: { id, revision: 1 }, input: { ok: true }, budget });
    const done = await until(() => readRoomTurn(f.runtime['active'].get(room.id)!.harness, receipt.requestId, ctx), row => row?.status === 'unanswered');
    assert.equal(done!.workflow!.results.length, maxVisits);
    if (id === 'loop') assert.equal(done!.workflow!.limitReached, true);
    else assert.match(done!.summary!, /Cannot complete/);
  }
});

test('independent node contracts reject permission overrides and remain unavailable to old tool schemas', () => {
  const definition = { team_id: '11111111-1111-4111-8111-111111111111', room_revision: 1, id: 'nodes', revision: 0, title: 'Native nodes', maxVisits: 2,
    steps: [{ type: 'llm', memberId: '22222222-2222-4222-8222-222222222222', title: 'Model', instructions: 'Read input.' }, { type: 'end', title: 'Done', status: 'completed', message: '' }] };
  assert.equal(parseWorkflowSave(definition).steps.length, 2);
  assert.throws(() => parseWorkflowSave({ ...definition, steps: [{ ...definition.steps[0], approval_mode: 'full_access' }] }));
  assert.throws(() => validateToolArguments({ name: 'old-workflow', description: 'Original tool schema.', parameters: workflowSaveSchema(true, true, true, true) },
    { type: 'toolCall', id: 'old', name: 'old-workflow', arguments: definition }));
});
