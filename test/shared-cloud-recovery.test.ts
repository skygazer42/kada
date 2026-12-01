// Deferred source only; do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp,realpath,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CloudComputers } from '../src/cloud-computers.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { SharedCloudManagement,cloudManagementScopeId } from '../src/shared-cloud-management.js';

test('native recovery requires its own exact grant and retains original identity-only cleanup',async t=>{
  const workspace=await realpath(await mkdtemp(join(tmpdir(),'kada-native-recovery-')));t.after(()=>rm(workspace,{recursive:true,force:true}));
  const devices=new RemoteDevices(workspace),paired=await devices.pair('synthetic-account','original-phone'),tokenHash=createHash('sha256').update(paired.token).digest('hex');
  const actor={accountId:'synthetic-account',deviceId:'original-phone',tokenHash,pairingId:createHash('sha256').update('kada:browser-pairing:'+tokenHash).digest('hex')};
  const descriptor={workspace,provider:'original-boat',bindingKey:'a'.repeat(64)};let mutations=0;
  const cloud={managementBinding:async()=>({...descriptor,name:'Synthetic'}),nativeRecoveryState:async()=>({scopeId:'synthetic'}),nativeRecoveryReceipt:async()=>({recorded:true}),nativeRecoveryStop:async()=>{mutations++;return {stopped:true};}} as unknown as CloudComputers;
  const service=new SharedCloudManagement(cloud,devices,()=>true);t.after(()=>service.close());
  await devices.setSharedCloudManagement(actor.accountId,actor.deviceId,{...descriptor,capabilities:['lifecycle']},true);
  const old=(await devices.cloudManagementGrants(actor.accountId,actor.deviceId))[0]!;await assert.rejects(service.recoveryState(actor,cloudManagementScopeId(old)),{status:403});
  await devices.setSharedCloudManagement(actor.accountId,actor.deviceId,{...descriptor,capabilities:['recovery']},true);
  const grant=(await devices.cloudManagementGrants(actor.accountId,actor.deviceId))[0]!,scopeId=cloudManagementScopeId(grant);assert.notEqual(scopeId,cloudManagementScopeId(old));
  await service.recoveryState(actor,scopeId);
  const body={requestId:'original-recovery',revision:1,previewDigest:'b'.repeat(64),input:{kind:'rebind',machineId:'bx_23456789'}};
  await assert.rejects(service.recoveryPreview(actor,scopeId,{...body.input,provider:'another-provider'}),{status:400});
  await devices.setSharedCloudManagement(actor.accountId,actor.deviceId,grant,false);
  await assert.rejects(service.recoveryState(actor,scopeId),{status:404});await assert.rejects(service.recoveryApply(actor,scopeId,body),{status:404});
  assert.deepEqual(await service.recoveryReceipt(actor,scopeId,body),{recorded:true});assert.deepEqual(await service.recoveryStop(actor,scopeId,body),{stopped:true});assert.equal(mutations,1);
  await assert.rejects(service.recoveryStop({...actor,deviceId:'another-phone'},scopeId,body),{status:401});assert.equal(mutations,1);
});
