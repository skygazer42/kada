import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir,mkdtemp,readFile,realpath,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { hasTool,recoveryTestTimeoutMs,scriptedFixture,startRecoveryWorker,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const value=(result:ToolResultMessage)=>JSON.parse(result.content.filter(block=>block.type==='text').map(block=>block.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:30_000,maxTotalTokens:10_000};

test('owner chat edits the original waiting team, retains pinned members and runs its new cross-project member in the original workspace',async t=>{
  let team='',first='',future='',added='',foreign='',mode='start',reports=0;
  const members=()=>[{id:first,revision:1,workspace:f.workspace},{id:added,revision:1,workspace:foreign}];
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content);
    const results=context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    if(text.includes('TEAM_ROOM_REPORT')) {
      if(!results.length)return call('team_update',{team_id:team,revision:2,title:'Unrequested report rename'});
      assert.equal(results[0]!.isError,true);reports++;return fauxAssistantMessage('The original team result was received.');
    }
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(text.startsWith('{')) {
      assert(!hasTool(context,'team_update'));return results.length?fauxAssistantMessage('New member saved the original project result.'):call('write',{path:'team-update-result.txt',content:'original updated team 42\n'});
    }
    if(mode==='noop')return results.length?fauxAssistantMessage('Original name retained.'):call('team_update',{team_id:team,revision:2,title:'Revised original team'});
    if(mode==='start')return results.length?fauxAssistantMessage('The original team workflow is waiting.'):call('team_workflow_run',{team_id:team,id:'waiting',revision:1,input:'Original team work',budget});
    if(!results.length)return call('teams_list',{});
    if(results.length===1)return call('team_update',{team_id:team,revision:1,title:'Revised original team',members:members()});
    if(results.length===2){assert.equal(value(results[1]!).id,team);assert.equal(value(results[1]!).revision,2);return call('team_send',{team_id:team,revision:2,member_id:added,message:'Save the requested original project result.',budget,scope:members()});}
    return fauxAssistantMessage('The revised original team is working.');
  });t.after(()=>f.close());
  foreign=join(f.directory,'foreign');await mkdir(foreign);
  first=(await f.runtime.assistants.create({workspace:f.workspace,name:'Original',instructions:'ORIGINAL_PIN_42',tools:[]})).id;
  future=(await f.runtime.assistants.create({workspace:f.workspace,name:'Future',instructions:'Wait for approval.',tools:[]})).id;
  added=(await f.runtime.assistants.create({workspace:foreign,name:'New writer',instructions:'Write only in the requested original project.',tools:['write']})).id;
  team=(await f.runtime.createRoom({workspace:f.workspace,title:'Original team',members:[{id:first,revision:1},{id:future,revision:1}]})).id;
  await saveTeamWorkflow(f.runtime['active'].get(team)!.harness,{team_id:team,room_revision:1,id:'waiting',revision:0,title:'Original waiting flow',maxVisits:2,steps:[
    {type:'approval',title:'Wait',prompt:'Continue the original future member?',timeoutMinutes:1,onApprove:1,onReject:null},
    {memberId:future,title:'Future',instructions:'Work only after the owner decision.',next:null}]},1,[{id:first},{id:future}],'save-waiting',ctx);
  const source=await f.runtime.create('Run the original saved workflow and wait for my decision.',f.workspace,[],{chat:true});
  const pending=(await until(()=>f.runtime.roomWorkflowApprovals(team),rows=>rows.length===1))[0]!;
  await until(()=>f.runtime.status(source.id),row=>row.status==='answered');
  await f.runtime.assistants.update(first,{revision:1,instructions:'LATER_CATALOG_SETTINGS'});
  const rule=await f.runtime.routines.create({action:'room',objective:'Original scheduled work.',workspace:f.workspace,room:{id:team,revision:1,memberId:first},budget,
    schedule:{kind:'event'},event:{source:'synthetic',type:'review',equals:{ready:true}}});
  mode='edit';await f.runtime.followUp(source.id,'Rename this original team and replace the future member with the specified foreign project writer, retaining the original member, then do the requested job within the supplied budget.','edit');
  const done=await until(()=>f.runtime.status(source.id),row=>row.status==='failed'||row.threadReports.length===2&&reports===2);assert.notEqual(done.status,'failed');
  const stored=await f.runtime.metadata(team);assert.equal(stored.objective,'Revised original team');assert.equal(stored.roomRevision,2);
  assert.deepEqual(stored.room!.map(member=>member.id),[first,added]);assert.equal(stored.room![0]!.instructions,'ORIGINAL_PIN_42');assert.equal(stored.room![0]!.workspace,undefined);
  assert.equal(stored.room![1]!.workspace,foreign);assert.equal((await f.runtime.listRooms()).length,1);
  assert.equal(await readFile(join(foreign,'team-update-result.txt'),'utf8'),'original updated team 42\n');await assert.rejects(readFile(join(f.workspace,'team-update-result.txt')),{code:'ENOENT'});
  await assert.rejects(f.runtime.decideRoomWorkflow(team,pending.turnId,pending.id,'approve',pending.digest),/expired|stopped/i);
  assert.equal(Object.hasOwn(await f.runtime.status(team),'roomEditReceipts'),false);
  const stale=await f.runtime.routines.runNow(rule.id,'stale-team-after-edit');
  await until(()=>f.runtime.routines.history(rule.id),rows=>rows.some(row=>row.id===stale.id&&row.status==='failed'));
  mode='noop';await f.runtime.followUp(source.id,'Keep this team’s current name.','noop');
  await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:noop');
  const unchanged=await f.runtime.metadata(team);assert.equal(unchanged.roomRevision,2);assert.equal(Object.keys(unchanged.roomEditReceipts??{}).length,2);
});

test('team edits reject stale or invalid scope and historical chats keep their original tools',async t=>{
  let args:Record<string,unknown>={},legacy=false;
  const f=await scriptedFixture(context=>{
    assert.equal(hasTool(context,'team_update'),!legacy);
    const results=context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    if(results.length){assert.equal(results[0]!.isError,true);return fauxAssistantMessage('Invalid team edit refused.');}
    return call('team_update',args);
  });let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const foreign=join(f.directory,'foreign'),child=join(foreign,'child');await mkdir(child,{recursive:true});
  const a=await runtime.assistants.create({workspace:f.workspace,name:'A',instructions:'Read.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'B',instructions:'Read.',tools:[]});
  const c=await runtime.assistants.create({workspace:foreign,name:'C',instructions:'Read.',tools:[]}),d=await runtime.assistants.create({workspace:foreign,name:'D',instructions:'Read.',tools:[]});
  const room=await runtime.createRoom({workspace:f.workspace,title:'Original',members:[a,b].map(({id,revision})=>({id,revision}))});
  const other=await runtime.createRoom({workspace:foreign,title:'Other root',members:[c,d].map(({id,revision})=>({id,revision}))});
  const invalid=[{team_id:room.id,revision:99,title:'Stale'},{team_id:other.id,revision:1,title:'Other root'},
    {team_id:room.id,revision:1,members:[{id:a.id,revision:1},{id:a.id,revision:1}]},
    {team_id:room.id,revision:1,members:[{id:a.id,revision:1},{id:c.id,revision:1,workspace:child}]},{team_id:room.id,revision:1}];
  let source='';
  for(args of invalid){const chat=await runtime.create('Apply only the explicitly selected original team edit.',f.workspace,[],{chat:true});source=chat.id;
    const result=await until(()=>runtime.status(source),row=>['answered','failed'].includes(row.status));assert.equal(result.status,'answered');}
  assert.equal((await runtime.metadata(room.id)).roomRevision??1,1);assert.equal((await runtime.metadata(other.id)).roomRevision??1,1);
  const old=await runtime.metadata(source);delete old.chatTeamEdits;
  await runtime.close();await writeFile(join(f.directory,'tasks',source,'task.json'),JSON.stringify(old));legacy=true;
  runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();args={team_id:room.id,revision:1,title:'Legacy must not edit'};
  await runtime.followUp(source,'Check the old team tool surface.','legacy');await until(()=>runtime.status(source),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy');
  assert.equal((await runtime.metadata(room.id)).roomRevision??1,1);
});

test('SIGKILL after a team edit returns its original receipt after later edits and catalog changes', {timeout:recoveryTestTimeoutMs},async()=>{
  const directory=await realpath(await mkdtemp(join(tmpdir(),'kada-chat-team-edit-'))),fixture=new URL('./fixtures/chat-team-update-worker.ts',import.meta.url);
  let worker=startRecoveryWorker(fixture,'create',directory);
  try {const original=await worker.ready();assert.equal(await worker.stop(),'SIGKILL');worker=startRecoveryWorker(fixture,'recover',directory);
    const recovered=await worker.complete();assert.equal(recovered.team,original.team);assert.equal(recovered.source,original.source);
    assert.equal(recovered.actualRevision,3);assert.equal(recovered.receiptRevision,2);assert.equal(recovered.groups,1);assert.equal(recovered.members,2);
  } finally {await worker.stop();await rm(directory,{recursive:true,force:true,maxRetries:5});}
});

test('host budget stop returns the original team outcome in the same supervision pass',async t=>{
  let team='';
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(text.includes('TEAM_ROOM_REPORT'))return fauxAssistantMessage('The original team stopped.');
    assert(!text.startsWith('{'),'The human node must not invoke a member.');
    return context.messages.some(message=>message.role==='toolResult')?fauxAssistantMessage('The original work is waiting.'):
      call('team_workflow_run',{team_id:team,id:'host-stop',revision:1,input:'Original work.',budget});
  });t.after(()=>f.close());
  const members=[];for(const name of ['First','Second'])members.push(await f.runtime.assistants.create({workspace:f.workspace,name,instructions:'Read.',tools:[]}));
  team=(await f.runtime.createRoom({workspace:f.workspace,title:'Original stop result',members:members.map(({id,revision})=>({id,revision}))})).id;
  await saveTeamWorkflow(f.runtime['active'].get(team)!.harness,{team_id:team,room_revision:1,id:'host-stop',revision:0,title:'Original wait',maxVisits:1,
    steps:[{type:'approval',title:'Wait',prompt:'Continue the original work?',timeoutMinutes:1,onApprove:null,onReject:null}]},1,members,'save-host-stop',ctx);
  const source=await f.runtime.create('Run the saved workflow within its original total budget.',f.workspace,[],{chat:true});
  const pending=(await until(()=>f.runtime.roomWorkflowApprovals(team),rows=>rows.length===1))[0]!;
  await until(()=>f.runtime.status(source.id),row=>row.status==='answered');
  clearInterval(f.runtime['timer']);
  const reason=f.runtime['budgetReason'].bind(f.runtime);
  f.runtime['budgetReason']=async(active,goal)=>active.meta.id===team?'Synthetic host total budget exhausted.':reason(active,goal);
  await f.runtime['changes'].run(()=>f.runtime['supervise'](f.runtime['active'].get(team)!));
  for(const report of f.runtime['pendingThreadReports'].values())await f.runtime['deliverThreadReport'](report);
  const result=(await f.runtime.status(source.id)).threadReports.find(report=>report.kind==='room'&&report.turnId===pending.turnId);
  assert(result,'A host-stopped original turn must be returned without another supervision tick or a restart.');
  assert.equal(result.status,'interrupted');
});
