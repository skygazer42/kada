// G09 acceptance cases; execution is deferred to the G01-G13 integrated phase by user request.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:net';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fauxAssistantMessage,fauxToolCall} from '@earendil-works/pi-ai';
import {createClient} from '../src/client.js';
import {serve} from '../src/server.js';
import {scriptedFixture,until} from './helpers.js';

async function fixture(t:test.TestContext,files:Record<string,string>){
  const f=await scriptedFixture(()=>fauxAssistantMessage(fauxToolCall('task_submit',{summary:'Original JSX page sources delivered.',artifacts:Object.keys(files)}),{stopReason:'toolUse'}));
  await f.runtime.close();for(const [name,text]of Object.entries(files))await writeFile(join(f.workspace,name),text);
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const port=(socket.address()as{port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));
  const config={...f.settings,port},server=await serve(config,{models:f.models});t.after(async()=>{await server.close();await f.close();});
  const task=await server.runtime.create('Deliver the original JSX pages.',f.workspace);await until(()=>server.runtime.status(task.id),row=>row.status==='completed');
  return {f,server,client:createClient(config),task};
}

test('verified original JSX delivery compiles the vendored kit within the original hash and iframe boundary',async t=>{
  const source=`import React from 'react'; import {Page,Section,Text} from 'rakazo/page'; export default function Original(){const [count,setCount]=React.useState(0);return <Page title="Original JSX"><Section title="Original data"><Text>JSX_ORIGINAL_73</Text><button id="count" onClick={()=>setCount(count+1)}>Count {count}</button></Section></Page>;}`;
  const x=await fixture(t,{'report.jsx':source}),route='/v1/tasks/'+x.task.id+'/artifacts/0/page';const preview=await x.client.request<{url:string}>(route,'POST',{});
  const shell=await fetch(preview.url);assert.equal(shell.status,200);assert.match(await shell.text(),/sandbox="allow-scripts"/);
  assert.equal((await fetch(preview.url+'/document')).status,404);
  const response=await fetch(preview.url+'/document',{headers:{'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':'same-origin'}});assert.equal(response.status,200);assert.match(response.headers.get('content-security-policy')!,/connect-src 'none'/);assert.match(response.headers.get('content-security-policy')!,/sandbox allow-scripts/);
  const document=await response.text();assert.match(document,/RakazoPage\.mount/);assert.match(document,/JSX_ORIGINAL_73/);
  await writeFile(join(x.f.workspace,'report.jsx'),source.replace('JSX_ORIGINAL_73','UNVERIFIED_81'));await assert.rejects(x.client.request(route,'POST',{}),/changed after verification/);
  assert.match(await(await fetch(preview.url+'/document',{headers:{'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':'same-origin'}})).text(),/JSX_ORIGINAL_73/);
});

test('malformed or oversized verified JSX cannot publish a preview and embedded script text cannot escape its boot data',async t=>{
  const injection='</script><script id="escape-marker">globalThis.unexpected=true</script>';
  const x=await fixture(t,{'bad.jsx':'export default function(){return <Page>','large.jsx':'x'.repeat(256*1024+1),'quoted.jsx':`export default function Original(){return <pre>{${JSON.stringify(injection)}}</pre>;}`});
  for(const index of [0,1])await assert.rejects(x.client.request('/v1/tasks/'+x.task.id+'/artifacts/'+index+'/page','POST',{}),/compile|JSX|KiB/);
  const preview=await x.client.request<{url:string}>('/v1/tasks/'+x.task.id+'/artifacts/2/page','POST',{}),response=await fetch(preview.url+'/document',{headers:{'Sec-Fetch-Dest':'iframe','Sec-Fetch-Site':'same-origin'}});
  assert.equal(response.status,200);assert.doesNotMatch(await response.text(),/<script id="escape-marker">/);
});
