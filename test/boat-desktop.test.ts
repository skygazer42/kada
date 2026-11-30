// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import type { ComputerBridge } from '../src/computer.js';
import { CloudComputers } from '../src/cloud-computers.js';
import { boatDesktopCommand,onceDesktopCommand } from '../src/ports/boat-desktop-commands.js';

test('cloud tools use the original project/lease/Pi action ID and never repeat a claimed desktop action',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-cloud-desktop-')),env='KADA_DEFERRED_DESKTOP_TOKEN',old=process.env[env];process.env[env]='deferred-desktop-account';
  const id='bx_23456789';let name='provider-name',bridge:ComputerBridge|undefined,clicks=0,requests=0;const claimed=new Set<string>();
  const send:typeof fetch=async(input,init)=>{
    requests++;const url=new URL(String(input)),method=init?.method??'GET';assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer deferred-desktop-account');
    if(url.pathname==='/api/v1/me')return Response.json({user:{id:'deferred-owner',login:'owner'}});
    if(url.pathname==='/api/v1/sandboxes'&&method==='POST')return Response.json({sandbox:{id,name,state:'running'}});
    if(url.pathname==='/api/v1/sandboxes/'+id){if(method==='PATCH')name=JSON.parse(String(init?.body)).name;return Response.json({sandbox:{id,name,state:'running'}});}
    if(url.pathname==='/api/v1/sandboxes/'+id+'/files')return Response.json({content:Buffer.from([255,216,255,224,0,0,255,217]).toString('base64')});
    assert.equal(url.pathname,'/api/v1/sandboxes/'+id+'/commands');assert.equal(method,'POST');
    const command=JSON.parse(String(init?.body)).command as string;assert(command.startsWith('exec env -i '));assert(!command.includes('deferred-desktop-account'));
    if(command.includes('xdotool getdisplaygeometry'))return Response.json({exitCode:0,stdout:'1920 1080',stderr:''});
    if(command.includes('scrot -o -p -q 85'))return Response.json({exitCode:0,stdout:'captured',stderr:''});
    assert(command.includes('xdotool mousemove --sync 10 20'));
    const key=/k=([a-f0-9]{64})/.exec(command)?.[1];assert(key);
    if(claimed.has(key))return Response.json({exitCode:75,stdout:'kada-once-taken',stderr:''});claimed.add(key);clicks++;return Response.json({exitCode:0,stdout:'',stderr:''});
  };
  const cloud=new CloudComputers(join(root,'data'),[{id:'original',name:'Original',provider:'boat',tokenEnv:env,api:'https://boat.invalid/api/v1'}],{fetch:send,desktopChanged:(_profile,value)=>{bridge=value;}});
  t.after(async()=>{await cloud.close();if(old===undefined)delete process.env[env];else process.env[env]=old;await rm(root,{recursive:true,force:true});});
  const preview=await cloud.preview(root,{provider:'original',action:'create'}),created=await cloud.apply(root,{...preview.input,requestId:'create-original',revision:preview.revision,previewDigest:preview.previewDigest});assert.equal(created.status,'complete');
  const resource=(await cloud.state(root)).resources[0]!;await cloud.desktop(root,'original',{enabled:true,machineId:id,revision:resource.revision});assert(bridge);assert.equal(bridge.scopeWorkspace(),root);
  const desktop=bridge,extension=desktop.forTask('original-task',false,desktop.browserKey()),invoke=(name:string,taskId:string,args={})=>extension.tools!.find(tool=>tool.name===name)!.execute(args,{taskId} as never,context);
  assert(!extension.tools!.some(tool=>tool.name==='computer_request_sign_in'));
  await assert.rejects(invoke('computer_2_click','original-click',{x:10,y:20}),/lease missing/);assert.equal(clicks,0);
  await invoke('computer_begin','begin');await invoke('computer_1_get_screen_size','size');await assert.rejects(invoke('computer_2_click','size-is-not-an-observation',{x:10,y:20}),/fresh observation/);
  await invoke('computer_0_screenshot','look');await invoke('computer_2_click','original-click',{x:10,y:20});assert.equal(clicks,1);
  const replay=await invoke('computer_2_click','original-click',{x:10,y:20});assert.equal(replay.isError,true);assert.equal(clicks,1);
  await assert.rejects(invoke('computer_2_click','different-click',{x:10,y:20}),/fresh observation/);
  await desktop.takeover();await assert.rejects(invoke('computer_1_get_screen_size','held-look'),/user has desktop control/);await desktop.returnControl();
  await invoke('computer_begin','begin-again');const before=requests;process.env[env]='different-account';const rejected=await invoke('computer_1_get_screen_size','changed-account');assert.equal(rejected.isError,true);assert.equal(requests,before);
  process.env[env]='deferred-desktop-account';const enabled=(await cloud.state(root)).resources[0]!;
  await cloud.desktop(root,'original',{enabled:false,machineId:id,revision:enabled.revision});const disabled=(await cloud.state(root)).resources[0]!;
  await cloud.desktop(root,'original',{enabled:true,machineId:id,revision:disabled.revision});assert.equal(bridge,desktop);
  const guide=await invoke('computer_guide','original-guide',{uri:'kada://cloud-computer/guide'});assert(guide.output?.some(part=>part.type==='text'&&part.text.includes(id)));
  await invoke('computer_begin','reconnected-begin');await invoke('computer_0_screenshot','reconnected-look');const originalAgain=await invoke('computer_2_click','original-click',{x:10,y:20});assert.equal(originalAgain.isError,true);assert.equal(clicks,1);
  assert.throws(()=>boatDesktopCommand('click',{x:'10; curl invalid',y:20}));assert.throws(()=>boatDesktopCommand('open_url',{url:'javascript:alert(1)'}));assert.throws(()=>onceDesktopCommand('new-key','echo invalid'));
});
