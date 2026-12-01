// Deferred source only; never run before the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { RemoteDevices } from '../src/remote-devices.js';
import { createRemoteHandler } from '../src/remote.js';
import { nativeTeamSettingsInput,nativeTeamReceiptSchema } from '../src/native-team-settings.js';
import { scriptedFixture } from './helpers.js';

test('team definition management needs a separate original project grant and immutable native receipts',async t=>{
  const f=await scriptedFixture(()=>fauxAssistantMessage('No model task requested.'));t.after(()=>f.close());
  const devices=new RemoteDevices(f.settings.dataDir),phone=await devices.pair('owner','phone');
  await devices.setSharedAssistantProject('owner','phone',f.workspace,true);
  const first=await f.runtime.assistants.create({workspace:f.workspace,name:'Original member A',instructions:'PRIVATE_TEAM_INSTRUCTIONS_81',tools:[]}),second=await f.runtime.assistants.create({workspace:f.workspace,name:'Original member B',instructions:'Keep original evidence.',tools:[]});
  let handler:ReturnType<typeof createRemoteHandler>;const server=createServer((req,res)=>{void handler(req,res).catch(error=>{res.writeHead(error.status??500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));});});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));t.after(()=>new Promise<void>(done=>server.close(()=>done())));const address=server.address();assert(address&&typeof address==='object');const origin='http://127.0.0.1:'+address.port;
  handler=createRemoteHandler(f.runtime,{origin,directory:join(f.settings.dataDir,'remote'),devices:()=>devices.credentials(),sharedDevices:devices});
  const request=(path:string,body?:unknown,method=body===undefined?'GET':'POST')=>fetch(origin+path,{method,headers:{Origin:origin,Authorization:'Bearer '+phone.token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const projectId=createHash('sha256').update(f.workspace).digest('hex'),root='/remote/api/team-projects/'+projectId;
  assert.deepEqual(await(await request('/remote/api/team-projects')).json(),[]);assert.equal((await request(root+'/state')).status,404);
  await devices.setSharedTeamProject('owner','phone',f.workspace,true);
  const members=[{id:first.id,revision:first.revision},{id:second.id,revision:second.revision}],input={requestId:'create_team_original',title:'Original native team',members};
  const response=await request(root+'/teams',input),created=await response.json();assert.equal(response.status,201);assert.equal(created.kind,'create');assert.equal(created.projectId,projectId);assert.equal(created.requestId,input.requestId);assert.equal(created.members.length,2);assert(!JSON.stringify(created).includes('PRIVATE_TEAM_INSTRUCTIONS_81'));assert(!JSON.stringify(created).includes(f.workspace));
  const query={kind:'create',requestId:input.requestId,body:input};const receipt=await(await request(root+'/receipts',query)).json();assert.deepEqual(receipt,{projectId,kind:'create',requestId:input.requestId,result:{id:created.id,revision:1,recorded:true}});
  const edit={requestId:'edit_team_original',revision:created.revision,title:'Edited native team',members},updated=await(await request(root+'/teams/'+created.id,edit,'PATCH')).json();assert.equal(updated.revision,2);
  await f.runtime.assistants.update(first.id,{revision:first.revision,name:'Member changed later'});
  assert.deepEqual(await(await request(root+'/receipts',query)).json(),receipt);
  const reread=await(await request(root+'/receipts',{kind:'update',requestId:edit.requestId,teamId:created.id,body:edit})).json();assert.equal(reread.result.revision,2);assert(!JSON.stringify(reread).includes('Edited native team'));
  assert.equal((await request(root+'/receipts',{...query,body:{...input,title:'Another body'}})).status,409);
  assert.equal((await request(root+'/teams',{...input,requestId:'duplicate_member',members:[members[0],members[0]]})).status,400);
  assert.equal((await request(root+'/teams',{...input,requestId:'cross_project',members:[{...members[0],workspace:'C:/not-authorized'},members[1]]})).status,400);
  const state=await(await request(root+'/state')).json();assert.equal(state.minMembers,2);assert.equal(state.maxMembers,8);assert(!JSON.stringify(state).includes('PRIVATE_TEAM_INSTRUCTIONS_81'));assert(!JSON.stringify(state).includes(f.workspace));
  assert.deepEqual(await(await request('/remote/api/shared-rooms')).json(),[]);
  await devices.setSharedTeamProject('owner','phone',f.workspace,false);assert.equal((await request(root+'/receipts',query)).status,404);
  assert(!nativeTeamReceiptSchema.safeParse({...query,accountId:'owner'}).success);assert.notDeepEqual(nativeTeamSettingsInput('a'.repeat(64),f.workspace,input),nativeTeamSettingsInput('b'.repeat(64),f.workspace,input));
});
