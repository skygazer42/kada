import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir,open,readFile,rename,rm,symlink,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { normalizeRoutineFiles,sampleRoutineFiles,routineFilesChange } from '../src/routine-files.js';
import { Workspace } from '../src/workspace.js';
import { fakeRoutineClock,hasTool,scriptedFixture,until } from './helpers.js';

const start=Date.UTC(2026,10,28,12),step=300000,schedule={kind:'interval' as const,anchorAt:new Date(start+step).toISOString(),everyMinutes:5},budget={maxEstimatedCostUsd:1,maxDurationMs:30000,maxTotalTokens:20000};
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:import('@earendil-works/pi-ai').TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');

test('chat file watch establishes a byte baseline without models and executes one original assistant result after a same-length file change',async t=>{
  let args:Record<string,unknown>={},tool='routine_create',seen:ToolResultMessage[]=[],reports=0,executions=0;const clock=fakeRoutineClock(start);
  const f=await scriptedFixture(context=>{const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(hasTool(context,'task_submit')){for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));if(!results.length){executions++;assert.match(JSON.stringify(context.messages),/input\/data\.txt/);return call('read',{path:'input/data.txt'});}assert.match(JSON.stringify(results[0]),/version 2/);if(results.length===1)return call('write',{path:'file-watch-result.txt',content:'Processed original version 2.'});return call('task_submit',{summary:'Original file update processed.',artifacts:['file-watch-result.txt']});}
    if(text.includes('INDEPENDENT_THREAD_REPORT')){reports++;return fauxAssistantMessage('Original file report received.');}
    if(!results.length)return call(tool,args);seen=results;return fauxAssistantMessage('File watch saved.');
  },{},()=>[],{routineClock:clock});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  await mkdir(join(f.workspace,'input'));await writeFile(join(f.workspace,'input/data.txt'),'version 1');
  const assistant=await runtime.assistants.create({workspace:f.workspace,name:'File reader',instructions:'Read only the selected changed input and save its result.',tools:['read','write']});
  args={objective:'Process changes to the selected project input.',schedule,budget,assistant:{id:assistant.id,revision:1},precheck:{files:{paths:['input']}}};
  const creation=args,source=await runtime.create('每五分钟检查 input 文件变化，让指定助手读取并写出结果，每次最多 1 美元、30 秒。',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]?.isError,false,JSON.stringify(seen));const rule=(await runtime.routines.list())[0]!;
  const tick=async(slot:number)=>{const at=start+slot*step;await until(async()=>clock.waitingAt(at),Boolean);clock.advanceTo(at);return until(async()=> (await runtime.routines.history(rule.id,true)).find(row=>row.scheduledAt===new Date(at).toISOString()&&row.status!=='claimed'),Boolean);};
  assert.equal((await tick(1))!.precheck!.status,'baseline');assert.equal(executions,0);assert.equal((await runtime.list()).length,1);
  await writeFile(join(f.workspace,'input/data.txt'),'version 1');assert.equal((await tick(2))!.precheck!.status,'unchanged');
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models,routineClock:clock});await runtime.recover();await writeFile(join(f.workspace,'input/data.txt'),'version 2');
  const execute=runtime.routines['options'].execute!;let failOnce=true;runtime.routines['options'].execute=async(...values)=>{if(failOnce){failOnce=false;throw new Error('Synthetic admission failure before work.');}return execute(...values);};
  const failed=await tick(3);assert.equal(failed!.status,'failed');assert.equal(executions,0);
  const arrival=await tick(4);assert.equal(arrival!.status,'started');assert.equal(arrival!.files!.changes[0]!.path,'input/data.txt');assert.equal(arrival!.files!.changes[0]!.change,'modified');assert.equal(arrival!.files!.sha256,failed!.files!.sha256);
  await until(()=>runtime.status(source.id),row=>row.threadReports.length===1&&reports===1);assert.equal(await readFile(join(f.workspace,'file-watch-result.txt'),'utf8'),'Processed original version 2.');assert.equal(executions,1);assert.equal((await tick(5))!.precheck!.status,'unchanged');
  tool='routine_update';args={id:rule.id,revision:1,objective:'Revised future file work.'};await runtime.followUp(source.id,'只修改原工作说明。','preserve');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:preserve');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));assert.deepEqual((await runtime.routines.list())[0]!.precheck,{files:{paths:['input']}});
  args={id:rule.id,revision:2,precheck:null};await runtime.followUp(source.id,'取消文件观察条件并保留原定时。','clear');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:clear');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));assert.equal((await runtime.routines.list())[0]!.precheck,undefined);
  const old=await runtime.metadata(source.id);old.chatRoutineWatch='calendar';await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));runtime=new LocalRuntime(f.settings,{models:f.models,routineClock:clock});await runtime.recover();tool='routine_create';args=creation;await runtime.followUp(source.id,'检查旧日历版本不增加文件观察参数。','legacy');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy');assert.equal(seen[0]!.isError,true);assert.equal((await runtime.routines.list()).length,1);
});

test('original file workflow survives lost admission receipt and pause, retains approval identity and reconciles its baseline once after restart',async t=>{
  let args:Record<string,unknown>={},seen:ToolResultMessage[]=[];const clock=fakeRoutineClock(start);
  const f=await scriptedFixture(context=>{const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);if(hasTool(context,'routine_create')){if(!results.length)return call('routine_create',args);seen=results;return fauxAssistantMessage('Original workflow watch saved.');}
    const input=JSON.parse(text);assert.equal(input.event.source,'files');assert.equal(input.event.files.changes[0].path,'input/seed.txt');assert.equal(input.workflow.input.category,'brief');for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));return results.length?fauxAssistantMessage('Original file workflow delivered.'):call('write',{path:'file-flow.txt',content:'Original changed input/seed.txt'});
  },{},()=>[],{routineClock:clock});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  await mkdir(join(f.workspace,'input'));await writeFile(join(f.workspace,'input/seed.txt'),'before');
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Reviewer',instructions:'Wait.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write the requested original result.',tools:['write']});
  const members=[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace})),room=await runtime.createRoom({workspace:f.workspace,title:'File workflow',members});
  await saveTeamWorkflow(runtime['active'].get(room.id)!.harness,{team_id:room.id,room_revision:1,id:'file-review',revision:0,title:'File review',context:true,maxVisits:2,steps:[
    {type:'approval',title:'Review change',prompt:'Process {{event.files.changes.0.path}} as {{input.category}}?',timeoutMinutes:1,onApprove:1,onReject:null},{memberId:b.id,title:'Write',instructions:'Write {{event.files.changes.0.path}}.',next:null}]},1,members,'save-file-flow',ctx);
  args={objective:'Process the selected original file change.',schedule,budget,precheck:{files:{paths:['input']}},room:{id:room.id,revision:1,memberId:a.id},workflow:{id:'file-review',revision:1,input:{category:'brief'}}};
  const source=await runtime.create('文件变化后运行原流程，先由我确认。',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]?.isError,false,JSON.stringify(seen));const rule=(await runtime.routines.list())[0]!;
  await until(async()=>clock.waitingAt(start+step),Boolean);clock.advanceTo(start+step);await until(()=>runtime.routines.history(rule.id),rows=>rows.some(row=>row.precheck?.status==='baseline'));
  const execute=runtime.routines['options'].execute!;let accepted=false;runtime.routines['options'].execute=async(...values)=>{const result=await execute(...values);accepted=true;await sleep(60000,undefined,{signal:values[1]});return result;};
  await writeFile(join(f.workspace,'input/seed.txt'),'after');await until(async()=>clock.waitingAt(start+2*step),Boolean);clock.advanceTo(start+2*step);await until(async()=>accepted,Boolean);const approval=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
  await runtime.routines.pause(rule.id,{expectedRevision:1,requestId:'pause-after-file-admission'});await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models,routineClock:clock});await runtime.recover();
  const restored=(await runtime.roomWorkflowApprovals(room.id))[0]!;assert.equal(restored.digest,approval.digest);assert.match(restored.prompt,/input\/seed\.txt/);await runtime.routines.resume(rule.id,{expectedRevision:1,requestId:'resume-file-watch'});
  await runtime.decideRoomWorkflow(room.id,restored.turnId,restored.id,'approve',restored.digest);await until(()=>runtime.roomDetails(room.id),view=>view.messages.some(message=>message.text==='Original file workflow delivered.'));
  assert.equal(await readFile(join(f.workspace,'file-flow.txt'),'utf8'),'Original changed input/seed.txt');await until(async()=>clock.waitingAt(start+3*step),Boolean);clock.advanceTo(start+3*step);await until(()=>runtime.routines.history(rule.id),rows=>rows.some(row=>row.scheduledAt===new Date(start+3*step).toISOString()&&row.precheck?.status==='unchanged'));
  assert.equal((await runtime.roomDetails(room.id)).messages.filter(message=>message.role==='user').length,1);
});

test('file observations track missing, creation, rename and deletion while excluding runtime state and refusing unsafe or oversized paths',async t=>{
  const f=await scriptedFixture(()=>assert.fail('File sampling must not require a model.'));t.after(()=>f.close());
  const dataDir=join(f.workspace,'.harness');await mkdir(dataDir,{recursive:true});await mkdir(join(f.workspace,'.git'),{recursive:true});
  const sample=(paths:string[])=>sampleRoutineFiles(f.workspace,normalizeRoutineFiles({paths}),dataDir,AbortSignal.timeout(30000));
  const root=await sample(['.']);await writeFile(join(dataDir,'state.json'),'changed internal state');await writeFile(join(f.workspace,'.git/index'),'Git internal bytes');assert.equal((await sample(['.'])).sha256,root.sha256);
  const missing=await sample(['incoming']);assert.deepEqual(missing.entries,[{path:'incoming',kind:'missing'}]);
  await mkdir(join(f.workspace,'incoming/empty'),{recursive:true});await writeFile(join(f.workspace,'incoming/original.txt'),'body must stay off the event');
  const added=await sample(['incoming']),changes=routineFilesChange({paths:['incoming']},missing,added);assert(changes.changes.some(item=>item.path==='incoming/original.txt'&&item.change==='created'));assert(!JSON.stringify(changes).includes('body must stay off the event'));
  await rename(join(f.workspace,'incoming/original.txt'),join(f.workspace,'incoming/renamed.txt'));const renamed=await sample(['incoming']);const diff=routineFilesChange({paths:['incoming']},added,renamed);assert(diff.changes.some(item=>item.path==='incoming/original.txt'&&item.change==='deleted'));assert(diff.changes.some(item=>item.path==='incoming/renamed.txt'&&item.change==='created'));
  await rm(join(f.workspace,'incoming/renamed.txt'));const deleted=await sample(['incoming']);assert(routineFilesChange({paths:['incoming']},renamed,deleted).changes.some(item=>item.path==='incoming/renamed.txt'&&item.change==='deleted'));
  const inspect=Workspace.prototype.inspectTree;Workspace.prototype.inspectTree=async()=>{throw Object.assign(new Error('A selected child disappeared during inspection.'),{code:'ENOENT'});};
  try{await assert.rejects(sample(['incoming']),/child disappeared/);}finally{Workspace.prototype.inspectTree=inspect;}
  for(const paths of [['../outside'],[f.directory],['incoming/*'],['incoming','./incoming']])assert.throws(()=>normalizeRoutineFiles({paths}));
  await assert.rejects(sample(['.git']),/runtime state/);await assert.rejects(sample(['.harness']),/runtime state/);
  await assert.rejects(sample(['.','.git']),/runtime state/);await assert.rejects(sample(['.','.harness']),/runtime state/);
  await symlink(f.directory,join(f.workspace,'outside-link'),'junction');await assert.rejects(sample(['outside-link']),/Symlinks/);
  const growing=join(f.workspace,'growing.bin');await writeFile(growing,'old');const inspectFile=Workspace.prototype.inspect;
  Workspace.prototype.inspect=async function(...values){if(values[0]===growing)await writeFile(growing,Buffer.alloc(65,1));return inspectFile.apply(this,values);};
  try{await assert.rejects((await Workspace.open(f.workspace)).inspectTree('growing.bin',undefined,{maxBytes:32,maxEntries:10}),/limited|byte limit/);}finally{Workspace.prototype.inspect=inspectFile;}
  const overlap=await open(join(f.workspace,'incoming/data.bin'),'w');try{await overlap.truncate(40*1024*1024);}finally{await overlap.close();}await assert.doesNotReject(sample(['incoming','incoming/data.bin']));
  const large=await open(join(f.workspace,'oversize.bin'),'w');try{await large.truncate(64*1024*1024+1);}finally{await large.close();}await assert.rejects(sample(['oversize.bin']),/byte limit/);
  await assert.rejects(sampleRoutineFiles(f.workspace,{paths:['incoming']},dataDir,AbortSignal.abort()),/abort/i);
  const notice=await f.runtime.routines.create({action:'notify',workspace:f.workspace,objective:'Original input changed.',schedule:{kind:'daily',time:'09:00',timeZone:'UTC'},precheck:{files:{paths:['incoming']}}});
  const run=async(request:string)=>{const receipt=await f.runtime.routines.runNow(notice.id,request);return until(async()=> (await f.runtime.routines.history(notice.id)).find(row=>row.id===receipt.id&&row.status!=='claimed'),Boolean);};
  assert.equal((await run('notice-baseline'))!.precheck!.status,'baseline');assert.equal((await f.runtime.notifications()).length,0);await writeFile(join(f.workspace,'incoming/notice.txt'),'new original input');assert.equal((await run('notice-change'))!.status,'notified');assert.equal((await f.runtime.notifications()).length,1);assert.equal((await run('notice-unchanged'))!.precheck!.status,'unchanged');assert.equal((await f.runtime.notifications()).length,1);
});
