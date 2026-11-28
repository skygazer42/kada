import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fauxAssistantMessage, fauxToolCall, type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { fakeRoutineClock, hasTool, recoveryTestTimeoutMs, scriptedFixture, startRecoveryWorker, until } from './helpers.js';

const start = Date.UTC(2026, 10, 28, 11, 59), minute = 60_000;
const schedule = { kind: 'daily', time: '12:00', timeZone: 'UTC' } as const;
const budget = { maxEstimatedCostUsd: 0.5, maxDurationMs: 10_000, maxTotalTokens: 1000 };
const call = (name: string, args: Record<string, unknown>) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const value = (result: ToolResultMessage) => JSON.parse(result.content.filter(part => part.type === 'text').map(part => part.text).join(''));

test('chat schedules an existing room member, executes handoff there and keeps real room receipts after restart', async t => {
  const clock = fakeRoutineClock(start);
  let destination: { id: string; revision: number; memberId: string }, receiver = '', replies = 0;
  const f = await scriptedFixture(context => {
    if (hasTool(context, 'routine_create')) {
      const last = context.messages.findLastIndex(message => message.role === 'user');
      const results = context.messages.slice(last).filter((message): message is ToolResultMessage => message.role === 'toolResult');
      for (const result of results) assert.equal(result.isError, false, JSON.stringify(result));
      if (!results.length) return call('routines_info', {});
      if (results.length === 1) {
        assert(value(results[0]!).rooms.some((room: { id: string }) => room.id === destination.id));
        return call('routine_create', { objective: 'Scheduled group review 42.', schedule, budget, room: destination });
      }
      return fauxAssistantMessage('Saved the group automation.');
    }
    assert.equal(hasTool(context, 'routine_create'), false);
    if (hasTool(context, 'room_handoff') && !context.messages.some(message => message.role === 'toolResult')) {
      return call('room_handoff', { member_id: receiver, message: 'Finish the scheduled group review 42.' });
    }
    replies++; return fauxAssistantMessage('Group result 42.');
  }, {}, () => [], { routineClock: clock });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await f.close(); });
  const lead = await runtime.assistants.create({ workspace: f.workspace, name: 'Lead', instructions: 'Coordinate the requested review.', tools: ['room_handoff'] });
  const writer = await runtime.assistants.create({ workspace: f.workspace, name: 'Writer', instructions: 'Return the review result.', tools: [] });
  receiver = writer.id;
  const group = await runtime.createRoom({ workspace: f.workspace, title: 'Review team', members: [{ id: lead.id, revision: 1 }, { id: writer.id, revision: 1 }] });
  destination = { id: group.id, revision: group.revision, memberId: lead.id };
  const chat = await runtime.create('Every day at noon UTC let the review team do this work, within the per-run budget.', f.workspace, [], { chat: true });
  const saved = await until(() => runtime.status(chat.id), row => ['answered', 'failed'].includes(row.status));
  assert.equal(saved.status, 'answered');
  const rule = (await runtime.routines.list())[0]!;
  assert(rule, 'An actual group routine must be saved.');
  assert.equal(rule.action, 'room'); assert.equal(rule.originChat, chat.id);
  assert.deepEqual(rule.room, destination);
  await until(async () => clock.waitingAt(start + minute), Boolean); clock.advanceTo(start + minute);
  const history = await until(() => runtime.routines.history(rule.id, true), rows => rows.some(row => row.status === 'started' && row.roomStatus === 'answered'));
  const occurrence = history.find(row => row.status === 'started')!;
  assert(occurrence, JSON.stringify(history));
  assert(occurrence.room?.turnId); assert.equal(occurrence.taskId, undefined);
  const transcript = await runtime.roomDetails(group.id);
  assert(transcript.messages.some(message => message.text === 'Group result 42.'));
  assert.equal((await runtime.list()).length, 1, 'No replacement independent task is created.');
  assert.equal((await runtime.listRooms()).length, 1, 'The original room is reused.');
  assert.equal(replies, 1);
  await runtime.close(); runtime = new LocalRuntime(f.settings, { models: f.models, routineClock: clock }); await runtime.recover();
  const manual = await runtime.routines.runNow(rule.id, 'explicit-room-now');
  const done = await until(() => runtime.routines.history(rule.id, true), rows => rows.some(row => row.id === manual.id && row.roomStatus === 'answered'));
  assert.equal(done.find(row => row.id === manual.id)!.taskId, undefined);
  assert.deepEqual(await runtime.routines.runNow(rule.id, 'explicit-room-now'), manual);
  assert.equal((await runtime.roomDetails(group.id)).messages.filter(message => message.role === 'user').length, 2);
  assert.equal(replies, 2);
  const eventRule = await runtime.routines.create({ action: 'room', objective: 'Scheduled group review 42.', workspace: f.workspace,
    room: destination, schedule: { kind: 'event' }, event: { source: 'synthetic', type: 'review', equals: { ready: true } }, budget });
  const event = { source: 'synthetic', type: 'review', eventId: 'original-event', data: { ready: true } };
  const accepted = await runtime.routines.receiveEvent(eventRule.id, event);
  await until(() => runtime.routines.history(eventRule.id, true), rows => rows.some(row => row.status === 'started' && row.roomStatus === 'answered'));
  assert.deepEqual(await runtime.routines.receiveEvent(eventRule.id, event), accepted);
  assert.equal((await runtime.roomDetails(group.id)).messages.filter(message => message.role === 'user').length, 3);
  assert.equal(replies, 3);
});

test('room routine waits in the original queue, starts its duration at dispatch and refuses future stale targets', async t => {
  const clock = fakeRoutineClock(start), busy = Promise.withResolvers<void>();
  let started = false;
  const f = await scriptedFixture(async context => {
    const input = JSON.parse(String(context.messages.findLast(message => message.role === 'user')?.content));
    if (input.message === 'Owner turn') { started = true; await busy.promise; }
    return fauxAssistantMessage(input.message === 'Owner turn' ? 'Owner finished.' : 'Scheduled turn finished.');
  }, {}, () => [], { routineClock: clock });
  t.after(async () => { busy.resolve(); await f.close(); });
  const role = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Reader', instructions: 'Read the request.', tools: [] });
  const colleague = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Colleague', instructions: 'Read the request.', tools: [] });
  const group = await f.runtime.createRoom({ workspace: f.workspace, title: 'Queued work', members: [{ id: role.id, revision: 1 }, { id: colleague.id, revision: 1 }] });
  await f.runtime.sendRoomMessage(group.id, { memberId: role.id, message: 'Owner turn', requestId: 'owner' });
  await until(async () => started, Boolean);
  const target = { id: group.id, revision: group.revision, memberId: role.id };
  await assert.rejects(f.runtime.routines.create({ action: 'room', objective: 'Wrong project.', workspace: f.directory, room: target, schedule, budget }), /room/i);
  const rule = await f.runtime.routines.create({ action: 'room', objective: 'Queued scheduled work.', workspace: f.workspace, room: target,
    schedule, budget: { ...budget, maxDurationMs: 100 }, overlapPolicy: 'skip' });
  await until(async () => clock.waitingAt(start + minute), Boolean); clock.advanceTo(start + minute);
  await until(() => f.runtime.routines.history(rule.id, true), rows => rows.some(row => row.roomStatus === 'queued'));
  const overlap = await f.runtime.routines.runNow(rule.id, 'while-original-queued');
  const skipped = await until(() => f.runtime.routines.history(rule.id), rows => rows.some(row => row.id === overlap.id && row.status === 'skipped'));
  assert(skipped.find(row => row.id === overlap.id && row.status === 'skipped')!.blockedBy?.room);
  await setTimeout(150); busy.resolve();
  await until(() => f.runtime.routines.history(rule.id, true), rows => rows.some(row => row.roomStatus === 'answered'));
  await f.runtime.updateRoom(group.id, { revision: group.revision, title: 'Renamed work' });
  const stale = await f.runtime.routines.runNow(rule.id, 'stale-room');
  const failed = await until(() => f.runtime.routines.history(rule.id), rows => rows.some(row => row.id === stale.id && row.status === 'failed'));
  assert.match(failed.find(row => row.id === stale.id && row.status === 'failed')!.detail!, /room|revision|changed/i);
  assert.equal((await f.runtime.roomDetails(group.id)).messages.filter(message => message.role === 'user').length, 2);
});

test('a room occurrence budget stops its own tools and pauses its rule without exhausting the room', async t => {
  const clock = fakeRoutineClock(start);
  let receiver = '', blockedHandoff = false;
  const f = await scriptedFixture(context => {
    const input = JSON.parse(String(context.messages.findLast(message => message.role === 'user')?.content));
    if (input.message === 'Ordinary follow-up') return fauxAssistantMessage('The group is still usable.');
    if (!context.messages.some(message => message.role === 'toolResult')) {
      const result = call('room_handoff', { member_id: receiver, message: 'This must not run over budget.' });
      result.usage.totalTokens = 10;
      return result;
    }
    blockedHandoff = true;
    return fauxAssistantMessage('Stopped.');
  }, { maxTotalTokens: 1000 }, () => [], { routineClock: clock });
  t.after(() => f.close());
  const lead = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Lead', instructions: 'Coordinate.', tools: ['room_handoff'] });
  const next = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Next', instructions: 'Read.', tools: [] });
  receiver = next.id;
  const group = await f.runtime.createRoom({ workspace: f.workspace, title: 'Budgeted group', members: [{ id: lead.id, revision: 1 }, { id: next.id, revision: 1 }] });
  const rule = await f.runtime.routines.create({ action: 'room', objective: 'Limited scheduled work.', workspace: f.workspace,
    room: { id: group.id, revision: group.revision, memberId: lead.id }, schedule, budget: { ...budget, maxTotalTokens: 1 } });
  await until(async () => clock.waitingAt(start + minute), Boolean); clock.advanceTo(start + minute);
  await until(() => f.runtime.routines.list(), rows => rows.find(row => row.id === rule.id)?.status === 'paused');
  const history = await f.runtime.routines.history(rule.id, true);
  assert(history.some(row => row.status === 'budget_exhausted'));
  assert.equal((await f.runtime.metadata(group.id)).control, 'active');
  await f.runtime.sendRoomMessage(group.id, { memberId: next.id, message: 'Ordinary follow-up', requestId: 'after-limit' });
  await until(() => f.runtime.roomDetails(group.id), row => row.messages.some(message => message.text === 'The group is still usable.'));
  assert.equal(blockedHandoff, false, 'The next model request must not start after occurrence budget exhaustion.');
});

test('SIGKILL after the room effect but before the routine receipt reuses the original turn after a room edit', { timeout: recoveryTestTimeoutMs }, async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'kada-room-routine-')));
  const fixture = new URL('./fixtures/room-routine-worker.ts', import.meta.url);
  let worker = startRecoveryWorker(fixture, 'create', directory);
  try {
    const original = await worker.ready();
    assert.equal(await worker.stop(), 'SIGKILL');
    worker = startRecoveryWorker(fixture, 'recover', directory);
    const recovered = await worker.complete();
    assert.equal(recovered.room, original.room); assert.equal(recovered.turn, original.turn);
    assert.equal(recovered.requests, 1); assert.equal(recovered.replies, 1);
    assert.equal(recovered.effects, 'original-room-effect\n'); assert.equal(recovered.revision, 2);
  } finally { await worker.stop(); await rm(directory, { recursive: true, force: true, maxRetries: 5 }); }
});
