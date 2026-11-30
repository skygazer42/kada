import assert from 'node:assert/strict';
import test,{type TestContext} from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:net';
import {createServer as createHttpServer} from 'node:http';
import {access,mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fauxAssistantMessage,fauxToolCall,type ToolResultMessage} from '@earendil-works/pi-ai';
import {serve} from '../src/server.js';
import {createClient} from '../src/client.js';
import {ChatSession} from '../src/chat.js';
import {VERSION} from '../src/version.js';
import {hasTool,scriptedFixture,until} from './helpers.js';
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const value=(row:ToolResultMessage)=>JSON.parse(row.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:500000};
async function fixture(t:TestContext,program:'project'|'registered'){
  const state={peerTurns:0,foreign:'',coordinator:'',late:'',parentReads:0,attachmentAllowed:false};
  const f=await scriptedFixture(context=>{
    const rows=context.messages.slice(context.messages.findLastIndex(row=>row.role==='user')).filter((row):row is ToolResultMessage=>row.role==='toolResult'),text=String(context.messages.findLast(row=>row.role==='user')?.content),system=JSON.stringify(context.messages.filter(row=>row.role==='system'));
    if(system.includes('DIRECTORY_SELECTED_ADVISOR')){
      state.peerTurns++;state.attachmentAllowed=hasTool(context,'assistant_attach');assert(!system.includes('DIRECTORY_LATER_ROLE'));assert(!hasTool(context,'bash'));assert(!hasTool(context,'assistant_assign'));
      if(program==='project'){assert(!hasTool(context,'write'));if(!rows.length)return call('read',{path:'catalog-seed.txt'});assert.match(JSON.stringify(rows[0]),/PROJECT_ORIGINAL_17/);return fauxAssistantMessage('DIRECTORY_ADVICE PROJECT_ORIGINAL_17');}
      const steps=[['read',{path:'foreign-seed.txt'}],['bash',{command:'echo forbidden'}],['write',{path:'peer-produced.txt',content:'FOREIGN_DIRECTORY_FILE_29'}],['assistant_attach',{files:['peer-produced.txt']}]] as const;
      for(const [index,row]of rows.entries())assert.equal(row.isError,index===1,JSON.stringify(row));if(rows.length<steps.length){const [name,args]=steps[rows.length]!;return call(name,{...args});}assert.match(JSON.stringify(rows[0]),/FOREIGN_SEED_29/);return fauxAssistantMessage('Foreign directory work delivered its actual file.');
    }
    if(text==='Hello directory chat.') {assert(!hasTool(context,'assistant_assign'));return fauxAssistantMessage('Hello, no Goal is needed.');}
    if(hasTool(context,'task_prepare'))return call('task_prepare',{outcome:'Select the relevant originally authorized colleague and deliver its actual evidence.',deliverables:['directory-final.txt'],inputs:[],scope:['Original authorized directory and total budget'],assumptions:[],questions:[],criteria:[{text:'The local file preserves actual original colleague evidence.',method:'inspect'}]});
    if(text.startsWith('ASSISTANT_REPORT ')){
      if(!rows.length)return call('assistant_result',{id:JSON.parse(text.slice('ASSISTANT_REPORT '.length)).id});const advice=value(rows[0]!);
      if(program==='registered'&&!rows.some(row=>row.toolName==='read')){state.parentReads++;return call('read',{path:advice.outputs[0].path});}
      if(program==='registered')assert.match(JSON.stringify(rows.find(row=>row.toolName==='read')),/FOREIGN_DIRECTORY_FILE_29/);else assert.match(advice.answer,/PROJECT_ORIGINAL_17/);
      if(!rows.some(row=>row.toolName==='write'))return call('write',{path:'directory-final.txt',content:program==='project'?advice.answer:'Verified FOREIGN_DIRECTORY_FILE_29'});
      return call('task_submit',{summary:'Original directory colleague evidence delivered.',artifacts:['directory-final.txt'],criteria:[{id:1,status:'passed',evidence:'Read the actual colleague result and preserved bytes in the final file.'}]});
    }
    const pages=rows.filter(row=>row.toolName==='assistant_directory');
    if(!pages.length)return call('assistant_directory',{offset:0,limit:16});
    const directory=value(pages[0]!);assert.equal(directory.total,program==='project'?17:2);if(state.coordinator)assert(!JSON.stringify(directory.items).includes(state.coordinator));if(state.late)assert(!JSON.stringify(directory.items).includes(state.late));
    if(program==='project'&&pages.length===1)return call('assistant_directory',{offset:directory.nextOffset,limit:16});
    const roles=pages.flatMap(row=>value(row).items),role=program==='project'?roles.find(row=>row.name==='Original directory target'):roles.find(row=>row.workspace===state.foreign);assert(role);assert.equal(role.revision,1);
    if(!rows.some(row=>row.toolName==='assistant_assign'))return call('assistant_assign',{assistant:{id:role.id,revision:role.revision},instructions:'Use original local sources and deliver the requested evidence.',...(program==='project'?{consult:true}:{})});
    assert.equal(rows.find(row=>row.toolName==='assistant_assign')!.isError,false);return fauxAssistantMessage('Waiting for the relevant original colleague only.');
  },budget);await f.runtime.close();const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const port=(socket.address()as{port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));const settings={...f.settings,port},env={server:await serve(settings,{models:f.models})};t.after(async()=>{await env.server.close();await f.close();});return {f,state,env,settings,client:createClient(settings)};
}

test('new ordinary chat snapshots the full project directory and selects one original colleague across pages after confirmation',async t=>{
  const x=await fixture(t,'project');for(let index=0;index<16;index++)await x.env.server.runtime.assistants.create({workspace:x.f.workspace,name:'Available colleague '+index,instructions:'Unused directory colleague '+index,tools:['read']});
  const role=await x.env.server.runtime.assistants.create({workspace:x.f.workspace,name:'Original directory target',instructions:'DIRECTORY_SELECTED_ADVISOR',tools:['read']});await writeFile(join(x.f.workspace,'catalog-seed.txt'),'PROJECT_ORIGINAL_17');
  const events:string[]=[],chat=new ChatSession(x.client,event=>events.push(event.text),x.f.workspace,undefined,undefined,undefined,undefined,undefined,'project');await chat.handle('Hello directory chat.');const id=chat.taskId!;const hello=await until(()=>x.env.server.runtime.status(id),row=>row.status==='answered');assert.equal(hello.goal,undefined);assert.equal(x.state.peerTurns,0);const original=await x.env.server.runtime.metadata(id);assert.equal(original.assistantDirectory,'project');assert.equal(original.collaborators!.length,17);
  await x.env.server.runtime.assistants.update(role.id,{revision:1,instructions:'DIRECTORY_LATER_ROLE',tools:['bash']});x.state.late=(await x.env.server.runtime.assistants.create({workspace:x.f.workspace,name:'Later directory colleague',instructions:'Do not add to old tasks.',tools:['write']})).id;
  const replay=await x.env.server.runtime.create('Hello directory chat.',x.f.workspace,[],{id,chat:true,prepare:true,assistantDirectory:'project'});assert.equal(replay.id,id);assert.deepEqual(replay.collaborators,original.collaborators);assert.equal((await x.env.server.runtime.list()).length,1);
  await chat.handle('Use the relevant original directory colleague and deliver actual evidence.');const prepared=await until(()=>x.env.server.runtime.status(id),row=>row.status==='awaiting_confirmation');assert(prepared.goal!.brief!.scope.some(row=>/当前项目.*17/.test(row)));await chat.poll();assert(events.some(text=>/当前项目.*17/.test(text)));assert.equal(x.state.peerTurns,0);const originalBudget=structuredClone(prepared.goal!.brief!.budget);await chat.handle('/confirm');
  const done=await until(()=>x.env.server.runtime.status(id),row=>['completed','failed','needs_attention'].includes(row.status));assert.equal(done.status,'completed',done.goal?.reason);assert.equal(done.assistantWork.length,1);assert.equal(done.assistantWork[0]!.assistant.id,role.id);assert.equal(done.assistantWork[0]!.assistant.revision,1);assert.equal(x.state.peerTurns,2);assert.deepEqual(done.goal!.brief!.budget,originalBudget);assert.equal(await readFile(join(x.f.workspace,'directory-final.txt'),'utf8'),'DIRECTORY_ADVICE PROJECT_ORIGINAL_17');
  await assert.rejects(x.env.server.runtime.create('Hello directory chat.',x.f.workspace,[],{id,chat:true,prepare:true,assistantDirectory:'registered'}),{status:409});await assert.rejects(x.env.server.runtime.create('Manual selection keeps its original bound.',x.f.workspace,[],{collaborators:original.collaborators!.map(({id,revision,workspace})=>({id,revision,workspace}))}),{status:400});
  const plain=await x.env.server.runtime.create('Hello directory chat.',x.f.workspace,[],{chat:true});const plainDone=await until(()=>x.env.server.runtime.status(plain.id),row=>row.status==='answered');assert.equal(plainDone.goal,undefined);assert.equal(plainDone.assistantDirectory,undefined);assert.equal(plainDone.collaborators,undefined);assert.equal(x.state.peerTurns,2);
});

test('real CLI registered-directory work excludes its coordinator and preserves the foreign colleague pin and file handback after restart',async t=>{
  const x=await fixture(t,'registered');x.state.foreign=join(x.f.directory,'registered-peer-project');await mkdir(x.state.foreign);await writeFile(join(x.state.foreign,'foreign-seed.txt'),'FOREIGN_SEED_29');
  const coordinator=await x.env.server.runtime.assistants.create({workspace:x.f.workspace,name:'Directory coordinator',instructions:'DIRECTORY_COORDINATOR',tools:['read','write','assistant_directory','assistant_assign','assistant_result','assistant_attach']});x.state.coordinator=coordinator.id;
  await x.env.server.runtime.assistants.create({workspace:x.f.workspace,name:'Local available role',instructions:'Do not choose for the foreign file.',tools:['read']});const peer=await x.env.server.runtime.assistants.create({workspace:x.state.foreign,name:'Foreign directory target',instructions:'DIRECTORY_SELECTED_ADVISOR',tools:['read','write','assistant_attach']});const archived=await x.env.server.runtime.assistants.create({workspace:x.state.foreign,name:'Archived role',instructions:'Unavailable.',tools:[]});await x.env.server.runtime.assistants.update(archived.id,{revision:1,archived:true});
  const file=join(x.f.directory,'directory-cli.json');await writeFile(file,JSON.stringify(x.settings));const {stdout}=await promisify(execFile)(process.execPath,['--import','tsx','src/cli.ts','run','Select the relevant registered colleague and deliver its real file.','--workspace',x.f.workspace,'--assistant',coordinator.id+'@1','--assistant-directory','registered','--detach','--config',file],{cwd:process.cwd()});const id=/^Task: ([a-f0-9-]+)$/m.exec(stdout)?.[1];assert(id);
  const prepared=await until(()=>x.env.server.runtime.status(id),row=>row.status==='awaiting_confirmation');assert.equal(prepared.assistantDirectory,'registered');assert.equal(prepared.collaborators!.length,2);assert(!prepared.collaborators!.some(row=>row.id===coordinator.id||row.id===archived.id));assert(prepared.goal!.brief!.scope.some(row=>/已登记项目.*2/.test(row)));assert.equal(x.state.peerTurns,0);
  await x.env.server.runtime.assistants.update(peer.id,{revision:1,instructions:'DIRECTORY_LATER_ROLE',tools:['bash']});x.state.late=(await x.env.server.runtime.assistants.create({workspace:x.state.foreign,name:'Late foreign colleague',instructions:'Not selected in old directory.',tools:['write']})).id;
  await x.env.server.close();x.env.server=await serve(x.settings,{models:x.f.models});assert.deepEqual((await x.env.server.runtime.metadata(id)).collaborators,prepared.collaborators);await x.client.request('/v1/tasks/'+id+'/confirm','POST',{revision:prepared.goal!.brief!.revision,digest:prepared.briefDigest});
  const done=await until(()=>x.env.server.runtime.status(id),row=>['completed','failed','needs_attention'].includes(row.status));assert.equal(done.status,'completed',JSON.stringify({reason:done.goal?.reason,peerTurns:x.state.peerTurns,attachmentAllowed:x.state.attachmentAllowed,result:done.assistantWork[0]?.result,parentTools:done.assistant?.tools}));assert.equal(done.assistantWork.length,1);assert.equal(done.assistantWork[0]!.assistant.id,peer.id);assert.equal(done.assistantWork[0]!.assistant.workspace,x.state.foreign);assert.equal(x.state.parentReads,1);assert.equal(await readFile(join(x.state.foreign,'peer-produced.txt'),'utf8'),'FOREIGN_DIRECTORY_FILE_29');assert.equal(await readFile(join(x.f.workspace,'directory-final.txt'),'utf8'),'Verified FOREIGN_DIRECTORY_FILE_29');assert.equal(done.approvals.length,0);
});

test('directory scope rejects empty/mixed/unknown or nonlocal requests and never recreates a missing registered project',async t=>{
  let calls=0;const f=await scriptedFixture(()=>{calls++;return fauxAssistantMessage('No directory execution.');});t.after(()=>f.close());
  for(const assistantDirectory of ['unknown',false,'']as const)await assert.rejects(f.runtime.create('Invalid scope',f.workspace,[],{assistantDirectory}as never),{status:400});
  await assert.rejects(f.runtime.create('Empty directory',f.workspace,[],{assistantDirectory:'project'}),{status:409});const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Coordinator only',instructions:'No other colleague.',tools:['read']});
  await assert.rejects(f.runtime.create('Only myself',f.workspace,[],{assistant:{id:role.id,revision:1},assistantDirectory:'project'}),{status:409});await assert.rejects(f.runtime.create('Mixed scope',f.workspace,[],{assistantDirectory:'registered',collaborators:[{id:role.id,revision:1}]}),{status:400});await assert.rejects(f.runtime.create('Remote scope',f.workspace,[],{assistantDirectory:'project',remote:true}),{status:400});
  const foreign=join(f.directory,'foreign-project'),moved=join(f.directory,'moved-project');await mkdir(foreign);await f.runtime.assistants.create({workspace:foreign,name:'Moved project role',instructions:'Must not recreate.',tools:[]});assert.equal(dirname(foreign),f.directory);assert.equal(dirname(moved),f.directory);await rename(foreign,moved);await assert.rejects(f.runtime.create('Missing registered project',f.workspace,[],{assistantDirectory:'registered'}),{status:400});await assert.rejects(f.runtime.create('No workspace',undefined,[],{assistantDirectory:'registered'}),{status:400});
  await assert.rejects(access(foreign),{code:'ENOENT'});assert.equal(calls,0);assert.equal((await f.runtime.list()).length,0);
});

test('old daemons cannot silently drop a requested assistant directory from real CLI or ChatSession',async t=>{
  const f=await scriptedFixture(()=>assert.fail('No model expected.'));let writes=0;
  const old=createHttpServer((req,res)=>{if(req.method!=='GET')writes++;res.setHeader('content-type','application/json').end(req.url==='/health'?JSON.stringify({status:'ok',version:VERSION,capabilities:['ordinary-chat','named-assistants','assistant-collaboration']}):'[]');});await new Promise<void>(done=>old.listen(0,'127.0.0.1',done));t.after(async()=>{old.closeAllConnections();await new Promise<void>(done=>old.close(()=>done()));await f.close();});
  const settings={...f.settings,port:(old.address()as{port:number}).port},file=join(f.directory,'old-directory.json');await writeFile(file,JSON.stringify(settings));await writeFile(join(f.directory,'token'),'old-directory-fixture');
  await assert.rejects(promisify(execFile)(process.execPath,['--import','tsx','src/cli.ts','run','Use registered directory.','--assistant-directory','registered','--workspace',f.workspace,'--detach','--config',file]),/助手目录/);const chat=new ChatSession(createClient(settings),()=>{},f.workspace,undefined,undefined,undefined,undefined,undefined,'registered');await assert.rejects(chat.handle('Use original directory.'),/助手目录/);assert.equal(writes,0);
});
