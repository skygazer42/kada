// Deferred source only; do not execute until validation is requested.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeMobile } from '../src/native-mobile.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { verifyDevice } from '../src/ports/relay/channel.js';
import { desktopHostProofSchema } from '../src/desktop-host-proof.js';

test('desktop proof reuses original native host key and signs the exact short-lived nonce/session binding',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-desktop-proof-'));t.after(()=>rm(root,{recursive:true,force:true}));const devices=new RemoteDevices(root),native=new NativeMobile(root,{name:'Synthetic proof host'},'https://computer.invalid',9988,devices);t.after(()=>native.close());const status=await native.status(),now=Date.now();
  const input={version:1 as const,type:'kada/system-desktop-host/v1' as const,scopeId:'a'.repeat(64),driverKey:'b'.repeat(64),deviceId:'original-device',sessionId:'original-session',physicalSession:'win-'+'c'.repeat(64),nonce:'d'.repeat(43),issuedAt:now,expiresAt:now+30000};
  const proof=await native.signDesktopHostProof(input),payload=Buffer.from(proof.payload,'base64');assert.equal(proof.computerId,status.id);assert.equal(verifyDevice(proof.signKey,payload,proof.signature),true);
  const fields=desktopHostProofSchema.parse(JSON.parse(payload.toString('utf8')));assert.equal(fields.nonce,input.nonce);assert.equal(fields.physicalSession,input.physicalSession);assert.equal(fields.driverKey,input.driverKey);
  const changed=Buffer.from(payload);changed[changed.length-2]^=1;assert.equal(verifyDevice(proof.signKey,changed,proof.signature),false);
  assert.throws(()=>desktopHostProofSchema.parse({...fields,expiresAt:now+60000}));
});
