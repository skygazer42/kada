// Deferred source only. Do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp,realpath,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import type { LocalRuntime } from '../src/runtime.js';
import { createGmailWatchAccess } from '../src/gmail-watch-access.js';

test('owner Gmail watch page freezes original project and creates only bounded native event rules',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'kada-gmail-watch-page-')),workspace=await realpath(folder);t.after(()=>rm(folder,{recursive:true,force:true}));
  const profiles=[{id:'original-mailbox',account:'synthetic@example.invalid',accessTokenEnv:'PRIVATE_OAUTH_ENV_REFERENCE',topic:'projects/synthetic/topics/original-mailbox',subscription:'projects/synthetic/subscriptions/original-mailbox',labelIds:[],callbackOrigin:'https://callback.invalid',pushServiceAccountEmail:'push@synthetic.iam.gserviceaccount.com',renewalMinutes:1440}],rules:Record<string,unknown>[]=[],watchCalls:unknown[]=[];
  const creations=new Map<string,{input:string;result:Record<string,unknown>}>();
  const runtime={config:{gmailWatches:profiles},assistants:{list:async()=>[]},routines:{list:async()=>rules,createReceipt:async(id:string,input:Record<string,unknown>)=>{const saved=creations.get(id);if(saved&&saved.input!==JSON.stringify(input))throw Object.assign(new Error('Original fields differ.'),{status:409});return saved?structuredClone(saved.result):undefined;},create:async(input:Record<string,unknown>)=>{const prior=creations.get(String(input.id));if(prior)return structuredClone(prior.result);const rule={...input,revision:1,status:'scheduled'};rules.push(rule);creations.set(String(input.id),{input:JSON.stringify(input),result:structuredClone(rule)});return rule;}},gmailWatches:{list:async(project:string)=>{assert.equal(project,workspace);return {profiles:[{...profiles[0],accessTokenEnv:undefined,callbackUrl:'https://callback.invalid/hooks/gmail/original-mailbox'}],watches:[],problem:null};},save:async(project:string,input:unknown)=>{watchCalls.push({project,input});return {id:'11111111-1111-4111-8111-111111111111',revision:1,state:'active',enabled:true};}}} as unknown as LocalRuntime;
  let access:ReturnType<typeof createGmailWatchAccess>;
  const server=createServer((req,res)=>{const url=new URL(req.url!,'http://'+req.headers.host);void access.handle(req,res,url).then(handled=>{if(!handled)res.writeHead(404).end();}).catch(error=>{res.writeHead(error.status??400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));});});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const address=server.address();assert(address&&typeof address!=='string');const origin='http://127.0.0.1:'+address.port;
  access=createGmailWatchAccess(runtime,origin,async req=>{const chunks=[];for await(const part of req)chunks.push(part);return JSON.parse(Buffer.concat(chunks).toString('utf8'));});
  const link=await access.link(workspace),ticket=new URL(link.url).hash.slice(1),call=(path:string,value?:unknown,token?:string)=>fetch(origin+'/gmail-watches'+path,{method:value===undefined?'GET':'POST',headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),...(value===undefined?{}:{'Content-Type':'application/json'})},...(value===undefined?{}:{body:JSON.stringify(value)})});
  const session=await(await call('/session',{ticket})).json(),token=session.token;
  assert.equal((await call('/state')).status,401);const state=await(await call('/state',undefined,token)).json();assert.equal(state.workspace,workspace);assert(!JSON.stringify(state).includes('PRIVATE_OAUTH_ENV_REFERENCE'));
  const body={requestId:'22222222-2222-4222-8222-222222222222',profileId:'original-mailbox',action:'notify',objective:'Notify original Gmail metadata only.'};
  const response=await call('/rules',body,token),created=await response.json();assert.equal(response.status,201);assert.equal(created.requestId,body.requestId);assert.equal(rules.length,1);assert.equal(watchCalls.length,0);
  assert.deepEqual((rules[0]!.event as Record<string,unknown>).equals,{profileId:'original-mailbox'});assert.equal(rules[0]!.workspace,workspace);
  assert.equal((await call('/rules',{...body,budget:{maxEstimatedCostUsd:1,maxDurationMs:60000}},token)).status,400);
  assert.equal((await call('/rules',{...body,workspace:'another-project'},token)).status,400);
  assert.deepEqual(await(await call('/rules/receipt',body,token)).json(),created);
  rules[0]!.revision=2;assert.deepEqual(await(await call('/rules/receipt',body,token)).json(),created);
  assert.equal((await call('/rules/receipt',{...body,objective:'Different original fields'},token)).status,409);
});
