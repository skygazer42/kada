import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall, type ToolResultMessage } from '@earendil-works/pi-ai';
import { readRoomTurn } from '../src/assistant-rooms.js';
import { LocalRuntime } from '../src/runtime.js';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { fakeRoutineClock, hasTool, recoveryTestTimeoutMs, scriptedFixture, startRecoveryWorker, until } from './helpers.js';

const start = Date.UTC(2026, 10, 28, 11, 59), minute = 60_000;
const schedule = { kind: 'daily', time: '12:00', timeZone: 'UTC' } as const;
const budget = { maxEstimatedCostUsd: 1, maxDurationMs: 30_000, maxTotalTokens: 10_000 };
const call = (name: string, args: Record<string, unknown>) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

test('chat schedules a saved conditional workflow and timer, Run now and deduplicated events run its actual original steps', async t => {
  const clock = fakeRoutineClock(start), visits: number[] = [];
  let team = '', lead = '', fixer = '', writer = '';
  const f = await scriptedFixture(context => {
    const text = String(context.messages.findLast(message => message.role === 'user')?.content);
    const results = context.messages.slice(context.messages.findLastIndex(message => message.role === 'user'))
      .filter((message): message is ToolResultMessage => message.role === 'toolResult');
    for (const result of results) assert.equal(result.isError, false, JSON.stringify(result));
    if (text.startsWith('{')) {
      const input = JSON.parse(text);
      assert(input.workflow, 'Scheduled work must execute the saved workflow, not one ordinary member message.');
      assert(!hasTool(context, 'routine_create')); assert(!hasTool(context, 'room_handoff'));
      if (!results.length) visits.push(input.workflow.step);
      if (input.workflow.step === 0) return fauxAssistantMessage(input.workflow.input === 'event 73' && input.workflow.visit === 1 ? 'REVISE' : 'APPROVED ' + input.workflow.input);
      assert(input.previousResult);
      if (input.workflow.step === 1) return fauxAssistantMessage('Corrected ' + input.workflow.input);
      assert.match(input.previousResult, /APPROVED/);
      return results.length ? fauxAssistantMessage('Published ' + input.workflow.input) : call('write', { path: 'scheduled.txt', content: input.previousResult });
    }
    if (!results.length) return call('team_workflow_save', { team_id: team, room_revision: 1, id: 'review', revision: 0, title: 'Scheduled review', maxVisits: 6, steps: [
      { memberId: lead, title: 'Review', instructions: 'Review the original input.', when: { operator: 'contains', value: 'APPROVED', onTrue: 2, onFalse: 1 } },
      { memberId: fixer, title: 'Correct', instructions: 'Correct the received input.', next: 0 },
      { memberId: writer, title: 'Publish', instructions: 'Write only the approved result.', next: null },
    ] });
    if (results.length === 1) return call('routine_create', { objective: 'daily 42', schedule, budget,
      room: { id: team, revision: 1, memberId: lead }, workflow: { id: 'review', revision: 1 } });
    return fauxAssistantMessage('Saved the requested workflow schedule.');
  }, {}, () => [], { routineClock: clock });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await f.close(); });
  const roles = [];
  for (const [name, tools] of [['Reviewer', []], ['Corrector', []], ['Publisher', ['write']]] as const) {
    roles.push(await runtime.assistants.create({ workspace: f.workspace, name, instructions: 'Perform only the current workflow step.', tools: [...tools] }));
  }
  [lead, fixer, writer] = roles.map(role => role.id);
  team = (await runtime.createRoom({ workspace: f.workspace, title: 'Scheduled team', members: roles.map(({ id, revision }) => ({ id, revision, workspace: f.workspace })) })).id;
  const source = await runtime.create('Save the conditional workflow and run it every day at noon UTC within the supplied per-run budget.', f.workspace, [], { chat: true });
  const saved = await until(() => runtime.status(source.id), row => ['answered', 'failed'].includes(row.status));
  assert.equal(saved.status, 'answered');
  const rule = (await runtime.routines.list())[0]!;
  assert(rule, 'The chat must actually save the workflow rule.');
  assert.deepEqual(rule.workflow, { id: 'review', revision: 1 });
  assert.equal((await runtime.roomDetails(team)).messages.length, 0);
  await until(async () => clock.waitingAt(start + minute), Boolean); clock.advanceTo(start + minute);
  const first = (await until(() => runtime.routines.history(rule.id, true), rows => rows.some(row => row.roomStatus === 'answered'))).find(row => row.status === 'started')!;
  assert.equal(first.taskId, undefined); assert.deepEqual(first.workflow, rule.workflow);
  assert.deepEqual(visits, [0, 2]);
  assert.equal(await readFile(join(f.workspace, 'scheduled.txt'), 'utf8'), 'APPROVED daily 42');
  await runtime.close(); runtime = new LocalRuntime(f.settings, { models: f.models, routineClock: clock }); await runtime.recover();
  const manual = await runtime.routines.runNow(rule.id, 'workflow-now');
  await until(() => runtime.routines.history(rule.id, true), rows => rows.some(row => row.id === manual.id && row.roomStatus === 'answered'));
  assert.deepEqual(await runtime.routines.runNow(rule.id, 'workflow-now'), manual);
  const eventRule = await runtime.routines.create({ action: 'room', objective: 'event 73', workspace: f.workspace, room: rule.room,
    workflow: rule.workflow, schedule: { kind: 'event' }, event: { source: 'synthetic', type: 'review', equals: { ready: true } }, budget });
  const event = { source: 'synthetic', type: 'review', eventId: 'original-workflow-event', data: { ready: true } };
  const accepted = await runtime.routines.receiveEvent(eventRule.id, event);
  await until(() => runtime.routines.history(eventRule.id, true), rows => rows.some(row => row.roomStatus === 'answered'));
  assert.deepEqual(await runtime.routines.receiveEvent(eventRule.id, event), accepted);
  assert.deepEqual(visits, [0, 2, 0, 2, 0, 1, 0, 2]);
  const turn = await readRoomTurn(runtime['active'].get(team)!.harness, accepted.receipt!.room!.turnId, ctx);
  assert.equal(turn?.workflow?.revision, 1); assert.deepEqual(turn?.workflow?.results.map(result => result.step), [0, 1, 0, 2]);
  assert.equal((await runtime.roomDetails(team)).messages.filter(message => message.role === 'user').length, 3);
  assert.equal((await runtime.list()).length, 1); assert.equal((await runtime.status(source.id)).threadReports.length, 0);
});

test('workflow routine revisions bind the first member and preserve admitted work and mutation receipts across definition edits', async t => {
  const clock = fakeRoutineClock(start), busy = Promise.withResolvers<void>();
  let entered = false;
  const f = await scriptedFixture(async context => {
    const input = JSON.parse(String(context.messages.findLast(message => message.role === 'user')?.content));
    assert(input.workflow);
    if (input.workflow.step === 0) { entered = true; await busy.promise; }
    assert(input.message.startsWith('V1')); return fauxAssistantMessage('Original V1 result.');
  }, {}, () => [], { routineClock: clock });
  t.after(async () => { busy.resolve(); await f.close(); });
  const lead = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Lead', instructions: 'Read.', tools: [] });
  const next = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Next', instructions: 'Read.', tools: [] });
  const room = await f.runtime.createRoom({ workspace: f.workspace, title: 'Pinned workflow', members: [{ id: lead.id, revision: 1 }, { id: next.id, revision: 1 }] });
  const save = (version: number) => saveTeamWorkflow(f.runtime['active'].get(room.id)!.harness,
    { team_id: room.id, room_revision: 1, id: 'pinned', revision: version - 1, title: 'Pinned workflow', steps: [
      { memberId: lead.id, title: 'First', instructions: 'V' + version + ' first.' }, { memberId: next.id, title: 'Next', instructions: 'V' + version + ' next.' },
    ] }, 1, [{ id: lead.id }, { id: next.id }], 'save-' + version, ctx);
  await save(1);
  const input = { id: 'workflow-pinned', action: 'room' as const, objective: 'Pinned input.', workspace: f.workspace,
    room: { id: room.id, revision: 1, memberId: lead.id }, workflow: { id: 'pinned', revision: 1 }, schedule, budget };
  await assert.rejects(f.runtime.routines.create({ ...input, action: 'task', room: undefined }), /workflow/i);
  await assert.rejects(f.runtime.routines.create({ ...input, workflow: { id: 'pinned', revision: 2 } }), /workflow|revision/i);
  await assert.rejects(f.runtime.routines.create({ ...input, room: { ...input.room, memberId: next.id } }), /workflow|first|member/i);
  const rule = await f.runtime.routines.create(input);
  const manual = await f.runtime.routines.runNow(rule.id, 'pinned-first');
  await until(async () => entered, Boolean); await save(2); busy.resolve();
  await until(() => f.runtime.routines.history(rule.id, true), rows => rows.some(row => row.id === manual.id && row.roomStatus === 'answered'));
  const original = await readRoomTurn(f.runtime['active'].get(room.id)!.harness, manual.room!.turnId, ctx);
  assert.equal(original?.workflow?.revision, 1); assert.equal(original?.workflow?.results.length, 2);
  assert.deepEqual(await f.runtime.routines.create(input), (await f.runtime.routines.list())[0]);
  const stale = await f.runtime.routines.runNow(rule.id, 'stale-definition');
  const rejected = await until(() => f.runtime.routines.history(rule.id), rows => rows.some(row => row.id === stale.id && row.status === 'failed'));
  assert.match(rejected.find(row => row.id === stale.id && row.status === 'failed')!.detail!, /workflow|revision/i);
  assert.equal((await f.runtime.roomDetails(room.id)).messages.filter(message => message.role === 'user').length, 1);
  const edit = { ...input, workflow: { id: 'pinned', revision: 2 } }, request = { expectedRevision: 1, requestId: 'rebind-workflow' };
  const updated = await f.runtime.routines.update(rule.id, edit, request);
  await save(3);
  assert.deepEqual(await f.runtime.routines.update(rule.id, edit, request), updated);
  await f.runtime.routines.pause(rule.id);
  await assert.rejects(f.runtime.routines.resume(rule.id), /workflow|revision/i);
});

test('SIGKILL before the routine receipt reuses the original workflow turn after definition and room edits', { timeout: recoveryTestTimeoutMs }, async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'kada-workflow-routine-')));
  const fixture = new URL('./fixtures/room-routine-worker.ts', import.meta.url);
  let worker = startRecoveryWorker(fixture, 'create', directory, 'workflow');
  try {
    const original = await worker.ready(); assert.equal(await worker.stop(), 'SIGKILL');
    worker = startRecoveryWorker(fixture, 'recover', directory, 'workflow');
    const recovered = await worker.complete();
    assert.equal(recovered.room, original.room); assert.equal(recovered.turn, original.turn);
    assert.equal(recovered.requests, 1); assert.equal(recovered.replies, 2); assert.equal(recovered.workflowRevision, 1);
    assert.equal(recovered.effects, 'original-room-effect\noriginal-workflow-effect\n'); assert.equal(recovered.revision, 2);
  } finally { await worker.stop(); await rm(directory, { recursive: true, force: true, maxRetries: 5 }); }
});

test('workflow schedules require full cross-project scope, preserve or clear selection on chat edits and keep historical chat schemas', async t => {
  let tool = '', args: Record<string, unknown> = {}, denied = false;
  const f = await scriptedFixture(context => {
    const text = String(context.messages.findLast(message => message.role === 'user')?.content);
    if (text.startsWith('{')) { assert(JSON.parse(text).workflow); return fauxAssistantMessage('Original scoped result.'); }
    const results = context.messages.slice(context.messages.findLastIndex(message => message.role === 'user'))
      .filter((message): message is ToolResultMessage => message.role === 'toolResult');
    if (results.length) { assert.equal(results[0]!.isError, denied, JSON.stringify(results)); return fauxAssistantMessage('Checked the requested change.'); }
    return tool ? call(tool, args) : fauxAssistantMessage('Owner chat ready.');
  });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await f.close(); });
  const foreign = join(f.directory, 'foreign'); await mkdir(foreign);
  const first = await runtime.assistants.create({ workspace: f.workspace, name: 'First', instructions: 'Read.', tools: [] });
  const next = await runtime.assistants.create({ workspace: foreign, name: 'Next', instructions: 'Read.', tools: [] });
  const scope = [{ id: first.id, revision: 1, workspace: f.workspace }, { id: next.id, revision: 1, workspace: foreign }];
  const room = await runtime.createRoom({ workspace: f.workspace, title: 'Scoped workflow', members: scope });
  await saveTeamWorkflow(runtime['active'].get(room.id)!.harness, { team_id: room.id, room_revision: 1, id: 'scoped', revision: 0,
    title: 'Scoped workflow', steps: [{ memberId: first.id, title: 'First', instructions: 'Read first.' }, { memberId: next.id, title: 'Next', instructions: 'Read next.' }] }, 1, scope, 'save-scoped', ctx);
  const source = await runtime.create('Manage the requested workflow schedule.', f.workspace, [], { chat: true });
  await until(() => runtime.status(source.id), row => row.status === 'answered');
  const input = { action: 'room' as const, objective: 'Scoped input.', workspace: f.workspace, originChat: source.id,
    room: { id: room.id, revision: 1, memberId: first.id }, workflow: { id: 'scoped', revision: 1 }, schedule, budget };
  await assert.rejects(runtime.routines.create(input), /scope/i);
  await assert.rejects(runtime.routines.create({ ...input, workflow: { ...input.workflow, scope: [scope[0]!, scope[0]!] } }), /scope|distinct/i);
  await assert.rejects(runtime.routines.create({ ...input, workflow: { ...input.workflow, scope: [scope[0]!, { ...scope[1]!, revision: 2 }] } }), /scope/i);
  const rule = await runtime.routines.create({ ...input, workflow: { ...input.workflow, scope } });
  const manual = await runtime.routines.runNow(rule.id, 'scoped-now');
  await until(() => runtime.routines.history(rule.id, true), rows => rows.some(row => row.id === manual.id && row.roomStatus === 'answered'));
  tool = 'routine_update'; args = { id: rule.id, revision: 1, objective: 'Revised scoped input.' };
  await runtime.followUp(source.id, 'Change only the workflow input.', 'edit-input');
  await until(() => runtime.status(source.id), row => row.status === 'answered' && row.submission?.requestId === 'user:edit-input');
  assert.deepEqual((await runtime.routines.list())[0]!.workflow, { ...input.workflow, scope });
  args = { id: rule.id, revision: 2, workflow: null };
  await runtime.followUp(source.id, 'Clear the saved workflow selection.', 'clear-workflow');
  await until(() => runtime.status(source.id), row => row.status === 'answered' && row.submission?.requestId === 'user:clear-workflow');
  assert.equal((await runtime.routines.list())[0]!.workflow, undefined);
  const old = await runtime.metadata(source.id); old.chatRoutines = true;
  await runtime.close(); await writeFile(join(f.directory, 'tasks', source.id, 'task.json'), JSON.stringify(old));
  runtime = new LocalRuntime(f.settings, { models: f.models }); await runtime.recover();
  tool = 'routine_create'; denied = true; args = { objective: 'Unrequested legacy expansion.', schedule, budget, room: input.room, workflow: { ...input.workflow, scope } };
  await runtime.followUp(source.id, 'Check the historical routine schema.', 'legacy');
  await until(() => runtime.status(source.id), row => row.status === 'answered' && row.submission?.requestId === 'user:legacy');
  await assert.rejects(runtime.routines.create({ ...input, workflow: { ...input.workflow, scope } }), /original chat|workflow.*unavailable/i);
  assert.equal((await runtime.routines.list()).length, 1);
});
