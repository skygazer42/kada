// Deferred source only. Never execute until the user explicitly requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer,request as httpRequest } from 'node:http';
import type { RequestOptions,request as HttpsRequest } from 'node:https';
import { falMediaProviderSchema,RakazoFalMediaProvider } from '../src/ports/rakazo-fal-media-provider.js';
import { MediaGenerationError } from '../src/ports/rakazo-media-provider.js';

const tokenEnv='SYNTHETIC_FAL_TOKEN_71',token='SYNTHETIC_FAL_PRIVATE_71';
const config=falMediaProviderSchema.parse({tokenEnv,imageModel:'fal-ai/flux/schnell',videoModel:'fal-ai/wan/v2.2-a14b/text-to-video'});
const remote={request_id:'original_request',status_url:'https://queue.fal.run/fal-ai/wan/requests/original_request/status',response_url:'https://queue.fal.run/fal-ai/wan/requests/original_request'};
function credential(t:test.TestContext){const previous=process.env[tokenEnv];process.env[tokenEnv]=token;t.after(()=>{if(previous===undefined)delete process.env[tokenEnv];else process.env[tokenEnv]=previous;});}

test('original Fal submit returns the same frozen remote job and polling never submits another request',async t=>{
  credential(t);let posts=0,gets=0;const provider=new RakazoFalMediaProvider(config,{fetch:async(input,init)=>{
    assert.equal(init?.redirect,'error');assert.equal(new Headers(init?.headers).get('authorization'),'Key '+token);
    if(init?.method==='POST'){posts++;assert.equal(String(input),'https://queue.fal.run/fal-ai/wan/v2.2-a14b/text-to-video');assert.deepEqual(JSON.parse(String(init.body)),{prompt:'Original requested video',num_frames:65,frames_per_second:16,resolution:'480p'});return Response.json(remote);}
    gets++;assert.equal(String(input),remote.status_url);return Response.json({status:gets===1?'IN_QUEUE':'IN_PROGRESS'});
  }});
  const job=await provider.submit('video','Original requested video',new AbortController().signal);assert.equal(job.requestId,remote.request_id);assert.equal(job.statusUrl,remote.status_url);assert(!JSON.stringify(job).includes(token));
  assert.equal((await provider.poll(job,new AbortController().signal)).status,'queued');assert.equal((await provider.poll(job,new AbortController().signal)).status,'running');assert.equal(posts,1);assert.equal(gets,2);
  process.env[tokenEnv]='SYNTHETIC_REPLACED_KEY';await assert.rejects(provider.poll(job,new AbortController().signal),(error:unknown)=>error instanceof MediaGenerationError&&error.code==='authentication');assert.equal(gets,2);
});

test('submit refuses escaped or mismatched job URLs and retains unknown outcomes without retry',async t=>{
  credential(t);let posts=0;for(const response of [remote.status_url.replace('queue.fal.run','foreign.example.invalid'),remote.status_url.replace('original_request','another_request')]){
    const provider=new RakazoFalMediaProvider(config,{fetch:async()=>{posts++;return Response.json({...remote,status_url:response});}});
    await assert.rejects(provider.submit('video','Original video',new AbortController().signal),(error:unknown)=>error instanceof MediaGenerationError&&error.uncertain);
  }
  const lost=new RakazoFalMediaProvider(config,{fetch:async()=>{posts++;throw new Error('Original paid response lost');}});await assert.rejects(lost.submit('image','Original picture',new AbortController().signal),(error:unknown)=>error instanceof MediaGenerationError&&error.uncertain);assert.equal(posts,3);
});

test('completed original video downloads through public TLS pin without queue credentials',async t=>{
  credential(t);let downloads=0;const mp4=Buffer.concat([Buffer.from([0,0,0,20]),Buffer.from('ftypisom'),Buffer.from([0,0,0,0]),Buffer.from('isom')]);
  const server=createServer((req,res)=>{downloads++;assert.equal(req.headers.authorization,undefined);assert.equal(req.headers.cookie,undefined);res.setHeader('Content-Type','Video/MP4');res.end(mp4);});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));t.after(async()=>{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));});const port=(server.address() as {port:number}).port;
  const provider=new RakazoFalMediaProvider(config,{fetch:async(input,init)=>init?.method==='POST'?Response.json(remote):String(input)===remote.status_url?Response.json({status:'COMPLETED'}):Response.json({video:{url:'https://media.example.invalid/original.mp4'}}),network:{lookup:async()=>[{address:'8.8.8.8',family:4}],request:((input:RequestOptions,callback:Parameters<typeof HttpsRequest>[1])=>{
    assert.equal(input.hostname,'media.example.invalid');assert.equal(input.servername,'media.example.invalid');assert.equal(input.rejectUnauthorized,true);assert.equal(input.agent,false);assert.equal(Number(input.port),443);input.lookup!('media.example.invalid',{all:true},(_error,addresses)=>assert.deepEqual(addresses,[{address:'8.8.8.8',family:4}]));return httpRequest({...input,protocol:'http:',hostname:'127.0.0.1',port,lookup:undefined},callback);
  }) as typeof HttpsRequest}});
  const job=await provider.submit('video','Original video',new AbortController().signal),result=await provider.poll(job,new AbortController().signal);assert.equal(result.status,'completed');if(result.status==='completed'){assert.equal(result.output.mimeType,'video/mp4');assert.deepEqual(result.output.bytes,mp4);}assert.equal(downloads,1);
});

test('private result DNS and provider errors do not create replacement image jobs',async t=>{
  credential(t);let posts=0;const provider=new RakazoFalMediaProvider(config,{fetch:async(input,init)=>{if(init?.method==='POST'){posts++;return Response.json(remote);}return String(input)===remote.status_url?Response.json({status:'COMPLETED'}):Response.json({images:[{url:'https://media.example.invalid/private.png'}]});},network:{lookup:async()=>[{address:'127.0.0.1',family:4}],request:(()=>assert.fail('Private media URLs cannot dispatch.')) as typeof HttpsRequest}});
  const job=await provider.submit('image','Original picture',new AbortController().signal);await assert.rejects(provider.poll(job,new AbortController().signal));assert.equal(posts,1);
  const unsupported=new RakazoFalMediaProvider(falMediaProviderSchema.parse({tokenEnv,imageModel:'fal-ai/flux/schnell'}));await assert.rejects(unsupported.submit('video','Unavailable video',new AbortController().signal),(error:unknown)=>error instanceof MediaGenerationError&&error.code==='unsupported');
});
