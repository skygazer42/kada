// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { createHash,generateKeyPairSync,sign } from 'node:crypto';
import { mkdtemp,mkdir,readFile,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativeMobile } from '../src/native-mobile.js';
import { NativeComputerLinks } from '../src/native-computer-links.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { RemoteComputerWork,remoteComputerBindingHash,remoteComputerId } from '../src/remote-computer-work.js';
import { rawPublic } from '../src/ports/relay/channel.js';
import { Workspace } from '../src/workspace.js';

const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
test('lost client keys need exact owner approval; host recovery requires a fresh pairing and old work stays local',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-native-recovery-')),source=join(root,'source'),target=join(root,'target'),env='KADA_DEFERRED_IDENTITY_RECOVERY',beforeEnv=process.env[env];await mkdir(source);
  const workspace=(await Workspace.open(root,{create:false})).root,devices=new RemoteDevices(target),native=new NativeMobile(target,{name:'Synthetic original host'},'https://receiver.invalid',0,devices),client=generateKeyPairSync('ed25519'),clientKey=rawPublic(client.publicKey).toString('base64url'),phone=generateKeyPairSync('ed25519'),phoneKey=rawPublic(phone.publicKey).toString('base64url');
  const issued=new URL((await native.offer({accountId:'owner',deviceId:'source'})).url),offer=issued.searchParams.get('offer')!,code=issued.searchParams.get('code')!,paired=await native.pair({offer,code,deviceKey:phoneKey,signature:sign(null,Buffer.from(JSON.stringify(['kada/mobile-pair/v1',offer,code,phoneKey])),phone.privateKey).toString('base64url')});
  const peer={name:'Original',origin:'https://receiver.invalid',taskId:'11111111-1111-4111-8111-111111111111',tokenEnv:env},computer={name:peer.name,origin:peer.origin,assistant:{taskId:peer.taskId,tokenEnv:env}},computerId=remoteComputerId(peer.origin),bindingHash=remoteComputerBindingHash(peer),tokenHash=hash(paired.token),pairingId=hash('kada:browser-pairing:'+tokenHash),linkId=hash(JSON.stringify([computerId,bindingHash,tokenHash])),host={id:paired.id,name:paired.name,origin:paired.origin,signKey:paired.signKey,boxKey:paired.boxKey};process.env[env]=paired.token;
  await devices.setSharedThread('owner','source',peer.taskId,true,'view');const originalGrants=await devices.credentials();
  const links=new NativeComputerLinks(source,[computer],()=>({computers:[]})),work=new RemoteComputerWork(source,[computer],{routeInfo:peer=>links.routeInfo(peer),request:async()=>{throw new Error('Retired work must not contact any computer.');}});
  t.after(async()=>{await links.close();await work.close();await native.close();if(beforeEnv===undefined)delete process.env[env];else process.env[env]=beforeEnv;await rm(root,{recursive:true,force:true});});
  const link={id:linkId,computerId,bindingHash,credentialHash:tokenHash,peer,host,accountId:'owner',deviceId:'source',pairingId,clientKey,privateKey:client.privateKey.export({format:'pem',type:'pkcs8'}).toString(),status:'enabled',revision:1,registered:true,hints:[]};
  await writeFile(join(source,'native-computer-links.json'),JSON.stringify({version:1,links:[link]}));
  const selection=(await work.catalog())[0]!,body={computerId,bindingHash,selectionHash:selection.selectionHash!,requestId:'original-dispatch',message:'Retain this original work.'},job=await work.dispatch(body,{workspace});
  const saved=JSON.parse(await readFile(join(source,'remote-computer-work.json'),'utf8')),legacy={...saved.jobs[0],id:hash('legacy-work'),requestId:'legacy-work',messageId:'legacy-work',state:'settled',result:{requestId:'legacy-result',status:'completed',current:true,summary:'Original cached result',artifacts:[]},files:[{artifact:hash('artifact'),path:'already-collected.txt',sha256:hash('bytes'),bytes:5}]};delete legacy.selectionHash;delete legacy.delivery;saved.jobs.push(legacy);await writeFile(join(source,'remote-computer-work.json'),JSON.stringify(saved));
  link.privateKey='corrupt original private material';await writeFile(join(source,'native-computer-links.json'),JSON.stringify({version:1,links:[link]}));assert.equal((await links.list())[0]!.keyAvailable,false);
  await assert.rejects(links.enroll(computerId,{bindingHash}),{status:409});const plan=await links.prepareRecovery(linkId,{kind:'recover-client',revision:1,requestId:'recover-original-client'});assert.deepEqual(await links.prepareRecovery(linkId,{kind:'recover-client',revision:1,requestId:'recover-original-client'}),plan);assert(!JSON.stringify(plan).includes('PRIVATE KEY'));
  const approval={requestId:'approve-original-recovery',key:plan.newKey,accountId:'owner',deviceId:'source',pairingId};await assert.rejects(native.approveClient({...approval,pairingId:hash('stale-pairing')}),{status:409});const receipt=await native.approveClient(approval);assert.deepEqual(await native.approveClient(approval),receipt);assert.deepEqual(await devices.credentials(),originalGrants);
  await native.clientControl({requestId:'withdraw-approved-key',key:plan.newKey,pairingId,revision:receipt.revision,action:'revoke'});await native.approveClient(approval);assert.equal((await native.roster()).clients.find(row=>row.key===plan.newKey)!.active,false);await links.stopRecovery(plan.id);
  const replacementSigning=generateKeyPairSync('ed25519'),signKey=rawPublic(replacementSigning.publicKey).toString('base64url'),replacement={...host,id:createHash('sha256').update(rawPublic(replacementSigning.publicKey)).digest().subarray(0,16).toString('base64url'),signKey};
  await assert.rejects(links.prepareRecovery(linkId,{kind:'replace-host',revision:1,requestId:'same-bearer-refused',host:replacement,accountId:'owner',deviceId:'source'}),{status:409});process.env[env]='b'.repeat(43);
  const hostPlan=await links.prepareRecovery(linkId,{kind:'replace-host',revision:1,requestId:'explicit-new-host',host:replacement,accountId:'owner',deviceId:'source'});assert.equal(hostPlan.identity,replacement.id);assert.notEqual(hostPlan.pairingId,pairingId);
  await work.retireComputerIdentity(computerId,hostPlan.id);assert.equal((await work.retireComputerIdentity(computerId,hostPlan.id)).retired,0);
  const retained=await work.refresh(job.id,workspace);assert.equal(retained.state,job.state);assert.equal(retained.identityRetired?.recoveryId,hostPlan.id);assert.equal((await work.refresh(legacy.id,workspace)).result?.summary,'Original cached result');assert.equal((await work.list(workspace))[1]!.files[0]!.path,'already-collected.txt');
  await assert.rejects(work.deliveryControl(job.id,workspace,{action:'resume'}),{status:409});await assert.rejects(work.collect(legacy.id,workspace,{artifact:hash('artifact'),destination:'never-read-from-new-host.txt'}),{status:409});assert.equal((await work.dispatch({computerId,bindingHash,requestId:body.requestId,message:body.message},{workspace})).id,job.id);
  await links.stopRecovery(hostPlan.id);const legacySelection=(await work.catalog())[0]!;assert.notEqual(legacySelection.selectionHash,selection.selectionHash);await assert.rejects(work.dispatch({...body,requestId:'stale-selection'},{workspace}),{status:409});
});
