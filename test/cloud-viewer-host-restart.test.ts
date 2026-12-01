// Deferred source only. Do not execute until the user explicitly resumes validation.
import assert from 'node:assert/strict';
import { createHash,randomUUID } from 'node:crypto';
import { mkdtemp,readFile,realpath,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test,{type TestContext } from 'node:test';
import { CloudComputers,type CloudViewerOriginal } from '../src/cloud-computers.js';
import { createCloudDesktopViewer,type CloudDesktopViewer } from '../src/cloud-desktop-viewer.js';
import type { ComputerBridge } from '../src/computer.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { SharedCloudDesktops,cloudDesktopScopeId } from '../src/shared-cloud-desktops.js';

const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function fixture(t:TestContext,restoreOriginal:boolean){
  const workspace=await realpath(await mkdtemp(join(tmpdir(),'kada-deferred-viewer-restart-'))),file=join(workspace,'cloud-computers.json');
  const tokenEnv='KADA_DEFERRED_G02_'+randomUUID().replaceAll('-',''),token='deferred-provider-secret';process.env[tokenEnv]=token;
  const config={id:'original-boat',name:'Original',provider:'boat' as const,tokenEnv,api:'https://boat.invalid/api/v1'},machineId='bx_23456789',expectedName='kada-original-viewer',revision=3;
  const resourceKey=hash([config.id,workspace]),bindingHash=hash(config),credentialHash=createHash('sha256').update(token).digest('hex'),driver=hash(['boat-desktop-v1',resourceKey,machineId,expectedName,bindingHash,credentialHash]);
  const devices=new RemoteDevices(workspace),paired=await devices.pair('original-account','original-phone');
  await devices.setSharedCloudDesktop('original-account','original-phone',{workspace,provider:config.id,machineId,revision},true);
  const grant=(await devices.cloudDesktopGrants('original-account','original-phone'))[0]!,scopeId=cloudDesktopScopeId(grant),tokenHash=createHash('sha256').update(paired.token).digest('hex');
  const actor={accountId:'original-account',deviceId:'original-phone',tokenHash,pairingId:createHash('sha256').update('kada:browser-pairing:'+tokenHash).digest('hex')},actorKey=hash([actor.accountId,actor.deviceId,actor.pairingId,actor.tokenHash]);
  const input={requestId:'original-view',machineId,revision},internal={...input,requestId:'paired-'+hash([actorKey,scopeId,input.requestId])},now=Date.now(),id='V'.repeat(43);
  const original:CloudViewerOriginal={id,route:'/remote/cloud-desktop/viewer',requestKey:hash(['/remote/cloud-desktop/viewer',workspace,config.id,internal.requestId]),fingerprint:hash(internal),workspace,provider:config.id,input:internal,resourceKey,expectedName,driver,bindingHash,credentialHash,shared:{actor:actorKey,scopeId,grantId:grant.grantId,requestId:input.requestId,fingerprint:hash(input)},state:'open',createdAt:now,expiresAt:now+8*60*60_000};
  await writeFile(file,JSON.stringify({version:1,installationId:randomUUID(),revision:1,resources:[{key:resourceKey,workspace,provider:config.id,bindingHash,credentialHash,revision,machine:{id:machineId,state:'running',name:expectedName},expectedName,createdAt:now,desktopEnabled:true,desktopCapabilities:'desktop',...(restoreOriginal?{humanHold:{owner:id,driver}}:{})}],operations:[],work:[],recoveries:[],...(restoreOriginal?{viewers:[original]}:{})}));
  let bridge:ComputerBridge|undefined,takes=0,returns=0;const providerCalls:string[]=[],viewers:CloudDesktopViewer[]=[];
  const fetcher:typeof fetch=async(value,init)=>{const url=new URL(String(value));providerCalls.push((init?.method??'GET')+' '+url.pathname);if(url.pathname==='/api/v1/sandboxes/'+machineId+'/desktop'&&init?.method==='POST')return Response.json({desktopUrl:'https://desktop.boat.invalid/vnc.html?_token=ephemeral-vnc#password=ephemeral-password'});assert.equal(url.pathname,'/api/v1/sandboxes/'+machineId);assert(!init?.method||init.method==='GET');return Response.json({sandbox:{id:machineId,state:'running',name:expectedName}});};
  const cloud=new CloudComputers(workspace,[config],{fetch:fetcher,desktopChanged:(_profile,value)=>{bridge=value;}});
  t.after(async()=>{for(const viewer of viewers)await viewer.close();await cloud.close();delete process.env[tokenEnv];await rm(workspace,{recursive:true,force:true});});
  await cloud.restoreDesktops();assert(bridge);assert.equal(providerCalls.length,0);
  const viewer=()=>{const value=createCloudDesktopViewer(cloud,'https://original.invalid',async()=>({}),async(_profile,_driver,action,owner)=>{assert(owner);if(action==='takeover'){takes++;const saved=JSON.parse(await readFile(file,'utf8')) as {viewers:CloudViewerOriginal[]};assert(saved.viewers.some(row=>row.id===owner&&row.state==='open'&&row.shared?.actor===actorKey));return bridge!.takeover(owner);}returns++;return bridge!.returnControl(owner);},'/remote/cloud-desktop/viewer');viewers.push(value);return value;};
  const desktop=viewer(),shared=new SharedCloudDesktops(cloud,desktop,devices,()=>true);t.after(()=>shared.close());
  return {workspace,file,cloud,bridge,devices,grant,scopeId,actor,input,original,desktop,shared,viewer,providerCalls,takes:()=>takes,returns:()=>returns};
}

test('viewer intent precedes takeover and the same closed request cannot create another effect',async t=>{
  const f=await fixture(t,false),opened=await f.shared.open(f.actor,f.scopeId,f.input);
  assert.equal(opened.result.state,'ready');assert.equal(f.takes(),1);
  assert.equal((await f.shared.open(f.actor,f.scopeId,f.input)).result.id,opened.result.id);assert.equal(f.takes(),1);
  const raw=await readFile(f.file,'utf8');assert(!raw.includes('ephemeral-vnc'));assert(!raw.includes('ephemeral-password'));assert(!raw.includes('deferred-provider-secret'));
  const closed=await f.shared.closeView(f.actor,f.scopeId,opened.result.id,{requestId:'close-original'});assert.equal(closed.result.state,'closed');assert.equal(closed.result.held,false);
  const repeated=await f.shared.open(f.actor,f.scopeId,f.input);assert.equal(repeated.result.id,opened.result.id);assert.equal(repeated.result.state,'closed');assert.equal(repeated.url,null);assert.equal(f.takes(),1);
});

test('restored paired receipts and identity-only close retain the original actor and withdrawn scope',async t=>{
  const f=await fixture(t,true),receipt=await f.shared.receipt(f.actor,f.scopeId,f.input);
  assert.equal(receipt.result?.id,f.original.id);assert.equal(receipt.result?.held,true);assert.equal(receipt.result?.canView,false);assert.equal(f.providerCalls.length,0);
  await f.devices.setSharedCloudDesktop(f.actor.accountId,f.actor.deviceId,f.grant,false);
  await assert.rejects(f.shared.receipt(f.actor,f.scopeId,{...f.input,revision:f.input.revision+1}),{status:409});
  const restarted=new SharedCloudDesktops(f.cloud,f.desktop,f.devices,()=>true);t.after(()=>restarted.close());
  await assert.rejects(restarted.closeView({...f.actor,deviceId:'another-phone'},f.scopeId,f.original.id,{requestId:'wrong-holder'}),{status:401});
  await assert.rejects(restarted.closeView(f.actor,f.scopeId,'X'.repeat(43),{requestId:'missing-view'}),{status:404});
  const closed=await restarted.closeView(f.actor,f.scopeId,f.original.id,{requestId:'close-after-restart'});assert.equal(closed.result.held,false);assert.equal(closed.result.state,'closed');assert.equal(f.returns(),1);assert.equal(f.takes(),0);
  const after=new SharedCloudDesktops(f.cloud,f.viewer(),f.devices,()=>true);t.after(()=>after.close());
  assert.equal((await after.receipt(f.actor,f.scopeId,f.input)).result?.state,'closed');await assert.rejects(after.open(f.actor,f.scopeId,f.input),{status:404});
  assert.equal(f.providerCalls.length,0);
});

test('restart remints only the same held viewer connection and refuses a different human holder',async t=>{
  const f=await fixture(t,true),opened=await f.shared.open(f.actor,f.scopeId,f.input);
  assert.equal(opened.result.id,f.original.id);assert.equal(opened.result.held,true);assert.equal(opened.result.canView,true);assert.equal(f.takes(),0);assert(opened.url?.startsWith('https://original.invalid/remote/cloud-desktop/viewer#'));
  assert.equal(f.providerCalls.filter(row=>row.endsWith('/desktop')).length,1);
  const other=await fixture(t,true),nextOwner='W'.repeat(43);await other.bridge.returnControl(other.original.id);await other.bridge.takeover(nextOwner);
  const refused=await other.shared.open(other.actor,other.scopeId,other.input);assert.equal(refused.result.id,other.original.id);assert.equal(refused.url,null);assert.equal(refused.result.canView,false);assert(refused.result.error);assert(other.bridge.ownsControl(nextOwner));assert.equal(other.takes(),0);assert.equal(other.returns(),0);assert.equal(other.providerCalls.length,0);
});
