// Deferred source only; never perform certificate/provider/account/service calls during this implementation phase.
import assert from 'node:assert/strict';
import { generateKeyPairSync,sign } from 'node:crypto';
import test from 'node:test';
import { GmailPubsubOidc,gmailPushNotification } from '../src/gmail-watch-webhook.js';
import { gmailWatchProfilesSchema } from '../src/ports/gogcli-gmail-watch.js';

const profile=gmailWatchProfilesSchema.parse([{id:'original-mail',account:'original@example.invalid',accessTokenEnv:'SYNTHETIC_GMAIL_WATCH_TOKEN',topic:'projects/synthetic-project/topics/original-mail',subscription:'projects/synthetic-project/subscriptions/original-mail',callbackOrigin:'https://callbacks.example.invalid',pushServiceAccountEmail:'push@synthetic-project.iam.gserviceaccount.com'}])[0]!;

test('Gmail push preserves numeric uint64 source and only accepts exact original subscription/account metadata',()=>{
  const now=Date.now(),message={messageId:'original_pubsub_message',publishTime:new Date(now).toISOString(),data:Buffer.from('{"emailAddress":"original@example.invalid","historyId":18446744073709551615}').toString('base64')},input={subscription:profile.subscription,message};
  assert.deepEqual(gmailPushNotification(input,profile,now),{messageId:message.messageId,historyId:'18446744073709551615',account:profile.account,publishedAt:now});
  assert.throws(()=>gmailPushNotification({...input,subscription:'projects/synthetic-project/subscriptions/foreign'},profile,now));
  assert.throws(()=>gmailPushNotification({...input,message:{...message,data:Buffer.from('{"emailAddress":"other@example.invalid","historyId":"17"}').toString('base64')}},profile,now));
  assert.throws(()=>gmailPushNotification({...input,message:{...message,data:message.data+'!'}},profile,now));
  assert.throws(()=>gmailPushNotification({...input,message:{...message,data:Buffer.from('{"emailAddress":"original@example.invalid","historyId":18446744073709551616}').toString('base64')}},profile,now));
});

test('Google PubSub identity is RS256 with exact audience/email and fixed credential-free certificate fetch',async()=>{
  const now=Date.now(),seconds=Math.floor(now/1000),keys=generateKeyPairSync('rsa',{modulusLength:2048}),kid='synthetic_google_key';let reads=0;
  const verifier=new GmailPubsubOidc(async(input,init)=>{assert.equal(String(input),'https://www.googleapis.com/oauth2/v1/certs');assert.equal(init?.redirect,'error');assert.equal(new Headers(init?.headers).get('authorization'),null);reads++;return Response.json({[kid]:keys.publicKey.export({format:'pem',type:'spki'}).toString()},{headers:{'cache-control':'public,max-age=3600'}});},()=>now);
  const token=(patch:Record<string,unknown>={})=>{const header=Buffer.from(JSON.stringify({alg:'RS256',kid,typ:'JWT'})).toString('base64url'),claims=Buffer.from(JSON.stringify({iss:'https://accounts.google.com',aud:profile.callbackOrigin+'/hooks/gmail/'+profile.id,email:profile.pushServiceAccountEmail,email_verified:true,iat:seconds-1,exp:seconds+3500,...patch})).toString('base64url'),signature=sign('RSA-SHA256',Buffer.from(header+'.'+claims),keys.privateKey).toString('base64url');return 'Bearer '+header+'.'+claims+'.'+signature;};
  await verifier.authorize(token(),profile);await verifier.authorize(token(),profile);assert.equal(reads,1);
  await assert.rejects(verifier.authorize(token({aud:'https://other.example.invalid/hooks/gmail/original-mail'}),profile));await assert.rejects(verifier.authorize(token({email_verified:false}),profile));await assert.rejects(verifier.authorize(token({email:'other@synthetic-project.iam.gserviceaccount.com'}),profile));await assert.rejects(verifier.authorize(token({exp:seconds-1}),profile));
});
