// Deferred source only; do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash,randomUUID } from 'node:crypto';
import { mkdtemp,realpath,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CloudComputers } from '../src/cloud-computers.js';
import type { CloudDesktopViewer,CloudViewerAccess } from '../src/cloud-desktop-viewer.js';
import { SharedCloudDesktops,cloudDesktopScopeId,type SharedCloudDesktop } from '../src/shared-cloud-desktops.js';
import { RemoteDevices } from '../src/remote-devices.js';

test('paired cloud viewer retains exact original share generation, request and identity-only cleanup',async t=>{
  const workspace=await realpath(await mkdtemp(join(tmpdir(),'kada-paired-desktop-')));t.after(()=>rm(workspace,{recursive:true,force:true}));
  const devices=new RemoteDevices(workspace),paired=await devices.pair('original-account','original-phone');
  const descriptor={workspace,provider:'original-boat',machineId:'bx_23456789',revision:3};await devices.setSharedCloudDesktop('original-account','original-phone',descriptor,true);
  const grant=(await devices.cloudDesktopGrants('original-account','original-phone'))[0]!,scopeId=cloudDesktopScopeId(grant),actor={accountId:'original-account',deviceId:'original-phone',tokenHash:createHash('sha256').update(paired.token).digest('hex'),pairingId:createHash('sha256').update('kada:browser-pairing:'+createHash('sha256').update(paired.token).digest('hex')).digest('hex')};
  let inputs=0,takes=0;let scope:CloudViewerAccess|undefined;let held=false;
  const viewId='a'.repeat(43),snapshot=()=>({id:viewId,provider:descriptor.provider,machineId:descriptor.machineId,state:held?'ready':'closed',held,computerMode:held?'user':'agent',canView:held,createdAt:1,error:null});
  const viewer={open:async(_workspace:string,_provider:string,_input:unknown,_live:unknown,access?:CloudViewerAccess)=>{scope=access;return access!(async()=>{if(!held){held=true;takes++;}return {...snapshot(),url:'https://original.invalid/remote/cloud-desktop/viewer#'+'b'.repeat(43)};});},receipt:()=>snapshot(),closeForProject:async()=>{held=false;return snapshot();}} as unknown as Pick<CloudDesktopViewer,'open'|'receipt'|'closeForProject'>;
  const cloud={viewerTarget:async(project:string,provider:string,input:{machineId:string;revision:number})=>{assert.equal(project,workspace);assert.equal(provider,descriptor.provider);assert.deepEqual(input,{machineId:descriptor.machineId,revision:3});return {bridge:{status:()=>({mode:held?'user':'agent'})}};}} as unknown as Pick<CloudComputers,'viewerTarget'>;
  const shared=new SharedCloudDesktops(cloud,viewer,devices,()=>true);t.after(()=>shared.close());
  assert.equal((await shared.list(actor))[0]!.scopeId,scopeId);
  const input={requestId:'original-viewer',machineId:descriptor.machineId,revision:3};const opened=await shared.open(actor,scopeId,input);assert.equal(opened.result.id,viewId);await shared.open(actor,scopeId,input);assert.equal(takes,1);
  await scope!(async()=>{inputs++;});assert.equal(inputs,1);
  await devices.setSharedCloudDesktop('original-account','original-phone',grant,false);
  await assert.rejects(scope!(async()=>{inputs++;}),{status:404});assert.equal(inputs,1);const receipt=await shared.receipt(actor,scopeId,input);assert.equal(receipt.result?.id,viewId);assert.equal(receipt.result?.canView,false);
  await devices.setSharedCloudDesktop('original-account','original-phone',descriptor,true);const next=(await devices.cloudDesktopGrants('original-account','original-phone'))[0]!;assert.notEqual(next.grantId,grant.grantId);assert.notEqual(cloudDesktopScopeId(next),scopeId);
  await assert.rejects(shared.open(actor,scopeId,input),{status:404});await assert.rejects(devices.setSharedCloudDesktop('original-account','original-phone',grant,false),{status:409});
  const closed=await shared.closeView(actor,scopeId,viewId,{requestId:'return-original'});assert.equal(closed.result.held,false);
  await assert.rejects(shared.closeView({...actor,deviceId:'another-device'},scopeId,viewId,{requestId:'wrong-holder'}),{status:401});
  assert(!JSON.stringify(opened).includes(workspace));assert(!JSON.stringify(opened).includes(paired.token));
});
