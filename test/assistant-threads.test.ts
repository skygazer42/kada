import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxProvider,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { ChatSession,type ChatEvent } from '../src/chat.js';
import { LocalRuntime } from '../src/runtime.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const results=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:0.75,maxDurationMs:45000,maxTotalTokens:30000};
const brief={outcome:'Check the original material with the selected assistant.',deliverables:['work-report.txt'],inputs:['work-seed.txt'],scope:['Original project materials'],assumptions:[],questions:[],budget,
  criteria:[{text:'Deliver the checked original record.',method:'inspect'}]};

test('ordinary chat dispatches the selected assistant own model, waits for host confirmation, and receives the verified work',async t=>{
  let selected={id:'',revision:1},childId='',writes=0,reports=0,admission:ToolResultMessage|undefined;
  const request=()=>({title:'Selected assistant work',message:'Check work-seed.txt and deliver work-report.txt.',assistant:selected,budget,report_back:true});
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(text.includes('INDEPENDENT_THREAD_REPORT')){
      if(!rows.length){reports++;return call('start_thread',request());}
      assert.equal(rows[0]!.isError,true);return fauxAssistantMessage('指定助手的核验结果已返回。');
    }
    if(!rows.length)return call('start_thread',request());
    admission=rows[0];if(admission!.isError)return fauxAssistantMessage('原派工请求未受理。');const receipt=value(admission!);childId=receipt.id;assert.equal(receipt.confirmationRequired,true);assert.equal(receipt.assistant.id,selected.id);return fauxAssistantMessage('已交给指定助手准备，请接入原线程核对并确认。');
  },{maxDurationMs:60000});t.after(()=>f.close());
  const model={provider:'selected-work-model',modelId:'reasoner'},target=fauxProvider({provider:model.provider,models:[{id:model.modelId,reasoning:true}]});
  target.setResponses(Array.from({length:24},()=>((context,options)=>{
    assert.equal(options?.reasoning,'high');const rows=results(context),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    assert.match(system,/PINNED_WORK_ROLE_81/);assert(!JSON.stringify(context.messages.filter(message=>message.role==='user')).includes('SOURCE_PRIVATE_26'));
    if(hasTool(context,'task_prepare')){assert(!hasTool(context,'write'));return call('task_prepare',brief);}
    assert(!hasTool(context,'bash'));if(!rows.some(row=>row.toolName==='read'))return call('read',{path:'work-seed.txt'});
    assert.match(JSON.stringify(rows),/ORIGINAL_WORK_RECORD_81/);
    if(!rows.some(row=>row.toolName==='write')){writes++;return call('write',{path:'work-report.txt',content:'Checked ORIGINAL_WORK_RECORD_81.'});}
    return call('task_submit',{summary:'The selected assistant checked original record 81.',artifacts:['work-report.txt'],criteria:[{id:1,status:'passed',evidence:'Read the original seed and delivered the matching record.'}]});
  })));
  f.models.setProvider(target.provider);await writeFile(join(f.workspace,'work-seed.txt'),'ORIGINAL_WORK_RECORD_81');
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Research assistant',instructions:'PINNED_WORK_ROLE_81',tools:['read','write'],model,thinkingLevel:'high'});selected={id:role.id,revision:1};
  const source=await f.runtime.create('SOURCE_PRIVATE_26: Ask the Research assistant to check the material and report back, within $1 and one minute.',f.workspace,[],{chat:true});
  await until(()=>f.runtime.status(source.id),row=>row.status==='answered');assert.equal(admission?.isError,false,JSON.stringify(admission));assert(childId);
  const prepared=await until(()=>f.runtime.status(childId),row=>row.status==='awaiting_confirmation');
  assert.equal(prepared.maxEstimatedCostUsd,budget.maxEstimatedCostUsd);assert.equal(prepared.maxDurationMs,budget.maxDurationMs);assert.equal(prepared.maxTotalTokens,budget.maxTotalTokens);
  assert.equal(prepared.assistant?.id,role.id);assert.deepEqual(prepared.model,model);assert.equal(prepared.thinkingLevel,'high');assert.equal(prepared.goal!.brief!.budget.maxDurationMs,budget.maxDurationMs);assert.equal(writes,0);
  await assert.rejects(readFile(join(f.workspace,'work-report.txt')),{code:'ENOENT'});assert.equal((await f.runtime.status(source.id)).goal,undefined);
  const events:ChatEvent[]=[],client={healthy:async()=>true,async request<T>(path:string){return (path.endsWith('/notifications/read')?{}:await f.runtime.status(childId)) as T;}};
  const terminal=new ChatSession(client,event=>events.push(event));await terminal.attach(childId);assert(events.some(event=>event.text.includes('Research assistant')));
  await f.runtime.confirm(childId,prepared.goal!.brief!.revision,prepared.briefDigest!);
  const returned=await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);assert.equal(reports,1);assert.equal(writes,1);assert.equal((await f.runtime.status(childId)).status,'completed');assert.equal(returned.threadReports[0]!.kind,undefined);assert.equal(await readFile(join(f.workspace,'work-report.txt'),'utf8'),'Checked ORIGINAL_WORK_RECORD_81.');assert.equal((await f.runtime.list()).length,2);
});

test('owner work-thread admission replays the original assistant pin and effect through role edit and restart',async t=>{
  let writes=0;
  const f=await scriptedFixture(context=>{
    const system=JSON.stringify(context.messages.filter(message=>message.role==='system')),rows=results(context);
    if(system.includes('PINNED_RECOVER_WORK_54')){
      assert(!system.includes('LATER_WORK_ROLE_99'));assert(!hasTool(context,'bash'));
      if(hasTool(context,'task_prepare'))return call('task_prepare',brief);
      if(!rows.length){writes++;return call('write',{path:'recovered-work.txt',content:'Original pin 54.'});}
      return call('task_submit',{summary:'Recovered original work.',artifacts:['recovered-work.txt'],criteria:[{id:1,status:'passed',evidence:'Original fixed role wrote the recorded bytes.'}]});
    }
    return fauxAssistantMessage('Original source ready.');
  },{maxDurationMs:60000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  await writeFile(join(f.workspace,'work-seed.txt'),'Original 54.');const role=await runtime.assistants.create({workspace:f.workspace,name:'Original worker',instructions:'PINNED_RECOVER_WORK_54',tools:['read','write']});
  const source=await runtime.create('Original source.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  const request={title:'Recover original work',message:'Deliver the original role result.',requestId:'original-role-work',assistant:{id:role.id,revision:1},budget,reportBack:true};
  const admitted=await runtime.startThread(source.id,request);await until(()=>runtime.status(admitted.id),row=>row.status==='awaiting_confirmation');
  await runtime.assistants.update(role.id,{revision:1,instructions:'LATER_WORK_ROLE_99',tools:['read','bash']});await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  const replay=await runtime.startThread(source.id,request);assert.equal(replay.id,admitted.id);assert.equal((await runtime.status(replay.id)).assistant?.revision,1);assert.equal(writes,0);assert.equal((await runtime.list()).length,2);
  await assert.rejects(runtime.startThread(source.id,{...request,assistant:{id:role.id,revision:2}}),/different request/);
  await assert.rejects(runtime.startThread(source.id,{...request,requestId:'new-stale-role-work'}),/revision|changed|current/);
  const prepared=await runtime.status(admitted.id);await runtime.confirm(admitted.id,prepared.goal!.brief!.revision,prepared.briefDigest!);
  await until(()=>runtime.status(source.id),row=>row.threadReports.length===1);assert.equal(writes,1);assert.equal(await readFile(join(f.workspace,'recovered-work.txt'),'utf8'),'Original pin 54.');assert.equal((await runtime.startThread(source.id,request)).id,admitted.id);assert.equal(writes,1);
});

test('named work-thread backend refuses foreign, stale, unbudgeted, mixed-model and historical source requests',async t=>{
  const f=await scriptedFixture(()=>fauxAssistantMessage('Source ready.'));
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const foreign=join(f.directory,'foreign-work-project');await mkdir(foreign);
  const local=await runtime.assistants.create({workspace:f.workspace,name:'Local worker',instructions:'Check materials.',tools:['read']}),other=await runtime.assistants.create({workspace:foreign,name:'Foreign worker',instructions:'Check other materials.',tools:['read']});
  const source=await runtime.create('Original local source.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  const request={title:'Selected work',message:'Check original materials.',requestId:'scope-work',assistant:{id:local.id,revision:1},budget};
  await assert.rejects(runtime.startThread(source.id,{...request,assistant:{id:other.id,revision:1}}),/project|workspace/);
  await assert.rejects(runtime.startThread(source.id,{...request,assistant:{id:local.id,revision:2}}),/revision|changed|current/);
  const {budget:_budget,...unbudgeted}=request;await assert.rejects(runtime.startThread(source.id,unbudgeted),/budget/);
  await assert.rejects(runtime.startThread(source.id,{...request,modelSelection:f.settings.model}),/model|assistant/);
  const meta=await runtime.metadata(source.id);delete (meta as typeof meta&{chatAssistantThreads?:true}).chatAssistantThreads;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(meta));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await assert.rejects(runtime.startThread(source.id,request),/original|unavailable|scope|capability/i);assert.equal((await runtime.list()).length,1);
});
