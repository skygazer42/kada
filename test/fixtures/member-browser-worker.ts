import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall, Type } from '@earendil-works/pi-ai';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import { ComputerBridge } from '../../src/computer.js';
import { AssistantPeers } from '../../src/assistant-peer-state.js';
import { LocalRuntime } from '../../src/runtime.js';
import { until } from '../helpers.js';

const [phase, directory, stage] = process.argv.slice(2) as [string, string, string];
const workspace = join(directory, 'workspace'), statePath = join(directory, 'fixture.json');
if (phase === 'create') await mkdir(workspace);
let state: { id: string; roleId: string; workId?: string; questionId?: string; conversationId?: number; deadline?: number } = phase === 'recover'
  ? JSON.parse(await readFile(statePath, 'utf8')) : { id: randomUUID(), roleId: '' };
const snapshot = 'computer_0_agent_browser_snapshot';
const call = (name: string, args: Parameters<typeof fauxToolCall>[1] = {}) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const models = createModels(), provider = fauxProvider({ provider: 'member-browser-recovery', models: [{ id: 'scripted' }] });
let protectedGenerations = 0;
provider.setResponses(Array.from({ length: 60 }, () => transcript => {
  const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
  const last = transcript.messages.findLastIndex(message => message.role === 'user');
  const message = String(transcript.messages[last]?.content), results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
  assert(results.every(result => !result.isError), JSON.stringify(results));
  if (system.includes('ORIGINAL_BROWSER_MEMBER_683')) {
    assert(!system.includes('CHANGED_BROWSER_MEMBER_261'));
    if (message.startsWith('ASSISTANT_BROWSER_STEP ') && results.length === 0) protectedGenerations++;
    if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
    if (!results.some(result => result.toolName === snapshot)) return call(snapshot);
    if (message.startsWith('ASSISTANT_BROWSER_STEP ')) {
      assert.equal(JSON.parse(message.slice('ASSISTANT_BROWSER_STEP '.length)).action, 'continue');
      if (!results.some(result => result.toolName === 'browser_effect')) return call('browser_effect');
      return fauxAssistantMessage('The original browser member finished after protected return.');
    }
    return call('computer_request_sign_in', { step: 'login' });
  }
  if (message.startsWith('ASSISTANT_REPORT ')) return call('task_submit', { summary: 'Original browser work recovered once.', artifacts: [] });
  if (message.startsWith('ASSISTANT_QUESTION ') || results.some(result => result.toolName === 'assistant_assign')) return fauxAssistantMessage('Waiting for the original owner browser controls.');
  return call('assistant_assign', { assistant: { id: state.roleId, revision: 1 }, instructions: 'Use the fixed original browser and original owner question.' });
}));
models.setProvider(provider.provider);
const alpha = new ComputerBridge(true), beta = new ComputerBridge(true);
await alpha.connect({ command: process.execPath, args: ['--import', 'tsx', fileURLToPath(new URL('./computer-server.ts', import.meta.url)), '--browser', '--named'],
  env: { AGENT_BROWSER_SESSION: 'member-recovery-alpha' }, tools: ['agent_browser_snapshot', 'agent_browser_click'], observationTools: ['agent_browser_snapshot'] });
const controlEvents: string[] = [];
if (phase === 'recover') {
  const takeover = alpha.takeover.bind(alpha), giveBack = alpha.returnControl.bind(alpha);
  alpha.takeover = async () => { controlEvents.push('takeover'); return takeover(); };
  alpha.returnControl = async () => { controlEvents.push('return'); return giveBack(); };
}
const effect = defineExtension({ name: 'member_browser_effect', tools: [defineTool({ name: 'browser_effect', description: 'Write one original effect after protected return.', parameters: Type.Object({}),
  execute: async () => { await appendFile(join(directory, 'effects.txt'), 'original-browser-effect\n'); return { output: [{ type: 'text', text: 'Original effect saved.' }] }; },
})] });
const config = { dataDir: directory, port: 4317, model: { provider: provider.provider.id, modelId: 'scripted' }, maxSubagents: 1, maxDurationMs: 600_000, review: false, discovery: false, web: false };
const runtime = new LocalRuntime(config, { models, browserProfiles: new Map([['alpha', alpha], ['beta', beta]]), extensions: [effect] });
const ready = async () => {
  const active = runtime['active'].get(state.id)!;
  const peers = (await active.harness.snapshot(AssistantPeers, context))!, work = Object.values(peers.work)[0]!, question = Object.values(work.questions ?? {})[0]!;
  state = { ...state, workId: work.id, questionId: question.id, conversationId: work.target, deadline: (await runtime.metadata(state.id)).deadlineAt };
  await writeFile(statePath, JSON.stringify(state));
  console.log(JSON.stringify({ type: 'ready', ids: [state.id, work.id, work.target, question.id], deadline: state.deadline }));
  await setTimeout(60_000);
};
try {
  if (phase === 'create') {
    const role = await runtime.assistants.create({ workspace, name: 'Original browser member', instructions: 'ORIGINAL_BROWSER_MEMBER_683', browserProfile: 'alpha',
      tools: ['computer_begin', snapshot, 'computer_request_sign_in', 'browser_effect'] });
    state.roleId = role.id;
    await writeFile(statePath, JSON.stringify(state));
    if (stage === 'question-saved') {
      const forTask = alpha.forTask.bind(alpha);
      alpha.forTask = (owner, allowSignIn, driver, binding) => forTask(owner, allowSignIn, driver, binding ? { ...binding,
        saveSignIn: async (...args) => { const result = await binding.saveSignIn(...args); await ready(); return result; },
      } : undefined);
    }
    await runtime.create('Recover the original member browser question and one final effect.', workspace, [], { id: state.id, browserProfile: 'alpha', collaborators: [{ id: role.id, revision: 1 }] });
    const pending = await until(() => runtime.status(state.id), row => row.assistantWork.some(work => work.questions.length > 0));
    if (stage === 'question-saved') { await setTimeout(60_000); }
    else {
      const work = pending.assistantWork[0]!, question = work.questions[0]!;
      if (stage === 'hold-saved') {
        const save = runtime['saveBrowserHold'].bind(runtime);
        runtime['saveBrowserHold'] = async (...args) => { await save(...args); await ready(); };
      }
      await runtime.assistantBrowserSignIn(state.id, work.id, question.id, 'takeover');
      if (stage === 'answer-saved' || stage === 'answer-saved-offline') {
        runtime['beforeAssistantBrowserInput'] = async () => { await ready(); return true; };
        await runtime.assistantBrowserSignIn(state.id, work.id, question.id, 'continue');
        await setTimeout(60_000);
      }
    }
    throw new Error('The original member-browser fixture was not killed at its expected checkpoint.');
  }
  await runtime.assistants.update(state.roleId, { revision: 1, browserProfile: 'beta', instructions: 'CHANGED_BROWSER_MEMBER_261' });
  let offlineInputWaited = false;
  if (stage === 'answer-saved-offline') {
    const resumeInput = runtime['beforeAssistantBrowserInput'].bind(runtime);
    let disconnected = false;
    runtime['beforeAssistantBrowserInput'] = async (...args) => {
      if (!disconnected) {
        disconnected = true;
        await alpha.close();
        const accepted = await resumeInput(...args);
        assert.equal(accepted, false);
        offlineInputWaited = true;
        return false;
      }
      return resumeInput(...args);
    };
  }
  await runtime.recover();
  const original = await runtime.assistantResult(state.id, state.workId!);
  assert.equal(original.questions[0]?.id, state.questionId);
  if (stage === 'answer-saved' || stage === 'answer-saved-offline') {
    assert.equal(controlEvents[0], 'takeover');
    assert(original.questions[0]?.answer);
  } else assert.equal(alpha.status().mode, stage === 'question-saved' ? 'agent' : 'user');
  if (stage === 'answer-saved-offline') {
    await until(async () => offlineInputWaited, Boolean);
    assert.equal(protectedGenerations, 0);
    assert.equal(alpha.status().mode, 'user');
    await alpha.connect({ command: process.execPath, args: ['--import', 'tsx', fileURLToPath(new URL('./computer-server.ts', import.meta.url)), '--browser', '--named'],
      env: { AGENT_BROWSER_SESSION: 'member-recovery-alpha' }, tools: ['agent_browser_snapshot', 'agent_browser_click'], observationTools: ['agent_browser_snapshot'] });
  }
  if (stage === 'question-saved') await runtime.assistantBrowserSignIn(state.id, state.workId!, state.questionId!, 'takeover');
  await runtime.assistantBrowserSignIn(state.id, state.workId!, state.questionId!, 'continue');
  const done = await until(() => runtime.status(state.id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed', JSON.stringify(done.submission));
  const active = runtime['active'].get(state.id)!;
  const work = done.assistantWork[0]!, question = work.questions[0]!;
  const submissions = await active.storage.scanSubmissions({ conversationId: work.conversationId }, 100, undefined, context);
  console.log(JSON.stringify({ type: 'completed', ids: [state.id, work.id, work.conversationId, question.id], deadline: done.deadlineAt,
    effects: await readFile(join(directory, 'effects.txt'), 'utf8'), protectedInputs: submissions.items.filter(row => row.requestId?.startsWith('assistant-input:assistant-browser-')).length,
    reports: done.messages.filter(message => message.role === 'user' && String(message.content).startsWith('ASSISTANT_REPORT ')).length,
    mode: alpha.status().mode, oldBrowserKept: (await runtime.metadata(state.id)).collaborators?.[0]?.browser?.profile === 'alpha',
    futureBrowser: (await runtime.assistants.get(state.roleId)).browserProfile, controlEvents, offlineInputWaited, protectedGenerations }));
} finally { await runtime.close(); await alpha.close(); await beta.close(); }
