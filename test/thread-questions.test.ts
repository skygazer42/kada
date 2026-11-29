import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { ChatSession,type ChatEvent } from '../src/chat.js';
import { LocalRuntime } from '../src/runtime.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const results=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:60000,maxTotalTokens:50000};
const brief={outcome:'Deliver the chosen record.',deliverables:['question-work.txt'],inputs:[],scope:['Original project'],assumptions:[],questions:[],budget,criteria:[{text:'Deliver the chosen record and columns.',method:'inspect'}]};
const submit=()=>call('task_submit',{summary:'Original requested record and columns delivered.',artifacts:['question-work.txt'],criteria:[{id:1,status:'passed',evidence:'Original owner selected record and both columns appear in the delivered file.'}]});

test('original chat relays preparation and execution questions, requires new owner answers, and receives final verified work separately',async t=>{
  let selected={id:'',revision:1},childId='',questionId='',phase='dispatch',notices=0,reports=0,writes=0,premature:ToolResultMessage|undefined;
  const f=await scriptedFixture(async context=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('QUESTION_WORK_ROLE')){
      if(hasTool(context,'task_prepare'))return call('task_prepare',{...brief,questions:text.includes('Record 42')?[]:['Which original record should I deliver?']});
      if(!text.includes('Include both'))return call('ask_user',{question:'Which columns should be included?',options:['Summary only','Include both']});
      if(!rows.length){writes++;return call('write',{path:'question-work.txt',content:'Record 42; Include both.'});}return submit();
    }
    if(text.includes('INDEPENDENT_THREAD_QUESTION')){
      const report=JSON.parse(text.split('INDEPENDENT_THREAD_QUESTION ')[1]!);questionId=report.question.id;
      if(!rows.length){notices++;return call('thread_answer',{thread_id:childId,question_id:questionId,text:'Automatic answer must fail.'});}
      assert.equal(rows[0]!.isError,true);return fauxAssistantMessage('The original assistant needs your information.');
    }
    if(text.includes('INDEPENDENT_THREAD_REPORT')){reports++;return fauxAssistantMessage('The original verified file has returned.');}
    if(phase==='dispatch'){
      if(!rows.length)return call('start_thread',{title:'Work with questions',message:'Ask for my chosen record, then prepare and deliver it.',assistant:selected,budget,report_back:true});
      if(rows.length===1){assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));childId=value(rows[0]!).id;await until(()=>f.runtime.status(childId),row=>row.goal?.phase==='clarifying');return call('thread_questions',{thread_id:childId});}
      premature=rows[1];return fauxAssistantMessage('The independent work needs a later owner reply.');
    }
    if(!rows.length)return call('thread_questions',{thread_id:childId});
    assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));if(rows.length===1){const question=value(rows[0]!).questions[0];assert.equal(question.id,questionId);return call('thread_answer',{thread_id:childId,question_id:question.id,text:phase==='prepare-answer'?'Use Record 42.':'Include both'});}
    assert.equal(rows[1]!.isError,false,JSON.stringify(rows[1]));return fauxAssistantMessage('Your original information was sent.');
  },{maxDurationMs:60000});t.after(()=>f.close());
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Question worker',instructions:'QUESTION_WORK_ROLE',tools:['read','write']});selected={id:role.id,revision:1};
  const source=await f.runtime.create('Ask Question worker to deliver my record and report back, within the explicit budget.',f.workspace,[],{chat:true});
  await until(()=>f.runtime.status(source.id),row=>row.status==='answered');assert.equal(premature?.isError,true);assert.match(JSON.stringify(premature),/new owner reply/);
  await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);assert.equal(notices,1);assert.equal(writes,0);
  phase='prepare-answer';await f.runtime.followUp(source.id,'Use Record 42 for the original assistant.','record-answer');
  const prepared=await until(()=>f.runtime.status(childId),row=>row.status==='awaiting_confirmation');assert.equal(prepared.goal?.confirmation,undefined);assert.equal(writes,0);await assert.rejects(readFile(join(f.workspace,'question-work.txt')),{code:'ENOENT'});
  await f.runtime.confirm(childId,prepared.goal!.brief!.revision,prepared.briefDigest!);await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===2);assert.equal(notices,2);
  phase='execution-answer';await f.runtime.followUp(source.id,'Include both columns in that original work.','column-answer');
  const done=await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===3);assert.equal(reports,1);assert.equal(writes,1);assert.equal(done.threadReports.filter(report=>report.kind==='question').length,2);assert.equal(await readFile(join(f.workspace,'question-work.txt'),'utf8'),'Record 42; Include both.');assert.equal((await f.runtime.status(childId)).status,'completed');
  const events:ChatEvent[]=[],terminal=new ChatSession({healthy:async()=>true,async request<T>(){return await f.runtime.status(source.id) as T;}},event=>events.push(event));terminal.taskId=source.id;await terminal.poll();await terminal.poll();assert.equal(events.filter(event=>event.text.includes('独立工作问题')).length,2);
});

test('original pending question survives restart and a lost answer receipt without duplicate input or file effect',async t=>{
  t.mock.timers.enable({apis:['setInterval']});let childId='',questionId='',notices=0,writes=0,phase='seed',lostResponseObserved=false;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('RECOVER_QUESTION_ROLE')){
      if(hasTool(context,'task_prepare'))return call('task_prepare',brief);
      if(!text.includes('Use original 54'))return call('ask_user',{question:'Which original record?',options:['54','73']});
      if(!rows.length){writes++;return call('write',{path:'question-work.txt',content:'Original 54.'});}return submit();
    }
    if(text.includes('INDEPENDENT_THREAD_QUESTION')){notices++;questionId=JSON.parse(text.split('INDEPENDENT_THREAD_QUESTION ')[1]!).question.id;return fauxAssistantMessage('Choose the original record.');}
    if(text.includes('INDEPENDENT_THREAD_REPORT')||phase==='seed')return fauxAssistantMessage('Original source ready.');
    if(!rows.length)return call('thread_answer',{thread_id:childId,question_id:questionId,text:'Use original 54.'});
    assert.equal(rows[0]!.isError,true);assert.match(JSON.stringify(rows[0]),/Synthetic answer receipt lost/);lostResponseObserved=true;return fauxAssistantMessage('The answer receipt was lost; inspect the original work.');
  },{maxDurationMs:60000});let runtime=f.runtime;t.after(async()=>{t.mock.timers.reset();await runtime.close();await f.close();});
  const role=await runtime.assistants.create({workspace:f.workspace,name:'Recovery question worker',instructions:'RECOVER_QUESTION_ROLE',tools:['write']});
  const source=await runtime.create('Original question source.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  childId=(await runtime.startThread(source.id,{title:'Recover original question',message:'Deliver my chosen original record.',requestId:'recover-question',assistant:{id:role.id,revision:1},budget,reportBack:true})).id;
  const prepared=await until(()=>runtime.status(childId),row=>row.status==='awaiting_confirmation');await runtime.confirm(childId,prepared.goal!.brief!.revision,prepared.briefDigest!);const waiting=await until(()=>runtime.status(childId),row=>row.status==='waiting_user');questionId=waiting.userQuestion!.id;
  await runtime.close();t.mock.timers.reset();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);assert.equal(notices,1);assert.equal((await runtime.status(childId)).userQuestion!.id,questionId);
  const original=runtime.threadQuestions.bind(runtime);let lost=false;t.mock.method(runtime,'threadQuestions',async(...args:Parameters<typeof original>)=>{const answer=await original(...args);if(args[3]&&!lost){assert.deepEqual(await original(...args),answer);lost=true;throw new Error('Synthetic answer receipt lost.');}return answer;});
  phase='answer';await runtime.followUp(source.id,'Use original 54 to answer that original question.','recover-answer');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&lostResponseObserved);await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await until(()=>runtime.status(source.id),row=>row.threadReports.length===2);assert.equal(notices,1);assert.equal(writes,1);assert.equal(await readFile(join(f.workspace,'question-work.txt'),'utf8'),'Original 54.');
});

test('another chat and an old source cannot read or answer the original work question',async t=>{
  let childId='',tool='thread_questions',args:Record<string,unknown>={},latest:ToolResultMessage|undefined;
  const f=await scriptedFixture(context=>{
    const rows=results(context),system=JSON.stringify(context.messages.filter(message=>message.role==='system')),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(system.includes('SCOPE_QUESTION_ROLE'))return call('task_prepare',{...brief,questions:['Which record?']});
    if(text.includes('INDEPENDENT_THREAD_QUESTION'))return fauxAssistantMessage('Original question recorded.');
    if(!childId)return fauxAssistantMessage('Original source ready.');if(!rows.length)return call(tool,args);latest=rows[0];return fauxAssistantMessage('Question scope checked.');
  });let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const role=await runtime.assistants.create({workspace:f.workspace,name:'Scope worker',instructions:'SCOPE_QUESTION_ROLE',tools:[]}),source=await runtime.create('Original scoped question source.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  childId=(await runtime.startThread(source.id,{title:'Scoped question',message:'Ask my record.',requestId:'scope-question',assistant:{id:role.id,revision:1},budget,reportBack:true})).id;
  const noted=await until(()=>runtime.status(source.id),row=>row.threadReports.length===1),report=noted.threadReports[0];assert.equal(report!.kind,'question');const questionId=(report as {question:{id:string}}).question.id;
  args={thread_id:childId};const stranger=await runtime.create('Read another chat question.',f.workspace,[],{chat:true});await until(()=>runtime.status(stranger.id),row=>row.status==='answered');assert.equal(latest!.isError,true);
  tool='thread_answer';args={thread_id:childId,question_id:questionId,text:'Unrequested other-source answer.'};await runtime.followUp(stranger.id,'Try answering that other question.','other-answer');await until(()=>runtime.status(stranger.id),row=>row.status==='answered'&&row.submission?.requestId==='user:other-answer');assert.equal(latest!.isError,true);assert.equal((await runtime.status(childId)).goal!.phase,'clarifying');
  const old=await runtime.metadata(source.id);delete (old as typeof old&{chatThreadQuestions?:true}).chatThreadQuestions;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();await runtime.followUp(source.id,'Try the old answer schema.','old-answer');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:old-answer');assert.equal(latest!.isError,true);assert.equal((await runtime.status(childId)).goal!.phase,'clarifying');
});

test('a work question is recorded without replacing the source own pending question',async t=>{
  let notices=0;
  const f=await scriptedFixture(context=>{
    const system=JSON.stringify(context.messages.filter(message=>message.role==='system')),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(system.includes('PENDING_SOURCE_WORKER'))return call('task_prepare',{...brief,questions:['Which worker record?']});
    if(text.includes('INDEPENDENT_THREAD_QUESTION')){notices++;return fauxAssistantMessage('This must not replace the original question.');}
    return call('ask_user',{question:'Which source project?',options:['First','Second']});
  });t.after(()=>f.close());
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Pending source worker',instructions:'PENDING_SOURCE_WORKER',tools:[]}),source=await f.runtime.create('Ask me which source project.',f.workspace,[],{chat:true});
  const waiting=await until(()=>f.runtime.status(source.id),row=>row.status==='waiting_user');
  await f.runtime.startThread(source.id,{title:'While source waits',message:'Ask for the worker record.',requestId:'pending-source-worker',assistant:{id:role.id,revision:1},budget,reportBack:true});
  const recorded=await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===1);assert.equal(recorded.status,'waiting_user');assert.equal(recorded.userQuestion?.id,waiting.userQuestion!.id);assert.equal(recorded.threadReports[0]!.mode,'recorded');assert.equal(recorded.budget.totalTokens,waiting.budget.totalTokens);assert.equal(notices,0);
});

for(const boundary of ['answered','cancelled'] as const)test(`a queued work question ${boundary} through its original owner is not delivered as a stale question`,async t=>{
  t.mock.timers.enable({apis:['setInterval']});let notices=0;
  const f=await scriptedFixture(context=>{
    const system=JSON.stringify(context.messages.filter(message=>message.role==='system')),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(system.includes('STALE_QUESTION_WORKER'))return call('task_prepare',{...brief,questions:text.includes('Owner record 54')?[]:['Which record?']});
    if(text.includes('INDEPENDENT_THREAD_QUESTION'))notices++;return fauxAssistantMessage('Original source ready.');
  });t.after(async()=>{t.mock.timers.reset();await f.close();});
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Stale question worker',instructions:'STALE_QUESTION_WORKER',tools:[]}),source=await f.runtime.create('Original stale question source.',f.workspace,[],{chat:true});await until(()=>f.runtime.status(source.id),row=>row.status==='answered');
  const child=await f.runtime.startThread(source.id,{title:'Question before owner action',message:'Ask for original record.',requestId:'stale-question',assistant:{id:role.id,revision:1},budget,reportBack:true});await until(()=>f.runtime.status(child.id),row=>row.goal?.phase==='clarifying');
  await f.runtime.recover();
  if(boundary==='cancelled')await f.runtime.cancel(child.id);else{await f.runtime.followUp(child.id,'Owner record 54.','direct-owner-answer');await until(()=>f.runtime.status(child.id),row=>row.status==='awaiting_confirmation');}
  t.mock.timers.tick(200);const original=await f.runtime.status(source.id);assert.equal(original.threadReports.length,0);assert.equal(notices,0);
});

test('a native protected credential question stays in its original controls and cannot be read or answered through the relay',async t=>{
  let childId='',questionId='',phase='seed';
  const f=await scriptedFixture(context=>{
    const rows=results(context),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('PROTECTED_QUESTION_WORKER'))return call('request_credential',{name:'relay-test',origin:'https://example.com',auth:{type:'bearer'},label:'PRIVATE_PROTECTED_LABEL',reason:'Use the original protected owner control.'});
    if(phase==='seed')return fauxAssistantMessage('Original source ready.');
    if(!rows.length)return call('thread_questions',{thread_id:childId});
    assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));assert.deepEqual(value(rows[0]!).questions,[]);
    if(rows.length===1)return call('thread_answer',{thread_id:childId,question_id:questionId,text:'An ordinary chat answer must fail.'});
    assert.equal(rows[1]!.isError,true);assert.match(JSON.stringify(rows[1]),/protected/);return fauxAssistantMessage('The protected request needs its original controls.');
  });t.after(()=>f.close());
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Protected question worker',instructions:'PROTECTED_QUESTION_WORKER',tools:['request_credential']}),source=await f.runtime.create('Original protected request source.',f.workspace,[],{chat:true});await until(()=>f.runtime.status(source.id),row=>row.status==='answered');
  childId=(await f.runtime.startThread(source.id,{title:'Protected original request',message:'Ask only through protected controls.',requestId:'protected-relay',assistant:{id:role.id,revision:1},budget,reportBack:true})).id;
  const waiting=await until(()=>f.runtime.status(childId),row=>!!row.userQuestion?.credential);questionId=waiting.userQuestion!.id;
  phase='inspect';await f.runtime.followUp(source.id,'Check ordinary information questions.','protected-check');const checked=await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:protected-check');assert.equal(checked.threadReports.length,0);assert(!JSON.stringify(checked.messages).includes('PRIVATE_PROTECTED_LABEL'));assert.equal((await f.runtime.status(childId)).userQuestion!.id,questionId);
});
