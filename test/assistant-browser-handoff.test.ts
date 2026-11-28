import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai';
import { ComputerBridge } from '../src/computer.js';
import { LocalRuntime } from '../src/runtime.js';
import { ChatSession } from '../src/chat.js';
import { createClient } from '../src/client.js';
import { serve } from '../src/server.js';
import { recoveryTestTimeoutMs, scriptedFixture, startRecoveryWorker, until } from './helpers.js';

const snapshot = 'computer_0_agent_browser_snapshot';
const call = (name: string, args: Parameters<typeof fauxToolCall>[1] = {}) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const driver = { command: process.execPath,
  args: ['--import', 'tsx', fileURLToPath(new URL('./fixtures/computer-server.ts', import.meta.url)), '--browser', '--named'],
  env: { AGENT_BROWSER_SESSION: 'member-owner-handoff' }, tools: ['agent_browser_snapshot', 'agent_browser_click'], observationTools: ['agent_browser_snapshot'] };

for (const scenario of ['continue', 'restart', 'decline', 'stopped', 'paused', 'budget', 'reconnect'] as const) test(`owner ${scenario} keeps a member browser step on its original work and question`, async t => {
  let browser = new ComputerBridge(true); await browser.connect(driver);
  const profiles = new Map([['alpha', browser], ['beta', new ComputerBridge(true)]]);
  let member!: { id: string; revision: number }, seenAction: string | undefined;
  const f = await scriptedFixture(transcript => {
    const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
    const last = transcript.messages.findLastIndex(message => message.role === 'user');
    const message = String(transcript.messages[last]?.content);
    const results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
    if (system.includes('OWNER_BROWSER_MEMBER_84')) {
      assert(results.every(result => !result.isError));
      if (message.startsWith('ASSISTANT_BROWSER_STEP ')) {
        const original = JSON.parse(message.slice('ASSISTANT_BROWSER_STEP '.length));
        assert.equal(typeof original.questionId, 'string');
        seenAction = original.action;
        if (original.action === 'decline') return fauxAssistantMessage('The owner declined the original browser step.');
        if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
        if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
        return fauxAssistantMessage('The original member observed the browser after owner return.');
      }
      if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
      if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
      return call('computer_request_sign_in', { step: 'login' });
    }
    if (message.startsWith('ASSISTANT_REPORT ')) return call('task_submit', { summary: 'The original member browser step settled.', artifacts: [] });
    if (message.startsWith('ASSISTANT_QUESTION ') || results.some(result => result.toolName === 'assistant_assign')) return fauxAssistantMessage('Waiting for the owner browser controls.');
    return call('assistant_assign', { assistant: member, instructions: 'Ask for the original browser login step and wait for protected owner input.' });
  }, {}, () => [], { browserProfiles: profiles });
  let runtime = f.runtime;
  let host: Awaited<ReturnType<typeof serve>> | undefined, client: ReturnType<typeof createClient> | undefined;
  const events: { kind: string; text: string }[] = [];
  let terminal: ChatSession | undefined;
  t.after(async () => { await host?.close(); await runtime.close(); await browser.close(); await profiles.get('beta')!.close(); await f.close(); });
  if (scenario === 'continue') {
    await runtime.close();
    const listener = createServer();
    await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve));
    const port = (listener.address() as { port: number }).port;
    await new Promise<void>(resolve => listener.close(() => resolve()));
    const config = { ...f.settings, port };
    host = await serve(config, { models: f.models, browserProfiles: profiles }); runtime = host.runtime;
    client = createClient(config);
    terminal = new ChatSession(client, event => events.push(event), f.workspace);
  }
  const role = await runtime.assistants.create({ workspace: f.workspace, name: 'Owner browser member', instructions: 'OWNER_BROWSER_MEMBER_84',
    tools: ['computer_begin', snapshot, 'computer_request_sign_in'], browserProfile: 'alpha' });
  member = { id: role.id, revision: 1 };
  const task = await runtime.create('Complete the protected member browser step.', f.workspace, [], { browserProfile: 'alpha', collaborators: [member],
    ...(scenario === 'budget' ? { budget: { maxEstimatedCostUsd: 1, maxDurationMs: 5000 } } : {}) });
  const pending = await until(() => runtime.status(task.id), row => row.assistantWork.some(work => work.questions.length > 0));
  const work = pending.assistantWork[0]!, question = work.questions[0]!;
  const route = `/v1/tasks/${task.id}/assistant-work/${work.id}/questions/${question.id}/browser-sign-in`;
  if (client && terminal) {
    await terminal.attach(task.id);
    assert(events.some(event => event.text.includes('/sign-in-assistant ' + work.id + ' ' + question.id)));
    const base = 'http://127.0.0.1:' + runtime.config.port;
    assert.equal((await fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'takeover' }) })).status, 401);
    await assert.rejects(client.request(route, 'POST', { action: 'invalid' }), /protected.*action|browser.*action/i);
    await assert.rejects(client.request(route, 'POST', { action: 'takeover', answer: 'ordinary text must not enter protected input' }), /protected.*action|browser.*action/i);
    assert.equal(browser.status().mode, 'agent');
    let oldPosts = 0;
    const old = new ChatSession({ healthy: async () => false, request: async (path, method, data) => {
      if (method === 'POST') oldPosts++;
      return client!.request(path, method, data);
    } }, event => events.push(event), f.workspace);
    await old.attach(task.id);
    oldPosts = 0;
    await assert.rejects(old.handle(`/sign-in-assistant ${work.id} ${question.id}`), /后台版本/);
    assert.equal(oldPosts, 0);
  }
  await assert.rejects(runtime.assistantBrowserSignIn(task.id, work.id, question.id, 'continue'), /take over|takeover|user control/i);
  if (scenario !== 'decline') {
    if (terminal) await terminal.handle(`/sign-in-assistant ${work.id} ${question.id}`);
    else await runtime.assistantBrowserSignIn(task.id, work.id, question.id, 'takeover');
    await runtime.assistantBrowserSignIn(task.id, work.id, question.id, 'takeover');
    assert.equal(browser.status().mode, 'user');
    await assert.rejects(runtime.inputAssistantWork(task.id, { id: work.id, questionId: question.id, requestId: 'plain-owner-answer', text: 'Pretend the browser step finished.' }, 'answer'), /protected|browser/i);
  }
  if (scenario === 'restart') {
    await runtime.assistants.update(role.id, { revision: 1, browserProfile: 'beta' });
    await runtime.close(); await browser.close();
    browser = new ComputerBridge(true); await browser.connect(driver); profiles.set('alpha', browser);
    runtime = new LocalRuntime(f.settings, { models: f.models, browserProfiles: profiles });
    await runtime.recover();
    assert.equal(browser.status().mode, 'user');
    const restored = await runtime.assistantResult(task.id, work.id);
    assert.equal(restored.questions[0]?.id, question.id);
    assert.equal(restored.questions[0]?.answer, null);
  }
  if (scenario === 'stopped' || scenario === 'paused' || scenario === 'budget') {
    if (scenario === 'paused') await runtime.pause(task.id);
    else if (scenario === 'budget') await until(() => runtime.status(task.id), row => row.status === 'budget_limited');
    else {
      const original = await runtime.assistantResult(task.id, work.id);
      await runtime.stopAssignedAssistant(task.id, work.id, original.controlVersion, 'stop-original-sign-in');
    }
    await assert.rejects(runtime.assistantBrowserSignIn(task.id, work.id, question.id, 'continue'), /active|resume|budget/i);
    assert.equal(browser.status().mode, 'user');
    await runtime.computerControl('return', 'alpha');
    return;
  }
  if (scenario === 'reconnect') {
    await browser.close();
    await assert.rejects(runtime.assistantBrowserSignIn(task.id, work.id, question.id, 'continue'), /reconnect.*original/i);
    assert.equal((await runtime.assistantResult(task.id, work.id)).questions[0]?.answer, null);
    await browser.connect({ ...driver, env: { AGENT_BROWSER_SESSION: 'wrong-member-browser' } });
    await assert.rejects(runtime.assistantBrowserSignIn(task.id, work.id, question.id, 'continue'), /reconnect.*original/i);
    await browser.connect(driver);
  }
  const action = scenario === 'decline' ? 'decline' : 'continue';
  if (terminal) await terminal.handle(`/signed-in-assistant ${work.id} ${question.id}`);
  else await runtime.assistantBrowserSignIn(task.id, work.id, question.id, action);
  await runtime.assistantBrowserSignIn(task.id, work.id, question.id, action);
  const done = await until(() => runtime.status(task.id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed', JSON.stringify(done.submission));
  assert.equal(seenAction, action);
  assert.equal(done.assistantWork[0]?.id, work.id);
  assert.equal(done.assistantWork[0]?.questions[0]?.id, question.id);
  assert.equal(browser.status().mode, 'agent');
  assert.equal(browser.status().owner, null);
  await assert.rejects(runtime.assistantBrowserSignIn(task.id, work.id, question.id, action === 'decline' ? 'continue' : 'decline'), /different|answered|changed/i);
});

for (const stage of ['question-saved', 'hold-saved', 'answer-saved', 'answer-saved-offline']) test(`SIGKILL after member browser ${stage} restores the original work and one protected input`, { timeout: recoveryTestTimeoutMs }, async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'kada-member-browser-recovery-')));
  const fixture = new URL('./fixtures/member-browser-worker.ts', import.meta.url);
  let worker = startRecoveryWorker(fixture, 'create', directory, stage);
  try {
    const original = await worker.ready();
    assert.equal(await worker.stop(), 'SIGKILL');
    worker = startRecoveryWorker(fixture, 'recover', directory, stage);
    const result = await worker.complete();
    assert.deepEqual(result.ids, original.ids);
    assert.equal(result.deadline, original.deadline);
    assert.equal(result.effects, 'original-browser-effect\n');
    assert.equal(result.protectedInputs, 1);
    assert.equal(result.protectedGenerations, 1);
    assert.equal(result.reports, 1);
    assert.equal(result.mode, 'agent');
    assert.equal(result.oldBrowserKept, true);
    assert.equal(result.futureBrowser, 'beta');
    if (stage !== 'question-saved') assert.equal(result.controlEvents[0], 'takeover');
    if (stage === 'answer-saved-offline') assert.equal(result.offlineInputWaited, true);
  } finally { await worker.stop(); await rm(directory, { recursive: true, force: true, maxRetries: 5 }); }
});
