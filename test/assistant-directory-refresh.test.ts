// G01 acceptance cases; execution is deferred to the G01-G13 integrated phase by user request.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fauxAssistantMessage,fauxToolCall,type ToolResultMessage} from '@earendil-works/pi-ai';
import {LocalRuntime} from '../src/runtime.js';
import {hasTool,scriptedFixture,until} from './helpers.js';
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const value=(row:ToolResultMessage)=>JSON.parse(row.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:500000};

test('owner refresh in the same idle chat adopts current assistant revisions without a new Goal, model turn or replayed mutation',async t=>{
  let calls=0;const f=await scriptedFixture(()=>{calls++;return fauxAssistantMessage('Original chat ready.');});t.after(()=>f.close());
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Original directory role',instructions:'OLD_ROLE',tools:['read']});const task=await f.runtime.create('Hello.',f.workspace,[],{chat:true,assistantDirectory:'project'});await until(()=>f.runtime.status(task.id),row=>row.status==='answered');const count=calls,state=await f.runtime.taskAssistantDirectory(task.id);
  await f.runtime.assistants.update(role.id,{revision:1,instructions:'NEW_ROLE',tools:['write']});await f.runtime.assistants.create({workspace:f.workspace,name:'Later role',instructions:'LATER_ROLE',tools:[]});
  const input={scope:'project',stateVersion:state.stateVersion,requestId:'refresh-original'},receipt=await f.runtime.refreshTaskAssistantDirectory(task.id,input);assert.equal(receipt.count,2);assert.equal(receipt.confirmationRequired,false);assert.equal(calls,count);
  const status=await f.runtime.status(task.id);assert.equal(status.goal,undefined);assert.equal(status.collaborators!.find(row=>row.id===role.id)!.revision,2);assert(!('assistantDirectoryReceipts'in status));
  await f.runtime.assistants.update(role.id,{revision:2,instructions:'STILL_LATER_ROLE'});assert.deepEqual(await f.runtime.refreshTaskAssistantDirectory(task.id,input),receipt);assert.equal((await f.runtime.metadata(task.id)).collaborators!.find(row=>row.id===role.id)!.revision,2);assert.equal(calls,count);
  await assert.rejects(f.runtime.refreshTaskAssistantDirectory(task.id,{...input,scope:'registered'}),{status:409});const current=await f.runtime.taskAssistantDirectory(task.id);assert.notEqual(current.stateVersion,state.stateVersion);
});

test('saved directory-change intent recovers once, invalidates the old brief and dispatches only after the current scope is confirmed',async t=>{
  let selected={id:'',revision:1},peerTurns=0;
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(row=>row.role==='user')?.content),rows=context.messages.slice(context.messages.findLastIndex(row=>row.role==='user')).filter((row):row is ToolResultMessage=>row.role==='toolResult');
    if(JSON.stringify(context.messages.filter(row=>row.role==='system')).includes('REFRESH_NEW_ADVISOR')){peerTurns++;assert(!hasTool(context,'write'));if(!rows.length)return call('read',{path:'seed.txt'});assert.match(JSON.stringify(rows[0]),/ORIGINAL_REFRESH_73/);return fauxAssistantMessage('NEW_PIN_ADVICE ORIGINAL_REFRESH_73');}
    if(hasTool(context,'task_prepare'))return call('task_prepare',{outcome:'Deliver the selected original advice.',deliverables:['refresh.txt'],inputs:[],scope:['Original directory'],assumptions:[],questions:[],criteria:[{text:'The actual file preserves the original advice.',method:'inspect'}]});
    if(text.startsWith('ASSISTANT_REPORT ')){if(!rows.length)return call('assistant_result',{id:JSON.parse(text.slice('ASSISTANT_REPORT '.length)).id});if(rows.length===1)return call('write',{path:'refresh.txt',content:value(rows[0]!).answer});return call('task_submit',{summary:'Current original advice delivered.',artifacts:['refresh.txt'],criteria:[{id:1,status:'passed',evidence:'Read actual original advice.'}]});}
    if(!rows.length)return call('assistant_assign',{assistant:selected,instructions:'Read seed.txt and advise only.',consult:true});return fauxAssistantMessage('Waiting for current original advice.');
  },budget);let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const role=await runtime.assistants.create({workspace:f.workspace,name:'Refresh advisor',instructions:'REFRESH_OLD_ADVISOR',tools:['read']});selected={id:role.id,revision:1};await writeFile(join(f.workspace,'seed.txt'),'ORIGINAL_REFRESH_73');const task=await runtime.create('Deliver original current-directory advice.',f.workspace,[],{prepare:true,budget,assistantDirectory:'project'}),prepared=await until(()=>runtime.status(task.id),row=>row.status==='awaiting_confirmation'),state=await runtime.taskAssistantDirectory(task.id);
  await runtime.assistants.update(role.id,{revision:1,instructions:'REFRESH_NEW_ADVISOR'});selected.revision=2;
  const input={scope:'project',stateVersion:state.stateVersion,requestId:'recover-directory'};
  const interrupted=t.mock.method(runtime as unknown as {reconcileAssistantDirectory:()=>Promise<void>},'reconcileAssistantDirectory',async()=>{throw new Error('Synthetic interruption after directory metadata commit.');});await assert.rejects(runtime.refreshTaskAssistantDirectory(task.id,input),/Synthetic interruption/);interrupted.mock.restore();await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  const restored=await runtime.status(task.id),refreshed=await runtime.taskAssistantDirectory(task.id);assert.equal(restored.status,'awaiting_confirmation');assert.notEqual(restored.briefDigest,prepared.briefDigest);assert(restored.goal!.brief!.scope.some(row=>row.includes(refreshed.digest)));assert.equal(peerTurns,0);assert.deepEqual(restored.goal!.brief!.budget,budget);
  await assert.rejects(runtime.confirm(task.id,prepared.goal!.brief!.revision,prepared.briefDigest!),/已更新/);const receipt=await runtime.refreshTaskAssistantDirectory(task.id,input);assert.equal(receipt.confirmationRequired,true);assert.equal((await runtime.status(task.id)).goal!.revision,restored.goal!.revision);
  await runtime.confirm(task.id,restored.goal!.brief!.revision,restored.briefDigest!);const done=await until(()=>runtime.status(task.id),row=>['completed','failed','needs_attention'].includes(row.status));assert.equal(done.status,'completed',done.goal?.reason);assert.equal(done.assistantWork.length,1);assert.equal(done.assistantWork[0]!.assistant.revision,2);assert.equal(await readFile(join(f.workspace,'refresh.txt'),'utf8'),'NEW_PIN_ADVICE ORIGINAL_REFRESH_73');
});

for(const boundary of ['paused','expired']as const)test(`directory refresh preserves the original ${boundary} execution boundary and total grant`,async t=>{
  let calls=0;
  const f=await scriptedFixture(context=>{
    calls++;if(hasTool(context,'task_prepare'))return call('task_prepare',{outcome:'Preserve the original goal and grant.',deliverables:['Original advice'],inputs:[],scope:['Original requested work'],assumptions:[],questions:[],criteria:[{text:'Respect the original grant.',method:'inspect'}]});
    return call('task_blocked',{reason:'Waiting for original information.',question:'Which record is relevant?'});
  },budget);t.after(()=>f.close());
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Bounded advisor',instructions:'OLD_BOUNDARY',tools:['read']}),task=await f.runtime.create('Keep the original execution budget.',f.workspace,[],{prepare:true,budget,assistantDirectory:'project'}),prepared=await until(()=>f.runtime.status(task.id),row=>row.status==='awaiting_confirmation');await f.runtime.confirm(task.id,prepared.goal!.brief!.revision,prepared.briefDigest!);
  const waiting=await until(()=>f.runtime.status(task.id),row=>row.status==='waiting_user');if(boundary==='paused')await f.runtime.pause(task.id);const count=calls,state=await f.runtime.taskAssistantDirectory(task.id);await f.runtime.assistants.update(role.id,{revision:1,instructions:'NEW_BOUNDARY'});
  await f.runtime.refreshTaskAssistantDirectory(task.id,{scope:'project',stateVersion:state.stateVersion,requestId:'bounded-'+boundary});const current=await f.runtime.status(task.id),meta=await f.runtime.metadata(task.id);assert.equal(calls,count);assert.equal(meta.assistantDirectoryDeadline,waiting.deadlineAt);assert.deepEqual(current.goal!.brief!.budget,budget);assert.equal(current.goal!.tokenLimit,waiting.goal!.tokenLimit);assert.equal(current.goal!.costLimit,waiting.goal!.costLimit);
  if(boundary==='paused'){assert.equal(current.control,'paused');await assert.rejects(f.runtime.confirm(task.id,current.goal!.brief!.revision,current.briefDigest!),/paused/);}
  else{const actual=Date.now,clock=t.mock.method(Date,'now',()=>Math.max(actual(),waiting.deadlineAt+1));try{await assert.rejects(f.runtime.confirm(task.id,current.goal!.brief!.revision,current.briefDigest!),/time budget|budget_limited/);}finally{clock.mock.restore();}assert.equal(calls,count);}
});
