// G13 catalogue acceptance cases; run during the final integrated phase.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TemplateLibrary } from '../src/template-library.js';
import { parsePackageDocument } from '../src/ports/openmaus-share/package-format.js';
import { normalizeShareFolder, writeShareFolder } from '../src/ports/openmaus-share/share-folder.js';
import { writeFolder } from '../src/ports/openmaus-share/folder-disk.js';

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
