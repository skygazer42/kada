import { createHash,randomBytes } from 'node:crypto';
import type { IncomingMessage,ServerResponse } from 'node:http';
import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import { Workspace } from './workspace.js';
import { GmailWatchError } from './ports/gogcli-gmail-watch.js';
import { gmailWatchDocument } from './gmail-watch-page.js';

// Gogcli watch start/status/renew/stop fields on original owner tickets and native routines.
// Source/license: third_party/Gogcli/GMAIL-WATCH-UI-SOURCES.json.
const profileId=z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const ruleInput=z.object({requestId:z.string().uuid(),profileId,action:z.enum(['notify','task']),objective:z.string().trim().min(1).max(16000),assistant:z.object({id:z.string().uuid(),revision:z.number().int().positive()}).strict().optional(),budget:z.object({maxEstimatedCostUsd:z.number().positive().max(1000),maxDurationMs:z.number().int().positive().max(24*60*60_000)}).strict().optional()}).strict();
const ruleId=(workspace:string,requestId:string)=>'gmail-watch-rule-'+createHash('sha256').update(JSON.stringify([workspace,requestId])).digest('hex');

export function createGmailWatchAccess(runtime:LocalRuntime,origin:string,readBody:(request:IncomingMessage)=>Promise<Record<string,unknown>>){
  const prefix='/gmail-watches',host=new URL(origin).host,sessions=createLocalBrowserSessions();
  async function link(workspace:unknown){if(typeof workspace!=='string'||!workspace)throw new GmailWatchError(400,'Choose the original Gmail watch project.');return {url:origin+prefix+'#'+sessions.ticket((await Workspace.open(workspace,{create:false})).root)};}
  function profile(id:string){const original=runtime.config.gmailWatches?.find(row=>row.id===id);if(!original)throw new GmailWatchError(404,'Choose a configured original Gmail watch profile.');return original;}
  async function rule(workspace:string,raw:unknown){
    const parsed=ruleInput.safeParse(raw);if(!parsed.success)throw new GmailWatchError(400,'Choose the original Gmail profile, native event action and explicit task budget.');
    const value=parsed.data;profile(value.profileId);
    if(value.action==='task'&&!value.budget||value.action==='notify'&&(value.assistant||value.budget))throw new GmailWatchError(400,'A task needs an explicit budget; a notification cannot add an assistant or budget.');
    return {value,input:{id:ruleId(workspace,value.requestId),workspace,action:value.action,objective:value.objective,...(value.assistant?{assistant:value.assistant}:{}),...(value.budget?{budget:value.budget}:{}),schedule:{kind:'event' as const},event:{source:'webhook',type:'gmail-watch',equals:{profileId:value.profileId}},overlapPolicy:'skip' as const,budgetPolicy:'pause' as const}};
  }
  async function ruleReceipt(workspace:string,raw:unknown){
    const {value,input}=await rule(workspace,raw),saved=await runtime.routines.createReceipt(input.id,input);
    if(!saved)return {requestId:value.requestId,kind:'rule',result:null};
    return {requestId:value.requestId,kind:'rule',result:{id:saved.id,revision:saved.revision,recorded:true}};
  }
  async function handle(req:IncomingMessage,res:ServerResponse,url:URL){
    if(url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/'))return false;
    const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));return true;};
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin||!['GET','HEAD'].includes(req.method??'')&&req.headers.origin!==origin)return send(403,{error:'Use the original local Gmail watch page.'});
    if(url.pathname===prefix&&req.method==='GET'){const nonce=randomBytes(18).toString('base64url');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`});res.end(gmailWatchDocument(nonce));return true;}
    if(url.pathname===prefix+'/session'&&req.method==='POST'){const token=sessions.exchange((await readBody(req)).ticket);return token?send(200,{token}):send(401,{error:'Open Gmail watch again from the original workbench.'});}
    const workspace=sessions.scope(req.headers.authorization);if(!workspace)return send(401,{error:'Open Gmail watch again from the original workbench.'});
    if((await Workspace.open(workspace,{create:false})).root!==workspace)throw new GmailWatchError(409,'The original project directory changed.');
    if(url.pathname===prefix+'/state'&&req.method==='GET'){
      const [directory,rules,assistants]=await Promise.all([runtime.gmailWatches.list(workspace),runtime.routines.list(),runtime.assistants.list(workspace)]);
      return send(200,{...directory,workspace,profiles:directory.profiles.map(row=>({...row,pushServiceAccountEmail:runtime.config.gmailWatches?.find(profile=>profile.id===row.id)?.pushServiceAccountEmail})),rules:rules.filter(row=>row.workspace===workspace&&row.event?.source==='webhook'&&row.event.type==='gmail-watch').map(({id,revision,status,action,objective,assistant,budget,event})=>({id,revision,status,action,objective,assistant,budget,event})),assistants:assistants.filter(row=>!row.archived).map(({id,revision,name})=>({id,revision,name}))});
    }
    if(url.pathname===prefix+'/rules'&&req.method==='POST'){
      const {value,input}=await rule(workspace,await readBody(req));
      const original=await runtime.routines.createReceipt(input.id,input);
      if(original)return send(201,{requestId:value.requestId,kind:'rule',result:{id:original.id,revision:original.revision,recorded:true}});
      if(value.assistant&&!(await runtime.assistants.list(workspace)).some(row=>!row.archived&&row.id===value.assistant!.id&&row.revision===value.assistant!.revision))throw new GmailWatchError(409,'The original project assistant revision changed.');
      const saved=await runtime.routines.create(input,undefined,'scheduled',true);return send(201,{requestId:value.requestId,kind:'rule',result:{id:saved.id,revision:saved.revision,recorded:true}});
    }
    if(url.pathname===prefix+'/rules/receipt'&&req.method==='POST')return send(200,await ruleReceipt(workspace,await readBody(req)));
    if(url.pathname===prefix+'/watches'&&req.method==='POST')return send(200,await runtime.gmailWatches.save(workspace,await readBody(req)));
    const match=/^\/gmail-watches\/watches\/([a-f0-9-]{36})\/(enabled|renew|stop)$/.exec(url.pathname);
    if(match&&req.method==='POST'){const input=await readBody(req);return send(200,match[2]==='enabled'?await runtime.gmailWatches.setEnabled(workspace,match[1]!,input):match[2]==='renew'?await runtime.gmailWatches.renew(workspace,match[1]!,input):await runtime.gmailWatches.stop(workspace,match[1]!,input));}
    const operation=/^\/gmail-watches\/operations\/([A-Za-z0-9_-]{1,120})$/.exec(url.pathname);if(operation&&req.method==='GET')return send(200,await runtime.gmailWatches.operation(workspace,operation[1]!));
    return send(405,{error:'This Gmail watch action is unavailable.'});
  }
  return {link,handle};
}
