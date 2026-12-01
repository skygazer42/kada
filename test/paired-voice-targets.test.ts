// Deferred source only; do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import type { LocalRuntime } from '../src/runtime.js';
import { createRemoteHandler,createRemoteCredential,type RemoteDevice } from '../src/remote.js';

test('paired voice catalogue uses original separate room/chat reply gates without leaking host scope',async t=>{
  const credential=createRemoteCredential(),chat='11111111-1111-4111-8111-111111111111',room='22222222-2222-4222-8222-222222222222',viewer='33333333-3333-4333-8333-333333333333',member='44444444-4444-4444-8444-444444444444';
  const device:RemoteDevice={accountId:'original-account',deviceId:'original-device',tokenHash:credential.tokenHash};let replies=true;
  const runtime={config:{realtimeVoice:{}},metadata:async(id:string)=>({id,entrypoint:'chat',control:'active',...(id===room?{room:[{id:member}]}:{})}),realtimeVoiceTarget:async(id:string)=>id===room?{kind:'room',id,title:'Original team',roomRevision:2,members:[{id:member,name:'Member',revision:3,workspace:'PRIVATE_HOST_PATH'}],budget:{maxEstimatedCostUsd:2},workspace:'PRIVATE_HOST_PATH'}:{kind:'chat',id,title:'Original private'}} as unknown as LocalRuntime;
  let handler:ReturnType<typeof createRemoteHandler>;
  const server=createServer((request,response)=>{void handler(request,response).then(handled=>{if(!handled)response.writeHead(404).end();}).catch(()=>response.destroy());});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const address=server.address();assert(address&&typeof address!=='string');const origin='http://127.0.0.1:'+address.port;
  handler=createRemoteHandler(runtime,{directory:'unused-deferred-voice-targets',origin,devices:[device],sharedDevices:{async withPairedDevice(_hash,action,scope){return action({...device,sharedThreads:scope==='shared-rooms'?[{taskId:room,...(replies?{replies:true as const}:{} )}]:[{taskId:chat,...(replies?{replies:true as const}:{} )},{taskId:viewer}]});}}});
  const read=(token=credential.token)=>fetch(origin+'/remote/api/voice-targets',{headers:{Authorization:'Bearer '+token}});
  const response=await read(),directory=await response.json();assert.equal(response.status,200);
  assert.deepEqual(directory,{chats:[{id:chat,title:'Original private'}],rooms:[{id:room,title:'Original team',roomRevision:2,members:[{id:member,name:'Member',revision:3}]}]});
  assert(!JSON.stringify(directory).includes('PRIVATE_HOST_PATH'));assert(!JSON.stringify(directory).includes('budget'));
  replies=false;assert.deepEqual(await(await read()).json(),{chats:[],rooms:[]});assert.equal((await read('unpaired')).status,401);
});
