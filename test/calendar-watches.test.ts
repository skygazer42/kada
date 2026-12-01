// Deferred source only; do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac,randomUUID } from 'node:crypto';
import { mkdtemp,realpath,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LocalRoutines,Routine } from '../src/routines.js';
import { CalendarWatches } from '../src/calendar-watches.js';
import { CalendarWatchError,calendarWatchProfilesSchema } from '../src/ports/google-calendar-watch.js';

test('calendar delta resumes frozen native events, renews original cursor and stops exact retained channels',async t=>{
  const directory=await realpath(await mkdtemp(join(tmpdir(),'kada-calendar-watch-'))),secretEnv='CALENDAR_SECRET_'+randomUUID().replaceAll('-','');process.env[secretEnv]='synthetic-original-calendar-secret-value';t.after(async()=>{delete process.env[secretEnv];await rm(directory,{recursive:true,force:true});});
  const profile=calendarWatchProfilesSchema.parse([{id:'original-calendar',account:'owner@example.invalid',calendarId:'original-calendar@example.invalid',accessTokenEnv:'UNUSED_SYNTHETIC_ACCESS',callbackSecretEnv:secretEnv,callbackOrigin:'https://callback.invalid'}])[0]!;
  const rule={id:'calendar-original-rule',revision:1,workspace:directory,status:'scheduled',schedule:{kind:'event'},event:{source:'webhook',type:'calendar-watch',equals:{profileId:profile.id}}} as Routine;
  const accepted=new Set<string>();let failOnce=true,watchPosts=0,stale=false;const stops:{id:string;resourceId:string}[]=[],cursors:(string|undefined)[]=[];
  const routines={list:async()=>[rule],receiveEvent:async(_id:string,event:{eventId:string})=>{if(failOnce&&accepted.size===1){failOnce=false;throw new Error('Original second admission interrupted.');}accepted.add(event.eventId);return {outcome:'accepted'};}} as unknown as Pick<LocalRoutines,'list'|'receiveEvent'>;
  const provider={verifyAccount:async()=>{},watch:async(_profile:unknown,input:{id:string;expiration:number})=>{watchPosts++;return {id:input.id,resourceId:'resource-'+input.id,expiration:input.expiration};},stop:async(_profile:unknown,input:{id:string;resourceId:string})=>{stops.push(input);},changes:async(_profile:unknown,cursor:string|undefined)=>{cursors.push(cursor);if(stale&&cursor)throw new CalendarWatchError(410,'Original sync cursor expired.');return !cursor?{cursor:'baseline',events:[]}:cursor==='baseline'?{cursor:'next',events:[{eventId:'one',version:'a'.repeat(64),change:'updated' as const},{eventId:'two',version:'b'.repeat(64),change:'cancelled' as const}]}:{cursor:'next',events:[]};}};
  let registry=new CalendarWatches(directory,[profile],routines,provider);t.after(()=>registry.close());
  const plan={requestId:'original-calendar-save',name:'Original calendar',profileId:profile.id,routineId:rule.id,routineRevision:1,acknowledgeChannelLifecycle:true};const created=await registry.save(directory,plan),before=(await registry.list(directory)).watches[0]!,channel=before.channels[0]!;
  const token=createHmac('sha256',process.env[secretEnv]!).update(JSON.stringify(['kada/calendar-channel/v1',profile.id,created.id,channel.id])).digest('base64url'),notification={channelId:channel.id,resourceId:channel.resourceId!,token,number:'1',state:'exists'};
  await assert.rejects(registry.receive(profile.id,notification));assert.equal((await registry.list(directory)).watches[0]!.pendingEvents,1);assert.equal(accepted.size,1);
  await registry.close();registry=new CalendarWatches(directory,[profile],routines,provider);await registry.receive(profile.id,notification);assert.equal(accepted.size,2);assert.equal((await registry.list(directory)).watches[0]!.pendingEvents,0);
  const renewal=await registry.renew(directory,created.id,{revision:1,requestId:'original-renew',acknowledgeChannelLifecycle:true});assert.equal(watchPosts,2);assert.equal(stops[0]!.id,channel.id);
  assert.deepEqual((await registry.operation(directory,plan.requestId)).result,created);
  const after=(await registry.list(directory)).watches[0]!,active=after.channels.find(row=>row.state==='active')!,nextToken=createHmac('sha256',process.env[secretEnv]!).update(JSON.stringify(['kada/calendar-channel/v1',profile.id,created.id,active.id])).digest('base64url');stale=true;
  await assert.rejects(registry.receive(profile.id,{channelId:active.id,resourceId:active.resourceId!,token:nextToken,number:'2',state:'exists'}),{status:410});assert.equal((await registry.list(directory)).watches[0]!.state,'resync-required');
  const stopped=await registry.stop(directory,created.id,{revision:renewal.revision,requestId:'original-stop',acknowledgeChannelLifecycle:true});assert.equal(stopped.state,'stopped');assert.equal(stops.length,2);assert(cursors.includes('next'));
});

test('unknown calendar registration never resubmits and only authenticated original resource evidence enables cleanup',async t=>{
  const directory=await realpath(await mkdtemp(join(tmpdir(),'kada-calendar-unknown-'))),secretEnv='CALENDAR_SECRET_'+randomUUID().replaceAll('-','');process.env[secretEnv]='synthetic-calendar-original-secret';t.after(async()=>{delete process.env[secretEnv];await rm(directory,{recursive:true,force:true});});
  const profile=calendarWatchProfilesSchema.parse([{id:'unknown-calendar',account:'owner@example.invalid',calendarId:'exact-calendar',accessTokenEnv:'UNUSED',callbackSecretEnv:secretEnv,callbackOrigin:'https://callback.invalid'}])[0]!;
  const routines={list:async()=>[{id:'original-rule',revision:1,workspace:directory,status:'scheduled',schedule:{kind:'event'},event:{source:'webhook',type:'calendar-watch',equals:{profileId:profile.id}}}],receiveEvent:async()=>{throw new Error('Unknown channel cannot execute work.');}} as unknown as Pick<LocalRoutines,'list'|'receiveEvent'>;
  let posts=0,stops=0;const registry=new CalendarWatches(directory,[profile],routines,{verifyAccount:async()=>{},changes:async()=>({cursor:'baseline',events:[]}),watch:async()=>{posts++;throw new CalendarWatchError(503,'Unknown original registration.',true);},stop:async()=>{stops++;}});t.after(()=>registry.close());
  const plan={requestId:'unknown-original',name:'Unknown',profileId:profile.id,routineId:'original-rule',routineRevision:1,acknowledgeChannelLifecycle:true};await assert.rejects(registry.save(directory,plan));await assert.rejects(registry.save(directory,plan));assert.equal(posts,1);
  const row=(await registry.list(directory)).watches[0]!,channel=row.channels[0]!,token=createHmac('sha256',process.env[secretEnv]!).update(JSON.stringify(['kada/calendar-channel/v1',profile.id,row.id,channel.id])).digest('base64url');
  await assert.rejects(registry.receive(profile.id,{channelId:channel.id,resourceId:'original-resource',token:'x'.repeat(43),number:'1',state:'sync'}),{status:401});
  await registry.receive(profile.id,{channelId:channel.id,resourceId:'original-resource',token,number:'1',state:'sync'});assert.equal((await registry.operation(directory,plan.requestId)).result,null);
  assert.equal((await registry.stop(directory,row.id,{revision:row.revision,requestId:'explicit-cleanup',acknowledgeChannelLifecycle:true})).state,'stopped');assert.equal(stops,1);assert.equal(posts,1);
});
