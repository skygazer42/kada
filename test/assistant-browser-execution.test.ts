import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';
import { configure, createRegistry, defineExtension, defineTask, Harness, LiveDoc, type ConversationId } from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { ComputerBridge } from '../src/computer.js';
import { LocalRuntime } from '../src/runtime.js';
import { scriptedFixture } from './helpers.js';

const snapshot = 'computer_0_agent_browser_snapshot';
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
