// Deferred source only. Do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseWorkflowSave,workflowRoute,isWorkflowMember } from '../src/team-workflows.js';
import { workflowFalSchema,workflowFalQuote } from '../src/workflow-images.js';

test('video nodes retain the original host provider and accept no source execution overrides',()=>{
  const definition={team_id:'11111111-1111-4111-8111-111111111111',room_revision:1,id:'clip',revision:0,title:'Original clip',maxVisits:2,steps:[{type:'video',title:'Clip',prompt:'Original clip request',next:null}]};
  const flow=parseWorkflowSave(definition);assert.equal(isWorkflowMember(flow.steps[0]!),false);assert.deepEqual(workflowRoute({...flow,roomRevision:1},0,''),{next:null});
  for(const field of ['tokenEnv','model','baseUrl','job','num_frames','estimatedCostUsd','approvalMode'])assert.throws(()=>parseWorkflowSave({...definition,steps:[{...definition.steps[0],[field]:'untrusted'}]}));
});

test('configured Fal estimates and credentials remain pinned to the exact media kind',t=>{
  const tokenEnv='SYNTHETIC_FAL_WORKFLOW_KEY',previous=process.env[tokenEnv];process.env[tokenEnv]='SYNTHETIC_PRIVATE_FAL_WORKFLOW_72';t.after(()=>{if(previous===undefined)delete process.env[tokenEnv];else process.env[tokenEnv]=previous;});
  assert.throws(()=>workflowFalSchema.parse({tokenEnv,videoModel:'owner/video-model'}));
  const config=workflowFalSchema.parse({tokenEnv,videoModel:'owner/video-model',estimatedVideoCostUsd:0.5,imageModel:'owner/image-model',estimatedImageCostUsd:0.1});
  const video=workflowFalQuote(config,'video'),image=workflowFalQuote(config,'image');assert.equal(video.kind,'video');assert.equal(video.estimatedCostUsd,0.5);assert.equal(image.kind,'image');assert.notEqual(video.fingerprint,image.fingerprint);assert(!JSON.stringify(video).includes('SYNTHETIC_PRIVATE_FAL_WORKFLOW_72'));
  process.env[tokenEnv]='SYNTHETIC_NEW_FAL_KEY';assert.notEqual(workflowFalQuote(config,'video').fingerprint,video.fingerprint);
});
