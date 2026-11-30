import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import type { RemoteComputerWork } from './remote-computer-work.js';
import { RemoteComputerError } from './remote-computer-work.js';
import { Workspace } from './workspace.js';
import { computerWorkDocument } from './computer-work-page.js';
import type { NativeComputerLinks } from './native-computer-links.js';
import type { NativeMobile } from './native-mobile.js';

export function createComputerWorkAccess(work: RemoteComputerWork, links:NativeComputerLinks, origin: string, readBody: (request: IncomingMessage) => Promise<Record<string, unknown>>,cloudLink?:(workspace:string)=>Promise<{url:string}>,native?:NativeMobile) {
  const prefix='/computer-work',host=new URL(origin).host,sessions=createLocalBrowserSessions();
  async function link(input:unknown){if(typeof input!=='string'||!input)throw new RemoteComputerError(400,'Select the original project.');return {url:origin+prefix+'#'+sessions.ticket((await Workspace.open(input,{create:false})).root)};}
  async function handle(req:IncomingMessage,res:ServerResponse,url:URL){
    if(url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/'))return false;
    const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));return true;};
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin||!['GET','HEAD'].includes(req.method??'')&&req.headers.origin!==origin)return send(403,{error:'Use the original local computer work page.'});
    if(url.pathname===prefix&&req.method==='GET'){
      const nonce=randomBytes(18).toString('base64url');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`});res.end(computerWorkDocument(nonce));return true;
    }
    if(url.pathname===prefix+'/session'&&req.method==='POST'){const token=sessions.exchange((await readBody(req)).ticket);return token?send(200,{token}):send(401,{error:'Open computer work again from the original workbench.'});}
    const workspace=sessions.scope(req.headers.authorization);if(!workspace)return send(401,{error:'Open computer work again from the original workbench.'});
    if((await Workspace.open(workspace,{create:false})).root!==workspace)throw new RemoteComputerError(409,'The original project directory changed.');
    if(url.pathname===prefix+'/state'&&req.method==='GET')return send(200,{workspace,computers:await work.catalog(),jobs:await work.list(workspace,undefined,true),links:await links.list(),roster:await links.roster(),native:native?await native.roster():null,cloud:!!cloudLink});
    if(url.pathname===prefix+'/cloud-link'&&req.method==='POST'&&cloudLink)return send(200,await cloudLink(workspace));
    const enrollment=/^\/computer-work\/computers\/([a-f0-9]{64})(?:\/(enroll))?$/.exec(url.pathname);
    if(enrollment){if(req.method==='GET'&&!enrollment[2])return send(200,await work.describe(enrollment[1]!));if(req.method==='POST'&&enrollment[2])return send(200,await links.enroll(enrollment[1]!,await readBody(req)));return send(405,{error:'This computer connection method is unavailable.'});}
    const linkControl=/^\/computer-work\/links\/([a-f0-9]{64})\/control$/.exec(url.pathname);
    if(linkControl&&req.method==='POST')return send(200,await links.control(linkControl[1]!,await readBody(req)));
    const keyPrepare=/^\/computer-work\/links\/([a-f0-9]{64})\/key-changes$/.exec(url.pathname);if(keyPrepare&&req.method==='POST')return send(200,await links.prepareKeyChange(keyPrepare[1]!,await readBody(req)));
    const keyChange=/^\/computer-work\/key-changes\/([a-f0-9]{64})\/(apply|stop)$/.exec(url.pathname);if(keyChange&&req.method==='POST')return send(200,keyChange[2]==='apply'?await links.applyKeyChange(keyChange[1]!):await links.stopKeyChange(keyChange[1]!));
    const recoveryPrepare=/^\/computer-work\/links\/([a-f0-9]{64})\/recoveries$/.exec(url.pathname);if(recoveryPrepare&&req.method==='POST')return send(200,await links.prepareRecovery(recoveryPrepare[1]!,await readBody(req)));
    const recoveryApply=/^\/computer-work\/recoveries\/([a-f0-9]{64})\/(apply|stop)$/.exec(url.pathname);if(recoveryApply&&req.method==='POST')return send(200,recoveryApply[2]==='apply'?await links.applyRecovery(recoveryApply[1]!):await links.stopRecovery(recoveryApply[1]!));
    if(native&&url.pathname===prefix+'/native/clients/control'&&req.method==='POST')return send(200,await native.clientControl(await readBody(req)));
    if(native&&url.pathname===prefix+'/native/clients/approve'&&req.method==='POST')return send(200,await native.approveClient(await readBody(req)));
    if(native&&url.pathname===prefix+'/native/pairings/revoke'&&req.method==='POST')return send(200,await native.revokePairing(await readBody(req)));
    if(url.pathname===prefix+'/send'&&req.method==='POST'){const input=await readBody(req);if(Object.hasOwn(input,'workspace')||Object.hasOwn(input,'sourceTaskId'))throw new RemoteComputerError(400,'The original project is fixed by this session.');return send(200,await work.dispatch(input,{workspace}));}
    const match=/^\/computer-work\/jobs\/([a-f0-9]{64})(?:\/(delivery|collect))?$/.exec(url.pathname);
    if(match){const scope=await work.scopeForOwner(match[1]!,workspace);
      if(req.method==='GET'&&!match[2])return send(200,await work.refresh(match[1]!,workspace,scope.sourceTaskId));
      if(req.method==='POST'&&match[2]==='delivery')return send(200,await work.deliveryControl(match[1]!,workspace,await readBody(req),scope.sourceTaskId));
      if(req.method==='POST'&&match[2]==='collect')return send(200,await work.collect(match[1]!,workspace,await readBody(req),scope.sourceTaskId));
    }
    return send(405,{error:'This computer work action is unavailable.'});
  }
  return {link,handle};
}
