import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:net';
import { request as httpRequest } from 'node:http';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { serve } from '../src/server.js';
import { createClient } from '../src/client.js';
import { ChatSession,type ChatEvent } from '../src/chat.js';
import { scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const source=(version:string)=>`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Original report</title><style>body{font:18px sans-serif;margin:24px}button{font:inherit}</style><h1>Original ${version}</h1><button id="increment">Add one</button><output id="count">0</output><script>document.querySelector('#increment').onclick=()=>document.querySelector('#count').textContent=String(Number(document.querySelector('#count').textContent)+1);</script></html>`;
async function freePort(){const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));const port=(socket.address() as {port:number}).port;await new Promise<void>(resolve=>socket.close(()=>resolve()));return port;}
const frameHeaders={'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':'same-origin'};
const hostStatus=(url:string,host:string)=>new Promise<number>((resolve,reject)=>{const request=httpRequest(url,{headers:{Host:host}},response=>{response.resume();resolve(response.statusCode!);});request.once('error',reject);request.end();});

test('native Pi writes and edits one page delivery, terminal previews original verified bytes and old previews keep their source after update and restart',async t=>{
  const f=await scriptedFixture(context=>{
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(!results.length)return text.includes('Update')?call('edit',{path:'original-report.html',oldText:'Original v1',newText:'Original v2'}):call('write',{path:'original-report.html',content:source('v1')});
    return call('task_submit',{summary:'Original interactive page delivered.',artifacts:['original-report.html']});
  });await f.runtime.close();const config={...f.settings,port:await freePort()};let server=await serve(config,{models:f.models});t.after(async()=>{await server.close();await f.close();});let runtime=server.runtime;
  const task=await runtime.create('Deliver the original interactive page.',f.workspace);await until(()=>runtime.status(task.id),row=>row.status==='completed');const client=createClient(config),route='/v1/tasks/'+task.id+'/artifacts/0/page';
  const old=await client.request<{url:string;expiresAt:number}>(route,'POST',{});assert(old.url.startsWith('http://127.0.0.1:'+config.port+'/page-preview/'));assert(old.expiresAt>Date.now());assert.equal((await fetch('http://127.0.0.1:'+config.port+route,{method:'POST'})).status,401);
  const shell=await fetch(old.url);assert.equal(shell.status,200);assert.match(shell.headers.get('content-security-policy')!,/frame-src 'self'/);assert.match(await shell.text(),/sandbox="allow-scripts"/);
  assert.equal((await fetch(old.url+'/document')).status,404);const document=await fetch(old.url+'/document',{headers:frameHeaders});assert.equal(document.status,200);assert.match(document.headers.get('content-security-policy')!,/sandbox allow-scripts/);assert.match(await document.text(),/Original v1/);assert.equal(await hostStatus(old.url,'localhost:'+config.port),404);
  const events:ChatEvent[]=[],terminal=new ChatSession(client,event=>events.push(event),f.workspace);terminal.taskId=task.id;await terminal.handle('/preview 1');assert.equal(terminal.taskId,task.id);assert(events.some(event=>event.text.includes('/page-preview/')));await assert.rejects(terminal.handle('/preview 0'),/preview/);
  for(let index=0;index<16;index++)await client.request(route,'POST',{});assert.equal((await fetch(old.url)).status,404,'The bounded preview cache must retire old links.');
  const retained=await client.request<{url:string}>(route,'POST',{});await runtime.followUp(task.id,'Update the original page title to v2.','update-original');await until(()=>runtime.status(task.id),row=>row.status==='completed'&&row.goal?.revision===2);const changed=await client.request<{url:string}>(route,'POST',{});assert.match(await (await fetch(changed.url+'/document',{headers:frameHeaders})).text(),/Original v2/);assert.match(await (await fetch(retained.url+'/document',{headers:frameHeaders})).text(),/Original v1/);
  await writeFile(join(f.workspace,'original-report.html'),source('unverified'));await assert.rejects(client.request(route,'POST',{}),/changed after verification/);assert.match(await (await fetch(changed.url+'/document',{headers:frameHeaders})).text(),/Original v2/);
  const actualNow=Date.now,clock=t.mock.method(Date,'now',()=>actualNow()+11*60_000);try{assert.equal((await fetch(changed.url)).status,404);}finally{clock.mock.restore();}
  await server.close();server=await serve(config,{models:f.models});runtime=server.runtime;assert.equal((await fetch(old.url)).status,404);assert.equal((await fetch(changed.url)).status,404);assert.match(await readFile(join(f.workspace,'original-report.html'),'utf8'),/Original unverified/);
});

test('page preview refuses non-HTML, empty and oversized verified files without changing existing artifact handling',async t=>{
  const f=await scriptedFixture(()=>call('task_submit',{summary:'Original bytes submitted.',artifacts:['report.txt','empty.html','large.html']}));await f.runtime.close();await writeFile(join(f.workspace,'report.txt'),'Original text.');await writeFile(join(f.workspace,'empty.html'),'');await writeFile(join(f.workspace,'large.html'),'x'.repeat(1_048_577));const config={...f.settings,port:await freePort()},server=await serve(config,{models:f.models});t.after(async()=>{await server.close();await f.close();});
  const client=createClient(config),task=await server.runtime.create('Deliver existing original bytes.',f.workspace);await until(()=>server.runtime.status(task.id),row=>row.status==='completed');
  for(const index of [0,1,2])await assert.rejects(client.request('/v1/tasks/'+task.id+'/artifacts/'+index+'/page','POST',{}),/HTML|html|empty|MiB|nonblank/);
  const files=await client.request<unknown[]>('/v1/tasks/'+task.id+'/artifacts');assert.equal(files.length,3);await assert.rejects(client.request('/v1/tasks/'+task.id+'/artifacts/9/page','POST',{}),/not found/);
});
