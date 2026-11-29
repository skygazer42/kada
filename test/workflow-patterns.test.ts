import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { readRoomTurn } from '../src/assistant-rooms.js';
import { readTeamWorkflows,saveTeamWorkflow,workflowRoute,type TeamWorkflow,type SaveWorkflow } from '../src/team-workflows.js';
import { scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:100000};
const regexStep=(memberId:string,pattern:string)=>({memberId,title:'Classify',instructions:'Return the requested original record text.',when:{operator:'matches_regex',value:pattern,onTrue:1,onFalse:3}});

test('chat saves a pattern workflow, matches the full original output and preserves its branch through owner checkpoint/restart and actual file delivery',async t=>{
  let team='',lead='',writer='',fallback='',phase='save',input='match',seen:ToolResultMessage[]=[],reports=0;const visits:string[]=[];
  const f=await scriptedFixture(context=>{
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(text.includes('TEAM_ROOM_REPORT')){reports++;return fauxAssistantMessage('Original pattern workflow returned.');}
    if(text.startsWith('{')){const data=JSON.parse(text);for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
      if(!results.length)visits.push(data.workflow.input+':'+data.workflow.step);
      if(data.workflow.step===0)return fauxAssistantMessage(data.workflow.input==='match'?'x'.repeat(8200)+'\nTicket: ab-42':'Ticket: no identifier');
      return results.length?fauxAssistantMessage('Original pattern branch delivered.'):call('write',{path:data.workflow.step===2?'pattern-accepted.txt':'pattern-unmatched.txt',content:data.workflow.input});
    }
    if(!results.length)return phase==='save'?call('team_workflow_save',{team_id:team,room_revision:1,id:'pattern-review',revision:0,title:'Pattern review',context:true,maxVisits:4,steps:[regexStep(lead,'ticket:\\s+[A-Z]{2}-\\d+$'),{type:'approval',title:'Owner review',prompt:'Review original {{input}}.',timeoutMinutes:1,onApprove:2,onReject:null},{memberId:writer,title:'Accepted',instructions:'Write the original accepted result.',next:null},{memberId:fallback,title:'Unmatched',instructions:'Write the unmatched original result.',next:null}]}):call('team_workflow_run',{team_id:team,id:'pattern-review',revision:1,input,budget});
    seen=results;return fauxAssistantMessage('Original requested workflow operation checked.');
  },{maxDurationMs:120000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Classifier',instructions:'Return original result text.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write original branch.',tools:['write']}),c=await runtime.assistants.create({workspace:f.workspace,name:'Fallback',instructions:'Write only unmatched branch.',tools:['write']});lead=a.id;writer=b.id;fallback=c.id;const members=[a,b,c].map(({id,revision})=>({id,revision,workspace:f.workspace}));team=(await runtime.createRoom({workspace:f.workspace,title:'Pattern team',members})).id;
  const source=await runtime.create('Save the requested reusable pattern review workflow.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));assert.equal(visits.length,0);
  phase='run';await runtime.followUp(source.id,'Run the saved workflow for the first input.','run-match');const approval=(await until(()=>runtime.roomWorkflowApprovals(team),rows=>rows.length===1))[0]!;assert.equal(approval.step,1);assert.deepEqual(visits,['match:0']);await assert.rejects(readFile(join(f.workspace,'pattern-unmatched.txt')),{code:'ENOENT'});
  const before=await readRoomTurn(runtime['active'].get(team)!.harness,approval.turnId,ctx);assert.equal(before!.workflow!.results[0]!.route!.matched,true);
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();const restored=(await runtime.roomWorkflowApprovals(team))[0]!;assert.equal(restored.digest,approval.digest);await runtime.decideRoomWorkflow(team,restored.turnId,restored.id,'approve',restored.digest);await until(()=>runtime.status(source.id),row=>row.status==='answered'&&reports===1);assert.equal(await readFile(join(f.workspace,'pattern-accepted.txt'),'utf8'),'match');
  input='no-match';await runtime.followUp(source.id,'Run the saved workflow for the other input.','run-unmatched');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&reports===2);assert.equal(await readFile(join(f.workspace,'pattern-unmatched.txt'),'utf8'),'no-match');assert.deepEqual(visits,['match:0','match:2','no-match:0','no-match:3']);
  const saved=(await readTeamWorkflows(runtime['active'].get(team)!.harness,'pattern-review',ctx)).workflow!;const invalid={...saved,team_id:team,room_revision:1,steps:saved.steps.map((step,index)=>index===0?regexStep(lead,'('):step)} as unknown as SaveWorkflow;
  await assert.rejects(saveTeamWorkflow(runtime['active'].get(team)!.harness,invalid,1,members,'bad-pattern-save',ctx),/regular expression|pattern/i);assert.equal((await readTeamWorkflows(runtime['active'].get(team)!.harness,'pattern-review',ctx)).workflow!.revision,1);
  const old=await runtime.metadata(source.id);delete old.chatWorkflowPatterns;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await runtime.followUp(source.id,'Run the later pattern definition from this older chat.','legacy-run');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy-run');assert.equal(seen[0]!.isError,true);assert.match(JSON.stringify(seen[0]),/pattern|regular expression/i);assert.equal(visits.length,4);
  await assert.rejects(runtime['requireRoutineWorkflow'](f.workspace,{id:team,revision:1,memberId:lead},{id:'pattern-review',revision:1},source.id),/pattern|regular expression/i);
  phase='save';await runtime.followUp(source.id,'Save a pattern in this older chat.','legacy-save');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy-save');assert.equal(seen[0]!.isError,true);assert.equal((await runtime.roomDetails(team)).messages.filter(message=>message.role==='user').length,2);
});

test('native pattern matching handles structured fields and stops timed-out matching instead of taking a false branch',async t=>{
  const workflow={id:'probe',revision:1,roomRevision:1,title:'Probe',context:true,maxVisits:1,steps:[{...regexStep('probe','^(?:INV|REQ)-[0-9]{2}$'),when:{operator:'matches_regex',target:'input.code',value:'^(?:INV|REQ)-[0-9]{2}$',onTrue:null,onFalse:null}}]} as unknown as TeamWorkflow;
  assert.equal(workflowRoute(workflow,0,'unused',{input:{code:'inv-42'},steps:{}}).matched,true);assert.equal(workflowRoute(workflow,0,'unused',{input:{code:'inv-A2'},steps:{}}).matched,false);
  let team='',member='',mode='timeout';const f=await scriptedFixture(context=>{
    const data=JSON.parse(String(context.messages.findLast(message=>message.role==='user')?.content));if(!data.workflow||data.workflow.step===0)return fauxAssistantMessage(mode==='timeout'?'a'.repeat(30000)+'!':'safe original output');return call('write',{path:'false-branch-must-not-run.txt',content:'wrong'});
  },{maxDurationMs:120000});t.after(()=>f.close());
  const a=await f.runtime.assistants.create({workspace:f.workspace,name:'Pattern source',instructions:'Return original text.',tools:[]}),b=await f.runtime.assistants.create({workspace:f.workspace,name:'False writer',instructions:'Write only if original false branch selected.',tools:['write']});member=a.id;const members=[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}));team=(await f.runtime.createRoom({workspace:f.workspace,title:'Bounded matcher',members})).id;
  const definition={team_id:team,room_revision:1,id:'bounded',revision:0,title:'Bounded original pattern',maxVisits:2,steps:[{...regexStep(member,'(a+)+$'),when:{operator:'matches_regex',value:'(a+)+$',onTrue:1,onFalse:1}},{memberId:b.id,title:'Must not run',instructions:'Write only after a completed comparison.',next:null}]} as unknown as SaveWorkflow;
  await saveTeamWorkflow(f.runtime['active'].get(team)!.harness,definition,1,members,'save-bounded',ctx);const accepted=await f.runtime.browserRoomWork(f.workspace,team,{requestId:'timeout-run',revision:1,memberId:member,message:'Return original pathological text.',workflow:{id:'bounded',revision:1},budget});await until(()=>f.runtime.roomDetails(team),row=>row.active===null);const ended=await readRoomTurn(f.runtime['active'].get(team)!.harness,accepted.requestId,ctx);assert.equal(ended!.status,'unanswered');assert.match(ended!.summary!,/pattern.*(timed out|failed)|regular expression.*(timed out|failed)/i);await assert.rejects(readFile(join(f.workspace,'false-branch-must-not-run.txt')),{code:'ENOENT'});
  mode='safe';await f.runtime.sendRoomMessage(team,{memberId:member,message:'A later original work still runs.',requestId:'after-timeout'});await until(()=>f.runtime.roomDetails(team),row=>row.active===null);assert((await f.runtime.roomDetails(team)).messages.some(message=>message.role==='assistant'&&message.text==='safe original output'));
});
