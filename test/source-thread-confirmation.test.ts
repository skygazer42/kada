import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:net';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage } from '@earendil-works/pi-ai';
import { ChatSession } from '../src/chat.js';
import { createClient,type ThreadPlan } from '../src/client.js';
import { serve } from '../src/server.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const budget={maxEstimatedCostUsd:0.75,maxDurationMs:45000,maxTotalTokens:30000};
const brief={outcome:'Review and deliver original plan record 72.',deliverables:['plan-work.txt'],inputs:['Original record 72'],scope:['PLAN_SCOPE_ONLY'],assumptions:['Confirm this exact plan.'],questions:[],budget,
  checks:[{type:'file_contains',path:'plan-work.txt',text:'Original plan 72.'}],criteria:[{text:'Deliver original record 72.',method:'inspect'}]};

async function fixture(t:{after(fn:()=>Promise<void>):void}){
  let childId='',writes=0,reports=0;
  const f=await scriptedFixture(context=>{
    const system=JSON.stringify(context.messages.filter(message=>message.role==='system')),text=String(context.messages.findLast(message=>message.role==='user')?.content),rows=context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    if(system.includes('SOURCE_PLAN_WORKER')){
      if(hasTool(context,'task_prepare'))return call('task_prepare',{...brief,...(text.includes('Revise the plan')?{outcome:'Revised original plan 72.',budget:{...budget,maxEstimatedCostUsd:0.5}}:{})});
      if(!rows.length){writes++;return call('write',{path:'plan-work.txt',content:'Original plan 72.'});}
      return call('task_submit',{summary:'Original plan 72 delivered.',artifacts:['plan-work.txt'],criteria:[{id:1,status:'passed',evidence:'The original record is in the delivered file.'}]});
    }
    assert(!hasTool(context,'thread_confirm'));if(text.includes('INDEPENDENT_THREAD_REPORT')){reports++;return fauxAssistantMessage('The original confirmed plan delivered its file.');}
    return fauxAssistantMessage(childId?'/confirm '+childId:'Original source ready.');
  },{maxDurationMs:60000});await f.runtime.close();
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const port=(socket.address() as {port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));
  const settings={...f.settings,port},server=await serve(settings,{models:f.models});t.after(async()=>{await server.close();await f.close();});
  const client=createClient(settings),events:string[]=[],terminal=new ChatSession(client,event=>events.push(event.text),f.workspace);
  const role=await server.runtime.assistants.create({workspace:f.workspace,name:'Original plan assistant',instructions:'SOURCE_PLAN_WORKER',tools:['write']});
  await terminal.handle('Ask the original plan assistant to prepare original record 72.');const sourceId=terminal.taskId!;await until(()=>server.runtime.status(sourceId),row=>row.status==='answered');
  childId=(await client.request<{id:string}>(`/v1/tasks/${sourceId}/threads`,'POST',{title:'Original plan work',message:'Prepare and deliver original plan record 72.',requestId:'source-plan',assistant:{id:role.id,revision:1},budget,reportBack:true})).id;
  await until(()=>server.runtime.status(childId),row=>row.status==='awaiting_confirmation');
  return {f,server,settings,client,terminal,events,sourceId,childId,writes:()=>writes,reports:()=>reports};
}

test('owner reviews an independent assistant plan in the original terminal and confirms the displayed version with lost-response replay',async t=>{
  const f=await fixture(t);await f.terminal.handle('/plans');
  const displayed=f.events.join('\n');assert.match(displayed,/Original plan assistant/);assert.match(displayed,/PLAN_SCOPE_ONLY/);assert.match(displayed,/Original record 72/);assert.match(displayed,/file_contains/);assert.match(displayed,/0\.75/);assert.match(displayed,new RegExp('/confirm '+f.childId));assert.equal(f.terminal.taskId,f.sourceId);assert.equal(f.writes(),0);
  await f.terminal.handle('可以');await until(()=>f.server.runtime.status(f.sourceId),row=>row.status==='answered');await f.terminal.poll();assert.equal(f.writes(),0);assert.equal((await f.server.runtime.status(f.childId)).goal?.confirmation,undefined);
  let lost=false;const terminal=new ChatSession({healthy:f.client.healthy,async request<T>(path:string,method?:string,body?:unknown){const result=await f.client.request<T>(path,method,body);if(path.endsWith('/thread-plans/'+f.childId)&&method==='POST'&&!lost){lost=true;throw new Error('Synthetic confirmation response lost.');}return result;}},event=>f.events.push(event.text));terminal.taskId=f.sourceId;
  await assert.rejects(terminal.handle('/confirm '+f.childId),/\/plans/);await terminal.handle('/plans');
  await assert.rejects(terminal.handle('/confirm '+f.childId),/Synthetic confirmation response lost/);const first=(await f.server.runtime.status(f.childId)).goal!.confirmation!;
  await terminal.handle('/confirm '+f.childId);await until(async()=>{const row=await f.server.runtime.status(f.childId);return {status:row.status,phase:row.goal?.phase,reason:row.goal?.reason};},row=>row.status==='completed',5000);await until(()=>f.server.runtime.status(f.sourceId),row=>row.threadReports.length===1);const done=await f.server.runtime.status(f.childId);
  assert.equal(done.status,'completed');assert.equal(done.goal!.confirmation!.deadlineAt,first.deadlineAt);assert.equal(done.goal!.costLimit,budget.maxEstimatedCostUsd);assert.equal(f.writes(),1);assert.equal(f.reports(),1);assert.equal(terminal.taskId,f.sourceId);assert.equal(await readFile(join(f.f.workspace,'plan-work.txt'),'utf8'),'Original plan 72.');assert(done.goal!.mechanical!.results.every(row=>row.passed));
});

test('a revised independent plan must be displayed again before source confirmation, and another source cannot confirm it',async t=>{
  const f=await fixture(t);await f.terminal.handle('/plans');const old=(await f.client.request<ThreadPlan[]>(`/v1/tasks/${f.sourceId}/thread-plans`))[0]!;
  const other=await f.server.runtime.create('Another original local chat.',f.f.workspace,[],{chat:true});await until(()=>f.server.runtime.status(other.id),row=>row.status==='answered');
  assert.deepEqual(await f.client.request(`/v1/tasks/${other.id}/thread-plans`),[]);await assert.rejects(f.client.request(`/v1/tasks/${other.id}/thread-plans/${f.childId}`,'POST',{revision:old.goal.brief.revision,digest:old.briefDigest}),/source|original|dispatched|原/);
  await f.server.runtime.followUp(f.childId,'Revise the plan and use a total $0.5 budget.','revise-source-plan');const revised=await until(()=>f.server.runtime.status(f.childId),row=>row.status==='awaiting_confirmation'&&row.briefDigest!==old.briefDigest);
  await assert.rejects(f.terminal.handle('/confirm '+f.childId),/更新|最新|version/i);assert.equal(f.writes(),0);await f.terminal.handle('/plans');assert(f.events.some(text=>text.includes('Revised original plan 72.')));
  await f.terminal.handle('/confirm '+f.childId);const done=await until(()=>f.server.runtime.status(f.childId),row=>row.status==='completed');assert.equal(done.goal!.confirmation!.digest,revised.briefDigest);assert.equal(done.goal!.costLimit,0.5);assert.equal(f.writes(),1);
});

test('source plan endpoints require owner authentication and respect source pause, target cancellation and body scope',async t=>{
  const f=await fixture(t),path=`/v1/tasks/${f.sourceId}/thread-plans`,plans=await f.client.request<ThreadPlan[]>(path),plan=plans[0]!,body={revision:plan.goal.brief.revision,digest:plan.briefDigest};
  assert.equal((await fetch(`http://127.0.0.1:${f.settings.port}${path}`)).status,401);assert.equal((await fetch(`http://127.0.0.1:${f.settings.port}${path}/${f.childId}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})).status,401);
  await assert.rejects(f.client.request(path+'/'+f.childId,'POST',{...body,permissions:'all'}),/revision|digest|方案|字段/);
  await f.server.runtime.pause(f.sourceId);await assert.rejects(f.client.request(path+'/'+f.childId,'POST',body),/paused|暂停|active/);assert.equal(f.writes(),0);
  await f.server.runtime.resume(f.sourceId);await f.server.runtime.cancel(f.childId);assert.deepEqual(await f.client.request(path),[]);await assert.rejects(f.client.request(path+'/'+f.childId,'POST',body),/cancelled|取消/);assert.equal(f.writes(),0);
});
