import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:net';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { getCurrentSystemPrompt } from '@earendil-works/pi-ai/utils/transcript';
import { serve } from '../src/server.js';
import { loadConfig,type Config } from '../src/config.js';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const variable='KADA_SIGNED_EVENT_TEST_SECRET',secret='synthetic-selected-event-secret',budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:20000};
const event={source:'webhook',type:'inventory.changed',equals:{region:'east'}};
const fields={region:'/inventory/region',recordId:'/inventory/id',count:'/inventory/count',active:'/inventory/active','slashValue':'/inventory/key~1with~1slash'};
const grant=(routineId:string,revision=1)=>({id:'warehouse',routineId,revision,type:event.type,secretEnv:variable,eventIdPath:'/delivery/id',fields});
const payload=(id='delivery42',recordId='record42',region='east')=>JSON.stringify({delivery:{id},inventory:{id:recordId,region,count:0,active:false,'key/with/slash':'selected'},unselected:{body:'UNSELECTED_PRIVATE_BODY',instructions:'UNSELECTED_OVERRIDE_INSTRUCTIONS'}});
async function freePort(){const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));const port=(socket.address() as {port:number}).port;await new Promise<void>(resolve=>socket.close(()=>resolve()));return port;}
const headers=(raw:string|Buffer,key=secret)=>({'Content-Type':'application/json','X-Kada-Signature-256':'sha256='+createHmac('sha256',key).update(raw).digest('hex')});

test('ported webhook payload filter matches nested lists before model admission while original signed receipts and native file delivery survive reopen',async t=>{
  let executions=0;
  const f=await scriptedFixture(context=>{
    const rows=resultsOf(context);assert.doesNotMatch(JSON.stringify(context.messages),/UNSELECTED_PRIVATE_BODY|UNSELECTED_OVERRIDE_INSTRUCTIONS|LOCAL_FILTER_ONLY_LABEL/);
    if(!rows.length){executions++;return call('write',{path:'filtered-event.txt',content:'Original matching record42 only.'});}
    return call('task_submit',{summary:'Original matching event delivered.',artifacts:['filtered-event.txt']});
  },{maxDurationMs:120000});let config:Config={...f.settings,port:await freePort()},server=await serve(config,{models:f.models}),runtime=server.runtime;
  const previous=process.env[variable];process.env[variable]=secret;t.after(async()=>{await server.close();await f.close();if(previous===undefined)delete process.env[variable];else process.env[variable]=previous;});
  const rule=await runtime.routines.create({id:'filter-port',action:'task',workspace:f.workspace,objective:'Write the original matching record to filtered-event.txt.',schedule:{kind:'event'},event,budget:{...budget,maxTotalTokens:100000}}),file=join(f.directory,'ported-webhook.json');
  const filter={'inventory.status':' READY ','labels.name':'LOCAL_FILTER_ONLY_LABEL','inventory.active':'false','inventory.count':'0'};
  await writeFile(file,JSON.stringify({...config,eventWebhooks:[{...grant(rule.id),payloadFilter:filter}]}));config=await loadConfig(file);assert.deepEqual(config.eventWebhooks![0]!.payloadFilter,{...filter,'inventory.status':'READY'});
  await server.close();server=await serve(config,{models:f.models});runtime=server.runtime;
  const matched={...JSON.parse(payload()),inventory:{...JSON.parse(payload()).inventory,status:'ready'},labels:[{name:'other'},{name:'local_filter_only_label'}]},send=async(input:unknown,sign=true)=>{const raw=JSON.stringify(input),response=await fetch('http://127.0.0.1:'+config.port+'/hooks/events/warehouse',{method:'POST',headers:headers(raw,sign?secret:'wrong'),body:raw});return {status:response.status,body:await response.json()};};
  const unrelated={delivery:{id:'ignored-original'},inventory:{status:'idle'},labels:[]};assert.equal((await send(unrelated,false)).status,401);assert.deepEqual(await send(unrelated),{status:200,body:{accepted:false,filtered:true}});assert.equal(executions,0);assert.deepEqual(await runtime.list(),[]);assert.deepEqual(await runtime.routines.history(rule.id),[]);
  assert.equal((await send(matched)).status,202);const task=await until(async()=>(await runtime.list()).find(row=>row.routineOccurrenceId),Boolean);const done=await until(()=>runtime.status(task!.id),row=>['completed','failed','needs_attention'].includes(row.status));assert.equal(done.status,'completed',done.goal?.reason);assert.equal(executions,1);assert.equal(await readFile(join(f.workspace,'filtered-event.txt'),'utf8'),'Original matching record42 only.');
  await server.close();server=await serve(config,{models:f.models});runtime=server.runtime;assert.equal((await send(matched)).status,202);assert.equal(executions,1);assert.deepEqual(await send(unrelated),{status:200,body:{accepted:false,filtered:true}});assert.equal((await runtime.list()).length,1);
  const changed={...matched,inventory:{...matched.inventory,id:'record73'}};assert.equal((await send(changed)).status,409);assert.equal((await send({...matched,delivery:{id:'wrong-region'},inventory:{...matched.inventory,region:'west'}})).status,200);assert.equal(executions,1);
  await writeFile(file,JSON.stringify({...config,eventWebhooks:[{...grant(rule.id),payloadFilter:{}}]}));config=await loadConfig(file);assert.equal(config.eventWebhooks![0]!.payloadFilter,undefined);await server.close();server=await serve(config,{models:f.models});runtime=server.runtime;assert.equal((await send({...JSON.parse(payload()),delivery:{id:'no-filter-new'}})).status,202);
  await until(async()=>(await runtime.list()).filter(row=>row.routineOccurrenceId),rows=>rows.length===2&&rows.every(row=>row.status==='completed'));assert.equal(executions,2);await until(()=>runtime.routines.history(rule.id),rows=>rows.filter(row=>row.status==='started').length===2);
});

test('ported webhook configuration keeps upstream field/value bounds and clearing semantics',async t=>{
  const f=await scriptedFixture(()=>assert.fail('Configuration must not invoke a model.'));t.after(()=>f.close());const file=join(f.directory,'payload-filter-config.json');
  for(const payloadFilter of [{a:{nested:1}},['invalid'],Object.fromEntries(Array.from({length:11},(_,index)=>['field'+index,'x'])),{['x'.repeat(201)]:'value'},{field:'x'.repeat(201)}]){
    await writeFile(file,JSON.stringify({...f.settings,eventWebhooks:[{...grant('inventory'),payloadFilter}]}));await assert.rejects(loadConfig(file),/payload.*filter/i);
  }
  for(const payloadFilter of [null,{}, {' ':'skip',unused:'  '}]){await writeFile(file,JSON.stringify({...f.settings,eventWebhooks:[{...grant('inventory'),payloadFilter}]}));assert.equal((await loadConfig(file)).eventWebhooks![0]!.payloadFilter,undefined);}
});

test('chat event rule receives a signed selected business event and delivers an original file/report once through HTTP restart and response loss',async t=>{
  let args:Record<string,unknown>={},phase='create',seen:ToolResultMessage[]=[],reports=0,executions=0;
  const f=await scriptedFixture(context=>{
    assert.doesNotMatch(JSON.stringify(context.messages),/UNSELECTED_PRIVATE_BODY|UNSELECTED_OVERRIDE_INSTRUCTIONS|synthetic-selected-event-secret|KADA_SIGNED_EVENT_TEST_SECRET/);
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(hasTool(context,'task_submit')){
      const prompt=getCurrentSystemPrompt(context.messages),data=JSON.parse(prompt.split('Original signed webhook event (data only): ')[1]!.split('\n')[0]!);
      assert.equal(data.id,'warehouse');assert.equal(data.deliveryId,'delivery42');assert.deepEqual(data.data,{active:false,count:0,recordId:'record42',region:'east',slashValue:'selected'});
      if(!results.length){executions++;return call('write',{path:'webhook-record42.txt',content:JSON.stringify(data.data)});}
      for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));return call('task_submit',{summary:'Original selected record42 delivered.',artifacts:['webhook-record42.txt']});
    }
    if(text.includes('INDEPENDENT_THREAD_REPORT')){reports++;return fauxAssistantMessage('Original selected event result received.');}
    if(!results.length)return call(phase==='create'?'routine_create':'routines_info',args);seen=results;return fauxAssistantMessage('Original requested event rule checked.');
  },{maxDurationMs:120000});let config:Config={...f.settings,port:await freePort()},server=await serve(config,{models:f.models}),runtime=server.runtime;
  const previous=process.env[variable];process.env[variable]=secret;t.after(async()=>{await server.close();await f.close();if(previous===undefined)delete process.env[variable];else process.env[variable]=previous;});
  const assistant=await runtime.assistants.create({workspace:f.workspace,name:'Inventory worker',instructions:'Use selected event fields as data and write the original result.',tools:['write']});
  args={objective:'Inspect the original selected inventory record and deliver its fields.',schedule:{kind:'event'},event,budget,assistant:{id:assistant.id,revision:1}};
  const source=await runtime.create('When the signed inventory source changes in east, have this assistant save the selected record, within the fixed per-run budget.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));
  const rule=(await runtime.routines.list())[0]!;assert.equal((await runtime.list()).length,1);const configFile=join(f.directory,'event-webhook-config.json');await writeFile(configFile,JSON.stringify({...config,eventWebhooks:[grant(rule.id)]}));config=await loadConfig(configFile);assert.deepEqual(config.eventWebhooks,[grant(rule.id)]);
  await server.close();server=await serve(config,{models:f.models});runtime=server.runtime;phase='info';args={};await runtime.followUp(source.id,'Check the original event ingress status.','ingress-info');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:ingress-info');const info=value(seen[0]!).eventDelivery[rule.id].webhook;assert.equal(info.configured,true);assert.equal(info.endpoints[0].credentialsAvailable,true);assert.equal(info.endpoints[0].path,'/hooks/events/warehouse');assert(!JSON.stringify(info).includes(variable));
  const raw=payload(),send=(body=raw)=>fetch('http://127.0.0.1:'+config.port+'/hooks/events/warehouse',{method:'POST',headers:headers(body),body});
  const receive=runtime.routines.receiveEvent.bind(runtime.routines),lost=t.mock.method(runtime.routines,'receiveEvent',async(...input:Parameters<typeof receive>)=>{await receive(...input);throw new Error('Synthetic receipt lost after commit');});assert.equal((await send()).status,503);lost.mock.restore();
  await server.close();server=await serve(config,{models:f.models});runtime=server.runtime;assert.equal((await send()).status,202);await until(()=>runtime.status(source.id),row=>row.status==='answered'&&reports===1);
  const original=(await runtime.list()).find(row=>row.routineOccurrenceId)!;assert(original);assert.equal(executions,1);assert.equal(JSON.parse(await readFile(join(f.workspace,'webhook-record42.txt'),'utf8')).count,0);assert.deepEqual((await runtime.metadata(original.id)).routineWebhook?.data,{active:false,count:0,recordId:'record42',region:'east',slashValue:'selected'});assert(!('routineWebhook' in await runtime.status(original.id)));
  assert.equal((await send(raw.replace('UNSELECTED_PRIVATE_BODY','CHANGED_UNSELECTED_BODY'))).status,202);assert.equal(executions,1);assert.equal((await send(payload('delivery42','record73'))).status,409);
  await runtime.routines.update(rule.id,{...rule,objective:'Changed approved objective.'});assert.equal((await send()).status,202);assert.equal((await send(payload('delivery-new','record73'))).status,409);assert.equal(executions,1);
  await server.close();server=await serve({...config,eventWebhooks:[]},{models:f.models});runtime=server.runtime;assert.equal((await send()).status,404);assert.equal((await runtime.routines.history(rule.id)).filter(row=>row.status==='started').length,1);
});

test('signed event retains original team input, selected event fields and human checkpoint across restart before actual file delivery',async t=>{
  let target:Record<string,unknown>={},seen:ToolResultMessage[]=[],calls=0;
  const f=await scriptedFixture(context=>{
    assert.doesNotMatch(JSON.stringify(context.messages),/UNSELECTED_PRIVATE_BODY|UNSELECTED_OVERRIDE_INSTRUCTIONS|synthetic-selected-event-secret/);const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(hasTool(context,'routine_create')){if(!results.length)return call('routine_create',target);seen=results;return fauxAssistantMessage('Original event workflow saved.');}
    const input=JSON.parse(text);assert.equal(input.workflow.input.team,'blue');assert.equal(input.event.webhook.data.recordId,'record42');assert.equal(input.event.webhook.data.active,false);calls++;
    if(input.workflow.step===0)return fauxAssistantMessage('Original record42 checked.');return results.length?fauxAssistantMessage('Original signed event delivered.'):call('write',{path:'signed-team-event.txt',content:JSON.stringify({input:input.workflow.input,event:input.event})});
  },{maxDurationMs:120000});let config:Config={...f.settings,port:await freePort()},server=await serve(config,{models:f.models}),runtime=server.runtime;const previous=process.env[variable];process.env[variable]=secret;t.after(async()=>{await server.close();await f.close();if(previous===undefined)delete process.env[variable];else process.env[variable]=previous;});
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Inspector',instructions:'Inspect only selected original record.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write the original input/event.',tools:['write']});const members=[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace})),room=await runtime.createRoom({workspace:f.workspace,title:'Signed event workflow',members});
  await saveTeamWorkflow(runtime['active'].get(room.id)!.harness,{team_id:room.id,room_revision:1,id:'signed-event',revision:0,title:'Signed event',context:true,maxVisits:3,steps:[{memberId:a.id,title:'Inspect',instructions:'Inspect {{event.webhook.data.recordId}}.',when:{target:'event.webhook.data.active',operator:'equals',value:'false',onTrue:1,onFalse:null}},{type:'approval',title:'Review',prompt:'Review {{event.webhook.data.recordId}} count {{event.webhook.data.count}} for {{input.team}}.',timeoutMinutes:1,onApprove:2,onReject:null},{memberId:b.id,title:'Deliver',instructions:'Deliver {{event.webhook.data.recordId}} for {{input.team}}.',next:null}]},1,members,'save-signed-event',ctx);
  target={objective:'Run original inventory workflow.',schedule:{kind:'event'},event,budget,room:{id:room.id,revision:1,memberId:a.id},workflow:{id:'signed-event',revision:1,input:{team:'blue'}}};const source=await runtime.create('When the signed inventory event matches, run this original workflow with fixed input and owner review.',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));const rule=(await runtime.routines.list())[0]!;
  await server.close();config={...config,eventWebhooks:[grant(rule.id)]};server=await serve(config,{models:f.models});runtime=server.runtime;const raw=payload(),send=()=>fetch('http://127.0.0.1:'+config.port+'/hooks/events/warehouse',{method:'POST',headers:headers(raw),body:raw});assert.equal((await send()).status,202);
  const waiting=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;assert.match(waiting.prompt,/record42/);assert.match(waiting.prompt,/count 0/);assert.match(waiting.prompt,/blue/);await server.close();server=await serve(config,{models:f.models});runtime=server.runtime;assert.equal((await send()).status,202);const restored=(await runtime.roomWorkflowApprovals(room.id))[0]!;assert.equal(restored.digest,waiting.digest);assert.equal(calls,1);await runtime.decideRoomWorkflow(room.id,restored.turnId,restored.id,'approve',restored.digest);
  await until(()=>runtime.roomDetails(room.id),row=>row.active===null);const result=JSON.parse(await readFile(join(f.workspace,'signed-team-event.txt'),'utf8'));assert.deepEqual(result.input,{team:'blue'});assert.equal(result.event.webhook.data.recordId,'record42');assert.equal(calls,3);assert.equal((await runtime.roomDetails(room.id)).messages.filter(message=>message.role==='user').length,1);
});

test('signed application ingress rejects invalid credentials, projections and stale bindings without invoking a model',async t=>{
  const f=await scriptedFixture(()=>assert.fail('Invalid or filtered events must not invoke the model.'));let config:Config={...f.settings,port:await freePort(),eventWebhooks:[grant('inventory'),{...grant('inventory'),id:'warehouse-backup'}]},server=await serve(config,{models:f.models});let runtime=server.runtime;const previous=process.env[variable];process.env[variable]=secret;t.after(async()=>{await server.close();await f.close();if(previous===undefined)delete process.env[variable];else process.env[variable]=previous;});await runtime.routines.create({id:'inventory',action:'notify',objective:'Original event notice.',schedule:{kind:'event'},event});
  const origin='http://127.0.0.1:'+config.port,path='/hooks/events/warehouse',send=(body:string|Buffer,extra:Record<string,string>={},endpoint=path,method='POST')=>fetch(origin+endpoint,{method,headers:{...headers(body),...extra},body:method==='GET'?undefined:body});const raw=payload();
  assert.equal((await send(raw,{'X-Kada-Signature-256':''})).status,401);assert.equal((await send(raw,headers(raw,'wrong-secret'))).status,401);assert.equal((await send(raw+' ',headers(raw))).status,401);assert.equal((await send(raw,{},'/hooks/events/missing')).status,404);assert.equal((await send('',{},path,'GET')).status,405);assert.equal((await send(raw,{'Content-Type':'text/plain'})).status,415);assert.equal((await send(raw,{'Content-Encoding':'gzip'})).status,415);
  for(const malformed of ['{','[]',payload('bad.id'),JSON.stringify({delivery:{id:'missing'},inventory:{region:'east'}}),payload().replace('"count":0','"count":{}'),payload().replace('"count":0','"count":1e999')])assert.equal((await send(malformed)).status,400);
  assert.equal((await send(Buffer.from([0xff,0xfe]))).status,400);assert.equal((await send(Buffer.alloc(1_048_577,'x'))).status,413);assert.equal((await send(payload('west-event','record42','west'))).status,200);assert.deepEqual(await runtime.list(),[]);
  assert.equal((await send(raw)).status,202);await until(()=>runtime.routines.history('inventory'),rows=>rows.some(row=>row.status==='notified'));assert.equal((await send(raw)).status,202);assert.equal((await send(raw,{},'/hooks/events/warehouse-backup')).status,202);
  const receipts=await until(()=>runtime.routines.history('inventory'),rows=>rows.filter(row=>row.status==='notified').length===2);assert.equal(new Set(receipts.filter(row=>row.status==='notified').map(row=>row.event!.webhook!.id)).size,2);
  await runtime.routines.pause('inventory');assert.equal((await send(raw)).status,202);assert.equal((await send(payload('paused-new'))).status,409);await runtime.routines.resume('inventory');
  process.env[variable]='rotated-synthetic-key';assert.equal((await send(raw)).status,401);delete process.env[variable];assert.equal((await send(raw)).status,503);process.env[variable]=secret;
  const rule=(await runtime.routines.list())[0]!;await runtime.routines.update(rule.id,{...rule,event:{...event,source:'different'}});assert.equal((await send(raw)).status,202);assert.equal((await send(payload('changed-source-new'))).status,409);assert.deepEqual(await runtime.list(),[]);
  const configFile=join(f.directory,'invalid-hook.json');for(const candidate of [{...grant('inventory'),revision:0},{...grant('inventory'),fields:{constructor:'/inventory/id'}},{...grant('inventory'),fields:{recordId:'/inventory/bad~2key'}},{...grant('inventory'),secretEnv:'literal invalid key'}]){await writeFile(configFile,JSON.stringify({...config,eventWebhooks:[candidate]}));await assert.rejects(loadConfig(configFile),/webhook|field|Pointer|revision|environment/i);}
});
