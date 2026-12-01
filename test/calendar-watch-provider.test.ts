// Deferred source only; do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { GoogleCalendarWatchProvider,calendarWatchProfilesSchema } from '../src/ports/google-calendar-watch.js';

test('calendar watch uses exact original account/channel, complete page cursor and specific stop body',async t=>{
  const accessTokenEnv='CALENDAR_DEFERRED_'+randomUUID().replaceAll('-','');process.env[accessTokenEnv]='SYNTHETIC_OAUTH_VALUE';t.after(()=>{delete process.env[accessTokenEnv];});
  const profile=calendarWatchProfilesSchema.parse([{id:'original-calendar',account:'owner@example.invalid',calendarId:'original-calendar@example.invalid',accessTokenEnv,callbackSecretEnv:'UNUSED_DEFERRED_CALLBACK_SECRET',callbackOrigin:'https://callback.invalid'}])[0]!;
  const channelId=randomUUID(),expiration=Date.now()+600000,bodies:{path:string;body:unknown}[]=[];let wrongAccount=false;
  const provider=new GoogleCalendarWatchProvider(async(input,options)=>{
    const url=new URL(String(input));assert.equal(url.origin,'https://www.googleapis.com');assert.equal((options?.headers as Record<string,string>).Authorization,'Bearer SYNTHETIC_OAUTH_VALUE');
    if(url.pathname==='/oauth2/v2/userinfo')return Response.json({email:wrongAccount?'another@example.invalid':profile.account,verified_email:true});
    if(url.pathname.includes('/calendarList/'))return Response.json({id:profile.calendarId,accessRole:'reader'});
    if(options?.body)bodies.push({path:url.pathname,body:JSON.parse(String(options.body))});
    if(url.pathname.endsWith('/watch'))return Response.json({id:channelId,resourceId:'original-resource',expiration:String(expiration)});
    if(url.pathname.endsWith('/stop'))return new Response(null,{status:204});
    assert.equal(url.searchParams.get('syncToken'),'original-sync');assert.equal(url.searchParams.get('showDeleted'),'true');
    return url.searchParams.has('pageToken')?Response.json({items:[{id:'deleted',etag:'version-two',status:'cancelled'}],nextSyncToken:'complete-next'}):Response.json({items:[{id:'updated',etag:'version-one',status:'confirmed'}],nextPageToken:'page-two'});
  });
  assert.deepEqual(await provider.watch(profile,{id:channelId,expiration,token:'a'.repeat(43)},new AbortController().signal),{id:channelId,resourceId:'original-resource',expiration});
  const delta=await provider.changes(profile,'original-sync',new AbortController().signal);assert.equal(delta.cursor,'complete-next');assert.deepEqual(delta.events.map(event=>event.change),['updated','cancelled']);
  await provider.stop(profile,{id:channelId,resourceId:'original-resource'},new AbortController().signal);
  assert.deepEqual(bodies.at(-1)!.body,{id:channelId,resourceId:'original-resource'});assert.equal((bodies[0]!.body as {address:string}).address,profile.callbackOrigin+'/hooks/calendar/'+profile.id);
  wrongAccount=true;await assert.rejects(provider.watch(profile,{id:channelId,expiration,token:'a'.repeat(43)},new AbortController().signal),{status:409});assert.equal(bodies.length,2);
});
