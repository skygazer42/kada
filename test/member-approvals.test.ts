import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fauxAssistantMessage, fauxToolCall, type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { recoveryTestTimeoutMs, scriptedFixture, startRecoveryWorker, until } from './helpers.js';

const call = (name: string, args: Record<string, unknown>) => fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const server = `const fs=require('node:fs'); const effects=process.argv[1];
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(r.id===undefined)return;let result;
if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'member-action-fixture',version:'1'},capabilities:{tools:{}}};
if(r.method==='tools/list')result={tools:[{name:'append',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']},annotations:{readOnlyHint:false}}]};
if(r.method==='tools/call'){fs.appendFileSync(effects,r.params.arguments.text+'\\n');result={content:[{type:'text',text:'Original member action completed.'}]};}
console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;

for(const decision of ['allow','deny'] as const) test(`an original room member waits for one ${decision} decision and continues its original tool after restart`, async t=>{
  let action='';
  const f=await scriptedFixture(context=>{
    const last=context.messages.findLastIndex(message=>message.role==='user');
    const result=context.messages.slice(last).find((message):message is ToolResultMessage=>message.role==='toolResult');
    if(!result)return call(action,{text:'original-member-value'});
    assert.equal(result.isError,decision==='deny',JSON.stringify(result));
    return fauxAssistantMessage(decision==='allow'?'The member confirmed the original write.':'The member confirmed no write was made.');
  });
  let runtime=f.runtime;
  t.after(async()=>{await runtime.close();await f.close();});
  const effects=join(f.directory,'effects.log');
  await runtime.mcp.configure({id:'memberaction',transport:'stdio',command:process.execPath,args:['-e',server,effects]});
  const checked=await runtime.mcp.test('memberaction');await runtime.mcp.enable('memberaction',['append'],checked.revision);
  await runtime.mcp.setApproval('memberaction',['append'],checked.revision);
  action=(await runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_memberaction_'))!.name;
  const one=await runtime.assistants.create({workspace:f.workspace,name:'Action member',instructions:'Perform only the requested original action after approval.',tools:[action]});
  const two=await runtime.assistants.create({workspace:f.workspace,name:'Other member',instructions:'Use only public results.',tools:[]});
  const room=await runtime.createRoom({workspace:f.workspace,title:'Action team',members:[{id:one.id,revision:1},{id:two.id,revision:1}]});
  await runtime.sendRoomMessage(room.id,{memberId:one.id,message:'Perform the explicitly requested append once.',requestId:'original'});
  const waiting=await until(()=>runtime.status(room.id),row=>row.approvals.some(approval=>approval.status==='pending'));
  const approval=waiting.approvals[0]!;
  assert.equal(approval.member?.name,'Action member');assert.deepEqual(approval.arguments,{text:'original-member-value'});
  assert((await runtime.notifications()).some(item=>item.taskId===room.id&&item.event==='waiting_user'&&item.detail.includes('Action member')),'The owner must be able to discover the pending member action.');
  await assert.rejects(readFile(effects),{code:'ENOENT'});
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await assert.rejects(runtime.decideApproval(room.id,approval.id,decision,'0'.repeat(64)),{status:409});
  await runtime.decideApproval(room.id,approval.id,decision,approval.digest);
  await runtime.decideApproval(room.id,approval.id,decision,approval.digest);
  const done=await until(()=>runtime.roomDetails(room.id),row=>row.messages.some(message=>message.role==='assistant'));
  assert.equal(done.messages.filter(message=>message.role==='user').length,1);
  assert.match(done.messages.find(message=>message.role==='assistant')!.text,/member confirmed/);
  if(decision==='allow')assert.equal(await readFile(effects,'utf8'),'original-member-value\n');
  else await assert.rejects(readFile(effects),{code:'ENOENT'});
});

test('a member approval refuses a revoked project action and cancellation never admits a pending write',async t=>{
  let action='';
  const f=await scriptedFixture(context=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).some(message=>message.role==='toolResult')?fauxAssistantMessage('The old action stopped.'):
    call(action,{text:'must-not-be-written'}));
  t.after(()=>f.close());
  const effects=join(f.directory,'revoked.log');
  await f.runtime.mcp.configure({id:'revoked',transport:'stdio',command:process.execPath,args:['-e',server,effects]});
  const checked=await f.runtime.mcp.test('revoked');await f.runtime.mcp.enable('revoked',['append'],checked.revision);await f.runtime.mcp.setApproval('revoked',['append'],checked.revision);
  action=(await f.runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_revoked_'))!.name;
  const one=await f.runtime.assistants.create({workspace:f.workspace,name:'Original writer',instructions:'Write only after approval.',tools:[action]});
  const two=await f.runtime.assistants.create({workspace:f.workspace,name:'Colleague',instructions:'Read public results.',tools:[]});
  const room=await f.runtime.createRoom({workspace:f.workspace,title:'Revoked group',members:[{id:one.id,revision:1},{id:two.id,revision:1}]});
  await f.runtime.sendRoomMessage(room.id,{memberId:one.id,message:'Do the original action.',requestId:'revoked'});
  const pending=await until(()=>f.runtime.status(room.id),row=>row.approvals.some(item=>item.status==='pending'));
  const original=pending.approvals[0]!;
  await f.runtime.mcp.setProjectTools(f.workspace,[]);
  await assert.rejects(f.runtime.decideApproval(room.id,original.id,'allow',original.digest),{status:409});
  await until(()=>f.runtime.roomDetails(room.id),row=>row.messages.some(message=>message.role==='assistant'));
  assert.equal((await f.runtime.status(room.id)).approvals[0]!.status,'stale');
  await f.runtime.mcp.setProjectTools(f.workspace,[{id:'revoked',tool:'append'}]);
  await f.runtime.sendRoomMessage(room.id,{memberId:one.id,message:'Do the second explicitly requested action.',requestId:'cancelled'});
  const second=await until(()=>f.runtime.status(room.id),row=>row.approvals.some(item=>item.status==='pending'));
  const cancelled=second.approvals.find(item=>item.status==='pending')!;
  await f.runtime.cancel(room.id);
  await assert.rejects(f.runtime.decideApproval(room.id,cancelled.id,'allow',cancelled.digest),{status:409});
  await assert.rejects(readFile(effects),{code:'ENOENT'});
});

test('a fixed cross-project peer performs only its original approved action and returns the result',async t=>{
  let action='',selected={id:'',revision:1};
  const f=await scriptedFixture(context=>{
    const last=context.messages.findLastIndex(message=>message.role==='user'),input=String(context.messages[last]?.content);
    const results=context.messages.slice(last).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    if(JSON.stringify(context.messages.filter(message=>message.role==='system')).includes('APPROVED_PEER_42')) {
      if(!results.length)return call(action,{text:'approved-peer-value'});
      assert.equal(results[0]!.isError,false);return fauxAssistantMessage('The original peer action completed.');
    }
    if(input.startsWith('ASSISTANT_REPORT ')) {
      if(!results.length)return call('assistant_result',{id:JSON.parse(input.slice('ASSISTANT_REPORT '.length)).id});
      assert.match(JSON.stringify(results),/peer action completed/);return call('task_submit',{summary:'The approved peer action returned.',artifacts:[]});
    }
    return !results.length?call('assistant_assign',{assistant:selected,instructions:'Perform only the requested append after approval.'}):fauxAssistantMessage('Waiting for the original peer action.');
  });
  t.after(()=>f.close());
  const other=join(f.directory,'peer'),effects=join(f.directory,'peer-effects.log');await mkdir(other);
  await f.runtime.mcp.configure({id:'peeraction',transport:'stdio',command:process.execPath,args:['-e',server,effects]});
  const checked=await f.runtime.mcp.test('peeraction');await f.runtime.mcp.enable('peeraction',['append'],checked.revision);await f.runtime.mcp.setApproval('peeraction',['append'],checked.revision);
  await f.runtime.mcp.setProjectTools(f.workspace,[]);await f.runtime.mcp.setProjectTools(other,[{id:'peeraction',tool:'append'}]);
  action=(await f.runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_peeraction_'))!.name;
  const role=await f.runtime.assistants.create({workspace:other,name:'Approved peer',instructions:'APPROVED_PEER_42',tools:[action]});selected={id:role.id,revision:1};
  const task=await f.runtime.create('Ask the selected peer to append the requested value after approval.',f.workspace,[],{collaborators:[{...selected,workspace:other}]});
  const pending=await until(()=>f.runtime.status(task.id),row=>row.approvals.some(item=>item.status==='pending'));
  const approval=pending.approvals[0]!;assert.equal(approval.member?.kind,'peer');
  await f.runtime.decideApproval(task.id,approval.id,'allow',approval.digest);
  await until(()=>f.runtime.status(task.id),row=>row.status==='completed');
  assert.equal(await readFile(effects,'utf8'),'approved-peer-value\n');
});

test('Gmail and Calendar member writes keep their exact authorized account and continue the original room round',async t=>{
  const toolServer=`const fs=require('node:fs');const log=process.argv[1];
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(r.id===undefined)return;let result;
if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'workspace-action-fixture',version:'1'},capabilities:{tools:{}}};
if(r.method==='tools/list')result={tools:['search_gmail_messages','get_gmail_message_content','list-events','draft_gmail_message','create-event'].map(name=>({name,inputSchema:{type:'object'},annotations:{readOnlyHint:!['draft_gmail_message','create-event'].includes(name)}}))};
if(r.method==='tools/call'){fs.appendFileSync(log,JSON.stringify(r.params)+'\\n');result={content:[{type:'text',text:'Original project application action completed.'}]};}
console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;
  let rebind=false;
  const f=await scriptedFixture(context=>{
    const last=context.messages.findLastIndex(message=>message.role==='user');
    const results=context.messages.slice(last).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    const calendar=()=>call('project_calendar_create',{summary:'Synthetic review',start:'2026-12-01T12:00:00Z',end:'2026-12-01T13:00:00Z'});
    if(rebind) {
      if(!results.length)return calendar();
      assert.equal(results[0]!.isError,true);return fauxAssistantMessage('The original calendar action stopped after rebind.');
    }
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(!results.length)return call('project_gmail_draft',{to:['receiver@example.invalid'],subject:'Synthetic member draft',body:'Original requested content.'});
    if(results.length===1)return calendar();
    return fauxAssistantMessage('The original draft and calendar action completed.');
  });
  t.after(()=>f.close());
  const effects=join(f.directory,'workspace-effects.jsonl');
  await f.runtime.mcp.configure({id:'workspaceapps',transport:'stdio',command:process.execPath,args:['-e',toolServer,effects]});
  const checked=await f.runtime.mcp.test('workspaceapps');
  await f.runtime.mcp.enable('workspaceapps',['search_gmail_messages','get_gmail_message_content','list-events','draft_gmail_message','create-event'],checked.revision);
  await f.runtime.mcp.setApproval('workspaceapps',['draft_gmail_message','create-event'],checked.revision);
  await f.runtime.gmail.setSource(f.workspace,{id:'workspaceapps',revision:checked.revision,email:'original@example.invalid',allowAssistant:true});
  const source={id:'workspaceapps',revision:checked.revision,account:'work',calendarId:'original',timeZone:'UTC',allowAssistant:true};
  await f.runtime.calendars.setSource(f.workspace,source);
  const one=await f.runtime.assistants.create({workspace:f.workspace,name:'Application writer',instructions:'Only draft and create the exact requested project event after each approval.',tools:['project_gmail_draft','project_calendar_create']});
  const two=await f.runtime.assistants.create({workspace:f.workspace,name:'Public reader',instructions:'Read only public results.',tools:[]});
  const room=await f.runtime.createRoom({workspace:f.workspace,title:'Application actions',members:[{id:one.id,revision:1},{id:two.id,revision:1}]});
  await f.runtime.sendRoomMessage(room.id,{memberId:one.id,message:'Draft this message and add this synthetic review after separate approvals.',requestId:'original-apps'});
  const first=(await until(()=>f.runtime.status(room.id),row=>row.approvals.some(item=>item.status==='pending'))).approvals.find(item=>item.status==='pending')!;
  assert.equal(first.tool,'draft_gmail_message');assert.equal((first.arguments as Record<string,unknown>).user_google_email,'original@example.invalid');
  await f.runtime.decideApproval(room.id,first.id,'allow',first.digest);
  const second=(await until(()=>f.runtime.status(room.id),row=>row.approvals.some(item=>item.status==='pending'&&item.id!==first.id))).approvals.find(item=>item.status==='pending')!;
  assert.equal(second.tool,'create-event');assert.equal((second.arguments as Record<string,unknown>).calendarId,'original');
  await f.runtime.decideApproval(room.id,second.id,'allow',second.digest);
  await until(()=>f.runtime.roomDetails(room.id),row=>row.messages.some(message=>message.role==='assistant'));
  const calls=(await readFile(effects,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(calls.map(row=>row.name),['draft_gmail_message','create-event']);
  assert.equal(calls[0].arguments.from_email,'original@example.invalid');assert.equal(calls[1].arguments.account,'work');
  rebind=true;
  await f.runtime.sendRoomMessage(room.id,{memberId:one.id,message:'Create the next requested review after approval.',requestId:'before-rebind'});
  const third=(await until(()=>f.runtime.status(room.id),row=>row.approvals.some(item=>item.status==='pending'))).approvals.find(item=>item.status==='pending')!;
  await f.runtime.calendars.setSource(f.workspace,{...source,calendarId:'different'});
  await assert.rejects(f.runtime.decideApproval(room.id,third.id,'allow',third.digest),{status:409});
  await until(()=>f.runtime.roomDetails(room.id),row=>row.messages.some(message=>message.requestId==='before-rebind'&&message.role==='assistant'));
  assert.equal((await readFile(effects,'utf8')).trim().split('\n').length,2,'The old approval cannot retarget the new calendar.');
});

test('SIGKILL after an approved member effect preserves uncertain without repeating the write or room request',{timeout:recoveryTestTimeoutMs},async()=>{
  const directory=await realpath(await mkdtemp(join(tmpdir(),'kada-member-approval-')));
  const fixture=new URL('./fixtures/approval-worker.ts',import.meta.url);
  let worker=startRecoveryWorker(fixture,'create',directory,'member-dispatched');
  try {
    const original=await worker.ready();assert.equal(await worker.stop(),'SIGKILL');
    worker=startRecoveryWorker(fixture,'recover',directory,'member-dispatched');
    const result=await worker.complete();
    assert.equal(result.taskId,original.taskId);assert.equal(result.approvalId,original.approvalId);
    assert.equal(result.status,'uncertain');assert.equal(result.effects,'crash-once\n');assert.equal(result.requests,1);assert.equal(result.reports,0);
  } finally {await worker.stop();await rm(directory,{recursive:true,force:true,maxRetries:5});}
});
