import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
import { ComputerBridge } from '../src/computer.js';
import { LocalRuntime } from '../src/runtime.js';
import { hasTool, scriptedFixture, until } from './helpers.js';

const snapshot = 'computer_0_agent_browser_snapshot';
const call = (name: string, args: Parameters<typeof fauxToolCall>[1] = {}) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

for (const target of ['member', 'room'] as const) for (const { legacy, rootFirst } of [
  { legacy: false, rootFirst: true }, { legacy: true, rootFirst: true }, { legacy: false, rootFirst: false },
]) test(`one default browser cannot hold both root and ${target} requests, legacy=${legacy}, root first=${rootFirst}`, async t => {
  const browser = new ComputerBridge();
  await browser.connect({ command: process.execPath, args: ['--import', 'tsx', fileURLToPath(new URL('./fixtures/computer-server.ts', import.meta.url)), '--browser', '--named'],
    env: { AGENT_BROWSER_SESSION: 'shared-default-browser' }, tools: ['agent_browser_snapshot', 'agent_browser_click'], observationTools: ['agent_browser_snapshot'], leaseMs: 500 });
  let member!: { id: string; revision: number };
  const f = await scriptedFixture(transcript => {
    const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
    const last = transcript.messages.findLastIndex(message => message.role === 'user'), input = String(transcript.messages[last]?.content);
    const results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    const memberTurn = system.includes('DEFAULT_BROWSER_MEMBER_93');
    const rootTurn = transcript.messages.some(message => message.role === 'user' && String(message.content).includes('DEFAULT_ROOT_DIALOG'));
    if (memberTurn || rootTurn) {
      const continued = input.startsWith('ASSISTANT_BROWSER_STEP ') || input.startsWith('{') && JSON.parse(input).type === 'browser_step' || input.includes('The user finished the requested browser step.');
      if (continued) return rootTurn ? call('task_submit', { summary: 'Original root browser request completed.', artifacts: [] }) : fauxAssistantMessage('Original default-browser member completed.');
      assert(results.every(result => !result.isError), JSON.stringify(results));
      assert(hasTool(transcript, 'computer_request_sign_in'));
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
      return call('computer_request_sign_in', { step: 'verification' });
    }
    if (input.startsWith('ASSISTANT_REPORT ')) return call('task_submit', { summary: 'Original member request completed.', artifacts: [] });
    if (input.startsWith('ASSISTANT_QUESTION ') || results.some(result => result.toolName === 'assistant_assign')) return fauxAssistantMessage('Waiting for the original protected member request.');
    return call('assistant_assign', { assistant: member, instructions: 'Ask for the original default-browser step.' });
  }, {}, () => [], { computer: browser });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await browser.close(); await f.close(); });
  const role = await runtime.assistants.create({ workspace: f.workspace, name: 'Default member', instructions: 'DEFAULT_BROWSER_MEMBER_93', tools: ['computer_begin', snapshot, 'computer_request_sign_in'] });
  member = { id: role.id, revision: 1 };
  const root = await runtime.create('DEFAULT_ROOT_DIALOG: handle the original browser request.', f.workspace);
  assert.equal(root.browserSession, undefined);
  const waiting = await until(() => runtime.status(root.id), row => row.status === 'waiting_user' && row.submission?.status === 'done');
  const rootQuestion = waiting.userQuestion!;
  await until(async () => browser.status().owner, owner => owner === null);
  let second: { id: string; questionId: string; workId?: string; turnId?: string };
  if (target === 'member') {
    const source = await runtime.create('Handle the original default-browser member request.', f.workspace, [], { collaborators: [member] });
    const pending = await until(() => runtime.status(source.id), row => row.assistantWork.some(work => work.questions.length > 0));
    second = { id: source.id, workId: pending.assistantWork[0]!.id, questionId: pending.assistantWork[0]!.questions[0]!.id };
  } else {
    const companion = await runtime.assistants.create({ workspace: f.workspace, name: 'Companion', instructions: 'Read the room.', tools: [] });
    const room = await runtime.createRoom({ workspace: f.workspace, title: 'Default-browser room', members: [member, { id: companion.id, revision: 1 }] });
    await runtime.sendRoomMessage(room.id, { memberId: member.id, message: 'Handle the original default browser.', requestId: 'default-browser-turn' });
    const question = (await until(() => runtime.roomBrowserQuestions(room.id), rows => rows.length === 1))[0]!;
    second = { id: room.id, questionId: question.questionId, turnId: question.turnId };
  }
  await until(async () => browser.status().owner, owner => owner === null);
  const secondControl = (action: 'takeover' | 'continue') => target === 'member'
    ? runtime.assistantBrowserSignIn(second.id, second.workId!, second.questionId, action)
    : runtime.roomBrowserSignIn(second.id, second.turnId!, second.questionId, action);
  if (rootFirst) await runtime.browserSignIn(root.id, rootQuestion.id, 'takeover');
  else await secondControl('takeover');
  if (legacy) {
    await runtime.close();
    await writeFile(runtime['browserHoldPath'](undefined), JSON.stringify({ taskId: root.id, questionId: rootQuestion.id }));
    await writeFile(runtime['browserHoldPath']('shared-default-browser'), 'null');
    runtime = new LocalRuntime(f.settings, { models: f.models, computer: browser }); await runtime.recover();
  }
  await assert.rejects(rootFirst ? secondControl('takeover') : runtime.browserSignIn(root.id, rootQuestion.id, 'takeover'), /another|already|held|in use/i);
  assert.equal(browser.status().mode, 'user');
  if (rootFirst) {
    await runtime.browserSignIn(root.id, rootQuestion.id, 'continue');
    await until(() => runtime.status(root.id), row => row.status === 'completed');
    await secondControl('takeover');
  }
  await secondControl('continue');
  if (target === 'member') await until(() => runtime.status(second.id), row => row.status === 'completed');
  else await until(() => runtime.roomDetails(second.id), view => view.active === null);
  if (!rootFirst) {
    await runtime.browserSignIn(root.id, rootQuestion.id, 'takeover');
    await runtime.browserSignIn(root.id, rootQuestion.id, 'continue');
    await until(() => runtime.status(root.id), row => row.status === 'completed');
  }
  assert.equal(browser.status().mode, 'agent');
  assert.equal(runtime['browserHolds'].size, 0);
});

test('conflicting legacy default holds keep user control until the owner explicitly returns it', async t => {
  const browser = new ComputerBridge();
  await browser.connect({ command: process.execPath, args: ['--import', 'tsx', fileURLToPath(new URL('./fixtures/computer-server.ts', import.meta.url)), '--browser', '--named'],
    env: { AGENT_BROWSER_SESSION: 'conflicting-default-browser' }, tools: ['agent_browser_snapshot'], observationTools: ['agent_browser_snapshot'] });
  const f = await scriptedFixture(transcript => {
    const results = transcript.messages.filter(message => message.role === 'toolResult');
    if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
    if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
    return call('computer_request_sign_in', { step: 'login' });
  }, {}, () => [], { computer: browser });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await browser.close(); await f.close(); });
  const task = await runtime.create('Keep the original root question under conflicting historical holds.', f.workspace);
  const pending = await until(() => runtime.status(task.id), row => row.status === 'waiting_user' && row.submission?.status === 'done');
  const question = pending.userQuestion!;
  await runtime.close();
  await writeFile(runtime['browserHoldPath'](undefined), JSON.stringify({ taskId: task.id, questionId: question.id }));
  await writeFile(runtime['browserHoldPath']('conflicting-default-browser'), JSON.stringify({ taskId: '00000000-0000-4000-8000-000000000000', questionId: '1' }));
  runtime = new LocalRuntime(f.settings, { models: f.models, computer: browser }); await runtime.recover();
  assert.equal(browser.status().mode, 'user');
  await assert.rejects(runtime.browserSignIn(task.id, question.id, 'continue'), /conflicting saved user holds/);
  assert.equal((await runtime.status(task.id)).userQuestion?.id, question.id);
  assert.equal(browser.status().mode, 'user');
  await runtime.computerControl('return');
  assert.equal(runtime['browserHolds'].size, 0);
  assert.equal(browser.status().mode, 'agent');
  await runtime.browserSignIn(task.id, question.id, 'takeover');
  assert.equal(browser.status().mode, 'user');
  assert.equal(runtime['browserHolds'].size, 1);
});

for (const target of ['root', 'root-with-collaborators', 'member', 'room'] as const) test(`a saved ${target} decline waits through conflicting historical holds and resumes after explicit return`, async t => {
  const root = target === 'root' || target === 'root-with-collaborators';
  const browser = new ComputerBridge();
  await browser.connect({ command: process.execPath, args: ['--import', 'tsx', fileURLToPath(new URL('./fixtures/computer-server.ts', import.meta.url)), '--browser', '--named'],
    env: { AGENT_BROWSER_SESSION: 'declined-conflicting-browser' }, tools: ['agent_browser_snapshot'], observationTools: ['agent_browser_snapshot'] });
  let member!: { id: string; revision: number }, completedInputs = 0;
  const f = await scriptedFixture(transcript => {
    const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
    const last = transcript.messages.findLastIndex(message => message.role === 'user'), input = String(transcript.messages[last]?.content);
    const results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    if (root || system.includes('DECLINED_BROWSER_MEMBER_64')) {
      if (input.includes('The user declined the requested browser step.') || input.startsWith('ASSISTANT_BROWSER_STEP ') || input.startsWith('{') && JSON.parse(input).type === 'browser_step') {
        completedInputs++;
        return root ? call('task_submit', { summary: 'Original decline reached its root.', artifacts: [] }) : fauxAssistantMessage('Original decline reached its member.');
      }
      assert(results.every(result => !result.isError));
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
      return call('computer_request_sign_in', { step: 'login' });
    }
    if (input.startsWith('ASSISTANT_REPORT ')) return call('task_submit', { summary: 'Collected original declined browser work.', artifacts: [] });
    if (input.startsWith('ASSISTANT_QUESTION ') || results.some(result => result.toolName === 'assistant_assign')) return fauxAssistantMessage('Waiting for protected owner input.');
    return call('assistant_assign', { assistant: member, instructions: 'Ask for the original default-browser request.' });
  }, {}, () => [], { computer: browser });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await browser.close(); await f.close(); });
  const role = await runtime.assistants.create({ workspace: f.workspace, name: 'Decline member', instructions: 'DECLINED_BROWSER_MEMBER_64', tools: ['computer_begin', snapshot, 'computer_request_sign_in'] });
  member = { id: role.id, revision: 1 };
  let taskId: string, questionId: string, workId: string | undefined;
  if (target === 'room') {
    const companion = await runtime.assistants.create({ workspace: f.workspace, name: 'Companion', instructions: 'Read the room.', tools: [] });
    taskId = (await runtime.createRoom({ workspace: f.workspace, title: 'Original decline room', members: [member, { id: companion.id, revision: 1 }] })).id;
    await runtime.sendRoomMessage(taskId, { memberId: member.id, message: 'Handle the original decline.', requestId: 'declined-original-turn' });
    questionId = (await until(() => runtime.roomBrowserQuestions(taskId), rows => rows.length === 1))[0]!.questionId;
  } else {
    taskId = (await runtime.create('Handle the original declined browser request.', f.workspace, [], target === 'member' || target === 'root-with-collaborators' ? { collaborators: [member] } : {})).id;
    const pending = await until(() => runtime.status(taskId), row => target === 'member' ? row.assistantWork.some(work => work.questions.length > 0) : row.status === 'waiting_user' && row.submission?.status === 'done');
    workId = pending.assistantWork[0]?.id;
    questionId = target === 'member' ? pending.assistantWork[0]!.questions[0]!.id : pending.userQuestion!.id;
  }
  await runtime.close();
  await writeFile(runtime['browserHoldPath'](undefined), JSON.stringify({ taskId: '00000000-0000-4000-8000-000000000000', questionId: '1' }));
  await writeFile(runtime['browserHoldPath']('declined-conflicting-browser'), JSON.stringify({ taskId, questionId }));
  runtime = new LocalRuntime(f.settings, { models: f.models, computer: browser }); await runtime.recover();
  const attempted = Promise.withResolvers<void>();
  const errors: unknown[] = [];
  if (target === 'member') {
    const before = runtime['beforeAssistantBrowserInput'].bind(runtime);
    runtime['beforeAssistantBrowserInput'] = async (...args) => { try { return await before(...args); } catch (error) { errors.push(error); throw error; } finally { attempted.resolve(); } };
  } else if (target === 'room') {
    const before = runtime['beforeRoomBrowserInput'].bind(runtime);
    runtime['beforeRoomBrowserInput'] = async (...args) => { try { return await before(...args); } catch (error) { errors.push(error); throw error; } finally { attempted.resolve(); } };
  }
  const decline = () => root ? runtime.browserSignIn(taskId, questionId, 'decline') : target === 'member'
    ? runtime.assistantBrowserSignIn(taskId, workId!, questionId, 'decline') : runtime.roomBrowserSignIn(taskId, 'declined-original-turn', questionId, 'decline');
  await decline();
  if (!root) await attempted.promise;
  assert.equal(errors.length, 0, 'A historical hold conflict must not permanently fault its saved native delivery.');
  assert.equal(completedInputs, 0);
  assert.equal(browser.status().mode, 'user');
  if (root) {
    const saved = (await runtime.status(taskId)).goal!.outbox;
    assert(saved);
    await assert.rejects(runtime.followUp(taskId, 'An ordinary follow-up must not replace the pending browser input.', 'later-root-message'), /pending|previous.*input|original.*input/i);
    assert.deepEqual((await runtime.status(taskId)).goal?.outbox, saved);
    assert.equal(completedInputs, 0);
    await runtime.pause(taskId); await runtime.resume(taskId);
    assert.deepEqual((await runtime.status(taskId)).goal?.outbox, saved);
    assert.equal(completedInputs, 0);
  }
  await runtime.computerControl('return');
  await decline();
  if (target === 'room') await until(() => runtime.roomDetails(taskId), view => view.active === null);
  else await until(() => runtime.status(taskId), row => row.status === 'completed');
  assert.equal(completedInputs, 1);
  assert.equal(browser.status().mode, 'agent');
});
