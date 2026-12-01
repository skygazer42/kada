// Deferred source only; do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { scriptedFixture } from './helpers.js';

test('Gmail rule creation receipt retains original same Pi result after cancellation',async t=>{
  const fixture=await scriptedFixture(()=>fauxAssistantMessage('No model work requested.'));t.after(()=>fixture.close());
  const input={id:'gmail-watch-rule-original-create',workspace:fixture.workspace,action:'notify' as const,objective:'Notify about the original mailbox.',schedule:{kind:'event' as const},event:{source:'webhook',type:'gmail-watch',equals:{profileId:'original-mailbox'}}};
  const created=await fixture.runtime.routines.create(input,undefined,'scheduled',true);
  await fixture.runtime.routines.cancel(created.id,created.revision,'cancel-original-rule');
  assert.equal((await fixture.runtime.routines.list()).find(row=>row.id===created.id)?.status,'cancelled');
  assert.deepEqual(await fixture.runtime.routines.createReceipt(created.id,input),created);
  assert.deepEqual(await fixture.runtime.routines.create(input,undefined,'scheduled',true),created);
  await assert.rejects(fixture.runtime.routines.createReceipt(created.id,{...input,objective:'Another intention.'}),{status:409});
  assert.equal(await fixture.runtime.routines.createReceipt('gmail-watch-rule-missing',{...input,id:'gmail-watch-rule-missing'}),undefined);
});
