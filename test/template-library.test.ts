// G13 catalogue acceptance cases; run during the final integrated phase.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TemplateLibrary } from '../src/template-library.js';
import { TemplateVersions } from '../src/template-versions.js';
import { workflowContentHash } from '../src/team-workflows.js';
import { parsePackageDocument } from '../src/ports/openmaus-share/package-format.js';
import { normalizeShareFolder, writeShareFolder } from '../src/ports/openmaus-share/share-folder.js';
import { writeFolder } from '../src/ports/openmaus-share/folder-disk.js';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { scriptedFixture } from './helpers.js';

const document = (release = '1.0.0', instructions = 'Read the original project files and report the evidence.') => parsePackageDocument({
  format: 'openmaus.package', version: 3, package: {
    id: 'portable-research', release, name: 'Portable research', tagline: 'Read original evidence.', summary: 'A portable research assistant and Skill.',
    category: 'research', author: { name: 'Synthetic author' }, license: 'MIT', outcomes: ['Evidence report'], setupMinutes: 5,
    requirements: { apps: [], capabilities: [] }, publisher: { organization: 'unverified', name: 'Not authenticated' },
    team: { name: 'Portable team', leader: 'researcher' }, agents: [{ key: 'researcher', name: 'Researcher', soul: instructions,
      appearance: { color: 'green' }, skills: ['portable-evidence'] }],
    skills: { version: 1, entries: [{ name: 'portable-evidence', description: 'Read the selected evidence.',
      instructions: '---\nname: portable-evidence\ndescription: Read the selected evidence.\n---\n\nRead the original file.\n',
      files: [{ path: 'references/guide.txt', content: 'Keep the original source identity.\n' }] }] },
  },
});

test('original OpenMaus folder gate stores, previews and exports the same reviewed assistant/Skill bytes without installing them', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kada-template-port-')); t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source'), library = new TemplateLibrary(join(root, 'data'));
  writeFolder(source, writeShareFolder(document(), 'department'));
  const before = library.preview(source); assert.equal(before.agents[0]!.key, 'researcher'); assert.equal(before.skills[0]!.name, 'portable-evidence'); assert.equal(before.installed, false);
  const saved = await library.add('portable-research', { folder: source, digest: before.digest }); assert.equal(saved.digest, before.digest);
  assert.equal((await library.list()).length, 1);
  const read = await library.read('portable-research'); assert.equal(read.document.package.publisher, undefined);
  const exported = await library.export('portable-research', { workspace: root, path: 'export', digest: before.digest });
  assert.equal(library.preview(exported.path).digest, before.digest);
  assert.equal(await readFile(join(exported.path, 'skills/portable-evidence/references/guide.txt'), 'utf8'), 'Keep the original source identity.\n');
  assert.deepEqual(await library.export('portable-research', { workspace: root, path: 'export', digest: before.digest }), exported);
  assert.equal((await library.add('portable-research', { folder: source, digest: before.digest })).replaced, false);
  await assert.rejects(library.export('portable-research', { workspace: root, path: '../outside', digest: before.digest }), /outside/);
});

test('source/library changes reject old digests, and replacement/removal retain the previous actual template folder', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kada-template-version-')); t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source'), data = join(root, 'data'), library = new TemplateLibrary(data);
  writeFolder(source, writeShareFolder(document(), 'department')); const original = library.preview(source);
  await library.add('portable-research', { folder: source, digest: original.digest });
  writeFolder(source, writeShareFolder(document('1.1.0', 'Read revised evidence only.'), 'department')); const revised = library.preview(source);
  await assert.rejects(library.add('portable-research', { folder: source, digest: original.digest }), { status: 409 });
  await assert.rejects(library.add('portable-research', { folder: source, digest: revised.digest }), { status: 409 });
  assert.equal((await library.add('portable-research', { folder: source, digest: revised.digest, expectedDigest: original.digest })).replaced, true);
  const previous = join(data, 'template-library/team-files/templates/portable-research.previous'); assert.equal(library.preview(previous).digest, original.digest);
  await assert.rejects(library.remove('portable-research', { digest: original.digest }), { status: 409 });
  await library.remove('portable-research', { digest: revised.digest }); assert.deepEqual(await library.list(), []); assert.equal(library.preview(previous).digest, revised.digest);
});

test('the port rejects escaping package files and a malformed existing library instead of overwriting it as empty', async t => {
  assert.throws(() => normalizeShareFolder({ '../escape.txt': 'Never write outside.' }));
  const root = await mkdtemp(join(tmpdir(), 'kada-template-index-')); t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source'), data = join(root, 'data'), library = new TemplateLibrary(data);
  writeFolder(source, writeShareFolder(document(), 'department')); const current = library.preview(source);
  await library.add('portable-research', { folder: source, digest: current.digest });
  const index = join(data, 'template-library/share/team-library.json'); await writeFile(index, '{invalid');
  await assert.rejects(library.list());
  await assert.rejects(library.add('another', { folder: source, digest: current.digest }));
  assert.equal(await readFile(index, 'utf8'), '{invalid');
});

async function installFixture(t: import('node:test').TestContext,memoryHome?:string) {
  let generations = 0;
  const f = await scriptedFixture(() => { generations++; return fauxAssistantMessage('No generation is requested by installation.'); }, { discovery: memoryHome!==undefined },undefined,memoryHome?{discovery:{home:memoryHome}}:{});
  t.after(() => f.close());
  const library = new TemplateLibrary(f.settings.dataDir), source = join(f.directory, 'portable-source');
  const doc = document(); doc.package.agents.push({ key: 'reviewer', name: 'Reviewer', soul: 'Review the original research evidence.', appearance: { color: 'blue' } });
  writeFolder(source, writeShareFolder(doc, 'department')); const snapshot = library.preview(source);
  await library.add('portable-research', { folder: source, digest: snapshot.digest });
  const plan = { workspace: f.workspace, requestId: 'install-original-37', digest: snapshot.digest,
    agents: [{ key: 'researcher', name: 'Imported researcher', tools: ['read'], skills: ['portable-evidence'] },
      { key: 'reviewer', name: 'Imported reviewer', tools: ['read'], skills: [] }],
    skills: [{ name: 'portable-evidence' }], team: { title: 'Imported research team', members: ['researcher', 'reviewer'] },
  };
  return { ...f, library, plan, snapshot, generations: () => generations };
}

test('template upgrade and rollback rebase a local workflow and its unmanaged paused rule without taking ownership of their content', async t => {
  const f = await installFixture(t), installed = await f.library.install('portable-research', f.plan, f.runtime);
  const team = installed.team!.id, lead = installed.agents.researcher!.id, reviewer = installed.agents.reviewer!.id;
  const original = await f.runtime.saveBrowserRoomWorkflow(f.workspace, team, { requestId: 'original-flow', room_revision: 1,
    id: 'report', revision: 0, title: 'Locally edited report', steps: [
      { memberId: lead, title: 'Prepare', instructions: 'Keep the local instruction.' },
      { memberId: reviewer, title: 'Review', instructions: 'Keep the local review.' },
    ], canvas: { positions: [{ x: 10, y: 20 }, { x: 400, y: 70 }], viewport: { x: 4, y: 8, zoom: 0.8 }, annotations: [] } });
  const rule = await f.runtime.routines.create({ id: 'user-owned-flow-rule', action: 'room', workspace: f.workspace,
    objective: 'Keep this locally created task.', room: { id: team, revision: 1, memberId: lead },
    workflow: { id: original.id, revision: original.revision, input: { record: 'original input' } },
    schedule: { kind: 'daily', time: '09:30', timeZone: 'UTC' }, budget: { maxEstimatedCostUsd: 0.2, maxDurationMs: 60000, maxTotalTokens: 900 },
  }, undefined, 'paused');
  const release = structuredClone((await f.library.read('portable-research')).document);
  release.package.release = '1.1.0'; release.package.agents[0]!.soul = 'Use the revised evidence process.';
  const source = join(f.directory, 'revised-release'); writeFolder(source, writeShareFolder(release, 'department'));
  const next = f.library.preview(source); await f.library.add('portable-research-v2', { folder: source, digest: next.digest });
  const versions = new TemplateVersions(f.settings.dataDir, f.library, f.runtime);
  const target = { direction: 'upgrade', slug: 'portable-research-v2', digest: next.digest, migrateWorkflows: true };
  const preview = await versions.preview(f.workspace, f.plan.requestId, target);
  assert(preview.changes.some(step => step.kind === 'workflow'));
  assert(preview.changes.some(step => step.kind === 'routine' && step.linkOnly));
  const input = { ...preview.target, revision: preview.revision, previewDigest: preview.previewDigest, requestId: 'upgrade-flow' };
  const result = await versions.apply(f.workspace, f.plan.requestId, input);
  assert.equal(result.status, 'complete');
  assert.deepEqual(await versions.apply(f.workspace, f.plan.requestId, input), result);
  const flow = await f.runtime.browserRoomWorkflow(f.workspace, team, original.id), updated = (await f.runtime.routines.list()).find(row => row.id === rule.id)!;
  assert.equal(flow.revision, 2); assert.equal(flow.roomRevision, 2); assert.equal(workflowContentHash(flow), workflowContentHash(original));
  assert.equal(updated.status, 'paused'); assert.equal(updated.room!.revision, 2); assert.equal(updated.workflow!.revision, 2);
  assert.deepEqual(updated.workflow!.input, rule.workflow!.input); assert.deepEqual(updated.budget, rule.budget);
  const rollback = await versions.preview(f.workspace, f.plan.requestId, { direction: 'rollback', migrateWorkflows: true });
  await versions.apply(f.workspace, f.plan.requestId, { ...rollback.target, revision: rollback.revision, previewDigest: rollback.previewDigest, requestId: 'rollback-flow' });
  const restored = await f.runtime.browserRoomWorkflow(f.workspace, team, original.id), paused = (await f.runtime.routines.list()).find(row => row.id === rule.id)!;
  assert.equal(restored.revision, 3); assert.equal(restored.roomRevision, 3); assert.equal(workflowContentHash(restored), workflowContentHash(original));
  assert.equal(paused.status, 'paused'); assert.equal(paused.room!.revision, 3); assert.equal(paused.workflow!.revision, 3);
  assert.deepEqual(paused.workflow!.input, rule.workflow!.input); assert.deepEqual(paused.budget, rule.budget);
  assert.equal(f.generations(), 0);
});

test('native workflow migration preserves later edits and replays the exact original result without rebasing twice', async t => {
  const f = await installFixture(t), installed = await f.library.install('portable-research', f.plan, f.runtime), team = installed.team!.id;
  const steps = Object.values(installed.agents).map(role => ({ memberId: role.id, title: role.name, instructions: 'Keep original local content.' }));
  const original = await f.runtime.saveBrowserRoomWorkflow(f.workspace, team, { requestId: 'save-flow', room_revision: 1, id: 'report', revision: 0, title: 'Original report', steps });
  await f.runtime.updateRoom(team, { revision: 1, title: 'Revised team' }, { workspace: f.workspace, requestId: 'team-change' }, true);
  const input = { id: original.id, revision: original.revision, roomRevision: 1, targetRoomRevision: 2, contentHash: workflowContentHash(original) };
  const rebased = await f.runtime.rebaseBrowserRoomWorkflow(f.workspace, team, input, 'original-migration');
  assert.equal(rebased.revision, 2); assert.deepEqual(rebased.steps, original.steps);
  const edited = await f.runtime.saveBrowserRoomWorkflow(f.workspace, team, { requestId: 'local-edit', room_revision: 2, id: 'report', revision: 2, title: 'Later user edit', steps });
  assert.deepEqual(await f.runtime.rebaseBrowserRoomWorkflow(f.workspace, team, input, 'original-migration'), rebased);
  await assert.rejects(f.runtime.rebaseBrowserRoomWorkflow(f.workspace, team, input, 'stale-migration'), { status: 409 });
  await assert.rejects(f.runtime.rebaseBrowserRoomWorkflow(f.workspace, team, { ...input, targetRoomRevision: 3 }, 'original-migration'), { status: 409 });
  assert.deepEqual(await f.runtime.browserRoomWorkflow(f.workspace, team, original.id), edited);
  assert.equal(f.generations(), 0);
});

test('explicit new Skill/playbook dependencies resume the same native import and rollback only managed bindings', async t => {
  const f = await installFixture(t), installed = await f.library.install('portable-research', f.plan, f.runtime);
  const release = structuredClone((await f.library.read('portable-research')).document);
  release.package.release = '1.2.0';
  release.package.skills!.entries.push({ name: 'new-evidence', description: 'New source evidence.',
    instructions: '---\nname: new-evidence\ndescription: New source evidence.\n---\n\nRead the new original evidence.\n', files: [] });
  release.package.playbooks = [{ key: 'new-review', name: 'New review', summary: 'Review original evidence.', triggers: ['review evidence'], instructions: 'Keep the full reviewed instruction.' }];
  release.package.agents[0]!.skills!.push('new-evidence'); release.package.agents[0]!.playbooks = ['new-review'];
  const source = join(f.directory, 'new-dependency-source'); writeFolder(source, writeShareFolder(release, 'department'));
  const next = f.library.preview(source); await f.library.add('portable-research-v3', { folder: source, digest: next.digest });
  const versions = new TemplateVersions(f.settings.dataDir, f.library, f.runtime), target = { direction: 'upgrade', slug: 'portable-research-v3', digest: next.digest,
    dependencies: [{ kind: 'skill', key: 'new-evidence' }, { kind: 'playbook', key: 'new-review', name: 'new-review-guide' }] };
  const preview = await versions.preview(f.workspace, f.plan.requestId, target);
  assert.equal(preview.changes.filter(step => step.kind === 'skill' && step.added).length, 2);
  assert(preview.changes.some(step => step.kind === 'room'));
  const input = { ...preview.target, revision: preview.revision, previewDigest: preview.previewDigest, requestId: 'new-dependencies' };
  const original = f.runtime.importSkill.bind(f.runtime); let interrupted = false;
  const mock = t.mock.method(f.runtime, 'importSkill', async (...args: Parameters<typeof original>) => {
    const result = await original(...args); if (!interrupted && result.name === 'new-evidence') { interrupted = true; throw new Error('Synthetic lost response after original Skill import.'); } return result;
  });
  await assert.rejects(versions.apply(f.workspace, f.plan.requestId, input), /incomplete/); mock.mock.restore();
  assert.equal((await versions.apply(f.workspace, f.plan.requestId, input)).status, 'complete');
  const role = await f.runtime.assistants.get(installed.agents.researcher!.id);
  assert.deepEqual(role.tools, ['read']); assert(role.skills!.some(pin => pin.name === 'new-evidence')); assert(role.skills!.some(pin => pin.name === 'new-review-guide'));
  const team = await f.runtime.roomDetails(installed.team!.id); assert.equal(team.members[0]!.revision, role.revision);
  const rollback = await versions.preview(f.workspace, f.plan.requestId, { direction: 'rollback' });
  await versions.apply(f.workspace, f.plan.requestId, { ...rollback.target, revision: rollback.revision, previewDigest: rollback.previewDigest, requestId: 'rollback-new-dependencies' });
  const restored = await f.runtime.assistants.get(role.id); assert.deepEqual(restored.skills?.map(pin => pin.name), ['portable-evidence']);
  assert(await f.runtime.managedSkillHead('new-evidence')); assert(await f.runtime.managedSkillHead('new-review-guide'));
  assert.equal((await f.library.installation(f.workspace, f.plan.requestId)).agents.researcher!.revision, 1);
  assert.equal(f.generations(), 0);
});

test('explicit connection upgrades and rollback keep the original identity disabled and resume a lost native response', async t => {
  const f = await installFixture(t), original = structuredClone((await f.library.read('portable-research')).document);
  original.package.connections = [{ key: 'evidence', label: 'Evidence endpoint', reason: 'Read original evidence.', mcp: { transport: 'http', url: 'https://example.invalid/original', valueNames: ['Authorization'] } }];
  const source = join(f.directory, 'connection-source'); writeFolder(source, writeShareFolder(original, 'department'));
  const first = f.library.preview(source); await f.library.add('connection-research', { folder: source, digest: first.digest });
  const plan = { ...f.plan, digest: first.digest, connections: [{ key: 'evidence', id: 'evidence', headers: { Authorization: 'ORIGINAL_ENV_REF' } }] };
  const installed = await f.library.install('connection-research', plan, f.runtime), initial = (await f.runtime.mcp.templateState('evidence'))!;
  const revised = structuredClone(original); revised.package.release = '1.1.0'; revised.package.connections![0]!.mcp.url = 'https://example.invalid/revised';
  revised.package.connections![0]!.mcp.valueNames = ['Authorization', 'X-Workspace'];
  const nextSource = join(f.directory, 'connection-revised'); writeFolder(nextSource, writeShareFolder(revised, 'department'));
  const next = f.library.preview(nextSource); await f.library.add('connection-research-v2', { folder: nextSource, digest: next.digest });
  const versions = new TemplateVersions(f.settings.dataDir, f.library, f.runtime);
  const preview = await versions.preview(f.workspace, plan.requestId, { direction: 'upgrade', slug: 'connection-research-v2', digest: next.digest,
    connections: [{ key: 'evidence', headers: { Authorization: 'ORIGINAL_ENV_REF', 'X-Workspace': 'WORKSPACE_ENV_REF' } }] });
  assert.equal(preview.changes.filter(step => step.kind === 'connection').length, 1);
  const input = { ...preview.target, revision: preview.revision, previewDigest: preview.previewDigest, requestId: 'connection-upgrade' };
  const replace = f.runtime.mcp.replaceTemplateConnection.bind(f.runtime.mcp); let interrupted = false;
  const mock = t.mock.method(f.runtime.mcp, 'replaceTemplateConnection', async (...args: Parameters<typeof replace>) => { const result = await replace(...args); if (!interrupted) { interrupted = true; throw new Error('Synthetic lost native connection response.'); } return result; });
  await assert.rejects(versions.apply(f.workspace, plan.requestId, input), /incomplete/); mock.mock.restore();
  assert.equal((await versions.apply(f.workspace, plan.requestId, input)).status, 'complete');
  const migrated = (await f.runtime.mcp.templateState('evidence'))!; assert.equal(migrated.enabled, false); assert.equal(migrated.creationRequest, initial.creationRequest);
  assert.equal(migrated.definition.url, 'https://example.invalid/revised'); assert.deepEqual(migrated.definition.headers, { Authorization: 'ORIGINAL_ENV_REF', 'X-Workspace': 'WORKSPACE_ENV_REF' });
  const rollback = await versions.preview(f.workspace, plan.requestId, { direction: 'rollback' });
  await versions.apply(f.workspace, plan.requestId, { ...rollback.target, revision: rollback.revision, previewDigest: rollback.previewDigest, requestId: 'connection-rollback' });
  const restored = (await f.runtime.mcp.templateState('evidence'))!; assert.equal(restored.enabled, false); assert.equal(restored.creationRequest, initial.creationRequest); assert.deepEqual(restored.definition, initial.definition);
  assert.equal((await f.library.installation(f.workspace, plan.requestId)).connections!.evidence!.revision, installed.connections!.evidence!.revision);
  assert.equal(f.generations(), 0);
});

test('new package components reuse original identities and actual version results, resume their native receipts and remain managed after rollback', async t => {
  const f = await installFixture(t), original = await f.library.install('portable-research', f.plan, f.runtime);
  const release = structuredClone((await f.library.read('portable-research')).document); release.package.release = '2.0.0';
  release.package.agents[0]!.soul = 'Use the revised original evidence process.';
  release.package.agents.push({ key: 'analyst', name: 'Analyst', soul: 'Analyze the original evidence.', appearance: { color: 'blue' }, skills: ['portable-evidence'], connections: ['evidence'] });
  release.package.presets = [{ key: 'verifier', name: 'Verifier', bot: { name: 'Verifier', soul: 'Verify the original evidence.' }, skills: ['portable-evidence'] }];
  release.package.rooms = [{ key: 'delivery', name: 'Delivery', members: ['researcher', 'analyst'], defaultResponder: { kind: 'agent', agent: 'researcher' } }];
  release.package.connections = [{ key: 'evidence', label: 'Evidence slot', reason: 'Original source connection.', mcp: { transport: 'http', url: 'https://example.invalid/evidence', valueNames: [] } }];
  release.package.routines = [{ key: 'delivery-rule', name: 'Delivery rule', agent: 'analyst', room: 'delivery', prompt: 'Review original evidence.', runOn: 'maus', schedule: { type: 'daily', time: '09:30', weekdays: [1, 2, 3, 4, 5] }, durationMinutes: 5, enabledAfterInstall: true }];
  const source = join(f.directory, 'component-release'); writeFolder(source, writeShareFolder(release, 'department'));
  const snapshot = f.library.preview(source); await f.library.add('component-release', { folder: source, digest: snapshot.digest });
  const versions = new TemplateVersions(f.settings.dataDir, f.library, f.runtime), options = await versions.additionOptions(f.workspace, f.plan.requestId,
    { slug: 'component-release', digest: snapshot.digest, selection: { agents: [], presets: ['verifier'], skills: [], playbooks: [], rooms: [], routines: ['delivery-rule'], connections: [] } });
  assert.deepEqual(options.selection.agents, ['analyst']); assert.deepEqual(options.reused.agents, ['researcher']); assert.deepEqual(options.reused.skills, ['portable-evidence']);
  const target = { direction: 'upgrade', slug: 'component-release', digest: snapshot.digest, additions: {
    agents: [{ key: 'analyst', name: 'Imported analyst', tools: ['read'], skills: ['portable-evidence'] }], presets: [{ key: 'verifier', name: 'Imported verifier', tools: ['read'], skills: ['portable-evidence'] }],
    rooms: [{ key: 'delivery', title: 'Imported delivery' }], routines: [{ key: 'delivery-rule', runOn: 'local', overlapPolicy: 'skip', timeZone: 'UTC', budget: { maxEstimatedCostUsd: 0.2, maxDurationMs: 300000 } }],
    connections: [{ key: 'evidence', id: 'evidence', headers: {} }],
  } };
  const preview = await versions.preview(f.workspace, f.plan.requestId, target), component = preview.changes.find(step => step.kind === 'components')!;
  assert(component.kind === 'components'); assert.equal(component.references.agents.researcher!.revision, 2);
  assert.equal((await f.runtime.assistants.list(f.workspace)).length, 2); assert.equal((await f.runtime.listRooms()).length, 1); assert.equal((await f.runtime.routines.list()).length, 0);
  const input = { ...preview.target, revision: preview.revision, previewDigest: preview.previewDigest, requestId: 'new-components' }, install = f.library.install.bind(f.library); let interrupted = false;
  const mock = t.mock.method(f.library, 'install', async (...args: Parameters<typeof install>) => { const result = await install(...args); if (args[4]?.parentInstallation && !interrupted) { interrupted = true; throw new Error('Synthetic lost completed component receipt.'); } return result; });
  await assert.rejects(versions.apply(f.workspace, f.plan.requestId, input), /incomplete/); mock.mock.restore();
  assert.equal((await versions.apply(f.workspace, f.plan.requestId, input)).status, 'complete');
  const history = await versions.history(f.workspace, f.plan.requestId), operation = await versions.operation(f.workspace, f.plan.requestId, history.head!), step = operation.steps.find(row => row.kind === 'components')!;
  assert(step.kind === 'components' && step.done); const child = await f.library.installation(f.workspace, step.done.requestId);
  assert.equal(child.parentInstallation!.requestId, f.plan.requestId); assert.deepEqual(Object.keys(child.agents), ['analyst']); assert(!child.agents.researcher);
  const roles = await f.runtime.assistants.list(f.workspace), analyst = roles.find(role => role.id === child.agents.analyst!.id)!;
  assert.equal(roles.length, 4); assert.deepEqual(analyst.tools, ['read']); assert.equal((await f.runtime.listRooms()).length, 2);
  const room = await f.runtime.roomDetails(child.rooms!.delivery!.id); assert.equal(room.members[0]!.id, original.agents.researcher!.id); assert.equal(room.members[0]!.revision, 2); assert.equal(room.members[1]!.id, analyst.id);
  const rule = (await f.runtime.routines.list())[0]!; assert.equal(rule.status, 'paused'); assert.equal(rule.room!.id, room.id); assert.equal(rule.room!.memberId, analyst.id);
  const connection = (await f.runtime.mcp.list())[0]!; assert.equal(connection.enabled, false); assert.deepEqual(connection.allowedTools, []);
  assert.equal((await f.library.installed(f.workspace)).length, 1); assert(history.components.agents.includes('analyst')); assert(history.components.presets.includes('verifier'));
  const rollback = await versions.preview(f.workspace, f.plan.requestId, { direction: 'rollback' });
  await versions.apply(f.workspace, f.plan.requestId, { ...rollback.target, revision: rollback.revision, previewDigest: rollback.previewDigest, requestId: 'rollback-component-fields' });
  assert.equal((await f.runtime.assistants.list(f.workspace)).length, 4); assert.equal((await f.runtime.routines.list())[0]!.status, 'paused');
  const later = structuredClone(release); later.package.release = '2.1.0'; later.package.agents.find(role => role.key === 'analyst')!.soul = 'Analyze revised original evidence.';
  const laterSource = join(f.directory, 'component-later'); writeFolder(laterSource, writeShareFolder(later, 'department'));
  const next = f.library.preview(laterSource); await f.library.add('component-later', { folder: laterSource, digest: next.digest });
  const laterPreview = await versions.preview(f.workspace, f.plan.requestId, { direction: 'upgrade', slug: 'component-later', digest: next.digest });
  await versions.apply(f.workspace, f.plan.requestId, { ...laterPreview.target, revision: laterPreview.revision, previewDigest: laterPreview.previewDigest, requestId: 'later-managed-component-update' });
  assert.equal((await f.runtime.assistants.get(analyst.id)).instructions, 'Analyze revised original evidence.');
  assert.equal((await f.library.installation(f.workspace, f.plan.requestId)).agents.researcher!.revision, 1); assert.equal(f.generations(), 0);
});

test('an omitted template team can be added later with the original assistants and no duplicate profiles', async t => {
  const f = await installFixture(t), { team: _team, ...plan } = f.plan;
  const installed = await f.library.install('portable-research', plan, f.runtime), versions = new TemplateVersions(f.settings.dataDir, f.library, f.runtime);
  const selection = { agents: [], presets: [], skills: [], playbooks: [], rooms: [], routines: [], connections: [] };
  const options = await versions.additionOptions(f.workspace, plan.requestId, { slug: 'portable-research', digest: plan.digest, selection, team: { members: ['researcher', 'reviewer'] } });
  assert.deepEqual(options.selection.agents, []); assert.deepEqual(options.reused.agents, ['researcher', 'reviewer']);
  const preview = await versions.preview(f.workspace, plan.requestId, { direction: 'upgrade', slug: 'portable-research', digest: plan.digest, additions: { team: { title: 'Explicit late team', members: ['researcher', 'reviewer'] } } });
  await versions.apply(f.workspace, plan.requestId, { ...preview.target, revision: preview.revision, previewDigest: preview.previewDigest, requestId: 'late-original-team' });
  const room = (await f.runtime.listRooms())[0]!; assert.equal(room.title, 'Explicit late team');
  assert.deepEqual(room.members.map(member => member.id), [installed.agents.researcher!.id, installed.agents.reviewer!.id]);
  assert.equal((await f.runtime.assistants.list(f.workspace)).length, 2); assert.equal((await versions.history(f.workspace, plan.requestId)).hasTemplateTeam, true); assert.equal(f.generations(), 0);
});

test('explicit template seed selection creates only private source-grounded memory and resumes a lost import receipt', async t => {
  const home = await mkdtemp(join(tmpdir(), 'kada-template-memory-home-')), f = await installFixture(t, home); t.after(() => rm(home, { recursive: true, force: true }));
  const release = structuredClone((await f.library.read('portable-research')).document);
  release.package.agents[0]!.seed = { memory: { 'MEMORY.md': '# Starter knowledge\n\nTEMPLATE_PRIVATE_KNOWLEDGE_29\n\n```ts\nconst TEMPLATE_CODE_34 = 1;\n```' } };
  const source = join(f.directory, 'seed-source'); writeFolder(source, writeShareFolder(release, 'department'));
  const snapshot = f.library.preview(source); await f.library.add('seed-research', { folder: source, digest: snapshot.digest });
  const plan = { ...f.plan, digest: snapshot.digest, agents: [{ ...f.plan.agents[0]!, tools: ['read', 'user_memory_search'], memoryScope: 'isolated', seedMemory: true }, f.plan.agents[1]!] };
  const seed = f.runtime.importAssistantSeed.bind(f.runtime); let interrupted = false;
  const mock = t.mock.method(f.runtime, 'importAssistantSeed', async (...args: Parameters<typeof seed>) => { const result = await seed(...args); if (!interrupted) { interrupted = true; throw new Error('Synthetic lost seed import response.'); } return result; });
  await assert.rejects(f.library.install('seed-research', plan, f.runtime), /incomplete/); mock.mock.restore();
  const installed = await f.library.install('seed-research', plan, f.runtime), role = installed.agents.researcher!;
  assert.equal(installed.status, 'complete'); assert.equal(installed.notInstalled.seedMemories, 0); assert(installed.seedMemories!['agent:researcher']!.sourceIds.length > 0);
  assert.equal((await f.runtime.assistants.get(role.id)).memoryScope, 'isolated'); assert.equal((await f.runtime.assistants.list(f.workspace)).length, 2);
  const memory = await f.runtime.localMemory(f.workspace, role.id); assert(memory.facts.some(fact => fact.text.includes('const TEMPLATE_CODE_34 = 1')));
  assert(!(await f.runtime.localMemory(f.workspace)).facts.some(fact => fact.text.includes('TEMPLATE_PRIVATE_KNOWLEDGE_29')));
  assert(!(await f.runtime.localMemory(f.workspace, installed.agents.reviewer!.id)).facts.some(fact => fact.text.includes('TEMPLATE_PRIVATE_KNOWLEDGE_29')));
  assert.deepEqual(await f.library.install('seed-research', plan, f.runtime), installed); assert.equal(f.generations(), 0);
});

test('explicit selected template installation creates native roles, pinned Skills and the original team without a model turn; replay never reinstalls', async t => {
  const f = await installFixture(t), result = await f.library.install('portable-research', f.plan, f.runtime);
  assert.equal(result.status, 'complete'); assert.equal(Object.keys(result.agents).length, 2); assert.equal(f.generations(), 0);
  const role = await f.runtime.assistants.get(result.agents.researcher!.id);
  assert.deepEqual(role.tools, ['read']); assert.deepEqual(role.skills, [result.skills['portable-evidence']]); assert.equal(role.model, null); assert.equal(role.project, f.workspace);
  const team = await f.runtime.metadata(result.team!.id); assert(team.room);
  assert.deepEqual(new Set(team.room.members.map(member => member.id)), new Set(Object.values(result.agents).map(role => role.id)));
  assert.deepEqual(await f.library.install('portable-research', f.plan, f.runtime), result);
  assert.deepEqual(await f.library.installation(f.workspace, f.plan.requestId), result);
  assert.equal((await f.runtime.assistants.list(f.workspace)).length, 2);
  await assert.rejects(f.library.install('portable-research', { ...f.plan, agents: [{ ...f.plan.agents[0]!, tools: ['write'] }, f.plan.agents[1]!] }, f.runtime), { status: 409 });
  await f.library.remove('portable-research', { digest: f.plan.digest });
  assert.deepEqual(await f.library.install('portable-research', f.plan, f.runtime), result);
  await assert.rejects(f.library.install('portable-research', { ...f.plan, requestId: 'later-after-withdrawal' }, f.runtime), { status: 404 });
});

test('an interrupted role creation resumes through the existing native creation receipt without duplicates or deleting installed state', async t => {
  const f = await installFixture(t), create = f.runtime.assistants.create.bind(f.runtime.assistants);
  const interrupted = t.mock.method(f.runtime.assistants, 'create', async (...args: Parameters<typeof create>) => {
    await create(...args); throw new Error('Synthetic interruption after native role commit.');
  });
  await assert.rejects(f.library.install('portable-research', f.plan, f.runtime), /incomplete/); interrupted.mock.restore();
  const pending = await f.library.installation(f.workspace, f.plan.requestId); assert.equal(pending.status, 'pending'); assert(!pending.team);
  const original = await f.runtime.assistants.list(f.workspace); assert.equal(original.length, 1);
  const completed = await f.library.install('portable-research', f.plan, f.runtime);
  assert.equal(completed.status, 'complete'); assert.equal(completed.agents.researcher!.id, original[0]!.id);
  assert.equal((await f.runtime.assistants.list(f.workspace)).length, 2); assert.equal(f.generations(), 0);
});

test('reviewed Skill source bytes are rechecked by the native import before any Skill or role is published', async t => {
  const f = await installFixture(t), original = f.runtime.importSkill.bind(f.runtime);
  t.mock.method(f.runtime, 'importSkill', async (...args: Parameters<typeof original>) => {
    await writeFile(join(f.workspace, args[1], 'references/guide.txt'), 'Changed after preflight.\n');
    return original(...args);
  });
  await assert.rejects(f.library.install('portable-research', f.plan, f.runtime), /original Skill source changed/);
  assert.equal((await f.runtime.assistants.list(f.workspace)).length, 0);
  assert(!(await f.runtime.skillCatalog(f.workspace)).some(skill => skill.name === 'portable-evidence'));
  assert.equal((await f.library.installation(f.workspace, f.plan.requestId)).status, 'pending');
});
