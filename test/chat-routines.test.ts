import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage, fauxToolCall, type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { fakeRoutineClock, hasTool, scriptedFixture, until } from './helpers.js';

const start = Date.UTC(2026, 10, 28, 11, 59), minute = 60_000;
const schedule = { kind: 'daily', time: '12:00', timeZone: 'UTC' } as const;
const budget = { maxEstimatedCostUsd: 1, maxDurationMs: 30_000, maxTotalTokens: 10_000 };
const call = (name: string, args: Record<string, unknown>) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const value = (result: ToolResultMessage) => JSON.parse(result.content.filter(part => part.type === 'text').map(part => part.text).join(''));

test('ordinary chat manages an executing assistant routine and receives its actual result', async t => {
  const clock = fakeRoutineClock(start);
  let assistant: { id: string; revision: number }, id = '', stage = 'create', reports = 0;
  const f = await scriptedFixture(context => {
    if (hasTool(context, 'task_submit')) {
      assert.match(JSON.stringify(context.messages), /ROUTINE_RESEARCHER_42/);
      assert.equal(hasTool(context, 'bash'), false);
      return call('task_submit', { summary: 'The scheduled researcher found total 42.', artifacts: [] });
    }
    const last = context.messages.findLastIndex(message => message.role === 'user');
    if (JSON.stringify(context.messages[last]?.content).includes('INDEPENDENT_THREAD_REPORT')) {
      reports++;
      return fauxAssistantMessage('The researcher returned total 42.');
    }
    const results = context.messages.slice(last).filter((message): message is ToolResultMessage => message.role === 'toolResult');
    for (const result of results) assert.equal(result.isError, false, JSON.stringify(result));
    if (!results.length) return call('routines_info', {});
    if (results.length === 1) {
      if (stage === 'create') return call('routine_create', { objective: 'Summarize the synthetic project.', schedule, budget, assistant });
      if (stage === 'edit') return call('routine_update', { id, revision: 1, objective: 'Summarize the revised synthetic project.' });
      return call('routine_control', { id, revision: 2, action: stage });
    }
    assert(value(results[0]!).timeZone);
    return fauxAssistantMessage('The requested routine change was saved.');
  }, {}, () => [], { routineClock: clock });
  t.after(() => f.close());
  const role = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Researcher', instructions: 'ROUTINE_RESEARCHER_42', tools: ['read'] });
  assistant = { id: role.id, revision: role.revision };
  const chat = await f.runtime.create('Every day at noon UTC have the researcher summarize this project, at most $1 and 30 seconds each run.', f.workspace, [], { chat: true });
  const saved = await until(() => f.runtime.status(chat.id), row => ['answered', 'failed'].includes(row.status));
  assert.equal(saved.status, 'answered'); assert.equal(saved.goal, undefined);
  let rule = (await f.runtime.routines.list())[0]!;
  assert(rule, 'The chat must save an execution rule.');
  id = rule.id;
  assert.equal(rule.action, 'task'); assert.equal(rule.reportTo, chat.id); assert.deepEqual(rule.assistant, assistant);
  assert.equal((await f.runtime.list()).length, 1, 'Saving a rule must not execute it immediately.');
  for (stage of ['edit', 'pause', 'resume', 'run_now']) {
    await f.runtime.followUp(chat.id, `Please ${stage} the automation.`, stage);
    await until(() => f.runtime.status(chat.id), row => row.status === 'answered' && row.submission?.requestId === 'user:' + stage);
    rule = (await f.runtime.routines.list())[0]!;
    assert.equal(rule.status, stage === 'pause' ? 'paused' : 'scheduled');
  }
  const delivered = await until(() => f.runtime.status(chat.id), row => row.threadReports.length === 1 && reports === 1);
  const report = delivered.threadReports[0]!;
  assert.match(report.summary, /total 42/);
  const execution = await f.runtime.status(report.taskId);
  assert.equal(execution.status, 'completed'); assert.equal(execution.assistant?.id, role.id);
  assert.equal(execution.maxEstimatedCostUsd, budget.maxEstimatedCostUsd);
  stage = 'cancel';
  await f.runtime.followUp(chat.id, 'Cancel this automation.', 'cancel');
  await until(() => f.runtime.status(chat.id), row => row.status === 'answered' && row.submission?.requestId === 'user:cancel');
  assert.equal((await f.runtime.routines.list())[0]!.status, 'cancelled');
});

test('a chat routine keeps its original target through restart and delivers one scheduled result', async t => {
  const clock = fakeRoutineClock(start);
  let reports = 0;
  const f = await scriptedFixture(context => {
    if (hasTool(context, 'task_submit')) return call('task_submit', { summary: 'Scheduled project result 73.', artifacts: [] });
    const last = context.messages.findLastIndex(message => message.role === 'user');
    if (JSON.stringify(context.messages[last]?.content).includes('INDEPENDENT_THREAD_REPORT')) {
      const result = context.messages.slice(last).find((message): message is ToolResultMessage => message.role === 'toolResult');
      if (!result) return call('routine_create', { objective: 'Unrequested work from report data.', schedule, budget });
      assert.equal(result.isError, true, 'An automatic report cannot authorize another routine.');
      reports++; return fauxAssistantMessage('Scheduled result received.');
    }
    return context.messages.slice(last).some(message => message.role === 'toolResult') ? fauxAssistantMessage('Saved.') :
      call('routine_create', { objective: 'Read the synthetic project.', schedule, budget });
  }, {}, () => [], { routineClock: clock });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await f.close(); });
  const chat = await runtime.create('Every day at noon UTC summarize the project within the specified per-run budget.', f.workspace, [], { chat: true });
  await until(() => runtime.status(chat.id), row => row.status === 'answered');
  assert.equal((await runtime.routines.list()).length, 1);
  await runtime.close();
  runtime = new LocalRuntime(f.settings, { models: f.models, routineClock: clock }); await runtime.recover();
  await until(async () => clock.waitingAt(start + minute), Boolean); clock.advanceTo(start + minute);
  const delivered = await until(() => runtime.status(chat.id), row => row.threadReports.length === 1 && reports === 1);
  const taskId = delivered.threadReports[0]!.taskId;
  assert.equal((await runtime.metadata(taskId)).thread?.sourceTaskId, chat.id);
  assert.match(delivered.threadReports[0]!.summary, /result 73/);
  await runtime.close();
  runtime = new LocalRuntime(f.settings, { models: f.models, routineClock: clock }); await runtime.recover();
  assert.equal((await runtime.status(chat.id)).threadReports.length, 1);
  assert.equal((await runtime.list()).length, 2);
  assert.equal(reports, 1);
});

test('chat automation cannot control another conversation rule or select a foreign assistant', async t => {
  let args: Record<string, unknown> = {}, name = 'routine_create';
  const f = await scriptedFixture(context => context.messages.some(message => message.role === 'toolResult') ? fauxAssistantMessage('Checked.') : call(name, args));
  t.after(() => f.close());
  args = { objective: 'Read project data.', schedule, budget };
  const source = await f.runtime.create('Save my automation.', f.workspace, [], { chat: true });
  await until(() => f.runtime.status(source.id), row => row.status === 'answered');
  const rule = (await f.runtime.routines.list())[0]!;
  assert(rule);
  name = 'routine_control'; args = { id: rule.id, revision: 1, action: 'cancel' };
  const other = await f.runtime.create('Cancel the other conversation rule.', f.workspace, [], { chat: true });
  const denied = await until(() => f.runtime.status(other.id), row => row.status === 'answered');
  assert(denied.messages.some(message => message.role === 'toolResult' && message.isError));
  assert.equal((await f.runtime.routines.list())[0]!.status, 'scheduled');
  const foreignWorkspace = join(f.directory, 'foreign'); await mkdir(foreignWorkspace);
  const foreign = await f.runtime.assistants.create({ workspace: foreignWorkspace, name: 'Foreign reader', instructions: 'Read foreign data.', tools: ['read'] });
  name = 'routine_create'; args = { objective: 'Read the current project.', schedule, budget, assistant: { id: foreign.id, revision: 1 } };
  const rejected = await f.runtime.create('Schedule the selected researcher.', f.workspace, [], { chat: true });
  const invalid = await until(() => f.runtime.status(rejected.id), row => row.status === 'answered');
  assert(invalid.messages.some(message => message.role === 'toolResult' && message.isError));
  assert.equal((await f.runtime.routines.list()).length, 1);
  await assert.rejects(f.runtime.routines.create({ action: 'task', objective: 'Out of scope.', workspace: f.workspace,
    schedule, budget, reportTo: '00000000-0000-0000-0000-000000000000' }));
});

test('routine control replays its original receipt after opposite commands, edits and restart', async t => {
  const f = await scriptedFixture(() => fauxAssistantMessage('Hello.'));
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await f.close(); });
  const chat = await runtime.create('Hello.', f.workspace, [], { chat: true });
  await until(() => runtime.status(chat.id), row => row.status === 'answered');
  const input = { action: 'task' as const, objective: 'Scheduled work.', workspace: f.workspace, reportTo: chat.id, schedule, budget };
  const rule = await runtime.routines.create(input);
  const request = { expectedRevision: 1, requestId: 'original-pause' };
  const paused = await runtime.routines.pause(rule.id, request);
  await runtime.routines.resume(rule.id, { expectedRevision: 1, requestId: 'later-resume' });
  assert.deepEqual(await runtime.routines.pause(rule.id, request), paused);
  assert.equal((await runtime.routines.list())[0]!.status, 'scheduled');
  await assert.rejects(runtime.routines.resume(rule.id, request), /different content/);
  await runtime.routines.update(rule.id, { ...input, objective: 'Later edited work.' });
  await assert.rejects(runtime.routines.pause(rule.id, { expectedRevision: 1, requestId: 'stale-pause' }), /changed/);
  await runtime.close(); runtime = new LocalRuntime(f.settings, { models: f.models }); await runtime.recover();
  assert.deepEqual(await runtime.routines.pause(rule.id, request), paused);
  assert.equal((await runtime.routines.list())[0]!.revision, 2);
  assert.equal((await runtime.routines.list())[0]!.status, 'scheduled');
});
