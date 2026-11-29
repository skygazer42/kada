import assert from 'node:assert/strict';
import { mkdir,readFile,writeFile,unlink,rename } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import test from 'node:test';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { createClient } from '../src/client.js';
import { serve } from '../src/server.js';
import { artifactTarget,retainArtifacts } from '../src/artifacts.js';
import { Workspace } from '../src/workspace.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const results=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const budget={maxEstimatedCostUsd:1,maxDurationMs:60000,maxTotalTokens:100000};

test('original shared links and workbench previews retain the first verified bytes while the same assistant delivers a replacement',async t=>{
  let selected={id:'',revision:1},targetId='',admitted:ToolResultMessage|undefined;
  const firstHtml='<!doctype html><h1>FIRST_HTML_VERSION</h1>',secondHtml='<!doctype html><h1>SECOND_HTML_VERSION</h1>',binary=Buffer.from([0,13,10,128,255]);
  const f=await scriptedFixture(context=>{
    const rows=results(context),system=JSON.stringify(context.messages.filter(row=>row.role==='system')),text=String(context.messages.findLast(row=>row.role==='user')?.content);
    if(system.includes('HISTORY_WORKER_61')){
      const second=JSON.stringify(context.messages).includes('NEXT_VERSION');
      if(hasTool(context,'task_prepare'))return call('task_prepare',{outcome:second?'Deliver replacement.':'Deliver original files.',deliverables:['report.html','bundle'],inputs:[],scope:['Declared project outputs'],assumptions:[],questions:[],criteria:[{text:'Files are usable.',method:'inspect'}]});
      if(second&&!rows.some(row=>row.toolName==='write'))return call('write',{path:'report.html',content:secondHtml});
      if(second&&rows.filter(row=>row.toolName==='write').length===1)return call('write',{path:'bundle/version.txt',content:'SECOND_BUNDLE_VERSION'});
      return call('task_submit',{summary:second?'Second verified delivery.':'First verified delivery.',artifacts:['report.html','bundle'],criteria:[{id:1,status:'passed',evidence:'Inspected original file bytes and directory members.'}]});
    }
    if(text.startsWith('NEXT_WORK')&&!rows.length)return call('continue_thread',{thread_id:targetId,assistant:selected,message:'NEXT_VERSION: replace report.html and bundle/version.txt.',budget});
    if(text.startsWith('NEXT_WORK'))admitted=rows[0];return fauxAssistantMessage('Original owner information received.');
  });
  await mkdir(join(f.workspace,'bundle','empty-directory'),{recursive:true});await writeFile(join(f.workspace,'report.html'),firstHtml);await writeFile(join(f.workspace,'bundle','data.bin'),binary);await writeFile(join(f.workspace,'bundle','empty.txt'),'');await writeFile(join(f.workspace,'bundle','version.txt'),'FIRST_BUNDLE_VERSION');
  await f.runtime.close();const socket=createServer();await new Promise<void>(ready=>socket.listen(0,'127.0.0.1',ready));const port=(socket.address() as {port:number}).port;await new Promise<void>(ready=>socket.close(()=>ready()));
  const settings={...f.settings,port};let server=await serve(settings,{models:f.models});t.after(async()=>{await server.close();await f.close();});const client=createClient(settings),origin='http://127.0.0.1:'+port;
  const role=await server.runtime.assistants.create({workspace:f.workspace,name:'History worker',instructions:'HISTORY_WORKER_61',tools:['read','write']});selected={id:role.id,revision:1};const source=await server.runtime.create('Coordinate the original work.',f.workspace,[],{chat:true});await until(()=>server.runtime.status(source.id),row=>row.status==='answered');
  const target=await server.runtime.startThread(source.id,{title:'Delivery history',message:'Deliver original report.html and bundle.',requestId:'first-work',assistant:selected,budget,reportBack:true});targetId=target.id;const prepared=await until(()=>server.runtime.status(targetId),row=>row.status==='awaiting_confirmation');await server.runtime.confirm(targetId,prepared.goal!.brief!.revision,prepared.briefDigest!);await until(()=>server.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===1);
  const owner={accountId:'owner',deviceId:'mobile'},phone=await client.request<{token:string}>('/v1/remote/devices','POST',owner),other=await client.request<{token:string}>('/v1/remote/devices','POST',{...owner,deviceId:'other'});
  const share=(action:string)=>client.request('/v1/tasks/'+targetId+'/'+action,'POST',owner);await share('share-thread');
  const remote=(path:string,token=phone.token)=>fetch(origin+path,{headers:{authorization:'Bearer '+token}}),remotePath='/remote/api/shared-threads/'+targetId;
  const first=await(await remote(remotePath)).json(),oldHref=first.artifacts.find((file:{name:string})=>file.name==='report.html').href,oldDirectory=first.artifacts.find((file:{name:string})=>file.name==='bundle').href;assert.equal(await(await remote(oldHref)).text(),firstHtml);
  const {url}=await client.request<{url:string}>('/v1/workbench/link','POST',{workspace:f.workspace});const session=await fetch(origin+'/workbench/session',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({ticket:new URL(url).hash.slice(1)})});const {token}=await session.json();const workbench=(path:string,body?:unknown)=>fetch(origin+'/workbench/threads/'+targetId+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',origin},...(body===undefined?{}:{body:JSON.stringify(body)})});
  await server.runtime.followUp(source.id,'NEXT_WORK: ask the same assistant for the replacement under its new budget.','next-version');await until(()=>server.runtime.status(source.id),row=>row.status==='answered'&&admitted!==undefined);assert.equal(admitted!.isError,false,JSON.stringify(admitted));const next=await until(()=>server.runtime.status(targetId),row=>row.status==='awaiting_confirmation');
  const original=await remote(oldHref);assert.equal(original.status,200,'the first verified link remains usable while the new work is preparing');assert.equal(await original.text(),firstHtml);
  const detail=await(await workbench('')).json(),historical=detail.files.find((file:{name:string;deliveryId?:string})=>file.name==='report.html'&&file.deliveryId);assert(historical);const preview=await workbench('/files/'+historical.index+'/preview',{sha256:historical.sha256,deliveryId:historical.deliveryId});assert.equal(preview.status,200);const page=await preview.json();const document=await fetch(page.url.startsWith('http')?page.url:origin+page.url,{headers:{'sec-fetch-dest':'iframe','sec-fetch-site':'same-origin'}});assert.match(await document.text(),/FIRST_HTML_VERSION/);
  await server.runtime.confirm(targetId,next.goal!.brief!.revision,next.briefDigest!);await until(()=>server.runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.length===2);assert.equal(await readFile(join(f.workspace,'report.html'),'utf8'),secondHtml);assert.equal(await(await remote(oldHref)).text(),firstHtml);
  const latest=await(await remote(remotePath)).json(),current=latest.artifacts.find((file:{name:string;deliveryId?:string})=>file.name==='report.html'&&!file.deliveryId);assert(current);assert.notEqual(current.href,oldHref);assert.equal(await(await remote(current.href)).text(),secondHtml);assert(!JSON.stringify(latest.artifacts).includes(f.directory));
  const directory=await(await remote(oldDirectory)).json();assert.equal(directory.files.length,3);for(const file of directory.files){const response=await remote(file.href);assert.equal(response.status,200);const bytes=Buffer.from(await response.arrayBuffer());assert.deepEqual(bytes,file.path==='data.bin'?binary:Buffer.from(file.path==='empty.txt'?'':'FIRST_BUNDLE_VERSION'));}
  assert.equal((await remote(oldHref,other.token)).status,404);await server.close();server=await serve(settings,{models:f.models});assert.equal(await(await remote(oldHref)).text(),firstHtml);
  const saved=(await server.runtime.status(targetId)).deliveries[0]!;await writeFile(saved.artifacts[0]!.snapshot.path,'TAMPERED_ARCHIVE');assert.equal((await remote(oldHref)).status,409);await rename(saved.workspace,saved.workspace+'-moved');assert.equal((await remote(oldHref)).status,409);await share('unshare-thread');assert.equal((await remote(oldHref)).status,404);
});

test('retention retries complete partial copies, keep fixed versions and explicitly refuse unavailable or foreign artifacts',async t=>{
  const f=await scriptedFixture(()=>call('task_submit',{summary:'Original declared outputs.',artifacts:['报告.txt','bundle']}));t.after(()=>f.close());
  await writeFile(join(f.workspace,'报告.txt'),'ORIGINAL_VERSION');await mkdir(join(f.workspace,'bundle'),{recursive:true});await writeFile(join(f.workspace,'bundle','item.txt'),'ORIGINAL_ITEM');
  const task=await f.runtime.create('Deliver the declared existing files.',f.workspace),done=await until(()=>f.runtime.status(task.id),row=>row.status==='completed'),workspace=await Workspace.open(f.workspace);
  const location=join(f.directory,'retention-test'),first=await retainArtifacts(workspace,done.goal!,location);await unlink(join(location,'1','bundle','item.txt'));assert.deepEqual(await retainArtifacts(workspace,done.goal!,location),first);
  await writeFile(join(f.workspace,'报告.txt'),'LATER_ORIGINAL_PATH');assert.deepEqual(await retainArtifacts(workspace,done.goal!,location),first);assert.equal(await readFile(first.artifacts[0]!.snapshot.path,'utf8'),'ORIGINAL_VERSION');
  const history={...done,status:'working',goal:undefined,deliveries:[first]};assert.equal((await artifactTarget(history,0,first.id)).sha256,first.artifacts[0]!.snapshot.sha256);await assert.rejects(artifactTarget(history,0,'other-delivery'),/not found/);
  const escaped={...first,artifacts:[{...first.artifacts[0]!,snapshot:{...first.artifacts[0]!.snapshot,path:join(f.directory,'outside.txt')}}]};await assert.rejects(artifactTarget({...history,deliveries:[escaped]},0,first.id),/outside|scope/);
  const unavailable=await retainArtifacts(workspace,done.goal!,join(f.directory,'unavailable-retention'));assert.equal(unavailable.artifacts[0]!.unavailable,true);await assert.rejects(artifactTarget({...history,deliveries:[unavailable]},0,unavailable.id),/missing|changed/);
  await rename(location,location+'-moved');await assert.rejects(artifactTarget(history,0,first.id),error=>error instanceof Error&&'status' in error&&error.status===409);
});
