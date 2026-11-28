import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxProvider, fauxToolCall, Type } from '@earendil-works/pi-ai';
import { configure, createRegistry, defineExtension, defineTask, defineTool, Harness, LiveDoc, type ConversationId } from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { ComputerBridge, type ComputerTaskBinding } from '../src/computer.js';
import { LocalRuntime } from '../src/runtime.js';
import { hasTool, scriptedFixture, until } from './helpers.js';

const snapshot = 'computer_0_agent_browser_snapshot';
const call = (name: string, args: Parameters<typeof fauxToolCall>[1] = {}) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const driver = (session: string) => ({ command: process.execPath,
  args: ['--import', 'tsx', fileURLToPath(new URL('./fixtures/computer-server.ts', import.meta.url)), '--browser', '--named'],
  env: { AGENT_BROWSER_SESSION: session }, tools: ['agent_browser_snapshot', 'agent_browser_click'], observationTools: ['agent_browser_snapshot'] });

test('native Pi selects the matching member browser executor for identical tool names after SQLite reopen', async t => {
  const alpha = new ComputerBridge(true), beta = new ComputerBridge(true);
  await alpha.connect(driver('alpha')); await beta.connect(driver('beta'));
  const f = await scriptedFixture(() => assert.fail('The fallback model must not run.'));
  const expected: Record<string, ConversationId> = {}, calls = { alpha: 0, beta: 0 };
  const extensions = ([['alpha', alpha], ['beta', beta]] as const).map(([profile, computer]) => computer.forTask('source', false, computer.browserKey(), {
    name: 'local_computer_member_' + profile,
    authorize: async (api, ctx) => {
      assert.equal(api.conversationId, expected[profile]);
      const live = await api.snapshot(LiveDoc, api.conversationId, ctx);
      assert(live?.tools?.some(slot => slot.taskId === api.taskId && slot.status === 'running'));
      calls[profile]++;
      return { owner: 'source:member:' + api.conversationId, browserDriver: computer.browserKey()! };
    },
    readSignIn: async () => undefined,
    saveSignIn: async () => assert.fail('Sign-in is not requested in this executor proof.'),
  }));
  const anchorTask = defineTask<null, { phase: 'done' }, null>({ name: 'test.member_browser_anchor', version: 1, initial: () => ({ phase: 'done' }),
    phases: { done: (_task, runtime, ctx) => runtime.commit(() => ({ status: 'terminal', outcome: { status: 'completed', result: null } }), ctx) },
    abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: 'terminal', outcome: { status: 'aborted' } }), ctx),
  });
  const anchor = defineExtension({ name: 'member_browser_anchor', tasks: [anchorTask] });
  const provider = fauxProvider({ provider: 'member-browser-native', models: [{ id: 'scripted' }] });
  provider.setResponses(Array.from({ length: 32 }, () => transcript => {
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const profile = String(transcript.messages[last]?.content);
    const results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    assert(results.every(result => !result.isError));
    const name = !results.some(result => result.toolName === 'computer_begin') ? 'computer_begin'
      : !results.some(result => result.toolName === snapshot) ? snapshot : undefined;
    if (name) return fauxAssistantMessage(fauxToolCall(name, {}), { stopReason: 'toolUse' });
    assert.match(JSON.stringify(results.at(-1)), new RegExp('fixture session ' + profile));
    return fauxAssistantMessage('Read the original ' + profile + ' browser.');
  }));
  f.models.setProvider(provider.provider);
  const registry = createRegistry(); for (const extension of [anchor, ...extensions]) registry.install(extension);
  const open = () => openNodeSqliteStorage(join(f.directory, 'member-browser.sqlite')).then(storage => Harness.open(storage, { registry, models: f.models }, context));
  let harness = await open();
  t.after(async () => { await harness.close(context); await alpha.close(); await beta.close(); await f.close(); });
  const model = { provider: provider.provider.id, modelId: 'scripted' };
  const root = await harness.root(context, { agent: { model, extensions: [anchor, extensions[0]!] } });
  expected.alpha = root.id;
  expected.beta = await harness.commit(async tx => {
    const taskId = await tx.createTask(anchorTask, null, { ownership: { kind: 'conversation' }, conversationId: root.id, background: true });
    const peer = await tx.createConversation({ ownership: { kind: 'task', taskId } });
    await configure(tx, peer.id, { model, extensions: [extensions[1]!] });
    return peer.id;
  }, context);
  for (const round of ['first', 'reopened']) {
    if (round === 'reopened') { await harness.close(context); harness = await open(); }
    for (const profile of ['alpha', 'beta']) {
      const peer = await harness.conversation(expected[profile]!, context); assert(peer);
      const submission = await peer.submit({ type: 'input', content: profile, requestId: round + '-' + profile }, context);
      assert.equal((await submission.wait(context)).status, 'done');
    }
  }
  assert.deepEqual(calls, { alpha: 4, beta: 4 });
});

test('new collaborator and room pins fix their actual browser while old metadata and title edits gain no grant', async t => {
  const alpha = new ComputerBridge(true), beta = new ComputerBridge(true);
  await alpha.connect(driver('alpha')); await beta.connect(driver('beta'));
  const profiles = new Map([['alpha', alpha], ['beta', beta]]);
  const f = await scriptedFixture(() => assert.fail('Pinning a browser must not call a model.'));
  await f.runtime.close();
  let runtime = new LocalRuntime(f.settings, { models: f.models, browserProfiles: profiles });
  t.after(async () => { await runtime.close(); await alpha.close(); await beta.close(); await f.close(); });
  const role = await runtime.assistants.create({ workspace: f.workspace, name: 'Browser member', instructions: 'Use the selected original browser.',
    tools: ['computer_begin', 'computer_end', snapshot], browserProfile: 'alpha' });
  const ref = { id: role.id, revision: 1 };
  const expected = { profile: 'alpha', session: 'alpha', driver: alpha.browserKey() };
  const task = await runtime.create('Pin member browser without running work.', f.workspace, [], { chat: true, collaborators: [ref] });
  assert.deepEqual(task.collaborators?.[0]?.browser, expected);
  const companion = await runtime.assistants.create({ workspace: f.workspace, name: 'Companion', instructions: 'Read the room.', tools: [] });
  const room = await runtime.createRoom({ workspace: f.workspace, title: 'Original browser room', members: [ref, { id: companion.id, revision: 1 }] });
  const originalRoom = await runtime.metadata(room.id);
  assert.deepEqual(originalRoom.room?.[0]?.browser, expected);
  await runtime.assistants.update(role.id, { revision: 1, browserProfile: 'beta' });
  const later = await runtime.create('Pin the future role selection.', f.workspace, [], { chat: true, collaborators: [{ id: role.id, revision: 2 }] });
  assert.equal(later.collaborators?.[0]?.browser?.session, 'beta');
  await runtime.close();
  runtime = new LocalRuntime(f.settings, { models: f.models, browserProfiles: profiles });
  await runtime.recover();
  assert.deepEqual((await runtime.metadata(task.id)).collaborators?.[0]?.browser, expected);
  await runtime.close();
  delete originalRoom.room![0]!.browser;
  await writeFile(join(f.settings.dataDir, 'tasks', room.id, 'task.json'), JSON.stringify(originalRoom));
  const oldTask = await runtime.metadata(task.id);
  delete oldTask.collaborators![0]!.browser;
  await writeFile(join(f.settings.dataDir, 'tasks', task.id, 'task.json'), JSON.stringify(oldTask));
  runtime = new LocalRuntime(f.settings, { models: f.models, browserProfiles: profiles });
  await runtime.recover();
  await runtime.updateRoom(room.id, { revision: 1, title: 'Rename does not grant browser access' });
  assert.equal((await runtime.metadata(room.id)).room?.[0]?.browser, undefined);
  assert.equal((await runtime.metadata(task.id)).collaborators?.[0]?.browser, undefined);
});

test('a browser default without permitted computer tools never needs an online driver or gains a member browser pin', async t => {
  const profiles = new Map([['offline', new ComputerBridge(true)]]);
  const f = await scriptedFixture(() => assert.fail('Selecting a role must not call a model.'));
  await f.runtime.close();
  const runtime = new LocalRuntime(f.settings, { models: f.models, browserProfiles: profiles });
  t.after(async () => { await runtime.close(); await f.close(); });
  const role = await runtime.assistants.create({ workspace: f.workspace, name: 'Reader', instructions: 'Read files only.', tools: ['read'], browserProfile: 'offline' });
  const task = await runtime.create('Select a file-only collaborator.', f.workspace, [], { chat: true, collaborators: [{ id: role.id, revision: 1 }] });
  assert.equal(task.collaborators?.[0]?.browserProfile, 'offline');
  assert.equal(task.collaborators?.[0]?.browser, undefined);
});

test('assigned members use their own fixed browser and completed work releases its exact lease', async t => {
  const alpha = new ComputerBridge(true), beta = new ComputerBridge(true);
  await alpha.connect(driver('alpha')); await beta.connect(driver('beta'));
  const observed = new Set<string>();
  let checkedWorker = false;
  let members: { id: string; revision: number }[] = [];
  const f = await scriptedFixture(transcript => {
    const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
    const member = system.includes('MEMBER_BROWSER_ALPHA_21') ? 'alpha' : system.includes('MEMBER_BROWSER_BETA_39') ? 'beta' : undefined;
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    if (hasTool(transcript, 'task_prepare')) {
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      if (!results.some(result => result.toolName === 'assistant_assign')) return call('assistant_assign', { assistant: members[0], instructions: 'This must not run before confirmation.' });
      assert(results.every(result => result.isError));
      return call('task_prepare', { outcome: 'Collect two selected browser observations.', deliverables: ['Two browser reports'], inputs: [], scope: ['Synthetic local browser fixtures'], assumptions: [], questions: [],
        criteria: [{ text: 'Both original browser observations collected', method: 'inspect' }] });
    }
    if (member) {
      assert(hasTool(transcript, 'computer_begin'));
      assert(hasTool(transcript, snapshot));
      assert(results.every(result => !result.isError));
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      const screen = results.find(result => result.toolName === snapshot);
      if (!screen) return call(snapshot);
      assert.match(JSON.stringify(screen), new RegExp('fixture session ' + member));
      observed.add(member);
      return fauxAssistantMessage('Read the original ' + member + ' browser.');
    }
    const reports = transcript.messages.filter(message => message.role === 'user' && String(message.content).startsWith('ASSISTANT_REPORT '));
    if (reports.length >= 2) return call('task_submit', { summary: 'Collected both original browser reports.', artifacts: [],
      criteria: [{ id: 1, status: 'passed', evidence: 'Both selected native browser observations returned on their original member work.' }] });
    if (reports.length || results.some(result => result.toolName === 'assistant_assign')) return fauxAssistantMessage('Waiting for the original member reports.');
    if (!results.some(result => result.toolName === 'delegate')) return call('delegate', { tasks: [{ name: 'ordinary-reader', instructions: 'Check ordinary worker tools.' }] });
    return fauxAssistantMessage(members.map(assistant => fauxToolCall('assistant_assign', { assistant, instructions: 'Read your selected browser.' })), { stopReason: 'toolUse' });
  }, { subagentModel: { provider: 'ordinary-browser-scope-worker', modelId: 'scripted' } }, () => [], { browserProfiles: new Map([['alpha', alpha], ['beta', beta]]) });
  t.after(async () => { await f.close(); await alpha.close(); await beta.close(); });
  const worker = fauxProvider({ provider: 'ordinary-browser-scope-worker', models: [{ id: 'scripted' }] });
  worker.setResponses(Array.from({ length: 8 }, () => transcript => {
    assert.equal(hasTool(transcript, 'computer_begin'), false);
    assert.equal(hasTool(transcript, snapshot), false);
    const result = transcript.messages.find(message => message.role === 'toolResult' && message.toolName === 'computer_begin');
    if (!result) return call('computer_begin');
    assert.equal(result.isError, true);
    checkedWorker = true;
    return fauxAssistantMessage('Ordinary worker stayed outside all member browser extensions.');
  }));
  f.models.setProvider(worker.provider);
  for (const [profile, marker] of [['alpha', 'MEMBER_BROWSER_ALPHA_21'], ['beta', 'MEMBER_BROWSER_BETA_39']]) {
    const role = await f.runtime.assistants.create({ workspace: f.workspace, name: profile, instructions: marker,
      tools: ['computer_begin', snapshot], browserProfile: profile });
    members.push({ id: role.id, revision: 1 });
  }
  const task = await f.runtime.create('Collect two independent browser observations.', f.workspace, [], { prepare: true, browserProfile: 'alpha', collaborators: members });
  const ready = await until(() => f.runtime.status(task.id), row => row.status === 'awaiting_confirmation');
  assert.equal(ready.assistantWork.length, 0);
  assert.equal(alpha.status().owner, null);
  await f.runtime.confirm(task.id, ready.goal!.brief!.revision, ready.briefDigest!);
  const done = await until(() => f.runtime.status(task.id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed', JSON.stringify(done.submission));
  assert.deepEqual([...observed].sort(), ['alpha', 'beta']);
  assert.equal(checkedWorker, true);
  assert.equal(alpha.status().owner, null);
  assert.equal(beta.status().owner, null);
});

test('a member sign-in stays on its work and refuses ordinary answers while independent work completes', async t => {
  const alpha = new ComputerBridge(true), beta = new ComputerBridge(true);
  await alpha.connect(driver('alpha')); await beta.connect(driver('beta'));
  let members: { id: string; revision: number }[] = [];
  const f = await scriptedFixture(transcript => {
    const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    if (system.includes('MEMBER_LOGIN_45')) {
      assert(hasTool(transcript, 'computer_request_sign_in'));
      assert(results.every(result => !result.isError));
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
      return call('computer_request_sign_in', { step: 'login' });
    }
    if (system.includes('MEMBER_INDEPENDENT_52')) return fauxAssistantMessage('Independent evidence is ready.');
    const message = String(transcript.messages[last]?.content);
    if (/^ASSISTANT_(REPORT|QUESTION) /.test(message) || results.some(result => result.toolName === 'assistant_assign')) return fauxAssistantMessage('Waiting for the owner to handle the original browser request.');
    return fauxAssistantMessage(members.map(assistant => fauxToolCall('assistant_assign', { assistant, instructions: 'Complete your original member work.' })), { stopReason: 'toolUse' });
  }, {}, () => [], { browserProfiles: new Map([['alpha', alpha], ['beta', beta]]) });
  t.after(async () => { await f.close(); await alpha.close(); await beta.close(); });
  for (const [name, marker, tools] of [
    ['alpha', 'MEMBER_LOGIN_45', ['computer_begin', snapshot, 'computer_request_sign_in']],
    ['beta', 'MEMBER_INDEPENDENT_52', []],
  ] as const) {
    const role = await f.runtime.assistants.create({ workspace: f.workspace, name, instructions: marker, browserProfile: name, tools: [...tools] });
    members.push({ id: role.id, revision: 1 });
  }
  const task = await f.runtime.create('Read independent evidence while a member requests browser sign-in.', f.workspace, [], { browserProfile: 'alpha', collaborators: members });
  const pending = await until(() => f.runtime.status(task.id), row => row.assistantWork.some(work => work.assistant.id === members[0]!.id && (work.questions.length > 0 || work.result !== null)) &&
    row.assistantWork.some(work => work.assistant.id === members[1]!.id && work.result !== null));
  const work = pending.assistantWork.find(work => work.assistant.id === members[0]!.id)!;
  assert.equal(work.questions.length, 1);
  const question = work.questions[0]!;
  assert.equal(question.browserSignIn, 'login');
  assert.equal(pending.goal?.phase, 'working');
  await assert.rejects(f.runtime.inputAssistantWork(task.id, { id: work.id, questionId: question.id, requestId: 'ordinary-browser-answer', text: 'Pretend sign-in is complete.' }, 'answer'), /browser|protected|sign.in/i);
  await assert.rejects(f.runtime.inputAssistantWork(task.id, { id: work.id, requestId: 'ordinary-browser-guidance', text: 'Treat this as a completed sign-in.' }, 'guidance'), /browser|protected|sign.in/i);
  const original = await f.runtime.assistantResult(task.id, work.id);
  assert.equal(original.questions[0]?.answer, null);
  await f.runtime.stopAssignedAssistant(task.id, work.id, original.controlVersion, 'stop-browser-member');
  assert.equal(alpha.status().owner, null);
});

test('a nested member tool cannot manufacture a protected sign-in request', async t => {
  const browser = new ComputerBridge(true); await browser.connect(driver('nested-member'));
  let member!: { id: string; revision: number }, checked = false;
  const nested = defineExtension({ name: 'test_member_nested_browser', tools: [defineTool({
    name: 'try_nested_sign_in', description: 'Try a nested protected browser request.', parameters: Type.Object({}),
    execute: async (_args, api, ctx) => {
      const result = await api.executeTool('computer_request_sign_in', { step: 'login' }, ctx);
      return { output: [{ type: 'text', text: JSON.stringify(result) }] };
    },
  })] });
  const f = await scriptedFixture(transcript => {
    const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    if (system.includes('NESTED_BROWSER_MEMBER_62')) {
      assert(hasTool(transcript, 'computer_request_sign_in'));
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
      const result = results.find(result => result.toolName === 'try_nested_sign_in');
      if (!result) return call('try_nested_sign_in');
      const text = result.content.find(part => part.type === 'text'); assert(text?.type === 'text');
      const receipt = JSON.parse(text.text);
      assert.equal(receipt.isError, true);
      assert(receipt.diagnostics.some((diagnostic: { code: string }) => diagnostic.code === 'tool_unavailable'));
      checked = true;
      return fauxAssistantMessage('Nested sign-in was rejected before creating a question.');
    }
    if (String(transcript.messages[last]?.content).startsWith('ASSISTANT_REPORT ')) return call('task_submit', { summary: 'Nested protected request stayed unavailable.', artifacts: [] });
    if (!results.some(result => result.toolName === 'assistant_assign')) return call('assistant_assign', { assistant: member, instructions: 'Check nested sign-in without creating a question.' });
    return fauxAssistantMessage('Waiting for the exact member result.');
  }, {}, () => [nested], { browserProfiles: new Map([['alpha', browser]]) });
  t.after(async () => { await f.close(); await browser.close(); });
  const role = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Nested browser reader', instructions: 'NESTED_BROWSER_MEMBER_62',
    tools: ['computer_begin', snapshot, 'computer_request_sign_in', 'try_nested_sign_in'], browserProfile: 'alpha' });
  member = { id: role.id, revision: 1 };
  const task = await f.runtime.create('Check protected nested browser scope.', f.workspace, [], { browserProfile: 'alpha', collaborators: [member] });
  const done = await until(() => f.runtime.status(task.id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed');
  assert.equal(checked, true);
  assert.equal(done.assistantWork[0]?.questions.length, 0);
  assert.equal(browser.status().owner, null);
});

test('two assigned members sharing a profile cannot borrow each other workflow lease', async t => {
  const browser = new ComputerBridge(true); await browser.connect(driver('shared-members'));
  const held = Promise.withResolvers<void>();
  let members: { id: string; revision: number }[] = [], denied = false;
  const f = await scriptedFixture(async transcript => {
    const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const message = String(transcript.messages[last]?.content);
    const results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    if (system.includes('LEASE_MEMBER_HOLDER_72')) {
      if (message.startsWith('ASSISTANT_ANSWER ')) return fauxAssistantMessage('The original held workflow is finished.');
      assert(results.every(result => !result.isError));
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
      held.resolve();
      return call('assistant_ask', { question: 'Is the independent lease check finished?' });
    }
    if (system.includes('LEASE_MEMBER_COMPETITOR_81')) {
      await held.promise;
      const result = results.find(result => result.toolName === 'computer_begin');
      if (!result) return call('computer_begin');
      assert.equal(result.isError, true);
      assert.match(JSON.stringify(result), /another task/);
      denied = true;
      return fauxAssistantMessage('The shared browser stayed exclusive to the other member.');
    }
    const reports = transcript.messages.filter(message => message.role === 'user' && String(message.content).startsWith('ASSISTANT_REPORT '));
    if (reports.length >= 2) return call('task_submit', { summary: 'Original shared-browser work stayed exclusive.', artifacts: [] });
    const question = transcript.messages.find(message => message.role === 'user' && String(message.content).startsWith('ASSISTANT_QUESTION '));
    if (question && reports.length && !results.some(result => result.toolName === 'assistant_answer')) {
      const original = JSON.parse(String(question.content).slice('ASSISTANT_QUESTION '.length));
      return call('assistant_answer', { id: original.id, questionId: original.questionId, text: 'The independent check finished.' });
    }
    if (/^ASSISTANT_(REPORT|QUESTION) /.test(message) || results.some(result => result.toolName === 'assistant_assign')) return fauxAssistantMessage('Waiting for the original shared-profile work.');
    return fauxAssistantMessage(members.map(assistant => fauxToolCall('assistant_assign', { assistant, instructions: 'Check shared-profile lease isolation.' })), { stopReason: 'toolUse' });
  }, {}, () => [], { browserProfiles: new Map([['alpha', browser]]) });
  t.after(async () => { held.resolve(); await f.close(); await browser.close(); });
  for (const [name, instructions, tools] of [
    ['Holder', 'LEASE_MEMBER_HOLDER_72', ['computer_begin', snapshot, 'assistant_ask']],
    ['Competitor', 'LEASE_MEMBER_COMPETITOR_81', ['computer_begin', snapshot]],
  ] as const) {
    const role = await f.runtime.assistants.create({ workspace: f.workspace, name, instructions, tools: [...tools], browserProfile: 'alpha' });
    members.push({ id: role.id, revision: 1 });
  }
  const task = await f.runtime.create('Keep dependent browser work exclusive between two members.', f.workspace, [], { browserProfile: 'alpha', collaborators: members });
  const done = await until(() => f.runtime.status(task.id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed', JSON.stringify(done.submission));
  assert.equal(denied, true);
  assert.equal(browser.status().owner, null);
});

test('an old native browser task cannot authorize itself against the next standing work', async t => {
  const browser = new ComputerBridge(true); await browser.connect(driver('old-member-task'));
  let binding: ComputerTaskBinding | undefined, oldTaskId: number | undefined, checked = false;
  const computer = {
    forTask: (...args: Parameters<ComputerBridge['forTask']>) => {
      const [owner, signIn, driverKey, current] = args;
      if (!current) return browser.forTask(...args);
      binding = current;
      return browser.forTask(owner, signIn, driverKey, { ...current, authorize: async (api, ctx) => {
        oldTaskId ??= api.taskId;
        return current.authorize(api, ctx);
      } });
    },
    release: (owner: string) => browser.release(owner), browserKey: () => browser.browserKey(), browserSession: () => browser.browserSession(), status: () => browser.status(),
  };
  const probe = defineExtension({ name: 'test_old_member_tool', tools: [defineTool({
    name: 'check_old_browser_task', description: 'Check an old browser task against this current original work.', parameters: Type.Object({}),
    execute: async (_args, api, ctx) => {
      assert(binding && oldTaskId !== undefined && oldTaskId !== api.taskId);
      await assert.rejects(binding.authorize({ ...api, taskId: oldTaskId }, ctx), /original assistant browser work|scope|driver/i);
      checked = true;
      return { output: [{ type: 'text', text: 'The old native tool cannot borrow this new standing work.' }] };
    },
  })] });
  let member!: { id: string; revision: number };
  const f = await scriptedFixture(transcript => {
    const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const message = String(transcript.messages[last]?.content), results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    if (system.includes('OLD_BROWSER_MEMBER_93')) {
      assert(results.every(result => !result.isError));
      if (message.includes('Check the previous native tool')) {
        if (!results.some(result => result.toolName === 'check_old_browser_task')) return call('check_old_browser_task');
        return fauxAssistantMessage('The second work rejected the previous tool identity.');
      }
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
      return fauxAssistantMessage('The first original browser work is finished.');
    }
    const reports = transcript.messages.filter(message => message.role === 'user' && String(message.content).startsWith('ASSISTANT_REPORT '));
    if (reports.length >= 2) return call('task_submit', { summary: 'Old tools cannot claim the next work in a reused member conversation.', artifacts: [] });
    if (!results.some(result => result.toolName === 'assistant_assign')) return call('assistant_assign', { assistant: member,
      instructions: reports.length ? 'Check the previous native tool against this next original work.' : 'Record the first original browser tool.' });
    return fauxAssistantMessage('Waiting for the current original work.');
  }, {}, () => [probe], { browserProfiles: new Map([['alpha', computer]]) });
  t.after(async () => { await f.close(); await browser.close(); });
  const role = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Standing browser', instructions: 'OLD_BROWSER_MEMBER_93', browserProfile: 'alpha',
    tools: ['computer_begin', snapshot, 'check_old_browser_task'] });
  member = { id: role.id, revision: 1 };
  const task = await f.runtime.create('Keep old native browser tools out of later work.', f.workspace, [], { browserProfile: 'alpha', collaborators: [member] });
  const done = await until(() => f.runtime.status(task.id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed', JSON.stringify(done.submission));
  assert.equal(checked, true);
  assert.equal(done.assistantWork.length, 2);
  assert.equal(done.assistantWork[0]?.conversationId, done.assistantWork[1]?.conversationId);
});
