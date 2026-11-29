import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir,readFile,writeFile,rename,access } from 'node:fs/promises';
import { join,relative } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,fauxProvider,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { briefText } from '../src/presentation.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const rows=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(row:ToolResultMessage)=>JSON.parse(row.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:60000};
const brief={outcome:'Deliver the original target project record.',deliverables:['cross-result.txt'],inputs:['target-seed.txt'],scope:['Selected target project'],assumptions:[],questions:[],budget,criteria:[{text:'Deliver the owner selected original target record.',method:'inspect'}]};

test('ordinary chat dispatches a registered other-project assistant, target confirms, and original questions/results return without mixing directories',async t=>{
  let selected={id:'',revision:1},targetWorkspace='',childId='',phase='dispatch',questionId='',notices=0,reports=0,admission:ToolResultMessage|undefined;
  const f=await scriptedFixture(context=>{
    const result=rows(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(text.includes('INDEPENDENT_THREAD_QUESTION')){notices++;questionId=JSON.parse(text.split('INDEPENDENT_THREAD_QUESTION ')[1]!).question.id;return fauxAssistantMessage('The confirmed target needs your field choice.');}
    if(text.includes('INDEPENDENT_THREAD_REPORT')){reports++;return fauxAssistantMessage('Original target delivery returned.');}
    if(phase==='dispatch'){
      if(!result.length)return call('team_directory',{});
      if(result.length===1){assert.match(JSON.stringify(result[0]),new RegExp(selected.id));return call('start_thread',{title:'Target project record',message:'Read target-seed.txt in the selected project and deliver the original record.',assistant:selected,workspace:targetWorkspace,budget,report_back:true});}
      admission=result[1];if(!admission!.isError)childId=value(admission!).id;return fauxAssistantMessage('Original cross-project work admission inspected.');
    }
    if(!result.length)return call('list_threads',{});
    assert.equal(result[0]!.isError,false,JSON.stringify(result[0]));assert.match(JSON.stringify(value(result[0]!)),new RegExp(childId));assert(!JSON.stringify(result[0]).includes('B_PREPARATION_PRIVATE'));
    if(result.length===1)return call('thread_questions',{thread_id:childId});
    assert.equal(result[1]!.isError,false,JSON.stringify(result[1]));if(phase==='before-confirm'){assert.deepEqual(value(result[1]!).questions,[]);return fauxAssistantMessage('Target preparation stays in the target project.');}
    if(result.length===2){assert.equal(value(result[1]!).questions[0].id,questionId);return call('thread_answer',{thread_id:childId,question_id:questionId,text:'Use both fields.'});}
    assert.equal(result[2]!.isError,false,JSON.stringify(result[2]));return fauxAssistantMessage('Original information sent to the confirmed target.');
  },{maxDurationMs:120000});t.after(()=>f.close());
  targetWorkspace=join(f.directory,'registered-target');await mkdir(targetWorkspace);await writeFile(join(targetWorkspace,'target-seed.txt'),'B_SEED_64');await writeFile(join(f.workspace,'source-only.txt'),'SOURCE_PRIVATE_28');
  const model={provider:'cross-thread-model',modelId:'target-reasoner'},target=fauxProvider({provider:model.provider,models:[{id:model.modelId,reasoning:true}]});
  target.setResponses(Array.from({length:40},()=>((context,options)=>{
    assert.equal(options?.reasoning,'high');assert(!JSON.stringify(context.messages).includes('SOURCE_PRIVATE_28'));const result=rows(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(hasTool(context,'task_prepare')){
      if(!result.length)return call('read',{path:'target-seed.txt'});assert.match(JSON.stringify(result[0]),/B_SEED_64/);return call('task_prepare',{...brief,questions:text.includes('Owner at target')?[]:['B_PREPARATION_PRIVATE: which target record?']});
    }
    if(!text.includes('Use both'))return call('ask_user',{question:'Which target fields?',options:['Use both','Summary only']});
    if(!result.length)return call('read',{path:'target-seed.txt'});assert.match(JSON.stringify(result[0]),/B_SEED_64/);
    if(result.length===1)return call('write',{path:'cross-result.txt',content:'B_SEED_64; both fields.'});
    return call('task_submit',{summary:'Original B_SEED_64 delivery verified.',artifacts:['cross-result.txt'],criteria:[{id:1,status:'passed',evidence:'Read the target seed and delivered both selected fields.'}]});
  })));f.models.setProvider(target.provider);
  const role=await f.runtime.assistants.create({workspace:targetWorkspace,name:'Target specialist',instructions:'Use original target materials.',tools:['read','write'],model,thinkingLevel:'high'});selected={id:role.id,revision:1};
  const source=await f.runtime.create('Ask the selected target-project specialist to work in that project and return its original result.',f.workspace,[],{chat:true});await until(()=>f.runtime.status(source.id),row=>row.status==='answered');assert.equal(admission?.isError,false,JSON.stringify(admission));assert(childId);
  const clarifying=await until(()=>f.runtime.status(childId),row=>row.status==='clarifying');assert.equal(clarifying.workspace,targetWorkspace);assert.deepEqual(clarifying.model,model);assert.equal(clarifying.thinkingLevel,'high');assert.equal((await f.runtime.status(source.id)).threadReports.length,0);
  phase='before-confirm';await f.runtime.followUp(source.id,'Inspect only the original cross-project work state.','inspect-target');await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:inspect-target');assert.deepEqual(await f.runtime.threadPlans(source.id),[]);assert.deepEqual(await f.runtime.approvals(source.id),[]);
  await f.runtime.followUp(childId,'Owner at target approves the selected original record as preparation information.','target-detail');const prepared=await until(()=>f.runtime.status(childId),row=>row.status==='awaiting_confirmation');assert(briefText(prepared).includes(f.workspace));await assert.rejects(readFile(join(targetWorkspace,'cross-result.txt')),{code:'ENOENT'});
  await f.runtime.confirm(childId,prepared.goal!.brief!.revision,prepared.briefDigest!);await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&notices===1);
  phase='answer';await f.runtime.followUp(source.id,'Use both target fields for that confirmed work.','answer-target');await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&reports===1);
  assert.equal(await readFile(join(targetWorkspace,'cross-result.txt'),'utf8'),'B_SEED_64; both fields.');await assert.rejects(readFile(join(f.workspace,'cross-result.txt')),{code:'ENOENT'});assert.equal((await f.runtime.status(childId)).status,'completed');assert.equal(notices,1);
});

test('cross-project work preserves original role/request through catalogue edit, restart and exact replay',async t=>{
  let writes=0;
  const f=await scriptedFixture(context=>{const system=JSON.stringify(context.messages.filter(message=>message.role==='system')),result=rows(context);
    if(system.includes('PINNED_CROSS_THREAD')){assert(!system.includes('LATER_CROSS_THREAD'));if(hasTool(context,'task_prepare'))return call('task_prepare',brief);if(!result.length){writes++;return call('write',{path:'cross-result.txt',content:'Pinned target result.'});}return call('task_submit',{summary:'Pinned original target result.',artifacts:['cross-result.txt'],criteria:[{id:1,status:'passed',evidence:'Original target file persisted.'}]});}return fauxAssistantMessage('Original source ready.');
  },{maxDurationMs:120000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const target=join(f.directory,'replay-target');await mkdir(target);const role=await runtime.assistants.create({workspace:target,name:'Pinned target',instructions:'PINNED_CROSS_THREAD',tools:['write']}),source=await runtime.create('Original source.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  const request={title:'Original target work',message:'Deliver original target result.',requestId:'original-cross',assistant:{id:role.id,revision:1},workspace:target,budget,reportBack:true},accepted=await runtime.startThread(source.id,request);await until(()=>runtime.status(accepted.id),row=>row.status==='awaiting_confirmation');await runtime.assistants.update(role.id,{revision:1,instructions:'LATER_CROSS_THREAD',tools:[]});await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  assert.equal((await runtime.startThread(source.id,request)).id,accepted.id);assert.equal((await runtime.status(accepted.id)).assistant?.revision,1);await assert.rejects(runtime.startThread(source.id,{...request,workspace:f.workspace}),/different request/);const prepared=await runtime.status(accepted.id);await runtime.confirm(accepted.id,prepared.goal!.brief!.revision,prepared.briefDigest!);await until(()=>runtime.status(source.id),row=>row.threadReports.length===1);assert.equal(writes,1);assert.equal((await runtime.startThread(source.id,request)).id,accepted.id);
});

test('cross-project selection rejects wrong/unregistered roots and old source, and missing pinned target is not recreated',async t=>{
  const f=await scriptedFixture(context=>hasTool(context,'task_prepare')?call('task_prepare',brief):fauxAssistantMessage('Source ready.'));let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const target=join(f.directory,'pinned-target'),unknown=join(f.directory,'unregistered');await mkdir(target);await mkdir(unknown);const role=await runtime.assistants.create({workspace:target,name:'Target',instructions:'Read only.',tools:[]}),source=await runtime.create('Source ready.',f.workspace,[],{chat:true});
  const request={title:'Pinned target task',message:'Prepare the original target work.',requestId:'pinned-cross',assistant:{id:role.id,revision:1},workspace:target,budget};
  await assert.rejects(runtime.startThread(source.id,{...request,workspace:unknown}),/registered|project|目录|workspace/);await assert.rejects(runtime.startThread(source.id,{...request,workspace:'relative-target'}),/absolute|workspace|目录/);
  const accepted=await runtime.startThread(source.id,request);await until(()=>runtime.status(accepted.id),row=>row.status==='awaiting_confirmation');const old=await runtime.metadata(source.id);delete (old as typeof old&{chatThreadProjects?:true}).chatThreadProjects;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));assert(!relative(f.directory,target).startsWith('..'));await rename(target,target+'-moved');runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await assert.rejects(access(target),{code:'ENOENT'});assert.equal((await runtime.metadata(accepted.id)).control,'paused');await assert.rejects(runtime.startThread(source.id,{...request,requestId:'old-source-cross'}),/original|capability|unavailable|project/);
});
