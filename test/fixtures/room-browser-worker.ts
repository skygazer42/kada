import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';
import { ComputerBridge } from '../../src/computer.js';
import { originalRoomBrowserRequest } from '../../src/assistant-rooms.js';
import { LocalRuntime } from '../../src/runtime.js';
import { until } from '../helpers.js';

const [phase, directory, stage] = process.argv.slice(2) as [string, string, string];
const workspace = join(directory, 'workspace'), statePath = join(directory, 'fixture.json');
if (phase === 'create') await mkdir(workspace);
let state: { id: string; roleId: string; receiver: string; turnId: string; questionId?: string; target?: number; deadline?: number } = phase === 'recover'
  ? JSON.parse(await readFile(statePath, 'utf8')) : { id: randomUUID(), roleId: '', receiver: '', turnId: 'original-browser-room-turn' };
const snapshot = 'computer_0_agent_browser_snapshot', click = 'computer_1_agent_browser_click';
const call = (name: string, args: Parameters<typeof fauxToolCall>[1] = {}) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const queued = Promise.withResolvers<void>();
let protectedGenerations = 0;
const models = createModels(), provider = fauxProvider({ provider: 'room-browser-recovery', models: [{ id: 'scripted' }] });
provider.setResponses(Array.from({ length: 60 }, () => async transcript => {
  const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
  const last = transcript.messages.findLastIndex(message => message.role === 'user');
  const input = JSON.parse(String(transcript.messages[last]?.content)), results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
  assert(results.every(result => !result.isError), JSON.stringify(results));
  if (system.includes('ORIGINAL_ROOM_BROWSER_471')) {
    assert(!system.includes('CHANGED_ROOM_BROWSER_728'));
    if (phase === 'create') await queued.promise;
    if (input.type === 'browser_step' && results.length === 0) protectedGenerations++;
    if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
    if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
    if (input.type === 'browser_step') {
      assert.equal(input.action, 'continue');
      if (!results.some(result => result.toolName === click)) return call(click);
      return call('room_handoff', { member_id: state.receiver, message: 'Review the original returned browser step.' });
    }
    return call('computer_request_sign_in', { step: 'verification' });
  }
  assert(!JSON.stringify(transcript.messages).includes('Complete the verification in the current browser.'));
  return fauxAssistantMessage(input.message === 'queued message' ? 'Original queued reply.' : 'Original room review completed.');
}));
models.setProvider(provider.provider);
const alpha = new ComputerBridge(true), beta = new ComputerBridge(true);
const driver = { command: process.execPath, args: ['--import', 'tsx', fileURLToPath(new URL('./computer-server.ts', import.meta.url)), '--browser', '--named', '--effect-file', join(directory, 'effects.txt')],
  env: { AGENT_BROWSER_SESSION: 'room-recovery-alpha' }, tools: ['agent_browser_snapshot', 'agent_browser_click'], observationTools: ['agent_browser_snapshot'] };
await alpha.connect(driver);
const controlEvents: string[] = [];
if (phase === 'recover') {
  const takeover = alpha.takeover.bind(alpha), giveBack = alpha.returnControl.bind(alpha);
  alpha.takeover = async () => { controlEvents.push('takeover'); return takeover(); };
  alpha.returnControl = async () => { controlEvents.push('return'); return giveBack(); };
}
const config = { dataDir: directory, port: 4317, model: { provider: provider.provider.id, modelId: 'scripted' }, maxSubagents: 1, maxDurationMs: 600_000, review: false, discovery: false, web: false };
const runtime = new LocalRuntime(config, { models, browserProfiles: new Map([['alpha', alpha], ['beta', beta]]) });
const ready = async (questionId = state.questionId!) => {
  const active = runtime['active'].get(state.id)!;
  const original = await originalRoomBrowserRequest(active.root, state.turnId, questionId, context);
  state = { ...state, questionId, target: original.question.target, deadline: original.deadlineAt };
  await writeFile(statePath, JSON.stringify(state));
  console.log(JSON.stringify({ type: 'ready', ids: [state.id, state.turnId, state.target, questionId], deadline: state.deadline }));
  await setTimeout(60_000);
};
try {
  if (phase === 'create') {
    const role = await runtime.assistants.create({ workspace, name: 'Original room browser', instructions: 'ORIGINAL_ROOM_BROWSER_471', browserProfile: 'alpha',
      tools: ['computer_begin', snapshot, click, 'computer_request_sign_in', 'room_handoff'] });
    const receiver = await runtime.assistants.create({ workspace, name: 'Review', instructions: 'ORIGINAL_ROOM_REVIEW_389', tools: [] });
    state.roleId = role.id; state.receiver = receiver.id;
    await writeFile(statePath, JSON.stringify(state));
    if (stage === 'question-saved') {
      const forTask = alpha.forTask.bind(alpha);
      alpha.forTask = (owner, allowSignIn, driverKey, binding) => forTask(owner, allowSignIn, driverKey, binding ? { ...binding,
        saveSignIn: async (...args) => {
          const result = await binding.saveSignIn(...args);
          const text = result.output?.find(part => part.type === 'text'); assert(text?.type === 'text');
          await ready(JSON.parse(text.text).questionId);
          return result;
        },
      } : undefined);
    }
    await runtime.createRoom({ id: state.id, workspace, title: 'Original browser room', members: [role, receiver].map(({ id, revision }) => ({ id, revision })) });
    await runtime.sendRoomMessage(state.id, { memberId: role.id, message: 'Verify the original browser then hand off.', requestId: state.turnId });
    await runtime.sendRoomMessage(state.id, { memberId: receiver.id, message: 'queued message', requestId: 'original-queued-turn' });
    queued.resolve();
    if (stage === 'question-saved') await setTimeout(60_000);
    else {
      const question = (await until(() => runtime.roomBrowserQuestions(state.id), rows => rows.length === 1))[0]!;
      state.questionId = question.questionId;
      if (stage === 'hold-saved') {
        const save = runtime['saveBrowserHold'].bind(runtime);
        runtime['saveBrowserHold'] = async (...args) => { await save(...args); await ready(); };
      }
      await runtime.roomBrowserSignIn(state.id, state.turnId, state.questionId, 'takeover');
      if (stage === 'answer-saved' || stage === 'answer-saved-offline') {
        runtime['beforeRoomBrowserInput'] = async () => { await ready(); return true; };
        await runtime.roomBrowserSignIn(state.id, state.turnId, state.questionId, 'continue');
        await setTimeout(60_000);
      }
    }
    throw new Error('The room-browser fixture was not killed at its expected checkpoint.');
  }
  await runtime.assistants.update(state.roleId, { revision: 1, browserProfile: 'beta', instructions: 'CHANGED_ROOM_BROWSER_728' });
  let offlineInputWaited = false;
  if (stage === 'answer-saved-offline') {
    const resumeInput = runtime['beforeRoomBrowserInput'].bind(runtime);
    let disconnected = false;
    runtime['beforeRoomBrowserInput'] = async (...args) => {
      if (!disconnected) {
        disconnected = true; await alpha.close();
        assert.equal(await resumeInput(...args), false);
        offlineInputWaited = true; return false;
      }
      return resumeInput(...args);
    };
  }
  await runtime.recover();
  const active = runtime['active'].get(state.id)!;
  const original = await originalRoomBrowserRequest(active.root, state.turnId, state.questionId!, context);
  if (stage === 'answer-saved' || stage === 'answer-saved-offline') {
    assert.equal(controlEvents[0], 'takeover'); assert(original.question.answer);
  } else assert.equal(alpha.status().mode, stage === 'question-saved' ? 'agent' : 'user');
  if (stage === 'answer-saved-offline') {
    await until(async () => offlineInputWaited, Boolean);
    assert.equal(protectedGenerations, 0); assert.equal(alpha.status().mode, 'user');
    await alpha.connect(driver);
  }
  if (stage === 'question-saved') await runtime.roomBrowserSignIn(state.id, state.turnId, state.questionId!, 'takeover');
  await runtime.roomBrowserSignIn(state.id, state.turnId, state.questionId!, 'continue');
  const done = await until(() => runtime.roomDetails(state.id), view => view.active === null && view.messages.at(-1)?.text === 'Original queued reply.');
  assert.doesNotMatch(JSON.stringify(done), /room-recovery-alpha|Complete the verification in the current browser/);
  const saved = await originalRoomBrowserRequest(active.root, state.turnId, state.questionId!, context);
  const submissions = await active.storage.scanSubmissions({ conversationId: state.target! }, 100, undefined, context);
  console.log(JSON.stringify({ type: 'completed', ids: [state.id, saved.question.turnId, saved.question.target, saved.question.id], deadline: saved.deadlineAt,
    effects: await readFile(join(directory, 'effects.txt'), 'utf8'), continuations: submissions.items.filter(input => input.requestId?.startsWith('room:' + state.turnId + ':browser:')).length,
    protectedGenerations, handoffs: done.messages.filter(message => message.role === 'handoff').length,
    replies: done.messages.filter(message => message.role === 'assistant').map(message => message.text), futureBrowser: (await runtime.assistants.get(state.roleId)).browserProfile,
    oldBrowserKept: (await runtime.metadata(state.id)).room?.[0]?.browser?.profile === 'alpha', mode: alpha.status().mode, controlEvents, offlineInputWaited }));
} finally { queued.resolve(); await runtime.close(); await alpha.close(); await beta.close(); }
