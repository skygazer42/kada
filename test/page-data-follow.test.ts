// Deferred acceptance source only. Do not execute until the user resumes validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { followPageData } from '../src/ports/page-data-follow.js';

test('page data following emits the observed revision, stops on withdrawal and ignores a cancelled late response',async()=>{
  let firstReads=0,stop:()=>void=()=>{};
  const first=await new Promise<{revision:number;value:string}>(resolve=>{stop=followPageData(async()=>{firstReads++;return {revision:3,value:'Original authorised data'};},snapshot=>{stop();resolve(snapshot);});});
  assert.equal(first.revision,3);assert.equal(firstReads,1);
  let refusedReads=0;
  const refused=await new Promise<unknown>(resolve=>{followPageData(async()=>{refusedReads++;throw Object.assign(new Error('Original page access withdrawn'),{status:403});},()=>assert.fail('A withdrawn page cannot deliver data.'),resolve);});
  assert.equal((refused as {status:number}).status,403);assert.equal(refusedReads,1);
  let finish:(value:{revision:number})=>void=()=>{},values=0,errors=0;
  const pending=new Promise<{revision:number}>(resolve=>{finish=resolve;}),cancel=followPageData(()=>pending,()=>{values++;},()=>{errors++;});cancel();finish({revision:4});await pending;await Promise.resolve();
  assert.equal(values,0);assert.equal(errors,0);
});
