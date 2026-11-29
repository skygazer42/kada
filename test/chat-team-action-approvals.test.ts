import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:net';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { serve } from '../src/server.js';
import { createClient } from '../src/client.js';
import { ChatSession,type ChatEvent } from '../src/chat.js';
import { LocalRuntime } from '../src/runtime.js';
import { scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:20000};
const toolServer=`const fs=require('node:fs'),file=process.argv[1];require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
const r=JSON.parse(line);if(r.id===undefined)return;let result;
if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'source-action',version:'1'},capabilities:{tools:{}}};
if(r.method==='tools/list')result={tools:[{name:'append',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']},annotations:{readOnlyHint:false}}]};
if(r.method==='tools/call'){fs.appendFileSync(file,r.params.arguments.text+'\\n');result={content:[{type:'text',text:'Original approved append completed.'}]};}
console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;

for(const decision of ['allow','deny'] as const)test(`source chat reviews original member parameters and ${decision==='allow'?'allows':'denies'} once through real HTTP without switching conversations`,async t=>{
  let team='',member='',action='',notices=0,reports=0;
  const f=await scriptedFixture(context=>{
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(text.startsWith('{')){
      if(!results.length)return call(action,{text:'first'});
      if(decision==='deny'){assert.equal(results[0]!.isError,true);return fauxAssistantMessage('The original owner denied this action.');}
      for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
      if(results.length===1)return call(action,{text:'second'});
      return results.length===2?call('write',{path:'source-approved-result.txt',content:'Two original actions individually approved.'}):fauxAssistantMessage('Original individually approved work delivered.');
    }
    if(text.includes('TEAM_ROOM_ACTION')){
      const notice=JSON.parse(text.split('TEAM_ROOM_ACTION ')[1]!);assert(!('arguments' in notice.approval));assert(!('member' in notice.approval));assert.equal(notice.approval.connection,'sourceaction');
      if(!results.length)return call('team_send',{team_id:team,revision:1,member_id:member,message:'This automated notice must not dispatch.',budget});
      assert.equal(results[0]!.isError,true);assert.match(JSON.stringify(results[0]),/only authorizes a text reply/);notices++;return fauxAssistantMessage('The original member needs a decision. Use /approvals to review exact parameters.');
    }
    if(text.includes('TEAM_ROOM_REPORT')){reports++;return fauxAssistantMessage('The original member returned its actual outcome.');}
    if(!text.startsWith('Dispatch '))return fauxAssistantMessage('Inspection only.');
    return results.length?fauxAssistantMessage('Original team accepted.'):call('team_send',{team_id:team,revision:1,member_id:member,message:'Append first and second after separate approvals and write the original result.',budget});
  },{maxDurationMs:120000});await f.runtime.close();
  const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));const port=(socket.address() as {port:number}).port;await new Promise<void>(resolve=>socket.close(()=>resolve()));
  const settings={...f.settings,port};let daemon=await serve(settings,{models:f.models}),runtime=daemon.runtime;t.after(async()=>{await daemon.close();await f.close();});
  const effects=join(f.directory,'source-effects.log');await runtime.mcp.configure({id:'sourceaction',transport:'stdio',command:process.execPath,args:['-e',toolServer,effects]});
  const checked=await runtime.mcp.test('sourceaction');await runtime.mcp.enable('sourceaction',['append'],checked.revision);await runtime.mcp.setApproval('sourceaction',['append'],checked.revision);action=(await runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_sourceaction_'))!.name;
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Original writer',instructions:'Write only the requested values after each approval.',tools:[action,'write']}),b=await runtime.assistants.create({workspace:f.workspace,name:'Reader',instructions:'Read public results.',tools:[]});member=a.id;
  team=(await runtime.createRoom({workspace:f.workspace,title:'Source action team',members:[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}))})).id;
  runtime['queueRoomReports']=async()=>{};const source=await runtime.create('Dispatch the original approved team work.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  const first=(await until(()=>runtime.status(team),row=>row.approvals.some(item=>item.status==='pending'))).approvals.find(item=>item.status==='pending')!;await assert.rejects(readFile(effects),{code:'ENOENT'});
  const client=createClient(settings),path='/v1/tasks/'+source.id+'/approvals';assert.deepEqual(await client.request(path),[]);
  await daemon.close();daemon=await serve(settings,{models:f.models});runtime=daemon.runtime;
  await until(()=>runtime.status(source.id),row=>row.status==='answered'&&notices===1&&row.threadReports.some(report=>report.kind==='room'&&report.approval));
  const events:ChatEvent[]=[],session=new ChatSession(client,event=>events.push(event),f.workspace);session.taskId=source.id;await session.poll();await session.poll();assert.equal(events.filter(event=>event.text.startsWith('团队动作回传')).length,1);
  const id=team+':'+first.id;await assert.rejects(session.handle('/'+decision+' '+id),/先用 \/approvals/);
  const other=await runtime.create('Inspect the original team without dispatching.',f.workspace,[],{chat:true});await until(()=>runtime.status(other.id),row=>row.status==='answered');assert.deepEqual(await client.request('/v1/tasks/'+other.id+'/approvals'),[]);
  await assert.rejects(client.request('/v1/tasks/'+other.id+'/approvals/'+id+'/'+decision,'POST',{digest:first.digest}),/original|source|原/);
  await assert.rejects(client.request(path+'/'+id+'/'+decision,'POST',{digest:'0'.repeat(64)}),/digest|changed|original|摘要/);
  await assert.rejects(client.request(path+'/'+id+'/share','POST',{digest:first.digest,accountId:'unused',deviceId:'unused'}),/original local owner/);
  await session.handle('/approvals');assert(events.some(event=>event.text.includes('参数 {"text":"first"}')&&event.text.includes('Original writer')&&event.text.includes(first.digest)));
  await session.handle('/'+decision+' '+id);assert.equal(session.taskId,source.id);
  await client.request(path+'/'+id+'/'+decision,'POST',{digest:first.digest});
  if(decision==='allow'){
    const next=(await until(()=>runtime.status(team),row=>row.approvals.some(item=>item.status==='pending'&&item.id!==first.id))).approvals.find(item=>item.status==='pending')!;
    assert.equal(await readFile(effects,'utf8'),'first\n');await assert.rejects(session.handle('/allow '+team+':'+next.id),/\/approvals/);
    await until(()=>runtime.status(source.id),row=>row.status==='answered'&&notices===2);await session.handle('/approvals');await session.handle('/allow '+team+':'+next.id);
    await client.request('/v1/tasks/'+team+'/approvals/'+next.id+'/allow','POST',{digest:next.digest});
  }
  await until(()=>runtime.status(source.id),row=>row.status==='answered'&&reports===1);assert.equal((await runtime.roomDetails(team)).messages.filter(message=>message.role==='user').length,1);
  await client.request(path+'/'+id+'/'+decision,'POST',{digest:first.digest});await assert.rejects(client.request(path+'/'+id+'/'+(decision==='allow'?'deny':'allow'),'POST',{digest:first.digest}),/different decision/);
  if(decision==='allow'){assert.equal(await readFile(effects,'utf8'),'first\nsecond\n');assert.equal(await readFile(join(f.workspace,'source-approved-result.txt'),'utf8'),'Two original actions individually approved.');}
  else await assert.rejects(readFile(effects),{code:'ENOENT'});
  const old=await runtime.metadata(source.id);delete old.chatTeamApprovals;await daemon.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));daemon=await serve(settings,{models:f.models});runtime=daemon.runtime;
  assert.deepEqual(await client.request(path),[]);await assert.rejects(client.request(path+'/'+id+'/'+decision,'POST',{digest:first.digest}),/original|source|原/);assert.equal(notices,decision==='allow'?2:1);
  if(decision==='allow')assert.equal(await readFile(effects,'utf8'),'first\nsecond\n');
});

test('queued member-action notices are discarded after an original owner decision or cancellation',async t=>{
  let team='',member='',action='',notices=0;
  const f=await scriptedFixture(context=>{
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(text.startsWith('{'))return results.length?fauxAssistantMessage('Original action did not execute.'):call(action,{text:'must-not-execute'});
    if(text.includes('TEAM_ROOM_ACTION')){notices++;return fauxAssistantMessage('Stale action must not arrive.');}if(text.includes('TEAM_ROOM_REPORT'))return fauxAssistantMessage('Original outcome.');
    return results.length?fauxAssistantMessage('Original team accepted.'):call('team_send',{team_id:team,revision:1,member_id:member,message:'Only the original action after approval.',budget});
  },{maxDurationMs:120000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const effects=join(f.directory,'stale-source.log');await runtime.mcp.configure({id:'stalesource',transport:'stdio',command:process.execPath,args:['-e',toolServer,effects]});const checked=await runtime.mcp.test('stalesource');await runtime.mcp.enable('stalesource',['append'],checked.revision);await runtime.mcp.setApproval('stalesource',['append'],checked.revision);action=(await runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_stalesource_'))!.name;
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Member',instructions:'Wait for the original decision.',tools:[action]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Reader',instructions:'Read.',tools:[]});member=a.id;
  for(const stop of ['deny','cancel'] as const){
    team=(await runtime.createRoom({workspace:f.workspace,title:'Stale source '+stop,members:[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}))})).id;
    const queue=runtime['queueRoomReports'].bind(runtime),deliver=runtime['deliverThreadReport'].bind(runtime);runtime['queueRoomReports']=async()=>{};
    const source=await runtime.create('Dispatch original action '+stop,f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');const pending=(await until(()=>runtime.status(team),row=>row.approvals.some(item=>item.status==='pending'))).approvals.find(item=>item.status==='pending')!;
    runtime['deliverThreadReport']=async report=>report.kind==='room'&&report.approval?false:deliver(report);await queue(runtime['active'].get(team)!);const notice=[...runtime['pendingThreadReports'].values()].find(report=>report.kind==='room'&&report.taskId===team&&report.approval?.id===pending.id)!;assert(notice);
    if(stop==='deny')await runtime.decideApproval(team,pending.id,'deny',pending.digest);else await runtime.cancel(team);
    await until(()=>runtime.roomDetails(team),row=>row.active===null);assert.equal(await runtime['changes'].run(()=>deliver(notice)),true);assert.equal(notices,0);assert.equal((await runtime.status(source.id)).threadReports.filter(report=>report.kind==='room'&&report.approval).length,0);
    runtime['deliverThreadReport']=deliver;runtime['queueRoomReports']=queue;
    await queue(runtime['active'].get(team)!);
    await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.some(report=>report.kind==='room'&&!report.approval&&!report.question));
  }
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();assert.equal(notices,0);await assert.rejects(readFile(effects),{code:'ENOENT'});
});
