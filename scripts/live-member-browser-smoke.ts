import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall, type TranscriptContext } from '@earendil-works/pi-ai';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { ComputerBridge } from '../src/computer.js';
import { LocalRuntime } from '../src/runtime.js';
import { until } from '../test/helpers.js';
import { agentBrowserArguments, type AgentBrowserScope } from './agent-browser-stdio.js';

const { values } = parseArgs({ options: { command: { type: 'string' } } });
const command = values.command ?? process.env.AGENT_BROWSER_COMMAND ?? 'agent-browser';
const execute = promisify(execFile), deadline = AbortSignal.timeout(360_000);
const sourceCommit = (await execute('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 5000, windowsHide: true })).stdout.trim();
const sourceOverlay = (await execute('git', ['diff', 'HEAD', '--', 'src'], { encoding: 'utf8', timeout: 5000, windowsHide: true })).stdout;
const directory = resolve('.harness', 'member-browser-live-' + randomUUID().slice(0, 12));
await mkdir(join(directory, 'workspace'), { recursive: true });
const runId = 'kada-member-' + randomUUID().slice(0, 12);
type Page = { label: string; verified: boolean; code: string; applied: number; phase: string; events: { kind: string; phase: string }[];
  server: Server; scope: AgentBrowserScope; driver: { command: string; args: string[]; env: { AGENT_BROWSER_SESSION: string }; tools: string[]; observationTools: string[] } };
const pages: Page[] = [], profiles = new Map<string, ComputerBridge>(), codes: string[] = [];
let runtime: LocalRuntime | undefined, stage = 'setup';
const proof: Record<string, unknown> = {};
const listen = async (server: Server) => {
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return (server.address() as { port: number }).port;
};
function reset(page: Page, phase: string) { page.phase = phase; page.verified = false; page.code = 'SYNTHETIC-' + randomUUID(); codes.push(page.code); }
async function operator(page: Page, name: string, args: Record<string, unknown> = {}, signal = deadline) {
  return (await execute(command, agentBrowserArguments(page.scope, name, args), { encoding: 'utf8', shell: false, windowsHide: true, timeout: 30_000, maxBuffer: 512_000, signal })).stdout;
}
function ref(snapshot: string, role: string, label: string) {
  const line = snapshot.split('\n').find(line => line.includes(role + ' "' + label + '"'));
  const found = line && /\bref=(@?e\d+)\b/.exec(line)?.[1];
  assert(found, 'Expected control in the latest real snapshot: ' + label);
  return found.startsWith('@') ? found : '@' + found;
}
async function verify(page: Page) {
  assert.equal(profiles.get(page.label.toLowerCase())!.status().mode, 'user');
  let snapshot = await operator(page, 'agent_browser_snapshot', { interactive: false });
  await operator(page, 'agent_browser_fill', { selector: ref(snapshot, 'textbox', 'Confirmation code'), text: page.code });
  snapshot = await operator(page, 'agent_browser_snapshot');
  await operator(page, 'agent_browser_click', { selector: ref(snapshot, 'button', 'Verify ' + page.label) });
  await until(async () => page.verified, Boolean, 20_000);
  snapshot = await operator(page, 'agent_browser_snapshot', { interactive: false });
  assert(snapshot.includes(page.label + ' verified'));
  assert(!snapshot.includes(page.code), 'Synthetic private code must disappear before returning the browser.');
}
const snapshotName = 'computer_0_agent_browser_snapshot', clickName = 'computer_2_agent_browser_click';
const call = (name: string, args: Parameters<typeof fauxToolCall>[1] = {}) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const models = createModels(), provider = fauxProvider({ provider: 'real-member-browser-proof', models: [{ id: 'scripted' }] });
let alphaRole!: { id: string; revision: number }, betaRole!: { id: string; revision: number }, probeRole!: { id: string; revision: number }, stopRole!: { id: string; revision: number };
let busyRejected = false, queuedRead = false;
function respond(transcript: TranscriptContext) {
  const system = JSON.stringify(transcript.messages.filter(message => message.role === 'system'));
  const last = transcript.messages.findLastIndex(message => message.role === 'user'), input = String(transcript.messages[last]?.content);
  const results = transcript.messages.slice(last).filter(message => message.role === 'toolResult');
  const reportCount = transcript.messages.filter(message => message.role === 'user' && String(message.content).startsWith('ASSISTANT_REPORT ')).length;
  for (const code of codes) assert(!JSON.stringify(transcript.messages).includes(code), 'Private synthetic code entered a model transcript.');
  if (system.includes('REAL_BROWSER_PROBE_19')) {
    const result = results.find(result => result.toolName === 'computer_begin');
    if (!result) return call('computer_begin');
    assert.equal(result.isError, true); assert.match(JSON.stringify(result), /another task/);
    busyRejected = true; return fauxAssistantMessage('Original Alpha workflow stayed exclusive.');
  }
  const profile = system.includes('REAL_BROWSER_ALPHA_31') || system.includes('REAL_BROWSER_STOP_63') ? 'alpha'
    : system.includes('REAL_BROWSER_BETA_47') ? 'beta' : undefined;
  if (profile) {
    assert(results.every(result => !result.isError), JSON.stringify(results));
    const group = input.startsWith('{'), json = group ? JSON.parse(input) : undefined;
    const returned = group ? json.type === 'browser_step' : input.startsWith('ASSISTANT_BROWSER_STEP ');
    const stop = system.includes('REAL_BROWSER_STOP_63');
    if (stop) assert(!returned, 'Stopped original browser work must never receive continuation.');
    if (!results.some(result => result.toolName === 'computer_begin')) return call('computer_begin');
    const snapshots = results.filter(result => result.toolName === snapshotName);
    if (!snapshots.length) return call(snapshotName, { interactive: false });
    const observed = snapshots.at(-1)!.content.filter(block => block.type === 'text').map(block => block.text).join('\n');
    const label = profile === 'alpha' ? 'Alpha' : 'Beta';
    assert(observed.includes(label + ' fixture'), 'A member observed another browser profile.');
    if (group && (json.message === 'Queued inspect only' || json.message === 'Regrant inspect only')) {
      assert(observed.includes('Applied: 2'), 'Queued message ran before the original browser stage completed.');
      if (!results.some(result => result.toolName === 'computer_end')) return call('computer_end');
      if (json.message === 'Queued inspect only') queuedRead = true;
      return fauxAssistantMessage(json.message === 'Queued inspect only' ? 'Queued browser inspection completed.' : 'Regranted browser executor checked.');
    }
    if ((!group || profile === 'alpha') && !returned) return call('computer_request_sign_in', { step: 'verification' });
    assert(observed.includes(label + ' verified'));
    if (!results.some(result => result.toolName === clickName)) return call(clickName, { selector: ref(observed, 'button', 'Apply ' + label) });
    if (snapshots.length < 2) return call(snapshotName, { interactive: false });
    assert(observed.includes('Applied: ' + (group ? 2 : 1)));
    if (!results.some(result => result.toolName === 'computer_end')) return call('computer_end');
    if (group && profile === 'alpha') return call('room_handoff', { member_id: betaRole.id, message: 'Complete Beta review in your own browser.' });
    return fauxAssistantMessage(group ? 'Group browser review completed.' : label + ' original browser work completed.');
  }
  const source = transcript.messages.filter(message => message.role === 'user').map(message => String(message.content)).join('\n');
  const probe = source.includes('LIVE_PROBE_GOAL'), stop = source.includes('LIVE_STOP_GOAL');
  if (reportCount >= (probe || stop ? 1 : 2)) return call('task_submit', { summary: 'Collected the original browser work receipts.', artifacts: [] });
  if (input.startsWith('ASSISTANT_QUESTION ') || reportCount || results.some(result => result.toolName === 'assistant_assign')) return fauxAssistantMessage('Waiting for original browser work and protected owner input.');
  const roles = probe ? [probeRole] : stop ? [stopRole] : [alphaRole, betaRole];
  return fauxAssistantMessage(roles.map(assistant => fauxToolCall('assistant_assign', { assistant, instructions: 'Use only your original selected browser and protected owner question.' })), { stopReason: 'toolUse' });
}
provider.setResponses(Array.from({ length: 160 }, () => respond)); models.setProvider(provider.provider);
const config = { dataDir: join(directory, 'data'), port: 4317, model: { provider: provider.provider.id, modelId: 'scripted' }, maxSubagents: 2,
  maxDurationMs: 180_000, review: false, discovery: false, web: false };
try {
  proof.cliVersion = (await execute(command, ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true })).stdout.trim();
  for (const label of ['Alpha', 'Beta']) {
    const state = { label, verified: false, code: '', applied: 0, phase: 'members', events: [] as Page['events'] };
    const server = createServer(async (request, response) => {
      try {
        if (request.method === 'POST') {
          const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
          if (request.url === '/verify' && new URLSearchParams(Buffer.concat(chunks).toString()).get('code') === state.code) {
            state.verified = true; state.events.push({ kind: 'verified', phase: state.phase });
          } else if (request.url === '/apply' && state.verified) { state.applied++; state.events.push({ kind: 'applied', phase: state.phase }); }
          else { response.writeHead(400).end('Invalid synthetic operation'); return; }
          response.writeHead(303, { Location: '/' }).end(); return;
        }
        if (request.url !== '/') { response.writeHead(404).end(); return; }
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${label} fixture</title><style>body{font:20px system-ui;max-width:700px;margin:70px auto;background:#f4f6f8;color:#182630}button,input{font:inherit;padding:10px;margin:8px 0}label{display:block}</style><h1>${label} fixture</h1><p>Applied: ${state.applied}</p>${state.verified
          ? `<p>${label} verified</p><form method="post" action="/apply"><button>Apply ${label}</button></form>`
          : `<p>${label} requires local verification</p><form method="post" action="/verify"><label>Confirmation code<input name="code" autocomplete="off"></label><button>Verify ${label}</button></form>`}</html>`);
      } catch { response.writeHead(500).end('Synthetic fixture failed'); }
    });
    const url = 'http://127.0.0.1:' + await listen(server) + '/', session = runId + '-' + label.toLowerCase();
    const scope = { command, url, session, screenshot: join(directory, label.toLowerCase() + '.png') };
    const driver = { command: process.execPath, args: ['--import', 'tsx', fileURLToPath(new URL('./agent-browser-stdio.ts', import.meta.url)), command, url, session, scope.screenshot],
      env: { AGENT_BROWSER_SESSION: session }, tools: ['agent_browser_snapshot', 'agent_browser_fill', 'agent_browser_click'], observationTools: ['agent_browser_snapshot'] };
    const page: Page = Object.assign(state, { server, scope, driver }); pages.push(page); reset(page, 'members');
    await operator(page, 'agent_browser_open', { url });
    const bridge = new ComputerBridge(true); await bridge.connect(driver); profiles.set(label.toLowerCase(), bridge);
  }
  const [alpha, beta] = pages as [Page, Page];
  runtime = new LocalRuntime(config, { models, browserProfiles: profiles });
  const tools = ['computer_begin', snapshotName, clickName, 'computer_end', 'computer_request_sign_in'];
  const define = async (name: string, instructions: string, profile: string, scope = tools) => {
    const role = await runtime!.assistants.create({ workspace: join(directory, 'workspace'), name, instructions, browserProfile: profile, tools: scope });
    return { id: role.id, revision: role.revision };
  };
  alphaRole = await define('Alpha', 'REAL_BROWSER_ALPHA_31', 'alpha', [...tools, 'room_handoff']);
  betaRole = await define('Beta', 'REAL_BROWSER_BETA_47', 'beta');
  probeRole = await define('Probe', 'REAL_BROWSER_PROBE_19', 'alpha', ['computer_begin', snapshotName]);
  stopRole = await define('Stop', 'REAL_BROWSER_STOP_63', 'alpha');
  stage = 'member independent profiles'; console.log(stage);
  const main = await runtime.create('LIVE_MAIN: complete both original browser workflows.', join(directory, 'workspace'), [], { browserProfile: 'alpha', collaborators: [alphaRole, betaRole] });
  const pending = await until(() => runtime!.status(main.id), row => row.assistantWork.length === 2 && row.assistantWork.every(work => work.questions.length === 1), 120_000);
  const a = pending.assistantWork.find(work => work.assistant.id === alphaRole.id)!, b = pending.assistantWork.find(work => work.assistant.id === betaRole.id)!;
  const questionA = a.questions[0]!, questionB = b.questions[0]!;
  const probe = await runtime.create('LIVE_PROBE_GOAL: check the existing Alpha workflow lease.', join(directory, 'workspace'), [], { browserProfile: 'alpha', collaborators: [probeRole] });
  await until(() => runtime!.status(probe.id), row => row.status === 'completed', 60_000); assert(busyRejected);
  assert.equal(alpha.applied, 0); assert.equal(beta.applied, 0);
  await runtime.assistantBrowserSignIn(main.id, a.id, questionA.id, 'takeover'); await verify(alpha);
  await runtime.assistantBrowserSignIn(main.id, b.id, questionB.id, 'takeover'); await verify(beta);
  await runtime.assistantBrowserSignIn(main.id, b.id, questionB.id, 'continue');
  await until(async () => beta.applied, value => value === 1, 60_000); assert.equal(profiles.get('alpha')!.status().mode, 'user');
  await runtime.assistants.update(alphaRole.id, { revision: 1, browserProfile: 'beta' });
  await runtime.close(); await profiles.get('alpha')!.close();
  const replacement = new ComputerBridge(true); await replacement.connect(alpha.driver); profiles.set('alpha', replacement);
  runtime = new LocalRuntime(config, { models, browserProfiles: profiles }); await runtime.recover();
  assert.equal(replacement.status().mode, 'user');
  assert.equal((await runtime.assistantResult(main.id, a.id)).questions[0]?.id, questionA.id);
  await runtime.assistantBrowserSignIn(main.id, a.id, questionA.id, 'continue');
  const mainDone = await until(() => runtime!.status(main.id), row => row.status === 'completed', 90_000);
  assert.equal(mainDone.deadlineAt, pending.deadlineAt); assert.equal(alpha.applied, 1); assert.equal(beta.applied, 1);
  proof.memberProfiles = { differentProfiles: true, sameProfileLeaseRejected: busyRejected, betaFinishedWhileAlphaUserHeld: true, originalAlphaQuestionAfterRestart: true,
    taskId: main.id, workIds: [a.id, b.id], originalDeadline: pending.deadlineAt, applied: [alpha.applied, beta.applied] };
  stage = 'room private turn and queue'; console.log(stage);
  alphaRole = { ...alphaRole, revision: (await runtime.assistants.update(alphaRole.id, { revision: 2, browserProfile: 'alpha' })).revision };
  reset(alpha, 'room'); beta.phase = 'room'; await operator(alpha, 'agent_browser_open', { url: alpha.scope.url });
  const room = await runtime.createRoom({ workspace: join(directory, 'workspace'), title: 'Real browser room', members: [alphaRole, betaRole] });
  await runtime.sendRoomMessage(room.id, { memberId: alphaRole.id, message: 'Finish the Alpha browser step then hand off to Beta.', requestId: 'real-browser-turn' });
  const rq = (await until(() => runtime!.roomBrowserQuestions(room.id), rows => rows.length === 1, 90_000))[0]!;
  await runtime.sendRoomMessage(room.id, { memberId: betaRole.id, message: 'Queued inspect only', requestId: 'real-queued-turn' });
  assert.equal(beta.applied, 1); assert.equal(queuedRead, false);
  await runtime.roomBrowserSignIn(room.id, rq.turnId, rq.questionId, 'takeover'); await verify(alpha);
  await runtime.assistants.update(alphaRole.id, { revision: alphaRole.revision, browserProfile: 'beta' });
  await runtime.close(); await profiles.get('alpha')!.close();
  const roomReplacement = new ComputerBridge(true); await roomReplacement.connect(alpha.driver); profiles.set('alpha', roomReplacement);
  runtime = new LocalRuntime(config, { models, browserProfiles: profiles }); await runtime.recover();
  assert.equal(roomReplacement.status().mode, 'user');
  assert.equal((await runtime.roomBrowserQuestions(room.id))[0]?.questionId, rq.questionId);
  await runtime.roomBrowserSignIn(room.id, rq.turnId, rq.questionId, 'continue');
  const roomDone = await until(() => runtime!.roomDetails(room.id), view => view.active === null && view.messages.at(-1)?.text === 'Queued browser inspection completed.', 90_000);
  assert(queuedRead); assert.equal(alpha.applied, 2); assert.equal(beta.applied, 2);
  assert.equal(roomDone.messages.filter(message => message.role === 'handoff').length, 1);
  assert.doesNotMatch(JSON.stringify(roomDone), /Confirmation code|requires local verification|browserSignIn/);
  proof.room = { roomId: room.id, originalTurn: rq.turnId, originalQuestion: rq.questionId, privateQuestionKeptAfterRestart: true,
    handoffs: 1, queuedMessageRanAfterOriginal: queuedRead, applied: [alpha.applied, beta.applied] };
  stage = 'regranted room executor'; console.log(stage);
  await runtime.updateRoom(room.id, { revision: 1, members: [alphaRole, probeRole] });
  await profiles.get('beta')!.close(); await operator(beta, 'agent_browser_close');
  const previousSession = beta.scope.session;
  beta.scope.session = runId + '-beta-regrant';
  beta.driver.env.AGENT_BROWSER_SESSION = beta.scope.session;
  beta.driver.args = ['--import', 'tsx', fileURLToPath(new URL('./agent-browser-stdio.ts', import.meta.url)), command, beta.scope.url, beta.scope.session, beta.scope.screenshot];
  await operator(beta, 'agent_browser_open', { url: beta.scope.url });
  const regranted = new ComputerBridge(true); await regranted.connect(beta.driver); profiles.set('beta', regranted);
  await runtime.updateRoom(room.id, { revision: 2, members: [alphaRole, betaRole] });
  assert.notEqual(previousSession, (await runtime.metadata(room.id)).room?.[1]?.browser?.session);
  await runtime.sendRoomMessage(room.id, { memberId: betaRole.id, message: 'Regrant inspect only', requestId: 'real-regranted-turn' });
  const regrantDone = await until(() => runtime!.roomDetails(room.id), view => view.active === null && view.messages.at(-1)?.text === 'Regranted browser executor checked.', 60_000);
  assert.equal(regrantDone.messages.at(-1)?.memberId, betaRole.id);
  assert.equal(beta.applied, 2);
  proof.regrant = { sameRoleRevision: betaRole.revision, newFixedSession: beta.scope.session, oldSessionClosed: true, actualExecutorObserved: true, noExtraPageEffect: true };
  stage = 'stopped original work'; console.log(stage);
  reset(alpha, 'stop'); await operator(alpha, 'agent_browser_open', { url: alpha.scope.url });
  const stopped = await runtime.create('LIVE_STOP_GOAL: stop the original waiting browser work.', join(directory, 'workspace'), [], { browserProfile: 'alpha', collaborators: [stopRole] });
  const beforeStop = await until(() => runtime!.status(stopped.id), row => row.assistantWork.some(work => work.questions.length === 1), 60_000);
  const work = beforeStop.assistantWork[0]!, question = work.questions[0]!;
  await runtime.assistantBrowserSignIn(stopped.id, work.id, question.id, 'takeover');
  await runtime.stopAssignedAssistant(stopped.id, work.id, work.controlVersion, 'real-browser-stop');
  await assert.rejects(runtime.assistantBrowserSignIn(stopped.id, work.id, question.id, 'continue'), /active|budget|resume/i);
  assert.equal(profiles.get('alpha')!.status().mode, 'user');
  await runtime.cancel(stopped.id); await runtime.computerControl('return', 'alpha');
  assert.equal(alpha.applied, 2); assert.equal(beta.applied, 2);
  proof.stop = { originalWork: work.id, rejectedLateContinue: true, userControlKept: true, noExtraPageEffect: true };
  for (const page of pages) await operator(page, 'agent_browser_screenshot');
  for (const active of runtime['active'].values()) {
    const conversations = await active.storage.scanConversations({}, 100, undefined, context);
    assert.equal(conversations.next, undefined, 'Increase the explicit synthetic history inspection bound.');
    for (const conversation of conversations.items) {
      const entries = await active.storage.scanEntries({ conversationId: conversation.id }, 100, undefined, context);
      assert.equal(entries.next, undefined, 'Increase the explicit synthetic entry inspection bound.');
      const text = JSON.stringify(entries.items); for (const code of codes) assert(!text.includes(code), 'Private synthetic code entered persisted Pi history.');
    }
  }
  proof.codesAbsentFromModelAndPiHistory = true;
  proof.finalPageEvents = pages.map(({ label, applied, events }) => ({ label, applied, events }));
  proof.screenshots = pages.map(page => page.scope.screenshot);
  stage = 'passed';
} catch (error) {
  process.exitCode = 1;
  proof.failure = error instanceof Error ? error.message : String(error);
  console.error('Real member browser smoke failed at ' + stage + ': ' + proof.failure);
} finally {
  await runtime?.close();
  for (const bridge of profiles.values()) await bridge.close();
  const cleanup: { label: string; closed: boolean }[] = [];
  for (const page of pages) {
    try { await operator(page, 'agent_browser_close', {}, AbortSignal.timeout(20_000)); cleanup.push({ label: page.label, closed: true }); }
    catch { cleanup.push({ label: page.label, closed: false }); process.exitCode = 1; }
    page.server.closeAllConnections(); await new Promise<void>(resolve => page.server.close(() => resolve()));
  }
  const report = { at: new Date().toISOString(), stage, passed: stage === 'passed' && cleanup.every(item => item.closed), realDriver: true,
    modelKind: 'scripted native Pi provider', localSyntheticPagesOnly: true, sourceBaseCommit: sourceCommit,
    productionOverlaySha256: sourceOverlay ? createHash('sha256').update(sourceOverlay).digest('hex') : null, proof, cleanup,
    limits: ['No live model intelligence or cost comparison', 'No third-party account or real credential', 'Native devices and cross-host execution remain outside this acceptance'] };
  await writeFile(join(directory, 'result.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('Evidence: ' + join(directory, 'result.json'));
}
