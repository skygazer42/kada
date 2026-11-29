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

async function fixture(){
  const state={selected:{id:'',revision:1},threadId:'',writes:[0,0],reads:0,secondRuns:0,reports:0,grant:{...budget},admissions:[] as ToolResultMessage[]};
  const continuation=()=>({thread_id:state.threadId,assistant:state.selected,message:'SECOND_ASSIGNMENT: reuse the original read fact to deliver second.txt.',budget:state.grant});
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('PINNED_STANDING_WORK_38')){
      assert(!system.includes('LATER_ROLE_99'));assert(!hasTool(context,'bash'));
      const second=JSON.stringify(context.messages).includes('SECOND_ASSIGNMENT'),index=Number(second),path=second?'second.txt':'first.txt';
      if(second){state.secondRuns++;assert.match(JSON.stringify(context.messages),/FIRST_READ_FACT_38/);}
      if(hasTool(context,'task_prepare')){assert(!hasTool(context,'write'));return call('task_prepare',{outcome:second?'SECOND_ASSIGNMENT':'FIRST_ASSIGNMENT',deliverables:[path],inputs:[],scope:['Original project'],assumptions:[],questions:[],criteria:[{text:'Deliver the original fact.',method:'inspect'}]});}
      if(!second&&!rows.some(row=>row.toolName==='read')){state.reads++;return call('read',{path:'seed.txt'});}
      if(!rows.some(row=>row.toolName==='write')){state.writes[index]++;return call('write',{path,content:'FIRST_READ_FACT_38 '+(second?'second':'first')});}
      return call('task_submit',{summary:second?'SECOND_ASSIGNMENT delivered.':'FIRST_ASSIGNMENT delivered.',artifacts:[path],criteria:[{id:1,status:'passed',evidence:'Read original fact and self-checked exact delivered bytes.'}]});
    }
    if(text.includes('INDEPENDENT_THREAD_REPORT')){
      if(!rows.length){state.reports++;return call('continue_thread',continuation());}
      assert.equal(rows[0]!.isError,true);return fauxAssistantMessage('已收到原核验交付，等待用户新要求。');
    }
    if(!rows.length)return text.includes('CONTINUE_OWNER')?call('continue_thread',continuation()):call('start_thread',{title:'Original standing worker',message:'FIRST_ASSIGNMENT: read seed.txt and deliver first.txt.',assistant:state.selected,budget,report_back:true});
    state.admissions.push(rows[0]!);if(!rows[0]!.isError)state.threadId=value(rows[0]!).id;return fauxAssistantMessage('已交给原助手准备，请核对方案后确认。');
  },{maxDurationMs:60000});
  await writeFile(join(f.workspace,'seed.txt'),'FIRST_READ_FACT_38');
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Standing worker',instructions:'PINNED_STANDING_WORK_38',tools:['read','write']});state.selected={id:role.id,revision:1};
  const source=await f.runtime.create('Dispatch the first original work and report back.',f.workspace,[],{chat:true});await until(()=>f.runtime.status(source.id),row=>row.status==='answered');assert.equal(state.admissions.at(-1)?.isError,false,JSON.stringify(state.admissions));
  const prepared=await until(()=>f.runtime.status(state.threadId),row=>row.status==='awaiting_confirmation');
  return {f,state,source,prepared,continuation};
}

test('same assistant thread retains real work history but needs a new confirmed brief and returns each verified delivery',async t=>{
  const {f,state,source,prepared}=await fixture();t.after(()=>f.close());
  await f.runtime.confirm(state.threadId,prepared.goal!.brief!.revision,prepared.briefDigest!);await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);
  await writeFile(join(f.workspace,'seed.txt'),'LATER_DIFFERENT_FACT');await f.runtime.assistants.update(state.selected.id,{revision:1,instructions:'LATER_ROLE_99',tools:['read','write','bash']});
  await f.runtime.followUp(source.id,'CONTINUE_OWNER: ask the same worker to do the second assignment with a new budget.','second-work');await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&state.admissions.length===2);
  assert.equal(state.admissions.at(-1)!.isError,false,JSON.stringify(state.admissions.at(-1)));const receipt=value(state.admissions.at(-1)!);assert.equal(receipt.id,prepared.id);assert.equal(receipt.confirmationRequired,true);
  const second=await until(()=>f.runtime.status(state.threadId),row=>row.status==='awaiting_confirmation');assert(second.goal!.brief!.revision>prepared.goal!.brief!.revision);assert.equal(second.goal!.confirmation,undefined);assert.deepEqual(second.goal!.brief!.budget,budget);assert.deepEqual(state.writes,[1,0]);assert.equal(state.reads,1);assert.equal(second.assistant!.revision,1);assert.equal((await f.runtime.status(source.id)).goal,undefined);
  await assert.rejects(readFile(join(f.workspace,'second.txt')),{code:'ENOENT'});await assert.rejects(f.runtime.confirm(state.threadId,prepared.goal!.brief!.revision,prepared.briefDigest!),/更新|revision|changed/);
  await f.runtime.confirm(state.threadId,second.goal!.brief!.revision,second.briefDigest!);const confirmed=await f.runtime.status(state.threadId);assert.equal(confirmed.goal!.costLimit,second.goal!.assignment!.costBase+budget.maxEstimatedCostUsd);assert.equal(confirmed.goal!.tokenLimit,second.goal!.assignment!.tokenBase+budget.maxTotalTokens);const returned=await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===2);
  assert.equal(await readFile(join(f.workspace,'second.txt'),'utf8'),'FIRST_READ_FACT_38 second');assert.deepEqual(state.writes,[1,1]);assert.equal(state.reads,1);assert.equal(state.reports,2);assert.equal((await f.runtime.list()).length,2);assert.notEqual(returned.threadReports[0]!.reportId,returned.threadReports[1]!.reportId);
  const events:ChatEvent[]=[],client={healthy:async()=>true,async request<T>(path:string){return (path.endsWith('/notifications/read')?{}:await f.runtime.status(source.id)) as T;}};const terminal=new ChatSession(client,event=>events.push(event));await terminal.attach(source.id);assert.equal(events.filter(event=>event.text.includes('独立工作回传')).length,2);
});

test('continued work admission survives a lost receipt and restart and rejects changed replay and unowned or unfinished targets',async t=>{
  const {f,state,source,prepared}=await fixture();let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  await runtime.confirm(state.threadId,prepared.goal!.brief!.revision,prepared.briefDigest!);await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);
  const original=runtime.continueThread.bind(runtime);let saved:Parameters<typeof original>|undefined;
  const dispatch=runtime as unknown as {dispatchOutbox(active:{meta:{id:string}}):Promise<boolean>},send=dispatch.dispatchOutbox.bind(dispatch);
  t.mock.method(dispatch,'dispatchOutbox',async active=>{if(active.meta.id===state.threadId)throw new Error('Synthetic work receipt lost before original input dispatch.');return send(active);});
  t.mock.method(runtime,'continueThread',async(...args:Parameters<typeof original>)=>{saved=args;return original(...args);});
  await runtime.followUp(source.id,'CONTINUE_OWNER with explicit new grant.','lost-work');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&state.admissions.length===2);assert.match(JSON.stringify(state.admissions.at(-1)),/Synthetic work receipt lost/);
  await runtime.pause(state.threadId);const receipt=await original(...saved!);assert.deepEqual(await original(...saved!),receipt);await assert.rejects(original(saved![0],{...saved![1],message:'Changed original request.'},saved![2]),/different|conflict/);assert.equal((await runtime.status(state.threadId)).status,'paused');assert.deepEqual(state.writes,[1,0]);
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();assert.deepEqual(await runtime.continueThread(...saved!),receipt);assert.equal((await runtime.status(state.threadId)).status,'paused');await runtime.resume(state.threadId);const next=await until(()=>runtime.status(state.threadId),row=>row.status==='awaiting_confirmation');assert.deepEqual(state.writes,[1,0]);
  await runtime.followUp(source.id,'CONTINUE_OWNER while the previous assignment is not yet confirmed.','unfinished-work');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&state.admissions.length===3);assert.match(JSON.stringify(state.admissions.at(-1)),/complete|settled|running|finish/);
  await runtime.confirm(state.threadId,next.goal!.brief!.revision,next.briefDigest!);await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===2);assert.deepEqual(state.writes,[1,1]);
  await runtime.pause(state.threadId);await runtime.followUp(source.id,'CONTINUE_OWNER while the original assistant is paused.','paused-work');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&state.admissions.length===4);assert.match(JSON.stringify(state.admissions.at(-1)),/paused|active|settled/);
  assert.equal((await runtime.status(source.id)).threadReports.length,2);
});

test('continuing work rejects another source and historical capability and actually enforces its new one-token grant',async t=>{
  const {f,state,source,prepared}=await fixture();let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  await runtime.confirm(state.threadId,prepared.goal!.brief!.revision,prepared.briefDigest!);await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);
  const foreign=await runtime.create('CONTINUE_OWNER from a different source.',f.workspace,[],{chat:true});await until(()=>runtime.status(foreign.id),row=>row.status==='answered');assert.equal(state.admissions.at(-1)!.isError,true);assert.match(JSON.stringify(state.admissions.at(-1)),/original|source|pinned/);assert.deepEqual(state.writes,[1,0]);
  const previous=await runtime.metadata(source.id);previous.chatAssistantThreads=true;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(previous));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await runtime.followUp(source.id,'CONTINUE_OWNER through a historical chat.','old-capability');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&state.admissions.length===3);assert.match(JSON.stringify(state.admissions.at(-1)),/continue_thread is not available/);
  const current=await runtime.metadata(source.id);current.chatAssistantThreads='standing';await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(current));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();state.grant={...budget,maxTotalTokens:1};
  await runtime.followUp(source.id,'CONTINUE_OWNER with a new one-token total grant.','tiny-grant');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&state.admissions.length===4);assert.equal(state.admissions.at(-1)!.isError,false,JSON.stringify(state.admissions.at(-1)));
  const limited=await until(()=>runtime.status(state.threadId),row=>row.status==='budget_limited'||row.status==='awaiting_confirmation');assert.equal(state.secondRuns,1);assert.equal(limited.goal!.tokenLimit,limited.goal!.assignment!.tokenBase+1);if(limited.status==='awaiting_confirmation')await assert.rejects(runtime.confirm(state.threadId,limited.goal!.brief!.revision,limited.briefDigest!),/预算/);assert.deepEqual(state.writes,[1,0]);assert.equal((await runtime.status(source.id)).threadReports.length,1);
  await runtime.cancel(state.threadId);await runtime.followUp(source.id,'CONTINUE_OWNER after cancellation.','cancelled-work');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&state.admissions.length===5);assert.match(JSON.stringify(state.admissions.at(-1)),/cancelled|active|settled/);assert.deepEqual(state.writes,[1,0]);
});
