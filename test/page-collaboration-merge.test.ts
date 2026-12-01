// Deferred source only. Do not run until the user explicitly requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp,mkdir,writeFile,readFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SavedPages,ownerPageActor,type PageActor } from '../src/saved-pages.js';
import { mergePageData,followPageCollaboration } from '../src/page-data-merge.js';

test('three-way JSON combines disjoint object paths and requires explicit choices for atomic arrays/deletion conflicts',()=>{
  assert.deepEqual(mergePageData({a:1,b:1},{a:2,b:1},{a:1,b:2}).value,{a:2,b:2});
  assert.deepEqual(mergePageData({}, {settings:{a:1}}, {settings:{b:2}}).value,{settings:{a:1,b:2}});
  const base={'a/b':{'~key':1}},local={'a/b':{}},remote={'a/b':{'~key':2}},conflict=mergePageData(base,local,remote);
  assert.equal(conflict.value,undefined);assert.equal(conflict.unresolved[0]?.path,'/a~1b/~0key');assert.deepEqual(conflict.unresolved[0]?.local,{exists:false});
  assert.deepEqual(mergePageData(base,local,remote,[{path:'/a~1b/~0key',choose:'local'}]).value,local);
  const array=mergePageData([1],[2],[3]);assert.equal(array.unresolved[0]?.path,'');assert.deepEqual(mergePageData([1],[2],[3],[{path:'',choose:'remote'}]).value,[3]);
  assert.throws(()=>mergePageData({}, {}, {},[{path:'/no-longer-a-conflict',choose:'local'}]));
});

test('original authenticated base/current preview and native receipts gate real merges across edits, conflicts and policy changes',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-page-merge-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const id='11111111-1111-4111-8111-111111111111',generation='22222222-2222-4222-8222-222222222222',file=join(root,'saved-pages','index.json');await mkdir(join(root,'saved-pages'));
  await writeFile(file,JSON.stringify({version:1,receipts:[],pages:[{id,workspace:root,title:'Original page',revision:1,currentVersion:1,versions:[{version:1,kind:'html',sha256:'a'.repeat(64),bytes:1,source:{taskId:id,index:0,sha256:'a'.repeat(64)},createdAt:0}],archived:false,visibility:'people',createdAt:0,updatedAt:0,peopleFirstVersion:1,dataPolicy:{enabled:true,publicRead:false,participantWrite:true,generation},comments:[],commentReceipts:[],revisions:[]}]}));
  const pages=new SavedPages(root,async()=>{throw new Error('No tasks or source reads are required.');},'synthetic-page-merge-host-key');
  const actor:PageActor={kind:'paired',accountId:'alice',canComment:true,canEditData:true,firstVersion:1};
  await pages.writeData(id,1,generation,actor,{requestId:'seed',revision:0,value:{a:1,b:1}});const base=await pages.readData(id,1,generation,actor);assert(base.baseToken);
  await pages.writeData(id,1,generation,ownerPageActor,{requestId:'remote',revision:1,value:{a:1,b:2}});
  const draft={base:{revision:base.revision,value:base.value,token:base.baseToken},value:{a:2,b:1},choices:[]},preview=await pages.mergeData(id,1,generation,actor,{mode:'merge-preview',...draft});assert('previewToken'in preview);if(!('previewToken'in preview))return;
  assert.deepEqual(preview.value,{a:2,b:2});assert.equal((await pages.readData(id,1,generation,actor)).revision,2,'preview never writes');
  const input={mode:'merge',requestId:'original-merge',revision:preview.revision,previewToken:preview.previewToken,...draft},saved=await pages.mergeData(id,1,generation,actor,input);assert.equal(saved.revision,3);
  await pages.writeData(id,1,generation,ownerPageActor,{requestId:'later',revision:3,value:{a:3,b:2}});assert.deepEqual(await pages.mergeData(id,1,generation,actor,input),{revision:3});
  const receipt=await pages.requestReceipt(id,actor,{kind:'page-data',requestId:input.requestId,body:{...input,version:1,generation}});assert.deepEqual(receipt.result,{revision:3});
  await assert.rejects(pages.mergeData(id,1,generation,actor,{...input,value:{a:99,b:1}}));
  await assert.rejects(pages.mergeData(id,1,generation,{...actor,accountId:'bob'},{mode:'merge-preview',...draft}));
  await assert.rejects(pages.mergeData(id,1,generation,{...actor,canEditData:false},{mode:'merge-preview',...draft}));
  await assert.rejects(pages.mergeData(id,1,generation,actor,{...input,requestId:'stale-preview'}));
  const current=await pages.readData(id,1,generation,actor),collision={base:{revision:current.revision,value:current.value,token:current.baseToken},value:{a:4,b:2},choices:[]};await pages.writeData(id,1,generation,ownerPageActor,{requestId:'conflicting',revision:4,value:{a:5,b:2}});
  const conflicts=await pages.mergeData(id,1,generation,actor,{mode:'merge-preview',...collision});assert('unresolved'in conflicts&&conflicts.unresolved.length===1);
  await pages.change(root,id,{requestId:'policy-change',revision:1,dataPolicy:{enabled:true,publicRead:false,participantWrite:true}});await assert.rejects(pages.mergeData(id,1,generation,actor,{mode:'merge-preview',...collision}));
  assert.equal(JSON.parse(await readFile(file,'utf8')).pages[0].data.receipts.filter((row:{id:string})=>row.id==='account:alice:original-merge').length,1);
});

test('collaboration following delivers the current stamp and stops on refusal without changing inputs',async()=>{
  let stop=()=>{},reads=0;const first=await new Promise<{stamp:string;page:{currentVersion:number}}>(resolve=>{stop=followPageCollaboration(async()=>{reads++;return {stamp:'original',page:{currentVersion:2}};},value=>{stop();resolve(value);});});assert.equal(first.page.currentVersion,2);assert.equal(reads,1);
  let refusedReads=0;await new Promise<void>(resolve=>{followPageCollaboration(async()=>{refusedReads++;throw Object.assign(new Error('Original grant withdrawn'),{status:403});},()=>assert.fail('Refused collaboration cannot deliver a snapshot.'),()=>resolve());});assert.equal(refusedReads,1);
});
