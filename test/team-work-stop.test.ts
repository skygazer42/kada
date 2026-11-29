import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { requestRoomTurnStop } from '../src/assistant-rooms.js';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { createClient } from '../src/client.js';
import { serve } from '../src/server.js';
import { ApprovalDoc } from '../src/approvals.js';
import { scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:60000,maxTotalTokens:20000};

test('stopping one original active team work preserves its queued sibling and does not execute a separately stopped queued work',async t=>{
  const entered=Promise.withResolvers<void>();let forbidden=0,first=0;
  const f=await scriptedFixture(async(context,signal)=>{
    const input=JSON.parse(String(context.messages.findLast(message=>message.role==='user')?.content)),results=resultsOf(context);
    if(input.message==='Hold original work.') {first++;entered.resolve();await new Promise<void>(resolve=>signal?.addEventListener('abort',()=>resolve(),{once:true}));return fauxAssistantMessage('Stopped original result must not be published.');}
    if(input.message==='Never execute queued work.') {forbidden++;return fauxAssistantMessage('Forbidden queued result.');}
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    return results.length?fauxAssistantMessage('The queued sibling delivered its original file.'):call('write',{path:'kept-team-work.txt',content:'Original queued sibling 42.'});
  },{maxDurationMs:60000});t.after(()=>f.close());
  const a=await f.runtime.assistants.create({workspace:f.workspace,name:'Waiting member',instructions:'Keep original work.',tools:[]}),b=await f.runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write the requested original file.',tools:['write']});
  const room=await f.runtime.createRoom({workspace:f.workspace,title:'Stop one work',members:[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}))});
  await f.runtime.sendRoomMessage(room.id,{memberId:a.id,message:'Hold original work.',requestId:'active-original'});await entered.promise;
  await f.runtime.sendRoomMessage(room.id,{memberId:b.id,message:'Deliver queued work.',requestId:'kept-original'});
  await f.runtime.sendRoomMessage(room.id,{memberId:a.id,message:'Never execute queued work.',requestId:'queued-stop'});
  const [active,queued]=(await f.runtime.roomWorkResults(room.id,['active-original','queued-stop']));assert(active&&queued);assert.match(active.controlVersion,/^[a-f0-9]{64}$/);
  await assert.rejects(f.runtime.stopRoomWork(room.id,'active-original',{version:'0'.repeat(64),requestId:'wrong-version'}),{status:409});
  const cancelled=await f.runtime.stopRoomWork(room.id,'queued-stop',{version:queued.controlVersion,requestId:'stop-queued'});assert.equal(cancelled.status,'interrupted');assert.equal(forbidden,0);assert.equal(first,1);
  await f.runtime.stopRoomWork(room.id,'active-original',{version:active.controlVersion,requestId:'stop-active'});
  await until(()=>f.runtime.roomWorkResults(room.id,['kept-original']),rows=>rows[0]?.status==='answered');
  assert.equal(await readFile(join(f.workspace,'kept-team-work.txt'),'utf8'),'Original queued sibling 42.');assert.equal(forbidden,0);
  const rows=await f.runtime.roomWorkResults(room.id,['active-original','queued-stop']);assert(rows.every(row=>row.status==='interrupted'&&row.stop?.confirmed));
  assert.deepEqual(await f.runtime.stopRoomWork(room.id,'active-original',{version:active.controlVersion,requestId:'stop-active'}),rows[0]);
  assert(!(await f.runtime.roomDetails(room.id)).messages.some(message=>message.text.includes('must not be published')));
});

test('original chat can stop only its own team dispatch from a fresh owner input and receives the interrupted outcome',async t=>{
  let team='',member='',turn='',phase='send',reports=0,stopped=false;const entered=Promise.withResolvers<void>();
  const f=await scriptedFixture(async(context,signal)=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content),results=resultsOf(context);
    if(text.startsWith('{')){entered.resolve();await new Promise<void>(resolve=>signal?.addEventListener('abort',()=>resolve(),{once:true}));return fauxAssistantMessage('No stopped result.');}
    if(text.includes('TEAM_ROOM_REPORT')){assert.match(text,/interrupted/);if(!results.length){reports++;return call('team_stop',{team_id:team,request_id:turn,version:'0'.repeat(64)});}assert.equal(results[0]!.isError,true);return fauxAssistantMessage('Original team work stopped.');}
    if(phase==='send'){if(!results.length)return call('team_send',{team_id:team,revision:1,member_id:member,message:'Hold original chat work.',budget});assert.equal(results[0]!.isError,false);turn=value(results[0]!).requestId;if(results.length===1)return call('team_result',{team_id:team,request_id:turn});if(results.length===2)return call('team_stop',{team_id:team,request_id:turn,version:value(results[1]!).controlVersion});assert.equal(results[2]!.isError,true,'The dispatch input cannot stop work it just created.');assert.match(JSON.stringify(results[2]),/new owner reply/);return fauxAssistantMessage('Original dispatch accepted.');}
    if(!results.length)return call('team_result',{team_id:team,request_id:turn});
    if(results.length===1)return call('team_stop',{team_id:team,request_id:turn,version:value(results[0]!).controlVersion});
    assert.equal(results[1]!.isError,phase==='foreign',JSON.stringify(results[1]));if(phase!=='foreign')stopped=true;return fauxAssistantMessage(phase==='foreign'?'Use the original source chat.':'Stopped the selected original work.');
  });t.after(()=>f.close());
  const a=await f.runtime.assistants.create({workspace:f.workspace,name:'Member',instructions:'Wait for original work.',tools:[]}),b=await f.runtime.assistants.create({workspace:f.workspace,name:'Other',instructions:'Use only original tools.',tools:[]});member=a.id;team=(await f.runtime.createRoom({workspace:f.workspace,title:'Original source stop',members:[a,b].map(({id,revision})=>({id,revision}))})).id;
  const source=await f.runtime.create('Dispatch this original work to the team.',f.workspace,[],{chat:true});await until(()=>f.runtime.status(source.id),row=>row.status==='answered');await entered.promise;
  phase='foreign';const other=await f.runtime.create('Try to stop another chat’s original work.',f.workspace,[],{chat:true});await until(()=>f.runtime.status(other.id),row=>row.status==='answered');assert.equal(stopped,false);
  phase='stop';await f.runtime.followUp(source.id,'Stop only that original team work.','stop-original');await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&stopped&&reports===1);assert.equal((await f.runtime.roomWorkResults(team,[turn]))[0]!.status,'interrupted');
});

test('a saved stop is recovered before original work resumes and the next queued file is delivered once',async t=>{
  let resumed=false,cancelledCalls=0;const entered=Promise.withResolvers<void>();
  const f=await scriptedFixture(async(context,signal)=>{const input=JSON.parse(String(context.messages.findLast(message=>message.role==='user')?.content)),results=resultsOf(context);
    if(input.message==='Stop before receipt.') {cancelledCalls++;assert.equal(resumed,false,'Stopped work must never resume after its stop was saved.');entered.resolve();await new Promise<void>(resolve=>signal?.addEventListener('abort',()=>resolve(),{once:true}));return fauxAssistantMessage('Cancelled.');}
    return results.length?fauxAssistantMessage('Recovered next file delivered.'):call('write',{path:'after-stop-recovery.txt',content:'Original next file 73.'});
  },{maxDurationMs:60000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Waiting',instructions:'Hold original.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write original.',tools:['write']});
  const room=await runtime.createRoom({workspace:f.workspace,title:'Stop recovery',members:[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}))});
  await runtime.sendRoomMessage(room.id,{memberId:a.id,message:'Stop before receipt.',requestId:'recovery-stopped'});await entered.promise;await runtime.sendRoomMessage(room.id,{memberId:b.id,message:'Write after stop.',requestId:'recovery-next'});
  const view=(await runtime.roomWorkResults(room.id,['recovery-stopped']))[0]!;await requestRoomTurnStop(runtime['active'].get(room.id)!.root,'recovery-stopped',view.controlVersion,'recovery-stop',ctx);
  await runtime.close();resumed=true;runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await until(()=>runtime.roomWorkResults(room.id,['recovery-next']),rows=>rows[0]?.status==='answered');assert.equal(cancelledCalls,1);assert.equal(await readFile(join(f.workspace,'after-stop-recovery.txt'),'utf8'),'Original next file 73.');
  const old=(await runtime.roomWorkResults(room.id,['recovery-stopped']))[0]!;assert.equal(old.status,'interrupted');assert.equal(old.stop?.confirmed,true);
  assert.deepEqual(await runtime.stopRoomWork(room.id,'recovery-stopped',{version:view.controlVersion,requestId:'recovery-stop'}),old);
});

test('stopping original workflow and information waits rejects late decisions while preserving queued work',async t=>{
  let invoked=0;
  const f=await scriptedFixture(context=>{invoked++;const input=JSON.parse(String(context.messages.findLast(message=>message.role==='user')?.content));return input.message==='Ask original question.'?call('room_ask',{question:'Which record?',options:['42','73']}):fauxAssistantMessage('Original next reply.');});t.after(()=>f.close());
  const a=await f.runtime.assistants.create({workspace:f.workspace,name:'Member',instructions:'Use original input.',tools:[]}),b=await f.runtime.assistants.create({workspace:f.workspace,name:'Other',instructions:'Reply only.',tools:[]});const members=[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}));const room=await f.runtime.createRoom({workspace:f.workspace,title:'Stop waits',members});
  await saveTeamWorkflow(f.runtime['active'].get(room.id)!.harness,{team_id:room.id,room_revision:1,id:'waiting',revision:0,title:'Waiting',maxVisits:2,steps:[{type:'approval',title:'Review original',prompt:'Allow this original step?',timeoutMinutes:2,onApprove:1,onReject:null},{memberId:a.id,title:'Continue',instructions:'Do not run after stop.',next:null}]},1,members,'save-waiting',ctx);
  const flow=await f.runtime.browserRoomWork(f.workspace,room.id,{requestId:'waiting-flow',revision:1,memberId:a.id,message:'Original wait.',workflow:{id:'waiting',revision:1},budget});const decision=(await until(()=>f.runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
  const view=(await f.runtime.roomWorkResults(room.id,[flow.requestId]))[0]!;assert.equal(view.status,'waiting_user');await f.runtime.stopRoomWork(room.id,flow.requestId,{version:view.controlVersion,requestId:'stop-waiting-flow'});assert.equal(invoked,0);await assert.rejects(f.runtime.decideRoomWorkflow(room.id,flow.requestId,decision.id,'approve',decision.digest),{status:409});
  await f.runtime.sendRoomMessage(room.id,{memberId:a.id,message:'Ask original question.',requestId:'question-wait'});const question=(await until(()=>f.runtime.roomQuestions(room.id),rows=>rows.length===1))[0]!;
  await f.runtime.sendRoomMessage(room.id,{memberId:b.id,message:'Continue queued original.',requestId:'after-question'});const pending=(await f.runtime.roomWorkResults(room.id,['question-wait']))[0]!;await f.runtime.stopRoomWork(room.id,'question-wait',{version:pending.controlVersion,requestId:'stop-question'});
  await assert.rejects(f.runtime.answerRoomQuestion(room.id,'question-wait',question.id,'late-answer','42'),{status:409});await until(()=>f.runtime.roomWorkResults(room.id,['after-question']),rows=>rows[0]?.status==='answered');assert.equal(invoked,2);
});

test('original Owner HTTP, terminal and scoped page stop only the selected work without granting a foreign project access',async t=>{
  const f=await scriptedFixture(()=>call('room_ask',{question:'Which original record?',options:['42','73']}),{maxDurationMs:60000});await f.runtime.close();
  const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));const port=(socket.address() as {port:number}).port;await new Promise<void>(resolve=>socket.close(()=>resolve()));
  const config={...f.settings,port},server=await serve(config,{models:f.models}),runtime=server.runtime,client=createClient(config),base='http://127.0.0.1:'+port;
  t.after(async()=>{await server.close();await f.close();});
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Member',instructions:'Ask original question.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Other',instructions:'Reply.',tools:[]});const room=await runtime.createRoom({workspace:f.workspace,title:'Stop entry points',members:[a,b].map(({id,revision})=>({id,revision}))});
  const send=async(requestId:string)=>{await runtime.sendRoomMessage(room.id,{memberId:a.id,message:'Ask original.',requestId});await until(()=>runtime.roomQuestions(room.id),rows=>rows.some(row=>row.turnId===requestId));return (await runtime.roomWorkResults(room.id,[requestId]))[0]!;};
  const first=await send('owner-work'),path='/v1/assistant-rooms/'+room.id+'/turns/owner-work/stop';
  assert.equal((await fetch(base+path,{method:'POST'})).status,401);assert.equal((await fetch(base+path)).status,401);
  await assert.rejects(client.request(path,'POST',{version:first.controlVersion,requestId:'owner-stop',extra:true}),/displayed work version/);
  assert.equal((await client.request<{status:string}>(path,'POST',{version:first.controlVersion,requestId:'owner-stop'})).status,'interrupted');
  const second=await send('terminal-work'),configFile=join(f.directory,'stop-cli-config.json');await writeFile(configFile,JSON.stringify(config));
  const terminal=await promisify(execFile)(process.execPath,['--import','tsx','src/cli.ts','rooms','stop-work',room.id,'terminal-work',second.controlVersion,'terminal-stop','--config',configFile],{cwd:process.cwd()});assert.match(terminal.stdout,/interrupted/);
  const third=await send('page-work'),link=await client.request<{url:string}>('/v1/assistant-rooms/browser-link','POST',{workspace:f.workspace}),ticket=new URL(link.url).hash.slice(1);
  const exchange=await fetch(base+'/assistant-teams/session',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({ticket})}),token=(await exchange.json()).token;
  const scoped='/assistant-teams/teams/'+room.id+'/work/page-work/stop',headers={Origin:base,Authorization:'Bearer '+token,'Content-Type':'application/json'},input={version:third.controlVersion,requestId:'page-stop'};
  assert.equal((await fetch(base+scoped,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(input)})).status,403);
  const result=await fetch(base+scoped,{method:'POST',headers,body:JSON.stringify(input)});assert.equal(result.status,200);assert.equal((await result.json()).status,'interrupted');
  assert.equal((await fetch(base+scoped,{method:'POST',headers,body:JSON.stringify(input)})).status,200);
  const view=await client.request<Awaited<ReturnType<LocalRuntime['roomDetails']>>>('/v1/assistant-rooms/'+room.id);assert(view.messages.filter(message=>message.role==='user').every(message=>message.controlVersion));
});

test('stopping an unapproved member write invalidates its action and leaves the queued sibling usable',async t=>{
  let action='';const script=`const fs=require('node:fs');const effects=process.argv[1];require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(r.id===undefined)return;let result;if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'stop-fixture',version:'1'},capabilities:{tools:{}}};if(r.method==='tools/list')result={tools:[{name:'append',inputSchema:{type:'object'},annotations:{readOnlyHint:false}}]};if(r.method==='tools/call'){fs.appendFileSync(effects,'unexpected write');result={content:[{type:'text',text:'changed'}]};}console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;
  const f=await scriptedFixture(context=>{const input=JSON.parse(String(context.messages.findLast(message=>message.role==='user')?.content));return input.message==='Write after approval.'?call(action,{}):fauxAssistantMessage('Original sibling still works.');});t.after(()=>f.close());const effects=join(f.directory,'stopped-effects.txt');
  await f.runtime.mcp.configure({id:'stopaction',transport:'stdio',command:process.execPath,args:['-e',script,effects]});const checked=await f.runtime.mcp.test('stopaction');await f.runtime.mcp.enable('stopaction',['append'],checked.revision);await f.runtime.mcp.setApproval('stopaction',['append'],checked.revision);action=(await f.runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_stopaction_'))!.name;
  const a=await f.runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write only with approval.',tools:[action]}),b=await f.runtime.assistants.create({workspace:f.workspace,name:'Other',instructions:'Reply.',tools:[]});const room=await f.runtime.createRoom({workspace:f.workspace,title:'Stop pending action',members:[a,b].map(({id,revision})=>({id,revision}))});
  await f.runtime.sendRoomMessage(room.id,{memberId:a.id,message:'Write after approval.',requestId:'pending-action'});const approval=(await until(()=>f.runtime.status(room.id),row=>row.approvals.some(item=>item.status==='pending'))).approvals[0]!;
  await f.runtime.sendRoomMessage(room.id,{memberId:b.id,message:'Keep sibling.',requestId:'after-action'});const view=(await f.runtime.roomWorkResults(room.id,['pending-action']))[0]!;await f.runtime.stopRoomWork(room.id,'pending-action',{version:view.controlVersion,requestId:'stop-action'});
  await assert.rejects(f.runtime.decideApproval(room.id,approval.id,'allow',approval.digest),{status:409});await until(()=>f.runtime.roomWorkResults(room.id,['after-action']),rows=>rows[0]?.status==='answered');await assert.rejects(readFile(effects),{code:'ENOENT'});assert.equal((await f.runtime.status(room.id)).approvals[0]!.status,'stale');
});

test('stopping a selected work while the team is paused keeps the rest of the queue paused',async t=>{
  let calls=0;const f=await scriptedFixture(context=>{calls++;const input=JSON.parse(String(context.messages.findLast(message=>message.role==='user')?.content));return input.message==='Original question.'?call('room_ask',{question:'Which original?',options:['42','73']}):fauxAssistantMessage('Original next reply.');},{maxDurationMs:60000});t.after(()=>f.close());
  const a=await f.runtime.assistants.create({workspace:f.workspace,name:'One',instructions:'Use original.',tools:[]}),b=await f.runtime.assistants.create({workspace:f.workspace,name:'Two',instructions:'Reply.',tools:[]});const room=await f.runtime.createRoom({workspace:f.workspace,title:'Paused queue',members:[a,b].map(({id,revision})=>({id,revision}))});
  await f.runtime.sendRoomMessage(room.id,{memberId:a.id,message:'Original question.',requestId:'paused-first'});await until(()=>f.runtime.roomQuestions(room.id),rows=>rows.length===1);await f.runtime.sendRoomMessage(room.id,{memberId:b.id,message:'Keep original next.',requestId:'paused-next'});await f.runtime.pause(room.id);
  const view=(await f.runtime.roomWorkResults(room.id,['paused-first']))[0]!;await f.runtime.stopRoomWork(room.id,'paused-first',{version:view.controlVersion,requestId:'stop-paused'});assert.equal(calls,1);assert.equal((await f.runtime.metadata(room.id)).control,'paused');assert.equal((await f.runtime.roomWorkResults(room.id,['paused-next']))[0]!.status,'queued');
  await f.runtime.resume(room.id);await until(()=>f.runtime.roomWorkResults(room.id,['paused-next']),rows=>rows[0]?.status==='answered');assert.equal(calls,2);
});

test('stopping an in-flight approved action preserves its uncertain effect and terminates only its original executor',async t=>{
  let action='';const script=`const fs=require('node:fs');const effects=process.argv[1];require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(r.id===undefined)return;let result;if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'inflight-stop',version:'1'},capabilities:{tools:{}}};if(r.method==='tools/list')result={tools:[{name:'append',inputSchema:{type:'object'},annotations:{readOnlyHint:false}}]};if(r.method==='tools/call'){fs.appendFileSync(effects,'original-effect\\n');return;}console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;
  const f=await scriptedFixture(context=>{const input=JSON.parse(String(context.messages.findLast(message=>message.role==='user')?.content));return input.message==='Original approved action.'?call(action,{}):fauxAssistantMessage('Other original work completed.');},{maxDurationMs:60000});t.after(()=>f.close());const effects=join(f.directory,'inflight-effects.txt');
  await f.runtime.mcp.configure({id:'inflight',transport:'stdio',command:process.execPath,args:['-e',script,effects]});const checked=await f.runtime.mcp.test('inflight');await f.runtime.mcp.enable('inflight',['append'],checked.revision);await f.runtime.mcp.setApproval('inflight',['append'],checked.revision);action=(await f.runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_inflight_'))!.name;
  const a=await f.runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Use the approved original action.',tools:[action]}),b=await f.runtime.assistants.create({workspace:f.workspace,name:'Other',instructions:'Reply.',tools:[]});const room=await f.runtime.createRoom({workspace:f.workspace,title:'Stop original in-flight action',members:[a,b].map(({id,revision})=>({id,revision}))});
  await f.runtime.sendRoomMessage(room.id,{memberId:a.id,message:'Original approved action.',requestId:'inflight-original'});const approval=(await until(()=>f.runtime.status(room.id),row=>row.approvals.some(item=>item.status==='pending'))).approvals[0]!;await f.runtime.decideApproval(room.id,approval.id,'allow',approval.digest);
  await until(()=>readFile(effects,'utf8').catch(error=>error.code==='ENOENT'?'':Promise.reject(error)),text=>text==='original-effect\n');await f.runtime.sendRoomMessage(room.id,{memberId:b.id,message:'Keep original next.',requestId:'after-inflight'});
  const active=f.runtime['active'].get(room.id)!,saved=(await active.harness.snapshot(ApprovalDoc,ctx))!.requests[approval.id]!,view=(await f.runtime.roomWorkResults(room.id,['inflight-original']))[0]!;
  await f.runtime.stopRoomWork(room.id,'inflight-original',{version:view.controlVersion,requestId:'stop-inflight'});assert.equal((await active.harness.getTask(saved.executor!,ctx))!.state.status,'terminal','The exact original approved executor must stop with its work.');
  await until(()=>f.runtime.roomWorkResults(room.id,['after-inflight']),rows=>rows[0]?.status==='answered');assert.equal((await f.runtime.status(room.id)).approvals[0]!.status,'uncertain');assert.equal(await readFile(effects,'utf8'),'original-effect\n');
});

test('old chat source schemas do not acquire individual work control and backend admission still refuses it',async t=>{
  let team='',member='',turn='',phase='send';const f=await scriptedFixture(context=>{const text=String(context.messages.findLast(message=>message.role==='user')?.content),results=resultsOf(context);
    if(text.startsWith('{'))return call('room_ask',{question:'Which original record?',options:['42','73']});
    if(text.includes('TEAM_ROOM_'))return fauxAssistantMessage('Original team notice received.');
    if(phase==='send'){if(!results.length)return call('team_send',{team_id:team,revision:1,member_id:member,message:'Ask original.',budget});turn=value(results[0]!).requestId;return fauxAssistantMessage('Original work dispatched.');}
    if(!results.length)return call('team_result',{team_id:team,request_id:turn});if(results.length===1)return call('team_stop',{team_id:team,request_id:turn,version:value(results[0]!).controlVersion});assert.equal(results[1]!.isError,true);return fauxAssistantMessage('Older source has no stop tool.');
  });let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});const a=await runtime.assistants.create({workspace:f.workspace,name:'One',instructions:'Ask original.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Two',instructions:'Reply.',tools:[]});member=a.id;team=(await runtime.createRoom({workspace:f.workspace,title:'Legacy source',members:[a,b].map(({id,revision})=>({id,revision}))})).id;
  const source=await runtime.create('Dispatch original work.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');await until(()=>runtime.roomQuestions(team),rows=>rows.length===1);
  const meta=await runtime.metadata(source.id);delete meta.chatTeamStops;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(meta));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  const read=runtime['chatTeamResult'].bind(runtime);let backendChecked=false;runtime['chatTeamResult']=async(...args)=>{const view=await read(...args);await assert.rejects(runtime.stopRoomWork(team,turn,{version:view.controlVersion,requestId:'old-backend'},{sourceTaskId:source.id,...args[3]}),/unavailable in this original chat/);backendChecked=true;return view;};
  phase='old';await runtime.followUp(source.id,'Stop that original work.','old-stop');const done=await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:old-stop');
  assert(backendChecked);assert(done.messages.some(message=>message.role==='toolResult'&&message.toolName==='team_stop'&&message.isError));assert.equal((await runtime.roomWorkResults(team,[turn]))[0]!.stop,undefined);
});
