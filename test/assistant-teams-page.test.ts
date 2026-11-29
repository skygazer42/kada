import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:net';
import { mkdir,readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall } from '@earendil-works/pi-ai';
import { createClient } from '../src/client.js';
import { ComputerBridge } from '../src/computer.js';
import { serve } from '../src/server.js';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { scriptedFixture,until } from './helpers.js';

const budget={maxEstimatedCostUsd:1,maxDurationMs:30_000,maxTotalTokens:10000};
async function fixture(t:test.TestContext,browser?:ComputerBridge) {
  const f=await scriptedFixture(context=>{
    const text=String(context.messages.findLast(message=>message.role==='user')?.content),input=JSON.parse(text);
    const results=context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter(message=>message.role==='toolResult');
    if(input.type==='browser_step')return fauxAssistantMessage('Original browser step returned to the team.');
    if(input.message==='Use the original browser.') {
      const name=!results.some(result=>result.toolName==='computer_begin')?'computer_begin':!results.some(result=>result.toolName==='computer_0_agent_browser_snapshot')?'computer_0_agent_browser_snapshot':'computer_request_sign_in';
      return fauxAssistantMessage(fauxToolCall(name,name==='computer_request_sign_in'?{step:'login'}:{}),{stopReason:'toolUse'});
    }
    if(!results.length)return fauxAssistantMessage(fauxToolCall('write',{path:'page-result.txt',content:'Original team page result 42.'}),{stopReason:'toolUse'});
    if(results.length===1)return fauxAssistantMessage(fauxToolCall('room_attach_file',{path:'page-result.txt'}),{stopReason:'toolUse'});
    return fauxAssistantMessage('Original page result for '+(input.workflow?.input.record??input.message));
  },{},()=>[],browser?{browserProfiles:new Map([['page',browser]])}:{});
  const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));const port=(socket.address() as {port:number}).port;await new Promise<void>(resolve=>socket.close(()=>resolve()));
  const settings={...f.settings,port},server=await serve(settings,{models:f.models,...(browser?{browserProfiles:new Map([['page',browser]])}:{})}),client=createClient(settings),base='http://127.0.0.1:'+port;
  t.after(async()=>{await server.close();await f.close();});
  const link=await client.request<{url:string}>('/v1/assistant-rooms/browser-link','POST',{workspace:f.workspace});
  const ticket=new URL(link.url).hash.slice(1);
  assert.equal((await fetch(base+'/assistant-teams/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).status,403,'A browser session exchange requires its actual local Origin.');
  const exchange=await fetch(base+'/assistant-teams/session',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({ticket})});
  assert.equal(exchange.status,200);const {token}=await exchange.json() as {token:string};
  const request=async(path:string,method='GET',data?:unknown)=>fetch(base+'/assistant-teams'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(method==='GET'?{}:{Origin:base})},...(data===undefined?{}:{body:JSON.stringify(data)})});
  return {...f,server,client,base,request,token,ticket,link};
}

test('local team page scopes its session, creates and edits the original team and delivers real scoped work and attachments',async t=>{
  const f=await fixture(t),runtime=f.server.runtime,foreign=join(f.directory,'foreign');await mkdir(foreign);
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Local',instructions:'PRIVATE_INSTRUCTIONS_DO_NOT_LIST',tools:[]});
  const b=await runtime.assistants.create({workspace:foreign,name:'Writer',instructions:'Write the requested result.',tools:['write','room_attach_file']});
  const c=await runtime.assistants.create({workspace:foreign,name:'Foreign',instructions:'Read.',tools:[]});
  const other=await runtime.createRoom({workspace:foreign,title:'Other project',members:[b,c].map(({id,revision})=>({id,revision}))});
  const page=await fetch(f.base+'/assistant-teams');assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy')??'',/nonce-/);assert.match(await page.text(),/团队/);
  assert.equal((await fetch(f.base+'/assistant-teams/state')).status,401);
  assert.equal((await fetch(f.base+'/assistant-teams/session',{method:'POST',headers:{'Content-Type':'application/json',Origin:f.base},body:JSON.stringify({ticket:f.ticket})})).status,401);
  assert.equal((await fetch(f.base+'/assistant-teams/teams',{method:'POST',headers:{Authorization:'Bearer '+f.token,'Content-Type':'application/json'},body:JSON.stringify({requestId:'missing-origin',title:'No original origin',members:[]})})).status,403);
  assert.equal((await fetch(f.base+'/assistant-teams/state',{headers:{Authorization:'Bearer '+f.token,Origin:'https://external.invalid'}})).status,403);
  const state=await (await f.request('/state')).json();assert.equal(state.workspace,f.workspace);assert(!JSON.stringify(state).includes('PRIVATE_INSTRUCTIONS'));assert(state.assistants.some((role:{id:string})=>role.id===b.id));assert(!state.teams.some((team:{id:string})=>team.id===other.id));
  const input={requestId:'create-original',title:'Original page team',members:[{id:a.id,revision:1,workspace:f.workspace},{id:b.id,revision:1,workspace:foreign}]};
  const created=await f.request('/teams','POST',input);assert.equal(created.status,201);const room=await created.json();
  assert.equal((await (await f.request('/teams','POST',input)).json()).id,room.id);assert.equal((await f.request('/teams','POST',{...input,title:'Conflicting content'})).status,409);
  assert.equal((await f.request('/teams/'+other.id)).status,404);assert.equal((await f.request('/teams/'+other.id,'PATCH',{requestId:'wrong-project',revision:1,title:'No'})).status,404);
  const edit={requestId:'edit-original',revision:1,title:'Revised page team'};
  assert.equal((await f.request('/teams/'+room.id,'PATCH',edit)).status,200);await runtime.updateRoom(room.id,{revision:2,title:'Later owner rename'});
  assert.equal((await (await f.request('/teams/'+room.id,'PATCH',edit)).json()).revision,2);assert.equal((await f.request('/teams/'+room.id,'PATCH',{requestId:'stale',revision:1,title:'Stale'})).status,409);
  const work={requestId:'original-work',revision:3,memberId:b.id,message:'Save the original page result.',budget};
  assert.equal((await f.request('/teams/'+room.id+'/work','POST',work)).status,409,'Cross-project dispatch requires the exact displayed member scope.');
  const accepted=await f.request('/teams/'+room.id+'/work','POST',{...work,scope:input.members});assert.equal(accepted.status,200);const receipt=await accepted.json();
  const view=await until(async()=> (await f.request('/teams/'+room.id)).json(),row=>row.messages.some((message:{text:string})=>message.text.includes('Original page result for')));
  assert.equal(view.status,'answered');
  assert.equal(await readFile(join(foreign,'page-result.txt'),'utf8'),'Original team page result 42.');
  const attachment=view.messages.find((message:{attachments?:unknown})=>message.attachments)?.attachments[0],entry=view.messages.find((message:{attachments?:unknown})=>message.attachments);
  const download=await f.request(`/teams/${room.id}/attachments/${entry.id}/${attachment.id}`);assert.equal(download.status,200);assert.equal(await download.text(),'Original team page result 42.');
  await runtime.updateRoom(room.id,{revision:3,title:'Later after dispatch'});
  const replay=await (await f.request('/teams/'+room.id+'/work','POST',{...work,scope:input.members})).json();assert.equal(replay.requestId,receipt.requestId);assert.equal(replay.messageEntryId,receipt.messageEntryId);
  assert.equal((await f.request('/teams/'+room.id+'/work','POST',{...work,message:'Different original work.',scope:input.members})).status,409);
  assert.equal((await runtime.roomDetails(room.id)).messages.filter(message=>message.role==='user').length,1);
});

test('team page exposes the original protected browser question and returns it through the same request',async t=>{
  const browser=new ComputerBridge(true);
  await browser.connect({command:process.execPath,args:['--import','tsx',fileURLToPath(new URL('./fixtures/computer-server.ts',import.meta.url)),'--browser','--named'],
    env:{AGENT_BROWSER_SESSION:'team-page-sign-in'},tools:['agent_browser_snapshot'],observationTools:['agent_browser_snapshot']});
  t.after(()=>browser.close());
  const f=await fixture(t,browser),runtime=f.server.runtime;
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Browser member',instructions:'Use the original selected browser.',tools:['computer_begin','computer_0_agent_browser_snapshot','computer_request_sign_in'],browserProfile:'page'});
  const b=await runtime.assistants.create({workspace:f.workspace,name:'Companion',instructions:'Read.',tools:[]});
  const room=await (await f.request('/teams','POST',{requestId:'browser-team',title:'Protected browser team',members:[a,b].map(({id,revision})=>({id,revision}))})).json();
  assert.equal((await f.request('/teams/'+room.id+'/work','POST',{requestId:'browser-work',revision:1,memberId:a.id,message:'Use the original browser.',budget})).status,200);
  const view=await until(async()=> (await f.request('/teams/'+room.id)).json(),row=>row.browserRequests.length===1),question=view.browserRequests[0];
  assert.equal(view.status,'waiting_user');
  assert.equal(question.name,'Browser member');assert(question.questionId);assert.equal(question.question,undefined);
  const path=`/teams/${room.id}/browser-requests/${question.turnId}/${question.questionId}`;
  assert.equal((await f.request(path,'POST',{action:'takeover'})).status,200);assert.equal(browser.status().mode,'user');
  assert.equal((await f.request(path,'POST',{action:'continue'})).status,200);
  await until(async()=> (await f.request('/teams/'+room.id)).json(),row=>row.messages.some((message:{text:string})=>message.text==='Original browser step returned to the team.'));
});

test('page starts the saved original workflow, displays its bound approval and replays accepted work after definition edits',async t=>{
  const f=await fixture(t),runtime=f.server.runtime;
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Owner gate',instructions:'Wait.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write.',tools:['write','room_attach_file']});
  const members=[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}));
  const room=await (await f.request('/teams','POST',{requestId:'workflow-team',title:'Workflow page',members})).json();
  const definition={team_id:room.id,room_revision:1,id:'page-review',revision:0,title:'Page review',context:true as const,maxVisits:2,steps:[
    {type:'approval' as const,title:'Review record',prompt:'Approve {{input.record}}?',timeoutMinutes:1,onApprove:1,onReject:null},
    {memberId:b.id,title:'Write',instructions:'Write the original {{input.record}}.',next:null}]};
  await saveTeamWorkflow(runtime['active'].get(room.id)!.harness,definition,1,members,'save-page-flow',ctx);
  const work={requestId:'page-workflow',revision:1,memberId:a.id,message:'Review the selected original record.',workflow:{id:'page-review',revision:1},input:{record:'record 42'},budget};
  const accepted=await (await f.request('/teams/'+room.id+'/work','POST',work)).json();assert(accepted.requestId);
  const view=await until(async()=> (await f.request('/teams/'+room.id)).json(),row=>row.workflowApprovals.length===1);
  assert.equal(view.workflows[0].revision,1);const approval=view.workflowApprovals[0];assert.match(approval.prompt,/"record 42"/);
  await saveTeamWorkflow(runtime['active'].get(room.id)!.harness,{...definition,revision:1,title:'Changed future flow'},1,members,'save-page-flow-v2',ctx);
  assert.equal((await (await f.request('/teams/'+room.id+'/work','POST',work)).json()).requestId,accepted.requestId);
  const path=`/teams/${room.id}/workflow-approvals/${approval.turnId}/${approval.id}`;
  assert.equal((await f.request(path,'POST',{decision:'approve',digest:'0'.repeat(64)})).status,409);
  assert.equal((await f.request(path,'POST',{decision:'approve',digest:approval.digest,notes:'Original record reviewed.'})).status,200);
  await until(async()=> (await f.request('/teams/'+room.id)).json(),row=>row.messages.some((message:{text:string})=>message.text.includes('Original page result for record 42')));
  assert.equal((await runtime.roomDetails(room.id)).messages.filter(message=>message.role==='user').length,1);
});
