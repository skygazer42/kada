import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:net';
import { mkdir,readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall } from '@earendil-works/pi-ai';
import { serve } from '../src/server.js';
import { createClient } from '../src/client.js';
import { scriptedFixture,until } from './helpers.js';

const budget={maxEstimatedCostUsd:1,maxDurationMs:30_000,maxTotalTokens:20_000};
test('page saves and reads the original routed definition, replays original edits and keeps an admitted approval on its fixed version',async t=>{
  let modelCalls=0;
  const f=await scriptedFixture(context=>{
    modelCalls++;const input=JSON.parse(String(context.messages.findLast(message=>message.role==='user')?.content));assert(!JSON.stringify(input).includes('ANNOTATION_NO_EXEC_73'));
    if(input.workflow.step===0)return fauxAssistantMessage('{"total":0,"approved":true}');
    assert.equal(input.workflow.revision,1);assert.equal(input.workflow.step,2);assert(input.message.startsWith('V1'));
    return context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).some(message=>message.role==='toolResult')?fauxAssistantMessage('Original graph workflow completed.'):
      fauxAssistantMessage(fauxToolCall('write',{path:'graph-result.txt',content:'Original graph result 42.'}),{stopReason:'toolUse'});
  });
  const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));const port=(socket.address() as {port:number}).port;await new Promise<void>(resolve=>socket.close(()=>resolve()));
  const settings={...f.settings,port},server=await serve(settings,{models:f.models}),runtime=server.runtime,client=createClient(settings),base='http://127.0.0.1:'+port;
  t.after(async()=>{await server.close();await f.close();});
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Extractor',instructions:'Extract only the requested input.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write only the original result.',tools:['write']});
  const room=await runtime.createRoom({workspace:f.workspace,title:'Original graph team',members:[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}))});
  const foreign=join(f.directory,'foreign');await mkdir(foreign);const c=await runtime.assistants.create({workspace:foreign,name:'Other',instructions:'Read.',tools:[]}),d=await runtime.assistants.create({workspace:foreign,name:'Other 2',instructions:'Read.',tools:[]});
  const other=await runtime.createRoom({workspace:foreign,title:'Other root',members:[c,d].map(({id,revision})=>({id,revision}))});
  const link=await client.request<{url:string}>('/v1/assistant-rooms/browser-link','POST',{workspace:f.workspace});
  const response=await fetch(base+'/assistant-teams/session',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({ticket:new URL(link.url).hash.slice(1)})});
  const {token}=await response.json() as {token:string};
  const request=(path:string,method='GET',body?:unknown)=>fetch(base+'/assistant-teams'+path,{method,headers:{Authorization:'Bearer '+token,Origin:base,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const path='/teams/'+room.id+'/workflows';
  const canvas={positions:[{x:-100,y:30},{x:400,y:180},{x:60,y:400}],viewport:{x:10,y:20,zoom:0.85},annotations:[{id:'note-original',type:'note',text:'ANNOTATION_NO_EXEC_73',x:700,y:50,width:240,height:240}]};
  const input={requestId:'save-graph',id:'graph',revision:0,room_revision:1,title:'Original graph',context:true,maxVisits:3,canvas,steps:[
    {memberId:a.id,title:'Extract',instructions:'Extract original {{input.record}}.',when:{target:'steps.0.json.total',operator:'equals',value:'0',onTrue:1,onFalse:null}},
    {type:'approval',title:'Review',prompt:'Approve {{input.record}} with total {{steps.0.json.total}}?',timeoutMinutes:1,onApprove:2,onReject:null},
    {memberId:b.id,title:'Write',instructions:'V1 write the original {{input.record}}.',next:null}]};
  const saved=await request(path,'POST',input);assert.equal(saved.status,201);const original=await saved.json();
  assert.equal(original.revision,1);assert.equal(modelCalls,0);assert.equal((await runtime.roomDetails(room.id)).messages.length,0);
  assert.deepEqual((await (await request(path+'/graph')).json()).steps,input.steps);
  assert.deepEqual((await (await request(path+'/graph')).json()).canvas,canvas);
  assert.equal((await request('/teams/'+other.id+'/workflows','POST',input)).status,404);
  for(const bad of [{...input,requestId:'unknown',unexpected:true},{...input,requestId:'wrong-room',room_revision:99},{...input,requestId:'mixed',steps:[{...input.steps[1],memberId:a.id}]},
    {...input,requestId:'deleted-target',steps:[{...input.steps[0],when:{...input.steps[0]!.when,onTrue:'missing'}},input.steps[1],input.steps[2]]},
    {...input,requestId:'bad-path',steps:[{...input.steps[0],when:{...input.steps[0]!.when,target:'environment.secret'}},input.steps[1],input.steps[2]]},
    {...input,requestId:'wrong-canvas-count',canvas:{...canvas,positions:[canvas.positions[0]]}},
    {...input,requestId:'duplicate-annotation',canvas:{...canvas,annotations:[canvas.annotations[0],canvas.annotations[0]]}},
    {...input,requestId:'large-note',canvas:{...canvas,annotations:[{...canvas.annotations[0],width:1600}]}}]) {
    assert((await request(path,'POST',bad)).status>=400);
  }
  const work={requestId:'graph-run',revision:1,memberId:a.id,message:'Original graph input.',workflow:{id:'graph',revision:1},input:{record:'record 42'},budget};
  assert.equal((await request('/teams/'+room.id+'/work','POST',work)).status,200);
  const approval=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;assert.match(approval.prompt,/record 42/);
  const edit={...input,requestId:'edit-graph',revision:1,title:'Future graph',steps:input.steps.map((step,index)=>index===2?{...step,instructions:'V2 future {{input.record}}.'}:step)};
  const updated=await request(path,'POST',edit);assert.equal(updated.status,200);assert.equal((await updated.json()).revision,2);
  await runtime.decideRoomWorkflow(room.id,approval.turnId,approval.id,'approve',approval.digest);
  await until(async()=> (await request('/teams/'+room.id)).json(),view=>view.runs.some((run:{status:string})=>run.status==='answered'));
  assert.equal(await readFile(join(f.workspace,'graph-result.txt'),'utf8'),'Original graph result 42.');
  await runtime.updateRoom(room.id,{revision:1,title:'Later group name'});
  assert.deepEqual(await (await request(path,'POST',input)).json(),original);
  assert.equal((await (await request(path,'POST',edit)).json()).revision,2);
  assert.equal((await request(path,'POST',{...input,title:'Different original save'})).status,409);
  assert.equal((await request(path,'POST',{...edit,requestId:'stale',title:'Stale save'})).status,409);
  assert.equal((await (await request(path+'/graph')).json()).revision,2);
  const {canvas:omitted,...legacy}=edit;
  const preserved=await request(path,'POST',{...legacy,requestId:'edit-without-canvas',revision:2,room_revision:2});
  assert.equal(preserved.status,200);assert.deepEqual((await preserved.json()).canvas,canvas);
});
