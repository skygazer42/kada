// Deferred source only. Not executed or attached to a new validation gate.
import assert from 'node:assert/strict';
import test from 'node:test';
import { larkActionCard,larkCardMessage } from '../src/ports/lark-card-actions.js';
import { pairedCardInput,type PairedState } from '../src/paired-channel.js';
import type { DomesticChannelConfig } from '../src/config.js';
import type { CardActionEvent } from '@larksuiteoapi/node-sdk';

const sendId='a'.repeat(64),settings:DomesticChannelConfig={appId:'synthetic-app',userId:'ou_owner',secretEnv:'SYNTHETIC_PLATFORM_KEY',pairingTokenEnv:'SYNTHETIC_PAIR',groups:[{chatId:'oc_team',allowedUserIds:['ou_owner','ou_member'],botOpenId:'ou_bot',assistantChatTaskId:'11111111-1111-4111-8111-111111111111'}]};
const callback=(value:Record<string,unknown>,operator='ou_owner',chat='oc_team'):CardActionEvent=>({messageId:'om_original',chatId:chat,operator:{openId:operator},action:{tag:'button',value}});

test('card callbacks match the exact native route and approver, with stable action identity and no free-form command payload',()=>{
  const value={kada:'paired-action-v1',kind:'answer',routeId:'group:oc_team',sendId,option:1},message=larkCardMessage(callback(value),settings)!;
  assert.equal(message.routeId,'group:oc_team');assert.equal(message.id,larkCardMessage(callback(value),settings)?.id);
  assert.equal(larkCardMessage(callback(value,'ou_member'),settings),undefined);assert.equal(larkCardMessage(callback(value,'ou_owner','oc_other'),settings),undefined);
  assert.equal(larkCardMessage(callback({...value,budget:100}),settings),undefined);assert.equal(larkCardMessage(callback({...value,option:-1}),settings),undefined);
  assert.notEqual(message.id,larkCardMessage(callback({...value,option:0}),settings)?.id);
});

test('buttons resolve only an original known sent outbox action and recover answer text from original options',()=>{
  const state:PairedState={peer:{accountId:'original-account',deviceId:'original-device'},current:'original-conversation',open:[],outbox:{[sendId]:{conversation:'original-conversation',messageId:'om_original',action:{kind:'answer',questionId:'question-original',cursor:2,options:['Option A','/new']}}}};
  const message={id:'original-action',text:'untrusted replacement',replyKey:sendId,replyTo:'om_original',cardAction:{kind:'answer' as const,routeId:'group:oc_team',option:1}};
  assert.equal(pairedCardInput(state,message)?.text,'/new');assert.equal(pairedCardInput(state,{...message,replyTo:'om_other'}),undefined);
  assert.equal(pairedCardInput(state,{...message,cardAction:{...message.cardAction,option:9}}),undefined);
  state.outbox[sendId]!.messageId=undefined;assert.equal(pairedCardInput(state,message),undefined);
});

test('native cards use SDK button value fields and retain original text action codes',()=>{
  const card=larkActionCard('Original question',{kind:'answer',questionId:'q',cursor:1,options:['Approve original option']},sendId,'group:oc_team'),text=JSON.stringify(card);
  assert(text.includes('paired-action-v1'));assert(text.includes('/answer '+sendId));assert(text.includes('"option":0'));assert(!text.includes('"questionId"'));
  assert.throws(()=>larkActionCard('Original question',{kind:'confirm',revision:1,digest:'b'.repeat(64)},'invalid','group:oc_team'));
});
