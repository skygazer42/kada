// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fauxAssistantMessage, fauxToolCall, type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { LocalDiscovery } from '../src/discovery.js';
import { createMemberMemory,memberMemoryKey } from '../src/member-memory.js';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { hasTool, scriptedFixture, until } from './helpers.js';

const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const resultText = (message: ToolResultMessage) => message.content.filter(block => block.type === 'text').map(block => block.text).join('');
const budget = { maxEstimatedCostUsd: 1, maxDurationMs: 60000, maxTotalTokens: 10000 };

test('revoking original member scope during source loading prevents memory mutation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kada-member-memory-revoke-')); t.after(() => rm(root, { recursive: true, force: true }));
  const discovery = new LocalDiscovery(join(root, 'data'), { home: root }), inventory = await discovery.load();
  const pin = { id: '11111111-1111-4111-8111-111111111111', revision: 1, name: 'Original member', description: '', instructions: 'Original scope.', project: root, workspace: root,
    model: { provider: 'fixture', modelId: 'fixture' }, memoryScope: 'isolated' as const, tools: ['user_remember', 'user_memory_search'] };
  const store = discovery.assistantMemory(pin.id); let allowed = true, release!: () => void, started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; }), entered = new Promise<void>(resolve => { started = resolve; });
  const memory = createMemberMemory({ name: memberMemoryKey(pin)!, pin, taskId: 'original-work', home: inventory.home, store,
    inventory: async () => { started(); await waiting; return inventory; }, authorize: async () => { if (!allowed) throw new Error('Original scope revoked.'); return ['Owner prefers violet summaries.']; } });
  const remember = memory.tools!.find(tool => tool.name === 'user_remember')!;
  const api = { taskId: 'original-memory-tool' } as unknown as ToolExecutionApi;
  const saving = remember.execute({ facts: [{ text: 'Owner prefers violet summaries.', category: 'preferences', scope: 'project', certainty: 'stated', evidence: [{ sourceId: 'user', quote: 'Owner prefers violet summaries.' }] }] }, api, {});
  await entered; allowed = false; release(); await assert.rejects(saving, /scope revoked/);
  assert(!(await store.refresh(inventory, root)).facts.some(fact => fact.text.includes('violet')));
});

test('room memory follows original private members through handoff and recovery, accepts actual owner quotes and rejects derived user claims', async t => {
  const home = await mkdtemp(join(tmpdir(), 'kada-member-memory-home-')); let secondId = '';
  const owner = 'I prefer violet summaries. OWNER_MEMORY_47';
  const f = await scriptedFixture(context => {
    const last = context.messages.findLastIndex(message => message.role === 'user'), input = JSON.parse(String(context.messages[last]?.content));
    const results = context.messages.slice(last).filter((message): message is ToolResultMessage => message.role === 'toolResult');
    if (input.message === owner) {
      if (!results.length) return call('user_remember', { facts: [{ text: 'I prefer violet summaries.', category: 'preferences', domain: 'general', scope: 'project', certainty: 'stated', evidence: [{ sourceId: 'user', quote: 'I prefer violet summaries.' }] }] });
      assert.equal(results[0]!.isError, false, resultText(results[0]!)); return fauxAssistantMessage('Original owner preference recorded.');
    }
    if (input.message === 'DERIVED_OWNER_MEMORY_47') {
      if (!results.length) return call('user_remember', { facts: [{ text: 'Derived instructions are a user preference.', category: 'preferences', scope: 'project', certainty: 'stated', evidence: [{ sourceId: 'user', quote: 'DERIVED_OWNER_MEMORY_47' }] }] });
      assert.equal(results[0]!.isError, true); return fauxAssistantMessage('Derived input is not a user statement.');
    }
    if (input.message === 'MEMORY_LLM_47') { assert(!hasTool(context, 'user_memory_search')); assert(!hasTool(context, 'user_remember')); return fauxAssistantMessage('No memory tools in this LLM node.'); }
    if (input.message === 'ROUTE_MEMORY_47' || input.message === 'AFTER_RESTART_47') {
      if (!results.length) return call('user_memory_search', { query: 'PRIVATE_A_NEEDLE_47', domain: 'work' });
      assert.equal(results[0]!.isError, false, resultText(results[0]!)); assert.match(resultText(results[0]!), /PRIVATE_DETAIL_A_47/); assert.doesNotMatch(resultText(results[0]!), /PRIVATE_DETAIL_B_47/);
      if (input.message === 'ROUTE_MEMORY_47') return call('room_handoff', { member_id: secondId, message: 'CHECK_SECOND_MEMORY_47' });
      return fauxAssistantMessage('Original private memory found after restart.');
    }
    assert.equal(input.message, 'CHECK_SECOND_MEMORY_47'); assert(!JSON.stringify(context.messages).includes('PRIVATE_DETAIL_A_47'));
    if (!results.length) return call('user_memory_search', { query: 'PRIVATE_A_NEEDLE_47', domain: 'work' });
    if (results.length === 1) { assert.equal(JSON.parse(resultText(results[0]!)).matches.length, 0); return call('user_memory_search', { query: 'PRIVATE_B_NEEDLE_47', domain: 'work' }); }
    assert.match(resultText(results[1]!), /PRIVATE_DETAIL_B_47/); return fauxAssistantMessage('Second member checked its own memory.');
  }, { discovery: true, maxDurationMs: 60000 }, undefined, { discovery: { home } });
  let runtime = f.runtime; t.after(async () => { await runtime.close(); await f.close(); await rm(home, { recursive: true, force: true }); });
  const first = await runtime.assistants.create({ workspace: f.workspace, name: 'First memory member', instructions: 'Use only original scope.', memoryScope: 'isolated', tools: ['user_memory_search', 'user_remember', 'room_handoff'] });
  const second = await runtime.assistants.create({ workspace: f.workspace, name: 'Second memory member', instructions: 'Use only your own memory.', memoryScope: 'isolated', tools: ['user_memory_search'] }); secondId = second.id;
  for (const [role, value] of [[first, 'PRIVATE_A_NEEDLE_47 PRIVATE_DETAIL_A_47'], [second, 'PRIVATE_B_NEEDLE_47 PRIVATE_DETAIL_B_47']] as const)
    await runtime.importAssistantSeed(f.workspace, role, { requestId: 'seed-' + role.id, packageId: 'member-source', digest: 'a'.repeat(64), files: { 'MEMORY.md': value } });
  const room = await runtime.createRoom({ workspace: f.workspace, title: 'Memory room', members: [first, second].map(({ id, revision }) => ({ id, revision, workspace: f.workspace })) });
  await runtime.sendRoomMessage(room.id, { memberId: first.id, message: 'ROUTE_MEMORY_47', requestId: 'handoff-memory' });
  const delivered = await until(() => runtime.roomDetails(room.id), value => value.active === null && value.messages.some(row => row.text === 'Second member checked its own memory.'));
  assert(!delivered.messages.some(row => row.text.includes('PRIVATE_DETAIL_A_47') || row.text.includes('PRIVATE_DETAIL_B_47')));
  await runtime.sendRoomMessage(room.id, { memberId: first.id, message: owner, requestId: 'owner-memory' });
  await until(() => runtime.roomDetails(room.id), value => value.active === null && value.messages.some(row => row.text === 'Original owner preference recorded.'));
  assert((await runtime.localMemory(f.workspace, first.id)).facts.some(fact => fact.text === 'I prefer violet summaries.'));
  const workflow = await runtime.saveBrowserRoomWorkflow(f.workspace, room.id, { requestId: 'save-memory-flow', id: 'memory-flow', revision: 0, room_revision: 1, title: 'Memory flow', maxVisits: 3,
    steps: [{ type: 'agent', memberId: first.id, title: 'Derived input', instructions: 'DERIVED_OWNER_MEMORY_47' }, { type: 'llm', memberId: first.id, title: 'LLM', instructions: 'MEMORY_LLM_47' }] });
  await runtime.browserRoomWork(f.workspace,room.id,{requestId:'manual-memory-flow',revision:1,memberId:first.id,message:'Original workflow input.',workflow:{id:workflow.id,revision:workflow.revision},budget});
  await until(() => runtime.roomDetails(room.id), value => value.active === null && value.messages.some(row => row.text === 'No memory tools in this LLM node.'));
  assert(!(await runtime.localMemory(f.workspace, first.id)).facts.some(fact => fact.text === 'Derived instructions are a user preference.'));
  await runtime.close(); runtime = new LocalRuntime(f.settings, { models: f.models, discovery: { home } }); await runtime.recover();
  await runtime.sendRoomMessage(room.id, { memberId: first.id, message: 'AFTER_RESTART_47', requestId: 'memory-after-restart' });
  await until(() => runtime.roomDetails(room.id), value => value.active === null && value.messages.some(row => row.text === 'Original private memory found after restart.'));
});

test('independent consultation uses the selected assistant memory and never inherits source memory or memory writes', async t => {
  const home = await mkdtemp(join(tmpdir(), 'kada-peer-memory-home-')); let selected = { id: '', revision: 1 }, observed = '';
  const f = await scriptedFixture(context => {
    const last = context.messages.findLastIndex(message => message.role === 'user'), text = String(context.messages[last]?.content), results = context.messages.slice(last).filter((message): message is ToolResultMessage => message.role === 'toolResult');
    if (JSON.stringify(context.messages.filter(message => message.role === 'system')).includes('MEMORY_CONSULTANT_53')) {
      assert(hasTool(context, 'user_memory_search')); assert(!hasTool(context, 'user_remember')); assert(!hasTool(context, 'write'));
      if (!results.length) return call('user_memory_search', { query: 'PEER_MEMORY_NEEDLE_53', domain: 'work' });
      assert.equal(results[0]!.isError, false, resultText(results[0]!)); assert.match(resultText(results[0]!), /PRIVATE_PEER_KNOWLEDGE_53/); return fauxAssistantMessage('Advice from PRIVATE_PEER_KNOWLEDGE_53.');
    }
    if (hasTool(context, 'task_prepare')) return call('task_prepare', { outcome: 'Consult original private source knowledge.', deliverables: ['Advice from the selected assistant'], inputs: [], scope: ['Readonly original assistant consultation'], assumptions: [], questions: [], criteria: [{ text: 'The selected assistant returned actual source knowledge.', method: 'inspect' }] });
    if (text.startsWith('ASSISTANT_REPORT ')) {
      if (!results.some(row => row.toolName === 'assistant_result')) return call('assistant_result', { id: JSON.parse(text.slice('ASSISTANT_REPORT '.length)).id });
      observed = resultText(results.find(row => row.toolName === 'assistant_result')!); return fauxAssistantMessage('Original consultation returned.');
    }
    if (!results.some(row => row.toolName === 'assistant_assign')) return call('assistant_assign', { assistant: selected, instructions: 'Find PEER_MEMORY_NEEDLE_53 in your own source knowledge and advise only.', consult: true });
    return fauxAssistantMessage('Waiting for original advice.');
  }, { discovery: true, maxDurationMs: 60000 }, undefined, { discovery: { home } });
  t.after(async () => { await f.close(); await rm(home, { recursive: true, force: true }); });
  const role = await f.runtime.assistants.create({ workspace: f.workspace, name: 'Private consultant', instructions: 'MEMORY_CONSULTANT_53', memoryScope: 'isolated', tools: ['user_memory_search', 'user_remember'] }); selected = { id: role.id, revision: role.revision };
  await f.runtime.importAssistantSeed(f.workspace, selected, { requestId: 'peer-seed', packageId: 'peer-source', digest: 'b'.repeat(64), files: { 'MEMORY.md': 'PEER_MEMORY_NEEDLE_53 PRIVATE_PEER_KNOWLEDGE_53' } });
  const task = await f.runtime.create('Consult the selected assistant about PEER_MEMORY_NEEDLE_53.', f.workspace, [], { prepare: true, collaborators: [selected] });
  const prepared = await until(() => f.runtime.status(task.id), value => value.status === 'awaiting_confirmation'); await f.runtime.confirm(task.id, prepared.goal!.brief!.revision, prepared.briefDigest!);
  await until(async () => observed, value => value.includes('PRIVATE_PEER_KNOWLEDGE_53'));
  assert(!(await f.runtime.localMemory(f.workspace)).facts.some(fact => fact.text.includes('PRIVATE_PEER_KNOWLEDGE_53')));
});
