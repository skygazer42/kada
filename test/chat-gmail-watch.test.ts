import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { atomicJson } from '../src/util.js';
import { fakeRoutineClock,hasTool,scriptedFixture,until } from './helpers.js';

const start=Date.UTC(2026,10,28,12),step=300000,query='in:inbox from:receipts@example.invalid';
const schedule={kind:'interval' as const,anchorAt:new Date(start+step).toISOString(),everyMinutes:5},budget={maxEstimatedCostUsd:1,maxDurationMs:30000,maxTotalTokens:20000};
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const service=String.raw`const fs=require('node:fs'),crypto=require('node:crypto');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
const r=JSON.parse(line);if(r.id===undefined)return;const tools=['search_gmail_messages','get_gmail_message_content'].map(name=>({name,inputSchema:{type:'object'},annotations:{readOnlyHint:true}}));
let result={initialize:{protocolVersion:r.params?.protocolVersion,serverInfo:{name:'chat-watch-fixture',version:'1'},capabilities:{tools:{}}},'tools/list':{tools}}[r.method];
if(r.method==='tools/call'){const {name,arguments:a}=r.params,sample=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));let text,valid=a.user_google_email==='team@example.invalid';
fs.appendFileSync(process.argv[2],JSON.stringify({name,args:a})+'\n');
if(name==='search_gmail_messages'){valid&&=a.query===process.argv[3]&&a.include_headers===false;const ids=sample.ids; text=ids.length?'Found '+ids.length+" messages matching '"+a.query+"':\n\n📧 MESSAGES:\n"+ids.map((id,i)=>'  '+(i+1)+'. Message ID: '+id+'\n     Thread ID: thread-'+id).join('\n'):"No messages found for query: '"+a.query+"'";}
else{valid&&=sample.ids.includes(a.message_id);const body='Invoice '+a.message_id+' amount 42';text=JSON.stringify({message_id:a.message_id,body_format:'text',body,page_offset:0,next_offset:null,body_sha256:crypto.createHash('sha256').update(body).digest('hex'),complete:true});}
result={isError:!valid,content:[{type:'text',text:valid?text:'Invalid synthetic mailbox request'}]};}console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;

async function fixture(t:test.TestContext,respond:(context:TranscriptContext)=>ReturnType<typeof fauxAssistantMessage>){
  const clock=fakeRoutineClock(start),f=await scriptedFixture(respond,{},()=>[],{routineClock:clock});let runtime=f.runtime;
  t.after(async()=>{await runtime.close();await f.close();});
  const sampleFile=join(f.directory,'watch-sample.json'),calls=join(f.directory,'watch-calls.jsonl');await atomicJson(sampleFile,{ids:['old001']});await writeFile(calls,'');
  await runtime.mcp.configure({id:'mail',transport:'stdio',command:process.execPath,args:['-e',service,sampleFile,calls,query]});const {revision}=await runtime.mcp.test('mail');
  await runtime.mcp.enable('mail',['search_gmail_messages','get_gmail_message_content'],revision);await runtime.gmail.setSource(f.workspace,{id:'mail',revision,email:'team@example.invalid',allowAssistant:true});
  return {...f,clock,revision,calls,runtime:()=>runtime,sample:(ids:string[])=>atomicJson(sampleFile,{ids}),async restart(legacy?:string){const old=legacy?await runtime.metadata(legacy):undefined;await runtime.close();if(old){delete old.chatRoutineWatch;await writeFile(join(f.directory,'tasks',legacy!,'task.json'),JSON.stringify(old));}runtime=new LocalRuntime(f.settings,{models:f.models,routineClock:clock});await runtime.recover();},
    async tick(id:string,slot:number){const at=start+slot*step;await until(async()=>clock.waitingAt(at),Boolean);clock.advanceTo(at);return until(async()=> (await runtime.routines.history(id,true)).find(row=>row.scheduledAt===new Date(at).toISOString()&&row.status!=='claimed'),Boolean);}};
}

test('chat watches the bound inbox, skips its baseline and lets the selected assistant read only new originals and return an actual file',async t=>{
  let target:Record<string,unknown>={},tool='routine_create',args:Record<string,unknown>={},seen:ToolResultMessage[]=[],reports=0;
  const f=await fixture(t,context=>{
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(hasTool(context,'task_submit')){
      const reads=results.filter(result=>result.toolName==='project_gmail_read');
      if(!reads.length)return call('project_gmail_read',{id:'old001'});
      assert.equal(reads[0]!.isError,true);if(reads.length===1)return call('project_gmail_read',{id:'new042'});
      assert.equal(reads[1]!.isError,false,JSON.stringify(reads[1]));assert.match(JSON.stringify(reads[1]),/amount 42/);
      if(!results.some(result=>result.toolName==='write'))return call('write',{path:'invoice-watch.txt',content:'Original invoice new042: 42.'});
      return call('task_submit',{summary:'Processed original invoice new042: 42.',artifacts:['invoice-watch.txt']});
    }
    if(text.includes('INDEPENDENT_THREAD_REPORT')){if(!results.length)return call('routine_create',target);assert.equal(results[0]!.isError,true);reports++;return fauxAssistantMessage('Original invoice report received.');}
    if(!results.length)return call(tool,args);seen=results;return fauxAssistantMessage('Original watch change checked.');
  });
  const assistant=await f.runtime().assistants.create({workspace:f.workspace,name:'Invoice reader',instructions:'Read only original matched invoices and save their total.',tools:['project_gmail_read','write']});
  target=args={objective:'Read new matching invoices and write their total.',schedule,budget,assistant:{id:assistant.id,revision:1},precheck:{gmail:{query}}};
  const source=await f.runtime().create('每五分钟检查指定邮箱的新账单，每次最多 1 美元、30 秒，让账单助手保存金额。',f.workspace,[],{chat:true});await until(()=>f.runtime().status(source.id),row=>row.status==='answered');assert.equal(seen[0]?.isError,false,JSON.stringify(seen));
  const rule=(await f.runtime().routines.list())[0]!;assert(rule);assert.equal((await f.runtime().list()).length,1);
  tool='routines_info';args={};await f.runtime().followUp(source.id,'查看当前邮箱来源。','source');await until(()=>f.runtime().status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:source');assert.equal(value(seen[0]!).watchSources.gmail.email,'team@example.invalid');assert(!JSON.stringify(value(seen[0]!)).includes('stdio'));
  assert.equal((await f.tick(rule.id,1))!.precheck!.status,'baseline');assert.equal((await f.runtime().list()).length,1);
  await f.sample(['old001','new042']);await f.tick(rule.id,2);await until(()=>f.runtime().status(source.id),row=>row.threadReports.length===1&&reports===1);
  assert.equal(await readFile(join(f.workspace,'invoice-watch.txt'),'utf8'),'Original invoice new042: 42.');assert.equal((await f.runtime().routines.list()).length,1);
  const readCalls=(await readFile(f.calls,'utf8')).trim().split('\n').map(line=>JSON.parse(line)).filter(row=>row.name==='get_gmail_message_content');assert.deepEqual(readCalls.map(row=>row.args.message_id),['new042']);
  await f.restart();assert.equal((await f.tick(rule.id,3))!.precheck!.status,'unchanged');assert.equal((await f.runtime().list()).length,2);
  tool='routine_update';args={id:rule.id,revision:1,objective:'Revised future invoice work.'};await f.runtime().followUp(source.id,'只修改工作说明。','preserve');await until(()=>f.runtime().status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:preserve');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));assert.deepEqual((await f.runtime().routines.list())[0]!.precheck,{gmail:{query}});
  args={id:rule.id,revision:2,precheck:null};await f.runtime().followUp(source.id,'移除邮箱观察条件，保留原定时。','clear');await until(()=>f.runtime().status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:clear');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));assert.equal((await f.runtime().routines.list())[0]!.precheck,undefined);
  await f.restart(source.id);tool='routine_create';args=target;await f.runtime().followUp(source.id,'检查旧聊天观察参数。','legacy');await until(()=>f.runtime().status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy');assert.equal(seen[0]!.isError,true);assert.equal((await f.runtime().routines.list()).length,1);
});

test('new Gmail matches enter the original workflow with safe IDs, fixed input, owner approval and application reads across restart',async t=>{
  let args:Record<string,unknown>={},seen:ToolResultMessage[]=[],reads=0;
  const f=await fixture(t,context=>{
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(hasTool(context,'routine_create')){if(!results.length)return call('routine_create',args);seen=results;return fauxAssistantMessage('Original mail workflow scheduled.');}
    const input=JSON.parse(text);assert.deepEqual(input.event.gmail.messageIds,['new042']);assert.equal(input.event.source,'gmail');assert.equal(input.workflow.input.category,'invoice');
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(input.workflow.step===1){if(!results.length)return call('project_gmail_read',{id:input.event.gmail.messageIds[0]});reads++;assert.match(JSON.stringify(results[0]),/amount 42/);return fauxAssistantMessage('Original new042 invoice amount 42.');}
    return results.length?fauxAssistantMessage('Original watched workflow delivered.'):call('write',{path:'mail-workflow.txt',content:input.previousResult});
  });
  const a=await f.runtime().assistants.create({workspace:f.workspace,name:'Mailbox member',instructions:'Read the original invoice.',tools:['project_gmail_read']}),b=await f.runtime().assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write the original invoice result.',tools:['write']});
  const members=[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace})),room=await f.runtime().createRoom({workspace:f.workspace,title:'Invoice workflow team',members});
  await saveTeamWorkflow(f.runtime()['active'].get(room.id)!.harness,{team_id:room.id,room_revision:1,id:'invoice-review',revision:0,title:'Invoice review',context:true,maxVisits:3,steps:[
    {type:'approval',title:'Review original arrival',prompt:'Process {{event.gmail.messageIds.0}} as {{input.category}}?',timeoutMinutes:1,onApprove:1,onReject:null},
    {memberId:a.id,title:'Read',instructions:'Read original {{event.gmail.messageIds.0}}.',next:2},{memberId:b.id,title:'Deliver',instructions:'Save the original invoice result.',next:null}]},1,members,'save-mail-watch-flow',ctx);
  args={objective:'Process the original new invoice.',schedule,budget,precheck:{gmail:{query}},room:{id:room.id,revision:1,memberId:a.id},workflow:{id:'invoice-review',revision:1,input:{category:'invoice'}}};
  const source=await f.runtime().create('有新匹配账单时运行原团队流程，读取前由我逐次确认。',f.workspace,[],{chat:true});await until(()=>f.runtime().status(source.id),row=>row.status==='answered');assert.equal(seen[0]?.isError,false,JSON.stringify(seen));const rule=(await f.runtime().routines.list())[0]!;
  assert.equal((await f.tick(rule.id,1))!.precheck!.status,'baseline');await f.sample(['old001','new042']);await f.tick(rule.id,2);
  const approval=(await until(()=>f.runtime().roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;assert.match(approval.prompt,/new042/);assert.equal(reads,0);
  await f.restart();const restored=(await f.runtime().roomWorkflowApprovals(room.id))[0]!;assert.equal(restored.digest,approval.digest);
  await f.runtime().decideRoomWorkflow(room.id,restored.turnId,restored.id,'approve',restored.digest);await until(()=>f.runtime().routines.history(rule.id,true),rows=>rows.some(row=>row.roomStatus==='answered'));
  assert.equal(await readFile(join(f.workspace,'mail-workflow.txt'),'utf8'),'Original new042 invoice amount 42.');assert.equal(reads,1);assert.equal((await f.tick(rule.id,3))!.precheck!.status,'unchanged');assert.equal((await f.runtime().roomDetails(room.id)).messages.filter(message=>message.role==='user').length,1);
});

test('Gmail watch refuses missing sources and raw execution parameters and rechecks the mailbox before admitting matched work',async t=>{
  let args:Record<string,unknown>={},seen:ToolResultMessage[]=[],executions=0;
  const f=await fixture(t,context=>{if(hasTool(context,'task_submit')){executions++;return call('task_submit',{summary:'Unexpected old mailbox execution.',artifacts:[]});}const results=resultsOf(context);if(!results.length)return call('routine_create',args);seen=results;return fauxAssistantMessage('Original watch request checked.');});
  const runtime=f.runtime(),target={objective:'Read the approved new messages.',schedule,budget,precheck:{gmail:{query}}};
  await runtime.gmail.clearSource(f.workspace);args=target;const source=await runtime.create('只处理已绑定邮箱的新匹配邮件。',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]!.isError,true);assert.match(JSON.stringify(seen[0]),/mailbox.*first|read-only Gmail/i);assert.equal((await runtime.routines.list()).length,0);
  await runtime.gmail.setSource(f.workspace,{id:'mail',revision:f.revision,email:'team@example.invalid',allowAssistant:true});
  args={...target,precheck:{command:[process.execPath,'-e','throw new Error("must not execute")']}};await runtime.followUp(source.id,'拒绝未经此入口允许的执行参数。','reject-command');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:reject-command');assert.equal(seen[0]!.isError,true);assert.equal((await runtime.routines.list()).length,0);
  args={...target,schedule:{kind:'once',at:'2099-01-01T12:00:00Z'}};await runtime.followUp(source.id,'检查单次与 Gmail 观察不兼容。','reject-once');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:reject-once');assert.equal(seen[0]!.isError,true);
  args=target;await runtime.followUp(source.id,'保存原循环观察。','save-watch');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:save-watch');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));const rule=(await runtime.routines.list())[0]!;
  await f.tick(rule.id,1);await f.sample(['old001','new042']);
  const execute=runtime.routines['options'].execute!;
  runtime.routines['options'].execute=async(...values)=>{await runtime.gmail.setSource(f.workspace,{id:'mail',revision:f.revision,email:'replacement@example.invalid',allowAssistant:true});return execute(...values);};
  const receipt=await f.tick(rule.id,2);assert.equal(receipt!.status,'failed');assert.match(receipt!.detail??'',/mailbox changed/i);assert.deepEqual(receipt!.gmail,{messageIds:['new042']});assert.equal(executions,0);assert.equal((await runtime.list()).length,1);
});
