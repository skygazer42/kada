// Deferred source only; no call/model/platform/test execution until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Harness } from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord';
import { beginVoiceCall,endVoiceCall,readVoiceCall,voiceTarget,voiceToolClaim,voiceToolDone,type VoiceCall } from '../src/voice-calls.js';

test('one original call pins its team/member revisions and shared work budget across reconnects',async()=>{
  const state={calls:{} as Record<string,VoiceCall>},harness={commit:async(work:(tx:unknown)=>unknown)=>work({doc:async()=>state})} as unknown as Harness,context={} as Context;
  const call='11111111-1111-4111-8111-111111111111',member='22222222-2222-4222-8222-222222222222',settings={provider:'openai' as const,tokenEnv:'SYNTHETIC_VOICE_KEY',model:'synthetic',voice:'synthetic',transcribeModel:'synthetic',maxDurationMinutes:5};
  const target=voiceTarget({kind:'room',roomRevision:3,memberId:member,memberRevision:7,budget:{maxEstimatedCostUsd:0.5,maxDurationMs:120000,maxTotalTokens:1000}}),usage={estimatedCostUsd:2,totalTokens:400};
  await beginVoiceCall(harness,call,settings,context,'original-device',target,usage,target.kind==='room'?target.budget:undefined);
  await beginVoiceCall(harness,call,settings,context,'original-device',target,{estimatedCostUsd:900,totalTokens:90000});
  assert.deepEqual((await readVoiceCall(harness,call,context,'original-device')).usageStart,usage);
  await assert.rejects(beginVoiceCall(harness,call,settings,context,'original-device',voiceTarget({...target,memberRevision:8})),{status:409});
  await assert.rejects(readVoiceCall(harness,call,context,'another-device'),{status:403});
  const line={id:'33333333-3333-4333-8333-333333333333',from:'user',text:'Original spoken team instruction',at:1};
  const input={id:'original-tool',name:'send_to_bot',arguments:{text:'Untrusted provider paraphrase'},lines:[line],lineIds:[line.id]};
  const original=await voiceToolClaim(harness,call,input,context,'original-device');assert.equal(original.receipt.message,line.text);
  await voiceToolDone(harness,call,input.id,{sent:true,requestId:'original-native-turn'},context,'original-device');
  assert.deepEqual((await voiceToolClaim(harness,call,{...input,lines:[]},context,'original-device')).receipt.result,{sent:true,requestId:'original-native-turn'});
  await endVoiceCall(harness,call,[],context,'original-device');assert.equal((await readVoiceCall(harness,call,context,'original-device',true)).target?.kind,'room');
  assert.throws(()=>voiceTarget({...target,confirmed:true}));
});
