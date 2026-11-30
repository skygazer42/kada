// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CloudComputers } from '../src/cloud-computers.js';

test('expired original creation, lost naming answer, credential rotation and local-only release retain one computer and original receipts',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-cloud-recovery-')),dataDir=join(root,'data'),file=join(dataDir,'cloud-computers.json'),env='KADA_DEFERRED_RECOVERY_TOKEN',old=process.env[env];process.env[env]='deferred-original-key';
  const id='bx_23456789';let name='unclaimed-original-computer',creates=0,renames=0,power=0,deletes=0;
  const network:typeof fetch=async(input,init)=>{const url=new URL(String(input)),method=init?.method??'GET',key=new Headers(init?.headers).get('Authorization');
    if(url.pathname==='/api/v1/me')return Response.json({user:{id:key?.includes('other')?'other-user':'original-user',login:'owner'}});
    const machine={id,name,state:'running',createdById:'original-user',access:'owner'};
    if(url.pathname==='/api/v1/sandboxes'){if(method==='POST'){creates++;throw new Error('Original creation reached the provider but the answer was lost.');}return Response.json({sandboxes:[machine],pageInfo:{nextCursor:null}});}
    if(url.pathname==='/api/v1/sandboxes/'+id){if(method==='PATCH'){renames++;name=JSON.parse(String(init?.body)).name;throw new Error('Original deterministic name was saved but the reply was lost.');}if(method==='DELETE')deletes++;return Response.json({sandbox:machine});}
    if(url.pathname.endsWith('/resume')||url.pathname.endsWith('/stop')){power++;return Response.json({ok:true});}
    throw new Error('Unexpected provider request in deferred recovery fixture.');
  };
  const cloud=new CloudComputers(dataDir,[{id:'original',name:'Original',provider:'boat',tokenEnv:env,api:'https://boat.invalid/api/v1'}],{fetch:network});
  t.after(async()=>{await cloud.close();if(old===undefined)delete process.env[env];else process.env[env]=old;await rm(root,{recursive:true,force:true});});
  const create=await cloud.preview(root,{provider:'original',action:'create'}),unknown=await cloud.apply(root,{...create.input,requestId:'original-create',revision:create.revision,previewDigest:create.previewDigest});assert.equal(unknown.status,'unknown');assert.equal(creates,1);
  const original=JSON.parse(await readFile(file,'utf8'));original.operations[0].createdAt=Date.now()-25*60*60_000;await writeFile(file,JSON.stringify(original));const key=original.operations[0].idempotencyKey;
  await cloud.resume(root,unknown.id);assert.equal(creates,1);
  process.env[env]='deferred-other-key';await assert.rejects(cloud.recoveryPreview(root,{kind:'adopt-create',provider:'original',operationId:unknown.id,machineId:id,confirmUnproven:true}),{status:409});process.env[env]='deferred-original-key';
  const inventory=await cloud.inventory(root,'original');assert.equal(inventory.account.id,'original-user');assert.equal(inventory.machines[0]!.machine.id,id);
  await assert.rejects(cloud.recoveryPreview(root,{kind:'adopt-create',provider:'original',operationId:unknown.id,machineId:id}),{status:400});
  const plan=await cloud.recoveryPreview(root,{kind:'adopt-create',provider:'original',operationId:unknown.id,machineId:id,confirmUnproven:true}),input={input:plan.input,requestId:'adopt-original',revision:plan.revision,previewDigest:plan.previewDigest};
  const named=await cloud.recoveryApply(root,input);assert.equal(named.status,'unknown');assert.equal(renames,1);const pinned=JSON.parse(await readFile(file,'utf8'));assert.equal(pinned.operations[0].boxId,id);assert.equal(pinned.operations[0].idempotencyKey,key);
  const adopted=await cloud.recoveryResume(root,named.id);assert.equal(adopted.status,'complete');assert.equal(renames,1);assert.equal(creates,1);assert.equal(adopted.result?.machine.id,id);assert.equal(adopted.result?.desktop.enabled,false);
  assert.deepEqual(await cloud.recoveryApply(root,input),adopted);assert.equal((await cloud.state(root)).operations[0]!.status,'unknown');
  const oldStart=await cloud.preview(root,{provider:'original',action:'start'});process.env[env]='deferred-rotated-key';await assert.rejects(cloud.preview(root,{provider:'original',action:'start'}),{status:409});
  const rebind=await cloud.recoveryPreview(root,{kind:'rebind',provider:'original',machineId:id}),bound=await cloud.recoveryApply(root,{input:rebind.input,requestId:'rebind-original',revision:rebind.revision,previewDigest:rebind.previewDigest});assert.equal(bound.status,'complete');assert.equal(bound.result?.machine.id,id);assert.equal(bound.result?.desktop.capabilities,'desktop');
  await assert.rejects(cloud.apply(root,{...oldStart.input,requestId:'stale-old-start',revision:oldStart.revision,previewDigest:oldStart.previewDigest}),{status:409});assert.equal(power,0);assert.deepEqual(await cloud.recoveryResume(root,adopted.id),adopted);
  delete process.env[env];const release=await cloud.recoveryPreview(root,{kind:'release-local',provider:'original',machineId:id,acknowledgeUnconfirmed:true,reason:'Keep provider files and the unconfirmed original cloud facts.'});
  const released=await cloud.recoveryApply(root,{input:release.input,requestId:'release-local',revision:release.revision,previewDigest:release.previewDigest});assert.equal(released.status,'complete');assert.equal((await cloud.state(root)).resources.length,0);assert.equal(deletes,0);assert.equal(creates,1);
  process.env[env]='deferred-rotated-key';const restore=await cloud.recoveryPreview(root,{kind:'adopt-create',provider:'original',operationId:unknown.id,machineId:id}),restored=await cloud.recoveryApply(root,{input:restore.input,requestId:'reattach-known',revision:restore.revision,previewDigest:restore.previewDigest});assert.equal(restored.status,'complete');assert.equal(restored.result?.machine.id,id);assert.equal(creates,1);assert.equal(renames,1);
});
