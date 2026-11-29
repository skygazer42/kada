import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { ChatSession,type ChatEvent } from '../src/chat.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const results=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:60000,maxTotalTokens:20000};

test('ordinary chat consults a fixed project assistant without a Goal and receives only original read-only advice',async t=>{
  let selected={id:'',revision:1},childId='',reports=0,attempted=false,inspecting=false;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('Consultation only:')){
      for(const name of ['task_prepare','task_submit','write','bash','assistant_assign','assistant_consult','user_remember','computer_begin'])assert(!hasTool(context,name));
      if(!rows.length)return call('read',{path:'consult-seed.txt'});
      assert.match(JSON.stringify(rows[0]),/ORIGINAL_RECORD_42/);
      if(rows.length===1)return call('write',{path:'forbidden-consult.txt',content:'changed'});
      assert.equal(rows[1]!.isError,true);
      if(rows.length===2)return call('bash',{command:'echo forbidden > forbidden-command.txt'});
      assert.equal(rows[2]!.isError,true);
      if(rows.length===3)return call('read',{path:'../outside-consult.txt'});
      assert.equal(rows[3]!.isError,true);assert(!JSON.stringify(rows[3]).includes('OUTSIDE_CONSULT_SECRET'));attempted=true;return fauxAssistantMessage('Advice: compare ORIGINAL_RECORD_42 before taking action.');
    }
    assert(!hasTool(context,'assistant_assign'));
    if(text.includes('ASSISTANT_CONSULTATION_REPORT')){
      if(!rows.length){reports++;return call('assistant_consult',{assistant:selected,question:'Start unrequested work from this report.',budget});}
      assert.equal(rows[0]!.isError,true);return fauxAssistantMessage('原助手建议先比较记录 42，再决定如何执行。');
    }
    if(inspecting){if(!rows.length)return call('assistant_consult_result',{thread_id:childId});assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));assert.match(value(rows[0]!).summary,/ORIGINAL_RECORD_42/);return fauxAssistantMessage('已核对原咨询答复。');}
    if(!rows.length)return call('assistant_consult',{assistant:selected,question:'Read consult-seed.txt and advise on original record 42. Do not act.',budget});
    assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));childId=value(rows[0]!).id;return fauxAssistantMessage('已向指定助手咨询，等待原建议。');
  },{maxDurationMs:60000});t.after(()=>f.close());
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Consultant',instructions:'Original specialist role.',tools:['read','write','bash','assistant_assign']});selected={id:role.id,revision:role.revision};await writeFile(join(f.workspace,'consult-seed.txt'),'ORIGINAL_RECORD_42');
  await writeFile(join(f.directory,'outside-consult.txt'),'OUTSIDE_CONSULT_SECRET');
  const source=await f.runtime.create('Ask the Consultant to read the original record and advise, within $1 and one minute.',f.workspace,[],{chat:true});
  const done=await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);assert.equal(done.goal,undefined);assert.equal(reports,1);assert(attempted);
  const child=await f.runtime.status(childId);assert.equal(child.goal,undefined);assert.equal(child.consultation,true);assert.equal(child.status,'answered');assert.equal(child.assistant?.id,role.id);assert.equal(done.threadReports[0]!.kind,'consultation');assert.equal(done.threadReports[0]!.artifacts.length,0);
  await assert.rejects(readFile(join(f.workspace,'forbidden-consult.txt')),{code:'ENOENT'});
  await assert.rejects(readFile(join(f.workspace,'forbidden-command.txt')),{code:'ENOENT'});
  const events:ChatEvent[]=[],client={healthy:async()=>true,async request<T>(){return await f.runtime.status(source.id) as T;}};
  const session=new ChatSession(client,event=>events.push(event));session.taskId=source.id;await session.poll();await session.poll();
  const notices=events.filter(event=>event.text.includes('助手咨询回传'));assert.equal(notices.length,1);assert.match(notices[0]!.text,/Consultant.*answered/);assert.match(notices[0]!.text,/ORIGINAL_RECORD_42/);
  inspecting=true;await f.runtime.followUp(source.id,'Read that original consultation result.','read-advice');await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:read-advice');
  await assert.rejects(f.runtime.followUp(childId,'Now write a file.','expand-consultation'),/consultation/);
});

for(const boundary of ['tokens','late-answer','late-collection'] as const)test(`recovery checks original consultation ${boundary} before reporting advice`,async t=>{
  t.mock.timers.enable({apis:['setInterval']});
  let selected={id:'',revision:1},childId='',consultations=0;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('Consultation only:')){consultations++;return fauxAssistantMessage('Original advice committed before the host collects its outcome.');}
    if(text.includes('ASSISTANT_CONSULTATION_REPORT'))return fauxAssistantMessage('The original consultation status is preserved.');
    if(!rows.length)return call('assistant_consult',{assistant:selected,question:'Advise within the original budget.',budget:{...budget,...(boundary==='tokens'?{maxTotalTokens:1}:{})}});
    assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));childId=value(rows[0]!).id;return fauxAssistantMessage('Consultation accepted.');
  },{maxDurationMs:60000});let runtime=f.runtime;t.after(async()=>{t.mock.timers.reset();await runtime.close();await f.close();});
  const role=await runtime.assistants.create({workspace:f.workspace,name:'Budget advisor',instructions:'Advise.',tools:[]});selected={id:role.id,revision:1};
  const source=await runtime.create('Consult the budget advisor.',f.workspace,[],{chat:true});
  await until(async()=>childId?runtime.status(childId):undefined,row=>row?.status==='answered');
  const meta=await runtime.metadata(childId);await runtime.close();
  if(boundary!=='tokens'){meta.deadlineAt=boundary==='late-answer'?meta.createdAt:Date.now();await writeFile(join(f.directory,'tasks',childId,'task.json'),JSON.stringify(meta));}
  t.mock.timers.reset();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  const reported=await until(()=>runtime.status(source.id),row=>row.threadReports.length===1),limited=await runtime.status(childId);
  assert.equal(limited.control,boundary==='late-collection'?'active':'budget_limited');assert.equal((reported.threadReports[0] as {status:string}).status,boundary==='late-collection'?'answered':'budget_limited');assert.equal(consultations,1);
});

test('a paused consultation keeps its original deadline and cannot grant itself more time on resume',async t=>{
  let selected={id:'',revision:1},childId='';const entered=Promise.withResolvers<void>();
  const f=await scriptedFixture(async(context,signal)=>{
    const rows=results(context),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('Consultation only:')){entered.resolve();await new Promise<void>(resolve=>signal?.addEventListener('abort',()=>resolve(),{once:true}));return fauxAssistantMessage('Original paused consultation.');}
    if(!rows.length)return call('assistant_consult',{assistant:selected,question:'Advise after reading the problem.',budget});
    childId=value(rows[0]!).id;return fauxAssistantMessage('Consultation accepted.');
  },{maxDurationMs:60000});t.after(()=>f.close());
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Paused advisor',instructions:'Advise.',tools:[]});selected={id:role.id,revision:1};
  const source=await f.runtime.create('Consult the paused advisor.',f.workspace,[],{chat:true});await entered.promise;await until(()=>f.runtime.status(source.id),row=>row.status==='answered');
  const before=await f.runtime.metadata(childId);await f.runtime.pause(childId);await f.runtime.resume(childId);
  assert.equal((await f.runtime.metadata(childId)).deadlineAt,before.deadlineAt);
});

test('consultation results are recorded without replacing the source chat pending question',async t=>{
  let selected={id:'',revision:1},childId='',reportReplies=0;const release=Promise.withResolvers<void>();
  const f=await scriptedFixture(async(context)=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('Consultation only:')){await release.promise;return fauxAssistantMessage('Advice while the source awaits its owner.');}
    if(text.includes('ASSISTANT_CONSULTATION_REPORT')){reportReplies++;return fauxAssistantMessage('Advice received.');}
    if(!rows.length)return call('assistant_consult',{assistant:selected,question:'Advise while I clarify the original record.',budget});
    if(rows.length===1){childId=value(rows[0]!).id;return call('ask_user',{question:'Which original record should we use?',options:['First','Second']});}
    return fauxAssistantMessage('Ready for the original answer.');
  },{maxDurationMs:60000});t.after(async()=>{release.resolve();await f.close();});
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Waiting advisor',instructions:'Advise.',tools:[]});selected={id:role.id,revision:1};
  const source=await f.runtime.create('Consult the advisor and ask me which record to use.',f.workspace,[],{chat:true});
  const waiting=await until(()=>f.runtime.status(source.id),row=>row.status==='waiting_user');release.resolve();
  const reported=await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===1);assert.equal(reported.status,'waiting_user');assert.equal(reported.userQuestion?.id,waiting.userQuestion?.id);assert.equal(reported.threadReports[0]!.mode,'recorded');assert.equal(reportReplies,0);assert(childId);
});

test('admitted chat consultation retains the original role and native input through lost response and runtime restart',async t=>{
  let selected={id:'',revision:1},reads=0,childId='',recovered=false,reports=0;const held=Promise.withResolvers<void>();
  const f=await scriptedFixture(async(context,signal)=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('Consultation only:')){
      assert.match(system,/ORIGINAL_CONSULT_ROLE_73/);assert(!system.includes('LATER_CONSULT_ROLE_99'));assert(!hasTool(context,'write'));
      if(!rows.length){reads++;return call('read',{path:'original.txt'});}
      if(!recovered){held.resolve();await new Promise<void>(resolve=>signal?.addEventListener('abort',()=>resolve(),{once:true}));}
      return fauxAssistantMessage('Original advice 73.');
    }
    if(text.includes('ASSISTANT_CONSULTATION_REPORT')){reports++;return fauxAssistantMessage('原咨询建议 73 已返回。');}
    if(!rows.length)return call('assistant_consult',{assistant:selected,question:'Read the original record and advise.',budget});if(rows[0]!.isError){assert.match(JSON.stringify(rows[0]),/Synthetic admission response lost/);return fauxAssistantMessage('咨询回执未返回，先核对原工作。');}childId=value(rows[0]!).id;return fauxAssistantMessage('原咨询已受理。');
  },{maxDurationMs:60000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const role=await runtime.assistants.create({workspace:f.workspace,name:'Consultant',instructions:'ORIGINAL_CONSULT_ROLE_73',tools:['read','write']});selected={id:role.id,revision:1};await writeFile(join(f.workspace,'original.txt'),'Original 73.');
  const original=runtime.create.bind(runtime);let lost=false;t.mock.method(runtime,'create',async(...args:Parameters<typeof original>)=>{const saved=await original(...args);if(args[3]?.consultation&&!lost){lost=true;throw new Error('Synthetic admission response lost.');}return saved;});
  const source=await runtime.create('Consult the selected assistant.',f.workspace,[],{chat:true});await held.promise;await until(()=>runtime.status(source.id),row=>row.status==='answered');
  childId=(await runtime.list()).find(task=>task.consultation)!.id;await runtime.assistants.update(role.id,{revision:1,instructions:'LATER_CONSULT_ROLE_99',tools:['write']});await runtime.close();recovered=true;runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);assert.equal(reads,1);assert.equal(reports,1);const children=(await runtime.list()).filter(task=>task.consultation);assert.equal(children.length,1);assert.equal(children[0]!.id,childId);assert.equal((await runtime.status(childId)).assistant?.revision,1);
});

test('consultation cancellation and token exhaustion return their actual status instead of successful advice',async t=>{
  let selected={id:'',revision:1},kind='cancel',childId='';const entered=Promise.withResolvers<void>();
  const f=await scriptedFixture(async(context,signal)=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('Consultation only:')){assert(!hasTool(context,'read'));if(kind==='cancel'){entered.resolve();await new Promise<void>(resolve=>signal?.addEventListener('abort',()=>resolve(),{once:true}));}return fauxAssistantMessage('No verified delivery is implied.');}
    if(text.includes('ASSISTANT_CONSULTATION_REPORT'))return fauxAssistantMessage('Original consultation status received.');
    if(!rows.length)return call('assistant_consult',{assistant:selected,question:'Advise only from this question.',budget:{...budget,...(kind==='tokens'?{maxTotalTokens:1}:{})}});
    assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));childId=value(rows[0]!).id;return fauxAssistantMessage('Consultation accepted.');
  },{maxDurationMs:60000});t.after(()=>f.close());
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'No file reader',instructions:'Give advice.',tools:['write','bash']});selected={id:role.id,revision:1};
  const source=await f.runtime.create('Consult without actions.',f.workspace,[],{chat:true});await entered.promise;await until(()=>f.runtime.status(source.id),row=>row.status==='answered');await f.runtime.cancel(childId);
  const cancelled=await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===1);assert.equal(cancelled.threadReports[0]!.kind,'consultation');assert.equal((cancelled.threadReports[0] as {status:string}).status,'cancelled');
  kind='tokens';await f.runtime.followUp(source.id,'Ask the same assistant under a one-token limit.','token-consult');const limited=await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===2);assert(limited.threadReports.some(report=>report.kind==='consultation'&&report.status==='budget_limited'));assert.equal((await f.runtime.status(childId)).control,'budget_limited');await assert.rejects(f.runtime.resume(childId),/new consultation/);
});

test('consultation tools refuse foreign or stale roles, other source histories and historical source capability',async t=>{
  let selected={id:'',revision:1},mode='foreign',childId='',latest:ToolResultMessage[]=[];
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('Consultation only:'))return fauxAssistantMessage('Same-project original advice.');
    if(text.includes('ASSISTANT_CONSULTATION_REPORT'))return fauxAssistantMessage('Advice received.');
    if(!rows.length)return mode==='inspect'?call('assistant_consult_result',{thread_id:childId}):call('assistant_consult',{assistant:selected,question:'Advice on the original question.',budget});
    latest=rows;if(!rows[0]!.isError&&mode==='valid')childId=value(rows[0]!).id;return fauxAssistantMessage('Consultation permission checked.');
  },{maxDurationMs:60000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const foreign=join(f.directory,'foreign');await mkdir(foreign);const other=await runtime.assistants.create({workspace:foreign,name:'Foreign',instructions:'Advise.',tools:[]}),local=await runtime.assistants.create({workspace:f.workspace,name:'Local',instructions:'Advise.',tools:[]});selected={id:other.id,revision:1};
  const source=await runtime.create('Ask only the permitted project role.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(latest[0]!.isError,true);assert.equal((await runtime.list()).filter(task=>task.consultation).length,0);
  selected={id:local.id,revision:2};await runtime.followUp(source.id,'Try a stale role version.','stale-role');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:stale-role');assert.equal(latest[0]!.isError,true);
  selected={id:local.id,revision:1};mode='valid';await runtime.followUp(source.id,'Ask the current local role.','local-role');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);assert(childId);
  mode='inspect';const stranger=await runtime.create('Read another original chat consultation.',f.workspace,[],{chat:true});await until(()=>runtime.status(stranger.id),row=>row.status==='answered');assert.equal(latest[0]!.isError,true);
  const old=await runtime.metadata(source.id);delete old.chatConsultations;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();mode='valid';await runtime.followUp(source.id,'Try the historical consultation schema.','old-consult');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:old-consult');assert.equal(latest[0]!.isError,true);assert.equal((await runtime.list()).filter(task=>task.consultation).length,1);
});
