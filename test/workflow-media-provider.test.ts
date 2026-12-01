// Deferred source only. Do not run until the user explicitly requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { request as httpRequest,createServer } from 'node:http';
import type { RequestOptions,request as HttpsRequest } from 'node:https';
import { mediaProviderSchema,RakazoMediaProvider,MediaGenerationError } from '../src/ports/rakazo-media-provider.js';

const tokenEnv='SYNTHETIC_MEDIA_TOKEN_69';
const config=mediaProviderSchema.parse({tokenEnv,imageModel:'synthetic-image-model',baseUrl:'https://images.example.invalid/v1'});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u8AAAAASUVORK5CYII=','base64');
function credential(t:test.TestContext){const previous=process.env[tokenEnv];process.env[tokenEnv]='SYNTHETIC_MEDIA_PRIVATE_69';t.after(()=>{if(previous===undefined)delete process.env[tokenEnv];else process.env[tokenEnv]=previous;});}

test('single original image POST freezes its credential and reads actual PNG bytes',async t=>{
  credential(t);let calls=0;
  const provider=new RakazoMediaProvider(config,{fetch:async(input,init)=>{
    calls++;assert.equal(String(input),'https://images.example.invalid/v1/images/generations');assert.equal(init?.method,'POST');assert.equal(init?.redirect,'error');assert.equal(new Headers(init?.headers).get('authorization'),'Bearer SYNTHETIC_MEDIA_PRIVATE_69');assert.deepEqual(JSON.parse(String(init?.body)),{model:'synthetic-image-model',prompt:'Original picture',n:1});
    process.env[tokenEnv]='SYNTHETIC_ROTATED_AFTER_DISPATCH';return Response.json({data:[{b64_json:png.toString('base64').replace(/.{20}/g,'$&\r\n')}]});
  }});
  const result=await provider.generateImage(' Original picture ',new AbortController().signal);assert.equal(calls,1);assert.equal(result.mimeType,'image/png');assert.deepEqual(result.bytes,png);assert(!JSON.stringify(result).includes('SYNTHETIC_MEDIA_PRIVATE_69'));
});

test('definite HTTP refusal and unknown result remain different and never retry',async t=>{
  credential(t);let calls=0;
  const refused=new RakazoMediaProvider(config,{fetch:async()=>{calls++;return new Response('',{status:429});}});
  await assert.rejects(refused.generateImage('Original picture',new AbortController().signal),(error:unknown)=>error instanceof MediaGenerationError&&error.code==='rate_limit'&&error.status===429&&!error.uncertain);assert.equal(calls,1);
  const unknown=new RakazoMediaProvider(config,{fetch:async()=>{calls++;throw new Error('SYNTHETIC_MEDIA_PRIVATE_69 must not enter returned errors');}});
  await assert.rejects(unknown.generateImage('Original picture',new AbortController().signal),(error:unknown)=>error instanceof MediaGenerationError&&error.uncertain&&!error.message.includes('SYNTHETIC'));assert.equal(calls,2);
  await assert.rejects(unknown.generateVideo(),(error:unknown)=>error instanceof MediaGenerationError&&error.code==='unsupported');
});

test('malformed base64, unsupported output, and private or mixed result DNS never become delivered media',async t=>{
  credential(t);
  for(const b64_json of ['%%%%',Buffer.from('GIF89a').toString('base64')])await assert.rejects(new RakazoMediaProvider(config,{fetch:async()=>Response.json({data:[{b64_json}]})}).generateImage('Original picture',new AbortController().signal));
  for(const answers of [[{address:'127.0.0.1',family:4}],[{address:'8.8.8.8',family:4},{address:'10.0.0.1',family:4}]]){
    const provider=new RakazoMediaProvider(config,{fetch:async()=>Response.json({data:[{url:'https://generated.example.invalid/picture.png'}]}),network:{lookup:async()=>answers,request:(()=>assert.fail('Private result destinations must not dispatch.')) as typeof HttpsRequest}});
    await assert.rejects(provider.generateImage('Original picture',new AbortController().signal),(error:unknown)=>error instanceof MediaGenerationError&&error.uncertain);
  }
});

test('public result download pins original TLS host without API credentials and refuses redirects',async t=>{
  credential(t);let status=200,downloads=0;const server=createServer((req,res)=>{downloads++;assert.equal(req.headers.authorization,undefined);assert.equal(req.headers.cookie,undefined);res.statusCode=status;res.setHeader('Location','https://other.example.invalid/');res.end(png);});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));t.after(async()=>{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));});const port=(server.address() as {port:number}).port;
  const provider=new RakazoMediaProvider(config,{fetch:async()=>Response.json({data:[{url:'https://generated.example.invalid/picture.png'}]}),network:{lookup:async()=>[{address:'8.8.8.8',family:4}],request:((input:RequestOptions,callback:Parameters<typeof HttpsRequest>[1])=>{
    assert.equal(input.hostname,'generated.example.invalid');assert.equal(input.servername,'generated.example.invalid');assert.equal(input.rejectUnauthorized,true);assert.equal(Number(input.port),443);assert.equal(input.agent,false);input.lookup!('generated.example.invalid',{all:true},(_error,addresses)=>assert.deepEqual(addresses,[{address:'8.8.8.8',family:4}]));return httpRequest({...input,protocol:'http:',hostname:'127.0.0.1',port,lookup:undefined},callback);
  }) as typeof HttpsRequest}});
  assert.deepEqual((await provider.generateImage('Original picture',new AbortController().signal)).bytes,png);status=302;await assert.rejects(provider.generateImage('Original picture',new AbortController().signal));assert.equal(downloads,2);
});
