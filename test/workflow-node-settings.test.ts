// Deferred acceptance only; no execution until the user resumes validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createModels, fauxProvider, validateToolArguments } from '@earendil-works/pi-ai';
import { validateWorkflowNodeModels, workflowNodeAgent, workflowSaveSchema, type SaveWorkflow, type WorkflowMemberStep } from '../src/team-workflows.js';

const memberId = '00000000-0000-4000-8000-000000000001';
const original = { id: memberId, model: { provider: 'synthetic-node', modelId: 'original' }, thinkingLevel: 'off' as const, instructions: 'Original member persona and restrictions.' };
const step: WorkflowMemberStep = { type: 'llm', memberId, title: 'Review', instructions: 'Review the prior public result.', model: { provider: 'synthetic-node', modelId: 'review' }, effort: 'off', systemPrompt: 'Use a concise review format.' };

test('node configuration resolves a separate native agent without rewriting the original member settings', () => {
  const before = structuredClone(original), configured = workflowNodeAgent(step, original);
  assert.deepEqual(original, before);
  assert.deepEqual(configured.model, step.model);
  assert.equal(configured.thinkingLevel, 'off');
  assert(configured.instructions.startsWith(original.instructions));
  assert(configured.instructions.includes(step.systemPrompt!));
  assert.deepEqual(workflowNodeAgent({ memberId, title: 'Legacy', instructions: 'Read' }, original), {
    model: original.model, thinkingLevel: 'off', instructions: original.instructions,
  });
});

test('node settings require an installed supported model, the correct node type and the new schema capability', () => {
  const models = createModels(), provider = fauxProvider({ provider: 'synthetic-node', models: [{ id: 'original', reasoning: false }, { id: 'review', reasoning: false }] });
  models.setProvider(provider.provider);
  validateWorkflowNodeModels({ steps: [step] }, [original], models);
  assert.throws(() => validateWorkflowNodeModels({ steps: [{ ...step, model: { provider: 'synthetic-node', modelId: 'missing' } }] }, [original], models), { status: 400 });
  assert.throws(() => validateWorkflowNodeModels({ steps: [{ ...step, effort: 'high' }] }, [original], models), { status: 400 });
  assert.throws(() => validateWorkflowNodeModels({ steps: [{ ...step, type: 'action' }] }, [original], models), { status: 400 });
  const value: SaveWorkflow = { team_id: '00000000-0000-4000-8000-000000000002', room_revision: 1, id: 'node-settings', revision: 0, title: 'Settings', steps: [step] };
  const parse = (capability: boolean) => validateToolArguments({ name: 'save', description: 'Deferred schema scenario', parameters: workflowSaveSchema(true, true, true, true, false, true, capability) },
    { type: 'toolCall', id: 'save', name: 'save', arguments: value as unknown as Record<string, unknown> });
  assert.throws(() => parse(false));
  assert.deepEqual(parse(true), value);
});
