import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext} from '@earendil-works/pi-ai';
import {LocalRuntime} from '../src/runtime.js';
import {hasTool,scriptedFixture,until} from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const results=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(row=>row.role==='user')).filter((row):row is ToolResultMessage=>row.role==='toolResult');
const value=(row:ToolResultMessage)=>JSON.parse(row.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:500000};

test('original consultation asks two material questions, receives owner information and reports one original answer before a separately budgeted next question',async t=>{
  let selected={id:'',revision:1},childId='',phase='dispatch',notices=0;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(row=>row.role==='user')?.content),system=JSON.stringify(context.messages.filter(row=>row.role==='system'));
    if(system.includes('CLARIFICATION_ADVISOR')){
      for(const name of ['write','bash','assistant_assign','assistant_consult','request_credential','computer_begin'])assert(!hasTool(context,name));
      if(text==='A separate complete question.')return fauxAssistantMessage('SECOND_ADVICE_81');
      if(text==='Use column gross.'){
        assert.match(JSON.stringify(context.messages),/ACTUAL_RECORD_73/);
        if(!rows.length)return call('write',{path:'forbidden.txt',content:'changed'});
        assert.equal(rows[0]!.isError,true);return fauxAssistantMessage('FIRST_ADVICE ACTUAL_RECORD_73 gross');
      }
      if(text==='Use record 73.'){
        if(!rows.length)return call('read',{path:'record.txt'});
        assert.match(JSON.stringify(rows[0]),/ACTUAL_RECORD_73/);
        if(rows.length===1)return call('ask_user',{question:'Which column do you need?',options:['gross','net']});
      }else if(!rows.length)return call('ask_user',{question:'Which record do you need?',options:['73','81']});
      return fauxAssistantMessage('CLARIFICATION_UNAVAILABLE');
    }
    if(text.includes('INDEPENDENT_THREAD_QUESTION')){
      if(!rows.length){notices++;return call('thread_answer',{thread_id:childId,question_id:JSON.parse(text.split('INDEPENDENT_THREAD_QUESTION ')[1]!).question.id,text:'Invented choice from a report.'});}
      assert.equal(rows[0]!.isError,true);return fauxAssistantMessage('Please provide the missing information.');
    }
    if(text.includes('ASSISTANT_CONSULTATION_REPORT'))return fauxAssistantMessage('Original consultation advice received.');
    if(phase.startsWith('answer')){
      if(!rows.length)return call('thread_questions',{thread_id:childId});
      assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));const question=value(rows[0]!).questions[0];
      if(phase==='answer1'){
        if(rows.length===1)return call('assistant_consult_result',{thread_id:childId});
        assert.equal(value(rows[1]!).status,'waiting_user');assert.equal(value(rows[1]!).summary,null);
        if(rows.length===2)return call('assistant_consult',{assistant:selected,thread_id:childId,question:'Do not replace the pending original question.',budget});
        assert.equal(rows[2]!.isError,true);
      }
      if(rows.length===(phase==='answer1'?3:1))return call('thread_answer',{thread_id:childId,question_id:question.id,text:phase==='answer1'?'Use record 73.':'Use column gross.'});
      assert.equal(rows.at(-1)!.isError,false,JSON.stringify(rows.at(-1)));return fauxAssistantMessage('Original information relayed.');
    }
    if(!rows.length)return call('assistant_consult',{assistant:selected,question:phase==='next'?'A separate complete question.':'Compare the selected record.',budget,...(phase==='next'?{thread_id:childId}:{})});
    assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));childId=value(rows[0]!).id;return fauxAssistantMessage('Consultation accepted.');
  },{maxDurationMs:120000});t.after(()=>f.close());
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Clarification advisor',instructions:'CLARIFICATION_ADVISOR',tools:['read','write','bash']});selected={id:role.id,revision:1};await writeFile(join(f.workspace,'record.txt'),'ACTUAL_RECORD_73');
  const source=await f.runtime.create('Consult the advisor about the selected record.',f.workspace,[],{chat:true,budget});
  const first=await until(async()=>childId?f.runtime.status(childId):undefined,row=>!!row&&['waiting_user','answered','failed','budget_limited'].includes(row.status));assert.equal(first!.status,'waiting_user');assert(first!.userQuestion);
  const original=await f.runtime.metadata(childId);const note=await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);assert.equal(note.threadReports[0]!.kind,'question');
  phase='answer1';await f.runtime.followUp(source.id,'Use record 73 for that original question.','record-answer');
  const second=await until(()=>f.runtime.status(childId),row=>row.status==='waiting_user'&&row.userQuestion?.id!==first!.userQuestion!.id);assert(second.userQuestion);
  await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===2);
  phase='answer2';await f.runtime.followUp(source.id,'Use column gross for the original advisor.','column-answer');
  const done=await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===3),reports=done.threadReports.filter(row=>row.kind==='consultation');assert.equal(reports.length,1);assert.equal(reports[0]!.requestId,'initial');assert.match(reports[0]!.summary,/FIRST_ADVICE ACTUAL_RECORD_73 gross/);assert.equal(notices,2);
  const after=await f.runtime.metadata(childId);assert.equal(after.deadlineAt,original.deadlineAt);assert.deepEqual(after.chatBudget,original.chatBudget);assert.equal((await f.runtime.status(childId)).goal,undefined);
  await assert.rejects(readFile(join(f.workspace,'forbidden.txt')),{code:'ENOENT'});await assert.rejects(f.runtime.followUp(childId,'Start other work.','not-a-question-answer'),/consultation/);
  phase='next';await f.runtime.followUp(source.id,'Ask a separate complete question in the same original consultation with this new budget.','new-question');
  const final=await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===4),answers=final.threadReports.filter(row=>row.kind==='consultation');assert.equal(answers.length,2);assert.notEqual(answers[0]!.requestId,answers[1]!.requestId);assert.match(answers.find(row=>row.requestId!=='initial')!.summary,/SECOND_ADVICE_81/);assert.equal((await f.runtime.list()).length,2);
});

test('cross-project consultation retains its pending question and original role through restart and a lost owner answer receipt',async t=>{
  let selected={id:'',revision:1},childId='',workspace='',phase='dispatch',reads=0,questionId='',notices=0;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(row=>row.role==='user')?.content),system=JSON.stringify(context.messages.filter(row=>row.role==='system'));
    if(system.includes('RECOVERY_CONSULT_ADVISOR')){
      assert(!hasTool(context,'write'));assert(!system.includes('LATER_CONSULT_ROLE'));
      if(text==='Use original 54.')return fauxAssistantMessage('RECOVERED_ADVICE TARGET_ORIGINAL_54');
      if(!rows.length){reads++;return call('read',{path:'target.txt'});}assert.match(JSON.stringify(rows[0]),/TARGET_ORIGINAL_54/);
      if(rows.length===1)return call('ask_user',{question:'Which original record is relevant?',options:['54','73']});return fauxAssistantMessage('CLARIFICATION_UNAVAILABLE');
    }
    if(text.includes('INDEPENDENT_THREAD_QUESTION')){notices++;questionId=JSON.parse(text.split('INDEPENDENT_THREAD_QUESTION ')[1]!).question.id;return fauxAssistantMessage('Which original record?');}
    if(text.includes('ASSISTANT_CONSULTATION_REPORT'))return fauxAssistantMessage('Original advisory reply received.');
    if(text==='Try another source.'||phase==='answer'){
      if(!rows.length)return call('thread_answer',{thread_id:childId,question_id:questionId,text:'Use original 54.'});
      assert.equal(rows[0]!.isError,true);assert.match(JSON.stringify(rows[0]),text==='Try another source.'?/original work question/:/Synthetic answer receipt lost/);return fauxAssistantMessage('Answer boundary checked.');
    }
    if(!rows.length)return call('assistant_consult',{assistant:selected,workspace,question:'Read the original target record and clarify before advising.',budget});
    assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));childId=value(rows[0]!).id;return fauxAssistantMessage('Consultation accepted.');
  },{maxDurationMs:120000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  workspace=join(f.directory,'other-project');await mkdir(workspace);await writeFile(join(workspace,'target.txt'),'TARGET_ORIGINAL_54');
  const role=await runtime.assistants.create({workspace,name:'Recovery advisor',instructions:'RECOVERY_CONSULT_ADVISOR',tools:['read']});selected={id:role.id,revision:1};
  const source=await runtime.create('Consult the other registered project advisor.',f.workspace,[],{chat:true,budget});
  const waiting=await until(async()=>childId?runtime.status(childId):undefined,row=>!!row&&['waiting_user','answered','failed'].includes(row.status));assert.equal(waiting!.status,'waiting_user');questionId=waiting!.userQuestion!.id;const before=await runtime.metadata(childId);
  await runtime.assistants.update(role.id,{revision:1,instructions:'LATER_CONSULT_ROLE',tools:['write']});await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);assert.equal((await runtime.status(childId)).userQuestion!.id,questionId);
  const stranger=await runtime.create('Try another source.',f.workspace,[],{chat:true,budget});await until(()=>runtime.status(stranger.id),row=>row.status==='answered');assert.equal((await runtime.status(childId)).userQuestion!.id,questionId);
  const original=runtime.threadQuestions.bind(runtime);let lost=false;t.mock.method(runtime,'threadQuestions',async(...args:Parameters<typeof original>)=>{const receipt=await original(...args);if(args[3]&&!lost){assert.deepEqual(await original(...args),receipt);lost=true;throw new Error('Synthetic answer receipt lost.');}return receipt;});
  phase='answer';await runtime.followUp(source.id,'Use original 54 for that original consultation.','answer-original');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&lost);await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  const done=await until(()=>runtime.status(source.id),row=>row.threadReports.length===2),report=done.threadReports.find(row=>row.kind==='consultation');assert.equal(report!.requestId,'initial');assert.match(report!.summary,/RECOVERED_ADVICE TARGET_ORIGINAL_54/);assert.equal(reads,1);assert.equal(notices,1);const after=await runtime.metadata(childId);assert.equal(after.deadlineAt,before.deadlineAt);assert.deepEqual(after.chatBudget,before.chatBudget);assert.equal((await runtime.status(childId)).assistant?.revision,1);
});

for(const boundary of ['legacy','expired'] as const)test(`consultation clarification preserves the original ${boundary} boundary`,async t=>{
  let selected={id:'',revision:1},childId='',phase='seed',questionId='',answerRejected=false;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(row=>row.role==='user')?.content),system=JSON.stringify(context.messages.filter(row=>row.role==='system'));
    if(system.includes('BOUNDARY_CONSULT_ADVISOR')){
      if(!rows.length)return call('ask_user',{question:'Which bounded original value?',options:['54','73']});assert.equal(rows[0]!.isError,true);return fauxAssistantMessage('LEGACY_QUESTION_UNAVAILABLE');
    }
    if(text.includes('INDEPENDENT_THREAD_QUESTION'))return fauxAssistantMessage('Waiting for original information.');
    if(text.includes('ASSISTANT_CONSULTATION_REPORT')||phase==='seed')return fauxAssistantMessage('Original source ready.');
    if(!rows.length)return phase==='answer'?call('thread_answer',{thread_id:childId,question_id:questionId,text:'Use original 54.'}):call('assistant_consult',{assistant:selected,question:'Clarify the original bounded value.',budget});
    if(phase==='answer'){assert.equal(rows[0]!.isError,true);answerRejected=true;}else{assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));childId=value(rows[0]!).id;}return fauxAssistantMessage('Original boundary preserved.');
  },{maxDurationMs:120000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const role=await runtime.assistants.create({workspace:f.workspace,name:'Boundary advisor',instructions:'BOUNDARY_CONSULT_ADVISOR',tools:['read','ask_user']});selected={id:role.id,revision:1};const source=await runtime.create('Original boundary source.',f.workspace,[],{chat:true,budget});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  if(boundary==='legacy'){const meta=await runtime.metadata(source.id);delete (meta as Record<string,unknown>).chatConsultationQuestions;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(meta));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();}
  phase='dispatch';await runtime.followUp(source.id,'Consult the original advisor.','dispatch-original');
  const state=await until(async()=>childId?runtime.status(childId):undefined,row=>!!row&&['waiting_user','answered','failed'].includes(row.status));
  if(boundary==='legacy'){assert.equal(state!.status,'answered');assert.equal(state!.userQuestion,null);assert.equal((await runtime.metadata(childId)).thread!.reportQuestions,undefined);return;}
  assert.equal(state!.status,'waiting_user');questionId=state!.userQuestion!.id;const original=await runtime.metadata(childId);await runtime.close();original.deadlineAt=original.createdAt;await writeFile(join(f.directory,'tasks',childId,'task.json'),JSON.stringify(original));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  phase='answer';await runtime.followUp(source.id,'Use original 54 after that expired wait.','expired-answer');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&answerRejected);
  const limited=await until(()=>runtime.status(childId),row=>row.control==='budget_limited');assert.equal(limited.userQuestion?.id,questionId);assert.equal((await runtime.metadata(childId)).deadlineAt,original.deadlineAt);const reported=await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.some(report=>report.kind==='consultation'));assert.equal(reported.threadReports.find(report=>report.kind==='consultation')!.requestId,'initial');
});
