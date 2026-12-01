// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { RemoteDevices } from '../src/remote-devices.js';
import { createRemoteHandler } from '../src/remote.js';
import { scriptedFixture } from './helpers.js';

test('original paired edit receipt is content-free, survives withdrawal and cannot be read as another pairing',async t=>{
  const f=await scriptedFixture(()=>fauxAssistantMessage('No execution requested.'));t.after(()=>f.close());
  const item=await f.runtime.workItems.create({workspace:f.workspace,title:'Original card',objective:'ORIGINAL_PRIVATE_REQUIREMENT_53'}),tasks=(await f.runtime.list()).length;
  const devices=new RemoteDevices(f.settings.dataDir),alice=await devices.pair('alice','phone'),bob=await devices.pair('bob','phone');
  await devices.setSharedWorkItem('alice','phone',item.id,true,'view');await devices.setSharedWorkItem('alice','phone',item.id,true,'edits');
  let handler:ReturnType<typeof createRemoteHandler>;const server=createServer((req,res)=>{void handler(req,res).catch(error=>{res.writeHead(error.status??500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));});});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));const address=server.address();assert(address&&typeof address==='object');const origin='http://127.0.0.1:'+address.port;
  handler=createRemoteHandler(f.runtime,{origin,directory:join(f.settings.dataDir,'remote'),devices:()=>devices.credentials(),sharedDevices:devices});
  const call=(token:string,path:string,body:unknown,method='POST')=>fetch(origin+'/remote/api'+path,{method,headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const input={revision:item.revision,priority:'high',requestId:'native-original-edit'},saved=await call(alice.token,'/work-items/'+item.id,input,'PATCH');assert.equal(saved.status,200);const ack=await saved.json();assert.equal(ack.requestId,input.requestId);assert.equal(ack.revision,item.revision+1);
  const query={kind:'item-edit',resourceId:item.id,requestId:input.requestId};const read=async(token:string)=>(await(await call(token,'/shared-work-receipts',query)).json());
  const original=await read(alice.token);assert.deepEqual(original.result,{id:item.id,revision:item.revision+1});assert(!JSON.stringify(original).includes(item.objective));assert(!JSON.stringify(original).includes(item.workspace));
  assert.equal((await read(bob.token)).result,null);await devices.setSharedWorkItem('alice','phone',item.id,false,'view');assert.deepEqual(await read(alice.token),original);
  assert.equal((await call(alice.token,'/work-items/'+item.id,input,'PATCH')).status,403);assert.equal((await call(alice.token,'/shared-work-receipts',{...query,pairingId:'a'.repeat(64)})).status,400);
  assert.equal((await f.runtime.list()).length,tasks);assert.equal((await f.runtime.workItems.get(item.id)).revision,item.revision+1);
});
