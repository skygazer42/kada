import assert from 'node:assert/strict';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { createModels,fauxAssistantMessage,fauxProvider,fauxToolCall,type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../../src/runtime.js';
import { until } from '../helpers.js';

const [mode,directory]=process.argv.slice(2) as [string,string],workspace=join(directory,'workspace');
const model={provider:'chat-team-update-recovery',modelId:'scripted'},provider=fauxProvider({provider:model.provider,models:[{id:model.modelId}]}),models=createModels();
let input:{team:string;first:string;added:string}|undefined,receiptRevision=0;
provider.setResponses(Array.from({length:8},()=>context=>{
  const results=context.messages.filter((message):message is ToolResultMessage=>message.role==='toolResult');
  if(!results.length)return fauxAssistantMessage(fauxToolCall('team_update',{team_id:input!.team,revision:1,title:'Original requested edit',members:[{id:input!.first,revision:1},{id:input!.added,revision:1}]}),{stopReason:'toolUse'});
  assert.equal(results[0]!.isError,false,JSON.stringify(results));
  const result=JSON.parse(results[0]!.content.filter(block=>block.type==='text').map(block=>block.text).join(''));
  assert.equal(result.revision,2);assert.equal(result.title,'Original requested edit');assert.equal(result.members[1].id,input!.added);assert.equal(result.members[1].revision,1);
  receiptRevision=result.revision;return fauxAssistantMessage('The original team edit receipt was recovered.');
}));models.setProvider(provider.provider);
const runtime=new LocalRuntime({dataDir:directory,port:4317,model,maxSubagents:1,maxDurationMs:60_000,maxEstimatedCostUsd:1,maxTotalTokens:100_000,web:false,review:false,discovery:false},{models});
try {
  if(mode==='create') {
    await mkdir(workspace);
    const roles=[];for(const name of ['Original','Removed','Added'])roles.push(await runtime.assistants.create({workspace,name,instructions:'Original pinned member '+name,tools:[]}));
    const room=await runtime.createRoom({workspace,title:'Original group',members:[roles[0]!,roles[1]!].map(({id,revision})=>({id,revision}))});
    input={team:room.id,first:roles[0]!.id,added:roles[2]!.id};await writeFile(join(directory,'input.json'),JSON.stringify(input));
    const update=runtime.updateRoom.bind(runtime);
    runtime.updateRoom=async(...args)=>{
      const result=await update(...args);
      if(args[2]) {
        await assert.rejects(update(args[0],{...args[1],title:'Different request content'},args[2]),/different content/i);
        await runtime.assistants.update(input!.added,{revision:1,instructions:'Changed catalog after the original edit.'});
        await update(room.id,{revision:2,title:'Later owner edit'});
        await writeFile(join(directory,'source.json'),JSON.stringify({id:args[2].sourceTaskId}));
        console.log(JSON.stringify({type:'ready',team:room.id,source:args[2].sourceTaskId}));
        await setTimeout(60_000);
      }
      return result;
    };
    const source=await runtime.create('Apply the requested original team rename and member replacement.',workspace,[],{chat:true});
    const failed=await until(()=>runtime.status(source.id),row=>row.status==='failed');
    assert.fail(JSON.stringify(failed.submission));
  } else {
    input=JSON.parse(await readFile(join(directory,'input.json'),'utf8'));const source=JSON.parse(await readFile(join(directory,'source.json'),'utf8'));
    await runtime.recover();const done=await until(()=>runtime.status(source.id),row=>['answered','failed'].includes(row.status));assert.equal(done.status,'answered');
    const room=await runtime.metadata(input!.team);assert.equal(room.objective,'Later owner edit');assert.equal(room.room![1]!.revision,1);
    console.log(JSON.stringify({type:'completed',team:input!.team,source:source.id,actualRevision:room.roomRevision,receiptRevision,groups:(await runtime.listRooms()).length,members:room.room!.length}));
  }
} finally {await runtime.close();}
