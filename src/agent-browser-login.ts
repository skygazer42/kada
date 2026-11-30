import { execFile } from 'node:child_process';
import { z } from 'zod';
import { LOGIN_FIELD_MAX } from './ports/saved-login-origin.js';

type Scope = { command: string; url: string; session: string; loginOrigin?:string };
type Reply = { success: boolean; data?: unknown; error?: string };
type Run = (args: string[], stdin?: string) => Promise<Reply>;
const inputSchema = z.object({ origin: z.string(), username: z.string().max(LOGIN_FIELD_MAX), password: z.string().min(1).max(LOGIN_FIELD_MAX),
  operationId: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export function agentBrowserLoginOrigin(scope: Pick<Scope,'url'|'session'|'loginOrigin'>) {
  const url = URL.parse(scope.url),local=url?.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.pathname==='/'&&!url.search;
  if (!url || url.username || url.password || url.hash || !/^[A-Za-z0-9_-]{1,80}$/.test(scope.session)||
    scope.loginOrigin!==undefined&&scope.loginOrigin!==url.origin||!local&&!(url.protocol==='https:'&&scope.loginOrigin===url.origin)) throw new Error('Use the original loopback test scope, or explicitly configure this exact HTTPS login origin and isolated browser session.');
  return url.origin;
}
function executor(scope: Scope, signal?: AbortSignal): Run {
  return (args, stdin) => new Promise((resolve, reject) => {
    const child = execFile(scope.command, ['--session', scope.session, '--allowed-domains', new URL(agentBrowserLoginOrigin(scope)).hostname, '--no-webmcp', '--json', ...args],
      { windowsHide: true, shell: false, encoding: 'utf8', timeout: 30_000, maxBuffer: 128_000, signal }, (error, stdout) => {
        try {
          const parsed = z.object({ success: z.boolean(), data: z.unknown().optional(), error: z.string().optional() }).parse(JSON.parse(stdout));
          if (error && parsed.success) throw new Error('Unresolved process result.');
          resolve(parsed);
        } catch { reject(new Error('The protected browser operation outcome is unresolved.')); }
      });
    child.stdin?.on('error', () => reject(new Error('The protected browser input was interrupted.')));
    child.stdin?.end(stdin);
  });
}
const valueAt = (reply: Reply) => reply.data && typeof reply.data === 'object' ? (reply.data as { result?: unknown }).result : undefined;
export class ProtectedBrowserObservationError extends Error {
  constructor(readonly reason: 'origin' | 'password') {
    super(reason === 'origin' ? 'The browser is outside the exact configured origin. Open the configured page before reading its contents.'
      : 'Protected login fields are active. Finish the original sign-in step, or reopen the configured page before reading its contents.');
  }
}
// Original OpenMaus login-fill PAGE_HELPERS deep traversal; scripts carry no credential values.
const inputFields=`const inputs=root=>Array.from(root.querySelectorAll('input')).concat(Array.from(root.querySelectorAll('*')).flatMap(host=>host.shadowRoot?inputs(host.shadowRoot):[]));`;
const guardScript = (origin: string) => `(()=>{if(location.origin!==${JSON.stringify(origin)})return {allowed:false,reason:'origin'};${inputFields}return inputs(document).some(el=>(el.type==='password'||(el.autocomplete||'').toLowerCase().split(/\\s+/).includes('one-time-code'))&&el.value.length>0)?{allowed:false,reason:'password'}:{allowed:true}})()`;
export async function guardAgentBrowserLogin(scope: Scope, signal?: AbortSignal, run: Run = executor(scope, signal)) {
  const reply = await run(['eval', '--stdin'], guardScript(agentBrowserLoginOrigin(scope)));
  const guard = valueAt(reply);
  if (!reply.success || !guard || typeof guard !== 'object') throw new Error('The current browser protection state could not be observed.');
  const state = guard as { allowed?: unknown; reason?: unknown };
  if (state.allowed === true) return;
  if (state.allowed === false && (state.reason === 'origin' || state.reason === 'password')) throw new ProtectedBrowserObservationError(state.reason);
  throw new Error('The current browser protection state could not be observed.');
}

/** Existing agent-browser 0.38.1 owns form discovery, typing and submit; only stdin carries the password. */
export async function fillAgentBrowserLogin(scope: Scope, input: unknown, signal?: AbortSignal, run?: Run) {
  const value = inputSchema.parse(input), origin = agentBrowserLoginOrigin(scope);
  if (value.origin !== origin || /[\0\r\n]/.test(value.username + value.password)) throw new Error('The saved login does not match the exact original browser origin.');
  // shortcut: 0.38.1 can treat flag-looking operands as options; refuse rather than change the username.
  if (value.username.trimStart().startsWith('-')) throw new Error('This installed CLI cannot safely fill flag-looking usernames.');
  const profile = 'kada-login-' + value.operationId, execute = run ?? executor(scope, signal);
  await guardAgentBrowserLogin(scope,signal,execute);
  try {
    const saved = await execute(['auth', 'save', profile, '--url', scope.url, '--username', value.username, '--password-stdin'], value.password + '\n');
    if (!saved.success) throw new Error('The protected browser login could not be staged.');
    const filled = await execute(['auth', 'login', profile, '--no-navigate']);
    if (!filled.success) throw new Error('The browser login result is unresolved. Inspect the original page.');
    return { ok: true };
  } finally {
    try {
      const deleted = await (run ?? executor(scope, AbortSignal.timeout(15_000)))(['auth', 'delete', profile]);
      if (!deleted.success && deleted.error !== "Auth profile '" + profile + "' not found") throw new Error('The temporary encrypted browser login could not be removed.');
    } finally {
      // Only a fixed cleanup script is evaluated; it never carries a credential value.
      const cleared = await (run ?? executor(scope, AbortSignal.timeout(15_000)))(['eval', '--stdin'], `(()=>{if(location.origin!==${JSON.stringify(origin)})return {cleared:false};${inputFields}for(const el of inputs(document).filter(el=>el.type==='password')){el.value='';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}return {cleared:true}})()`);
      const state = valueAt(cleared);
      if (!cleared.success || !state || typeof state !== 'object' || (state as { cleared?: unknown }).cleared !== true) throw new Error('The browser changed before protected input cleanup. Inspect it before continuing.');
    }
  }
}
