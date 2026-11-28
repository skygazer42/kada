import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp,readFile,realpath,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { readRoomTurn } from '../src/assistant-rooms.js';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { hasTool,recoveryTestTimeoutMs,scriptedFixture,startRecoveryWorker,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const budget={maxEstimatedCostUsd:1,maxDurationMs:30_000,maxTotalTokens:10_000};

test('a saved team workflow runs its fixed member steps, survives an approval restart and reuses the definition with fresh input',async t=>{
  let team='',lead='',writer='',action='',mode='save',reports=0;
  const steps=(v:number)=>[{memberId:lead,title:'Prepare',instructions:`V${v} prepare the original input and propose its append.`},
    {memberId:writer,title:'Write',instructions:`V${v} write the result received from the previous step.`},
    {memberId:lead,title:'Review',instructions:`V${v} review the result received from the previous step.`}];
  const f=await scriptedFixture(context=>{
    const last=context.messages.findLastIndex(message=>message.role==='user'),text=String(context.messages[last]?.content);
    const results=context.messages.slice(last).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(text.includes('TEAM_ROOM_REPORT')) {reports++;return fauxAssistantMessage('The saved team workflow returned its final result.');}
    if(text.startsWith('{')) {
      const input=JSON.parse(text);assert(input.workflow);assert(!hasTool(context,'room_handoff'),'A saved workflow must retain its fixed next step.');
      assert(input.message.startsWith('V'+input.workflow.revision));
      if(input.workflow.step===0) {
        if(!results.length)return call('write',{path:'input.txt',content:input.workflow.input});
        if(results.length===1)return call(action,{value:input.workflow.input});
        return fauxAssistantMessage('Prepared original '+input.workflow.input);
      }
      assert.match(input.previousResult,/original/);assert(input.previousResult.includes(input.workflow.input));
      if(input.workflow.step===1) {
        if(!results.length)return call('write',{path:'result.txt',content:input.previousResult});
        return fauxAssistantMessage('Written original '+input.workflow.input);
      }
      return fauxAssistantMessage('Reviewed original '+input.workflow.input);
    }
    if(mode==='save'||mode==='edit') {
      if(!results.length)return call('team_workflows',{team_id:team,...(mode==='edit'?{id:'report'}:{})});
      if(mode==='edit')assert.equal(JSON.parse(results[0]!.content.filter(block=>block.type==='text').map(block=>block.text).join('')).workflow.revision,1);
      if(!results.some(result=>result.toolName==='team_workflow_save'))return call('team_workflow_save',{team_id:team,room_revision:1,id:'report',revision:mode==='save'?0:1,title:'Reusable report',steps:steps(mode==='save'?1:2)});
    }
    else if(!results.length)return call('team_workflow_run',{team_id:team,id:'report',revision:mode==='run1'?1:2,input:mode==='run1'?'record 42':'record 73',budget});
    return fauxAssistantMessage(mode==='save'||mode==='edit'?'Saved the workflow without running it.':'The requested workflow is running.');
  });
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const effects=join(f.directory,'workflow-effects.log');
  const server=`const fs=require('node:fs');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(r.id===undefined)return;let result;
if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'workflow-action',version:'1'},capabilities:{tools:{}}};
if(r.method==='tools/list')result={tools:[{name:'append',inputSchema:{type:'object',properties:{value:{type:'string'}},required:['value']},annotations:{readOnlyHint:false}}]};
if(r.method==='tools/call'){fs.appendFileSync(process.argv[1],r.params.arguments.value+'\\n');result={content:[{type:'text',text:'Appended original value.'}]};}console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;
  await runtime.mcp.configure({id:'workflowapp',transport:'stdio',command:process.execPath,args:['-e',server,effects]});
  const checked=await runtime.mcp.test('workflowapp');await runtime.mcp.enable('workflowapp',['append'],checked.revision);await runtime.mcp.setApproval('workflowapp',['append'],checked.revision);
  action=(await runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_workflowapp_'))!.name;
  const first=await runtime.assistants.create({workspace:f.workspace,name:'Preparer and reviewer',instructions:'Follow only the requested fixed step.',tools:['write',action,'room_handoff']});lead=first.id;
  const next=await runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write only the received result.',tools:['write','room_handoff']});writer=next.id;
  const group=await runtime.createRoom({workspace:f.workspace,title:'Reusable team',members:[{id:lead,revision:1,workspace:f.workspace},{id:writer,revision:1,workspace:f.workspace}]});team=group.id;
  const source=await runtime.create('Save this three-step team report workflow; do not run yet.',f.workspace,[],{chat:true});
  const saved=await until(()=>runtime.status(source.id),row=>['answered','failed'].includes(row.status));assert.equal(saved.status,'answered');
  assert.deepEqual((await runtime.roomDetails(team)).messages,[]);
  mode='run1';await runtime.followUp(source.id,'Run the saved report on record 42 with the supplied total budget.','first');
  const pending=await until(()=>runtime.status(team),row=>row.approvals.some(item=>item.status==='pending'));
  const approval=pending.approvals.find(item=>item.status==='pending')!;
  mode='edit';await runtime.followUp(source.id,'Save V2 for future runs while this original run waits.','edit');
  await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:edit');
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await runtime.decideApproval(team,approval.id,'allow',approval.digest);
  await until(()=>runtime.status(source.id),row=>row.threadReports.length===1&&reports===1);
  assert.match(await readFile(join(f.workspace,'result.txt'),'utf8'),/record 42/);
  const firstRun=(await runtime.roomDetails(team)).messages.find(message=>message.role==='user')!;
  const original=await readRoomTurn(runtime['active'].get(team)!.harness,firstRun.requestId,ctx);
  assert.equal(original?.workflow?.revision,1);assert.equal(original?.workflow?.results.length,3);
  mode='run2';await runtime.followUp(source.id,'Run V2 on fresh record 73 with the same total limit.','second');
  const second=(await until(()=>runtime.status(team),row=>row.approvals.some(item=>item.status==='pending'))).approvals.find(item=>item.status==='pending')!;
  await runtime.decideApproval(team,second.id,'allow',second.digest);
  await until(()=>runtime.status(source.id),row=>row.threadReports.length===2&&reports===2);
  assert.equal(await readFile(effects,'utf8'),'record 42\nrecord 73\n');
  assert.equal(await readFile(join(f.workspace,'result.txt'),'utf8'),'Prepared original record 73');
  const transcript=await runtime.roomDetails(team);
  assert.equal(transcript.messages.filter(message=>message.role==='user').length,2);
  assert.equal(transcript.messages.filter(message=>message.role==='assistant').length,6);
});

test('a workflow shares one run budget and never advances after exhaustion; historical chats keep no workflow tools',async t=>{
  let team='',first='',second='',mode='save',nextCalls=0;
  const f=await scriptedFixture(context=>{
    const last=context.messages.findLastIndex(message=>message.role==='user'),text=String(context.messages[last]?.content);
    const results=context.messages.slice(last).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    if(text.includes('TEAM_ROOM_REPORT')) {assert(text.includes('budget_limited'));return fauxAssistantMessage('The workflow stopped at its total limit.');}
    if(text.startsWith('{')) {
      const input=JSON.parse(text);if(input.workflow.step!==0)nextCalls++;
      const answer=fauxAssistantMessage('The first original step used its budget.');answer.usage.totalTokens=10;return answer;
    }
    if(mode==='legacy') {assert(!hasTool(context,'team_workflow_run'));return fauxAssistantMessage('Original tool scope preserved.');}
    if(!results.length)return mode==='save'?call('team_workflow_save',{team_id:team,room_revision:1,id:'limited',revision:0,title:'Limited report',steps:[
      {memberId:first,title:'First',instructions:'Read the input.'},{memberId:second,title:'Second',instructions:'Continue only after the first step.'}]}):
      call('team_workflow_run',{team_id:team,id:'limited',revision:1,input:'Original input',budget:{...budget,maxTotalTokens:1}});
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));return fauxAssistantMessage('Accepted.');
  });
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const lead=await runtime.assistants.create({workspace:f.workspace,name:'First',instructions:'Read.',tools:[]}),next=await runtime.assistants.create({workspace:f.workspace,name:'Next',instructions:'Read.',tools:[]});first=lead.id;second=next.id;
  team=(await runtime.createRoom({workspace:f.workspace,title:'Limited team',members:[{id:first,revision:1},{id:second,revision:1}]})).id;
  const source=await runtime.create('Save the limited reusable workflow.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  mode='run';await runtime.followUp(source.id,'Run it within the explicitly small total budget.','limited');
  const stopped=await until(()=>runtime.status(source.id),row=>row.threadReports.length===1);
  assert.equal(stopped.threadReports[0]!.kind==='room'&&stopped.threadReports[0]!.status,'budget_limited');assert.equal(nextCalls,0);
  assert.equal((await runtime.metadata(team)).control,'active');
  const old=await runtime.metadata(source.id);delete old.chatTeamWorkflows;
  await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));mode='legacy';
  runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await runtime.followUp(source.id,'Use the original historical tools.','legacy');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy');
});

test('removing a member needed by a later fixed step interrupts the workflow before that member can run again',async t=>{
  let team='',lead='',writer='',mode='save',reviews=0,writing=false;
  const f=await scriptedFixture(async(context,signal)=>{
    const last=context.messages.findLastIndex(message=>message.role==='user'),text=String(context.messages[last]?.content);
    const results=context.messages.slice(last).filter(message=>message.role==='toolResult');
    if(text.includes('TEAM_ROOM_REPORT')) {assert(text.includes('interrupted'));return fauxAssistantMessage('The original workflow stopped after the team changed.');}
    if(text.startsWith('{')) {
      const input=JSON.parse(text);
      if(input.workflow.step===1) {
        writing=true;
        await new Promise<void>(resolve=>{if(signal?.aborted)resolve();else signal?.addEventListener('abort',()=>resolve(),{once:true});});
        signal?.throwIfAborted();
      }
      if(input.workflow.step===2)reviews++;
      return fauxAssistantMessage('Original first-step result.');
    }
    if(results.length)return fauxAssistantMessage('Accepted.');
    return mode==='save'?call('team_workflow_save',{team_id:team,room_revision:1,id:'review',revision:0,title:'Review chain',steps:[
      {memberId:lead,title:'Prepare',instructions:'Prepare the original input.'},{memberId:writer,title:'Write',instructions:'Write the original output.'},{memberId:lead,title:'Review',instructions:'Review the original output.'}]}):
      call('team_workflow_run',{team_id:team,id:'review',revision:1,input:'Original requested record',budget});
  });
  t.after(()=>f.close());
  const first=await f.runtime.assistants.create({workspace:f.workspace,name:'Lead',instructions:'Read.',tools:[]});lead=first.id;
  const second=await f.runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write.',tools:[]});writer=second.id;
  const replacement=await f.runtime.assistants.create({workspace:f.workspace,name:'Replacement',instructions:'Read.',tools:[]});
  team=(await f.runtime.createRoom({workspace:f.workspace,title:'Fixed review team',members:[{id:lead,revision:1},{id:writer,revision:1}]})).id;
  const source=await f.runtime.create('Save the requested review chain.',f.workspace,[],{chat:true});await until(()=>f.runtime.status(source.id),row=>row.status==='answered');
  mode='run';await f.runtime.followUp(source.id,'Run the saved review chain with its explicit total budget.','run');
  await until(async()=>writing,Boolean);
  await f.runtime.updateRoom(team,{revision:1,members:[{id:writer,revision:1},{id:replacement.id,revision:1}]});
  const stopped=await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===1);
  assert.equal(stopped.threadReports[0]!.kind==='room'&&stopped.threadReports[0]!.status,'interrupted');assert.equal(reviews,0);
});

test('SIGKILL during the next workflow step preserves the committed first result and original next submission',{timeout:recoveryTestTimeoutMs},async()=>{
  const directory=await realpath(await mkdtemp(join(tmpdir(),'kada-team-workflow-'))),fixture=new URL('./fixtures/assistant-room-recovery-worker.ts',import.meta.url);
  let worker=startRecoveryWorker(fixture,'create',directory,'workflow');
  try {
    const original=await worker.ready();assert.equal(await worker.stop(),'SIGKILL');
    worker=startRecoveryWorker(fixture,'recover',directory,'workflow');const result=await worker.complete();
    assert.equal(result.submissionId,original.submissionId);assert.equal(result.receipt.messageEntryId,original.messageEntryId);
    assert.equal(result.receipt.status,'answered');assert.equal(result.requests,1);
    assert.deepEqual(result.messages.map((message:{role:string})=>message.role),['user','assistant','handoff','assistant']);
    assert.equal(result.messages[1].text,'Original first workflow result.');assert.equal(result.messages[3].text,'Original room answer after restart');
  } finally {await worker.stop();await rm(directory,{recursive:true,force:true,maxRetries:5});}
});
