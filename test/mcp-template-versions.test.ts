// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { McpTools } from '../src/mcp-tools.js';

test('native connection version receipts replay the original disabled result without replacing later owner edits', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kada-mcp-template-')), mcp = new McpTools(root);
  t.after(async () => { await mcp.close(); await rm(root, { recursive: true, force: true }); });
  await mcp.configure({ id: 'original', transport: 'http', url: 'https://example.invalid/original', headers: { Authorization: 'SYNTHETIC_TOKEN_REF' } }, 'original-template-creation');
  const before = (await mcp.templateState('original'))!;
  const input = { before, definition: { ...before.definition, url: 'https://example.invalid/revised' }, requestId: 'original-template-version' };
  const changed = await mcp.replaceTemplateConnection(input); assert.equal(changed.enabled, false); assert.deepEqual(changed.allowedTools, []); assert.notEqual(changed.revision, before.revision);
  const later = await mcp.configure({ id: 'original', transport: 'http', url: 'https://example.invalid/owner-edit' });
  assert.deepEqual(await mcp.replaceTemplateConnection(input), changed);
  assert.equal((await mcp.list())[0]!.revision, later.revision);
  await assert.rejects(mcp.replaceTemplateConnection({ ...input, definition: { ...input.definition, url: 'https://example.invalid/different' } }), { status: 409 });
  assert.equal(await mcp.templateState('original'), undefined);
});

test('native migration rejects enabled or replaced connections and preserves explicit approval requirements while resetting grants', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kada-mcp-version-authority-')), mcp = new McpTools(root);
  t.after(async () => { await mcp.close(); await rm(root, { recursive: true, force: true }); });
  await mcp.configure({ id: 'original', transport: 'sse', url: 'https://example.invalid/original' }, 'original-template-creation');
  const before = (await mcp.templateState('original'))!, file = join(root, 'mcp-connections.json');
  const rows = JSON.parse(await readFile(file, 'utf8')); rows[0].enabled = true; rows[0].allowedTools = ['write']; rows[0].approvalTools = ['write'];
  await writeFile(file, JSON.stringify(rows));
  const input = { before, definition: { ...before.definition, url: 'https://example.invalid/revised' }, requestId: 'guarded-version' };
  await assert.rejects(mcp.replaceTemplateConnection(input), { status: 409 });
  assert.equal((await mcp.list())[0]!.enabled, true);
  await mcp.disable('original');
  await assert.rejects(mcp.replaceTemplateConnection({ ...input, before: { ...before, creationRequest: 'different-creation' } }), { status: 409 });
  const changed = await mcp.replaceTemplateConnection(input);
  assert.equal(changed.enabled, false); assert.deepEqual(changed.allowedTools, []); assert.deepEqual(changed.approvalTools, ['write']);
  const stored = JSON.parse(await readFile(file, 'utf8')); assert.equal(stored.templateEdits.length, 1); assert.equal(stored.connections[0].test, undefined);
});
