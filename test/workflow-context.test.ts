import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp,readFile,realpath,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { ComputerBridge } from '../src/computer.js';
import { readRoomTurn } from '../src/assistant-rooms.js';
import { saveTeamWorkflow,workflowRoute,type TeamWorkflow } from '../src/team-workflows.js';
import { workflowObjectInput,workflowValue } from '../src/workflow-context.js';
import { fakeRoutineClock,recoveryTestTimeoutMs,scriptedFixture,startRecoveryWorker,until } from './helpers.js';

const budget={maxEstimatedCostUsd:1,maxDurationMs:30_000,maxTotalTokens:100_000};
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(messages:readonly import('@earendil-works/pi-ai').Message[])=>messages.slice(messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');

test('saved context templates and JSON conditions use full actual results, typed input and the latest completed visit',async t=>{
  let team='',lead='',fixer='',writer='',mode='save';const visits:number[]=[];
  const data={name:'Ada {{steps.1.output}}',count:0,approved:false,items:[{name:'原条目'}],'odd/key':{'a.b':false}};
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content),results=resultsOf(context.messages);
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(text.includes('TEAM_ROOM_REPORT'))return fauxAssistantMessage('The actual context workflow returned.');
    if(text.startsWith('{')) {
      const input=JSON.parse(text);assert.deepEqual(input.workflow.input,data);assert(input.workflow.template);
      if(!results.length)visits.push(input.workflow.step);
      assert(input.message.includes(JSON.stringify(data.name)),'Inserted data must not be interpreted as another template.');
      if(input.workflow.step===0)return fauxAssistantMessage(JSON.stringify({padding:'x'.repeat(8100),total:0,approved:input.workflow.visit>1}));
      if(input.workflow.step===1){assert(input.message.includes('0'));return fauxAssistantMessage('Original correction.');}
      assert(input.message.includes('false'));assert(input.message.includes('"原条目"'));assert(input.message.includes('"Original correction."'));
      return results.length?fauxAssistantMessage('Published the original context.'):call('write',{path:'context-result.txt',content:input.message});
    }
    if(results.length)return fauxAssistantMessage('Accepted.');
    if(mode==='save')return call('team_workflow_save',{team_id:team,room_revision:1,id:'json-review',revision:0,title:'JSON review',context:true,maxVisits:5,steps:[
      {memberId:lead,title:'Extract',instructions:'Extract original values for {{input.name}}.',when:{target:'steps.0.json.approved',operator:'equals',value:'true',onTrue:2,onFalse:1}},
      {memberId:fixer,title:'Correct',instructions:'Correct {{input.name}} with total {{steps.0.json.total}}.',next:0},
      {memberId:writer,title:'Publish',instructions:'Publish {{input.name}}; {{steps.0.json.total}}; {{/input/odd~1key/a.b}}; {{input.items.0.name}}; {{steps.1.output}}.',next:null}]});
    return call('team_workflow_run',{team_id:team,id:'json-review',revision:1,input:data,budget});
  });t.after(()=>f.close());
  const roles=[];for(const [name,tools] of [['Extractor',[]],['Corrector',[]],['Writer',['write']]] as const)roles.push(await f.runtime.assistants.create({workspace:f.workspace,name,instructions:'Perform only the saved step.',tools:[...tools]}));
  [lead,fixer,writer]=roles.map(role=>role.id);
  team=(await f.runtime.createRoom({workspace:f.workspace,title:'Context team',members:roles.map(({id,revision})=>({id,revision,workspace:f.workspace}))})).id;
  const source=await f.runtime.create('Save the requested JSON workflow with bound input and original result fields.',f.workspace,[],{chat:true});
  const saved=await until(()=>f.runtime.status(source.id),row=>['answered','failed'].includes(row.status));assert.equal(saved.status,'answered');
  mode='run';await f.runtime.followUp(source.id,'Run it with the supplied original object and total budget.','run');
  await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===1);
  assert.deepEqual(visits,[0,1,0,2]);
  const file=await readFile(join(f.workspace,'context-result.txt'),'utf8');assert(file.includes('0'));assert(file.includes('false'));
  const request=(await f.runtime.roomDetails(team)).messages.find(message=>message.role==='user')!;
  const run=await readRoomTurn(f.runtime['active'].get(team)!.harness,request.requestId,ctx);
  assert.equal(run?.status,'answered');
  const routes=run!.workflow!.results.filter(result=>result.step===0).map(result=>result.route!);
  assert.deepEqual(routes.map(route=>route.matched),[false,true]);assert.deepEqual(routes.map(route=>route.valueType),['boolean','boolean']);
  assert(routes.every(route=>route.target==='steps.0.json.approved'&&route.found===true));
  assert(run!.workflow!.results[0]!.truncated,'The route must parse the full source, not the truncated summary.');
  data.name='Grace {{steps.1.output}}';await f.runtime.followUp(source.id,'Run the saved version with the fresh original object.','fresh');
  await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===2);
  assert.deepEqual(visits,[0,1,0,2,0,1,0,2]);assert((await readFile(join(f.workspace,'context-result.txt'),'utf8')).includes('Grace'));
});

test('context boundaries preserve 0/false and literal history, reject unsafe paths, and report JSON/template errors without a false branch',async t=>{
  const browser=new ComputerBridge(true);
  await browser.connect({command:process.execPath,args:['--import','tsx',fileURLToPath(new URL('./fixtures/computer-server.ts',import.meta.url)),'--browser','--named'],
    env:{AGENT_BROWSER_SESSION:'workflow-json-error'},tools:['agent_browser_snapshot'],observationTools:['agent_browser_snapshot']});
  const options={browserProfiles:new Map([['context',browser]])};
  const data={input:workflowObjectInput(JSON.parse('{"zero":0,"no":false,"nil":null,"items":[{"a/b":42}],"__proto__":{"own":7}}')),steps:{}};
  const probe:TeamWorkflow={id:'probe',revision:1,roomRevision:1,title:'Probe',context:true,maxVisits:1,steps:[{memberId:'probe',title:'Probe',instructions:'Read.',when:{target:'input.zero',operator:'equals',value:'0',onTrue:null,onFalse:0}}]};
  assert.equal(workflowRoute(probe,0,'irrelevant',data).matched,true);
  for(const [target,type,matched] of [['input.no','boolean',false],['input.nil','null',true],['input.missing','missing',true]] as const) {
    const step=probe.steps[0]!;assert(!('type' in step));step.when={target,operator:'is_empty',onTrue:null,onFalse:0};
    const route=workflowRoute(probe,0,'irrelevant',data);assert.equal(route.matched,matched);assert.equal(route.valueType,type);
  }
  assert.equal(workflowValue(data,'/input/items/0/a~1b').value,42);assert.equal(workflowValue(data,'input.__proto__.own').value,7);
  assert.equal(workflowValue(data,'input.constructor').found,false);assert.equal(({} as Record<string,unknown>).own,undefined);
  assert.throws(()=>workflowObjectInput({bad:Infinity}),/finite/);assert.throws(()=>workflowObjectInput({bad:undefined}),/strict JSON/);
  let team='',member='',tool='',args:Record<string,unknown>={},denied=false,memberCalls=0;
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content),results=resultsOf(context.messages);
    if(text.includes('TEAM_ROOM_REPORT'))return fauxAssistantMessage('The workflow returned its actual status.');
    if(text.startsWith('{')) {
      const input=JSON.parse(text);if(input.workflow.id==='broken'&&!results.length)return call('computer_begin',{});memberCalls++;
      if(input.workflow.id==='literal'){assert.equal(input.message,'Keep {{input.name}} literal.');return fauxAssistantMessage('Literal scope kept.');}
      if(input.workflow.id==='empty'){if(input.workflow.step===0)return fauxAssistantMessage('');assert.equal(input.message,'Keep "".');return fauxAssistantMessage('Completed empty source retained.');}
      assert.equal(input.workflow.step,0,'A JSON failure must not choose the false branch.');return fauxAssistantMessage('Not valid JSON.');
    }
    if(results.length){assert.equal(results[0]!.isError,denied,JSON.stringify(results));return fauxAssistantMessage('Checked.');}
    return tool?call(tool,args):fauxAssistantMessage('Owner ready.');
  },{},()=>[],options);let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();await browser.close();});
  const first=await runtime.assistants.create({workspace:f.workspace,name:'Reader',instructions:'Read.',tools:['computer_begin'],browserProfile:'context'}),next=await runtime.assistants.create({workspace:f.workspace,name:'Next',instructions:'Read.',tools:[]});member=first.id;
  team=(await runtime.createRoom({workspace:f.workspace,title:'Context boundary',members:[first,next].map(({id,revision})=>({id,revision}))})).id;
  const base={team_id:team,room_revision:1,id:'broken',revision:0,title:'Bound context',context:true as const,maxVisits:2,steps:[
    {memberId:member,title:'Read',instructions:'Read the original data.',when:{target:'steps.0.json.approved',operator:'equals' as const,value:'true',onTrue:1,onFalse:1}},
    {memberId:next.id,title:'Must not run',instructions:'Never run after a data error.',next:null}]};
  for(const target of ['env.SECRET','steps.7.output','/input/a~2b'])await assert.rejects(saveTeamWorkflow(runtime['active'].get(team)!.harness,
    {...base,steps:[{...base.steps[0]!,when:{...base.steps[0]!.when!,target}},base.steps[1]!]},1,[first,next],'invalid-'+target,ctx),/workflow|Pointer|steps/i);
  await saveTeamWorkflow(runtime['active'].get(team)!.harness,base,1,[first,next],'save-broken',ctx);
  await saveTeamWorkflow(runtime['active'].get(team)!.harness,{...base,id:'missing',steps:[{memberId:member,title:'Missing',instructions:'Need {{input.absent}}.'}]},1,[first,next],'save-missing',ctx);
  await saveTeamWorkflow(runtime['active'].get(team)!.harness,{...base,id:'literal',context:undefined,maxVisits:undefined,steps:[{memberId:member,title:'Literal',instructions:'Keep {{input.name}} literal.'}]},1,[first,next],'save-literal',ctx);
  await saveTeamWorkflow(runtime['active'].get(team)!.harness,{...base,id:'empty',maxVisits:undefined,steps:[{memberId:member,title:'Empty',instructions:'Return an empty completed source.'},{memberId:next.id,title:'Keep',instructions:'Keep {{steps.0.output}}.'}]},1,[first,next],'save-empty',ctx);
  const source=await runtime.create('Manage original context workflows.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  tool='team_workflow_run';
  for(const [id,reason] of [['broken','valid JSON'],['missing','unavailable']] as const) {
    args={team_id:team,id,revision:1,input:{name:'Original'},budget};await runtime.followUp(source.id,'Run the requested '+id+' workflow.','run-'+id);
    const done=await until(()=>runtime.status(source.id),row=>row.threadReports.length===(id==='broken'?1:2));
    assert.equal(done.threadReports[0]!.status,'unanswered');assert.match(done.threadReports[0]!.summary,new RegExp(reason));
    if(id==='broken')assert.equal(browser.status().owner,null,'A context error must release the original member browser lease.');
  }
  assert.equal(memberCalls,1);
  args={team_id:team,id:'empty',revision:1,input:{name:'Original'},budget};await runtime.followUp(source.id,'Run the saved completed-empty data flow.','empty');
  const empty=await until(()=>runtime.status(source.id),row=>row.threadReports.length===3);assert.equal(empty.threadReports[0]!.status,'answered');assert.equal(memberCalls,3);
  const old=await runtime.metadata(source.id);old.chatTeamWorkflows='approvals';
  await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));runtime=new LocalRuntime(f.settings,{models:f.models,...options});await runtime.recover();
  args={team_id:team,id:'literal',revision:1,input:'Original text',budget};await runtime.followUp(source.id,'Run the original literal definition.','literal');
  await until(()=>runtime.status(source.id),row=>row.threadReports.length===4);assert.equal(memberCalls,4);
  denied=true;args={team_id:team,id:'broken',revision:1,input:'Original text',budget};await runtime.followUp(source.id,'Read the newly changed definition through the old scope.','old-run');
  const oldRun=await until(()=>runtime.status(source.id),row=>['answered','failed'].includes(row.status)&&row.submission?.requestId==='user:old-run');assert.equal(oldRun.status,'answered');
  tool='team_workflow_save';args={...base,id:'old-scope'};await runtime.followUp(source.id,'Check the original save schema.','old-save');
  const oldSave=await until(()=>runtime.status(source.id),row=>['answered','failed'].includes(row.status)&&row.submission?.requestId==='user:old-save');assert.equal(oldSave.status,'answered');
  await assert.rejects(runtime.routines.create({action:'room',objective:'Original input.',workspace:f.workspace,originChat:source.id,room:{id:team,revision:1,memberId:member},workflow:{id:'broken',revision:1},budget,
    schedule:{kind:'event'},event:{source:'synthetic',type:'review',equals:{ready:true}}}),/context is unavailable/i);
});

test('SIGKILL before the routine receipt preserves the original structured input and one set of effects', {timeout:recoveryTestTimeoutMs},async()=>{
  const directory=await realpath(await mkdtemp(join(tmpdir(),'kada-workflow-context-'))),fixture=new URL('./fixtures/room-routine-worker.ts',import.meta.url);
  let worker=startRecoveryWorker(fixture,'create',directory,'workflow-context');
  try {
    const original=await worker.ready();assert.equal(await worker.stop(),'SIGKILL');worker=startRecoveryWorker(fixture,'recover',directory,'workflow-context');
    const recovered=await worker.complete();assert.equal(recovered.room,original.room);assert.equal(recovered.turn,original.turn);
    assert.equal(recovered.requests,1);assert.equal(recovered.replies,2);assert.equal(recovered.workflowRevision,1);
    assert.deepEqual(recovered.input,{record:'record 42'});assert.equal(recovered.effects,'original-room-effect\noriginal-workflow-effect\n');
  } finally {await worker.stop();await rm(directory,{recursive:true,force:true,maxRetries:5});}
});

test('a scheduled object input renders an original approval once and survives a definition edit and restart',async t=>{
  const clock=fakeRoutineClock(Date.UTC(2026,10,28,11,59));let team='',member='',other='',mode='save';
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content),results=resultsOf(context.messages);
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(text.startsWith('{')) {
      const input=JSON.parse(text);assert.equal(input.workflow.input.record,'record 42');
      if(input.workflow.step===0)return fauxAssistantMessage('{"total":0,"approved":false}');
      assert(input.message.includes('"record 42"'));assert(input.message.includes('0'));return fauxAssistantMessage('Original structured result.');
    }
    if(results.length)return fauxAssistantMessage('Saved.');
    if(mode==='save')return call('team_workflow_save',{team_id:team,room_revision:1,id:'scheduled-json',revision:0,title:'Scheduled JSON',context:true,maxVisits:3,steps:[
      {memberId:member,title:'Extract',instructions:'Extract {{input.record}}.',next:1},
      {type:'approval',title:'Review',prompt:'Approve {{input.record}} total {{steps.0.json.total}} and flag {{steps.0.json.approved}}?',timeoutMinutes:1,onApprove:2,onReject:null},
      {memberId:other,title:'Return',instructions:'Return {{input.record}} total {{steps.0.json.total}}.',next:null}]});
    return call('routine_create',{objective:'Review the original structured input.',room:{id:team,revision:1,memberId:member},workflow:{id:'scheduled-json',revision:1,input:{record:'record 42'}},
      schedule:{kind:'daily',time:'12:00',timeZone:'UTC'},budget});
  },{},()=>[],{routineClock:clock});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  member=(await runtime.assistants.create({workspace:f.workspace,name:'Extractor',instructions:'Read.',tools:[]})).id;
  other=(await runtime.assistants.create({workspace:f.workspace,name:'Reporter',instructions:'Read.',tools:[]})).id;
  team=(await runtime.createRoom({workspace:f.workspace,title:'Scheduled data team',members:[{id:member,revision:1},{id:other,revision:1}]})).id;
  const source=await runtime.create('Save the structured review workflow.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>['answered','failed'].includes(row.status));
  mode='schedule';await runtime.followUp(source.id,'Run this saved workflow daily at noon UTC on the supplied object.','schedule');
  const saved=await until(()=>runtime.status(source.id),row=>['answered','failed'].includes(row.status)&&row.submission?.requestId==='user:schedule');assert.equal(saved.status,'answered');
  const rule=(await runtime.routines.list())[0]!;assert.deepEqual(rule.workflow?.input,{record:'record 42'});
  await until(async()=>clock.waitingAt(Date.UTC(2026,10,28,12)),Boolean);clock.advanceTo(Date.UTC(2026,10,28,12));
  const approval=(await until(()=>runtime.roomWorkflowApprovals(team),rows=>rows.length===1))[0]!;
  assert.match(approval.prompt,/"record 42" total 0 and flag false/);
  await saveTeamWorkflow(runtime['active'].get(team)!.harness,{team_id:team,room_revision:1,id:'scheduled-json',revision:1,title:'Future definition',context:true,maxVisits:2,steps:[
    {memberId:member,title:'Future',instructions:'Changed {{input.record}}.',next:1},{memberId:other,title:'Future return',instructions:'Changed future result.',next:null}]},1,[{id:member},{id:other}],'edit-json',ctx);
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models,routineClock:clock});await runtime.recover();
  assert.equal((await runtime.roomWorkflowApprovals(team))[0]!.digest,approval.digest);
  await runtime.decideRoomWorkflow(team,approval.turnId,approval.id,'approve',approval.digest);
  await until(()=>runtime.routines.history(rule.id,true),rows=>rows.some(row=>row.roomStatus==='answered'));
  const run=await readRoomTurn(runtime['active'].get(team)!.harness,approval.turnId,ctx);assert.equal(run?.workflow?.revision,1);
});
