// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { createHash,generateKeyPairSync,sign } from 'node:crypto';
import { mkdtemp,mkdir,readFile,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { RemoteDevices } from '../src/remote-devices.js';
import { NativeMobile } from '../src/native-mobile.js';
import { NativeComputerLinks } from '../src/native-computer-links.js';
import { remoteComputerBindingHash,remoteComputerId } from '../src/remote-computer-work.js';
import { rawPublic } from '../src/ports/relay/channel.js';

const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
test('owner roster and native key replacement preserve original pairing scopes, reject stale owners and cannot resurrect a revoked key',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-native-key-management-')),targetDir=join(root,'target'),sourceDir=join(root,'source'),env='KADA_DEFERRED_NATIVE_PAIR_TOKEN',old=process.env[env];await mkdir(sourceDir);
  const devices=new RemoteDevices(targetDir),native=new NativeMobile(targetDir,{name:'Synthetic receiver'},'https://receiver.invalid',0,devices),phone=generateKeyPairSync('ed25519'),client=generateKeyPairSync('ed25519'),phoneKey=rawPublic(phone.publicKey).toString('base64url'),clientKey=rawPublic(client.publicKey).toString('base64url');
  const links=new NativeComputerLinks(sourceDir,[{name:'Receiver',origin:'https://receiver.invalid',assistant:{taskId:'11111111-1111-4111-8111-111111111111',tokenEnv:env}}],()=>({computers:[]}));
  t.after(async()=>{await links.close();await native.close();if(old===undefined)delete process.env[env];else process.env[env]=old;await rm(root,{recursive:true,force:true});});
  async function pair(){const issued=await native.offer({accountId:'owner',deviceId:'source'}),url=new URL(issued.url),offer=url.searchParams.get('offer')!,code=url.searchParams.get('code')!,message=Buffer.from(JSON.stringify(['kada/mobile-pair/v1',offer,code,phoneKey])),body={offer,code,deviceKey:phoneKey,signature:sign(null,message,phone.privateKey).toString('base64url')};return {body,paired:await native.pair(body)};}
  const first=await pair(),token=first.paired.token,tokenHash=hash(token),pairingId=hash('kada:browser-pairing:'+tokenHash),host={id:first.paired.id,name:first.paired.name,origin:first.paired.origin,signKey:first.paired.signKey,boxKey:first.paired.boxKey};process.env[env]=token;
  await devices.setSharedThread('owner','source','11111111-1111-4111-8111-111111111111',true,'view');const before=await devices.credentials();
  const bindBody={deviceKey:clientKey,signature:sign(null,Buffer.from(JSON.stringify(['kada/computer-client/v1',host.id,pairingId,clientKey])),client.privateKey).toString('base64url')};await native.bindClient(tokenHash,bindBody);
  await native.pair(first.body);assert.equal((await native.roster()).clients.length,2);
  const peer={name:'Receiver',origin:'https://receiver.invalid',taskId:'11111111-1111-4111-8111-111111111111',tokenEnv:env},computerId=remoteComputerId(peer.origin),bindingHash=remoteComputerBindingHash(peer),linkId=hash(JSON.stringify([computerId,bindingHash,tokenHash]));
  await writeFile(join(sourceDir,'native-computer-links.json'),JSON.stringify({version:1,links:[{id:linkId,computerId,bindingHash,credentialHash:tokenHash,peer,host,accountId:'owner',deviceId:'source',pairingId,privateKey:client.privateKey.export({format:'pem',type:'pkcs8'}).toString(),status:'enabled',revision:1,registered:true,hints:[]}]}));
  const plan=await links.prepareKeyChange(linkId,{revision:1,requestId:'original-key-plan'});assert.equal(plan.status,'prepared');assert.notEqual(plan.newKey,clientKey);assert(!JSON.stringify(plan).includes('PRIVATE KEY'));assert.deepEqual(await links.prepareKeyChange(linkId,{revision:1,requestId:'original-key-plan'}),plan);
  const stored=JSON.parse(await readFile(join(sourceDir,'native-computer-links.json'),'utf8')).keyChanges[0],replacement={requestId:stored.requestId,pairingId:stored.pairingId,oldKey:stored.oldKey,newKey:stored.newKey,oldSignature:stored.oldSignature,newSignature:stored.newSignature};
  await assert.rejects(native.replaceClient(tokenHash,{...replacement,newSignature:replacement.oldSignature}),{status:403});
  const replaced=await native.replaceClient(tokenHash,replacement);assert.equal(replaced.newKey,plan.newKey);assert.deepEqual(await native.replaceClient(tokenHash,replacement),replaced);assert.deepEqual(await devices.credentials(),before);
  let roster=await native.roster();assert.equal(roster.clients.find(row=>row.key===clientKey)!.active,false);assert.equal(roster.clients.find(row=>row.key===plan.newKey)!.active,true);await assert.rejects(native.bindClient(tokenHash,bindBody),{status:403});
  const phoneRow=roster.clients.find(row=>row.key===phoneKey)!;await native.clientControl({requestId:'revoke-phone',key:phoneKey,pairingId,revision:phoneRow.revision,action:'revoke'});await assert.rejects(native.pair(first.body),{status:403});
  const newRow=roster.clients.find(row=>row.key===plan.newKey)!;await native.clientControl({requestId:'revoke-replacement',key:plan.newKey,pairingId,revision:newRow.revision,action:'revoke'});await native.replaceClient(tokenHash,replacement);assert.equal((await native.roster()).clients.find(row=>row.key===plan.newKey)!.active,false);
  await native.revokePairing({accountId:'owner',deviceId:'source',pairingId});assert.equal((await devices.credentials()).length,0);const second=await pair(),currentPair=hash('kada:browser-pairing:'+hash(second.paired.token));assert.notEqual(currentPair,pairingId);
  await assert.rejects(native.revokePairing({accountId:'owner',deviceId:'source',pairingId}),{status:409});await assert.rejects(native.clientControl({requestId:'stale-revocation',key:phoneKey,pairingId,revision:1,action:'revoke'}),{status:409});
  roster=await native.roster();assert.equal(roster.clients.find(row=>row.key===phoneKey)!.active,true);assert.equal(roster.pairings[0]!.pairingId,currentPair);assert.equal((await devices.credentials())[0]!.sharedThreads,undefined);
});
