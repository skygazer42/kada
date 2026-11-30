import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import { OrganizationError, type Organizations } from './organizations.js';
import type { LocalRuntime } from './runtime.js';
import type { RemoteDevices } from './remote-devices.js';
import type { TemplateLibrary } from './template-library.js';
import type { SavedPages } from './saved-pages.js';
import { organizationDocument } from './organization-page.js';
import { Workspace } from './workspace.js';

export function createOrganizationAccess(organizations: Organizations, runtime: LocalRuntime, devices: RemoteDevices,
  templates: TemplateLibrary, pages: SavedPages, origin: string, readBody: (request: IncomingMessage) => Promise<Record<string, unknown>>) {
  const prefix = '/organization-manager', host = new URL(origin).host, sessions = createLocalBrowserSessions();
  async function link(input: unknown) {
    if (typeof input !== 'string' || !input) throw new OrganizationError(400, 'Select the original project.');
    return { url: origin + prefix + '#' + sessions.ticket((await Workspace.open(input, { create: false })).root) };
  }
  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (url.pathname !== prefix && !url.pathname.startsWith(prefix + '/')) return false;
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(value)); return true;
    };
    if (req.headers.host !== host || req.headers.origin && req.headers.origin !== origin ||
      !['GET', 'HEAD'].includes(req.method ?? '') && req.headers.origin !== origin) return send(403, { error: 'Use the original local organization manager.' });
    if (url.pathname === prefix && req.method === 'GET') {
      const nonce = randomBytes(18).toString('base64url');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'` });
      res.end(organizationDocument(true, nonce)); return true;
    }
    if (url.pathname === prefix + '/session' && req.method === 'POST') {
      const token = sessions.exchange((await readBody(req)).ticket);
      return token ? send(200, { token }) : send(401, { error: 'Open organization management again from the original workbench.' });
    }
    const workspace = sessions.scope(req.headers.authorization);
    if (!workspace) return send(401, { error: 'Open organization management again from the original workbench.' });
    if ((await Workspace.open(workspace, { create: false })).root !== workspace) throw new OrganizationError(409, 'The original project directory changed.');
    if (url.pathname === prefix + '/state' && req.method === 'GET') {
      const [directory, paired, threads, rooms, work, saved, catalog] = await Promise.all([
        organizations.list(), devices.list(), runtime.list('all', workspace), runtime.listRooms(), runtime.workItems.list(workspace), pages.list(workspace), templates.list(),
      ]);
      const localRooms = (await Promise.all(rooms.filter(row => row.workspace === workspace).map(row => runtime.metadata(row.id)))).filter(row => !row.remotePolicy);
      const resources = [
        ...threads.map(row => ({ scope: 'shared-threads', id: row.id, label: row.objective })),
        ...localRooms.map(row => ({ scope: 'shared-rooms', id: row.id, label: row.objective })),
        ...work.filter(row => !row.archived).map(row => ({ scope: 'shared-work-items', id: row.id, label: row.title })),
        ...saved.filter(row => !row.archived).map(row => ({ scope: 'shared-pages', id: row.id, label: row.title })),
        ...catalog.map(row => ({ scope: 'shared-templates', id: row.slug, label: row.name })),
      ];
      return send(200, { workspace, organizations: directory, accounts: [...new Set(paired.map(row => row.accountId))], resources });
    }
    if (url.pathname === prefix + '/organizations' && req.method === 'POST') return send(201, await organizations.create(await readBody(req)));
    const operation = /^\/organization-manager(?:\/organizations\/([a-f0-9-]{36}))?\/operations\/([A-Za-z0-9_-]{1,100})$/.exec(url.pathname);
    if (operation && req.method === 'GET') return send(200, await organizations.operation(operation[1] ?? null, operation[2]));
    const access = /^\/organization-manager\/organizations\/([a-f0-9-]{36})\/access\/([A-Za-z0-9][A-Za-z0-9_-]{0,79})$/.exec(url.pathname);
    if (access && req.method === 'GET') return send(200, await organizations.accessFor(access[1]!, access[2]!));
    const match = /^\/organization-manager\/organizations\/([a-f0-9-]{36})(?:\/(changes))?$/.exec(url.pathname);
    if (match) {
      if (req.method === 'GET' && !match[2]) return send(200, await organizations.view(match[1]!));
      if (req.method === 'POST' && match[2] === 'changes') return send(200, await organizations.change(match[1]!, await readBody(req)));
    }
    return send(405, { error: 'This organization action is unavailable.' });
  }
  return { link, handle };
}
