// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import type { ComputerBridge } from '../src/computer.js';
import { CloudComputers } from '../src/cloud-computers.js';

test('original cloud command and file receipts retain native ownership, uncertain effects and local bytes',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-boat-work-')),env='KADA_DEFERRED_BOAT_WORK',old=process.env[env];process.env[env]='deferred-original-provider-secret';
  const id='bx_23456789',remoteBytes=Buffer.from('original cloud file bytes'),localBytes=Buffer.from('original local upload bytes');let name='provider-name',bridge:ComputerBridge|undefined,starts=0,statusReads=0,puts=0,loseStart=false,loseUpload=false,running=true,uploaded=Buffer.alloc(0);
  const send:typeof fetch=async(input,init)=>{
    const url=new URL(String(input)),method=init?.method??'GET',headers=new Headers(init?.headers);
    if(url.origin==='https://files.boat.invalid'){
      assert.equal(headers.has('Authorization'),false);assert.equal(headers.has('Cookie'),false);
      if(method==='GET')return new Response(remoteBytes,{headers:{'Content-Length':String(remoteBytes.length)}});
      assert.equal(method,'PUT');puts++;const chunks:Buffer[]=[];for await(const chunk of init!.body as unknown as AsyncIterable<Uint8Array>)chunks.push(Buffer.from(chunk));uploaded=Buffer.concat(chunks);if(loseUpload)throw new Error('Original upload completed but its answer was lost.');return new Response(null,{status:200});
    }
    assert.equal(url.origin,'https://boat.invalid');assert.equal(headers.get('Authorization'),'Bearer deferred-original-provider-secret');
    if(url.pathname==='/api/v1/me')return Response.json({user:{id:'deferred-owner',login:'owner'}});
    if(url.pathname==='/api/v1/sandboxes'&&method==='POST')return Response.json({sandbox:{id,name,state:'running'}});
    if(url.pathname==='/api/v1/sandboxes/'+id){if(method==='PATCH')name=JSON.parse(String(init?.body)).name;return Response.json({sandbox:{id,name,state:'running'}});}
    if(url.pathname.endsWith('/files/download-url')||url.pathname.endsWith('/files/upload-url')){const path=JSON.parse(String(init?.body)).path;return Response.json({url:'https://files.boat.invalid/one-file?cap=private-transfer-link',method:url.pathname.endsWith('download-url')?'GET':'PUT',path});}
    if(url.pathname==='/api/v1/sandboxes/'+id+'/files')return Response.json({content:Buffer.from([255,216,255,224,0,0,255,217]).toString('base64')});
    if(url.pathname==='/api/v1/sandboxes/'+id+'/commands'){
      const body=JSON.parse(String(init?.body));if(body.detached){starts++;if(loseStart)throw new Error('Original start answer lost.');return Response.json({processId:700+starts});}
      if(body.command.includes('scrot -o'))return Response.json({exitCode:0,stdout:'captured',stderr:''});
      if(body.command.includes('xdotool getdisplaygeometry'))return Response.json({exitCode:0,stdout:'1920 1080',stderr:''});
      throw new Error('Unexpected command in deferred fixture.');
    }
    if(/^\/api\/v1\/sandboxes\/bx_23456789\/commands\/\d+$/.test(url.pathname)){statusReads++;return Response.json({running,status:running?'running':'exited',exitCode:running?null:0,stdout:'Original output '+'x'.repeat(5000),stderr:''});}
    throw new Error('Unexpected provider path in deferred fixture.');
  };
  const cloud=new CloudComputers(join(root,'.harness'),[{id:'original',name:'Original',provider:'boat',tokenEnv:env,api:'https://boat.invalid/api/v1'}],{fetch:send,desktopChanged:(_profile,value)=>{bridge=value;}});
  t.after(async()=>{await cloud.close();if(old===undefined)delete process.env[env];else process.env[env]=old;await rm(root,{recursive:true,force:true});});
  const preview=await cloud.preview(root,{provider:'original',action:'create'});await cloud.apply(root,{...preview.input,requestId:'original-machine',revision:preview.revision,previewDigest:preview.previewDigest});
  const resource=(await cloud.state(root)).resources[0]!;await cloud.desktop(root,'original',{enabled:true,revision:resource.revision,machineId:id});assert(bridge);
  const desktop=bridge,originalKey=desktop.browserKey(),oldExtension=desktop.forTask('original-task',false,originalKey);assert(!oldExtension.tools!.some(tool=>tool.name.endsWith('_exec')));
  const basic=(await cloud.state(root)).resources[0]!;await cloud.desktop(root,'original',{enabled:true,revision:basic.revision,machineId:id,capabilities:'workspace'});assert.equal(bridge,desktop);assert.notEqual(desktop.browserKey(),originalKey);
  const invoke=(extension:ReturnType<ComputerBridge['forTask']>,name:string,taskId:string,args={})=>extension.tools!.find(tool=>tool.name===name)!.execute(args,{taskId} as never,context);
  await assert.rejects(invoke(oldExtension,'computer_begin','old-begin'),/original browser driver/);
  const extension=desktop.forTask('original-task',false,desktop.browserKey()),call=(name:string,taskId:string,args={})=>invoke(extension,name,taskId,args),json=(result:Awaited<ReturnType<typeof call>>)=>JSON.parse(result.output!.find(part=>part.type==='text')!.text);
  await call('computer_begin','begin');await call('computer_0_screenshot','look');const command=json(await call('computer_9_exec','original-command',{command:'ORIGINAL_LONG_COMMAND',background:true}));assert.equal(command.status,'running');assert.equal(starts,1);
  running=false;const finished=json(await call('computer_10_exec_status','original-status',{process_id:command.process_id}));assert.equal(finished.status,'finished');assert.equal(finished.exitCode,0);assert.equal(finished.stdout.length,4000);assert.equal(finished.outputCut,true);
  await call('computer_end','release');const other=desktop.forTask('another-task',false,desktop.browserKey());await invoke(other,'computer_begin','other-begin');const beforeReads=statusReads,foreign=await invoke(other,'computer_10_exec_status','other-status',{process_id:command.process_id});assert.equal(foreign.isError,true);assert.equal(statusReads,beforeReads);await invoke(other,'computer_end','other-end');
  await call('computer_begin','begin-again');await call('computer_0_screenshot','look-again');loseStart=true;const lost=json(await call('computer_9_exec','lost-start',{command:'ORIGINAL_UNCERTAIN_COMMAND',background:true}));assert.equal(lost.status,'unknown');const startCount=starts;await call('computer_0_screenshot','lost-look');await call('computer_9_exec','lost-start',{command:'ORIGINAL_UNCERTAIN_COMMAND',background:true});assert.equal(starts,startCount);
  await call('computer_0_screenshot','download-look');const copied=json(await call('computer_11_copy_from_computer','download-original',{path:'/home/user/result.bin',to:'downloads/result.bin'}));assert.equal(copied.status,'complete');assert.deepEqual(await readFile(join(root,'downloads/result.bin')),remoteBytes);
  await writeFile(join(root,'keep.bin'),'keep original local data');const conflict=await call('computer_11_copy_from_computer','download-conflict',{path:'/home/user/result.bin',to:'keep.bin'});assert.equal(conflict.isError,true);assert.equal(await readFile(join(root,'keep.bin'),'utf8'),'keep original local data');
  await writeFile(join(root,'upload.bin'),localBytes);await call('computer_0_screenshot','upload-look');const sent=json(await call('computer_12_copy_to_computer','upload-original',{from:'upload.bin',path:'/tmp/owner-file.bin'}));assert.equal(sent.status,'complete');assert.deepEqual(uploaded,localBytes);
  loseUpload=true;const unknown=await call('computer_12_copy_to_computer','upload-unknown',{from:'upload.bin',path:'/tmp/unknown.bin'});assert.equal(unknown.isError,true);const uploadCount=puts;await call('computer_0_screenshot','unknown-upload-look');await call('computer_12_copy_to_computer','upload-unknown',{from:'upload.bin',path:'/tmp/unknown.bin'});assert.equal(puts,uploadCount);
  await writeFile(join(root,'.env'),'private owner data');await call('computer_0_screenshot','secret-look');const secret=await call('computer_12_copy_to_computer','secret-upload',{from:'.env',path:'/tmp/no-secret.bin'});assert.equal(secret.isError,true);assert.equal(puts,uploadCount);
  const history=JSON.stringify((await cloud.state(root)).work);assert(!history.includes('private-transfer-link'));assert(!history.includes('deferred-original-provider-secret'));assert(!history.includes('ORIGINAL_LONG_COMMAND'));
});
