// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp,realpath,rm,unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CloudComputers } from '../src/cloud-computers.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { SharedCloudManagement,cloudManagementInputSchema,cloudManagementScopeId,type CloudManagementInput } from '../src/shared-cloud-management.js';

type FileEnvelope={scopeId:string;kind:string;requestId:string;result:{id:string;status:string;file?:{name:string;bytes:number;sha256:string;href?:string}}};
const sha256=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');

test('phone files retain original bytes, one PUT, immutable private snapshots and identity-only pending cancellation',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'kada-phone-files-'))),dataDir=join(root,'state'),env='KADA_DEFERRED_PHONE_FILES_TOKEN',previous=process.env[env];process.env[env]='original-phone-provider-secret';
  t.after(async()=>{if(previous===undefined)delete process.env[env];else process.env[env]=previous;await rm(root,{recursive:true,force:true});});
  const machineId='bx_23456789';let name='new-provider-name',puts=0,downloads=0,busy=false,remoteBytes=Buffer.from('original phone content');
  const send:typeof fetch=async(input,init)=>{
    const url=new URL(String(input)),method=init?.method??'GET',headers=new Headers(init?.headers);
    if(url.origin==='https://transfer.invalid'){
      assert.equal(headers.get('Authorization'),null);
      if(method==='PUT'){puts++;const parts:Buffer[]=[];for await(const part of init!.body as unknown as AsyncIterable<Uint8Array>)parts.push(Buffer.from(part));remoteBytes=Buffer.concat(parts);throw new Error('Original PUT answer lost after storing its bytes.');}
      assert.equal(method,'GET');downloads++;return new Response(remoteBytes as unknown as BodyInit,{headers:{'Content-Length':String(remoteBytes.length)}});
    }
    assert.equal(headers.get('Authorization'),'Bearer original-phone-provider-secret');
    if(url.pathname==='/api/v1/me')return Response.json({user:{id:'original-provider-account'}});
    if(url.pathname==='/api/v1/sandboxes'&&method==='POST')return Response.json({sandbox:{id:machineId,name,state:'running'}});
    if(url.pathname==='/api/v1/sandboxes/'+machineId){if(method==='PATCH')name=JSON.parse(String(init?.body)).name;return Response.json({sandbox:{id:machineId,name,state:'running'}});}
    const transfer=url.pathname.endsWith('/upload-url')?'upload':'download';assert.equal(url.pathname,'/api/v1/sandboxes/'+machineId+'/files/'+transfer+'-url');assert.equal(method,'POST');
    return Response.json({url:'https://transfer.invalid/'+transfer,method:transfer==='upload'?'PUT':'GET',path:JSON.parse(String(init?.body)).path});
  };
  const cloud=new CloudComputers(dataDir,[{id:'original',name:'Original Boat',provider:'boat',tokenEnv:env,api:'https://boat.invalid/api/v1'}],{fetch:send,busy:()=>busy});t.after(()=>cloud.close());
  const creation=await cloud.preview(root,{provider:'original',action:'create',ttlSeconds:600});assert.equal((await cloud.apply(root,{...creation.input,requestId:'original-create',revision:creation.revision,previewDigest:creation.previewDigest})).status,'complete');
  const devices=new RemoteDevices(dataDir),paired=await devices.pair('original-account','original-phone'),binding=await cloud.managementBinding(root,'original');
  await devices.setSharedCloudManagement('original-account','original-phone',{workspace:root,provider:'original',bindingKey:binding.bindingKey,capabilities:['files']},true);
  const grant=(await devices.cloudManagementGrants('original-account','original-phone'))[0]!,scopeId=cloudManagementScopeId(grant),tokenHash=createHash('sha256').update(paired.token).digest('hex'),actor={accountId:'original-account',deviceId:'original-phone',tokenHash,pairingId:createHash('sha256').update('kada:browser-pairing:'+tokenHash).digest('hex')};
  const shared=new SharedCloudManagement(cloud,devices,()=>true);t.after(()=>shared.close());
  const prepare=async(input:CloudManagementInput,requestId:string)=>{const preview=await shared.preview(actor,scopeId,input);return {requestId,revision:preview.revision,previewDigest:preview.previewDigest,input};};
  const original=Buffer.from('original phone content'),uploadInput={kind:'phone_upload' as const,path:'/tmp/original.bin',name:'original.bin',bytes:original.length,sha256:sha256(original)},uploadCommand=await prepare(uploadInput,'original-phone-upload'),registered=await shared.apply(actor,scopeId,uploadCommand) as FileEnvelope;
  assert.equal(registered.result.status,'awaiting_content');assert.equal(puts,0);
  await assert.rejects(shared.uploadContent(actor,scopeId,registered.result.id,Buffer.from('different file')),{status:409});assert.equal(puts,0);
  const unknown=await shared.uploadContent(actor,scopeId,registered.result.id,original) as FileEnvelope;assert.equal(unknown.result.status,'unknown');assert.equal(puts,1);
  assert.deepEqual(await shared.uploadContent(actor,scopeId,registered.result.id,original),unknown);assert.equal(puts,1);
  assert.equal((await shared.cancelUpload(actor,scopeId,registered.result.id) as FileEnvelope).result.status,'unknown');assert.equal(puts,1);
  assert.equal((await shared.apply(actor,scopeId,uploadCommand) as FileEnvelope).result.status,'unknown');assert.equal(puts,1);
  const downloadCommand=await prepare({kind:'phone_download',path:'/tmp/original.bin',name:'saved.bin'},'original-phone-download'),download=await shared.apply(actor,scopeId,downloadCommand) as FileEnvelope;
  assert.equal(download.result.status,'complete');assert.equal(downloads,1);assert.equal(download.result.file?.href,'/remote/api/cloud-management/'+scopeId+'/phone-files/'+download.result.id);
  assert.deepEqual(download.result.file,{name:'saved.bin',bytes:original.length,sha256:sha256(original),href:download.result.file!.href});
  assert(!JSON.stringify(download).includes(dataDir));assert(!JSON.stringify(download).includes('transfer.invalid'));assert(!JSON.stringify(download).includes(process.env[env]!));
  remoteBytes=Buffer.from('a later cloud file');const saved=await shared.downloadFile(actor,scopeId,download.result.id);assert.deepEqual(saved.content,original);assert.deepEqual(saved.file,{name:'saved.bin',bytes:original.length,sha256:sha256(original)});
  await shared.apply(actor,scopeId,downloadCommand);assert.equal(downloads,1);
  await assert.rejects(shared.downloadFile({...actor,deviceId:'another-phone'},scopeId,download.result.id),{status:401});
  process.env[env]='changed-provider-secret';await assert.rejects(shared.downloadFile(actor,scopeId,download.result.id),{status:409});process.env[env]='original-phone-provider-secret';assert.equal(downloads,1);
  await unlink(join(dataDir,'cloud-phone-files',download.result.id+'.bin'));await assert.rejects(shared.downloadFile(actor,scopeId,download.result.id),{status:410});assert.equal((await shared.receipt(actor,scopeId,downloadCommand) as FileEnvelope).result.status,'lost');assert.equal(downloads,1);
  assert.equal(cloudManagementInputSchema.safeParse({...uploadInput,bytes:2*1024**3+1}).success,false);
  await assert.rejects(shared.preview(actor,scopeId,{kind:'phone_download',path:'/home/user/.ssh/id_rsa',name:'key.txt'}),{status:400});
  const pendingCommand=await prepare({...uploadInput,path:'/tmp/not-sent.bin',name:'pending.bin'},'pending-phone-upload'),pending=await shared.apply(actor,scopeId,pendingCommand) as FileEnvelope;
  busy=true;await assert.rejects(shared.uploadContent(actor,scopeId,pending.result.id,original),{status:409});busy=false;assert.equal(puts,1);
  await devices.setSharedCloudManagement('original-account','original-phone',grant,false);await assert.rejects(shared.uploadContent(actor,scopeId,pending.result.id,original),{status:404});
  assert.equal((await shared.cancelUpload(actor,scopeId,pending.result.id) as FileEnvelope).result.status,'refused');assert.equal((await shared.cancelUpload(actor,scopeId,registered.result.id) as FileEnvelope).result.status,'unknown');assert.equal(puts,1);
  await assert.rejects(shared.cancelUpload({...actor,deviceId:'another-phone'},scopeId,pending.result.id),{status:401});
});
