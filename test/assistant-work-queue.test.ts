import assert from 'node:assert/strict';
import test,{type TestContext} from 'node:test';
import { readFile,mkdir,rename,access } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { ChatSession,type ChatEvent } from '../src/chat.js';
import { hasTool,scriptedFixture,until } from './helpers.js';
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const rows=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:100000};
async function fixture(t:TestContext,cross=false){
  const state={selected:{id:'',revision:1},targetId:'',running:false,prepared:{ONE:0,TWO:0,THREE:0,FOUR:0},writes:{ONE:0,TWO:0,THREE:0,FOUR:0},results:{} as Record<string,ToolResultMessage>,receipts:{} as Record<string,{request_id:string}>,reports:0,blocked:0};
  const gate=Promise.withResolvers<void>();
  const f=await scriptedFixture(async context=>{
    const result=rows(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),transcript=JSON.stringify(context.messages);
    if(JSON.stringify(context.messages.filter(message=>message.role==='system')).includes('PINNED_QUEUE_WORKER')){
      assert(!transcript.includes('CHANGED_QUEUE_ROLE'));assert(!hasTool(context,'bash'));const job=transcript.includes('JOB_FOUR')?'FOUR':transcript.includes('JOB_THREE')?'THREE':transcript.includes('JOB_TWO')?'TWO':'ONE';
      if(hasTool(context,'task_prepare')){state.prepared[job]++;return call('task_prepare',{outcome:'JOB_'+job,deliverables:[job.toLowerCase()+'.txt'],inputs:[],scope:['Original project files'],assumptions:[],questions:[],criteria:[{text:'Deliver the requested job file.',method:'inspect'}]});}
      if(job==='ONE'&&!result.length){state.running=true;await gate.promise;}
      if(!result.some(row=>row.toolName==='write')){state.writes[job]++;return call('write',{path:job.toLowerCase()+'.txt',content:'JOB_'+job});}
      return call('task_submit',{summary:'JOB_'+job+' delivered.',artifacts:[job.toLowerCase()+'.txt'],criteria:[{id:1,status:'passed',evidence:'Self-checked exact job bytes.'}]});
    }
    if(text.includes('INDEPENDENT_WORK_QUEUE')){if(!result.length){state.blocked++;return call('thread_work_queue',{thread_id:state.targetId,work_id:state.receipts.OWNER_QUEUE_TWO!.request_id,action:'retry'});}assert.equal(result[0]!.isError,true);return fauxAssistantMessage('Queued work is blocked; waiting for the owner.');}
    if(text.includes('INDEPENDENT_THREAD_REPORT')){state.reports++;return fauxAssistantMessage('Original verified work received.');}
    if(text.startsWith('OWNER_')&&!result.length){
      if(text.startsWith('OWNER_QUEUE_'))return call('continue_thread',{thread_id:state.targetId,assistant:state.selected,message:'JOB_'+text.slice('OWNER_QUEUE_'.length)+': deliver the original next file.',budget,queue:true});
      if(text==='OWNER_IMMEDIATE')return call('continue_thread',{thread_id:state.targetId,assistant:state.selected,message:'JOB_TWO without queue.',budget});
      if(text==='OWNER_LIST')return call('thread_work_queue',{thread_id:state.targetId});
      return call('thread_work_queue',{thread_id:state.targetId,work_id:state.receipts[text==='OWNER_CANCEL_THREE'?'OWNER_QUEUE_THREE':'OWNER_QUEUE_TWO']!.request_id,action:text==='OWNER_CANCEL_THREE'?'cancel':'retry'});
    }
    if(text.startsWith('OWNER_')){state.results[text]=result[0]!;if(!result[0]!.isError)state.receipts[text]=value(result[0]!);}return fauxAssistantMessage('Original owner request handled.');
  });
  const env={f,runtime:f.runtime,state,gate,targetWorkspace:cross?join(f.directory,'registered-queued-target'):f.workspace,source:{id:''},prepared:undefined as Awaited<ReturnType<LocalRuntime['status']>>|undefined};t.after(async()=>{gate.resolve();await env.runtime.close();await f.close();});if(cross)await mkdir(env.targetWorkspace);
  const role=await env.runtime.assistants.create({workspace:env.targetWorkspace,name:'Queue worker',instructions:'PINNED_QUEUE_WORKER',tools:['read','write']});state.selected={id:role.id,revision:1};const source=await env.runtime.create('Coordinate independent jobs.',f.workspace,[],{chat:true});env.source=source;await until(()=>env.runtime.status(source.id),row=>row.status==='answered');
  const target=await env.runtime.startThread(source.id,{title:'Original queue worker',message:'JOB_ONE: deliver one.txt.',requestId:'original',assistant:state.selected,budget,reportBack:true,...(cross?{workspace:env.targetWorkspace}:{})});state.targetId=target.id;env.prepared=await until(()=>env.runtime.status(target.id),row=>row.status==='awaiting_confirmation');
  return env;
}
type Env=Awaited<ReturnType<typeof fixture>>;
async function owner(env:Env,command:string){delete env.state.results[command];await env.runtime.followUp(env.source.id,command,command.toLowerCase()+'-'+Date.now());await until(()=>env.runtime.status(env.source.id),row=>row.status==='answered'&&env.state.results[command]!==undefined);return env.state.results[command]!;}

test('busy original assistant queues owner work without steering, cancels one item and prepares remaining jobs in order with new confirmations',async t=>{
  const env=await fixture(t),{runtime,state}=env;await runtime.confirm(state.targetId,env.prepared!.goal!.brief!.revision,env.prepared!.briefDigest!);await until(()=>Promise.resolve(state.running),Boolean);
  assert.equal((await owner(env,'OWNER_IMMEDIATE')).isError,true);for(const command of ['OWNER_QUEUE_TWO','OWNER_QUEUE_THREE','OWNER_QUEUE_FOUR'])assert.equal((await owner(env,command)).isError,false,JSON.stringify(state.results[command]));
  const old=await runtime.status(state.targetId);assert.equal(old.goal!.phase,'working');assert.equal(old.goal!.assignment,undefined);assert.deepEqual(state.prepared,{ONE:1,TWO:0,THREE:0,FOUR:0});assert.deepEqual(state.writes,{ONE:0,TWO:0,THREE:0,FOUR:0});
  assert.equal((await owner(env,'OWNER_CANCEL_THREE')).isError,false);const listed=value(await owner(env,'OWNER_LIST'));assert.equal(listed.items.find((item:{id:string})=>item.id===state.receipts.OWNER_QUEUE_THREE!.request_id).status,'cancelled');
  await runtime.assistants.update(state.selected.id,{revision:1,instructions:'CHANGED_QUEUE_ROLE',tools:['read','write','bash']});env.gate.resolve();const two=await until(()=>runtime.status(state.targetId),row=>row.status==='awaiting_confirmation'&&row.goal!.objective.includes('JOB_TWO'));
  assert.equal(two.assistant!.revision,1);assert.deepEqual(two.goal!.brief!.budget,budget);assert(two.goal!.assignment!.tokenBase>old.budget.totalTokens);assert.deepEqual(state.writes,{ONE:1,TWO:0,THREE:0,FOUR:0});await assert.rejects(runtime.confirm(state.targetId,env.prepared!.goal!.brief!.revision,env.prepared!.briefDigest!),/更新|changed/);
  await runtime.confirm(state.targetId,two.goal!.brief!.revision,two.briefDigest!);const four=await until(()=>runtime.status(state.targetId),row=>row.status==='awaiting_confirmation'&&row.goal!.objective.includes('JOB_FOUR'));assert.deepEqual(state.writes,{ONE:1,TWO:1,THREE:0,FOUR:0});assert.equal(state.prepared.THREE,0);
  await runtime.confirm(state.targetId,four.goal!.brief!.revision,four.briefDigest!);await until(()=>runtime.status(env.source.id),row=>row.status==='answered'&&row.threadReports.filter(report=>'candidateId' in report).length===3);assert.deepEqual(state.writes,{ONE:1,TWO:1,THREE:0,FOUR:1});assert.equal(await readFile(join(env.f.workspace,'four.txt'),'utf8'),'JOB_FOUR');assert.equal((await runtime.list()).length,2);
});

test('queued admission replays through lost receipt, pause and restart without consuming the future grant and whole-thread cancel stops remaining work',async t=>{
  const env=await fixture(t),{state}=env;const original=env.runtime.continueThread.bind(env.runtime);let args:Parameters<typeof original>|undefined,receipt:unknown;
  t.mock.method(env.runtime,'continueThread',async(...input:Parameters<typeof original>)=>{args=input;receipt=await original(...input);assert.deepEqual(await original(...input),receipt);assert.deepEqual(await original(input[0],input[1],{...input[2],toolTaskId:(Number(input[2].toolTaskId)+100000) as Parameters<typeof original>[2]['toolTaskId']}),receipt);throw new Error('Synthetic queued receipt lost.');});
  assert.match(JSON.stringify(await owner(env,'OWNER_QUEUE_TWO')),/Synthetic queued receipt lost/);assert.equal((await env.runtime.status(state.targetId)).workQueue.length,1);await env.runtime.pause(state.targetId);await env.runtime.close();env.runtime=new LocalRuntime(env.f.settings,{models:env.f.models});await env.runtime.recover();assert.deepEqual(await env.runtime.continueThread(...args!),receipt);await assert.rejects(env.runtime.continueThread(args![0],{...args![1],message:'Changed queue replay.'},args![2]),/different|conflict/);assert.equal((await env.runtime.status(state.targetId)).status,'paused');assert.equal(state.prepared.TWO,0);
  await env.runtime.resume(state.targetId);env.gate.resolve();const first=await env.runtime.status(state.targetId);assert.equal(first.goal!.assignment,undefined);await env.runtime.confirm(state.targetId,first.goal!.brief!.revision,first.briefDigest!);const two=await until(()=>env.runtime.status(state.targetId),row=>row.status==='awaiting_confirmation'&&row.goal!.objective.includes('JOB_TWO'));assert(two.goal!.assignment!.tokenBase>0);assert.deepEqual(two.goal!.brief!.budget,budget);
  assert.equal((await owner(env,'OWNER_QUEUE_FOUR')).isError,false);await env.runtime.cancel(state.targetId);const stopped=await env.runtime.status(state.targetId);assert(stopped.workQueue.every(item=>item.status==='cancelled'));assert.equal(state.writes.TWO,0);assert.equal(state.prepared.FOUR,0);
});

test('a queued start failure keeps the prior verified goal, returns one advisory notice and requires a new owner retry',async t=>{
  const env=await fixture(t),{state}=env;assert.equal((await owner(env,'OWNER_QUEUE_TWO')).isError,false);
  const engine=env.runtime as unknown as {beginThreadAssignment(...args:unknown[]):Promise<void>},begin=engine.beginThreadAssignment.bind(engine);let failed=false;
  t.mock.method(engine,'beginThreadAssignment',async(...args)=>{if(!failed){failed=true;throw new Error('Synthetic queued preparation unavailable.');}await begin(...args);});
  env.gate.resolve();await env.runtime.confirm(state.targetId,env.prepared!.goal!.brief!.revision,env.prepared!.briefDigest!);const blocked=await until(()=>env.runtime.status(state.targetId),row=>row.workQueue.some(item=>item.status==='blocked'));
  assert.equal(blocked.goal!.phase,'completed');assert.equal(blocked.goal!.candidate!.summary,'JOB_ONE delivered.');assert.equal(state.prepared.TWO,0);await until(()=>env.runtime.status(env.source.id),row=>row.status==='answered'&&row.threadReports.some(report=>report.kind==='work_queue'));assert.equal(state.blocked,1);
  const queued=value(await owner(env,'OWNER_LIST'));assert.match(queued.items[0].error,/Synthetic queued preparation unavailable/);assert.equal((await owner(env,'OWNER_RETRY_TWO')).isError,false);const two=await until(()=>env.runtime.status(state.targetId),row=>row.status==='awaiting_confirmation'&&row.goal!.objective.includes('JOB_TWO'));assert.equal(state.prepared.TWO,1);await env.runtime.confirm(state.targetId,two.goal!.brief!.revision,two.briefDigest!);const source=await until(()=>env.runtime.status(env.source.id),row=>row.status==='answered'&&row.threadReports.filter(report=>'candidateId' in report).length===2);assert.equal(state.writes.TWO,1);assert.equal(state.blocked,1);
  const events:ChatEvent[]=[],client={healthy:async()=>true,async request<T>(path:string){return(path.endsWith('/notifications/read')?{}:await env.runtime.status(env.source.id)) as T;}};const terminal=new ChatSession(client,event=>events.push(event));await terminal.attach(env.source.id);assert(events.some(event=>event.text.includes('排队工作受阻')));assert(source.threadReports.some(report=>report.kind==='work_queue'));
});

test('cross-project queued work rechecks its original target directory and never recreates a moved project before owner retry',async t=>{
  const env=await fixture(t,true),{state}=env;assert.equal((await owner(env,'OWNER_QUEUE_TWO')).isError,false);
  const engine=env.runtime as unknown as {advanceQueuedThreadWork(active:unknown):Promise<boolean>},advance=engine.advanceQueuedThreadWork.bind(engine);let moved=false;
  t.mock.method(engine,'advanceQueuedThreadWork',async active=>{if(!moved){await rename(env.targetWorkspace,env.targetWorkspace+'-moved');moved=true;}return advance(active);});
  env.gate.resolve();await env.runtime.confirm(state.targetId,env.prepared!.goal!.brief!.revision,env.prepared!.briefDigest!);const stopped=await until(()=>env.runtime.status(state.targetId),row=>row.workQueue[0]?.status!=='queued');
  assert.equal(stopped.workQueue[0]!.status,'blocked');assert.equal(stopped.goal!.phase,'completed');assert.equal(state.prepared.TWO,0);await assert.rejects(access(env.targetWorkspace),{code:'ENOENT'});
  await rename(env.targetWorkspace+'-moved',env.targetWorkspace);assert.equal((await owner(env,'OWNER_RETRY_TWO')).isError,false);const two=await until(()=>env.runtime.status(state.targetId),row=>row.status==='awaiting_confirmation'&&row.goal!.objective.includes('JOB_TWO'));await env.runtime.confirm(state.targetId,two.goal!.brief!.revision,two.briefDigest!);await until(()=>env.runtime.status(env.source.id),row=>row.status==='answered'&&row.threadReports.filter(report=>'candidateId' in report).length===2);assert.equal(await readFile(join(env.targetWorkspace,'two.txt'),'utf8'),'JOB_TWO');await assert.rejects(access(join(env.f.workspace,'two.txt')),{code:'ENOENT'});
});
