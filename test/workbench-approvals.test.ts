import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:net';
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall } from '@earendil-works/pi-ai';
import { serve } from '../src/server.js';
import { createClient } from '../src/client.js';
import { hasTool,scriptedFixture,until } from './helpers.js';
import { createServer as createHttpServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { VERSION } from '../src/version.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:50000};
const script=`const fs=require('node:fs');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(r.id===undefined)return;let result;if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'ui-approval',version:'1'},capabilities:{tools:{}}};if(r.method==='tools/list')result={tools:[{name:'append',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']}}]};if(r.method==='tools/call'){fs.appendFileSync(process.argv[1],r.params.arguments.text);result={content:[{type:'text',text:'Original UI action completed.'}]};}console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;

for(const mode of ['root','source'] as const)test(`workspace workbench ${mode} approval uses the original digest and action without daemon authority`,async t=>{
  let action='';
  const f=await scriptedFixture(context=>{
    if(!JSON.stringify(context.messages.filter(message=>message.role==='system')).includes('UI_ACTION_WORKER'))return fauxAssistantMessage('Original source ready.');
    if(hasTool(context,'task_prepare'))return call('task_prepare',{outcome:'Report a reviewed application action.',deliverables:['ui-result.txt'],inputs:[],scope:['Synthetic workspace app'],assumptions:[],questions:[],budget,criteria:[{text:'Deliver the actual original action outcome.',method:'inspect'}]});
    if(!context.messages.some(message=>message.role==='assistant'&&message.content.some(part=>part.type==='toolCall'&&part.name===action)))return call(action,{text:'original-ui-once'});
    if(!context.messages.some(message=>message.role==='toolResult'&&message.toolName==='write'))return call('write',{path:'ui-result.txt',content:'Original reviewed action returned.'});
    return call('task_submit',{summary:'Original UI approval work delivered.',artifacts:['ui-result.txt'],criteria:[{id:1,status:'passed',evidence:'Original action result saved.'}]});
  },{maxDurationMs:120000});
  const effects=join(f.directory,'ui-effects.txt');await f.runtime.mcp.configure({id:'uiapp',transport:'stdio',command:process.execPath,args:['-e',script,effects]});const checked=await f.runtime.mcp.test('uiapp');await f.runtime.mcp.enable('uiapp',['append'],checked.revision);await f.runtime.mcp.setApproval('uiapp',['append'],checked.revision);action=(await f.runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_uiapp_'))!.name;
  const role=await f.runtime.assistants.create({workspace:f.workspace,name:'UI app worker',instructions:'UI_ACTION_WORKER',tools:[action,'write']});await f.runtime.close();const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const port=(socket.address() as {port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));const config={...f.settings,port},host=await serve(config,{models:f.models});t.after(async()=>{await host.close();await f.close();});const origin='http://127.0.0.1:'+port,owner=createClient(config);
  const parent=await host.runtime.create('Original workbench source.',f.workspace,[],{chat:true});await until(()=>host.runtime.status(parent.id),row=>row.status==='answered');
  const target=mode==='root'?await host.runtime.create('Review the original UI action.',f.workspace,[],{prepare:true,assistant:{id:role.id,revision:1},budget}):await host.runtime.startThread(parent.id,{title:'UI delegated action',message:'Review this original action.',requestId:'ui-app',assistant:{id:role.id,revision:1},budget,reportBack:true});
  const prepared=await until(()=>host.runtime.status(target.id),row=>row.status==='awaiting_confirmation');await host.runtime.confirm(target.id,prepared.goal!.brief!.revision,prepared.briefDigest!);
  await until(()=>host.runtime.status(target.id),row=>row.approvals.some(item=>item.status==='pending'));const selected=mode==='root'?target.id:parent.id;
  const actual=(await until(()=>host.runtime.approvals(selected),rows=>rows.some(item=>item.status==='pending'))).find(item=>item.status==='pending')!;
  const foreign=join(f.directory,'foreign-ui-project');await mkdir(foreign);const foreignRole=await host.runtime.assistants.create({workspace:foreign,name:'Other project worker',instructions:'UI_ACTION_WORKER',tools:[action,'write']});
  const foreignTask=await host.runtime.create('Original other-project action.',foreign,[],{prepare:true,assistant:{id:foreignRole.id,revision:1},budget}),foreignPlan=await until(()=>host.runtime.status(foreignTask.id),row=>row.status==='awaiting_confirmation');await host.runtime.confirm(foreignTask.id,foreignPlan.goal!.brief!.revision,foreignPlan.briefDigest!);
  const foreignApproval=(await until(()=>host.runtime.status(foreignTask.id),row=>row.approvals.some(item=>item.status==='pending'))).approvals.find(item=>item.status==='pending')!;
  const link=await owner.request<{url:string}>('/v1/workbench/link','POST',{workspace:f.workspace}),exchange=await fetch(origin+'/workbench/session',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({ticket:new URL(link.url).hash.slice(1)})}),{token}=await exchange.json() as {token:string};
  const get=(id:string)=>fetch(origin+'/workbench/threads/'+id,{headers:{authorization:'Bearer '+token}}),post=(id:string,approval:string,decision:string,digest:string,auth=token)=>fetch(origin+'/workbench/threads/'+id+'/approvals/'+approval+'/'+decision,{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer '+auth},body:JSON.stringify({digest})});
  const view=await (await get(selected)).json();assert(Array.isArray(view.approvals),'Workbench must expose its original scoped action approvals');assert.equal(view.approvals[0].id,actual.id);assert.deepEqual(view.approvals[0].arguments,{text:'original-ui-once'});await assert.rejects(readFile(effects),{code:'ENOENT'});
  assert.equal((await post(selected,actual.id,'allow',actual.digest,'invalid-session')).status,401);assert.equal((await post(selected,actual.id,'allow','0'.repeat(64))).status,409);assert.equal((await post(parent.id,mode==='root'?actual.id:'999999','allow',actual.digest)).status,404);
  assert.equal((await get(foreignTask.id)).status,404);assert.equal((await post(foreignTask.id,foreignApproval.id,'allow',foreignApproval.digest)).status,404);assert.equal((await host.runtime.status(foreignTask.id)).approvals[0]!.decision,undefined);
  assert.equal((await post(selected,actual.id,'allow',actual.digest)).status,200);assert.equal((await post(selected,actual.id,'allow',actual.digest)).status,200);
  const done=await until(()=>host.runtime.status(target.id),row=>row.status==='completed');assert.equal(await readFile(effects,'utf8'),'original-ui-once');assert.equal(await readFile(join(f.workspace,'ui-result.txt'),'utf8'),'Original reviewed action returned.');assert.equal(done.approvals[0]!.status,'completed');
  assert.equal((await post(selected,actual.id,'deny',actual.digest)).status,409);assert.equal((await get(selected)).status,200);
});

test('workbench CLI refuses an older same-version backend before issuing a link',async t=>{
  const f=await scriptedFixture(()=>fauxAssistantMessage('Unused.'));await f.runtime.close();let writes=0;
  const old=createHttpServer((req,res)=>{if(req.method!=='GET')writes++;res.setHeader('content-type','application/json').end(JSON.stringify({status:'ok',version:VERSION,capabilities:['ordinary-chat','desktop-workbench','workbench-approvals','workbench-queue','workbench-queue-edit']}));});
  await new Promise<void>(done=>old.listen(0,'127.0.0.1',done));t.after(async()=>{await new Promise<void>(done=>old.close(()=>done()));await f.close();});
  const config={...f.settings,port:(old.address() as {port:number}).port},file=join(f.directory,'older-workbench-config.json');await writeFile(file,JSON.stringify(config));await writeFile(join(f.directory,'token'),'synthetic-workbench-owner-token');
  await assert.rejects(promisify(execFile)(process.execPath,['--import','tsx','src/cli.ts','workbench','--workspace',f.workspace,'--config',file]),/工作台动作审批|后台版本/);assert.equal(writes,0);
});
