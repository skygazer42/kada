// Deferred source only; do not execute until the user starts the verification phase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp,realpath,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { windowsHumanFrame,windowsHumanCommand } from '../src/ports/windows-human-frame.js';
import { SharedSystemDesktops,systemDesktopScopeId,type SystemDesktopBridge } from '../src/shared-system-desktops.js';
import { RemoteDevices } from '../src/remote-devices.js';

test('native Windows pointer retains original image scale/origin and refuses off-frame or extra tools',()=>{
  const png=Buffer.alloc(33);Buffer.from('89504e470d0a1a0a','hex').copy(png);png.write('IHDR',12,'ascii');png.writeUInt32BE(800,16);png.writeUInt32BE(600,20);
  const frame=windowsHumanFrame({content:[{type:'image',mimeType:'image/png',data:png.toString('base64')},{type:'text',text:'Cursor Position:\nFocused Window:\nOpened Windows:\nScreenshot Original Size: 1600x1200\nScreenshot Coordinate Scale: 2 — image pixels are downscaled; multiply, then add (-100,20), the screen coordinate'}]});
  assert.deepEqual(windowsHumanCommand(frame,{kind:'click',x:.5,y:.5,button:'left',count:1}),{name:'Click',arguments:{loc:[700,620],button:'left',clicks:1}});
  assert.throws(()=>windowsHumanCommand(frame,{kind:'click',x:2,y:0,button:'left',count:1}));assert.throws(()=>windowsHumanCommand(frame,{kind:'shortcut',keys:'ctrl+l',shell:'id'}));
});

test('system desktop exact grant journals unknown input once and supports own cleanup after withdrawal',async t=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'kada-system-desktop-')));t.after(()=>rm(root,{recursive:true,force:true}));const devices=new RemoteDevices(root),paired=await devices.pair('synthetic-account','phone'),tokenHash=createHash('sha256').update(paired.token).digest('hex');
  const actor={accountId:'synthetic-account',deviceId:'phone',tokenHash,pairingId:createHash('sha256').update('kada:browser-pairing:'+tokenHash).digest('hex')},driverKey='a'.repeat(64);let owner:string|undefined,inputs=0;
  const bridge={browserKey:()=>driverKey,status:()=>({connected:true,kind:'windows-desktop',driver:'windows-mcp',deviceId:'original-device',sessionId:'original-session'}),ownsControl:(value:string)=>owner===value,humanDesktop:async()=>{inputs++;throw new Error('Synthetic reply lost');}} as unknown as SystemDesktopBridge;
  const control=async(_profile:string|null,_driver:string,action:'takeover'|'return',viewId:string)=>{if(action==='takeover')owner=viewId;else if(owner===viewId)owner=undefined;};
  const service=new SharedSystemDesktops(root,devices,()=>bridge,control,()=>true);t.after(()=>service.close());const descriptor={profile:null,driverKey,deviceId:'original-device',sessionId:'original-session'};await devices.setSharedSystemDesktop(actor.accountId,actor.deviceId,descriptor,true);
  const grant=(await devices.systemDesktopGrants(actor.accountId,actor.deviceId))[0]!,scopeId=systemDesktopScopeId(grant),open=await service.open(actor,scopeId,{requestId:'original-open',driverKey});assert.equal(open.result.status,'open');assert.equal(open.result.held,true);
  const body={requestId:'original-input',frameId:'b'.repeat(64),input:{kind:'shortcut',keys:'ctrl+l'}};const result=await service.input(actor,scopeId,open.result.id,body);assert.equal(result.result.status,'unknown');await service.input(actor,scopeId,open.result.id,body);assert.equal(inputs,1);
  await devices.setSharedSystemDesktop(actor.accountId,actor.deviceId,grant,false);await assert.rejects(service.frame(actor,scopeId,open.result.id),{status:404});
  const receipt=await service.receipt(actor,scopeId,{kind:'input',requestId:body.requestId,body,viewId:open.result.id});assert.equal(receipt.result?.status,'unknown');assert.equal(receipt.result?.canView,false);
  await assert.rejects(service.closeView({...actor,deviceId:'another'},scopeId,open.result.id,{requestId:'wrong-close'}),{status:401});
  const closed=await service.closeView(actor,scopeId,open.result.id,{requestId:'return-original'});assert.equal(closed.result.status,'closed');assert.equal(closed.result.held,false);
  const reopenedService=new SharedSystemDesktops(root,devices,()=>bridge,control,()=>true);assert.equal((await reopenedService.receipt(actor,scopeId,{kind:'input',requestId:body.requestId,body,viewId:open.result.id})).result?.status,'unknown');reopenedService.close();
});
