// Deferred source only. Do not execute tests, servers or models until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { createProjectAssistantsAccess } from '../src/project-assistants-access.js';
import { createRemoteHandler } from '../src/remote.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { pairedAssistantSettingsInput } from '../src/native-assistant-receipts.js';
import { scriptedFixture } from './helpers.js';

test('native assistant receipts preserve exact original create/update/no-op results through later revisions and current project grants',async t=>{
  const f=await scriptedFixture(()=>fauxAssistantMessage('Settings only; no model execution requested.'));t.after(()=>f.close());
  const devices=new RemoteDevices(f.settings.dataDir),phone=await devices.pair('owner','phone'),other=await devices.pair('owner','other');await devices.setSharedAssistantProject('owner','phone',f.workspace,true);
  const settings=createProjectAssistantsAccess(f.runtime.assistants,f.models,'http://127.0.0.1:1',async()=>({}),async()=>[],()=>[],async()=>f.settings.model).settings;
  let handler:ReturnType<typeof createRemoteHandler>;const server=createServer((req,res)=>{void handler(req,res).catch(error=>{res.writeHead(error.status??500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));});});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));t.after(()=>new Promise<void>(done=>server.close(()=>done())));const address=server.address();assert(address&&typeof address==='object');const origin='http://127.0.0.1:'+address.port;
  handler=createRemoteHandler(f.runtime,{origin,directory:join(f.settings.dataDir,'remote'),devices:()=>devices.credentials(),sharedDevices:devices,assistantSettings:settings});
  const projectId=createHash('sha256').update(f.workspace).digest('hex'),root='/remote/api/assistant-projects/'+projectId;
  const call=(token:string,path:string,body?:unknown,method=body===undefined?'GET':'POST')=>fetch(origin+path,{method,headers:{Origin:origin,Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const input={requestId:'create_original_native',name:'Original native assistant',instructions:'ORIGINAL_PRIVATE_INSTRUCTIONS_79',tools:[]},createdResponse=await call(phone.token,root+'/roles',input),created=await createdResponse.json();assert.equal(createdResponse.status,201);assert.equal(created.projectId,projectId);assert.equal(created.kind,'create');assert.equal(created.requestId,input.requestId);
  const query={kind:'create',requestId:input.requestId,body:input},read=async(body:unknown,token=phone.token)=>{const response=await call(token,root+'/receipts',body);return {status:response.status,value:await response.json()};};
  const original=await read(query);assert.equal(original.status,200);assert.deepEqual(original.value,{projectId,kind:'create',requestId:input.requestId,result:{id:created.id,revision:1,recorded:true}});assert(!JSON.stringify(original.value).includes(input.instructions));assert(!JSON.stringify(original.value).includes(f.workspace));
  const patch={requestId:'update_original_native',revision:1,description:'Original description'},updated=await(await call(phone.token,root+'/roles/'+created.id,patch,'PATCH')).json();assert.equal(updated.revision,2);assert.equal(updated.requestId,patch.requestId);
  const update={kind:'update',requestId:patch.requestId,roleId:created.id,body:patch};assert.equal((await read(update)).value.result.revision,2);
  const noop={requestId:'noop_original_native',revision:2,description:'Original description'},unchanged=await(await call(phone.token,root+'/roles/'+created.id,noop,'PATCH')).json();assert.equal(unchanged.revision,2);assert.equal((await read({kind:'update',requestId:noop.requestId,roleId:created.id,body:noop})).value.result.revision,2);
  await f.runtime.assistants.update(created.id,{revision:2,archived:true});assert.deepEqual((await read(query)).value,original.value);assert.equal((await read(update)).value.result.revision,2);
  assert.equal((await read({...query,body:{...input,name:'Different normalized content'}})).status,409);assert.equal((await read({...query,accountId:'owner'})).status,400);assert.equal((await read({...query,roleId:created.id})).status,400);assert.equal((await read({...query,body:{...input,requestId:'different_raw_id'}})).status,400);
  assert.equal((await read(query,other.token)).status,404);await devices.setSharedAssistantProject('owner','phone',f.workspace,false);assert.equal((await read(query)).status,404);await devices.setSharedAssistantProject('owner','phone',f.workspace,true);
  const missing={kind:'create',requestId:'never_received',body:{...input,requestId:'never_received'}};assert.equal((await read(missing)).value.result,null);
  assert.notDeepEqual(pairedAssistantSettingsInput('a'.repeat(64),f.workspace,input),pairedAssistantSettingsInput('b'.repeat(64),f.workspace,input));assert.equal((await f.runtime.list()).length,0);
});
