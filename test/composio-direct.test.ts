// Deferred source only. No test, platform or service execution until the user requests validation.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { appEventComposioConfig } from '../src/config.js';
import { composioEvent,verifyComposioSignature } from '../src/composio-webhook.js';
import { ComposioTriggers } from '../src/ports/composio-triggers.js';
import { AppEventSubscriptions } from '../src/app-event-subscriptions.js';
import { LocalRoutines } from '../src/routines.js';
import { type AppTriggerBroker,type BrokerInventory } from '../src/ports/app-trigger-broker.js';

const config=appEventComposioConfig({tokenEnv:'SYNTHETIC_COMPOSIO_KEY',webhookSecretEnv:'SYNTHETIC_COMPOSIO_SIGNATURE',userId:'user_original',accountIds:['ca_original'],callbackOrigin:'https://callbacks.example.invalid'});

test('original UTF-8 HMAC, envelope ID and status-event minimization keep callback data inside its configured scope',()=>{
  const now=Date.now(),timestamp=String(Math.floor(now/1000)),secret='SYNTHETIC_CALLBACK_PRIVATE_65',id='evt_original';
  const value={id,type:'composio.connected_account.expired',data:{id:'ca_original',user_id:'user_original',auth:{access_token:'NEVER_PERSIST_STATUS_SECRET'}}},body=Buffer.from(JSON.stringify(value));
  const signature=createHmac('sha256',secret).update(id+'.'+timestamp+'.').update(body).digest('base64'),headers={'webhook-id':id,'webhook-timestamp':timestamp,'webhook-signature':'v1,'+signature};
  const signed=verifyComposioSignature(headers,body,secret,now);assert.equal(signed.id,id);assert.throws(()=>verifyComposioSignature(headers,Buffer.concat([body,Buffer.from(' ')]),secret,now));assert.throws(()=>verifyComposioSignature(headers,body,secret,now+301000));
  const event=composioEvent(value,config,signed,now);assert.deepEqual(event?.event.data,{connected_account_id:'ca_original'});assert(!JSON.stringify(event).includes('NEVER_PERSIST_STATUS_SECRET'));
  assert.equal(composioEvent({...value,data:{id:'ca_foreign',user_id:'user_original'}},config,signed,now),undefined);assert.throws(()=>composioEvent({...value,id:'different'},config,signed,now));
});

test('direct source reads only original user/allowlisted accounts and never treats incomplete remote inventory as empty',async()=>{
  let posts=0;
  const client=new ComposioTriggers(config,()=> 'SYNTHETIC_DIRECT_KEY',new AbortController().signal,async(input,init)=>{
    const url=new URL(String(input));assert.equal(url.origin+url.pathname.split('/').slice(0,3).join('/'),'https://backend.composio.dev/api/v3.1');assert.equal(url.searchParams.get('user_ids'),'user_original');if(init?.method==='POST')posts++;
    if(url.pathname.endsWith('/connected_accounts'))return Response.json({items:[{id:'ca_original',user_id:'user_original',status:'ACTIVE',toolkit:{slug:'exampleapp'}},{id:'ca_hidden',user_id:'user_original',status:'ACTIVE',toolkit:{slug:'exampleapp'}},{id:'ca_other',user_id:'other_user',status:'ACTIVE',toolkit:{slug:'exampleapp'}}]});
    return Response.json({items:[{id:'trigger_missing_account',user_id:'user_original',trigger_name:'APP_CHANGED',trigger_config:{}}]});
  });
  assert.deepEqual((await client.connectedAccounts(['exampleapp'])).exampleapp?.accounts.map(row=>row.id),['ca_original']);
  await assert.rejects(client.create({slug:'APP_CHANGED',connectedAccountId:'ca_hidden',config:{}}));assert.equal(posts,0);await assert.rejects(client.inventory());
});

test('direct callbacks share original native occurrence receipts without creating a broker cursor or saving unselected data',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kada-direct-composio-'));t.after(()=>rm(root,{recursive:true,force:true}));
  for(const [key,value] of [[config.tokenEnv,'SYNTHETIC_DIRECT_KEY'],[config.webhookSecretEnv,'SYNTHETIC_CALLBACK_PRIVATE_65']]){const previous=process.env[key!];process.env[key!]=value;t.after(()=>{if(previous===undefined)delete process.env[key!];else process.env[key!]=previous;});}
  const routines=new LocalRoutines({dataDir:root,execute:async()=>({status:'notified'})});t.after(()=>routines.close());
  const rule=await routines.create({id:'direct-notify',action:'notify',objective:'Notify the original selected object.',schedule:{kind:'event'},event:{source:'webhook',type:'app.changed',equals:{objectId:'object_1'}}});
  const bindings=new Map<string,BrokerInventory['triggers'][number]>();
  const type={slug:'APP_CHANGED',toolkit:'exampleapp',name:'Changed',description:'Synthetic',config:{},payload:{}};
  const client:AppTriggerBroker={
    async connectedAccounts(){return {exampleapp:{connected:true,pending:false,status:'ACTIVE',accounts:[{id:'ca_original',status:'ACTIVE'}]}};},async triggerTypes(){return {exampleapp:{types:[type]}};},async triggerType(){return type;},
    async inventory(){return {triggers:[...bindings.values()],unbound:[],limits:{plan:'direct',eventsPerDay:null},usage:{eventsToday:null}};},
    async create(){bindings.set('trigger_original',{triggerId:'trigger_original',slug:type.slug,toolkit:type.toolkit,connectedAccountId:'ca_original',enabled:true,remote:{state:'enabled',config:{}},dropped:{}});return {triggerId:'trigger_original'};},async setEnabled(){},async remove(){},async poll(){assert.fail('A direct callback source must not poll a copied queue.');},async testEvent(){assert.fail('No synthetic provider event is sent.');},
  };
  const service=new AppEventSubscriptions(root,routines,undefined,client,config);t.after(()=>service.close());
  await service.save({requestId:'save_direct',name:'Original direct source',enabled:true,spec:{routineId:rule.id,routineRevision:rule.revision,toolkit:type.toolkit,slug:type.slug,connectedAccountId:'ca_original',config:{},fields:{objectId:'/data/id'}}});await service.synchronize();
  const now=Date.now(),event=composioEvent({id:'evt_original',type:'composio.trigger.message',metadata:{trigger_id:'trigger_original',trigger_slug:type.slug,connected_account_id:'ca_original',user_id:'user_original'},data:{id:'object_1',unselected:'NEVER_PERSIST_EVENT_SECRET'}},config,{id:'evt_original',timestamp:now},now)!;
  assert.equal((await service.receiveDirect(event)).accepted,true);await service.receiveDirect(event);assert.equal((await routines.history(rule.id)).length,1);
  const saved=await readFile(join(root,'app-event-subscriptions.json'),'utf8');assert.equal(Object.keys(JSON.parse(saved).cursors).length,0);assert(!saved.includes('NEVER_PERSIST_EVENT_SECRET'));assert(!saved.includes('SYNTHETIC_DIRECT_KEY'));assert(!saved.includes('SYNTHETIC_CALLBACK_PRIVATE_65'));
  process.env[config.webhookSecretEnv]='SYNTHETIC_CHANGED_CALLBACK_KEY';await assert.rejects(service.receiveDirect(event));
});
