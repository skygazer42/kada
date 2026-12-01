// Deferred source scenarios only; no platform, test or validation execution until requested.
import assert from 'node:assert/strict';
import test from 'node:test';
import { domesticRoutes,routedDomesticMessage } from '../src/ports/nanobot-channels.js';
import { feishuCardElements,feishuOutgoing } from '../src/ports/nanobot-feishu-outbound.js';
import type { DomesticChannelConfig } from '../src/config.js';

test('explicit private users and groups keep exact original pairing and named chat scopes',()=>{
  const settings:DomesticChannelConfig={appId:'synthetic-app',userId:'ou_default',secretEnv:'SYNTHETIC_SECRET',pairingTokenEnv:'SYNTHETIC_UNUSED',
    groups:[{chatId:'oc_team',allowedUserIds:['ou_owner'],botOpenId:'ou_bot',approverUserId:'ou_owner',pairingTokenEnv:'SYNTHETIC_TEAM',assistantChatTaskId:'00000000-0000-4000-8000-000000000001'}],
    privateChats:[{userId:'ou_a',pairingTokenEnv:'SYNTHETIC_A',assistantChatTaskId:'00000000-0000-4000-8000-000000000002'},{userId:'ou_b',pairingTokenEnv:'SYNTHETIC_B',assistantChatTaskId:'00000000-0000-4000-8000-000000000003'}]};
  const before=structuredClone(settings),routes=domesticRoutes(settings);
  assert.deepEqual(routes.map(route=>[route.id,route.settings.pairingTokenEnv]),[['group:oc_team','SYNTHETIC_TEAM'],['private:ou_a','SYNTHETIC_A'],['private:ou_b','SYNTHETIC_B']]);
  const event=(sender:string,kind='p2p',chat?:string)=>({sender:{sender_type:'user',sender_id:{open_id:sender}},message:{chat_type:kind,chat_id:chat,message_id:'same-id',message_type:'text',content:JSON.stringify({text:'原消息'})}});
  assert.equal(routedDomesticMessage('feishu',event('ou_a'),settings)?.routeId,'private:ou_a');assert.equal(routedDomesticMessage('feishu',event('ou_b'),settings)?.routeId,'private:ou_b');
  assert.equal(routedDomesticMessage('feishu',event('ou_default'),settings),undefined);assert.equal(routedDomesticMessage('feishu',event('ou_a','group','oc_not_configured'),settings),undefined);
  assert.deepEqual(settings,before);assert.equal(domesticRoutes({...settings,groups:undefined,privateChats:undefined})[0]?.id,'private');
});

test('native Feishu format port retains code and separates source tables instead of dropping them',()=>{
  assert.equal(feishuOutgoing('原普通消息')[0]?.type,'text');assert.equal(feishuOutgoing('[原链接](https://example.invalid/document)')[0]?.type,'post');
  const code='```text\n# literal heading\n| not | a table |\n| --- | --- |\n| x | y |\n```';
  const elements=feishuCardElements(code);assert.equal(elements.some(row=>row.tag==='table'),false);assert.equal(elements[0]?.content,code);
  const rich=feishuOutgoing('# 结果\n\n| A | B |\n| --- | --- |\n| **one** | two |\n\n后续\n\n| C | D |\n| --- | --- |\n| three | four |\n');
  assert.equal(rich.length,2);for(const part of rich){assert.equal(part.type,'interactive');assert.equal((part.content.elements as {tag:string}[]).filter(row=>row.tag==='table').length,1);}
});
