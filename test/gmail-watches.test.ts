// Deferred source only. Do not execute tests or provider/account calls until user requests validation.
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { GmailWatches } from '../src/gmail-watches.js';
import { GmailWatchError,type GmailWatchProfile } from '../src/ports/gogcli-gmail-watch.js';
import type { LocalRoutines,Routine } from '../src/routines.js';

const profile:GmailWatchProfile={id:'original-mailbox',account:'original@example.invalid',accessTokenEnv:'SYNTHETIC_GMAIL_ACCESS',topic:'projects/synthetic-project/topics/original-topic',subscription:'projects/synthetic-project/subscriptions/original-push',labelIds:[],callbackOrigin:'https://mail-callback.example.invalid',pushServiceAccountEmail:'original@synthetic-project.iam.gserviceaccount.com',renewalMinutes:1440};

test('history batch stays on original cursor and admission IDs after interrupted receive, and renewal never replaces progress',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-gmail-watch-registry-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const rule={id:'original-rule',revision:1,status:'scheduled',workspace:root,schedule:{kind:'event'},event:{source:'webhook',type:'gmail-watch',equals:{profileId:profile.id}}} as Routine;
  const seen:string[]=[],recorded=new Set<string>();let fail=true,watchCalls=0,historyReads=0;
  const routines:Pick<LocalRoutines,'list'|'receiveEvent'>={async list(){return [rule];},async receiveEvent(_id,input,revision,delivery){const value=input as {eventId:string};assert.equal(revision,1);assert(delivery);seen.push(value.eventId);if(recorded.size===1&&fail){fail=false;throw new Error('Synthetic interrupted original admission.');}recorded.add(value.eventId);return {outcome:'accepted'};}};
  const provider={async verifyAccount(){},async watch(){watchCalls++;return {historyId:watchCalls===1?'9007199254740993':'9007199254741999',expiration:Date.now()+86400000};},async stop(){},async history(){historyReads++;return {historyId:'9007199254740995',events:[{historyId:'9007199254740994',messageId:'message_a',kind:'added' as const},{historyId:'9007199254740995',messageId:'message_b',kind:'added' as const}]};}};
  const registry=new GmailWatches(root,[profile],routines,provider);t.after(()=>registry.close());
  const saved=await registry.save(root,{requestId:'original_save',name:'Original source',profileId:profile.id,routineId:rule.id,routineRevision:1,acknowledgeMailboxWatch:true});
  const push={messageId:'push_original',historyId:'9007199254740995',account:profile.account,publishedAt:Date.now()+1};await assert.rejects(registry.receive(profile.id,push));
  const path=join(root,'gmail-watches.json');let state=JSON.parse(await readFile(path,'utf8'));assert.equal(state.watches[0].cursor,'9007199254740993');assert.equal(state.watches[0].batch.next,1);
  await registry.receive(profile.id,push);assert.equal(historyReads,1);assert.equal(recorded.size,2);assert.equal(seen[1],seen[2]);state=JSON.parse(await readFile(path,'utf8'));assert.equal(state.watches[0].cursor,'9007199254740995');assert.equal(state.watches[0].batch,undefined);
  await registry.renew(root,saved.id,{requestId:'original_renew',revision:saved.revision,acknowledgeMailboxWatch:true});state=JSON.parse(await readFile(path,'utf8'));assert.equal(state.watches[0].cursor,'9007199254740995');assert.equal(watchCalls,2);
  assert.equal((await registry.operation(root,'original_save')).result?.id,saved.id);assert(!JSON.stringify(state).includes('access_token'));assert(!JSON.stringify(state).includes('mail subject'));
});

test('unknown registration is not retried by save or maintenance and a stale history is never reset',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-gmail-watch-unknown-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const rule={id:'original-rule',revision:1,status:'scheduled',workspace:root,schedule:{kind:'event'},event:{source:'webhook',type:'gmail-watch',equals:{profileId:profile.id}}} as Routine;
  let calls=0;const routines:Pick<LocalRoutines,'list'|'receiveEvent'>={async list(){return [rule];},async receiveEvent(){assert.fail('No uncertain/stale watch event may be submitted.');}};
  const provider={async verifyAccount(){},async watch(){calls++;if(calls===1)throw new GmailWatchError(503,'Synthetic unknown accepted POST.',true);return {historyId:'123',expiration:Date.now()+86400000};},async stop(){},async history(){throw new GmailWatchError(404,'Synthetic original cursor expired.');}};
  const registry=new GmailWatches(root,[profile],routines,provider);t.after(()=>registry.close());const input={requestId:'unknown_save',name:'Original source',profileId:profile.id,routineId:rule.id,routineRevision:1,acknowledgeMailboxWatch:true};
  await assert.rejects(registry.save(root,input));await assert.rejects(registry.save(root,input));assert.equal(calls,1);assert.equal((await registry.operation(root,input.requestId)).result,null);
  const row=(await registry.list(root)).watches[0]!;await registry.renew(root,row.id,{requestId:'explicit_owner_renew',revision:row.revision,acknowledgeMailboxWatch:true});
  await assert.rejects(registry.receive(profile.id,{messageId:'original_push',historyId:'124',account:profile.account,publishedAt:Date.now()+1}));const current=(await registry.list(root)).watches[0]!;assert.equal(current.state,'resync-required');assert.equal(current.cursor,'123');await assert.rejects(registry.renew(root,row.id,{requestId:'cannot_reset_cursor',revision:current.revision,acknowledgeMailboxWatch:true}));
});
