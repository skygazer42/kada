import { createHash,randomBytes } from 'node:crypto';
import type { IncomingMessage,ServerResponse } from 'node:http';
import { z } from 'zod';
import type { LocalRuntime } from './runtime.js';
import { createLocalBrowserSessions } from './local-browser-sessions.js';
import { Workspace } from './workspace.js';
import { CalendarWatchError } from './ports/google-calendar-watch.js';
import { calendarWatchDocument } from './calendar-watch-page.js';

const ruleInput=z.object({requestId:z.string().uuid(),profileId:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),action:z.enum(['notify','task']),objective:z.string().trim().min(1).max(16000),assistant:z.object({id:z.string().uuid(),revision:z.number().int().positive()}).strict().optional(),budget:z.object({maxEstimatedCostUsd:z.number().positive().max(1000),maxDurationMs:z.number().int().positive().max(24*60*60000)}).strict().optional()}).strict();
export function createCalendarWatchAccess(runtime:LocalRuntime,origin:string,readBody:(request:IncomingMessage)=>Promise<Record<string,unknown>>){
  const prefix='/calendar-watches',host=new URL(origin).host,sessions=createLocalBrowserSessions();
  async function link(workspace:unknown){if(typeof workspace!=='string'||!workspace)throw new CalendarWatchError(400,'Choose the original calendar watch project.');return {url:origin+prefix+'#'+sessions.ticket((await Workspace.open(workspace,{create:false})).root)};}
  function rule(workspace:string,raw:unknown){const parsed=ruleInput.safeParse(raw);if(!parsed.success)throw new CalendarWatchError(400,'Choose the original calendar profile, event task and explicit budget.');const value=parsed.data;if(!runtime.config.calendarWatches?.some(row=>row.id===value.profileId))throw new CalendarWatchError(404,'Original calendar profile not found.');if(value.action==='task'&&!value.budget||value.action==='notify'&&(value.assistant||value.budget))throw new CalendarWatchError(400,'Tasks need an explicit original budget; notifications use no assistant or budget.');const id='calendar-watch-rule-'+createHash('sha256').update(JSON.stringify([workspace,value.requestId])).digest('hex');return {value,input:{id,workspace,action:value.action,objective:value.objective,...(value.assistant?{assistant:value.assistant}:{}),...(value.budget?{budget:value.budget}:{}),schedule:{kind:'event' as const},event:{source:'webhook',type:'calendar-watch',equals:{profileId:value.profileId}},overlapPolicy:'skip' as const,budgetPolicy:'pause' as const}};}
  async function handle(req:IncomingMessage,res:ServerResponse,url:URL){
    if(url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/'))return false;
    const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));return true;};
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!==origin||!['GET','HEAD'].includes(req.method??'')&&req.headers.origin!==origin)return send(403,{error:'Use the original local calendar watch page.'});
    if(url.pathname===prefix&&req.method==='GET'){const nonce=randomBytes(18).toString('base64url');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`});res.end(calendarWatchDocument(nonce));return true;}
    if(url.pathname===prefix+'/session'&&req.method==='POST'){const token=sessions.exchange((await readBody(req)).ticket);return token?send(200,{token}):send(401,{error:'Open calendar watch again from the original workbench.'});}
    const workspace=sessions.scope(req.headers.authorization);if(!workspace)return send(401,{error:'Open calendar watch again from the original workbench.'});if((await Workspace.open(workspace,{create:false})).root!==workspace)throw new CalendarWatchError(409,'The original calendar project changed.');
    if(url.pathname===prefix+'/state'&&req.method==='GET'){const [directory,rules,assistants]=await Promise.all([runtime.calendarWatches.list(workspace),runtime.routines.list(),runtime.assistants.list(workspace)]);return send(200,{...directory,workspace,rules:rules.filter(row=>row.workspace===workspace&&row.event?.source==='webhook'&&row.event.type==='calendar-watch').map(({id,revision,status,action,objective,assistant,budget,event})=>({id,revision,status,action,objective,assistant,budget,event})),assistants:assistants.filter(row=>!row.archived).map(({id,revision,name})=>({id,revision,name}))});}
    if((url.pathname===prefix+'/rules'||url.pathname===prefix+'/rules/receipt')&&req.method==='POST'){
      const {value,input}=rule(workspace,await readBody(req));let saved=await runtime.routines.createReceipt(input.id,input);
      if(url.pathname===prefix+'/rules'&&!saved){if(value.assistant&&!(await runtime.assistants.list(workspace)).some(row=>!row.archived&&row.id===value.assistant!.id&&row.revision===value.assistant!.revision))throw new CalendarWatchError(409,'The original calendar task assistant revision changed.');saved=await runtime.routines.create(input,undefined,'scheduled',true);}
      return send(200,{requestId:value.requestId,kind:'rule',result:saved?{id:saved.id,revision:saved.revision,recorded:true}:null});
    }
    if(url.pathname===prefix+'/watches'&&req.method==='POST')return send(200,await runtime.calendarWatches.save(workspace,await readBody(req)));
    const watch=/^\/calendar-watches\/watches\/([a-f0-9-]{36})\/(enabled|renew|stop)$/.exec(url.pathname);
    if(watch&&req.method==='POST'){const input=await readBody(req);return send(200,watch[2]==='enabled'?await runtime.calendarWatches.setEnabled(workspace,watch[1]!,input):watch[2]==='renew'?await runtime.calendarWatches.renew(workspace,watch[1]!,input):await runtime.calendarWatches.stop(workspace,watch[1]!,input));}
    const operation=/^\/calendar-watches\/operations\/([A-Za-z0-9_-]{1,120})$/.exec(url.pathname);if(operation&&req.method==='GET')return send(200,await runtime.calendarWatches.operation(workspace,operation[1]!));
    return send(405,{error:'This original calendar watch action is unavailable.'});
  }
  return {link,handle};
}
