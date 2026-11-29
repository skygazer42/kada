import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { atomicJson } from '../src/util.js';
import { fakeRoutineClock,hasTool,scriptedFixture,until } from './helpers.js';

const start=Date.UTC(2026,10,28,12),step=300000,schedule={kind:'interval' as const,anchorAt:new Date(start+step).toISOString(),everyMinutes:5},budget={maxEstimatedCostUsd:1,maxDurationMs:30000,maxTotalTokens:20000};
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const service=String.raw`const fs=require('node:fs');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
const r=JSON.parse(line);if(r.id===undefined)return;const tools=[['read',true],['approved',true],['write',false],['unknown',undefined]].map(([name,readOnlyHint])=>({name,description:'Synthetic application '+name,inputSchema:{type:'object',properties:{filter:{type:'string'}},required:['filter'],additionalProperties:false},annotations:readOnlyHint===undefined?{}:{readOnlyHint}}));
let result={initialize:{protocolVersion:r.params?.protocolVersion,serverInfo:{name:'mcp-watch-fixture',version:'1'},capabilities:{tools:{}}},'tools/list':{tools}}[r.method];
if(r.method==='tools/call'){const a=r.params.arguments,sample=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));fs.appendFileSync(process.argv[2],JSON.stringify({tool:r.params.name,arguments:a})+'\n');
const data={items:[{id:'original',value:sample.value,noise:sample.noise,text:'UNTRUSTED_APP_TEXT_DO_NOT_CREATE_TASKS'}]};result={isError:!!sample.error||a.filter!=='requested',content:[{type:'text',text:JSON.stringify(data)}],...(sample.textOnly?{}:{structuredContent:data})};}
console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;

async function fixture(t:test.TestContext,respond:(context:TranscriptContext)=>ReturnType<typeof fauxAssistantMessage>){
  const clock=fakeRoutineClock(start),f=await scriptedFixture(respond,{},()=>[],{routineClock:clock});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const sampleFile=join(f.directory,'app-sample.json'),calls=join(f.directory,'app-calls.jsonl');await atomicJson(sampleFile,{value:1,noise:1});await writeFile(calls,'');
  await runtime.mcp.configure({id:'app',transport:'stdio',command:process.execPath,args:['-e',service,sampleFile,calls]});const {revision}=await runtime.mcp.test('app');await runtime.mcp.enable('app',['read','write','approved','unknown'],revision);await runtime.mcp.setApproval('app',['approved'],revision);
  const readTool=(await runtime.mcp.tools()).find(tool=>tool.name.includes('_read'))!.name;
  const check={id:'app',revision,tool:'read',arguments:{filter:'requested'},track:['id','value']};
  return {...f,clock,calls,check,readTool,runtime:()=>runtime,sample:(amount:number,noise=1,error=false,textOnly=false)=>atomicJson(sampleFile,{value:amount,noise,error,textOnly}),
    async restart(legacy?:string){const meta=legacy?await runtime.metadata(legacy):undefined;await runtime.close();if(meta){meta.chatRoutineWatch='files';await writeFile(join(f.directory,'tasks',legacy!,'task.json'),JSON.stringify(meta));}runtime=new LocalRuntime(f.settings,{models:f.models,routineClock:clock});await runtime.recover();},
    async tick(id:string,slot:number){const at=start+slot*step;await until(async()=>clock.waitingAt(at),Boolean);clock.advanceTo(at);return until(async()=> (await runtime.routines.history(id,true)).find(row=>row.scheduledAt===new Date(at).toISOString()&&row.status!=='claimed'),Boolean);}};
}

test('chat discovers permitted watch tools, ignores baseline/noise and returns original assistant output after selected application data changes',async t=>{
  let args:Record<string,unknown>={},tool='routine_create',readTool='',seen:ToolResultMessage[]=[],executions=0,reports=0,discover=true;
  const f=await fixture(t,context=>{const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(hasTool(context,'task_submit')){assert(!hasTool(context,'routine_create'));for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));if(!results.length){executions++;assert.doesNotMatch(JSON.stringify(context.messages),/UNTRUSTED_APP_TEXT/);return call(readTool,{filter:'requested'});}const amount=value(results[0]!).items[0].value;if(results.length===1)return call('write',{path:'app-watch-result.txt',content:'Original application value '+amount});return call('task_submit',{summary:'Original app value '+amount+' processed.',artifacts:['app-watch-result.txt']});}
    if(text.includes('INDEPENDENT_THREAD_REPORT')){reports++;return fauxAssistantMessage('Original app report received.');}
    if(discover){if(!results.length)return call('routine_watch_tools',{});const catalogue=value(results[0]!);assert.deepEqual(catalogue.tools.map((item:{tool:string})=>item.tool),['read']);assert(catalogue.tools[0].inputSchema);assert(!JSON.stringify(catalogue).includes('stdio'));discover=false;return call('routine_create',args);}
    if(!results.length)return call(tool,args);seen=results;return fauxAssistantMessage('Original application watch change checked.');
  });readTool=f.readTool;
  const assistant=await f.runtime().assistants.create({workspace:f.workspace,name:'App reader',instructions:'Read the original app query and save its value.',tools:[readTool,'write']});
  args={objective:'Process changes to the requested application data.',schedule,budget,assistant:{id:assistant.id,revision:1},precheck:{tool:f.check}};
  const creation=args,source=await f.runtime().create('每五分钟检查已连接应用中指定字段的变化，让原助手保存结果，每次最多 1 美元、30 秒。',f.workspace,[],{chat:true});await until(()=>f.runtime().status(source.id),row=>row.status==='answered');assert.equal(seen.at(-1)?.isError,false,JSON.stringify(seen));const rule=(await f.runtime().routines.list())[0]!;
  assert.equal((await f.tick(rule.id,1))!.precheck!.status,'baseline');assert.equal(executions,0);await f.sample(1,999);assert.equal((await f.tick(rule.id,2))!.precheck!.status,'unchanged');assert.equal(executions,0);
  await f.sample(42);const arrival=await f.tick(rule.id,3);assert.equal(arrival!.status,'started');await until(()=>f.runtime().status(source.id),row=>row.threadReports.length===1&&reports===1);assert.equal(await readFile(join(f.workspace,'app-watch-result.txt'),'utf8'),'Original application value 42');assert.equal(executions,1);
  await f.restart();assert.equal((await f.tick(rule.id,4))!.precheck!.status,'unchanged');assert.equal(executions,1);
  tool='routine_update';args={id:rule.id,revision:1,objective:'Revised future app work.'};await f.runtime().followUp(source.id,'只修改工作说明。','preserve');await until(()=>f.runtime().status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:preserve');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));assert.deepEqual((await f.runtime().routines.list())[0]!.precheck,{tool:f.check});
  args={id:rule.id,revision:2,precheck:null};await f.runtime().followUp(source.id,'明确移除应用观察，保留原定时。','clear');await until(()=>f.runtime().status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:clear');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));assert.equal((await f.runtime().routines.list())[0]!.precheck,undefined);
  await f.restart(source.id);tool='routine_create';args=creation;await f.runtime().followUp(source.id,'检查历史版本不新增通用工具观察参数。','legacy');await until(()=>f.runtime().status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy');assert.equal(seen[0]!.isError,true);assert.equal((await f.runtime().routines.list()).length,1);
  tool='routine_watch_tools';args={};await f.runtime().followUp(source.id,'检查原版本没有新增工具目录。','legacy-catalogue');await until(()=>f.runtime().status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy-catalogue');assert.equal(seen[0]!.isError,true);
});

test('original application workflow preserves its query and approval after lost receipt, pause and restart without consuming unauthorized samples',async t=>{
  let args:Record<string,unknown>={},seen:ToolResultMessage[]=[],readTool='',reads=0;
  const f=await fixture(t,context=>{const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);if(hasTool(context,'routine_create')){if(!results.length)return call('routine_create',args);seen=results;return fauxAssistantMessage('Original app workflow saved.');}
    const input=JSON.parse(text);assert.equal(input.event.mcp.tool,'read');assert.deepEqual(input.event.mcp.arguments,{filter:'requested'});assert.equal(input.workflow.input.kind,'report');for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));if(input.workflow.step===1){if(!results.length)return call(readTool,input.event.mcp.arguments);reads++;return fauxAssistantMessage('Original app value '+value(results[0]!).items[0].value);}return results.length?fauxAssistantMessage('Original app workflow delivered.'):call('write',{path:'app-workflow.txt',content:input.previousResult});
  });readTool=f.readTool;let runtime=f.runtime();
  const a=await runtime.assistants.create({workspace:f.workspace,name:'App member',instructions:'Read original data.',tools:[readTool]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write original result.',tools:['write']});const members=[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace})),room=await runtime.createRoom({workspace:f.workspace,title:'App workflow',members});
  await saveTeamWorkflow(runtime['active'].get(room.id)!.harness,{team_id:room.id,room_revision:1,id:'app-review',revision:0,title:'App review',context:true,maxVisits:3,steps:[
    {type:'approval',title:'Review query',prompt:'Process {{event.mcp.tool}} filter {{event.mcp.arguments.filter}} as {{input.kind}}?',timeoutMinutes:1,onApprove:1,onReject:null},{memberId:a.id,title:'Read',instructions:'Read the original query.',next:2},{memberId:b.id,title:'Write',instructions:'Write the original result.',next:null}]},1,members,'save-app-flow',ctx);
  args={objective:'Process original app changes.',schedule,budget,precheck:{tool:f.check},room:{id:room.id,revision:1,memberId:a.id},workflow:{id:'app-review',revision:1,input:{kind:'report'}}};const source=await runtime.create('应用指定数据变化后运行原流程，由我逐次确认。',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]?.isError,false,JSON.stringify(seen));const rule=(await runtime.routines.list())[0]!;await f.tick(rule.id,1);
  for(const tool of ['write','unknown','approved'])await assert.rejects(runtime.routines.create({action:'room',workspace:f.workspace,objective:'Rejected watch.',schedule,budget,room:rule.room,precheck:{tool:{...f.check,tool}}}),/read-only|approval/);
  await f.sample(42);const execute=runtime.routines['options'].execute!;let admitted=false;runtime.routines['options'].execute=async(...values)=>{const result=await execute(...values);admitted=true;await sleep(60000,undefined,{signal:values[1]});return result;};await until(async()=>f.clock.waitingAt(start+2*step),Boolean);f.clock.advanceTo(start+2*step);await until(async()=>admitted,Boolean);const approval=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;
  await runtime.routines.pause(rule.id,{expectedRevision:1,requestId:'pause-app-admission'});await f.restart();runtime=f.runtime();const restored=(await runtime.roomWorkflowApprovals(room.id))[0]!;assert.equal(restored.digest,approval.digest);assert.match(restored.prompt,/requested/);assert.equal(reads,0);await runtime.routines.resume(rule.id,{expectedRevision:1,requestId:'resume-app-watch'});await runtime.decideRoomWorkflow(room.id,restored.turnId,restored.id,'approve',restored.digest);await until(()=>runtime.roomDetails(room.id),view=>view.messages.some(message=>message.text==='Original app workflow delivered.'));assert.equal(await readFile(join(f.workspace,'app-workflow.txt'),'utf8'),'Original app value 42');assert.equal(reads,1);assert.equal((await f.tick(rule.id,3))!.precheck!.status,'unchanged');assert.equal((await runtime.roomDetails(room.id)).messages.filter(message=>message.role==='user').length,1);
  await f.sample(43);const original=runtime.routines['options'].execute!;runtime.routines['options'].execute=async(...values)=>{await runtime.mcp.setApproval('app',['read','approved'],f.check.revision);return original(...values);};const denied=await f.tick(rule.id,4);assert.equal(denied!.status,'failed');assert.match(denied!.detail??'',/approval/);assert.equal(reads,1);
  runtime.routines['options'].execute=original;await runtime.mcp.setApproval('app',['approved'],f.check.revision);await runtime.mcp.setProjectTools(f.workspace,[]);assert.deepEqual((await runtime.mcp.watchCatalogue(f.workspace)).tools,[]);const calls=await readFile(f.calls,'utf8');assert.equal((await f.tick(rule.id,5))!.status,'failed');assert.equal(await readFile(f.calls,'utf8'),calls);assert.equal(reads,1);
});

test('application-change notifications retain failed samples and never inject response bodies while source errors and invalid configuration remain visible',async t=>{
  const f=await fixture(t,()=>assert.fail('Application watch notifications must not need a model.')),runtime=f.runtime();
  const input={action:'notify' as const,workspace:f.workspace,objective:'Original application data changed.',schedule,precheck:{tool:f.check}};
  for(const watch of [{...f.check,track:[]},{...f.check,track:['id','id']},{...f.check,track:['id', 'x'.repeat(81)]},{...f.check,headers:{}},{...f.check,arguments:{filter:'x'.repeat(16001)}}])await assert.rejects(runtime.routines.create({...input,precheck:{tool:watch}}));
  await assert.rejects(runtime.routines.create({...input,schedule:{kind:'once',at:'2099-01-01T09:00:00Z'}}),/recurring/);
  const rule=await runtime.routines.create(input);assert.equal((await f.tick(rule.id,1))!.precheck!.status,'baseline');assert.equal((await runtime.notifications()).length,0);
  await f.sample(42,1,true,true);const failure=await f.tick(rule.id,2);assert.equal(failure!.status,'failed');assert.doesNotMatch(failure!.detail??'',/UNTRUSTED_APP_TEXT/);
  await f.sample(42,1,false,true);assert.equal((await f.tick(rule.id,3))!.status,'notified');assert.equal((await runtime.notifications()).length,1);assert.equal((await runtime.notifications())[0]!.detail,input.objective);await f.sample(42,2,false,true);assert.equal((await f.tick(rule.id,4))!.precheck!.status,'unchanged');assert.equal((await runtime.notifications()).length,1);assert.doesNotMatch(JSON.stringify(await runtime.routines.history(rule.id)),/UNTRUSTED_APP_TEXT/);
});
