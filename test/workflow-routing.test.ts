import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { readRoomTurn } from '../src/assistant-rooms.js';
import { readTeamWorkflows,workflowRoute,type WorkflowStep } from '../src/team-workflows.js';
import { scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const budget={maxEstimatedCostUsd:1,maxDurationMs:30_000,maxTotalTokens:100_000};
const resultsOf=(messages:readonly import('@earendil-works/pi-ai').Message[])=>messages.slice(messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');

test('actual complete step output selects both branches and a bounded return keeps logical steps distinct from visits',async t=>{
  for(const [operator,value,text] of [['contains','AbC','xxabcxx'],['not_contains','AbC','xxdefxx'],['equals',' approved ','APPROVED'],['not_equals','A','B'],['is_empty',undefined,' \n '],['is_not_empty',undefined,'A']] as const) {
    const step:WorkflowStep={memberId:'probe',title:'Probe',instructions:'Probe.',when:{operator,...(value===undefined?{}:{value}),onTrue:1,onFalse:null}};
    assert.equal(workflowRoute({id:'probe',revision:1,roomRevision:1,title:'Probe',steps:[step,{...step,when:undefined}],maxVisits:2},0,text).matched,true);
  }
  let team='',lead='',fixer='',writer='',mode='save',reports=0;const trace:number[]=[];
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content),results=resultsOf(context.messages);
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(text.includes('TEAM_ROOM_REPORT')) {reports++;return fauxAssistantMessage('The original routed workflow returned.');}
    if(text.startsWith('{')) {
      const input=JSON.parse(text);if(!results.length)trace.push(input.workflow.step);
      if(input.workflow.id==='empty') {
        if(input.workflow.step===0)return fauxAssistantMessage('');
        assert.equal(input.previousResult,'');return fauxAssistantMessage('Confirmed a completed empty step.');
      }
      if(input.workflow.input==='failed')throw new Error('Synthetic provider failure, not a false condition.');
      if(input.workflow.step===0)return fauxAssistantMessage(input.workflow.input==='revise73'&&input.workflow.visit===1?'REVISE':input.workflow.input==='direct42'?'x'.repeat(8100)+'APPROVED':'APPROVED');
      if(input.workflow.step===1)return !results.length?call('write',{path:'correction.txt',content:input.workflow.input}):fauxAssistantMessage('Corrected original '+input.workflow.input);
      assert.equal(input.workflow.step,2);
      if(input.workflow.input==='direct42') {assert.equal(input.previousResultTruncated,true);assert(!input.previousResult.includes('APPROVED'));}
      return !results.length?call('write',{path:'published.txt',content:input.workflow.input}):fauxAssistantMessage('Published original '+input.workflow.input);
    }
    if(results.length)return fauxAssistantMessage('Accepted.');
    if(mode==='save-empty')return call('team_workflow_save',{team_id:team,room_revision:1,id:'empty',revision:0,title:'Empty result route',maxVisits:2,steps:[
      {memberId:lead,title:'Empty',instructions:'Return an empty completed result.',when:{operator:'is_empty',onTrue:1,onFalse:null}},
      {memberId:writer,title:'Confirm',instructions:'Confirm only the received completed empty result.',next:null}]});
    if(mode==='save')return call('team_workflow_save',{team_id:team,room_revision:1,id:'review',revision:0,title:'Conditional review',maxVisits:6,steps:[
      {memberId:lead,title:'Review',instructions:'Return APPROVED or REVISE from the original input.',when:{operator:'contains',value:'approved',onTrue:2,onFalse:1}},
      {memberId:fixer,title:'Correct',instructions:'Correct the original input.',next:0},{memberId:writer,title:'Publish',instructions:'Write only the approved original input.',next:null}]});
    return call('team_workflow_run',{team_id:team,id:mode==='run-empty'?'empty':'review',revision:1,input:mode==='run-failure'?'failed':mode,budget});
  });t.after(()=>f.close());
  const roles=[];for(const [name,tools] of [['Reviewer',[]],['Corrector',['write']],['Publisher',['write']]] as const)roles.push(await f.runtime.assistants.create({workspace:f.workspace,name,instructions:'Perform only the original selected step.',tools:[...tools]}));
  [lead,fixer,writer]=roles.map(role=>role.id);
  team=(await f.runtime.createRoom({workspace:f.workspace,title:'Routing team',members:roles.map(({id,revision})=>({id,revision,workspace:f.workspace}))})).id;
  const source=await f.runtime.create('Save the requested bounded conditional review workflow.',f.workspace,[],{chat:true});
  const saved=await until(()=>f.runtime.status(source.id),row=>['answered','failed'].includes(row.status));assert.equal(saved.status,'answered');
  for(const input of ['direct42','revise73']) {
    mode=input;await f.runtime.followUp(source.id,'Run the exact saved review on '+input+' within its total limits.',input);
    await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===(input==='direct42'?1:2)&&reports===(input==='direct42'?1:2));
    assert.equal(await readFile(join(f.workspace,'published.txt'),'utf8'),input);
  }
  assert.deepEqual(trace,[0,2,0,1,0,2]);
  const request=(await f.runtime.roomDetails(team)).messages.filter(message=>message.role==='user').at(-1)!;
  const run=await readRoomTurn(f.runtime['active'].get(team)!.harness,request.requestId,ctx);
  assert.deepEqual(run!.workflow!.results.map(item=>item.step),[0,1,0,2]);
  assert.deepEqual(run!.workflow!.results.map(item=>item.visit),[1,2,3,4]);
  assert.deepEqual(run!.workflow!.results.filter(item=>item.route?.matched!==undefined).map(item=>item.route!.matched),[false,true]);
  assert.equal(await readFile(join(f.workspace,'correction.txt'),'utf8'),'revise73');
  mode='save-empty';await f.runtime.followUp(source.id,'Save the requested empty-result branch.','empty-save');await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:empty-save');
  mode='run-empty';await f.runtime.followUp(source.id,'Run the saved empty-result route within its total limit.','empty-run');
  await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===3&&reports===3);
  const emptyRequest=(await f.runtime.roomDetails(team)).messages.filter(message=>message.role==='user').at(-1)!;
  const emptyRun=await readRoomTurn(f.runtime['active'].get(team)!.harness,emptyRequest.requestId,ctx);
  assert.equal(emptyRun!.workflow!.results[0]!.summary,'');assert.equal(emptyRun!.workflow!.results[0]!.route!.matched,true);assert.equal(emptyRun!.status,'answered');
  const before=trace.length;mode='run-failure';await f.runtime.followUp(source.id,'Run the saved review on the failing synthetic source.','failure');
  await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===4&&reports===4);
  assert.deepEqual(trace.slice(before),[0],'A failed actual step must not select its false branch.');
});

test('invalid routing is never saved, visit exhaustion is explicit, and historical workflow chats gain no routing authority',async t=>{
  let team='',member='',other='',mode='bad-target',calls=0;
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content),results=resultsOf(context.messages);
    if(text.includes('TEAM_ROOM_REPORT')) {assert(text.includes('visit limit'));assert(text.includes('unanswered'));return fauxAssistantMessage('The workflow stopped at its requested visit limit.');}
    if(text.startsWith('{')) {calls++;return fauxAssistantMessage('PENDING');}
    if(results.length) {assert.equal(results[0]!.isError,mode!=='save'&&mode!=='run');return fauxAssistantMessage('Checked.');}
    if(mode==='run'||mode==='old-run')return call('team_workflow_run',{team_id:team,id:'bounded',revision:1,input:'Original loop input',budget});
    const first={memberId:member,title:'Check',instructions:'Return DONE or PENDING.',when:{operator:'equals',value:'done',onTrue:1,onFalse:mode==='bad-target'?7:0}};
    return call('team_workflow_save',{team_id:team,room_revision:1,id:'bounded',revision:0,title:'Bounded retry',...(mode==='no-limit'?{}:{maxVisits:3}),steps:[
      {...first,...(mode==='mixed'?{next:1}:{})},{memberId:other,title:'Finish',instructions:'Return the final result.',next:null}]});
  });let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const first=await runtime.assistants.create({workspace:f.workspace,name:'Checker',instructions:'Read.',tools:[]}),second=await runtime.assistants.create({workspace:f.workspace,name:'Finisher',instructions:'Read.',tools:[]});member=first.id;other=second.id;
  team=(await runtime.createRoom({workspace:f.workspace,title:'Bounded team',members:[{id:member,revision:1},{id:other,revision:1}]})).id;
  const source=await runtime.create('Save the exact requested bounded workflow.',f.workspace,[],{chat:true});
  const initial=await until(()=>runtime.status(source.id),row=>['answered','failed'].includes(row.status));assert.equal(initial.status,'answered');
  for(mode of ['no-limit','mixed','save']) {
    await runtime.followUp(source.id,'Save the requested workflow definition '+mode+'.',mode);
    await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:'+mode);
    assert.equal((await readTeamWorkflows(runtime['active'].get(team)!.harness,undefined,ctx)).workflows?.length,mode==='save'?1:0);
  }
  mode='run';await runtime.followUp(source.id,'Run it with the declared three-visit cap.','run');
  await until(()=>runtime.status(source.id),row=>row.threadReports.length===1);
  const request=(await runtime.roomDetails(team)).messages.find(message=>message.role==='user')!;
  const run=await readRoomTurn(runtime['active'].get(team)!.harness,request.requestId,ctx);
  assert.equal(run!.status,'unanswered');assert.equal(run!.workflow!.limitReached,true);assert.equal(calls,3);
  assert.deepEqual(run!.workflow!.results.map(item=>item.visit),[1,2,3]);
  const old=await runtime.metadata(source.id);old.chatTeamWorkflows=true;
  await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  mode='old-run';await runtime.followUp(source.id,'Try running the routed version from the original historical chat.','legacy');
  await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy');assert.equal(calls,3);
  mode='old-save';await runtime.followUp(source.id,'Try saving routed parameters through the original historical schema.','old-schema');
  await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:old-schema');
  assert.equal((await readTeamWorkflows(runtime['active'].get(team)!.harness,'bounded',ctx)).workflow!.revision,1);
});

test('returning to the same member creates distinct approvals and preserves the second visit through restart',async t=>{
  let team='',member='',other='',action='',mode='save';
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content),results=resultsOf(context.messages);
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(text.includes('TEAM_ROOM_REPORT'))return fauxAssistantMessage('Both originally approved visits returned.');
    if(text.startsWith('{')) {
      const input=JSON.parse(text);if(input.workflow.step===1)return fauxAssistantMessage('The original bounded review finished.');
      if(!results.length)return call(action,{value:'visit-'+input.workflow.visit});
      return fauxAssistantMessage(input.workflow.visit===1?'CONTINUE':'DONE');
    }
    if(results.length)return fauxAssistantMessage('Accepted.');
    return mode==='save'?call('team_workflow_save',{team_id:team,room_revision:1,id:'approved',revision:0,title:'Approved retry',maxVisits:4,steps:[
      {memberId:member,title:'Action',instructions:'Propose exactly this original visit action; return CONTINUE once then DONE.',when:{operator:'equals',value:'continue',onTrue:0,onFalse:1}},
      {memberId:other,title:'Finish',instructions:'Return the actual approved result.',next:null}]}):call('team_workflow_run',{team_id:team,id:'approved',revision:1,input:'Original approved request',budget});
  });let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const effects=join(f.directory,'route-effects.log'),server=`const fs=require('node:fs');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(r.id===undefined)return;let result;
if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'route-action',version:'1'},capabilities:{tools:{}}};if(r.method==='tools/list')result={tools:[{name:'append',inputSchema:{type:'object'},annotations:{readOnlyHint:false}}]};if(r.method==='tools/call'){fs.appendFileSync(process.argv[1],r.params.arguments.value+'\\n');result={content:[{type:'text',text:'Original visit effect completed.'}]};}console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;
  await runtime.mcp.configure({id:'routeaction',transport:'stdio',command:process.execPath,args:['-e',server,effects]});const checked=await runtime.mcp.test('routeaction');await runtime.mcp.enable('routeaction',['append'],checked.revision);await runtime.mcp.setApproval('routeaction',['append'],checked.revision);
  action=(await runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_routeaction_'))!.name;
  const first=await runtime.assistants.create({workspace:f.workspace,name:'Original actor',instructions:'Follow only the current visit action.',tools:[action]}),second=await runtime.assistants.create({workspace:f.workspace,name:'Finisher',instructions:'Read.',tools:[]});member=first.id;other=second.id;
  team=(await runtime.createRoom({workspace:f.workspace,title:'Approved route team',members:[{id:member,revision:1},{id:other,revision:1}]})).id;
  const source=await runtime.create('Save the requested bounded action workflow.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');mode='run';
  await runtime.followUp(source.id,'Run the bounded workflow and wait for each separate action approval.','run');
  const firstApproval=(await until(()=>runtime.status(team),row=>row.approvals.some(item=>item.status==='pending'))).approvals.find(item=>item.status==='pending')!;
  assert.equal(firstApproval.member!.stage,0);await runtime.decideApproval(team,firstApproval.id,'allow',firstApproval.digest);
  const secondApproval=(await until(()=>runtime.status(team),row=>row.approvals.some(item=>item.status==='pending'&&item.id!==firstApproval.id))).approvals.find(item=>item.status==='pending')!;
  assert.equal(secondApproval.member!.stage,1);assert.notEqual(firstApproval.id,secondApproval.id);
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await runtime.decideApproval(team,firstApproval.id,'allow',firstApproval.digest);assert.equal(await readFile(effects,'utf8'),'visit-1\n');
  await runtime.decideApproval(team,secondApproval.id,'allow',secondApproval.digest);
  await until(()=>runtime.status(source.id),row=>row.threadReports.some(report=>report.kind==='room'&&!report.approval&&!report.question));
  assert.equal(await readFile(effects,'utf8'),'visit-1\nvisit-2\n');
  const request=(await runtime.roomDetails(team)).messages.find(message=>message.role==='user')!;
  const run=await readRoomTurn(runtime['active'].get(team)!.harness,request.requestId,ctx);assert.deepEqual(run!.workflow!.results.map(item=>item.step),[0,0,1]);
});
