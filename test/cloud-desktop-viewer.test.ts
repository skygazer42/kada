// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CloudComputers } from '../src/cloud-computers.js';
import { createBoatDesktop } from '../src/boat-desktop.js';
import type { ComputerBridge } from '../src/computer.js';
import { boatViewerEndpoint } from '../src/ports/boat-viewer.js';
import { RfbClientFilter,RfbProtocolError } from '../src/ports/boat-rfb-filter.js';

test('the provider noVNC link stays at its original origin and RFB framing releases only the viewer keys',()=>{
  const link=boatViewerEndpoint('https://desktop.boat.invalid/vnc.html?_token=original-private#password=viewer-pass','https://boat.invalid/api/v1');
  assert.equal(link.socket.href,'wss://desktop.boat.invalid/websockify?_token=original-private');assert.equal(link.password,'viewer-pass');
  assert.throws(()=>boatViewerEndpoint('https://desktop.boat.invalid/vnc.html?path=https://other.invalid/socket','https://boat.invalid/api/v1'));
  assert.throws(()=>boatViewerEndpoint('http://127.0.0.1/vnc.html','https://boat.invalid/api/v1'));
  let input=true;const filter=new RfbClientFilter({allowInput:()=>input}),version=Buffer.from('RFB 003.008\n');
  assert.equal(filter.feed(version.subarray(0,5)).length,0);assert.deepEqual(filter.feed(version.subarray(5)),version);assert.deepEqual(filter.feed(Buffer.from([1])),Buffer.from([1]));assert.deepEqual(filter.feed(Buffer.from([0])),Buffer.from([1]));
  const down=Buffer.from([4,1,0,0,0,0,0,65]),pointer=Buffer.from([5,1,0,10,0,20]);assert.equal(filter.feed(down.subarray(0,3)).length,0);assert.deepEqual(filter.feed(down.subarray(3)),down);assert.deepEqual(filter.feed(pointer),pointer);input=false;
  assert.deepEqual(filter.release(),Buffer.from([4,0,0,0,0,0,0,65,5,0,0,10,0,20]));assert.equal(filter.feed(down).length,0);assert.throws(()=>filter.feed(Buffer.from([99])),RfbProtocolError);
  const authenticated=new RfbClientFilter({allowInput:()=>true});authenticated.feed(version);assert.deepEqual(authenticated.feed(Buffer.from([2])),Buffer.from([2]));const response=Buffer.alloc(16,7);assert.deepEqual(authenticated.feed(response),response);assert.deepEqual(authenticated.feed(Buffer.from([0])),Buffer.from([1]));
});

test('returning control waits for the original stream close and an old viewer cannot release a new hold',async t=>{
  const handle=await createBoatDesktop({key:'a'.repeat(64),session:'cloud-view-test',workspace:process.cwd(),provider:'original',machineId:'bx_23456789'},async()=>({content:[{type:'text',text:'fixture'}]}));t.after(()=>handle.close());
  const bridge=handle.bridge,first='A'.repeat(43),second='B'.repeat(43),events:string[]=[],entered=Promise.withResolvers<void>(),finish=Promise.withResolvers<void>();
  bridge.persistControl({take:async owner=>{events.push('take:'+owner);},returned:async owner=>{events.push('returned:'+owner);}});
  await bridge.takeover(first);let unregister:()=>void;
  unregister=bridge.registerControlViewer(first,async()=>{events.push('close');entered.resolve();await finish.promise;events.push('closed');unregister();});
  const returned=bridge.returnControl(first);await entered.promise;assert.equal(bridge.status().mode,'user');assert.equal(bridge.status().takingOver,true);finish.resolve();await returned;assert.equal(bridge.status().mode,'agent');
  assert.deepEqual(events,['take:'+first,'close','closed','returned:'+first]);await bridge.takeover(second);await assert.rejects(bridge.returnControl(first),/another view/);assert(bridge.ownsControl(second));await bridge.returnControl(second);
});

test('an unreturned cloud hold survives local bridge restoration without a provider startup call',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-cloud-human-hold-')),env='KADA_DEFERRED_VIEWER_TOKEN',old=process.env[env];process.env[env]='deferred-viewer-account';
  let bridge:ComputerBridge|undefined,calls=0,name='provider-name';const id='bx_23456789',config={id:'original',name:'Original',provider:'boat' as const,tokenEnv:env,api:'https://boat.invalid/api/v1'};
  const fetcher:typeof fetch=async(input,init)=>{calls++;const url=new URL(String(input));if(url.pathname==='/api/v1/me')return Response.json({user:{id:'deferred-owner',login:'owner'}});if(init?.method==='PATCH')name=JSON.parse(String(init.body)).name;assert(url.pathname==='/api/v1/sandboxes'||url.pathname==='/api/v1/sandboxes/'+id);return Response.json({sandbox:{id,name,state:'running'}});};
  let cloud=new CloudComputers(join(root,'.harness'),[config],{fetch:fetcher,desktopChanged:(_profile,value)=>{bridge=value;}});
  t.after(async()=>{await cloud.close();if(old===undefined)delete process.env[env];else process.env[env]=old;await rm(root,{recursive:true,force:true});});
  const plan=await cloud.preview(root,{provider:'original',action:'create'});await cloud.apply(root,{...plan.input,requestId:'create-original',revision:plan.revision,previewDigest:plan.previewDigest});const resource=(await cloud.state(root)).resources[0]!;await cloud.desktop(root,'original',{enabled:true,revision:resource.revision,machineId:id});assert(bridge);
  const owner='C'.repeat(43);await bridge.takeover(owner);assert.equal((await cloud.state(root)).resources[0]!.desktop.humanHeld,true);await cloud.close();const before=calls;
  cloud=new CloudComputers(join(root,'.harness'),[config],{fetch:fetcher,desktopChanged:(_profile,value)=>{bridge=value;}});await cloud.restoreDesktops();assert.equal(calls,before);assert(bridge);assert(bridge.ownsControl(owner));await bridge.returnControl(owner);assert.equal((await cloud.state(root)).resources[0]!.desktop.humanHeld,false);
});
