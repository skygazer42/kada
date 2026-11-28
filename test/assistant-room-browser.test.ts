import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { UsageDoc } from '@earendil-works/pi-durable';
import { ComputerBridge } from '../src/computer.js';
import { LocalRuntime } from '../src/runtime.js';
import { createClient } from '../src/client.js';
import { serve } from '../src/server.js';
import { hasTool, recoveryTestTimeoutMs, scriptedFixture, startRecoveryWorker, until } from './helpers.js';
import { originalRoomBrowserRequest } from '../src/assistant-rooms.js';
import { VERSION } from '../src/version.js';

const snapshot = 'computer_0_agent_browser_snapshot';
const call = (name: string, args: Parameters<typeof fauxToolCall>[1] = {}) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const driver = (session: string) => ({ command: process.execPath,
  args: ['--import', 'tsx', fileURLToPath(new URL('./fixtures/computer-server.ts', import.meta.url)), '--browser', '--named'],
  env: { AGENT_BROWSER_SESSION: session }, tools: ['agent_browser_snapshot', 'agent_browser_click'], observationTools: ['agent_browser_snapshot'] });

test('room CLI rejects a same-version daemon without protected room browser capability before sending a control request', async t => {
  const f = await scriptedFixture(() => assert.fail('Checking daemon capabilities must not start a model.'));
  let posts = 0;
  const old = createHttpServer((request, response) => {
    if (request.method === 'POST') posts++;
    response.setHeader('Content-Type', 'application/json');
    response.end(request.url === '/health' ? JSON.stringify({ status: 'ok', version: VERSION, capabilities: ['ordinary-chat', 'assistant-rooms', 'member-browser'] }) : '[]');
  });
  await new Promise<void>(resolve => old.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>((resolve, reject) => old.close(error => error ? reject(error) : resolve())); await f.close(); });
  const configPath = join(f.directory, 'old-room-browser-daemon.json');
  await writeFile(join(f.settings.dataDir, 'token'), 'fixture-token');
  await writeFile(configPath, JSON.stringify({ ...f.settings, port: (old.address() as { port: number }).port }));
  await assert.rejects(promisify(execFile)(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('../src/cli.ts', import.meta.url)),
    'rooms', 'sign-in', '00000000-0000-4000-8000-000000000000', 'original-turn', '1', '--config', configPath]), /群组浏览器接管.*后台版本/);
  assert.equal(posts, 0);
});

test('owner room speakers use their own browser while a paired reply cannot reuse their browser authority', async t => {
  const alpha = new ComputerBridge(true), beta = new ComputerBridge(true);
  await alpha.connect(driver('room-alpha')); await beta.connect(driver('room-beta'));
  let receiver = '', denied = false;
  const observed: string[] = [];
  const f = await scriptedFixture(transcript => {
    const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
    const profile = system.includes('ROOM_BROWSER_ALPHA_14') ? 'alpha' : 'beta';
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const input = JSON.parse(String(transcript.messages[last]?.content));
    const results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    if (input.message === 'paired reply') {
      assert.equal(hasTool(transcript, 'computer_begin'), false);
      assert.equal(hasTool(transcript, snapshot), false);
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      assert.equal(results[0]?.isError, true);
      denied = true;
      return fauxAssistantMessage('Paired room reply stayed within chat permission.');
    }
    assert(hasTool(transcript, 'computer_begin'));
    assert(hasTool(transcript, snapshot));
    assert(results.every(result => !result.isError));
    if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
    const screen = results.find(result => result.toolName === snapshot);
    if (!screen) return call(snapshot);
    assert.match(JSON.stringify(screen), new RegExp('fixture session room-' + profile));
    observed.push(profile);
    return profile === 'alpha' ? call('room_handoff', { member_id: receiver, message: 'Observe your own original browser.' })
      : fauxAssistantMessage('Both speakers observed their own original browsers.');
  }, {}, () => [], { browserProfiles: new Map([['alpha', alpha], ['beta', beta]]) });
  t.after(async () => { await f.close(); await alpha.close(); await beta.close(); });
  const a = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Alpha', instructions: 'ROOM_BROWSER_ALPHA_14',
    tools: ['computer_begin', snapshot, 'room_handoff'], browserProfile: 'alpha' });
  const b = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Beta', instructions: 'ROOM_BROWSER_BETA_29',
    tools: ['computer_begin', snapshot], browserProfile: 'beta' });
  receiver = b.id;
  const room = await f.runtime.createRoom({ workspace: f.workspace, title: 'Original room browser routing', members: [a, b].map(({ id, revision }) => ({ id, revision })) });
  await f.runtime.sendRoomMessage(room.id, { memberId: a.id, message: 'Observe both original browsers.', requestId: 'owner-browser-turn' });
  const owner = await until(() => f.runtime.roomDetails(room.id), view => view.active === null);
  assert.deepEqual(observed, ['alpha', 'beta']);
  assert.equal(owner.messages.at(-1)?.text, 'Both speakers observed their own original browsers.');
  assert.equal(alpha.status().owner, null);
  assert.equal(beta.status().owner, null);
  await f.runtime.sendRoomMessage(room.id, { memberId: a.id, message: 'paired reply', requestId: 'paired-browser-turn' }, 'paired');
  const paired = await until(() => f.runtime.roomDetails(room.id), view => view.active === null);
  assert.equal(denied, true);
  assert.equal(paired.messages.at(-1)?.text, 'Paired room reply stayed within chat permission.');
  assert.deepEqual(observed, ['alpha', 'beta']);
});

async function waitingBrowserRoom(t: test.TestContext, twoSteps = false, durationMs = 30_000) {
  const browser = new ComputerBridge(true); await browser.connect(driver('room-boundary'));
  const actions: string[] = [];
  const f = await scriptedFixture(transcript => {
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const input = JSON.parse(String(transcript.messages[last]?.content)), results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    assert(results.every(result => !result.isError));
    if (input.type === 'browser_step') {
      if (results.length === 0) actions.push(input.action);
      if (!twoSteps || actions.length > 1 || input.action === 'decline') return fauxAssistantMessage('The original private browser step settled.');
    }
    if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
    if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
    return call('computer_request_sign_in', { step: actions.length ? 'verification' : 'login' });
  }, { maxDurationMs: durationMs, maxTotalTokens: 100_000 }, () => [], { browserProfiles: new Map([['alpha', browser]]) });
  t.after(async () => { await f.close(); await browser.close(); });
  const a = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Browser', instructions: 'Complete the original bounded browser step.',
    tools: ['computer_begin', snapshot, 'computer_request_sign_in'], browserProfile: 'alpha' });
  const b = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Companion', instructions: 'Read the room.', tools: [] });
  const room = await f.runtime.createRoom({ workspace: f.workspace, title: 'Bounded browser room', members: [a, b].map(({ id, revision }) => ({ id, revision })) });
  await f.runtime.sendRoomMessage(room.id, { memberId: a.id, message: 'Use the original browser step.', requestId: 'bounded-browser-turn' });
  const question = (await until(() => f.runtime.roomBrowserQuestions(room.id), rows => rows.length === 1))[0]!;
  return { ...f, browser, room, a, b, question, actions };
}

for (const scenario of ['decline', 'cancel', 'removed', 'timeout', 'budget', 'reconnect'] as const) test(`room browser ${scenario} keeps the original control and question boundary`, async t => {
  const f = await waitingBrowserRoom(t, false, scenario === 'timeout' ? 4000 : 30_000);
  const control = (action: 'takeover' | 'continue' | 'decline') => f.runtime.roomBrowserSignIn(f.room.id, f.question.turnId, f.question.questionId, action);
  if (scenario !== 'decline') { await control('takeover'); assert.equal(f.browser.status().mode, 'user'); }
  if (scenario === 'cancel' || scenario === 'removed' || scenario === 'timeout' || scenario === 'budget') {
    if (scenario === 'cancel') await f.runtime.cancel(f.room.id);
    else if (scenario === 'removed') {
      const other = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Replacement', instructions: 'Reply in the room.', tools: [] });
      await f.runtime.updateRoom(f.room.id, { revision: 1, members: [f.b, other].map(({ id, revision }) => ({ id, revision })) });
    } else if (scenario === 'budget') {
      const active = f.runtime['active'].get(f.room.id)!;
      const original = await originalRoomBrowserRequest(active.root, f.question.turnId, f.question.questionId, context);
      await active.harness.commit(async tx => {
        (await tx.doc(UsageDoc, original.question.target)).tools['synthetic-bounded-work'] = { ...fauxAssistantMessage('').usage, totalTokens: 1_000_000 };
      }, context);
    }
    await until(() => f.runtime.roomDetails(f.room.id), view => view.active === null);
    await assert.rejects(control('continue'), /active|budget/i);
    assert.equal(f.browser.status().mode, 'user');
    assert.deepEqual(f.actions, []);
    const view = await f.runtime.roomDetails(f.room.id);
    assert.equal(view.messages.filter(message => message.role === 'assistant').length, 0);
    await f.runtime.computerControl('return', 'alpha');
    return;
  }
  if (scenario === 'reconnect') {
    await f.browser.connect(driver('wrong-room-browser'));
    await assert.rejects(control('continue'), /reconnect.*original/i);
    assert.deepEqual(f.actions, []);
    await f.browser.connect(driver('room-boundary'));
  }
  const action = scenario === 'decline' ? 'decline' : 'continue';
  await control(action); await control(action);
  const done = await until(() => f.runtime.roomDetails(f.room.id), view => view.active === null);
  assert.equal(done.messages.at(-1)?.text, 'The original private browser step settled.');
  assert.deepEqual(f.actions, [action]);
  await assert.rejects(control(action === 'continue' ? 'decline' : 'continue'), /different.*answer/i);
  assert.equal(f.browser.status().mode, 'agent');
  assert.equal(f.browser.status().owner, null);
});

for (const stage of ['question-saved', 'hold-saved', 'answer-saved', 'answer-saved-offline']) test(`SIGKILL after room browser ${stage} preserves private stage, queue and one browser effect`, { timeout: recoveryTestTimeoutMs }, async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'kada-room-browser-recovery-')));
  const fixture = new URL('./fixtures/room-browser-worker.ts', import.meta.url);
  let worker = startRecoveryWorker(fixture, 'create', directory, stage);
  try {
    const original = await worker.ready();
    assert.equal(await worker.stop(), 'SIGKILL');
    worker = startRecoveryWorker(fixture, 'recover', directory, stage);
    const result = await worker.complete();
    assert.deepEqual(result.ids, original.ids);
    assert.equal(result.deadline, original.deadline);
    assert.equal(result.effects, 'original-browser-click\n');
    assert.equal(result.continuations, 1);
    assert.equal(result.protectedGenerations, 1);
    assert.equal(result.handoffs, 1);
    assert.deepEqual(result.replies, ['Original room review completed.', 'Original queued reply.']);
    assert.equal(result.futureBrowser, 'beta');
    assert.equal(result.oldBrowserKept, true);
    assert.equal(result.mode, 'agent');
    if (stage !== 'question-saved') assert.equal(result.controlEvents[0], 'takeover');
    if (stage === 'answer-saved-offline') assert.equal(result.offlineInputWaited, true);
  } finally { await worker.stop(); await rm(directory, { recursive: true, force: true, maxRetries: 5 }); }
});

test('two sequential room browser questions keep separate receipts and an old answer cannot return a newer hold', async t => {
  const f = await waitingBrowserRoom(t, true);
  const control = (questionId: string, action: 'takeover' | 'continue' | 'decline') => f.runtime.roomBrowserSignIn(f.room.id, f.question.turnId, questionId, action);
  await control(f.question.questionId, 'takeover'); await control(f.question.questionId, 'continue');
  const next = (await until(() => f.runtime.roomBrowserQuestions(f.room.id), rows => rows.length === 1 && rows[0]?.questionId !== f.question.questionId))[0]!;
  assert.equal(next.browserSignIn, 'verification');
  await control(next.questionId, 'takeover');
  await control(f.question.questionId, 'continue');
  assert.equal(f.browser.status().mode, 'user');
  assert.equal((await f.runtime.roomBrowserQuestions(f.room.id))[0]?.questionId, next.questionId);
  await control(next.questionId, 'decline');
  const done = await until(() => f.runtime.roomDetails(f.room.id), view => view.active === null);
  assert.deepEqual(f.actions, ['continue', 'decline']);
  assert.equal(done.messages.filter(message => message.role === 'assistant').length, 1);
  assert.equal(f.browser.status().mode, 'agent');
});

for (const legacy of [false, true]) test(`re-adding an original room role selects its newly granted executor, legacy seat=${legacy}`, async t => {
  const browser = new ComputerBridge(true); await browser.connect(driver('old-room-executor'));
  const profiles = new Map([['alpha', browser]]);
  let newObserved = false;
  const f = await scriptedFixture(transcript => {
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const input = JSON.parse(String(transcript.messages[last]?.content)), results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    if (input.message === 'before removal' && legacy) {
      assert.equal(hasTool(transcript, 'computer_begin'), false);
      return fauxAssistantMessage('Legacy room seat remained chat only.');
    }
    assert(hasTool(transcript, 'computer_begin'));
    assert(results.every(result => !result.isError), JSON.stringify(results));
    if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
    const screen = results.find(result => result.toolName === snapshot);
    if (!screen) return call(snapshot);
    assert.match(JSON.stringify(screen), new RegExp('fixture session ' + (input.message === 'before removal' ? 'old-room-executor' : 'new-room-executor')));
    if (input.message !== 'before removal') newObserved = true;
    return fauxAssistantMessage('The selected original room executor was observed.');
  }, {}, () => [], { browserProfiles: profiles });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await browser.close(); await f.close(); });
  const a = await runtime.assistants.create({ workspace: f.workspace, name: 'Original browser', instructions: 'Read the original browser.', tools: ['computer_begin', snapshot], browserProfile: 'alpha' });
  const b = await runtime.assistants.create({ workspace: f.workspace, name: 'Companion', instructions: 'Read the room.', tools: [] });
  const c = await runtime.assistants.create({ workspace: f.workspace, name: 'Replacement', instructions: 'Read the room.', tools: [] });
  const ref = ({ id, revision }: { id: string; revision: number }) => ({ id, revision });
  const room = await runtime.createRoom({ workspace: f.workspace, title: 'Regranted browser room', members: [a, b].map(ref) });
  if (legacy) {
    const old = await runtime.metadata(room.id); delete old.room![0]!.browser;
    await runtime.close();
    await writeFile(join(f.settings.dataDir, 'tasks', room.id, 'task.json'), JSON.stringify(old));
    runtime = new LocalRuntime(f.settings, { models: f.models, browserProfiles: profiles }); await runtime.recover();
  }
  await runtime.sendRoomMessage(room.id, { memberId: a.id, message: 'before removal', requestId: 'old-seat' });
  await until(() => runtime.roomDetails(room.id), view => view.active === null);
  const oldConversations = await runtime['active'].get(room.id)!.storage.scanConversations({}, 100, undefined, context);
  const oldTarget = oldConversations.items.find(row => row.owner)?.id; assert(oldTarget);
  await runtime.updateRoom(room.id, { revision: 1, members: [b, c].map(ref) });
  await browser.connect(driver('new-room-executor'));
  await runtime.updateRoom(room.id, { revision: 2, members: [a, b].map(ref) });
  assert.equal((await runtime.metadata(room.id)).room?.[0]?.browser?.session, 'new-room-executor');
  await runtime.sendRoomMessage(room.id, { memberId: a.id, message: 'after re-add', requestId: 'new-grant' });
  const done = await until(() => runtime.roomDetails(room.id), view => view.active === null);
  assert.equal(newObserved, true, JSON.stringify(done.messages));
  const current = await runtime['active'].get(room.id)!.storage.scanConversations({}, 100, undefined, context);
  assert.equal(current.items.filter(row => row.owner).length, 1);
  assert.equal(current.items.find(row => row.owner)?.id, oldTarget);
});

test('a private room browser question survives restart without settling its turn or exposing it to public history', async t => {
  let browser = new ComputerBridge(true); await browser.connect(driver('room-private-alpha'));
  const profiles = new Map([['alpha', browser], ['beta', new ComputerBridge(true)]]);
  let receiver = '', queuedRan = false;
  const f = await scriptedFixture(transcript => {
    const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const input = JSON.parse(String(transcript.messages[last]?.content)), results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    if (system.includes('ROOM_PRIVATE_BROWSER_46')) {
      assert(results.every(result => !result.isError));
      if (input.type === 'browser_step') {
        assert.equal(input.action, 'continue');
        if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
        if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
        return call('room_handoff', { member_id: receiver, message: 'Review after the original owner returned the browser.' });
      }
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
      return call('computer_request_sign_in', { step: 'verification' });
    }
    if (input.message === 'queued message') {
      queuedRan = true;
      return fauxAssistantMessage('Queued message ran after the original browser turn.');
    }
    return fauxAssistantMessage('Review followed the original browser return.');
  }, {}, () => [], { browserProfiles: profiles });
  await f.runtime.close();
  const listener = createServer();
  await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = (listener.address() as { port: number }).port;
  await new Promise<void>(resolve => listener.close(() => resolve()));
  const config = { ...f.settings, port }, configPath = join(f.directory, 'room-browser-config.json');
  await writeFile(configPath, JSON.stringify(config));
  let host = await serve(config, { models: f.models, browserProfiles: profiles }), runtime = host.runtime;
  const client = createClient(config), cli = async (...args: string[]) => JSON.parse((await promisify(execFile)(process.execPath,
    ['--import', 'tsx', fileURLToPath(new URL('../src/cli.ts', import.meta.url)), ...args, '--config', configPath], { timeout: 20_000 })).stdout);
  t.after(async () => { await host.close(); await browser.close(); await profiles.get('beta')!.close(); await f.close(); });
  const a = await runtime.assistants.create({ workspace: f.workspace, name: 'Private browser', instructions: 'ROOM_PRIVATE_BROWSER_46',
    tools: ['computer_begin', snapshot, 'computer_request_sign_in', 'room_handoff'], browserProfile: 'alpha' });
  const b = await runtime.assistants.create({ workspace: f.workspace, name: 'Reviewer', instructions: 'ROOM_PUBLIC_REVIEWER_53', tools: [] });
  receiver = b.id;
  const room = await runtime.createRoom({ workspace: f.workspace, title: 'Private browser room', members: [a, b].map(({ id, revision }) => ({ id, revision })) });
  await runtime.sendRoomMessage(room.id, { memberId: a.id, message: 'Verify in the selected browser before handing off.', requestId: 'original-private-turn' });
  const requests = await until(() => runtime.roomBrowserQuestions(room.id), rows => rows.length === 1);
  const question = requests[0]!;
  assert.equal(question.turnId, 'original-private-turn');
  assert.equal(question.memberId, a.id);
  assert.equal(question.browserSignIn, 'verification');
  assert.equal((await cli('rooms', 'browser-requests', room.id))[0]?.questionId, question.questionId);
  const controls = `/v1/assistant-rooms/${room.id}/turns/${question.turnId}/questions/${question.questionId}/browser-sign-in`;
  assert.equal((await fetch(`http://127.0.0.1:${port}` + controls, { method: 'POST' })).status, 401);
  await assert.rejects(client.request(controls, 'POST', { action: 'takeover', answer: 'Ordinary text cannot be protected input.' }), /protected|action/i);
  const device = await client.request<{ token: string }>('/v1/remote/devices', 'POST', { accountId: 'room-owner', deviceId: 'room-phone' });
  await client.request(`/v1/assistant-rooms/${room.id}/share`, 'POST', { accountId: 'room-owner', deviceId: 'room-phone' });
  const remote = (path: string, input?: unknown) => fetch(`http://127.0.0.1:${port}/remote/api` + path, {
    method: input === undefined ? 'GET' : 'POST', headers: { Authorization: 'Bearer ' + device.token, 'Content-Type': 'application/json' },
    ...(input === undefined ? {} : { body: JSON.stringify(input) }),
  });
  const shared = await (await remote('/shared-rooms/' + room.id)).json();
  assert.doesNotMatch(JSON.stringify(shared), /room-private-alpha|browserDriver|browserSignIn|Complete the verification/);
  assert.equal((await remote('/shared-rooms/' + room.id + '/browser-requests')).status, 404);
  assert.equal((await remote('/shared-rooms/' + room.id + `/turns/${question.turnId}/questions/${question.questionId}/browser-sign-in`, { action: 'takeover' })).status, 404);
  await runtime.sendRoomMessage(room.id, { memberId: b.id, message: 'queued message', requestId: 'queued-after-browser' });
  const waiting = await runtime.roomDetails(room.id);
  assert.equal(waiting.active?.requestId, 'original-private-turn');
  assert.equal(queuedRan, false);
  assert(waiting.messages.every(message => message.role === 'user'));
  assert.doesNotMatch(JSON.stringify(waiting), /room-private-alpha|browserDriver|browserSignIn|Complete the verification/);
  await assert.rejects(runtime.roomBrowserSignIn(room.id, question.turnId, question.questionId, 'continue'), /take over|takeover|user control/i);
  await cli('rooms', 'sign-in', room.id, question.turnId, question.questionId);
  assert.equal(browser.status().mode, 'user');
  await runtime.assistants.update(a.id, { revision: 1, browserProfile: 'beta' });
  await host.close(); await browser.close();
  browser = new ComputerBridge(true); await browser.connect(driver('room-private-alpha')); profiles.set('alpha', browser);
  host = await serve(config, { models: f.models, browserProfiles: profiles }); runtime = host.runtime;
  assert.equal(browser.status().mode, 'user');
  const restored = await runtime.roomBrowserQuestions(room.id);
  assert.equal(restored[0]?.questionId, question.questionId);
  await cli('rooms', 'signed-in', room.id, question.turnId, question.questionId);
  await runtime.roomBrowserSignIn(room.id, question.turnId, question.questionId, 'continue');
  const done = await until(() => runtime.roomDetails(room.id), view => view.active === null && view.messages.at(-1)?.text === 'Queued message ran after the original browser turn.');
  assert.equal(queuedRan, true);
  assert(done.messages.some(message => message.role === 'assistant' && message.memberId === b.id && message.text === 'Review followed the original browser return.'));
  assert.equal(done.messages.filter(message => message.role === 'handoff').length, 1);
  assert.equal(browser.status().mode, 'agent');
  assert.equal(browser.status().owner, null);
});
