import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,getCurrentTools,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { atomicJson } from '../src/util.js';
import { fakeRoutineClock,hasTool,scriptedFixture,until } from './helpers.js';

const start=Date.UTC(2026,10,28,12),step=300000,at=new Date(start+1800000).toISOString();
const schedule={kind:'interval' as const,anchorAt:new Date(start+step).toISOString(),everyMinutes:5},budget={maxEstimatedCostUsd:1,maxDurationMs:30000,maxTotalTokens:20000};
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const service=String.raw`const fs=require('node:fs');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
const r=JSON.parse(line);if(r.id===undefined)return;const tools=['list-events','get-event'].map(name=>({name,inputSchema:{type:'object'},annotations:{readOnlyHint:true}}));
let result={initialize:{protocolVersion:r.params?.protocolVersion,serverInfo:{name:'calendar-watch-fixture',version:'1'},capabilities:{tools:{}}},'tools/list':{tools}}[r.method];
if(r.method==='tools/call'){const a=r.params.arguments,sample=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));fs.appendFileSync(process.argv[2],JSON.stringify({name:r.params.name,args:a})+'\n');
const valid=r.params.name==='list-events'&&a.account==='work'&&a.calendarId==='primary'&&a.timeZone===process.argv[3];
result={isError:!valid,content:[{type:'text',text:valid?JSON.stringify({events:sample.events}):'Invalid original calendar request'}]};}
console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;
const event=(id:string,time:string,title='Original review',accountId='work')=>({id,accountId,summary:title,description:'PRIVATE_DESCRIPTION',start:{dateTime:time},end:{dateTime:new Date(Date.parse(time)+1800000).toISOString()}});

async function fixture(t:test.TestContext,respond:(context:TranscriptContext)=>ReturnType<typeof fauxAssistantMessage>,timeZone='UTC'){
  const clock=fakeRoutineClock(start),f=await scriptedFixture(respond,{},()=>[],{routineClock:clock});let runtime=f.runtime;
  t.after(async()=>{await runtime.close();await f.close();});
  const sampleFile=join(f.directory,'calendar-sample.json'),calls=join(f.directory,'calendar-calls.jsonl');await writeFile(calls,'');
  const events=[event('meeting001',at),event('outside',new Date(start+21600000).toISOString(),'OUTSIDE_WINDOW'),event('foreign',at,'PRIVATE_OTHER_ACCOUNT','private'),{...event('cancelled',at,'CANCELLED_EVENT'),status:'cancelled'},{id:'all-day',accountId:'work',summary:'ALL_DAY_EVENT',start:{date:'2026-11-28'},end:{date:'2026-11-29'}}];
  await atomicJson(sampleFile,{events});await runtime.mcp.configure({id:'calendar',transport:'stdio',command:process.execPath,args:['-e',service,sampleFile,calls,timeZone]});const {revision}=await runtime.mcp.test('calendar');await runtime.mcp.enable('calendar',['list-events','get-event'],revision);
  const source={id:'calendar',revision,account:'work',calendarId:'primary',timeZone,allowAssistant:true};await runtime.calendars.setSource(f.workspace,source);
  return {...f,clock,calls,source,runtime:()=>runtime,sample:(values:unknown[])=>atomicJson(sampleFile,{events:values}),async restart(legacy?:string){const old=legacy?await runtime.metadata(legacy):undefined;await runtime.close();if(old){old.chatRoutineWatch=true;await writeFile(join(f.directory,'tasks',legacy!,'task.json'),JSON.stringify(old));}runtime=new LocalRuntime(f.settings,{models:f.models,routineClock:clock});await runtime.recover();},
    async tick(id:string,slot:number){const time=start+slot*step;await until(async()=>clock.waitingAt(time),Boolean);clock.advanceTo(time);return until(async()=> (await runtime.routines.history(id,true)).find(row=>row.scheduledAt===new Date(time).toISOString()&&row.status!=='claimed'),Boolean);}};
}

test('chat calendar watch runs an original named assistant, filters its reading to matched events and returns one actual preparation file',async t=>{
  let args:Record<string,unknown>={},tool='routine_create',seen:ToolResultMessage[]=[],reports=0,executions=0,verifyMoved=false,movedChecked=false;
  const f=await fixture(t,context=>{
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);assert.doesNotMatch(JSON.stringify(context.messages),/PRIVATE_DESCRIPTION|PRIVATE_OTHER_ACCOUNT/);
    if(hasTool(context,'task_submit')){assert.doesNotMatch(JSON.stringify(context.messages),/OUTSIDE_WINDOW|ALL_DAY_EVENT|CANCELLED_EVENT/);assert(!getCurrentTools(context.messages).some(item=>item.name.startsWith('mcp_calendar_')));
      if(verifyMoved){if(!results.length)return call('project_calendar_list',{});assert.equal(results[0]!.isError,false,JSON.stringify(results));assert.deepEqual(value(results[0]!).events,[]);movedChecked=true;return call('task_submit',{summary:'The original start is no longer present.',artifacts:['meeting-prep.txt']});}
      if(!results.length){executions++;return call('project_calendar_list',{});}
      for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));const listed=value(results[0]!);assert.deepEqual(listed.events.map((item:{id:string})=>item.id),['meeting001']);assert.equal(listed.events[0].start,at);
      if(!results.some(result=>result.toolName==='write'))return call('write',{path:'meeting-prep.txt',content:listed.events[0].title+' at '+listed.events[0].start});
      return call('task_submit',{summary:'Original meeting001 preparation ready.',artifacts:['meeting-prep.txt']});
    }
    if(text.includes('INDEPENDENT_THREAD_REPORT')){reports++;return fauxAssistantMessage('Original preparation report received.');}
    if(!results.length)return call(tool,args);seen=results;return fauxAssistantMessage('Original calendar watch request checked.');
  },'Pacific/Kiritimati');
  const assistant=await f.runtime().assistants.create({workspace:f.workspace,name:'Meeting assistant',instructions:'Prepare only the original upcoming meeting.',tools:['project_calendar_list','write']});
  args={objective:'Read the upcoming original meeting and prepare its material.',schedule,budget,assistant:{id:assistant.id,revision:1},precheck:{calendar:{withinMinutes:30}}};
  const source=await f.runtime().create('每五分钟检查未来半小时的会议，让指定助手准备材料，每次最多 1 美元、30 秒。',f.workspace,[],{chat:true});await until(()=>f.runtime().status(source.id),row=>row.status==='answered');assert.equal(seen[0]?.isError,false,JSON.stringify(seen));const rule=(await f.runtime().routines.list())[0]!;
  tool='routines_info';args={};await f.runtime().followUp(source.id,'查看当前日历来源和助手权限。','source');await until(()=>f.runtime().status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:source');assert.equal(value(seen[0]!).watchSources.calendar.calendarId,'primary');assert.equal(value(seen[0]!).watchSources.calendar.allowAssistant,true);
  const admitted=await f.tick(rule.id,1);assert.equal(admitted!.status,'started',JSON.stringify(admitted));const execution=await until(()=>f.runtime().status(admitted!.taskId!),row=>row.status==='completed'||row.status==='failed');assert.equal(execution.status,'completed',JSON.stringify(execution.submission));await until(()=>f.runtime().status(source.id),row=>row.threadReports.length===1&&reports===1);assert.equal(await readFile(join(f.workspace,'meeting-prep.txt'),'utf8'),'Original review at '+at);assert.equal(executions,1);
  await f.restart();assert.equal((await f.tick(rule.id,2))!.precheck!.status,'unchanged');assert.equal(executions,1);assert.equal((await f.runtime().list()).length,2);
  assert((await readFile(f.calls,'utf8')).includes('2026-11-29T00:00:00'),'Default matched reading must use the original calendar day, including a UTC date crossing.');
  verifyMoved=true;await f.sample([event('meeting001',new Date(Date.parse(at)+600000).toISOString())]);const task=(await f.runtime().list()).find(row=>row.routineOccurrenceId)!;
  await f.runtime().followUp(task.id,'Read the same original occurrence again; do not follow a moved start.','moved');await until(()=>f.runtime().status(task.id),row=>row.status==='completed'&&movedChecked);assert.equal(await readFile(join(f.workspace,'meeting-prep.txt'),'utf8'),'Original review at '+at);
});

test('upcoming Calendar events reach the original workflow with fixed identity, approval, restart and application-based file delivery',async t=>{
  let args:Record<string,unknown>={},seen:ToolResultMessage[]=[],reads=0;
  const f=await fixture(t,context=>{const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);assert.doesNotMatch(JSON.stringify(context.messages),/PRIVATE_DESCRIPTION|PRIVATE_OTHER_ACCOUNT/);
    if(hasTool(context,'routine_create')){if(!results.length)return call('routine_create',args);seen=results;return fauxAssistantMessage('Calendar workflow saved.');}
    const input=JSON.parse(text);assert.equal(input.event.source,'calendar');assert.deepEqual(input.event.calendar.events,[{id:'meeting001',start:at}]);assert.equal(input.workflow.input.kind,'brief');for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(input.workflow.step===1){if(!results.length)return call('project_calendar_list',{from:'2026-11-28',to:'2026-11-29'});reads++;const original=value(results[0]!).events.find((item:{id:string;start:string})=>item.id===input.event.calendar.events[0].id&&item.start===at);assert(original);return fauxAssistantMessage(JSON.stringify(original));}
    return results.length?fauxAssistantMessage('Original meeting workflow delivered.'):call('write',{path:'calendar-workflow.txt',content:input.previousResult});
  });
  const a=await f.runtime().assistants.create({workspace:f.workspace,name:'Calendar reader',instructions:'Read the original meeting.',tools:['project_calendar_list']}),b=await f.runtime().assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write the original material.',tools:['write']});
  const members=[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace})),room=await f.runtime().createRoom({workspace:f.workspace,title:'Original calendar team',members});
  await saveTeamWorkflow(f.runtime()['active'].get(room.id)!.harness,{team_id:room.id,room_revision:1,id:'meeting-review',revision:0,title:'Meeting review',context:true,maxVisits:3,steps:[
    {type:'approval',title:'Review original meeting',prompt:'Prepare {{event.calendar.events.0.id}} at {{event.calendar.events.0.start}} as {{input.kind}}?',timeoutMinutes:1,onApprove:1,onReject:null},
    {memberId:a.id,title:'Read',instructions:'Read original {{event.calendar.events.0.id}}.',next:2},{memberId:b.id,title:'Deliver',instructions:'Save the original material.',next:null}]},1,members,'save-calendar-flow',ctx);
  args={objective:'Prepare this original meeting.',schedule,budget,precheck:{calendar:{withinMinutes:30}},room:{id:room.id,revision:1,memberId:a.id},workflow:{id:'meeting-review',revision:1,input:{kind:'brief'}}};
  const source=await f.runtime().create('临近会议时运行原准备流程，先让我确认。',f.workspace,[],{chat:true});await until(()=>f.runtime().status(source.id),row=>row.status==='answered');assert.equal(seen[0]?.isError,false,JSON.stringify(seen));const rule=(await f.runtime().routines.list())[0]!;
  await f.tick(rule.id,1);const approval=(await until(()=>f.runtime().roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;assert.match(approval.prompt,/meeting001/);assert.match(approval.prompt,/12:30/);assert.equal(reads,0);
  await f.restart();const restored=(await f.runtime().roomWorkflowApprovals(room.id))[0]!;assert.equal(restored.digest,approval.digest);await f.runtime().routines.cancel(rule.id,1,'cancel-future-calendar');
  await f.runtime().decideRoomWorkflow(room.id,restored.turnId,restored.id,'approve',restored.digest);await until(()=>f.runtime().routines.history(rule.id,true),rows=>rows.some(row=>row.roomStatus==='answered'));
  const file=JSON.parse(await readFile(join(f.workspace,'calendar-workflow.txt'),'utf8'));assert.equal(file.id,'meeting001');assert.equal(file.start,at);assert.equal(reads,1);assert.equal((await f.runtime().roomDetails(room.id)).messages.filter(message=>message.role==='user').length,1);
});

test('Calendar execution needs explicit read access, rechecks it and the original source, and leaves old Gmail-only schemas unchanged',async t=>{
  let args:Record<string,unknown>={},seen:ToolResultMessage[]=[],executions=0;
  const f=await fixture(t,context=>{if(hasTool(context,'task_submit')){executions++;return call('task_submit',{summary:'Unexpected calendar execution.',artifacts:[]});}const results=resultsOf(context);if(!results.length)return call('routine_create',args);seen=results;return fauxAssistantMessage('Original calendar request checked.');});
  let runtime=f.runtime();const target={objective:'Prepare only the original meeting.',schedule,budget,precheck:{calendar:{withinMinutes:30}}};
  await runtime.calendars.setSource(f.workspace,{...f.source,allowAssistant:false});args=target;const source=await runtime.create('只使用已授权日历准备会前材料。',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]!.isError,true);assert.match(JSON.stringify(seen[0]),/assistant access/i);assert.equal((await runtime.routines.list()).length,0);
  const notice=await runtime.routines.create({objective:'Existing read-only notification.',action:'notify',workspace:f.workspace,schedule,precheck:{calendar:{withinMinutes:30}}});assert.equal(notice.action,'notify');await runtime.routines.cancel(notice.id);
  await runtime.calendars.setSource(f.workspace,f.source);await runtime.followUp(source.id,'保存已允许助手读取的原观察。','save');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:save');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));const rule=(await runtime.routines.list()).find(row=>row.action==='task')!;
  await runtime.calendars.setSource(f.workspace,{...f.source,allowAssistant:false});const revoked=await f.tick(rule.id,1);assert.equal(revoked!.status,'failed');assert.equal(revoked!.precheck!.status,'failed');assert.equal(executions,0);assert.equal((await readFile(f.calls,'utf8')).trim(),'');
  await runtime.calendars.setSource(f.workspace,f.source);const execute=runtime.routines['options'].execute!;
  runtime.routines['options'].execute=async(...values)=>{await runtime.calendars.setSource(f.workspace,{...f.source,calendarId:'another'});return execute(...values);};
  const changed=await f.tick(rule.id,2);assert.equal(changed!.status,'failed');assert.match(changed!.detail??'',/calendar changed/i);assert.equal(changed!.calendar![0]!.id,'meeting001');assert.equal(executions,0);assert.equal((await runtime.list()).length,1);
  await f.restart(source.id);runtime=f.runtime();await runtime.followUp(source.id,'检查历史 Gmail-only 观察参数。','legacy');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy');assert.equal(seen[0]!.isError,true);assert.match(JSON.stringify(seen[0]),/schema|additional properties/);assert.equal((await runtime.routines.list()).length,2);
});
