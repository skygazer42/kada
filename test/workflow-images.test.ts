// Deferred integration source only. Do not run until the user explicitly requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { parseWorkflowSave,workflowRoute,isWorkflowMember } from '../src/team-workflows.js';
import { workflowImagesSchema,workflowImageQuote } from '../src/workflow-images.js';
import { readRoomTurn } from '../src/assistant-rooms.js';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { scriptedFixture,until } from './helpers.js';

test('an image node keeps host provider settings outside source node data',()=>{
  const input={team_id:'11111111-1111-4111-8111-111111111111',room_revision:1,id:'picture',revision:0,title:'Picture',maxVisits:2,steps:[{type:'image',title:'Picture',prompt:'Original picture',next:null}]};
  const flow=parseWorkflowSave(input);assert.equal(isWorkflowMember(flow.steps[0]!),false);assert.deepEqual(workflowRoute({...flow,roomRevision:1},0,''),{next:null});
  for(const field of ['tokenEnv','baseUrl','estimatedCostUsd','approvalMode'])assert.throws(()=>parseWorkflowSave({...input,steps:[{...input.steps[0],[field]:'untrusted'}]}));
});

test('each original image visit waits for its own approval and a decline never dispatches',async t=>{
  const tokenEnv='SYNTHETIC_WORKFLOW_IMAGE_KEY',prior=process.env[tokenEnv];process.env[tokenEnv]='SYNTHETIC_PRIVATE_IMAGE_71';t.after(()=>{if(prior===undefined)delete process.env[tokenEnv];else process.env[tokenEnv]=prior;});
  const f=await scriptedFixture(()=>fauxAssistantMessage('No model is needed for the image control.'));let runtime=f.runtime;
  const config={...f.settings,workflowImages:workflowImagesSchema.parse({tokenEnv,imageModel:'synthetic-image',baseUrl:'https://never-called.example.invalid/v1',estimatedCostUsd:0.1})};
  await runtime.close();runtime=new LocalRuntime(config,{models:f.models});await runtime.recover();t.after(async()=>{await runtime.close();await f.close();});
  const members=await Promise.all(['One','Two'].map(name=>runtime.assistants.create({workspace:f.workspace,name,instructions:'Original member.',tools:[]})));
  const room=await runtime.createRoom({workspace:f.workspace,title:'Original image room',members:members.map(({id,revision})=>({id,revision,workspace:f.workspace}))});
  await runtime.saveBrowserRoomWorkflow(f.workspace,room.id,{requestId:'save-picture',id:'picture',revision:0,room_revision:1,title:'Picture',maxVisits:2,steps:[{type:'image',title:'Original image',prompt:'Original picture',next:null}]});
  await runtime.browserRoomWork(f.workspace,room.id,{requestId:'run-picture',revision:1,memberId:members[0]!.id,message:'Original picture request',workflow:{id:'picture',revision:1},budget:{maxEstimatedCostUsd:0.5,maxDurationMs:30000}});
  const pending=(await until(()=>runtime.roomWorkflowApprovals(room.id),rows=>rows.length===1))[0]!;assert.match(pending.prompt,/synthetic-image/);assert.match(pending.prompt,/Original picture/);assert(!JSON.stringify(pending).includes('SYNTHETIC_PRIVATE_IMAGE_71'));assert.equal(pending.image?.state,'ready');
  await runtime.decideRoomWorkflow(room.id,pending.turnId,pending.id,'reject',pending.digest);
  const result=await until(()=>readRoomTurn(runtime['active'].get(room.id)!.harness,pending.turnId,ctx),row=>row?.status==='unanswered');assert.match(result!.summary!,/declined/i);
  const quote=workflowImageQuote(config.workflowImages);process.env[tokenEnv]='SYNTHETIC_CHANGED_IMAGE_KEY';assert.notEqual(workflowImageQuote(config.workflowImages).fingerprint,quote.fingerprint);
});
