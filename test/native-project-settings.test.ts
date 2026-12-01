// Deferred source only; do not execute until the user requests validation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { fauxAssistantMessage } from '@earendil-works/pi-ai';
import { scriptedFixture } from './helpers.js';
import { ProviderSettings } from '../src/provider-settings.js';
import { RemoteDevices } from '../src/remote-devices.js';
import { pairedProjectInput,projectToolsInput,projectSettingsReceipt } from '../src/native-project-settings.js';

test('project settings retain exact original receipts, reject stale scope and never probe during saves',async t=>{
  const f=await scriptedFixture(()=>fauxAssistantMessage('No model task requested.'));t.after(()=>f.close());
  let probes=0;const providers=new ProviderSettings(join(f.settings.dataDir,'native-project-settings'),f.models,async()=>{probes++;return {status:'available'};});
  const model=f.settings.model!;await providers.check(model);assert.equal(probes,1);
  const original=await providers.projectModelSettings(f.workspace,model),input={requestId:'original-model-selection',version:original.version,model};
  const selected=await providers.saveProjectModelSettings(f.workspace,input,model);assert.equal(probes,1);
  await providers.saveProjectModelSettings(f.workspace,{requestId:'clear-model',version:selected.version,model:null},model);
  assert.deepEqual(await providers.saveProjectModelSettings(f.workspace,input,model),selected);
  assert.deepEqual(await providers.projectModelSettingsReceipt(f.workspace,input,model),{version:selected.version,recorded:true});
  await assert.rejects(providers.saveProjectModelSettings(f.workspace,{...input,requestId:'stale-after-clear',version:selected.version},model),{status:409});
  const tools=await f.runtime.mcp.projectToolSettings(f.workspace),toolInput={requestId:'original-tools',version:tools.version,tools:[]};
  const saved=await f.runtime.mcp.saveProjectToolSettings(f.workspace,toolInput);await f.runtime.mcp.setProjectTools(f.workspace,null);
  assert.deepEqual(await f.runtime.mcp.projectToolSettingsReceipt(f.workspace,toolInput),{version:saved.version,recorded:true});
  assert.deepEqual(await f.runtime.mcp.saveProjectToolSettings(f.workspace,toolInput),saved);
  assert.equal(await f.runtime.mcp.projectTools(f.workspace),null);
  assert(!projectToolsInput.safeParse({...toolInput,tools:[{id:'one',tool:'read'},{id:'one',tool:'read'}]}).success);
  assert(!projectSettingsReceipt.safeParse({kind:'model',requestId:'another',body:input}).success);
  assert.notEqual(pairedProjectInput('a'.repeat(64),f.workspace,input,'model').requestId,pairedProjectInput('b'.repeat(64),f.workspace,input,'model').requestId);
  const devices=new RemoteDevices(f.settings.dataDir);await devices.pair('synthetic-account','synthetic-phone');
  await devices.setSharedAssistantProject('synthetic-account','synthetic-phone',f.workspace,true);
  assert.equal((await devices.credentials())[0]!.sharedProjectSettings,undefined);
  await devices.setSharedProjectSettings('synthetic-account','synthetic-phone',f.workspace,true);
  assert.deepEqual((await devices.credentials())[0]!.sharedProjectSettings,[f.workspace]);
});
