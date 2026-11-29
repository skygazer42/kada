import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:net';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage } from '@earendil-works/pi-ai';
import { getCurrentSystemPrompt } from '@earendil-works/pi-ai/utils/transcript';
import { serve } from '../src/server.js';
import { LocalRuntime } from '../src/runtime.js';
import { readRoomTurn } from '../src/assistant-rooms.js';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const budget={maxEstimatedCostUsd:1,maxDurationMs:30_000,maxTotalTokens:20000},event={source:'github',type:'issues.opened',equals:{repository:'team/repo'}};
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:import('@earendil-works/pi-ai').TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
async function port(){const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));const address=(socket.address() as {port:number}).port;await new Promise<void>(resolve=>socket.close(()=>resolve()));return address;}
const secret='synthetic-chat-event-secret',variable='KADA_CHAT_EVENT_TEST_SECRET';

test('owner chat configures an event-only named assistant, sees actual ingress state and receives one signed issue result',async t=>{
  let stage='create',args:Record<string,unknown>={},creation:Record<string,unknown>={},seen:ToolResultMessage[]=[],reports=0;const prompts:string[]=[];
  const f=await scriptedFixture(context=>{
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    assert.doesNotMatch(JSON.stringify(context.messages),/UNTRUSTED_EVENT_TEXT|PRIVATE_EVENT_BODY|synthetic-chat-event-secret/);
    if(hasTool(context,'task_submit')){prompts.push(getCurrentSystemPrompt(context.messages));return call('task_submit',{summary:'Original issue 42 checked.',artifacts:[]});}
    if(text.includes('INDEPENDENT_THREAD_REPORT')){if(!results.length)return call('routine_create',creation);assert.equal(results[0]!.isError,true);assert.match(JSON.stringify(results[0]),/report only authorizes a text reply/i);reports++;return fauxAssistantMessage('Original report received.');}
    if(!results.length)return call(stage==='create'?'routine_create':stage==='info'?'routines_info':stage==='history'?'routine_history':'routine_update',args);
    seen=results;return fauxAssistantMessage('Original requested routine operation checked.');
  });
  let server=await serve({...f.settings,port:await port()},{models:f.models});
  const prior=process.env[variable];process.env[variable]=secret;
  t.after(async()=>{await server.close();await f.close();if(prior===undefined)delete process.env[variable];else process.env[variable]=prior;});
  let runtime=server.runtime;
  const assistant=await runtime.assistants.create({workspace:f.workspace,name:'Issue assistant',instructions:'Inspect only the fixed issue metadata.',tools:[]});
  creation=args={objective:'Inspect the original issue within the approved project.',schedule:{kind:'event'},event,budget,assistant:{id:assistant.id,revision:1}};
  const source=await runtime.create('当 team/repo 有新 Issue 时让指定助手检查，每次最多 1 美元、30 秒。',f.workspace,[],{chat:true});
  await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]?.isError,false,JSON.stringify(seen));
  const rule=(await runtime.routines.list())[0]!;assert(rule);assert.deepEqual(rule.event,event);assert.equal(rule.nextRunAt,undefined);assert.equal((await runtime.list()).length,1);
  stage='info';args={};await runtime.followUp(source.id,'检查原事件入口是否已连接。','info');await until(()=>runtime.status(source.id),row=>row.submission?.requestId==='user:info'&&row.status==='answered');
  const disconnected=value(seen[0]!);assert.equal(disconnected.eventDelivery[rule.id].githubWebhook.configured,false);assert.equal(disconnected.eventDelivery[rule.id].githubFeed.configured,false);
  const settings={...f.settings,port:await port(),githubWebhooks:[{routineId:rule.id,secretEnv:variable}]};await server.close();server=await serve(settings,{models:f.models});runtime=server.runtime;
  await runtime.followUp(source.id,'重新检查已配置的入口。','configured');await until(()=>runtime.status(source.id),row=>row.submission?.requestId==='user:configured'&&row.status==='answered');
  const connected=value(seen[0]!);assert.equal(connected.eventDelivery[rule.id].githubWebhook.configured,true);assert.equal(connected.eventDelivery[rule.id].githubWebhook.credentialsAvailable,true);assert(!JSON.stringify(connected).includes(variable));
  const body=JSON.stringify({action:'opened',repository:{full_name:'Team/Repo'},issue:{number:42,title:'UNTRUSTED_EVENT_TEXT',body:'PRIVATE_EVENT_BODY'}});
  const send=()=>fetch('http://127.0.0.1:'+settings.port+'/hooks/github/'+rule.id,{method:'POST',headers:{'Content-Type':'application/json','X-GitHub-Event':'issues','X-Hub-Signature-256':'sha256='+createHmac('sha256',secret).update(body).digest('hex')},body});
  assert.equal((await send()).status,202);assert.equal((await send()).status,202);
  const delivered=await until(()=>runtime.status(source.id),row=>row.threadReports.length===1&&reports===1);assert.match(delivered.threadReports[0]!.summary,/issue 42/);assert.equal(prompts.length,1);assert(prompts[0]!.includes('{"repository":"team/repo","number":42}'));
  assert.equal((await runtime.routines.list()).length,1,'An automated report cannot create another event rule.');
  stage='history';args={id:rule.id};await runtime.followUp(source.id,'查看原事件发生记录。','history');await until(()=>runtime.status(source.id),row=>row.submission?.requestId==='user:history'&&row.status==='answered');
  assert.equal(seen[0]!.isError,false,JSON.stringify(seen));assert(value(seen[0]!).history.some((row:{taskStatus:string;event:{issue:{number:number}}})=>row.taskStatus==='completed'&&row.event.issue.number===42));
});

test('event edits preserve explicit settings, clear conditions with a new schedule and keep old chats and foreign rules outside the new tools',async t=>{
  let tool='routines_info',args:Record<string,unknown>={},seen:ToolResultMessage[]=[];
  const f=await scriptedFixture(context=>{const results=resultsOf(context);if(!results.length)return call(tool,args);seen=results;return fauxAssistantMessage('Original requested operation checked.');});
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const source=await runtime.create('管理原项目自动任务。',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');
  let sequence=0;
  const invoke=async(name:string,input:Record<string,unknown>,error=false,chatId=source.id)=>{tool=name;args=input;const id='event-edit-'+(++sequence);await runtime.followUp(chatId,'Perform only the requested original routine operation.',id);await until(()=>runtime.status(chatId),row=>row.status==='answered'&&row.submission?.requestId==='user:'+id);assert.equal(seen[0]?.isError,error,JSON.stringify(seen));return error?seen[0]:value(seen[0]!);};
  const creation={objective:'Original event objective.',schedule:{kind:'event'},event,budget};
  const rule=await invoke('routine_create',creation);assert.equal(rule.nextRunAt,undefined);
  const updated=await invoke('routine_update',{id:rule.id,revision:1,objective:'Updated objective only.'});assert.deepEqual(updated.event,event);assert.deepEqual(updated.budget,budget);
  await invoke('routine_update',{id:rule.id,revision:2,event:null},true);assert.equal((await runtime.routines.list())[0]!.revision,2);
  await invoke('routine_update',{id:rule.id,revision:1,event:{...event,equals:{repository:'other/repo'}}},true);
  const cron={kind:'cron',expression:'0 9 * * 1-5',timeZone:'UTC'};
  const cleared=await invoke('routine_update',{id:rule.id,revision:2,event:null,schedule:cron});assert.equal(cleared.event,undefined);assert.deepEqual(cleared.schedule,cron);
  const interval={kind:'interval',anchorAt:'2099-01-01T09:00:00.000Z',everyMinutes:60,endsAt:'2099-01-03T18:00:00.000Z',timeZone:'UTC',weekdays:[1,2,3,4,5],window:{start:'09:00',end:'18:00'}};
  const restored=await invoke('routine_update',{id:rule.id,revision:3,event,schedule:interval});assert.deepEqual(restored.event,event);assert.deepEqual(restored.schedule,interval);
  await invoke('routine_create',{...creation,schedule:{kind:'once',at:'2099-01-01T09:00:00Z'}},true);
  await invoke('routine_create',{...creation,event:{...event,equals:{repository:{nested:'invalid'}}}},true);
  await invoke('routine_create',{...creation,event:{...event,equals:{}}},true);
  const other=await runtime.create('Separate original chat.',f.workspace,[],{chat:true});await until(()=>runtime.status(other.id),row=>row.status==='answered');
  await invoke('routine_history',{id:rule.id},true,other.id);await invoke('routine_update',{id:rule.id,revision:4,objective:'Foreign update.'},true,other.id);
  const old=await runtime.metadata(source.id);delete old.chatRoutineEvents;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await invoke('routine_create',creation,true);await invoke('routine_create',{objective:creation.objective,schedule:cron,budget},true);await invoke('routine_history',{id:rule.id},true);
  assert.equal((await runtime.routines.list()).length,1);
});

test('signed PR events retain their own identity through original workflow templates, approval, restart and second-event delivery',async t=>{
  let target:Record<string,unknown>={},seen:ToolResultMessage[]=[],memberCalls=0;const identifiers:number[]=[];
  const f=await scriptedFixture(context=>{
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    assert.doesNotMatch(JSON.stringify(context.messages),/UNTRUSTED_EVENT_TEXT|PRIVATE_EVENT_BODY|synthetic-chat-event-secret/);
    if(hasTool(context,'routine_create')){if(!results.length)return call('routine_create',target);seen=results;return fauxAssistantMessage('PR event automation saved.');}
    const input=JSON.parse(text),number=input.event.pullRequest.number;memberCalls++;assert.equal(input.workflow.input.team,'blue');assert.equal(input.event.pullRequest.repository,'team/repo');assert.equal(input.event.pullRequest.headSha,'a'.repeat(40));assert.match(input.message,new RegExp(String(number)));
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(input.workflow.step===0){identifiers.push(number);return fauxAssistantMessage('Original PR '+number+' inspected.');}
    return results.length?fauxAssistantMessage('Original PR '+number+' delivered.'):call('write',{path:'event-pr-'+number+'.txt',content:JSON.stringify(input.event)});
  });
  const prior=process.env[variable];process.env[variable]=secret;
  let server=await serve({...f.settings,port:await port()},{models:f.models}),runtime=server.runtime;
  t.after(async()=>{await server.close();await f.close();if(prior===undefined)delete process.env[variable];else process.env[variable]=prior;});
  const a=await runtime.assistants.create({workspace:f.workspace,name:'PR reviewer',instructions:'Review only this original PR.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write this original PR.',tools:['write']});
  const members=[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace})),room=await runtime.createRoom({workspace:f.workspace,title:'PR event team',members});
  await saveTeamWorkflow(runtime['active'].get(room.id)!.harness,{team_id:room.id,room_revision:1,id:'event-review',revision:0,title:'Event review',context:true,maxVisits:3,steps:[
    {memberId:a.id,title:'Review',instructions:'Review {{event.pullRequest.repository}} PR {{event.pullRequest.number}}.',when:{target:'event.pullRequest.draft',operator:'equals',value:'false',onTrue:1,onFalse:null}},
    {type:'approval',title:'Owner review',prompt:'Approve PR {{event.pullRequest.number}} at {{event.pullRequest.headSha}} for {{input.team}}?',timeoutMinutes:1,onApprove:2,onReject:null},
    {memberId:b.id,title:'Deliver',instructions:'Deliver PR {{event.pullRequest.number}} for {{input.team}}.',next:null}]},1,members,'save-event-flow',ctx);
  target={objective:'Review the original pull request.',schedule:{kind:'event'},event:{...event,type:'pull_request.opened'},budget,room:{id:room.id,revision:1,memberId:a.id},workflow:{id:'event-review',revision:1,input:{team:'blue'}}};
  const source=await runtime.create('当指定仓库打开 PR 时运行原复核流程，并由我逐次确认。',f.workspace,[],{chat:true});
  await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]?.isError,false,JSON.stringify(seen));const rule=(await runtime.routines.list())[0]!;
  const settings={...f.settings,port:await port(),githubWebhooks:[{routineId:rule.id,secretEnv:variable}]};await server.close();server=await serve(settings,{models:f.models});runtime=server.runtime;
  const send=(number:number)=>{const body=JSON.stringify({action:'opened',number,repository:{full_name:'team/repo'},pull_request:{number,head:{sha:'a'.repeat(40)},base:{sha:'b'.repeat(40)},draft:false,merged:false,title:'UNTRUSTED_EVENT_TEXT',body:'PRIVATE_EVENT_BODY'}});return fetch('http://127.0.0.1:'+settings.port+'/hooks/github/'+rule.id,{method:'POST',headers:{'Content-Type':'application/json','X-GitHub-Event':'pull_request','X-Hub-Signature-256':'sha256='+createHmac('sha256',secret).update(body).digest('hex')},body});};
  assert.equal((await send(7)).status,202);const approval=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;assert.match(approval.prompt,/PR 7/);assert.match(approval.prompt,/'?a{40}'?/);
  const before=await readRoomTurn(runtime['active'].get(room.id)!.harness,approval.turnId,ctx);assert.equal(before!.event!.pullRequest!.number,7);
  await server.close();server=await serve(settings,{models:f.models});runtime=server.runtime;assert.equal((await send(7)).status,202);
  const restored=(await runtime.roomWorkflowApprovals(room.id))[0]!;assert.equal(restored.digest,approval.digest);assert.deepEqual(identifiers,[7]);
  await runtime.decideRoomWorkflow(room.id,restored.turnId,restored.id,'approve',restored.digest);
  await until(()=>runtime.routines.history(rule.id,true),rows=>rows.some(row=>row.roomStatus==='answered'));assert.equal(JSON.parse(await readFile(join(f.workspace,'event-pr-7.txt'),'utf8')).pullRequest.number,7);
  assert.equal((await send(8)).status,202);const second=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;assert.notEqual(second.turnId,approval.turnId);assert.match(second.prompt,/PR 8/);
  await runtime.decideRoomWorkflow(room.id,second.turnId,second.id,'approve',second.digest);await until(()=>runtime.routines.history(rule.id,true),rows=>new Set(rows.filter(row=>row.roomStatus==='answered').map(row=>row.id)).size===2);
  assert.equal(JSON.parse(await readFile(join(f.workspace,'event-pr-8.txt'),'utf8')).pullRequest.number,8);assert.deepEqual(identifiers,[7,8]);assert.equal(memberCalls,6);assert.equal((await runtime.roomDetails(room.id)).messages.filter(message=>message.role==='user').length,2);
});
