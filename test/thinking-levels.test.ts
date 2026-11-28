import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall, type ModelThinkingLevel } from '@earendil-works/pi-ai';
import { thinkingLevel } from '../src/config.js';
import { validateThinkingLevel } from '../src/models.js';
import { LocalRuntime } from '../src/runtime.js';
import { hasTool, recoveryTestTimeoutMs, scriptedFixture, startRecoveryWorker, until } from './helpers.js';

const ref = { provider: 'thinking-proof', modelId: 'reasoner' };
const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

test('thinking selections use the actual Pi supported set and never clamp an explicit unsupported value', () => {
  const models = createModels(), provider = fauxProvider({ provider: ref.provider, models: [
    { id: 'reasoner', reasoning: true }, { id: 'plain', reasoning: false },
  ] });
  models.setProvider(provider.provider);
  models.getModel(ref.provider, ref.modelId)!.thinkingLevelMap = { minimal: null, high: null };
  assert.equal(thinkingLevel(undefined), undefined);
  assert.equal(validateThinkingLevel(models, ref, thinkingLevel('medium')), 'medium');
  assert.equal(validateThinkingLevel(models, ref, undefined), undefined);
  for (const input of ['HIGH', 'adaptive', 1, null, {}, '']) assert.throws(() => thinkingLevel(input), /thinking|推理/i);
  for (const level of ['minimal', 'high', 'max'] as ModelThinkingLevel[]) assert.throws(() => validateThinkingLevel(models, ref, level), /thinking|support/i);
  assert.throws(() => validateThinkingLevel(models, { ...ref, modelId: 'plain' }, 'high'), /thinking|support/i);
  assert.equal(validateThinkingLevel(models, { ...ref, modelId: 'plain' }, 'off'), 'off');
});

test('an assistant thinking pin reaches real Pi stream options through preparation, role edit and restart', async t => {
  const f = await scriptedFixture(() => assert.fail('The original fallback model must not be used.'));
  await f.runtime.close();
  const seen: (string | null)[] = [];
  const provider = fauxProvider({ provider: ref.provider, models: [{ id: ref.modelId, reasoning: true }, { id: 'plain', reasoning: false }] });
  provider.setResponses(Array.from({ length: 32 }, () => (context, options) => {
    const expected = String(context.messages.find(message => message.role === 'user')?.content).includes('off') ? undefined : 'high';
    assert.equal(options?.reasoning, expected);
    seen.push(options?.reasoning ?? null);
    if (hasTool(context, 'task_prepare')) return call('task_prepare', { outcome: 'Check the selected thinking setting.', deliverables: ['A text result'],
      inputs: [], scope: ['Synthetic reasoning options'], assumptions: [], questions: [], criteria: [{ text: 'Native option observed', method: 'inspect' }] });
    return call('task_submit', { summary: 'Native thinking selection observed.', artifacts: [], criteria: [{ id: 1, status: 'passed', evidence: 'Read the actual provider stream option.' }] });
  }));
  f.models.setProvider(provider.provider);
  const config = { ...f.settings, model: ref };
  let runtime = new LocalRuntime(config, { models: f.models });
  t.after(async () => { await runtime.close(); await f.close(); });
  const role = await runtime.assistants.create({ workspace: f.workspace, name: 'Reasoning reader', instructions: 'Complete the original request.', tools: [], thinkingLevel: 'high' });
  const selected = { id: role.id, revision: 1 };
  const original = await runtime.create('Use high thinking.', f.workspace, [], { prepare: true, assistant: selected });
  assert.equal(original.thinkingLevel, 'high');
  assert.equal(original.assistant?.thinkingLevel, 'high');
  const brief = await until(() => runtime.status(original.id), row => row.status === 'awaiting_confirmation');
  await runtime.assistants.update(role.id, { revision: 1, thinkingLevel: 'low' });
  await runtime.close(); runtime = new LocalRuntime(config, { models: f.models }); await runtime.recover();
  await runtime.confirm(original.id, brief.goal!.brief!.revision, brief.briefDigest!);
  assert.equal((await until(() => runtime.status(original.id), row => ['completed', 'failed'].includes(row.status))).status, 'completed');
  assert.equal(seen.filter(value => value === 'high').length, 2);
  const overridden = await runtime.create('Use off thinking.', f.workspace, [], { assistant: { id: role.id, revision: 2 }, thinkingLevel: 'off' });
  assert.equal(overridden.thinkingLevel, 'off');
  assert.equal((await until(() => runtime.status(overridden.id), row => ['completed', 'failed'].includes(row.status))).status, 'completed');
  await assert.rejects(runtime.create('Reject unsupported thinking.', f.workspace, [], { thinkingLevel: 'max' }), /thinking|support/i);
  assert.equal((await runtime.list()).length, 2);
});

for (const { level, want } of [
  { level: 'high', want: 'high' }, { level: 'low', want: 'low' },
  { level: 'off', want: null }, { level: undefined, want: null },
] as const) test(`an independent reviewer keeps the original ${level ?? 'default'} thinking level`, async t => {
  const f = await scriptedFixture(() => assert.fail('The original fallback model must not be used.'));
  await f.runtime.close();
  const seen: { root: (string | null)[]; reviewer: (string | null)[] } = { root: [], reviewer: [] };
  const provider = fauxProvider({ provider: ref.provider, models: [{ id: ref.modelId, reasoning: true }] });
  provider.setResponses(Array.from({ length: 8 }, () => (context, options) => {
    const reviewer = hasTool(context, 'review_result');
    seen[reviewer ? 'reviewer' : 'root'].push(options?.reasoning ?? null);
    return reviewer
      ? call('review_result', { verdict: 'pass', reason: 'The submitted answer satisfies the request.', evidence: [] })
      : call('task_submit', { summary: 'The original thinking selection is under review.', artifacts: [] });
  }));
  f.models.setProvider(provider.provider);
  const runtime = new LocalRuntime({ ...f.settings, model: ref, review: true }, { models: f.models });
  t.after(async () => { await runtime.close(); await f.close(); });
  const task = await runtime.create('Review the submitted answer.', f.workspace, [], { thinkingLevel: level });
  const done = await until(() => runtime.status(task.id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed', JSON.stringify(done.submission));
  assert.equal(done.goal?.verification?.result.verdict, 'pass');
  assert.deepEqual(seen, { root: [want], reviewer: [want] });
});

test('persistent peers and room members use their own thinking pin and default members never inherit coordinator high', async t => {
  const f = await scriptedFixture(() => assert.fail('Fallback model cannot be used.'));
  await f.runtime.close();
  let low!: { id: string; revision: number }, normal!: { id: string; revision: number };
  const seen = { high: 0, low: 0, off: 0 };
  const provider = fauxProvider({ provider: ref.provider, models: [{ id: ref.modelId, reasoning: true }] });
  provider.setResponses(Array.from({ length: 48 }, () => (context, options) => {
    const system = JSON.stringify(context.messages.filter(message => message.role === 'system'));
    const member = system.includes('LOW_THINK_MEMBER_41') ? 'low' : system.includes('DEFAULT_THINK_MEMBER_36') ? 'off' : 'high';
    assert.equal(options?.reasoning, member === 'off' ? undefined : member);
    seen[member]++;
    if (member !== 'high') return fauxAssistantMessage('Member thinking checked.');
    const input = String(context.messages.findLast(message => message.role === 'user')?.content);
    if (input.startsWith('ASSISTANT_REPORT ')) {
      const report = JSON.parse(input.slice('ASSISTANT_REPORT '.length));
      if (report.assistant?.id === normal.id || seen.off) return call('task_submit', { summary: 'Independent member thinking checked.', artifacts: [] });
      const last = context.messages.findLastIndex(message => message.role === 'user');
      if (!context.messages.slice(last).some(message => message.role === 'toolResult' && message.toolName === 'assistant_assign')) return call('assistant_assign', { assistant: normal, instructions: 'Check default thinking.' });
      return fauxAssistantMessage('Waiting for the normal member.');
    }
    if (!context.messages.some(message => message.role === 'toolResult' && message.toolName === 'assistant_assign')) return call('assistant_assign', { assistant: low, instructions: 'Check low thinking.' });
    return fauxAssistantMessage('Waiting for the low member.');
  }));
  f.models.setProvider(provider.provider);
  const config = { ...f.settings, model: ref };
  const runtime = new LocalRuntime(config, { models: f.models });
  t.after(async () => { await runtime.close(); await f.close(); });
  const a = await runtime.assistants.create({ workspace: f.workspace, name: 'Low thinker', instructions: 'LOW_THINK_MEMBER_41', thinkingLevel: 'low', tools: [], skills: [] });
  const b = await runtime.assistants.create({ workspace: f.workspace, name: 'Default thinker', instructions: 'DEFAULT_THINK_MEMBER_36', tools: [], skills: [] });
  low = { id: a.id, revision: 1 }; normal = { id: b.id, revision: 1 };
  const task = await runtime.create('Check member settings.', f.workspace, [], { thinkingLevel: 'high', collaborators: [low, normal] });
  const done = await until(() => runtime.status(task.id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed', JSON.stringify(done.submission));
  const room = await runtime.createRoom({ workspace: f.workspace, title: 'Thinking room', members: [low, normal] });
  for (const member of [low, normal]) {
    await runtime.sendRoomMessage(room.id, { memberId: member.id, message: 'Check member options.', requestId: member.id });
    const view = await until(() => runtime.roomDetails(room.id), row => row.active === null);
    assert.equal(view.messages.at(-1)?.text, 'Member thinking checked.');
  }
  assert(seen.high > 0 && seen.low >= 2 && seen.off >= 2);
});

for (const background of [false, true]) test(`a ${background ? 'background' : 'synchronous'} worker validates thinking against its overridden model before dispatch`, async t => {
  const f = await scriptedFixture(() => assert.fail('Fallback model cannot be used.'));
  await f.runtime.close();
  let childCalls = 0;
  const provider = fauxProvider({ provider: ref.provider, models: [{ id: ref.modelId, reasoning: true }, { id: 'plain', reasoning: false }] });
  provider.setResponses(Array.from({ length: 32 }, () => (context, options, _state, model) => {
    if (model.id === 'plain') { childCalls++; return fauxAssistantMessage('Unexpected incompatible child call.'); }
    assert.equal(options?.reasoning, 'high');
    const name = background ? 'delegate_background' : 'delegate';
    const result = context.messages.find(message => message.role === 'toolResult' && message.toolName === name);
    if (!result) return call(name, { tasks: [{ name: 'reader', instructions: 'Read original evidence.' }] });
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result), /thinking|supports/i);
    return call('task_submit', { summary: 'Incompatible worker was refused.', artifacts: [] });
  }));
  f.models.setProvider(provider.provider);
  const runtime = new LocalRuntime({ ...f.settings, model: ref, subagentModel: { ...ref, modelId: 'plain' } }, { models: f.models });
  t.after(async () => { await runtime.close(); await f.close(); });
  const task = await runtime.create('Check an incompatible worker.', f.workspace, [], { thinkingLevel: 'high' });
  const done = await until(() => runtime.status(task.id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed', JSON.stringify(done.submission));
  assert.equal(childCalls, 0);
});

for (const background of [false, true]) test(`a compatible ${background ? 'background' : 'synchronous'} worker inherits the selected native thinking value`, async t => {
  const f = await scriptedFixture(() => assert.fail('Fallback model must not be used.'));
  await f.runtime.close();
  let childCalls = 0;
  const provider = fauxProvider({ provider: ref.provider, models: [{ id: ref.modelId, reasoning: true }, { id: 'worker', reasoning: true }] });
  provider.setResponses(Array.from({ length: 32 }, () => (context, options, _state, model) => {
    assert.equal(options?.reasoning, 'high');
    if (model.id === 'worker') { childCalls++; return fauxAssistantMessage('The original worker used high.'); }
    const name = background ? 'delegate_background' : 'delegate';
    if (context.messages.some(message => message.role === 'user' && String(message.content).startsWith('Background delegation finished.'))) {
      return call('task_submit', { summary: 'Collected the high-thinking worker.', artifacts: [] });
    }
    const result = context.messages.find(message => message.role === 'toolResult' && message.toolName === name);
    if (!result) return call(name, { tasks: [{ name: 'reader', instructions: 'Read original evidence.' }] });
    assert.equal(result.isError, false);
    return background ? fauxAssistantMessage('Waiting for the worker.') : call('task_submit', { summary: 'Collected the high-thinking worker.', artifacts: [] });
  }));
  f.models.setProvider(provider.provider);
  const runtime = new LocalRuntime({ ...f.settings, model: ref, subagentModel: { ...ref, modelId: 'worker' } }, { models: f.models });
  t.after(async () => { await runtime.close(); await f.close(); });
  const task = await runtime.create('Use a compatible worker.', f.workspace, [], { thinkingLevel: 'high' });
  const done = await until(() => runtime.status(task.id), row => ['completed', 'failed'].includes(row.status));
  assert.equal(done.status, 'completed', JSON.stringify(done.submission));
  assert.equal(childCalls, 1);
});

test('SIGKILL in a thinking routine retains the actual high request after its role is changed to low', { timeout: recoveryTestTimeoutMs }, async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'kada-thinking-recovery-')));
  const fixture = new URL('./fixtures/routine-effect-worker.ts', import.meta.url);
  let worker = startRecoveryWorker(fixture, 'create', directory, 'thinking');
  try {
    await worker.ready(); assert.equal(await worker.stop(), 'SIGKILL');
    assert.equal(await readFile(join(directory, 'workspace', 'labels.txt'), 'utf8'), 'label-1\n');
    worker = startRecoveryWorker(fixture, 'recover', directory, 'thinking');
    const done = await worker.complete();
    assert.equal(done.type, 'completed'); assert.equal(done.tasks.length, 1);
    assert.equal(done.assistantRevision, 1); assert.equal(done.currentAssistantRevision, 2);
    assert.equal(await readFile(join(directory, 'workspace', 'labels.txt'), 'utf8'), 'label-1\n');
  } finally { await worker.stop(); await rm(directory, { recursive: true, force: true, maxRetries: 5 }); }
});
