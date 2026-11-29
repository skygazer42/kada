import assert from 'node:assert/strict';
import test,{type TestContext} from 'node:test';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:net';
import {access,mkdir,readFile,rmdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fauxAssistantMessage,fauxToolCall,type ToolResultMessage} from '@earendil-works/pi-ai';
import {serve} from '../src/server.js';
import {createClient} from '../src/client.js';
import {hasTool,scriptedFixture,until} from './helpers.js';
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const projectId=(project:string)=>createHash('sha256').update(project).digest('hex');
async function fixture(t:TestContext){
  let modelCalls=0;
  const f=await scriptedFixture(context=>{
    modelCalls++;const rows=context.messages.slice(context.messages.findLastIndex(row=>row.role==='user')).filter((row):row is ToolResultMessage=>row.role==='toolResult'),system=JSON.stringify(context.messages.filter(row=>row.role==='system')),old=system.includes('PHONE_OLD_CONFIGURATION'),path=old?'old-role.txt':'new-role.txt';
    if(hasTool(context,'task_prepare'))return call('task_prepare',{outcome:'Deliver the original assistant configuration.',deliverables:[path],inputs:[],scope:['Original project files'],assumptions:[],questions:[],criteria:[{text:'The real file preserves the selected original assistant instructions.',method:'inspect'}]});
    assert.equal(hasTool(context,'read'),old);if(old&&!rows.some(row=>row.toolName==='read'))return call('read',{path:'seed.txt'});
    if(!rows.some(row=>row.toolName==='write'))return call('write',{path,content:old?'PHONE_OLD_CONFIGURATION':'PHONE_NEW_CONFIGURATION'});
    return call('task_submit',{summary:'Original assistant configuration delivered.',artifacts:[path],criteria:[{id:1,status:'passed',evidence:'Read actual bytes from the delivered file.'}]});
  },{maxDurationMs:120000,maxTotalTokens:500000});await f.runtime.close();const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const port=(socket.address()as{port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));const settings={...f.settings,port},env={server:await serve(settings,{models:f.models})};t.after(async()=>{await env.server.close();await f.close();});
  const owner=createClient(settings),origin='http://127.0.0.1:'+port;
  const pair=(deviceId:string)=>owner.request<{token:string}>('/v1/remote/devices','POST',{accountId:'owner',deviceId});
  const share=(workspace:string,deviceId='phone',shared=true)=>owner.request('/v1/remote/'+(shared?'share':'unshare')+'-assistant-settings','POST',{workspace,accountId:'owner',deviceId});
  const remote=async(token:string,path:string,method='GET',body?:unknown)=>{const response=await fetch(origin+'/remote/api'+path,{method,headers:{authorization:'Bearer '+token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json()};};
  const root='/assistant-projects/'+projectId(f.workspace);
  return {f,settings,env,owner,origin,pair,share,remote,root,calls:()=>modelCalls};
}

test('explicitly shared project assistant settings support original create/edit/archive/restore and new work without changing an earlier task pin',async t=>{
  const x=await fixture(t),paired=await x.pair('phone');assert.deepEqual((await x.remote(paired.token,'/assistant-projects')).body,[]);assert.equal((await x.remote(paired.token,x.root+'/state')).status,404);
  await x.share(x.f.workspace);const list=await x.remote(paired.token,'/assistant-projects');assert.equal(list.status,200);assert.equal(list.body.length,1);assert.equal(list.body[0].id,projectId(x.f.workspace));
  const state=await x.remote(paired.token,x.root+'/state');assert.equal(state.status,200);assert(Array.isArray(state.body.models));assert(Array.isArray(state.body.skills));assert(Array.isArray(state.body.browserProfiles));assert(!JSON.stringify(state.body).includes('filePath'));
  const initial={requestId:'create-original',name:'Phone managed assistant',instructions:'PHONE_OLD_CONFIGURATION',tools:['read','write']};const created=await x.remote(paired.token,x.root+'/roles','POST',initial);assert.equal(created.status,201,JSON.stringify(created.body));const role=created.body;assert.equal(role.revision,1);assert.deepEqual((await x.remote(paired.token,x.root+'/roles','POST',initial)).body,role);assert.equal(x.calls(),0);assert.equal((await x.env.server.runtime.list()).length,0);
  await writeFile(join(x.f.workspace,'seed.txt'),'ORIGINAL_SEED');const oldTask=await x.env.server.runtime.create('Deliver the original role configuration.',x.f.workspace,[],{prepare:true,assistant:{id:role.id,revision:1}});const oldPrepared=await until(()=>x.env.server.runtime.status(oldTask.id),row=>row.status==='awaiting_confirmation');const count=x.calls();
  const skill=state.body.skills.find((row:{enabled:boolean;issue?:string})=>row.enabled&&!row.issue),skills=skill?[{name:skill.name,version:skill.versions[0]}]:[];
  const patch={requestId:'edit-original',revision:1,name:'Phone revised assistant',description:'Saved through the original paired portal',instructions:'PHONE_NEW_CONFIGURATION',tools:['write'],model:{provider:'local-test',modelId:'scripted'},memoryScope:'isolated',skills,browserProfile:null,thinkingLevel:null};
  const updated=await x.remote(paired.token,x.root+'/roles/'+role.id,'PATCH',patch);assert.equal(updated.status,200,JSON.stringify(updated.body));assert.equal(updated.body.revision,2);assert.deepEqual(updated.body.skills,skills);assert.equal(updated.body.memoryScope,'isolated');assert.equal(x.calls(),count);assert.equal((await x.env.server.runtime.list()).length,1);
  const read=await x.remote(paired.token,x.root+'/roles/'+role.id);assert.equal(read.status,200);assert.equal(read.body.instructions,'PHONE_NEW_CONFIGURATION');assert.deepEqual(read.body.model,patch.model);
  const archived=await x.remote(paired.token,x.root+'/roles/'+role.id,'PATCH',{requestId:'archive-original',revision:2,archived:true});assert.equal(archived.status,200);assert.equal(archived.body.archived,true);
  const restored=await x.remote(paired.token,x.root+'/roles/'+role.id,'PATCH',{requestId:'restore-original',revision:3,archived:false});assert.equal(restored.status,200);assert.equal(restored.body.revision,4);assert.equal(restored.body.archived,false);
  assert.equal((await x.env.server.runtime.metadata(oldTask.id)).assistant!.instructions,'PHONE_OLD_CONFIGURATION');await x.env.server.runtime.confirm(oldTask.id,oldPrepared.goal!.brief!.revision,oldPrepared.briefDigest!);const oldDone=await until(()=>x.env.server.runtime.status(oldTask.id),row=>['completed','failed','needs_attention'].includes(row.status));assert.equal(oldDone.status,'completed',oldDone.goal?.reason);assert.equal(await readFile(join(x.f.workspace,'old-role.txt'),'utf8'),'PHONE_OLD_CONFIGURATION');
  const newTask=await x.env.server.runtime.create('Deliver the phone-saved role configuration.',x.f.workspace,[],{prepare:true,assistant:{id:role.id,revision:4}});const prepared=await until(()=>x.env.server.runtime.status(newTask.id),row=>row.status==='awaiting_confirmation');await x.env.server.runtime.confirm(newTask.id,prepared.goal!.brief!.revision,prepared.briefDigest!);const done=await until(()=>x.env.server.runtime.status(newTask.id),row=>['completed','failed','needs_attention'].includes(row.status));assert.equal(done.status,'completed',done.goal?.reason);assert.equal(done.assistant!.revision,4);assert.deepEqual(done.assistant!.tools,['write']);assert.deepEqual(done.assistant!.model,patch.model);assert.equal(done.assistant!.memoryScope,'isolated');assert.deepEqual(done.assistant!.skills,skills);assert.equal(await readFile(join(x.f.workspace,'new-role.txt'),'utf8'),'PHONE_NEW_CONFIGURATION');
});

test('project/device scope, original revisions and pairing-salted saved receipts survive restart and cannot overwrite protected settings',async t=>{
  const x=await fixture(t),paired=await x.pair('phone'),other=await x.pair('other');await x.share(x.f.workspace);
  const otherProject=join(x.f.directory,'other-project');await mkdir(otherProject);const foreign=await x.env.server.runtime.assistants.create({workspace:otherProject,name:'Other project role',instructions:'PRIVATE_OTHER_PROJECT_CONFIGURATION',tools:[]});
  assert.deepEqual((await x.remote(other.token,'/assistant-projects')).body,[]);assert.equal((await x.remote(other.token,x.root+'/state')).status,404);assert.equal((await x.remote(paired.token,x.root+'/roles/'+foreign.id)).status,404);assert.equal((await x.remote(paired.token,x.root+'/roles/'+foreign.id,'PATCH',{requestId:'wrong-project',revision:1,instructions:'changed'})).status,404);
  const body={requestId:'lost-create-response',name:'Original receipt role',instructions:'ORIGINAL_CREATE',tools:[]};const created=await x.remote(paired.token,x.root+'/roles','POST',body);assert.equal(created.status,201,JSON.stringify(created.body));const role=created.body;
  await x.env.server.runtime.assistants.update(role.id,{revision:1,instructions:'LATER_OWNER_EDIT'});await x.env.server.close();x.env.server=await serve(x.settings,{models:x.f.models});const replay=await x.remote(paired.token,x.root+'/roles','POST',body);assert.equal(replay.status,201);assert.equal(replay.body.id,role.id);assert.equal(replay.body.revision,1);assert.equal((await x.remote(paired.token,x.root+'/roles/'+role.id)).body.instructions,'LATER_OWNER_EDIT');
  assert.equal((await x.remote(paired.token,x.root+'/roles','POST',{...body,name:'Different content'})).status,409);assert.equal((await x.remote(paired.token,x.root+'/roles/'+role.id,'PATCH',{requestId:'stale-update',revision:1,instructions:'Do not overwrite later owner edit'})).status,409);assert.equal((await x.remote(paired.token,x.root+'/roles','POST',{...body,requestId:'foreign-workspace',workspace:otherProject})).status,400);
  const protectedValue=['sk','p'.repeat(40)].join('-'),protectedRole=await x.env.server.runtime.assistants.create({workspace:x.f.workspace,name:'Protected local settings',instructions:'Local credential '+protectedValue,tools:[]});const projected=await x.remote(paired.token,x.root+'/roles/'+protectedRole.id);assert.equal(projected.status,200);assert.equal(projected.body.editingBlocked,true);assert(!JSON.stringify(projected.body).includes(protectedValue));assert.equal((await x.remote(paired.token,x.root+'/roles/'+protectedRole.id,'PATCH',{requestId:'masked-overwrite',revision:1,instructions:projected.body.instructions})).status,403);assert.equal((await x.env.server.runtime.assistants.get(protectedRole.id)).instructions,'Local credential '+protectedValue);
  assert.equal((await x.remote(paired.token,x.root+'/roles','POST',{requestId:'protected-new-input',name:'Never store on phone',instructions:protectedValue,tools:[]})).status,400);
  const fullSettings=await x.remote(paired.token,x.root+'/roles','POST',{requestId:'full-sized-original-settings',name:'Full original settings',instructions:'资料'.repeat(8000),tools:Array.from({length:128},(_,index)=>'tool_'+index+'x'.repeat(240))});assert.equal(fullSettings.status,201,JSON.stringify(fullSettings.body));assert.equal(fullSettings.body.instructions.length,16000);assert.equal(fullSettings.body.tools.length,128);
  await x.share(x.f.workspace,'phone',false);assert.equal((await x.remote(paired.token,x.root+'/roles','POST',body)).status,404);await x.share(x.f.workspace);await x.owner.request('/v1/remote/devices/owner/phone','DELETE');const renewed=await x.pair('phone');assert.equal((await x.remote(paired.token,x.root+'/state')).status,401);assert.deepEqual((await x.remote(renewed.token,'/assistant-projects')).body,[]);await x.share(x.f.workspace);assert.equal((await x.remote(renewed.token,x.root+'/roles','POST',body)).status,409);assert.equal(x.calls(),0);
  const local=await x.env.server.runtime.assistants.list(x.f.workspace);assert.equal(local.filter(row=>row.name==='Original receipt role').length,1);assert.equal((await x.env.server.runtime.assistants.get(foreign.id)).instructions,'PRIVATE_OTHER_PROJECT_CONFIGURATION');
});

test('removed project settings are never recreated by the phone and the owner can still withdraw its original grant',async t=>{
  const x=await fixture(t),paired=await x.pair('phone'),project=join(x.f.directory,'removed-project'),file=join(x.f.directory,'assistant-settings-cli.json');await writeFile(file,JSON.stringify(x.settings));
  const cli=async(action:string)=>JSON.parse((await promisify(execFile)(process.execPath,['--import','tsx','src/cli.ts','remote',action,process.platform==='win32'&&action==='unshare-assistant-settings'?project.toUpperCase():project,'owner','phone','--config',file],{cwd:process.cwd()})).stdout);
  await mkdir(project);assert.equal((await cli('share-assistant-settings')).shared,true);await rmdir(project);const root='/assistant-projects/'+projectId(project);
  assert.equal((await x.remote(paired.token,root+'/state')).status,400);assert.equal((await x.remote(paired.token,root+'/roles','POST',{requestId:'do-not-recreate',name:'Unavailable project',instructions:'Do not create directories.',tools:[]})).status,400);await assert.rejects(access(project),{code:'ENOENT'});
  assert.equal((await cli('unshare-assistant-settings')).shared,false);assert.deepEqual((await x.remote(paired.token,'/assistant-projects')).body,[]);assert.equal(x.calls(),0);
});
