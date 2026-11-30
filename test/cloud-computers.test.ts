// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CloudComputers } from '../src/cloud-computers.js';

test('lost create, naming and delete answers retain the original account, request and cloud computer',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-cloud-lifecycle-')),env='KADA_DEFERRED_BOAT_TOKEN',old=process.env[env];process.env[env]='deferred-original-account';
  t.after(async()=>{if(old===undefined)delete process.env[env];else process.env[env]=old;await rm(root,{recursive:true,force:true});});
  const created:{key:string|null;body:string}[]=[],id='bx_23456789';let name='original-provider-name',renameCalls=0,deleteCalls=0,deleted=false;
  const send:typeof fetch=async(input,init)=>{
    const url=new URL(String(input)),method=init?.method??'GET';
    assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer deferred-original-account');
    if(url.pathname==='/api/v1/me')return Response.json({user:{id:'deferred-owner',login:'owner'}});
    if(method==='POST'&&url.pathname==='/api/v1/sandboxes'){
      created.push({key:new Headers(init?.headers).get('Idempotency-Key'),body:String(init?.body)});
      if(created.length===1)throw new Error('Original create answer lost after the provider created the machine.');
      return Response.json({sandbox:{id,name,state:'running'}});
    }
    assert.equal(url.pathname,'/api/v1/sandboxes/'+id);
    if(method==='PATCH'){renameCalls++;name=JSON.parse(String(init?.body)).name;throw new Error('Original rename answer lost.');}
    if(method==='DELETE'){deleteCalls++;assert.equal(new Headers(init?.headers).get('X-Ascii-Confirm-Delete'),id);deleted=true;throw new Error('Original delete answer lost.');}
    assert.equal(method,'GET');return deleted?Response.json({ok:false},{status:404}):Response.json({sandbox:{id,name,state:'running'}});
  };
  const cloud=new CloudComputers(join(root,'data'),[{id:'original',name:'Original provider',provider:'boat',tokenEnv:env,api:'https://boat.invalid/api/v1'}],{fetch:send});t.after(()=>cloud.close());
  const preview=await cloud.preview(root,{provider:'original',action:'create',ttlSeconds:600}),input={...preview.input,requestId:'create-original',revision:preview.revision,previewDigest:preview.previewDigest};
  const first=await cloud.apply(root,input);assert.equal(first.status,'unknown');
  const renamed=await cloud.resume(root,first.id);assert.equal(renamed.status,'unknown');assert.equal(renamed.expectedId,id);
  assert.deepEqual(created[1],created[0]);assert.deepEqual(JSON.parse(created[0]!.body),{ttlSeconds:600,noEnv:true});
  const complete=await cloud.resume(root,first.id);assert.equal(complete.status,'complete');assert.equal(renameCalls,1);assert.equal(complete.result?.machine.id,id);
  assert.deepEqual(await cloud.apply(root,input),complete);assert.equal(created.length,2);
  const deletion=await cloud.preview(root,{provider:'original',action:'delete'}),deleteInput={...deletion.input,requestId:'delete-original',revision:deletion.revision,previewDigest:deletion.previewDigest};
  process.env[env]='different-account';await assert.rejects(cloud.apply(root,deleteInput),{status:409});assert.equal(deleteCalls,0);process.env[env]='deferred-original-account';
  const unknown=await cloud.apply(root,deleteInput);assert.equal(unknown.status,'unknown');assert.equal(deleteCalls,1);
  const removed=await cloud.resume(root,unknown.id);assert.equal(removed.status,'complete');assert.equal(deleteCalls,1);assert.equal((await cloud.state(root)).resources.length,0);
});
