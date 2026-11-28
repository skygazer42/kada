import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall, type ToolResultMessage } from '@earendil-works/pi-ai';
import { readRoomTurn,roomMessageInput,sendRoomMessage as sendOriginalRoomMessage } from '../src/assistant-rooms.js';
import { LocalRuntime } from '../src/runtime.js';
import { serve } from '../src/server.js';
import { createClient } from '../src/client.js';
import { ComputerBridge } from '../src/computer.js';
import { readTeamWorkflows,saveTeamWorkflow } from '../src/team-workflows.js';
import { recoveryTestTimeoutMs, scriptedFixture, startRecoveryWorker, until } from './helpers.js';

const budget = { maxEstimatedCostUsd: 1, maxDurationMs: 30_000, maxTotalTokens: 10_000 };
const call = (name: string, args: Record<string, unknown>) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });

test('independent approval nodes wait without models, branch and revisit with fresh decisions, survive definition edits and retain per-action approvals', async t => {
  let team = '', lead = '', writer = '', action = '', mode = 'save', calls = 0, decisionArgs: Record<string, unknown> = {};
  const steps = (v: number) => [
    { type: 'approval', title: 'Start', prompt: 'Start the original review?', timeoutMinutes: 10, onApprove: 1, onReject: null },
    { memberId: lead, title: 'Prepare', instructions: 'V' + v + ' prepare the original input.', next: 2 },
    { type: 'approval', title: 'Publish?', prompt: 'Publish the actual prepared result?', timeoutMinutes: 10, onApprove: 3, onReject: 1 },
    { memberId: writer, title: 'Publish', instructions: 'V' + v + ' publish only the original result.', next: null },
  ];
  const f = await scriptedFixture(context => {
    const text = String(context.messages.findLast(message => message.role === 'user')?.content);
    const results = context.messages.slice(context.messages.findLastIndex(message => message.role === 'user'))
      .filter((message): message is ToolResultMessage => message.role === 'toolResult');
    if(text.includes('TEAM_ROOM_REPORT')) {
      if(!results.length)return call('team_workflow_decide',decisionArgs);
      assert.equal(results[0]!.isError,true,'An automatic report cannot make an owner workflow decision.');
      return fauxAssistantMessage('The human-reviewed workflow returned.');
    }
    for (const result of results) assert.equal(result.isError, false, JSON.stringify(result));
    if (text.startsWith('{')) {
      const input = JSON.parse(text); calls++;
      if(input.workflow.id==='single')return fauxAssistantMessage('The single member completed the original work.');
      assert(input.message.startsWith('V1')); assert(input.workflowDecision);
      if (input.workflow.step === 1) return fauxAssistantMessage('Prepared original ' + input.workflow.input);
      assert.equal(input.workflow.step, 3); assert.equal(input.previousResult, 'Prepared original record 42');
      assert.equal(input.workflowDecision.notes, 'Publish this original result.');
      return results.length ? fauxAssistantMessage('Published original record 42.') : call(action, { value: input.previousResult });
    }
    if (results.length) return fauxAssistantMessage('Accepted.');
    if (mode === 'save') return call('team_workflow_save', { team_id: team, room_revision: 1, id: 'human', revision: 0, title: 'Human review', steps: steps(1), maxVisits: 8 });
    if (mode === 'run') return call('team_workflow_run', { team_id: team, id: 'human', revision: 1, input: 'record 42', budget });
    if(mode==='single')return call('team_workflow_save',{team_id:team,room_revision:1,id:'single',revision:0,title:'Single member',steps:[{memberId:lead,title:'One step',instructions:'V1 perform the original single step.'}]});
    if(mode==='single-run')return call('team_workflow_run',{team_id:team,id:'single',revision:1,input:'One original step.',budget});
    return call('team_workflow_decide', decisionArgs);
  });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await f.close(); });
  const effects = join(f.directory, 'human-effects.log');
  const server = `const fs=require('node:fs');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(r.id===undefined)return;let result;if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'human-action',version:'1'},capabilities:{tools:{}}};if(r.method==='tools/list')result={tools:[{name:'append',inputSchema:{type:'object'},annotations:{readOnlyHint:false}}]};if(r.method==='tools/call'){fs.appendFileSync(process.argv[1],r.params.arguments.value+'\\n');result={content:[{type:'text',text:'Appended original result.'}]};}console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;
  await runtime.mcp.configure({ id: 'humanapp', transport: 'stdio', command: process.execPath, args: ['-e', server, effects] });
  const checked = await runtime.mcp.test('humanapp'); await runtime.mcp.enable('humanapp', ['append'], checked.revision); await runtime.mcp.setApproval('humanapp', ['append'], checked.revision);
  action = (await runtime.mcp.tools()).find(tool => tool.name.startsWith('mcp_humanapp_'))!.name;
  lead = (await runtime.assistants.create({ workspace: f.workspace, name: 'Preparer', instructions: 'Perform the original step.', tools: [] })).id;
  writer = (await runtime.assistants.create({ workspace: f.workspace, name: 'Publisher', instructions: 'Propose the original write.', tools: [action] })).id;
  team = (await runtime.createRoom({ workspace: f.workspace, title: 'Human team', members: [{ id: lead, revision: 1 }, { id: writer, revision: 1 }] })).id;
  const source = await runtime.create('Save the workflow with independent human decision nodes.', f.workspace, [], { chat: true });
  const saved = await until(() => runtime.status(source.id), row => ['answered', 'failed'].includes(row.status)); assert.equal(saved.status, 'answered');
  mode = 'run'; await runtime.followUp(source.id, 'Run the saved workflow with the supplied total budget.', 'run');
  const first = (await until(() => runtime.roomWorkflowApprovals(team), rows => rows.length === 1))[0]!;
  assert.equal(calls, 0); assert.equal((await runtime.status(team)).status, 'waiting_user');
  assert((await runtime.notifications()).some(item => item.taskId === team && item.event === 'waiting_user'));
  await assert.rejects(runtime.decideRoomWorkflow(team, first.turnId, first.id, 'approve', '0'.repeat(64)), /digest|match/i);
  await runtime.decideRoomWorkflow(team, first.turnId, first.id, 'approve', first.digest, 'Begin the original review.');
  const second = (await until(() => runtime.roomWorkflowApprovals(team), rows => rows.length === 1 && rows[0]!.id !== first.id))[0]!;
  assert.equal(calls, 1); assert.equal(second.previousResult, 'Prepared original record 42');
  await runtime.decideRoomWorkflow(team, second.turnId, second.id, 'reject', second.digest, 'Prepare once more.');
  const third = (await until(() => runtime.roomWorkflowApprovals(team), rows => rows.length === 1 && rows[0]!.id !== second.id))[0]!;
  assert.equal(calls, 2); assert.notEqual(third.digest, second.digest);
  await runtime.decideRoomWorkflow(team, second.turnId, second.id, 'reject', second.digest, 'Prepare once more.');
  assert.equal(calls, 2); await assert.rejects(runtime.decideRoomWorkflow(team, second.turnId, second.id, 'approve', second.digest), /different|match/i);
  await saveTeamWorkflow(runtime['active'].get(team)!.harness, { team_id: team, room_revision: 1, id: 'human', revision: 1, title: 'Human review V2', steps: steps(2), maxVisits: 8 }, 1, [{ id: lead }, { id: writer }], 'save-v2', ctx);
  await runtime.close(); runtime = new LocalRuntime(f.settings, { models: f.models }); await runtime.recover();
  assert.equal((await runtime.roomWorkflowApprovals(team))[0]!.digest, third.digest); assert.equal(calls, 2);
  mode = 'decide'; decisionArgs = { team_id: team, request_id: third.turnId, approval_id: third.id, decision: 'approve', digest: third.digest, notes: 'Publish this original result.' };
  await runtime.followUp(source.id, 'Approve this pending workflow decision and publish its original result.', 'approve-workflow');
  const pending = (await until(() => runtime.status(team), row => row.approvals.some(item => item.status === 'pending'))).approvals.find(item => item.status === 'pending')!;
  await assert.rejects(readFile(effects), { code: 'ENOENT' });
  await runtime.decideApproval(team, pending.id, 'allow', pending.digest);
  await until(() => runtime.status(source.id), row => row.threadReports.length === 1);
  assert.equal(await readFile(effects, 'utf8'), 'Prepared original record 42\n');
  const run = await readRoomTurn(runtime['active'].get(team)!.harness, first.turnId, ctx);
  assert.equal(run?.status, 'answered'); assert.equal(run?.workflow?.revision, 1);
  assert.deepEqual(run?.workflow?.results.map(item => item.step), [0, 1, 2, 1, 2, 3]);
  mode='single';await runtime.followUp(source.id,'Save the requested one-member workflow.','single');
  const single=await until(()=>runtime.status(source.id),row=>['answered','failed'].includes(row.status)&&row.submission?.requestId==='user:single');assert.equal(single.status,'answered');
  assert.equal((await readTeamWorkflows(runtime['active'].get(team)!.harness,'single',ctx)).workflow!.steps.length,1);
  mode='single-run';await runtime.followUp(source.id,'Run the requested single-member workflow.','single-run');
  await until(()=>runtime.status(source.id),row=>row.threadReports.length===2);
});

test('pure human workflows distinguish approval, rejection and expiry without invoking a member', async t => {
  let team = '', workflowId = 'only', revision = 1;
  const f = await scriptedFixture(context => {
    const text = String(context.messages.findLast(message => message.role === 'user')?.content);
    assert(!text.startsWith('{'), 'No member is invoked for a pure approval workflow.');
    if (text.includes('TEAM_ROOM_REPORT') || context.messages.slice(context.messages.findLastIndex(message => message.role === 'user')).some(message => message.role === 'toolResult')) return fauxAssistantMessage('Received.');
    return call('team_workflow_run', { team_id: team, id: workflowId, revision, input: 'Original human decision.', budget: { ...budget, ...(workflowId === 'expire' ? { maxDurationMs: 250 } : {}) } });
  });
  t.after(() => f.close());
  const members = [];
  for (const name of ['One', 'Two']) members.push(await f.runtime.assistants.create({ workspace: f.workspace, name, instructions: 'Read.', tools: [] }));
  team = (await f.runtime.createRoom({ workspace: f.workspace, title: 'Human only', members: members.map(({ id, revision }) => ({ id, revision })) })).id;
  for (const id of ['only', 'expire', 'chain']) await saveTeamWorkflow(f.runtime['active'].get(team)!.harness, { team_id: team, room_revision: 1, id, revision: 0, title: 'Human only', maxVisits: id==='chain'?2:1,
    steps: [{ type: 'approval', title: 'Decide', prompt: 'Continue this original workflow?', timeoutMinutes: 1, onApprove: id==='chain'?1:null, onReject: null },
      ...(id==='chain'?[{type:'approval' as const,title:'Decide again',prompt:'Return to the first decision?',timeoutMinutes:1,onApprove:0,onReject:null}]:[])] }, 1, members, 'save-' + id, ctx);
  const source = await f.runtime.create('Run the human-only workflow.', f.workspace, [], { chat: true });
  let pending = (await until(() => f.runtime.roomWorkflowApprovals(team), rows => rows.length === 1))[0]!;
  await f.runtime.decideRoomWorkflow(team, pending.turnId, pending.id, 'reject', pending.digest);
  await until(() => f.runtime.status(source.id), row => row.threadReports.length === 1);
  assert.equal((await readRoomTurn(f.runtime['active'].get(team)!.harness, pending.turnId, ctx))?.status, 'interrupted');
  await f.runtime.followUp(source.id, 'Run again and wait for my decision.', 'again');
  pending = (await until(() => f.runtime.roomWorkflowApprovals(team), rows => rows.length === 1))[0]!;
  await f.runtime.decideRoomWorkflow(team, pending.turnId, pending.id, 'approve', pending.digest);
  await until(() => f.runtime.status(source.id), row => row.threadReports.length === 2);
  assert.equal((await readRoomTurn(f.runtime['active'].get(team)!.harness, pending.turnId, ctx))?.status, 'answered');
  workflowId='chain';await f.runtime.followUp(source.id,'Run the two-visit pure human chain.','chain');
  for(let visit=1;visit<=2;visit++) {
    pending=(await until(()=>f.runtime.roomWorkflowApprovals(team),rows=>rows.length===1&&rows[0]!.visit===visit))[0]!;
    await f.runtime.decideRoomWorkflow(team,pending.turnId,pending.id,'approve',pending.digest);
  }
  await until(()=>f.runtime.status(source.id),row=>row.threadReports.length===3);
  const limited=await readRoomTurn(f.runtime['active'].get(team)!.harness,pending.turnId,ctx);
  assert.equal(limited?.status,'unanswered');assert.equal(limited?.workflow?.limitReached,true);
  workflowId = 'expire'; await f.runtime.followUp(source.id, 'Run within the explicitly short total duration.', 'expire');
  const ended = await until(() => f.runtime.status(source.id), row => row.threadReports.length === 4);
  assert.notEqual(ended.threadReports[0]!.status, 'answered'); assert.equal((await f.runtime.roomWorkflowApprovals(team)).length, 0);
});

test('owner HTTP decisions preserve the queue and routine overlap, reject late answers after member removal and keep legacy authority',async t=>{
  let tool='',args:Record<string,unknown>={},models=0,legacy=false,failMember=false,failedCalls=0;
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(text.startsWith('{')){if(failMember){failedCalls++;throw new Error('Synthetic member failure after an owner workflow decision.');}models++;return fauxAssistantMessage('Unexpected queued member.');}
    if(legacy)assert(!context.tools?.some(item=>item.name==='team_workflow_decide'));
    const results=context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    if(results.length){assert.equal(results[0]!.isError,true);if(results[0]!.toolName==='team_workflow_run')assert.match(JSON.stringify(results[0]),/Workflow approvals are unavailable/);return fauxAssistantMessage('Historical scope preserved.');}
    return tool?call(tool,args):fauxAssistantMessage('Owner ready.');
  });
  const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));
  const port=(socket.address() as {port:number}).port;await new Promise<void>(resolve=>socket.close(()=>resolve()));
  const settings={...f.settings,port},server=await serve(settings,{models:f.models}),client=createClient(settings),runtime=server.runtime;
  let recovered:LocalRuntime|undefined;
  t.after(async()=>{await recovered?.close();await server.close();await f.close();});
  const members=[];for(const name of ['First','Future','Other'])members.push(await runtime.assistants.create({workspace:f.workspace,name,instructions:'Read.',tools:[]}));
  const room=await runtime.createRoom({workspace:f.workspace,title:'Waiting original room',members:members.map(({id,revision})=>({id,revision}))});
  const definition={team_id:room.id,room_revision:1,id:'queued',revision:0,title:'Owner decision',maxVisits:3,steps:[
    {type:'approval' as const,title:'Original gate',prompt:'Execute the original future member?',timeoutMinutes:10,onApprove:1,onReject:null},
    {memberId:members[1]!.id,title:'Future',instructions:'Read only after the owner approves.',next:null}]};
  await saveTeamWorkflow(runtime['active'].get(room.id)!.harness,definition,1,members,'save-queued',ctx);
  const source=await runtime.create('Manage the requested automation.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  const input={action:'room' as const,objective:'Original gated automation.',workspace:f.workspace,originChat:source.id,room:{id:room.id,revision:1,memberId:members[0]!.id},
    workflow:{id:'queued',revision:1},schedule:{kind:'event' as const},event:{source:'synthetic',type:'review',equals:{ready:true}},overlapPolicy:'skip' as const,budget};
  const rule=await runtime.routines.create(input);let manual=await runtime.routines.runNow(rule.id,'waiting-owner');
  let pending=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
  let path=`/v1/assistant-rooms/${room.id}/turns/${pending.turnId}/workflow-approvals/${pending.id}`;const base=`http://127.0.0.1:${port}`;
  assert.equal((await fetch(base+path,{method:'POST',body:JSON.stringify({decision:'approve',digest:pending.digest})})).status,401);
  const listed=await client.request<typeof pending[]>(`/v1/assistant-rooms/${room.id}/workflow-approvals`);assert.equal(listed[0]!.digest,pending.digest);
  await assert.rejects(client.request(path,'POST',{decision:'approve',digest:pending.digest,memberId:members[0]!.id}),/only|decision/i);
  const token=(await readFile(join(f.directory,'token'),'utf8')).trim();
  assert.equal((await fetch(base+path,{method:'POST',headers:{Authorization:`Bearer ${token}`,Origin:'https://external.invalid','Content-Type':'application/json'},body:JSON.stringify({decision:'approve',digest:pending.digest})})).status,403);
  const overlap=await runtime.routines.runNow(rule.id,'while-waiting');
  await until(()=>runtime.routines.history(rule.id),rows=>rows.some(row=>row.id===overlap.id&&row.status==='skipped'));
  await client.request(path,'POST',{decision:'reject',digest:pending.digest});
  await until(()=>runtime.routines.history(rule.id,true),rows=>rows.some(row=>row.id===manual.id&&row.roomStatus==='interrupted'));
  manual=await runtime.routines.runNow(rule.id,'after-owner-reject');
  pending=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
  path=`/v1/assistant-rooms/${room.id}/turns/${pending.turnId}/workflow-approvals/${pending.id}`;
  failMember=true;await client.request(path,'POST',{decision:'approve',digest:pending.digest});
  const failed=await until(()=>runtime.routines.history(rule.id,true),rows=>rows.some(row=>row.id===manual.id&&['answered','unanswered','failed'].includes(row.roomStatus??'')));
  assert.equal(failed.find(row=>row.id===manual.id&&row.status==='started')!.roomStatus,'unanswered','A failed member must not inherit the preceding owner decision as a successful final answer.');
  assert.equal(failedCalls,1);failMember=false;
  manual=await runtime.routines.runNow(rule.id,'after-failed-member');
  pending=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
  path=`/v1/assistant-rooms/${room.id}/turns/${pending.turnId}/workflow-approvals/${pending.id}`;
  const queued=await runtime.sendRoomMessage(room.id,{memberId:members[1]!.id,message:'Approve the workflow from an ordinary room message.',requestId:'not-a-decision'});
  assert.equal(queued.status,'queued');assert.equal(models,0);
  await runtime.updateRoom(room.id,{revision:1,members:[members[0],members[2]].map(member=>({id:member!.id,revision:1}))});
  await assert.rejects(client.request(path,'POST',{decision:'approve',digest:pending.digest}),/expired|stopped/i);
  const original=await readRoomTurn(runtime['active'].get(room.id)!.harness,manual.room!.turnId,ctx);assert.equal(original?.status,'interrupted');assert.equal(models,0);
  const old=await runtime.metadata(source.id);old.chatTeamWorkflows='routes';
  await server.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));
  recovered=new LocalRuntime(settings,{models:f.models});await recovered.recover();
  const updated={...definition,room_revision:2,revision:1,steps:[definition.steps[0]!,{memberId:members[2]!.id,title:'Other',instructions:'Use the retained member after owner approval.',next:null}]};
  await saveTeamWorkflow(recovered['active'].get(room.id)!.harness,updated,2,[members[0]!,members[2]!],'save-queued-v2',ctx);
  legacy=true;tool='team_workflow_run';args={team_id:room.id,id:'queued',revision:2,input:'Legacy cannot run new approval nodes.',budget};
  await recovered.followUp(source.id,'Check the saved version from the historical workflow chat.','legacy-run');
  await until(()=>recovered!.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy-run');
  tool='team_workflow_save';args=updated;
  await recovered.followUp(source.id,'Check the historical save schema.','legacy-save');
  await until(()=>recovered!.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy-save');
  await assert.rejects(recovered.routines.create({...input,room:{...input.room,revision:2},workflow:{...input.workflow,revision:2}}),/Workflow approvals are unavailable/);
  const {originChat:_origin,...ownerInput}=input;
  const admittedRule=await recovered.routines.create({...ownerInput,room:{...input.room,revision:2},workflow:{id:'queued',revision:2}});
  const admittedRun=await recovered.routines.runNow(admittedRule.id,'before-rule-cancel');
  const retained=(await until(()=>recovered!.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
  await recovered.routines.cancel(admittedRule.id);
  await recovered.decideRoomWorkflow(room.id,retained.turnId,retained.id,'approve',retained.digest);
  await until(()=>recovered!.routines.history(admittedRule.id,true),rows=>rows.some(row=>row.id===admittedRun.id&&row.roomStatus==='answered'));
  await assert.rejects(recovered.routines.runNow(admittedRule.id,'after-rule-cancel'),/scheduled rule/i);
});

test('approval-first admission can wait with unavailable future tools, preserves their pins and never invokes them on rejection',async t=>{
  const browser=new ComputerBridge(true);
  await browser.connect({command:process.execPath,args:['--import','tsx',fileURLToPath(new URL('./fixtures/computer-server.ts',import.meta.url)),'--browser','--named'],
    env:{AGENT_BROWSER_SESSION:'workflow-offline'},tools:['agent_browser_snapshot'],observationTools:['agent_browser_snapshot']});
  const options={browserProfiles:new Map([['offline',browser]])};
  const f=await scriptedFixture(()=>assert.fail('An owner decision must not invoke an unused or unavailable member.'),{},()=>[],options);
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();await browser.close();});
  const first=await runtime.assistants.create({workspace:f.workspace,name:'First',instructions:'Read.',tools:['computer_begin','computer_0_agent_browser_snapshot'],browserProfile:'offline'});
  const future=await runtime.assistants.create({workspace:f.workspace,name:'Future',instructions:'Read.',tools:[]});
  const room=await runtime.createRoom({workspace:f.workspace,title:'Approval before tools',members:[first,future].map(({id,revision})=>({id,revision}))});
  await browser.close();await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models,...options});await runtime.recover();
  const active=runtime['active'].get(room.id)!,meta=await runtime.metadata(room.id);
  const members=meta.room!.map((pin,index)=>index===0?pin:{...pin,apps:{workspace:f.workspace,project:f.workspace,mcp:[]}});
  const definition=await saveTeamWorkflow(active.harness,{team_id:room.id,room_revision:1,id:'before-tools',revision:0,title:'Before tools',maxVisits:2,steps:[
    {type:'approval',title:'Connect later?',prompt:'Continue with the original tool member?',timeoutMinutes:1,onApprove:1,onReject:null},
    {memberId:future.id,title:'Future tools',instructions:'Use only the original permitted tools.',next:null}]},1,members,'save-before-tools',ctx);
  const send=(requestId:string)=>sendOriginalRoomMessage(active.root,{id:room.id,workspace:active.workspace,...runtime['roomExecution']({...meta,room:members}),members,browserFor:()=>undefined,appsFor:()=>undefined},
    roomMessageInput({memberId:first.id,message:'Original approval before connecting tools.',requestId,roomRevision:1}),undefined,ctx,true,{workflow:definition,budget,requireAdmission:async()=>{}});
  await send('reject-unavailable');active.enabled=true;active.harness.resume();
  let pending=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
  await runtime.decideRoomWorkflow(room.id,pending.turnId,pending.id,'reject',pending.digest);
  await until(()=>readRoomTurn(active.harness,pending.turnId,ctx),row=>row?.status==='interrupted');
  await send('approve-unavailable');active.enabled=true;active.harness.resume();
  pending=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
  await runtime.decideRoomWorkflow(room.id,pending.turnId,pending.id,'approve',pending.digest);
  const stopped=await until(()=>readRoomTurn(active.harness,pending.turnId,ctx),row=>row?.status==='failed'||row?.status==='answered');
  assert.equal(stopped?.status,'failed','Approval cannot replace the missing original application binding.');
  const rule=await runtime.routines.create({action:'room',objective:'Wait for the owner before connecting the original browser.',workspace:f.workspace,
    room:{id:room.id,revision:1,memberId:first.id},workflow:{id:definition.id,revision:definition.revision},budget,
    schedule:{kind:'event'},event:{source:'synthetic',type:'review',equals:{ready:true}}});
  await runtime.routines.runNow(rule.id,'offline-original-browser');
  pending=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
  await runtime.decideRoomWorkflow(room.id,pending.turnId,pending.id,'reject',pending.digest);
  await until(()=>runtime.routines.history(rule.id,true),rows=>rows.some(row=>row.roomStatus==='interrupted'));
});

test('SIGKILL during an approval wait preserves the same decision and does not repeat the preceding effect', { timeout: recoveryTestTimeoutMs }, async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'kada-workflow-approval-')));
  const fixture = new URL('./fixtures/room-routine-worker.ts', import.meta.url);
  let worker = startRecoveryWorker(fixture, 'create', directory, 'workflow-approval');
  try {
    const original = await worker.ready(); assert.equal(await worker.stop(), 'SIGKILL');
    worker = startRecoveryWorker(fixture, 'recover', directory, 'workflow-approval');
    const recovered = await worker.complete();
    assert.equal(recovered.room, original.room); assert.equal(recovered.turn, original.turn); assert.equal(recovered.digest, original.digest);
    assert.equal(recovered.requests, 1); assert.equal(recovered.replies, 2); assert.equal(recovered.workflowRevision, 1);
    assert.equal(recovered.effects, 'original-room-effect\noriginal-workflow-effect\n');
  } finally { await worker.stop(); await rm(directory, { recursive: true, force: true, maxRetries: 5 }); }
});
