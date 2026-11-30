import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import { SubscriptionError } from './app-event-subscriptions.js';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import { eventType } from './ports/app-event-catalog.js';
import { subscriptionDocument } from './subscription-page.js';
import { Workspace } from './workspace.js';

const eventRule = z.object({ requestId: z.string().uuid(), action: z.enum(['notify', 'task']), objective: z.string().trim().min(1).max(16000),
  equals:z.record(z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),z.union([z.string().max(1024),z.number(),z.boolean(),z.null()])).refine(value=>Object.keys(value).length>=1&&Object.keys(value).length<=32),
  assistant: z.object({ id: z.string().uuid(), revision: z.number().int().positive() }).strict().optional(),
  budget: z.object({ maxEstimatedCostUsd: z.number().positive().max(1000), maxDurationMs: z.number().int().positive().max(24 * 60 * 60_000) }).strict().optional(),
}).strict();

export function createSubscriptionAccess(runtime: LocalRuntime, origin: string, readBody: (request: IncomingMessage) => Promise<Record<string, unknown>>) {
  const prefix = '/app-subscriptions', host = new URL(origin).host, sessions = createLocalBrowserSessions(), subscriptions = runtime.appEventSubscriptions;
  async function link(input: unknown) {
    if (typeof input !== 'string' || !input) throw new SubscriptionError(400, 'Select the original project.');
    return { url: origin + prefix + '#' + sessions.ticket((await Workspace.open(input, { create: false })).root) };
  }
  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (url.pathname !== prefix && !url.pathname.startsWith(prefix + '/')) return false;
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(value)); return true;
    };
    if (req.headers.host !== host || req.headers.origin && req.headers.origin !== origin ||
      !['GET', 'HEAD'].includes(req.method ?? '') && req.headers.origin !== origin) return send(403, { error: 'Use the original local subscription page.' });
    if (url.pathname === prefix && req.method === 'GET') {
      const nonce = randomBytes(18).toString('base64url');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'` });
      res.end(subscriptionDocument(nonce)); return true;
    }
    if (url.pathname === prefix + '/session' && req.method === 'POST') {
      const token = sessions.exchange((await readBody(req)).ticket);
      return token ? send(200, { token }) : send(401, { error: 'Open event subscriptions again from the original workbench.' });
    }
    const workspace = sessions.scope(req.headers.authorization);
    if (!workspace) return send(401, { error: 'Open event subscriptions again from the original workbench.' });
    if ((await Workspace.open(workspace, { create: false })).root !== workspace) throw new SubscriptionError(409, 'The original project directory changed.');
    if (url.pathname === prefix + '/state' && req.method === 'GET') {
      const [directory, rules, assistants] = await Promise.all([subscriptions.list(), runtime.routines.list(), runtime.assistants.list(workspace)]);
      return send(200, { ...directory, workspace, rules: rules.filter(row => row.workspace === workspace && row.event?.source === 'webhook'),
        assistants: assistants.map(({ id, revision, name, tools }) => ({ id, revision, name, tools })) });
    }
    if (url.pathname === prefix + '/catalog' && req.method === 'GET') {
      const types = await subscriptions.catalog((url.searchParams.get('apps') ?? '').split(','));
      return send(200, Object.fromEntries(Object.entries(types).map(([app, value]) => [app, { ...value, types: value.types?.map(eventType) }])));
    }
    if (url.pathname === prefix + '/inventory' && req.method === 'GET') return send(200, await subscriptions.inventory());
    if (url.pathname === prefix + '/sync' && req.method === 'POST') {
      if (Object.keys(await readBody(req)).length) throw new SubscriptionError(400, 'Synchronization takes no replacement settings.');
      await subscriptions.synchronize(); return send(200, await subscriptions.list());
    }
    if (url.pathname === prefix + '/rules' && req.method === 'POST') {
      const parsed = eventRule.safeParse(await readBody(req));
      if (!parsed.success) throw new SubscriptionError(400, 'Provide the original event task, project assistant and explicit task budget.');
      const value = parsed.data;
      if (value.action === 'task' && !value.budget || value.action === 'notify' && (value.assistant || value.budget)) throw new SubscriptionError(400, 'Task events need an explicit budget; notification events do not use an assistant or task budget.');
      if (value.assistant && !(await runtime.assistants.list(workspace)).some(row => row.id === value.assistant!.id && row.revision === value.assistant!.revision)) throw new SubscriptionError(409, 'The selected project assistant changed.');
      return send(201, await runtime.routines.create({ id: 'app-event-' + value.requestId, action: value.action, objective: value.objective, workspace,
        ...(value.assistant ? { assistant: value.assistant } : {}), ...(value.budget ? { budget: value.budget } : {}),
        schedule: { kind: 'event' }, event: { source: 'webhook', type: 'app-event', equals: value.equals }, overlapPolicy: 'skip', budgetPolicy: 'pause' }));
    }
    if (url.pathname === prefix + '/subscriptions' && req.method === 'POST') return send(200, await subscriptions.save(await readBody(req)));
    const operation = /^\/app-subscriptions\/operations\/([A-Za-z0-9_-]{1,120})$/.exec(url.pathname);
    if (operation && req.method === 'GET') return send(200, await subscriptions.operation(operation[1]));
    const match = /^\/app-subscriptions\/subscriptions\/([a-f0-9-]{36})(?:\/(adopt|remove|enabled))?$/.exec(url.pathname);
    if (match) {
      if (req.method === 'GET' && !match[2]) return send(200, await subscriptions.inspect(match[1]!));
      if (req.method === 'POST' && match[2] === 'adopt') return send(200, await subscriptions.adopt(match[1]!, await readBody(req)));
      if (req.method === 'POST' && match[2] === 'remove') return send(200, await subscriptions.remove(match[1]!, await readBody(req)));
      if (req.method === 'POST' && match[2] === 'enabled') return send(200, await subscriptions.setEnabled(match[1]!, await readBody(req)));
    }
    return send(405, { error: 'This event subscription action is unavailable.' });
  }
  return { link, handle };
}
