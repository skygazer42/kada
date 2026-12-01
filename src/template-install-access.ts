import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import type { TemplateInstallRequests } from './template-install-requests.js';
import type { TemplateVersions } from './template-versions.js';
import type { TemplateLibrary } from './template-library.js';
import type { LocalRuntime } from './runtime.js';
import { templateInstallDocument } from './template-install-page.js';
import { ShareError } from './ports/openmaus-share/folder-disk.js';
import { Workspace } from './workspace.js';
import type { RemoteTemplateCatalog } from './remote-template-catalog.js';

export function createTemplateInstallAccess(requests: TemplateInstallRequests, versions: TemplateVersions, templates: TemplateLibrary, runtime: LocalRuntime, origin: string,
  readBody: (request: IncomingMessage) => Promise<Record<string, unknown>>,remoteCatalog?:RemoteTemplateCatalog) {
  const prefix = '/template-installs', host = new URL(origin).host, sessions = createLocalBrowserSessions();
  async function link(input: unknown) {
    if (typeof input !== 'string' || !input) throw new ShareError('Select the original installation project.');
    return { url: origin + prefix + '#' + sessions.ticket((await Workspace.open(input, { create: false })).root) };
  }
  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (url.pathname !== prefix && !url.pathname.startsWith(prefix + '/')) return false;
    const send = (status: number, value: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(value)); return true; };
    if (req.headers.host !== host || req.headers.origin && req.headers.origin !== origin || !['GET', 'HEAD'].includes(req.method ?? '') && req.headers.origin !== origin) return send(403, { error: 'Use the original local installation page.' });
    if (url.pathname === prefix && req.method === 'GET') {
      const nonce = randomBytes(18).toString('base64url');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'` });
      res.end(templateInstallDocument(true, nonce)); return true;
    }
    if (url.pathname === prefix + '/session' && req.method === 'POST') {
      const token = sessions.exchange((await readBody(req)).ticket);
      return token ? send(200, { token }) : send(401, { error: 'Open template installation again from the original workbench.' });
    }
    const workspace = sessions.scope(req.headers.authorization);
    if (!workspace) return send(401, { error: 'Open template installation again from the original workbench.' });
    if ((await Workspace.open(workspace, { create: false })).root !== workspace) throw new ShareError('The original project directory changed.', 409);
    if (url.pathname === prefix + '/state' && req.method === 'GET') {
      const [rows, skills, installed, catalog] = await Promise.all([requests.list(workspace), runtime.skillCatalog(workspace), templates.installed(workspace), templates.list()]);
      return send(200, { workspace, requests: rows, skills, installed, catalog,remoteSources:remoteCatalog?.sources()??[] });
    }
    if(remoteCatalog){
      const catalog=/^\/template-installs\/remote-catalogs\/([a-f0-9]{64})$/.exec(url.pathname);if(catalog&&req.method==='GET')return send(200,await remoteCatalog.catalog(catalog[1]!));
      if(url.pathname===prefix+'/remote-imports/preview'&&req.method==='POST')return send(200,await remoteCatalog.preview(await readBody(req)));
      if(url.pathname===prefix+'/remote-imports'&&req.method==='POST')return send(200,await remoteCatalog.import(await readBody(req),workspace));
      const receipt=/^\/template-installs\/remote-imports\/([A-Za-z0-9_-]{1,100})$/.exec(url.pathname);if(receipt&&req.method==='GET')return send(200,await remoteCatalog.receipt(workspace,receipt[1]!));
    }
    const version = /^\/template-installs\/versions\/([A-Za-z0-9_-]{1,100})(?:\/(preview|apply|cancel|additions)|\/operations\/([a-f0-9]{64}))?$/.exec(url.pathname);
    if (version) {
      const [, installation, action, operation] = version;
      if (req.method === 'GET' && !action) return send(200, operation ? await versions.operation(workspace, installation!, operation) : await versions.history(workspace, installation!));
      if (req.method === 'POST' && action) {
        const value = await readBody(req); if (Object.hasOwn(value, 'workspace')) throw new ShareError('The original project is fixed by this browser session.');
        return send(200, action==='additions'?await versions.additionOptions(workspace,installation!,value):action === 'preview' ? await versions.preview(workspace, installation!, value) : action === 'apply' ? await versions.apply(workspace, installation!, value) : await versions.cancel(workspace, installation!, value));
      }
      return send(405, { error: 'This version action is unavailable.' });
    }
    const match = /^\/template-installs\/requests\/([a-f0-9]{64})(?:\/(decision))?$/.exec(url.pathname);
    if (match) {
      if (req.method === 'GET' && !match[2]) return send(200, await requests.read(workspace, match[1]!));
      if (req.method === 'POST' && match[2] === 'decision') return send(200, await requests.decide(workspace, match[1]!, await readBody(req)));
    }
    return send(405, { error: 'This template installation action is unavailable.' });
  }
  return { link, handle };
}
