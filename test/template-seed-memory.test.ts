// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { LocalDiscovery } from '../src/discovery.js';
import { memoryRevision, memorySeedFiles } from '../src/user-memory.js';

test('private template seed imports retain full code/data, replay exactly and never restore corrected or forgotten memory', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kada-template-seed-')), home = join(root, 'home'), project = join(root, 'project');
  await mkdir(home); await mkdir(project); t.after(() => rm(root, { recursive: true, force: true }));
  const discovery = new LocalDiscovery(join(root, 'data'), { home }), inventory = await discovery.load();
  const assistantId = '11111111-1111-4111-8111-111111111111', store = discovery.assistantMemory(assistantId);
  const input = { requestId: 'original-seed', packageId: 'source-package', digest: 'a'.repeat(64), assistantId,
    files: { 'MEMORY.md': '# Original source\n\nTEMPLATE_ORIGINAL_41\n\n```ts\nconst TEMPLATE_CODE_27 = 42;\n```\n', 'memory/topic.md': 'Original topic evidence.' } };
  const imported = await store.importTemplateSeed(home, project, input), before = await store.refresh(inventory, project);
  assert.equal(imported.sourceIds.length, 2); assert(before.facts.some(fact => fact.text.includes('const TEMPLATE_CODE_27 = 42')));
  assert(before.facts.every(fact => fact.certainty === 'inferred' && fact.origin === 'imported' && fact.scope === 'project'));
  const original = before.facts.find(fact => fact.text.includes('TEMPLATE_ORIGINAL_41'))!;
  await store.change(home, original.id, { action: 'correct', text: 'Owner corrected the original source.', expectedRevision: memoryRevision(original), requestId: 'owner-correction' }, project);
  assert.deepEqual(await store.importTemplateSeed(home, project, input), imported);
  const corrected = (await store.refresh(inventory, project)).facts.find(fact => fact.state === 'active' && fact.text === 'Owner corrected the original source.')!;
  await store.change(home, corrected.id, { action: 'forget', expectedRevision: memoryRevision(corrected), requestId: 'owner-forget' }, project);
  await store.importTemplateSeed(home, project, { ...input, requestId: 'another-explicit-import' });
  const retained = await store.refresh(inventory, project); assert(!retained.facts.some(fact => fact.state === 'active' && fact.text.includes('TEMPLATE_ORIGINAL_41')));
  const memory = store.extension('new-member-work', home, async () => inventory, async () => [], project), remember = memory.tools!.find(tool => tool.name === 'user_remember')!;
  await assert.rejects(remember.execute({ facts: [{ text: 'Rephrase the corrected original source.', category: 'notes', scope: 'project', certainty: 'inferred', evidence: [{ sourceId: original.evidence[0]!.sourceId, quote: original.evidence[0]!.quote }] }] }, { taskId: 'another-memory-tool' } as never, {}), /corrected or forgotten/);
  const other = await discovery.assistantMemory('22222222-2222-4222-8222-222222222222').refresh(inventory, project);
  assert.equal(other.facts.length, 0); await assert.rejects(discovery.memory.importTemplateSeed(home, project, input), { status: 400 });
  await assert.rejects(store.importTemplateSeed(home, project, { ...input, files: { 'MEMORY.md': 'Changed original source.' } }), { status: 409 });
  await discovery.memory.setCapture(project, false);
  await assert.rejects(store.importTemplateSeed(home, project, { ...input, requestId: 'new-note-after-disable', files: { 'memory/new.md': 'Must not be imported.' } }), { status: 409 });
  assert.throws(() => memorySeedFiles({ '../outside.md': 'No path escape.' }));
  await writeFile(join(store.directory, 'user-memory.json'), '{invalid');
  await assert.rejects(store.importTemplateSeed(home, project, { ...input, requestId: 'invalid-cache' }), { status: 409 });
});
