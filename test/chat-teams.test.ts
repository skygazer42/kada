import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage, fauxToolCall, type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { hasTool, scriptedFixture, until } from './helpers.js';

const call = (name: string, args: Record<string, unknown>) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const value = (result: ToolResultMessage) => JSON.parse(result.content.filter(part => part.type === 'text').map(part => part.text).join(''));
const budget = { maxEstimatedCostUsd: 1, maxDurationMs: 15_000, maxTotalTokens: 5000 };

test('ordinary chat creates a named team, produces a real project file and receives distinct reports through restart', async t => {
  const workBudget={...budget,maxTotalTokens:10000};
  let lead = '', writer = '', groupId = '', firstRequest = '', inspect = false, second = false, reports = 0, blockedReportActions = 0;
  const f = await scriptedFixture(context => {
    const last = context.messages.findLastIndex(message => message.role === 'user');
    const input = String(context.messages[last]?.content);
    const results = context.messages.slice(last).filter((message): message is ToolResultMessage => message.role === 'toolResult');
    if (input.includes('TEAM_ROOM_REPORT')) {
      if (!results.length) return call('team_create', { title: 'Not authorized by a report', members: [{ id: lead, revision: 1 }, { id: writer, revision: 1 }] });
      assert.equal(results[0]!.isError, true); blockedReportActions++;
      reports++; return fauxAssistantMessage('The team returned total 42; the file is ready.');
    }
    if (input.startsWith('{')) {
      assert.equal(hasTool(context, 'team_send'), false);
      if (hasTool(context, 'room_handoff')) {
        if (!results.length) return call('read', { path: 'source.txt' });
        assert.match(JSON.stringify(results[0]), /42/);
        return call('room_handoff', { member_id: writer, message: 'Write total 42 to team-result.txt and return the result.' });
      }
      if (!results.length) return call('write', { path: 'team-result.txt', content: 'total=42\n' });
      assert.equal(results[0]!.isError, false);
      return fauxAssistantMessage('Team result: total 42; saved team-result.txt.');
    }
    for (const result of results) assert.equal(result.isError, false, JSON.stringify(result));
    if (inspect) {
      if (!results.length) return call('team_result', { team_id: groupId, request_id: firstRequest });
      assert.equal(value(results[0]!).status, 'answered'); assert.match(value(results[0]!).summary, /total 42/);
      return fauxAssistantMessage('Read the original team result.');
    }
    if (second) {
      if (!results.length) return call('team_send', { team_id: groupId, revision: 1, member_id: writer, message: 'Write the same requested result again.', budget:workBudget });
      return fauxAssistantMessage('The second team job was accepted.');
    }
    if (!results.length) return call('assistants_list', {});
    if (results.length === 1) return call('team_create', { title: 'Project review team', members: [{ id: lead, revision: 1 }, { id: writer, revision: 1 }] });
    if (results.length === 2) {
      groupId = value(results[1]!).id;
      return call('teams_list', {});
    }
    if (results.length === 3) {
      assert(value(results[2]!).teams.some((team: { id: string }) => team.id === groupId));
      return call('team_send', { team_id: groupId, revision: 1, member_id: lead, message: 'Read source.txt and coordinate the requested file result.', budget:workBudget });
    }
    firstRequest = value(results[3]!).requestId;
    return fauxAssistantMessage('The named team is working.');
  });
  let runtime = f.runtime;
  // Hold report collection so restart must recover the saved group outcome itself.
  (runtime as unknown as { queueRoomReports(): Promise<void> }).queueRoomReports = async () => {};
  t.after(async () => { await runtime.close(); await f.close(); });
  await writeFile(join(f.workspace, 'source.txt'), 'Original total 42.');
  const reader = await runtime.assistants.create({ workspace: f.workspace, name: 'Researcher', instructions: 'Read the original source and pass a concrete task to the writer.', tools: ['read', 'room_handoff'] });
  const author = await runtime.assistants.create({ workspace: f.workspace, name: 'Writer', instructions: 'Write the requested project result.', tools: ['write'] });
  lead = reader.id; writer = author.id;
  const chat = await runtime.create('Create a team with Researcher and Writer and have them produce the requested project result, at most $1 and 15 seconds.', f.workspace, [], { chat: true });
  const accepted = await until(() => runtime.status(chat.id), row => ['failed', 'answered'].includes(row.status));
  assert.equal(accepted.status, 'answered');
  await until(() => runtime.roomDetails(groupId), row => row.messages.some(message => message.role === 'assistant' && message.text.includes('total 42')));
  assert.equal(reports, 0);
  await runtime.close(); runtime = new LocalRuntime(f.settings, { models: f.models }); await runtime.recover();
  const done = await until(() => runtime.status(chat.id), row => ['failed', 'answered'].includes(row.status) && (row.status === 'failed' || reports === 1));
  assert.equal(done.status, 'answered'); assert.equal(done.goal, undefined);
  assert.equal(await readFile(join(f.workspace, 'team-result.txt'), 'utf8'), 'total=42\n');
  assert.equal(done.threadReports[0]!.kind, 'room');
  assert.match(done.threadReports[0]!.summary, /total 42/);
  assert.equal((await runtime.listRooms()).length, 1); assert.equal((await runtime.list()).length, 1);
  const room = await runtime.metadata(groupId);
  assert(room.room!.every(member => member.workspace === f.workspace));
  inspect = true;
  await runtime.followUp(chat.id, 'Read the original team result.', 'inspect');
  await until(() => runtime.status(chat.id), row => row.status === 'answered' && row.submission?.requestId === 'user:inspect');
  inspect = false;
  second = true;
  await runtime.followUp(chat.id, 'Have the Writer do the second requested job with the same per-job budget.', 'second');
  const twice = await until(() => runtime.status(chat.id), row => row.threadReports.length === 2 && reports === 2);
  const reportIds = twice.threadReports.map(report => report.kind === 'room' ? report.reportId : report.taskId);
  assert.equal(new Set(reportIds).size, 2); assert.equal(blockedReportActions, 2);
  await runtime.close(); runtime = new LocalRuntime(f.settings, { models: f.models }); await runtime.recover();
  assert.equal((await runtime.status(chat.id)).threadReports.length, 2); assert.equal(reports, 2);
});

test('chat team configuration starts no work and foreign members or mixed-scope rooms cannot execute without explicit selection', async t => {
  let members: { id: string; revision: number }[] = [], mode = 'create', foreignRoom = '', calls = 0;
  const f = await scriptedFixture(context => {
    if (String(context.messages.findLast(message => message.role === 'user')?.content).startsWith('{')) {
      calls++; return fauxAssistantMessage('Unexpected work.');
    }
    if (context.messages.some(message => message.role === 'toolResult')) return fauxAssistantMessage('Configuration checked.');
    if (mode === 'list') return call('teams_list', {});
    return mode === 'send' ? call('team_send', { team_id: foreignRoom, revision: 1, member_id: members[0]!.id, message: 'Outside current project.', budget }) :
      call('team_create', { title: 'Configured team', members });
  });
  t.after(() => f.close());
  const one = await f.runtime.assistants.create({ workspace: f.workspace, name: 'One', instructions: 'Read.', tools: [] });
  const two = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Two', instructions: 'Write.', tools: [] });
  members = [{ id: one.id, revision: 1 }, { id: two.id, revision: 1 }];
  const source = await f.runtime.create('Create the team without starting work.', f.workspace, [], { chat: true });
  const created = await until(() => f.runtime.status(source.id), row => ['answered', 'failed'].includes(row.status));
  assert.equal(created.status, 'answered'); assert.equal((await f.runtime.listRooms()).length, 1); assert.equal(calls, 0);
  const other = join(f.directory, 'other-project'); await mkdir(other);
  const foreign = await f.runtime.assistants.create({ workspace: other, name: 'Foreign', instructions: 'Read.', tools: [] });
  members = [{ id: foreign.id, revision: 1 }, { id: two.id, revision: 1 }];
  const invalid = await f.runtime.create('Create this selected team.', f.workspace, [], { chat: true });
  const denied = await until(() => f.runtime.status(invalid.id), row => row.status === 'answered');
  assert(denied.messages.some(message => message.role === 'toolResult' && message.isError));
  const room = await f.runtime.createRoom({ workspace: f.workspace, title: 'Existing mixed-scope team', members: [
    { id: foreign.id, revision: 1, workspace: other }, { id: one.id, revision: 1, workspace: f.workspace }] });
  mode = 'list';
  const directory = await f.runtime.create('List my current project teams.', f.workspace, [], { chat: true });
  const listed = await until(() => f.runtime.status(directory.id), row => row.status === 'answered');
  const listing = listed.messages.find((message): message is ToolResultMessage => message.role === 'toolResult' && message.toolName === 'teams_list')!;
  assert(value(listing).teams.find((team: { id: string }) => team.id === room.id).requiresScope);
  foreignRoom = room.id; mode = 'send';
  const outsider = await f.runtime.create('Send the requested work.', f.workspace, [], { chat: true });
  const refused = await until(() => f.runtime.status(outsider.id), row => row.status === 'answered');
  assert(refused.messages.some(message => message.role === 'toolResult' && message.isError));
  assert.equal(calls, 0); assert.deepEqual((await f.runtime.roomDetails(room.id)).messages, []);
});

test('cancelling a team returns active and queued work interruptions without waiting for daemon restart', async t => {
  const busy = Promise.withResolvers<void>();
  let groupId = '', memberId = '', started = false, second = false, unexpected = 0;
  const f = await scriptedFixture(async (context, signal) => {
    const last = context.messages.findLastIndex(message => message.role === 'user'), input = String(context.messages[last]?.content);
    if (input.includes('TEAM_ROOM_REPORT')) return fauxAssistantMessage('The queued team work was interrupted.');
    if (input.startsWith('{')) {
      if (JSON.parse(input).message === 'First requested team work.') {
        started = true;
        await new Promise<void>(resolve => {
          const abort = () => resolve(); signal?.addEventListener('abort', abort, { once: true });
          if (signal?.aborted) abort();
          void busy.promise.then(() => { signal?.removeEventListener('abort', abort); resolve(); });
        });
      }
      else unexpected++;
      return fauxAssistantMessage('Original owner work.');
    }
    return context.messages.slice(last).some(message => message.role === 'toolResult') ? fauxAssistantMessage('Team work queued.') :
      call('team_send', { team_id: groupId, revision: 1, member_id: memberId, message: second ? 'Queued requested team work.' : 'First requested team work.', budget });
  });
  t.after(async () => { busy.resolve(); await f.close(); });
  const one = await f.runtime.assistants.create({ workspace: f.workspace, name: 'One', instructions: 'Read.', tools: [] });
  const two = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Two', instructions: 'Read.', tools: [] });
  memberId = two.id;
  const group = await f.runtime.createRoom({ workspace: f.workspace, title: 'Queued team', members: [{ id: one.id, revision: 1 }, { id: two.id, revision: 1 }] });
  groupId = group.id;
  const source = await f.runtime.create('Have the team do this explicitly budgeted job.', f.workspace, [], { chat: true });
  await until(() => f.runtime.status(source.id), row => row.status === 'answered');
  await until(async () => started, Boolean);
  second = true;
  await f.runtime.followUp(source.id, 'Queue a second team job with the same explicit budget.', 'queue-next');
  await until(() => f.runtime.status(source.id), row => row.status === 'answered' && row.submission?.requestId === 'user:queue-next');
  await f.runtime.cancel(groupId);
  const returned = await until(() => f.runtime.status(source.id), row => row.threadReports.length === 2);
  assert(returned.threadReports.every(report => report.kind === 'room' && report.status === 'interrupted')); assert.equal(unexpected, 0);
});

test('a chat team budget blocks the next tool and reports the limited outcome to its original chat', async t => {
  let members: { id: string; revision: number }[] = [];
  const f = await scriptedFixture(context => {
    const last = context.messages.findLastIndex(message => message.role === 'user'), input = String(context.messages[last]?.content);
    const results = context.messages.slice(last).filter((message): message is ToolResultMessage => message.role === 'toolResult');
    if (input.includes('TEAM_ROOM_REPORT')) {
      assert.match(input, /budget_limited/); return fauxAssistantMessage('The team stopped at the requested budget.');
    }
    if (input.startsWith('{')) {
      assert.equal(results.length, 0, 'The budget must stop the next provider request.');
      const message = call('write', { path: 'must-not-exist.txt', content: 'over budget' }); message.usage.totalTokens = 10; return message;
    }
    if (!results.length) return call('team_create', { title: 'Budgeted team', members });
    if (results.length === 1) return call('team_send', { team_id: value(results[0]!).id, revision: 1, member_id: members[0]!.id,
      message: 'Do the explicitly budgeted work.', budget: { ...budget, maxTotalTokens: 1 } });
    return fauxAssistantMessage('The team job was accepted.');
  });
  t.after(() => f.close());
  const one = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Writer', instructions: 'Write the requested file.', tools: ['write'] });
  const two = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Colleague', instructions: 'Read.', tools: [] });
  members = [{ id: one.id, revision: 1 }, { id: two.id, revision: 1 }];
  const source = await f.runtime.create('Create this team and start the requested work with its explicit per-job limits.', f.workspace, [], { chat: true });
  const stopped = await until(() => f.runtime.status(source.id), row => row.threadReports.length === 1);
  assert.equal(stopped.threadReports[0]!.kind, 'room');
  assert.equal(stopped.threadReports[0]!.kind === 'room' && stopped.threadReports[0]!.status, 'budget_limited');
  await assert.rejects(readFile(join(f.workspace, 'must-not-exist.txt')));
});
