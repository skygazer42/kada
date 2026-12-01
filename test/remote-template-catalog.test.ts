// Deferred source only; do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { TemplateLibrary } from '../src/template-library.js';
import { RemoteTemplateCatalog } from '../src/remote-template-catalog.js';

test('explicit original release imports once; original receipt and file grant bound continuation',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'kada-remote-template-')),workspace=await realpath(folder);
  const tokenEnv='KADA_REMOTE_TEMPLATE_DEFERRED_'+randomUUID().replaceAll('-',''),taskId=randomUUID();
  process.env[tokenEnv]='A'.repeat(43);t.after(async()=>{delete process.env[tokenEnv];await rm(folder,{recursive:true,force:true});});
  const library=new TemplateLibrary(join(folder,'data'));
  const document={format:'openmaus.package',version:3,package:{id:'portable-catalog',release:'1.0.0',name:'Portable catalog',tagline:'Explicit original source.',summary:'No agent installation.',category:'research',author:{name:'Synthetic'},license:'MIT',outcomes:['Import'],setupMinutes:1,requirements:{apps:[],capabilities:[]},agents:[{key:'researcher',name:'Researcher',soul:'Read original files.',appearance:{color:'green'}}]}};
  const preview=library.previewDocument(document,'department');let reads=0,files=true;
  const catalog=new RemoteTemplateCatalog(join(folder,'data'),[{name:'Original source',origin:'https://original.invalid',assistant:{taskId,tokenEnv}}],library,{
    request:async(_peer,path)=>{reads++;if(path==='/remote/api/session')return Response.json({accountId:'synthetic-account',deviceId:'synthetic-device',pairingId:'a'.repeat(64),assistantChatTaskId:taskId,sharedTemplates:true});
      const item={slug:'source-template',...preview,canRequestInstall:files};
      if(path==='/remote/api/shared-templates')return Response.json([item]);
      return Response.json({...item,...(files?{document}:{})});}
  });t.after(()=>catalog.close());
  const source=await catalog.catalog(catalog.sources()[0]!.computerId);
  const input={computerId:source.computerId,bindingHash:source.bindingHash,selectionHash:source.selectionHash,slug:'source-template',digest:preview.digest,targetSlug:'local-template'};
  assert.equal((await catalog.preview(input)).local,null);
  const first=await catalog.import({...input,requestId:'original-import'},workspace);assert.equal(first.state,'complete');
  assert.equal((await library.read('local-template')).digest,preview.digest);
  const previousReads=reads;assert.deepEqual(await catalog.import({...input,requestId:'original-import'},workspace),first);assert.equal(reads,previousReads);
  assert.deepEqual(await catalog.receipt(workspace,'original-import'),first);
  await assert.rejects(catalog.import({...input,targetSlug:'another-template',requestId:'original-import'},workspace));
  files=false;await assert.rejects(catalog.import({...input,targetSlug:'without-files',requestId:'no-files-import'},workspace));
  assert.equal((await library.list()).length,1);
});
