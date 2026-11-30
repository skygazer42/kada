// G07 cases are prepared for unified acceptance; no live website is used here.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BrowserLogins, type BrowserLoginBinding } from '../src/browser-logins.js';
import { WindowsCredentialProtection } from '../src/windows-credential-protection.js';
import { fillAgentBrowserLogin, guardAgentBrowserLogin, ProtectedBrowserObservationError } from '../src/agent-browser-login.js';

test('the existing browser auth CLI receives a password only through stdin and always removes its own transient profile', async () => {
  const calls: { args: string[]; stdin?: string }[] = [], password = '--SYNTHETIC_PRIVATE_PASSWORD_57 ';
  const scope = { command: 'synthetic-browser', url: 'http://127.0.0.1:48731/', session: 'login_test' };
  const run = async (args: string[], stdin?: string) => {
    calls.push({ args, stdin });
    return args[0] === 'eval' ? { success: true, data: { result: { cleared: true, allowed: true } } } : { success: true };
  };
  assert.deepEqual(await fillAgentBrowserLogin(scope, { origin: 'http://127.0.0.1:48731', username: 'synthetic-user', password, operationId: 'a'.repeat(64) }, undefined, run), { ok: true });
  assert(calls[0]!.args.includes('--password-stdin')); assert.equal(calls[0]!.stdin, password + '\n');
  assert(calls.find(row => row.args[1] === 'login')!.args.includes('--no-navigate'));
  assert(calls.some(row => row.args[1] === 'delete'));
  assert(!JSON.stringify(calls.map(row => row.args)).includes(password));
  assert(!calls.filter(row => row.args[0] === 'eval').some(row => row.stdin?.includes(password)));
  calls.length = 0;
  await assert.rejects(fillAgentBrowserLogin(scope, { origin: 'http://127.0.0.1:48732', username: 'synthetic-user', password, operationId: 'a'.repeat(64) }, undefined, run), /origin/);
  assert.equal(calls.length, 0);
  await assert.rejects(guardAgentBrowserLogin(scope, undefined, async () => ({ success: true, data: { result: { allowed: false, reason: 'password' } } })), /Protected login fields/);
  await assert.rejects(guardAgentBrowserLogin(scope, undefined, async () => ({ success: true, data: { result: { allowed: false, reason: 'origin' } } })), error => error instanceof ProtectedBrowserObservationError && error.reason === 'origin');
  await assert.rejects(guardAgentBrowserLogin(scope, undefined, async () => ({ success: false })), error => !(error instanceof ProtectedBrowserObservationError));
});

test('failed auth still deletes the transient record and runs the fixed non-secret cleanup', async () => {
  const seen: string[][] = [];
  await assert.rejects(fillAgentBrowserLogin({ command: 'synthetic-browser', url: 'http://127.0.0.1:48731/', session: 'login_test' }, {
    origin: 'http://127.0.0.1:48731', username: 'synthetic-user', password: 'SYNTHETIC_ONLY_28', operationId: 'b'.repeat(64),
  }, undefined, async args => {
    seen.push(args);
    if (args[1] === 'login') return { success: false, error: 'Synthetic failed form.' };
    return args[0] === 'eval' ? { success: true, data: { result: { cleared: true } } } : { success: true };
  }), /unresolved/);
  assert(seen.some(args => args[1] === 'delete')); assert(seen.some(args => args[0] === 'eval'));
});

test('saved login storage is protected, profile/origin bound and does not resend an unknown original fill after rotation', { skip: process.platform !== 'win32' }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'kada-saved-login-')); t.after(() => rm(root, { recursive: true, force: true }));
  const logins = new BrowserLogins(root), password = 'SYNTHETIC_PRIVATE_LOGIN_73';
  const setting = { name: 'local-login', origin: 'http://127.0.0.1:48731', browserProfile: null, username: 'synthetic-user', password, expectedRevision: 0, requestId: 'save-original' };
  const saved = await logins.save(root, setting);
  assert(!JSON.stringify(saved).includes(password)); assert(!JSON.stringify(await logins.list(root)).includes('synthetic-user'));
  const bytes = await readFile(join(root, 'browser-logins/items.json'), 'utf8'); assert(!bytes.includes(password));
  const file = JSON.parse(bytes); assert.equal(file.protection, 'windows-dpapi');
  await assert.rejects(new WindowsCredentialProtection().open(file));
  assert.deepEqual(await logins.save(root, setting), saved);
  const binding: BrowserLoginBinding = { taskId: randomUUID(), questionId: '17', browserDriver: 'a'.repeat(64), browserSession: 'login_test', browserProfile: null, origin: setting.origin };
  let attempts = 0;
  await assert.rejects(logins.fill(root, { name: saved.name, revision: 1, requestId: 'wrong-origin' }, { ...binding, origin: 'http://127.0.0.1:48732' }, async () => { attempts++; return { ok: true }; }), { status: 409 });
  assert.equal(attempts, 0);
  const input = { name: saved.name, revision: 1, requestId: 'original-fill' };
  const unknown = await logins.fill(root, input, binding, async value => { attempts++; assert.equal(value.password, password); throw new Error('Synthetic lost response ' + password); });
  assert.equal(unknown.state, 'unknown'); assert(!JSON.stringify(unknown).includes(password));
  await logins.save(root, { ...setting, password: 'SYNTHETIC_ROTATED_29', expectedRevision: 1, requestId: 'rotate-login' });
  assert.deepEqual(await logins.fill(root, input, binding, async () => { attempts++; return { ok: true }; }), unknown); assert.equal(attempts, 1);
  assert.deepEqual(await logins.receipt(root, input.requestId), unknown);
  await logins.remove(root, { name: saved.name, revision: 2 }); assert.deepEqual(await logins.list(root), []);
});
