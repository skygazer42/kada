// Deferred source only; no tests, models, accounts or provider calls until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { GmailWatchError,GogcliGmailWatchProvider,gmailWatchProfilesSchema } from '../src/ports/gogcli-gmail-watch.js';

const profile=gmailWatchProfilesSchema.parse([{id:'original-mail',account:'Original@Example.invalid',accessTokenEnv:'SYNTHETIC_GMAIL_WATCH_TOKEN',topic:'projects/synthetic-project/topics/original-mail',subscription:'projects/synthetic-project/subscriptions/original-mail',callbackOrigin:'https://callbacks.example.invalid',pushServiceAccountEmail:'push@synthetic-project.iam.gserviceaccount.com'}])[0]!;

test('Gmail native watch checks actual account and keeps original uint64 history across complete pages',async t=>{
  const previous=process.env[profile.accessTokenEnv];process.env[profile.accessTokenEnv]='SYNTHETIC_ACCESS_73';t.after(()=>{if(previous===undefined)delete process.env[profile.accessTokenEnv];else process.env[profile.accessTokenEnv]=previous;});
  const calls:string[]=[],signal=new AbortController().signal;
  const provider=new GogcliGmailWatchProvider(async(input,init)=>{
    const url=new URL(String(input));assert.equal(url.origin,'https://gmail.googleapis.com');assert.equal(new Headers(init?.headers).get('authorization'),'Bearer SYNTHETIC_ACCESS_73');assert.equal(init?.redirect,'error');calls.push(url.pathname);
    if(url.pathname.endsWith('/profile'))return Response.json({emailAddress:'original@example.invalid',unselected:'NEVER_RETURN_PRIVATE_ACCOUNT'});
    if(url.pathname.endsWith('/watch')){assert.equal(init?.method,'POST');assert.deepEqual(JSON.parse(String(init?.body)),{topicName:profile.topic});return Response.json({historyId:'9007199254740993',expiration:String(Date.now()+3600000)});}
    if(url.pathname.endsWith('/stop'))return new Response(null,{status:204});
    assert.equal(url.searchParams.get('startHistoryId'),'9007199254740993');
    if(!url.searchParams.has('pageToken'))return Response.json({historyId:'9007199254740999',nextPageToken:'original-next-page',history:[{id:'9007199254740994',messagesAdded:[{message:{id:'original_message'}}]}]});
    assert.equal(url.searchParams.get('pageToken'),'original-next-page');return Response.json({historyId:'9007199254741000',history:[{id:'9007199254740998',labelsRemoved:[{message:{id:'original_message'}}]}]});
  });
  assert.equal((await provider.watch(profile,signal)).historyId,'9007199254740993');
  const history=await provider.history(profile,'9007199254740993',signal);assert.equal(history.historyId,'9007199254741000');assert.deepEqual(history.events,[{historyId:'9007199254740994',messageId:'original_message',kind:'added'},{historyId:'9007199254740998',messageId:'original_message',kind:'labels-removed'}]);
  await provider.verifyAccount(profile,signal);await provider.stop(profile,signal);assert.equal(calls.filter(path=>path.endsWith('/profile')).length,4);
  assert.throws(()=>gmailWatchProfilesSchema.parse([profile,{...profile,id:'another-profile',account:'ORIGINAL@EXAMPLE.INVALID'}]));
});

test('unknown watch outcomes and stale history are explicit, never replaced by a new request or recent-message cursor',async t=>{
  const previous=process.env[profile.accessTokenEnv];process.env[profile.accessTokenEnv]='SYNTHETIC_ACCESS_73';t.after(()=>{if(previous===undefined)delete process.env[profile.accessTokenEnv];else process.env[profile.accessTokenEnv]=previous;});
  let mutations=0;const signal=new AbortController().signal;
  const provider=new GogcliGmailWatchProvider(async(input)=>{const path=new URL(String(input)).pathname;if(path.endsWith('/profile'))return Response.json({emailAddress:profile.account});if(path.endsWith('/watch')){mutations++;return new Response(null,{status:503});}return new Response(null,{status:404});});
  await assert.rejects(provider.watch(profile,signal),(error:unknown)=>error instanceof GmailWatchError&&error.status===503&&error.uncertain);assert.equal(mutations,1);
  await assert.rejects(provider.history(profile,'9007199254740993',signal),(error:unknown)=>error instanceof GmailWatchError&&error.status===404&&!error.uncertain);
  const wrong=new GogcliGmailWatchProvider(async(input)=>{assert(new URL(String(input)).pathname.endsWith('/profile'));return Response.json({emailAddress:'another@example.invalid'});});
  await assert.rejects(wrong.stop(profile,signal),(error:unknown)=>error instanceof GmailWatchError&&error.status===409&&!error.uncertain);
});
