import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { ChatSession,type ChatEvent } from '../src/chat.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const results=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(row:ToolResultMessage)=>JSON.parse(row.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:60000,maxTotalTokens:50000};

test('follow-up advice reuses one original readonly assistant history and returns each question separately',async t=>{
  let selected={id:'',revision:1},threadId='',phase='first',reads=0,reports=0,admissions=0,admission:ToolResultMessage|undefined;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('Consultation only:')){
      assert.match(system,/PINNED_CONTINUING_ROLE/);assert(!system.includes('LATER_ROLE'));assert(!hasTool(context,'write'));assert(!hasTool(context,'bash'));assert(!hasTool(context,'assistant_consult'));
      if(text==='First original question.'){
        if(!rows.length){reads++;return call('read',{path:'consult-material.txt'});}assert.match(JSON.stringify(rows[0]),/ORIGINAL_37/);return fauxAssistantMessage('Original advice remembers record ORIGINAL_37.');
      }
      assert.match(JSON.stringify(context.messages),/Original advice remembers record ORIGINAL_37/);
      if(!rows.length)return call('write',{path:'must-not-change.txt',content:'Must fail even after role edit.'});assert.equal(rows[0]!.isError,true);return fauxAssistantMessage('Second advice uses the earlier ORIGINAL_37 context.');
    }
    if(text.includes('ASSISTANT_CONSULTATION_REPORT')){reports++;return fauxAssistantMessage('Original advisory result received.');}
    if(phase==='inspect'){
      if(!rows.length)return call('assistant_consult_result',{thread_id:threadId});assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));assert.match(value(rows[0]!).summary,/Second advice/);return fauxAssistantMessage('Current original advice inspected.');
    }
    if(!rows.length)return call('assistant_consult',{assistant:selected,question:phase==='first'?'First original question.':'Second original question.',budget,...(phase==='first'?{}:{thread_id:threadId})});
    admission=rows[0];admissions++;if(!admission!.isError){const receipt=value(admission!);if(!threadId)threadId=receipt.id;else assert.equal(receipt.id,threadId);}return fauxAssistantMessage('Consultation admission inspected.');
  },{maxDurationMs:60000});t.after(()=>f.close());
  await writeFile(join(f.workspace,'consult-material.txt'),'ORIGINAL_37');const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Continuing specialist',instructions:'PINNED_CONTINUING_ROLE',tools:['read','write','bash']});selected={id:role.id,revision:1};
  const source=await f.runtime.create('Consult the selected specialist about the original record.',f.workspace,[],{chat:true});await until(()=>f.runtime.status(source.id),row=>row.status==='answered');assert.equal(admission?.isError,false,JSON.stringify(admission));await until(async()=>{const row=await f.runtime.status(source.id),targets=await f.runtime.list();return {status:row.status,reports:row.threadReports.length,targets:targets.filter(task=>task.consultation).map(task=>({id:task.id,status:task.status,control:task.control}))};},row=>row.reports===1);assert.equal(reports,1);
  await f.runtime.assistants.update(role.id,{revision:1,instructions:'LATER_ROLE',tools:['write','bash']});await writeFile(join(f.workspace,'consult-material.txt'),'LATER_99');phase='second';await f.runtime.followUp(source.id,'Ask the same original specialist a follow-up using its previous context and another explicit budget.','continue-advice');
  await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&admissions===2);assert.equal(admission!.isError,false,JSON.stringify(admission));
  const done=await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===2);assert.equal(reports,2);assert.equal(reads,1);assert.equal((await f.runtime.list()).filter(task=>task.consultation).length,1);assert.equal((await f.runtime.status(threadId)).goal,undefined);assert.equal(done.goal,undefined);await assert.rejects(readFile(join(f.workspace,'must-not-change.txt')),{code:'ENOENT'});
  phase='inspect';await f.runtime.followUp(source.id,'Read the current original advice.','inspect-continuation');await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:inspect-continuation');
  const events:ChatEvent[]=[],terminal=new ChatSession({healthy:async()=>true,async request<T>(){return await f.runtime.status(source.id) as T;}},event=>events.push(event));terminal.taskId=source.id;await terminal.poll();await terminal.poll();assert.equal(events.filter(event=>event.text.includes('助手咨询回传')).length,2);
});

test('continued question replay survives lost receipt and restart and each explicit token grant applies only to its own question',async t=>{
  let selected={id:'',revision:1},threadId='',phase='first',secondRuns=0,reports=0,latest:ToolResultMessage|undefined;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('Consultation only:')){if(text==='Second one-token advice.')secondRuns++;return fauxAssistantMessage(text==='Third fresh-budget advice.'?'Third original advice.':'A bounded original advisory answer.');}
    if(text.includes('ASSISTANT_CONSULTATION_REPORT')){reports++;return fauxAssistantMessage('Original status received.');}
    if(!rows.length)return call('assistant_consult',{assistant:selected,question:phase==='first'?'First advice.':phase==='second'?'Second one-token advice.':'Third fresh-budget advice.',budget:phase==='second'?{...budget,maxTotalTokens:1}:budget,...(phase==='first'?{}:{thread_id:threadId})});
    latest=rows[0];if(!latest!.isError)threadId=value(latest!).id;return fauxAssistantMessage('Original consultation receipt checked.');
  },{maxDurationMs:60000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const role=await runtime.assistants.create({workspace:f.workspace,name:'Budget specialist',instructions:'Original advice.',tools:[]});selected={id:role.id,revision:1};const source=await runtime.create('Ask the budget specialist.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);
  const original=runtime.consultAssistant.bind(runtime);let lost=false;t.mock.method(runtime,'consultAssistant',async(...args:Parameters<typeof original>)=>{const result=await original(...args);if(args[1].thread_id&&!lost){assert.deepEqual(await original(...args),result);await assert.rejects(original(args[0],{...args[1],question:'Changed replay question.'},args[2]),/different|conflict|match/);lost=true;throw new Error('Synthetic consultation response lost.');}return result;});
  phase='second';await runtime.followUp(source.id,'Ask the same thread under a one-token total new grant.','limited-continuation');await until(()=>runtime.status(source.id),row=>row.threadReports.length===2);assert.equal(secondRuns,1);assert.equal(latest!.isError,true);assert.match(JSON.stringify(latest),/Synthetic consultation response lost/);assert((await runtime.status(source.id)).threadReports.some(report=>report.kind==='consultation'&&report.status==='budget_limited'));await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();assert.equal(reports,2);
  phase='third';await runtime.followUp(source.id,'Ask again with a fresh explicit budget, preserving history.','fresh-continuation');const done=await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===3);assert.equal(reports,3);assert.equal((await runtime.list()).filter(task=>task.consultation).length,1);assert(done.threadReports.some(report=>report.kind==='consultation'&&report.summary==='Third original advice.'));
});

test('running, paused, cancelled, other-source and historical consultation targets do not accept unowned continued work',async t=>{
  let selected={id:'',revision:1},threadId='',mode='first',attempts=0,latest:ToolResultMessage|undefined;const held=Promise.withResolvers<void>();
  const f=await scriptedFixture(async(context,signal)=>{
    const rows=results(context),system=JSON.stringify(context.messages.filter(message=>message.role==='system')),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(system.includes('Consultation only:')){await Promise.race([held.promise,new Promise<void>(done=>signal?.addEventListener('abort',()=>done(),{once:true}))]);return fauxAssistantMessage('Original held consultation.');}
    if(text.includes('ASSISTANT_CONSULTATION_REPORT'))return fauxAssistantMessage('Original stopped status.');
    if(!rows.length)return call('assistant_consult',{assistant:selected,question:'Original held question.',budget,...(mode==='first'?{}:{thread_id:threadId})});latest=rows[0];attempts++;if(!latest!.isError)threadId=value(latest!).id;return fauxAssistantMessage('Original scope checked.');
  });let runtime=f.runtime;t.after(async()=>{held.resolve();await runtime.close();await f.close();});const role=await runtime.assistants.create({workspace:f.workspace,name:'Held advisor',instructions:'Advise.',tools:[]});selected={id:role.id,revision:1};const source=await runtime.create('Consult this advisor.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');mode='reuse';
  await runtime.followUp(source.id,'Ask the running same advisor again.','busy-continuation');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:busy-continuation');assert.equal(latest!.isError,true);
  const stranger=await runtime.create('Continue another source advisor.',f.workspace,[],{chat:true});await until(()=>runtime.status(stranger.id),row=>row.status==='answered');assert.equal(latest!.isError,true);await runtime.pause(threadId);await runtime.followUp(source.id,'Try the paused advisor.','paused-continuation');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:paused-continuation');assert.equal(latest!.isError,true);await runtime.cancel(threadId);
  const before=attempts;await runtime.followUp(source.id,'Try the cancelled advisor.','cancelled-continuation');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&attempts>before);assert.equal(latest!.isError,true);
  const old=await runtime.metadata(source.id);old.chatConsultations=true;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();const historicalAttempts=attempts;await runtime.followUp(source.id,'Try the historical advice schema.','old-continuation');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&attempts>historicalAttempts);assert.equal(latest!.isError,true);assert.equal((await runtime.list()).filter(task=>task.consultation).length,1);
});
