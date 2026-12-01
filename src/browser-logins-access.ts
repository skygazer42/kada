import { randomBytes } from 'node:crypto';
import type { IncomingMessage,ServerResponse } from 'node:http';
import { BrowserLoginError,browserLoginTargetSchema } from './browser-logins.js';
import type { LocalRuntime } from './runtime.js';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import { Workspace } from './workspace.js';
import { browserLoginsDocument } from './browser-logins-page.js';

// Original OpenMaus owner login forms/cards mapped to existing local project tickets and protected storage.
// Fixed source/license: third_party/OpenMausBot/LOGIN-SOURCES.json; values never enter model tools.
// Linked metadata/session boundary: OpenMausBot@3aec210054cdbafec0701100796335f0de1a5b8e server/host/bitwarden-vault.ts and server/vault/providers.ts (Apache-2.0).
export function createBrowserLoginAccess(runtime:LocalRuntime,origin:string,readBody:(req:IncomingMessage)=>Promise<Record<string,unknown>>){
  const prefix='/browser-logins',host=new URL(origin).host,sessions=createLocalBrowserSessions();
  async function link(input:unknown){if(typeof input!=='string'||!input)throw new BrowserLoginError(400,'Choose the original login project.');const workspace=(await Workspace.open(input,{create:false})).root,project=await runtime.credentialScope(workspace);return {url:origin+prefix+'#'+sessions.ticket(JSON.stringify({workspace,project}))};}
  async function handle(req:IncomingMessage,res:ServerResponse,url:URL){
    if(url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/'))return false;
    const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));return true;};
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin||!['GET','HEAD'].includes(req.method??'')&&req.headers.origin!==origin)return send(403,{error:'Use the original local owner login page.'});
    if(url.pathname===prefix&&req.method==='GET'){const nonce=randomBytes(18).toString('base64url');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`});res.end(browserLoginsDocument(nonce));return true;}
    if(url.pathname===prefix+'/session'&&req.method==='POST'){const token=sessions.exchange((await readBody(req)).ticket);return token?send(200,{token}):send(401,{error:'Open browser logins again from the original workbench.'});}
    const grant=sessions.scope(req.headers.authorization);if(!grant)return send(401,{error:'Open browser logins again from the original workbench.'});const {workspace,project}=JSON.parse(grant) as {workspace:string;project:string};
    if((await Workspace.open(workspace,{create:false})).root!==workspace||await runtime.credentialScope(workspace)!==project)throw new BrowserLoginError(409,'The original login workspace or project changed. Reopen it.');
    if(url.pathname===prefix+'/state'&&req.method==='GET'){const tasks=[];for(const row of await runtime.list('all',workspace)){const meta=await runtime.metadata(row.id);if(meta.workspace===workspace&&!meta.remotePolicy&&!meta.consultation&&!meta.thread?.archivedAt)tasks.push({id:meta.id,title:meta.thread?.title??meta.objective,kind:meta.room?'room':'task',control:meta.control});}return send(200,{workspace,project,entries:await runtime.browserLogins.list(project),tasks,profiles:runtime.computerProfiles(workspace).map(row=>row.name)});}
    if(url.pathname===prefix+'/linked/state'&&req.method==='GET')return send(200,runtime.browserLogins.linked.state());
    if(url.pathname===prefix+'/linked/connect'&&req.method==='POST'){
      try{return send(200,await runtime.browserLogins.linked.connect(await readBody(req)));}
      catch{throw new BrowserLoginError(409,'Bitwarden could not connect. Use the absolute installed CLI path and an explicitly unlocked session; no tool output is returned.');}
    }
    if(url.pathname===prefix+'/linked/disconnect'&&req.method==='POST'){
      if(Object.keys(await readBody(req)).length)throw new BrowserLoginError(400,'Disconnect only the current local Bitwarden session.');
      runtime.browserLogins.linked.disconnect();return send(200,runtime.browserLogins.linked.state());
    }
    if(url.pathname===prefix+'/linked/items'&&req.method==='GET'){
      try{return send(200,{items:await runtime.browserLogins.linked.list()});}
      catch{throw new BrowserLoginError(409,'The connected Bitwarden account could not provide login metadata. Read the connection state and reconnect explicitly if needed.');}
    }
    if(url.pathname===prefix+'/entries'&&req.method==='POST')return send(200,await runtime.browserLogins.save(project,await readBody(req)));
    if(url.pathname===prefix+'/entries/link'&&req.method==='POST')return send(200,await runtime.browserLogins.link(project,await readBody(req)));
    if(url.pathname===prefix+'/entries/remove'&&req.method==='POST')return send(200,await runtime.browserLogins.remove(project,await readBody(req)));
    const operation=/^\/browser-logins\/operations\/([A-Za-z0-9_-]{1,120})$/.exec(url.pathname);if(operation&&req.method==='GET')return send(200,await runtime.browserLogins.operation(project,operation[1]!));
    const task=/^\/browser-logins\/tasks\/([a-f0-9-]{36})(?:\/(fill|receipt|control|project-link))?$/.exec(url.pathname);
    if(task){const meta=await runtime.metadata(task[1]!);if(meta.workspace!==workspace||meta.remotePolicy||meta.consultation)throw new BrowserLoginError(404,'Original local login task not found in this project.');
      if(req.method==='GET'&&!task[2])return send(200,await runtime.browserLoginTargets(task[1]!));
      if(req.method==='POST'&&task[2]){const input=await readBody(req),target=browserLoginTargetSchema.safeParse(input.target),field=task[2]==='fill'?'login':task[2]==='receipt'?'requestId':task[2]==='control'?'action':undefined;if(!target.success||Object.keys(input).some(key=>key!=='target'&&key!==field))throw new BrowserLoginError(400,'Use the exact original target and public action fields.');
        if(task[2]==='fill'){if(!input.login||typeof input.login!=='object'||Array.isArray(input.login))throw new BrowserLoginError(400,'Choose only the original login name, revision and stable request.');return send(200,await runtime.fillBrowserLoginTarget(task[1]!,target.data,input.login as Record<string,unknown>));}
        if(task[2]==='receipt'){if(typeof input.requestId!=='string')throw new BrowserLoginError(400,'Provide the original fill request.');return send(200,await runtime.browserLoginTargetReceipt(task[1]!,target.data,input.requestId));}
        if(task[2]==='control'){await runtime.browserLoginTargetControl(task[1]!,target.data,input.action);return send(200,{ok:true});}
        return send(200,await link((await runtime.browserLoginTargetWorkspace(task[1]!,target.data)).workspace));
      }
    }
    return send(405,{error:'This browser login action is unavailable.'});
  }
  return {link,handle};
}
