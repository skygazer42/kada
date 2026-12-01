// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp,open,realpath,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CloudComputers } from '../src/cloud-computers.js';
import { BoatProvider } from '../src/ports/boat-provider.js';
import { writeBoatPhonePart,uploadCachedBoatPhoneFile } from '../src/ports/boat-desktop-files.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { SharedCloudManagement,cloudManagementInputSchema,cloudManagementScopeId,type CloudManagementInput } from '../src/shared-cloud-management.js';

const chunkBytes=1024**2,digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
type Envelope={scopeId:string;kind:string;requestId:string;result:{id:string;status:string;receivedBytes?:number;file?:{name:string;bytes:number;sha256:string;href?:string}}};

test('phone chunks resume original stored progress, compare replays, commit once and read immutable bounded parts',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'kada-phone-chunks-'))),dataDir=join(root,'state'),env='KADA_DEFERRED_PHONE_CHUNKS_TOKEN',previous=process.env[env];process.env[env]='original-chunks-provider-secret';
  t.after(async()=>{if(previous===undefined)delete process.env[env];else process.env[env]=previous;await rm(root,{recursive:true,force:true});});
  const original=Buffer.alloc(6*chunkBytes+137);for(let offset=0;offset<original.length;offset++)original[offset]=offset%251;
  const machineId='bx_23456789';let name='new-provider-name',puts=0,downloads=0,busy=false,remoteBytes=Buffer.from(original);
  const send:typeof fetch=async(input,init)=>{
    const url=new URL(String(input)),method=init?.method??'GET',headers=new Headers(init?.headers);
    if(url.origin==='https://transfer.invalid'){
      assert.equal(headers.get('Authorization'),null);
      if(method==='PUT'){puts++;const chunks:Buffer[]=[];for await(const part of init!.body as unknown as AsyncIterable<Uint8Array>)chunks.push(Buffer.from(part));remoteBytes=Buffer.concat(chunks);throw new Error('The original cloud PUT answer was lost after receiving all bytes.');}
      assert.equal(method,'GET');downloads++;let offset=0;return new Response(new ReadableStream<Uint8Array>({pull(controller){if(offset===remoteBytes.length){controller.close();return;}const next=Math.min(remoteBytes.length,offset+700_001);controller.enqueue(remoteBytes.subarray(offset,next));offset=next;}}),{headers:{'Content-Length':String(remoteBytes.length)}});
    }
    assert.equal(headers.get('Authorization'),'Bearer original-chunks-provider-secret');
    if(url.pathname==='/api/v1/me')return Response.json({user:{id:'original-provider-account'}});
    if(url.pathname==='/api/v1/sandboxes'&&method==='POST')return Response.json({sandbox:{id:machineId,name,state:'running'}});
    if(url.pathname==='/api/v1/sandboxes/'+machineId){if(method==='PATCH')name=JSON.parse(String(init?.body)).name;return Response.json({sandbox:{id:machineId,name,state:'running'}});}
    const transfer=url.pathname.endsWith('/upload-url')?'upload':'download';assert.equal(url.pathname,'/api/v1/sandboxes/'+machineId+'/files/'+transfer+'-url');assert.equal(method,'POST');return Response.json({url:'https://transfer.invalid/'+transfer,method:transfer==='upload'?'PUT':'GET',path:JSON.parse(String(init?.body)).path});
  };
  const provider={id:'original',name:'Original Boat',provider:'boat' as const,tokenEnv:env,api:'https://boat.invalid/api/v1'},cloud=new CloudComputers(dataDir,[provider],{fetch:send,busy:()=>busy});t.after(()=>cloud.close());
  const creation=await cloud.preview(root,{provider:'original',action:'create',ttlSeconds:600});assert.equal((await cloud.apply(root,{...creation.input,requestId:'original-create',revision:creation.revision,previewDigest:creation.previewDigest})).status,'complete');
  const devices=new RemoteDevices(dataDir),paired=await devices.pair('original-account','original-phone'),binding=await cloud.managementBinding(root,'original');await devices.setSharedCloudManagement('original-account','original-phone',{workspace:root,provider:'original',bindingKey:binding.bindingKey,capabilities:['files']},true);
  const grant=(await devices.cloudManagementGrants('original-account','original-phone'))[0]!,scopeId=cloudManagementScopeId(grant),tokenHash=digest(Buffer.from(paired.token)),actor={accountId:'original-account',deviceId:'original-phone',tokenHash,pairingId:digest(Buffer.from('kada:browser-pairing:'+tokenHash))};
  const firstShared=new SharedCloudManagement(cloud,devices,()=>true);t.after(()=>firstShared.close());
  const prepare=async(shared:SharedCloudManagement,input:CloudManagementInput,requestId:string)=>{const preview=await shared.preview(actor,scopeId,input);return {requestId,revision:preview.revision,previewDigest:preview.previewDigest,input};};
  const command=await prepare(firstShared,{kind:'phone_upload',path:'/tmp/chunks.bin',name:'chunks.bin',bytes:original.length,sha256:digest(original)},'original-chunks'),registered=await firstShared.apply(actor,scopeId,command) as Envelope,id=registered.result.id;
  assert.equal(registered.result.status,'awaiting_content');assert.equal(registered.result.receivedBytes,0);assert.equal(puts,0);
  await assert.rejects(firstShared.uploadContent(actor,scopeId,id,original),{status:413});await assert.rejects(firstShared.uploadPart(actor,scopeId,id,1,original.subarray(0,chunkBytes)),{status:400});await assert.rejects(firstShared.uploadPart(actor,scopeId,id,chunkBytes,original.subarray(chunkBytes,2*chunkBytes)),{status:409});
  const accepted=await firstShared.uploadPart(actor,scopeId,id,0,original.subarray(0,chunkBytes)) as Envelope;assert.equal(accepted.result.receivedBytes,chunkBytes);assert.equal(puts,0);assert.deepEqual(await firstShared.uploadPart(actor,scopeId,id,0,original.subarray(0,chunkBytes)),accepted);
  await assert.rejects(firstShared.uploadPart(actor,scopeId,id,0,Buffer.alloc(chunkBytes)),{status:409});await assert.rejects(firstShared.commitUpload(actor,scopeId,id),{status:409});
  // An interrupted disk write can leave an unacknowledged matching prefix, but never permits different bytes.
  const partial=await open(join(dataDir,'cloud-phone-files',id+'.bin.upload'),'r+');try{await partial.write(original.subarray(chunkBytes,chunkBytes+31),0,31,chunkBytes);await partial.sync();}finally{await partial.close();}
  await cloud.close();const resumedCloud=new CloudComputers(dataDir,[provider],{fetch:send,busy:()=>busy});t.after(()=>resumedCloud.close());const shared=new SharedCloudManagement(resumedCloud,devices,()=>true);t.after(()=>shared.close());
  assert.equal((await shared.receipt(actor,scopeId,command) as Envelope).result.receivedBytes,chunkBytes);
  for(let offset=chunkBytes;offset<original.length;offset+=chunkBytes){const acceptedPart=await shared.uploadPart(actor,scopeId,id,offset,original.subarray(offset,Math.min(original.length,offset+chunkBytes))) as Envelope;assert.equal(acceptedPart.result.receivedBytes,Math.min(original.length,offset+chunkBytes));assert.equal(acceptedPart.result.status,'awaiting_content');}
  busy=true;await assert.rejects(shared.commitUpload(actor,scopeId,id),{status:409});busy=false;process.env[env]='changed-account';await assert.rejects(shared.commitUpload(actor,scopeId,id),{status:409});process.env[env]='original-chunks-provider-secret';assert.equal(puts,0);
  const unknown=await shared.commitUpload(actor,scopeId,id) as Envelope;assert.equal(unknown.result.status,'unknown');assert.equal(unknown.result.receivedBytes,original.length);assert.equal(puts,1);assert.deepEqual(remoteBytes,original);
  assert.deepEqual(await shared.commitUpload(actor,scopeId,id),unknown);assert.equal((await shared.cancelUpload(actor,scopeId,id) as Envelope).result.status,'unknown');assert.equal(puts,1);assert.equal((await shared.uploadPart(actor,scopeId,id,0,original.subarray(0,chunkBytes)) as Envelope).result.status,'unknown');assert.equal(puts,1);
  const downloadCommand=await prepare(shared,{kind:'phone_download',path:'/tmp/chunks.bin',name:'saved.bin'},'original-snapshot'),download=await shared.apply(actor,scopeId,downloadCommand) as Envelope;assert.equal(download.result.status,'complete');assert.equal(download.result.file?.bytes,original.length);assert.equal(downloads,1);
  await assert.rejects(shared.downloadFile(actor,scopeId,download.result.id),{status:413});remoteBytes=Buffer.from('changed later cloud bytes');const received:Buffer[]=[];
  for(let offset=0;offset<original.length;offset+=chunkBytes){const part=await shared.downloadPart(actor,scopeId,download.result.id,offset);assert.equal(part.offset,offset);assert.equal(part.nextOffset,Math.min(original.length,offset+chunkBytes));assert(part.content.length<=chunkBytes);assert.equal(part.sha256,digest(part.content));assert.equal(part.file.sha256,digest(original));received.push(part.content);}
  assert.deepEqual(Buffer.concat(received),original);assert.equal(downloads,1);assert.equal((await shared.downloadPart(actor,scopeId,download.result.id,0)).sha256,digest(original.subarray(0,chunkBytes)));
  await assert.rejects(shared.downloadPart({...actor,deviceId:'another-phone'},scopeId,download.result.id,0),{status:401});await assert.rejects(shared.downloadPart(actor,scopeId,download.result.id,17),{status:400});
  const snapshot=await open(join(dataDir,'cloud-phone-files',download.result.id+'.bin'),'r+');try{await snapshot.write(Buffer.from('x'),0,1,0);await snapshot.sync();}finally{await snapshot.close();}await assert.rejects(shared.downloadPart(actor,scopeId,download.result.id,0),{status:410});assert.equal((await shared.receipt(actor,scopeId,downloadCommand) as Envelope).result.status,'lost');assert.equal(downloads,1);
  const pendingCommand=await prepare(shared,{kind:'phone_upload',path:'/tmp/cancelled.bin',name:'cancelled.bin',bytes:original.length,sha256:digest(original)},'cancel-partial'),pending=await shared.apply(actor,scopeId,pendingCommand) as Envelope;await shared.uploadPart(actor,scopeId,pending.result.id,0,original.subarray(0,chunkBytes));await devices.setSharedCloudManagement('original-account','original-phone',grant,false);
  assert.equal((await shared.cancelUpload(actor,scopeId,pending.result.id) as Envelope).result.status,'refused');await assert.rejects(open(join(dataDir,'cloud-phone-files',pending.result.id+'.bin.upload'),'r'),{code:'ENOENT'});assert.equal((await shared.cancelUpload(actor,scopeId,id) as Envelope).result.status,'unknown');assert.equal(puts,1);
  assert.equal(cloudManagementInputSchema.safeParse({...command.input,bytes:2*1024**3}).success,true);assert.equal(cloudManagementInputSchema.safeParse({...command.input,bytes:2*1024**3+1}).success,false);assert(!JSON.stringify(download).includes(dataDir));assert(!JSON.stringify(download).includes('transfer.invalid'));
});

test('chunk commit checks the whole original digest before sent and supports a zero-byte original file',async t=>{
  const dataDir=await realpath(await mkdtemp(join(tmpdir(),'kada-phone-commit-'))),env='KADA_DEFERRED_PHONE_COMMIT_TOKEN',previous=process.env[env];process.env[env]='original-commit-provider-secret';t.after(async()=>{if(previous===undefined)delete process.env[env];else process.env[env]=previous;await rm(dataDir,{recursive:true,force:true});});
  let sent=0,puts=0,links=0;const received:Buffer[]=[];
  const send:typeof fetch=async(input,init)=>{const url=new URL(String(input));assert(sent>0);if(url.origin==='https://transfer.invalid'){assert.equal(new Headers(init?.headers).get('Authorization'),null);assert.equal(init?.method,'PUT');puts++;for await(const chunk of init!.body as unknown as AsyncIterable<Uint8Array>)received.push(Buffer.from(chunk));return new Response(null,{status:200});}links++;return Response.json({url:'https://transfer.invalid/upload',method:'PUT',path:JSON.parse(String(init?.body)).path});};
  const client=new BoatProvider({id:'original',name:'Original Boat',provider:'boat',tokenEnv:env,api:'https://boat.invalid/api/v1'},send),bytes=Buffer.from('original reviewed bytes'),id=digest(Buffer.from('exact-nonempty-work')),signal=new AbortController().signal;
  assert.equal(await writeBoatPhonePart(dataDir,id,bytes.length,0,0,bytes,signal),bytes.length);
  await assert.rejects(uploadCachedBoatPhoneFile(client,'bx_23456789','/tmp/original.bin',dataDir,id,{bytes:bytes.length,sha256:'0'.repeat(64)},signal,async()=>{sent++;}),{status:409});assert.equal(sent,0);assert.equal(links,0);assert.equal(puts,0);
  const complete=await uploadCachedBoatPhoneFile(client,'bx_23456789','/tmp/original.bin',dataDir,id,{bytes:bytes.length,sha256:digest(bytes)},signal,async()=>{sent++;});assert.deepEqual(complete,{path:'/tmp/original.bin',bytes:bytes.length,sha256:digest(bytes)});assert.equal(sent,1);assert.equal(puts,1);assert.deepEqual(Buffer.concat(received),bytes);
  const empty=await uploadCachedBoatPhoneFile(client,'bx_23456789','/tmp/empty.bin',dataDir,digest(Buffer.from('exact-empty-work')),{bytes:0,sha256:digest(Buffer.alloc(0))},signal,async()=>{sent++;});assert.equal(empty.bytes,0);assert.equal(empty.sha256,digest(Buffer.alloc(0)));assert.equal(sent,2);assert.equal(puts,2);
});
