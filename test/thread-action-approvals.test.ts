import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:net';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage } from '@earendil-works/pi-ai';
import { ChatSession } from '../src/chat.js';
import { createClient } from '../src/client.js';
import { serve } from '../src/server.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:50000};
const brief={outcome:'Complete the original individually reviewed actions or report denial.',deliverables:['thread-action-result.txt'],inputs:[],scope:['Original synthetic app'],assumptions:[],questions:[],budget,criteria:[{text:'Report original individually reviewed action outcomes.',method:'inspect'}]};
const toolServer=`const fs=require('node:fs'),file=process.argv[1];require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
const r=JSON.parse(line);if(r.id===undefined)return;let result;
if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'thread-action',version:'1'},capabilities:{tools:{}}};
if(r.method==='tools/list')result={tools:[{name:'append',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']},annotations:{readOnlyHint:false}}]};
if(r.method==='tools/call'){fs.appendFileSync(file,r.params.arguments.text+'\\n');result={content:[{type:'text',text:'Original approved append completed.'}]};}
console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;

for(const decision of ['allow','deny'] as const)test(`original chat reviews and ${decision==='allow'?'allows':'denies'} independent assistant actions once through HTTP and restart`,async t=>{
  let action='',childId='',requests=0,notices=0,reports=0;
  const f=await scriptedFixture(context=>{
    const input=context.messages.findLast(message=>message.role==='user'),text=typeof input?.content==='string'?input.content:input?.content.filter(part=>part.type==='text').map(part=>part.text).join('\n')??'';
    const system=JSON.stringify(context.messages.filter(message=>message.role==='system')),rows=context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    if(system.includes('INDEPENDENT_ACTION_ROLE')){
      if(hasTool(context,'task_prepare'))return call('task_prepare',brief);
      if(!rows.length){
        if(requests===0){requests++;return call(action,{text:'first'});}
        if(decision==='allow'&&requests===1){assert.match(text,/completed/);requests++;return call(action,{text:'second'});}
        assert.match(text,decision==='allow'?/completed/:/denied/);return call('write',{path:'thread-action-result.txt',content:decision==='allow'?'Two original actions individually approved.':'The original action was denied; no app effect.'});
      }
      return call('task_submit',{summary:decision==='allow'?'Original approved effects delivered.':'Original denied outcome reported.',artifacts:['thread-action-result.txt'],criteria:[{id:1,status:'passed',evidence:'The original owner decision and resulting outcome are in the delivered file.'}]});
    }
    if(text.includes('INDEPENDENT_THREAD_ACTION')){
      const notice=JSON.parse(text.split('INDEPENDENT_THREAD_ACTION ')[1]!);assert(!('arguments' in notice.approval));assert.equal(notice.approval.name,'Independent writer');
      if(!rows.length)return call('start_thread',{title:'Unrequested automatic action',message:'Must not dispatch from a notice.',budget});
      assert.equal(rows[0]!.isError,true);assert.match(JSON.stringify(rows[0]),/only authorizes a text reply/);notices++;return fauxAssistantMessage('The independent assistant needs one owner action decision.');
    }
    if(text.includes('INDEPENDENT_THREAD_REPORT')){reports++;return fauxAssistantMessage('The original independently reviewed work returned.');}
    return fauxAssistantMessage('Original source ready.');
  },{maxDurationMs:120000});
  const effects=join(f.directory,'thread-effects.txt');await f.runtime.mcp.configure({id:'threadapp',transport:'stdio',command:process.execPath,args:['-e',toolServer,effects]});const checked=await f.runtime.mcp.test('threadapp');await f.runtime.mcp.enable('threadapp',['append'],checked.revision);await f.runtime.mcp.setApproval('threadapp',['append'],checked.revision);action=(await f.runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_threadapp_'))!.name;
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Independent writer',instructions:'INDEPENDENT_ACTION_ROLE',tools:[action,'write']});await f.runtime.close();
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const port=(socket.address() as {port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));const settings={...f.settings,port};let daemon=await serve(settings,{models:f.models});t.after(async()=>{await daemon.close();await f.close();});let runtime=daemon.runtime;
  const client=createClient(settings),events:string[]=[],terminal=new ChatSession(client,event=>events.push(event.text),f.workspace);await terminal.handle('Ask the original independent writer to perform individually approved app actions and report back.');const sourceId=terminal.taskId!;await until(()=>runtime.status(sourceId),row=>row.status==='answered');
  childId=(await client.request<{id:string}>(`/v1/tasks/${sourceId}/threads`,'POST',{title:'Original independent actions',message:'Perform only the individually approved app actions and report their outcomes.',requestId:'independent-action',assistant:{id:role.id,revision:1},budget,reportBack:true})).id;
  await until(()=>runtime.status(childId),row=>row.status==='awaiting_confirmation');await terminal.handle('/plans');await terminal.handle('/confirm '+childId);
  const pending=(await until(()=>runtime.status(childId),row=>row.approvals.some(action=>action.status==='pending'))).approvals.find(action=>action.status==='pending')!;await assert.rejects(readFile(effects),{code:'ENOENT'});
  const sourceViews=await until(()=>runtime.approvals(sourceId),rows=>rows.some(row=>row.id===childId+':'+pending.id),3000);assert.equal(sourceViews[0]!.id,childId+':'+pending.id);
  await until(()=>runtime.status(sourceId),row=>row.status==='answered'&&notices===1);await daemon.close();daemon=await serve(settings,{models:f.models});runtime=daemon.runtime;assert.equal(notices,1);
  const id=childId+':'+pending.id,path=`/v1/tasks/${sourceId}/approvals`;await assert.rejects(terminal.handle('/'+decision+' '+id),/\/approvals/);
  const stranger=await runtime.create('Other original source.',f.workspace,[],{chat:true});await until(()=>runtime.status(stranger.id),row=>row.status==='answered');assert.deepEqual(await client.request(`/v1/tasks/${stranger.id}/approvals`),[]);await assert.rejects(client.request(`/v1/tasks/${stranger.id}/approvals/${id}/${decision}`,'POST',{digest:pending.digest}),/source|original|原/);
  await assert.rejects(client.request(path+'/'+id+'/'+decision,'POST',{digest:'0'.repeat(64)}),/digest|original|摘要/);await assert.rejects(client.request(path+'/'+id+'/share','POST',{digest:pending.digest,accountId:'unused',deviceId:'unused'}),/original local owner/);
  await terminal.handle('可以');await until(()=>runtime.status(sourceId),row=>row.status==='answered');await assert.rejects(readFile(effects),{code:'ENOENT'});
  await terminal.handle('/approvals');assert(events.some(text=>text.includes('Independent writer')&&text.includes('参数 {"text":"first"}')&&text.includes(pending.digest)));await terminal.handle('/'+decision+' '+id);assert.equal(terminal.taskId,sourceId);await client.request(path+'/'+id+'/'+decision,'POST',{digest:pending.digest});
  if(decision==='allow'){
    const next=(await until(async()=>{const row=await runtime.status(childId);return {status:row.status,phase:row.goal?.phase,reason:row.goal?.reason,requests,approvals:row.approvals,lastInput:String(row.messages.findLast(message=>message.role==='user')?.content).slice(0,500),submission:row.submission?.status==='unanswered'?row.submission.detail:null};},row=>row.approvals.some(item=>item.status==='pending'&&item.id!==pending.id))).approvals.find(item=>item.status==='pending')!;assert.equal(await readFile(effects,'utf8'),'first\n');await assert.rejects(terminal.handle('/allow '+childId+':'+next.id),/\/approvals/);await until(()=>runtime.status(sourceId),row=>row.status==='answered'&&notices===2);await terminal.handle('/approvals');await terminal.handle('/allow '+childId+':'+next.id);
  }
  await until(async()=>{const source=await runtime.status(sourceId),target=await runtime.status(childId);return {status:source.status,reports,target:{status:target.status,phase:target.goal?.phase,reason:target.goal?.reason,requests,lastInput:String(target.messages.findLast(message=>message.role==='user')?.content).slice(0,500)}};},row=>row.status==='answered'&&row.reports===1);assert.equal((await runtime.status(childId)).status,'completed');await client.request(path+'/'+id+'/'+decision,'POST',{digest:pending.digest});await assert.rejects(client.request(path+'/'+id+'/'+(decision==='allow'?'deny':'allow'),'POST',{digest:pending.digest}),/different decision/);
  if(decision==='allow')assert.equal(await readFile(effects,'utf8'),'first\nsecond\n');else await assert.rejects(readFile(effects),{code:'ENOENT'});
  const old=await runtime.metadata(sourceId);delete (old as typeof old&{chatThreadApprovals?:true}).chatThreadApprovals;await daemon.close();await writeFile(join(f.directory,'tasks',sourceId,'task.json'),JSON.stringify(old));daemon=await serve(settings,{models:f.models});runtime=daemon.runtime;assert.deepEqual(await client.request(path),[]);await assert.rejects(client.request(path+'/'+id+'/'+decision,'POST',{digest:pending.digest}),/original|source|原/);assert.equal(notices,decision==='allow'?2:1);
});

for(const stop of ['deny','cancel'] as const)test(`a queued independent action notice is discarded after original owner ${stop}`,async t=>{
  t.mock.timers.enable({apis:['setInterval']});let action='',notices=0;
  const f=await scriptedFixture(context=>{
    const input=context.messages.findLast(message=>message.role==='user'),text=typeof input?.content==='string'?input.content:input?.content.filter(part=>part.type==='text').map(part=>part.text).join('\n')??'',system=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    if(system.includes('STALE_INDEPENDENT_ACTION')){
      if(hasTool(context,'task_prepare'))return call('task_prepare',brief);
      if(text.includes('denied'))return call('task_submit',{summary:'Original denied action has no effect.',artifacts:[],criteria:[{id:1,status:'passed',evidence:'The owner denied the original action.'}]});
      return call(action,{text:'must-not-run'});
    }
    if(text.includes('INDEPENDENT_THREAD_ACTION'))notices++;return fauxAssistantMessage('Original source ready.');
  },{maxDurationMs:120000});t.after(async()=>{t.mock.timers.reset();await f.close();});
  const effects=join(f.directory,'stale-thread-effects.txt');await f.runtime.mcp.configure({id:'staleapp',transport:'stdio',command:process.execPath,args:['-e',toolServer,effects]});const checked=await f.runtime.mcp.test('staleapp');await f.runtime.mcp.enable('staleapp',['append'],checked.revision);await f.runtime.mcp.setApproval('staleapp',['append'],checked.revision);action=(await f.runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_staleapp_'))!.name;
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'Stale independent writer',instructions:'STALE_INDEPENDENT_ACTION',tools:[action]}),source=await f.runtime.create('Original source before owner decision.',f.workspace,[],{chat:true});await until(()=>f.runtime.status(source.id),row=>row.status==='answered');
  const child=await f.runtime.startThread(source.id,{title:'Original action before owner decision',message:'Wait for my original action decision.',requestId:'stale-action',assistant:{id:role.id,revision:1},budget,reportBack:true});const prepared=await until(()=>f.runtime.status(child.id),row=>row.status==='awaiting_confirmation');await f.runtime.confirm(child.id,prepared.goal!.brief!.revision,prepared.briefDigest!);
  const waiting=await until(()=>f.runtime.status(child.id),row=>row.status==='waiting_user'&&row.submission?.status==='done'&&row.approvals.some(action=>action.status==='pending')),pending=waiting.approvals.find(action=>action.status==='pending')!;
  await f.runtime.recover();if(stop==='cancel')await f.runtime.cancel(child.id);else await f.runtime.decideApproval(child.id,pending.id,'deny',pending.digest);
  t.mock.timers.tick(200);const status=await f.runtime.status(source.id);assert.equal(status.threadReports.filter(report=>report.kind==='approval').length,0);assert.equal(notices,0);await assert.rejects(readFile(effects),{code:'ENOENT'});
});
