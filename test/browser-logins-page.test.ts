// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LocalRuntime } from '../src/runtime.js';
import { createBrowserLoginAccess } from '../src/browser-logins-access.js';

test('owner login page keeps project tickets/current origin and never returns protected form values',async t=>{
  const workspace=await mkdtemp(join(tmpdir(),'kada-login-page-')),original='11111111-1111-4111-8111-111111111111',foreign='22222222-2222-4222-8222-222222222222',entry={name:'example',origin:'https://account.example.test',browserProfile:null,revision:1,updatedAt:1};let saves=0,fills=0;const operations=new Map<string,unknown>();
  const runtime={credentialScope:async()=>workspace,list:async()=>[{id:original}],metadata:async(id:string)=>({id,workspace:id===foreign?join(workspace,'other'):workspace,objective:'Synthetic login work',control:'active'}),computerProfiles:()=>[],browserLoginTargets:async()=>({taskId:original,targets:[]}),fillBrowserLoginTarget:async()=>{fills++;return {state:'submitted'};},browserLogins:{list:async()=>[entry],save:async(project:string,body:{requestId:string;password:string})=>{assert.equal(project,workspace);assert.equal(body.password,'SYNTHETIC_OWNER_PASSWORD_19');saves++;operations.set(body.requestId,entry);return entry;},operation:async(_project:string,id:string)=>({result:operations.get(id)??null})}} as unknown as LocalRuntime;
  let access:ReturnType<typeof createBrowserLoginAccess>;const server=createServer((req,res)=>{void access.handle(req,res,new URL(req.url!,'http://127.0.0.1')).then(handled=>{if(!handled){res.writeHead(404);res.end();}}).catch(error=>{res.writeHead(error.status??500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));});});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();assert(address&&typeof address==='object');const origin='http://127.0.0.1:'+address.port;access=createBrowserLoginAccess(runtime,origin,async req=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);return JSON.parse(Buffer.concat(chunks).toString('utf8'));});
  t.after(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(workspace,{recursive:true,force:true});});
  const page=await fetch(origin+'/browser-logins');assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy')!,/frame-ancestors 'none'/);assert.equal((await fetch(origin+'/browser-logins/state')).status,401);
  const ticket=new URL((await access.link(workspace)).url).hash.slice(1);assert.equal((await fetch(origin+'/browser-logins/session',{method:'POST',body:JSON.stringify({ticket})})).status,403);
  const exchanged=await fetch(origin+'/browser-logins/session',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({ticket})}),token=(await exchanged.json()).token,headers={Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const input={name:entry.name,origin:entry.origin,browserProfile:null,username:'SYNTHETIC_OWNER_USERNAME_29',password:'SYNTHETIC_OWNER_PASSWORD_19',expectedRevision:0,requestId:'save-original-owner'};
  assert.equal((await fetch(origin+'/browser-logins/entries',{method:'POST',headers:{...headers,Origin:'https://foreign.invalid'},body:JSON.stringify(input)})).status,403);assert.equal(saves,0);
  const saved=await fetch(origin+'/browser-logins/entries',{method:'POST',headers,body:JSON.stringify(input)});assert.equal(saved.status,200);assert(!JSON.stringify(await saved.json()).includes(input.password));assert.equal(saves,1);
  const state=await(await fetch(origin+'/browser-logins/state',{headers})).text();assert(!state.includes(input.password));assert(!state.includes(input.username));assert.deepEqual(await(await fetch(origin+'/browser-logins/operations/'+input.requestId,{headers})).json(),{result:entry});
  const denied=await fetch(origin+'/browser-logins/tasks/'+foreign+'/fill',{method:'POST',headers,body:JSON.stringify({target:{kind:'root',questionId:'1'},login:{name:entry.name,revision:1,requestId:'foreign-fill'}})});assert.equal(denied.status,404);assert.equal(fills,0);
});
