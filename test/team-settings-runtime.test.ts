// Deferred source only; do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { scriptedFixture } from './helpers.js';

test('same native team creation/update request reads original metadata after later definition changes',async t=>{
  const fixture=await scriptedFixture(()=>fauxAssistantMessage('No model work requested.'));t.after(()=>fixture.close());
  const runtime=fixture.runtime,one=await runtime.assistants.create({workspace:fixture.workspace,name:'One',instructions:'Original role one.',tools:['read']}),two=await runtime.assistants.create({workspace:fixture.workspace,name:'Two',instructions:'Original role two.',tools:['read']});
  const members=[{id:one.id,revision:one.revision},{id:two.id,revision:two.revision}],original={requestId:'phone-team-original-create',title:'Original team',members};
  const created=await runtime.createTeamSettingsRoom(fixture.workspace,original);assert.equal(created.revision,1);
  assert.deepEqual(await runtime.teamSettingsReceipt(fixture.workspace,undefined,original),{id:created.id,revision:1,recorded:true});
  const edit={requestId:'phone-team-original-edit',revision:1,title:'Later team',members};
  const {requestId,...fields}=edit,updated=await runtime.updateRoom(created.id,fields,{workspace:fixture.workspace,requestId},false,true);assert.equal(updated.revision,2);
  assert.equal((await runtime.createTeamSettingsRoom(fixture.workspace,original)).title,'Original team');
  assert.equal((await runtime.createTeamSettingsRoom(fixture.workspace,original)).revision,1);
  assert.deepEqual(await runtime.teamSettingsReceipt(fixture.workspace,created.id,edit),{id:created.id,revision:2,recorded:true});
  await assert.rejects(runtime.teamSettingsReceipt(fixture.workspace,undefined,{...original,title:'Different intent'}),{status:409});
  await assert.rejects(runtime.teamSettingsReceipt(fixture.workspace,created.id,{...edit,title:'Different edit'}),{status:409});
  assert.equal(await runtime.teamSettingsReceipt(fixture.workspace,undefined,{...original,requestId:'not-recorded'}),undefined);
  assert.equal((await runtime.metadata(created.id)).objective,'Later team');
});
