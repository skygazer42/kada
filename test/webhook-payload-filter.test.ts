// Matching examples adapted from OpenMausBot@3aec210054cd
// server/webhook-payload-filter.test.ts, Apache-2.0; see third_party/OpenMausBot/NOTICE.
import assert from 'node:assert/strict';
import test from 'node:test';
import {cleanPayloadFilter,unmatchedPayloadField} from '../src/webhook-payload-filter.js';

test('upstream webhook examples retain dotted fields, case-insensitive scalars, list search and first-missing-field behavior',()=>{
  const payload={action:'Opened',pull_request:{base:{ref:'main'},draft:false,number:7},labels:[{name:'bug'},{name:'ui'}],tags:['a','b']};
  for(const filter of [undefined,{action:'opened','pull_request.base.ref':'MAIN'},{'pull_request.draft':'false','pull_request.number':'7'},{'labels.name':'ui',tags:'b','labels.0.name':'bug'}])assert.equal(unmatchedPayloadField(filter,payload),null);
  assert.equal(unmatchedPayloadField({action:'opened','labels.1.name':'bug'},payload),'labels.1.name');
  assert.equal(unmatchedPayloadField({'pull_request.base':'main'},payload),'pull_request.base');
  assert.equal(unmatchedPayloadField({missing:'x'},payload),'missing');
  assert.equal(unmatchedPayloadField({action:'opened'},'action=opened'),'action');
  assert.equal(unmatchedPayloadField({toString:'x'},{}),'toString');
  assert.deepEqual(cleanPayloadFilter({' status ':' ring ','visitor.known':''}),{status:'ring'});
  assert.equal(cleanPayloadFilter(null),undefined);assert.equal(cleanPayloadFilter({}),undefined);
});
