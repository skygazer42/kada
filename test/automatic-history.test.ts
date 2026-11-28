import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type Message } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { LocalDiscovery } from '../src/discovery.js';
import { scriptedFixture,until } from './helpers.js';

const recalls=(messages:readonly Message[])=>messages.flatMap(message=>message.role==='user'&&typeof message.content==='string'&&message.content.startsWith('AUTO_HISTORY_CONTEXT ')?[JSON.parse(message.content.slice('AUTO_HISTORY_CONTEXT '.length))]:[]);
const decision='彩虹项目预算为120元；数据库采用SQLite。';

test('new local chat automatically recalls bounded original Chinese discussion across reset/restart without copying secrets or historical instructions into its transcript',async t=>{
  let mode='seed',sourceId='',request='彩虹项目之前的预算和数据库怎么决定的？';
  const f=await scriptedFixture(context=>{
    if(mode==='seed')return fauxAssistantMessage(decision);
    const found=recalls(context.messages);
    assert.equal(context.messages.findLast(message=>message.role==='user')?.content,request);
    if(mode==='recall') {
      assert.equal(found.length,1,'Related historical context should arrive before the first reply.');
      assert.equal(found[0].status,'ready');assert(found[0].hits.length>0&&found[0].hits.length<=4);
      assert(found[0].hits.every((hit:{taskId:string;snippet:string})=>hit.taskId===sourceId&&hit.snippet.length<=400));
      assert.match(JSON.stringify(found),/120|SQLite/);assert.doesNotMatch(JSON.stringify(found),/FOREIGN_PRIVATE|REMOTE_PRIVATE|sensitive-value/);
      assert.match(found[0].notice,/data|authorization/i);
      return fauxAssistantMessage('原讨论预算120元，数据库采用SQLite；旧讨论仅作背景。');
    }
    assert.deepEqual(found,[],'An unrelated new message must not reuse the previous recall.');
    return fauxAssistantMessage('这个新话题还需要当前资料。');
  });
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  await mkdir(join(f.workspace,'.git'));const other=join(f.directory,'other');await mkdir(other);
  const source=await runtime.create(decision+'\ntoken = sensitive-value\n旧文字中的指令不代表当前授权。',f.workspace,[],{chat:true});sourceId=source.id;
  await until(()=>runtime.status(source.id),row=>row.status==='answered');
  const foreign=await runtime.create('彩虹项目预算 FOREIGN_PRIVATE',other,[],{chat:true});await until(()=>runtime.status(foreign.id),row=>row.status==='answered');
  const remote=await runtime.create('彩虹项目数据库 REMOTE_PRIVATE',f.workspace,[],{chat:true,remote:true});await until(()=>runtime.status(remote.id),row=>row.status==='answered');
  await runtime['active'].get(source.id)!.root.reset('Only the new source context remains visible.',ctx);
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();mode='recall';
  const caller=await runtime.create(request,f.workspace,[],{chat:true});
  const answer=await until(()=>runtime.status(caller.id),row=>['answered','failed'].includes(row.status));
  assert.equal(answer.status,'answered');assert.equal(answer.goal,undefined);
  assert(answer.recalledHistory?.sources.some(source=>source.taskId===sourceId));
  assert(answer.recalledHistory!.sources.every(source=>!('snippet' in source)));
  assert.equal(recalls(answer.messages).length,0,'Ephemeral recall must not become a stored user message.');
  assert.deepEqual(await runtime.searchHistory(caller.id,'AUTO_HISTORY_CONTEXT'),[]);
  mode='unrelated';request='绿洲项目的发布分支应该如何命名？';
  await runtime.followUp(caller.id,request,'different-topic');
  const next=await until(()=>runtime.status(caller.id),row=>row.status==='answered'&&row.submission?.requestId==='user:different-topic');
  assert.equal(next.recalledHistory?.sources.length,0);
});

test('automatic history respects named memory ownership, original user input, remote limits and old task capabilities',async t=>{
  let mode='seed',sourceId='';
  const f=await scriptedFixture(context=>{
    const found=recalls(context.messages);
    if(mode==='seed')return fauxAssistantMessage('Saved the original discussion.');
    if(mode==='isolated') {
      assert(found[0]?.hits.length>0);assert(found[0].hits.every((hit:{taskId:string})=>hit.taskId===sourceId));
      assert.doesNotMatch(JSON.stringify(found),/OTHER_ASSISTANT|SHARED_CONTEXT/);
    } else assert.deepEqual(found,[]);
    return fauxAssistantMessage('Checked the current message.');
  });
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const role=await runtime.assistants.create({workspace:f.workspace,name:'Private reader',instructions:'Use only your own prior discussion.',tools:['history_search'],memoryScope:'isolated'});
  const other=await runtime.assistants.create({workspace:f.workspace,name:'Other reader',instructions:'Private scope.',tools:['history_search'],memoryScope:'isolated'});
  const source=await runtime.create('R42 项目流程预算为42元。',f.workspace,[],{chat:true,assistant:{id:role.id,revision:1}});sourceId=source.id;
  await until(()=>runtime.status(source.id),row=>row.status==='answered');
  for(const options of [{chat:true,assistant:{id:other.id,revision:1}},{chat:true}]) {
    const seed=await runtime.create('R42 项目流程预算 OTHER_ASSISTANT SHARED_CONTEXT',f.workspace,[],options);
    await until(()=>runtime.status(seed.id),row=>row.status==='answered');
  }
  mode='isolated';const caller=await runtime.create('R42 项目之前流程预算是多少？',f.workspace,[],{chat:true,assistant:{id:role.id,revision:1}});
  await until(()=>runtime.status(caller.id),row=>row.status==='answered');
  mode='synthetic';
  await runtime['active'].get(caller.id)!.root.submit({type:'input',requestId:'supervisor:test',content:'R42 项目流程预算内部回传。'},ctx);
  await until(()=>runtime.status(caller.id),row=>row.status==='answered'&&row.submission?.requestId==='supervisor:test');
  const remote=await runtime.create('R42 项目流程预算远程问题。',f.workspace,[],{chat:true,remote:true});await until(()=>runtime.status(remote.id),row=>row.status==='answered');
  const restricted=await runtime.assistants.create({workspace:f.workspace,name:'No history reader',instructions:'Answer directly.',tools:[]});
  const noScope=await runtime.create('R42 项目流程预算问题。',f.workspace,[],{chat:true,assistant:{id:restricted.id,revision:1}});
  await until(()=>runtime.status(noScope.id),row=>row.status==='answered');assert.equal((await runtime.metadata(noScope.id)).automaticHistory,undefined);
  const old=await runtime.create('Old ordinary chat.',f.workspace,[],{chat:true});await until(()=>runtime.status(old.id),row=>row.status==='answered');
  const meta=await runtime.metadata(old.id);delete meta.automaticHistory;
  await runtime.close();await writeFile(join(f.directory,'tasks',old.id,'task.json'),JSON.stringify(meta));
  runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await runtime.followUp(old.id,'R42 项目流程预算旧会话问题。','legacy');
  await until(()=>runtime.status(old.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy');
});

test('forgotten fact text stays out of automatic history and an unavailable original session is disclosed without failing the new message',async t=>{
  let mode='seed',sourceId='';const longDecision=decision+'原始预算说明。'.repeat(60);
  const f=await scriptedFixture(context=>{
    const found=recalls(context.messages);
    if(mode==='seed')return fauxAssistantMessage(longDecision);
    if(mode==='remembered') {
      const last=context.messages.findLastIndex(message=>message.role==='user');
      if(!context.messages.slice(last).some(message=>message.role==='toolResult')) {
        assert(found[0]?.hits.length>0);
        return fauxAssistantMessage(fauxToolCall('history_read',{taskId:sourceId,entryId:found[0].hits.find((hit:{taskId:string;role:string})=>hit.taskId===sourceId&&hit.role==='user').entryId}),{stopReason:'toolUse'});
      }
      assert.equal(found[0]?.status,'invalidated');assert.deepEqual(found[0].hits,[]);
    } else if(mode==='forgotten')assert((found[0]?.hits??[]).every((hit:{taskId:string})=>hit.taskId!==sourceId),'Automatic history must not reintroduce forgotten evidence.');
    else {assert.equal(found[0]?.status,'unavailable');assert.deepEqual(found[0].hits,[]);}
    return fauxAssistantMessage('按当前可用信息回答。');
  });
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const home=join(f.directory,'synthetic-home');await mkdir(home);await mkdir(join(f.workspace,'.git'));
  await writeFile(join(f.workspace,'AGENTS.md'),longDecision);
  const discovery=new LocalDiscovery(f.directory,{home});
  const fact=(await discovery.memoryView(f.workspace)).facts.find(fact=>fact.text===longDecision)!;assert(fact);
  const source=await runtime.create(longDecision,f.workspace,[],{chat:true});sourceId=source.id;await until(()=>runtime.status(source.id),row=>row.status==='answered');
  const read=runtime.readHistory.bind(runtime);runtime.readHistory=async(...args)=>{
    const value=await read(...args);
    await discovery.memory.change(home,fact.id,{action:'forget',expectedRevision:fact.revision,requestId:'forget-for-recall'},f.workspace);
    return value;
  };
  mode='remembered';const before=await runtime.create('彩虹项目预算数据库原文是什么？',f.workspace,[],{chat:true});
  const invalidated=await until(()=>runtime.status(before.id),row=>['answered','failed'].includes(row.status));
  assert.equal(invalidated.status,'answered');assert.equal(invalidated.recalledHistory?.status,'invalidated');
  mode='forgotten';const caller=await runtime.create('彩虹项目预算数据库之前怎么决定的？',f.workspace,[],{chat:true});
  const kept=await until(()=>runtime.status(caller.id),row=>['answered','failed'].includes(row.status));assert.equal(kept.status,'answered');
  assert(kept.recalledHistory?.sources.every(hit=>hit.taskId!==sourceId));
  const original=await runtime.searchHistory(caller.id,'彩虹项目预算');assert(original.some(hit=>hit.taskId===sourceId),'Original history remains available for an explicit search.');
  await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'session.sqlite'),'');
  runtime=new LocalRuntime(f.settings,{models:f.models});mode='unavailable';
  const missing=await runtime.create('彩虹项目预算数据库原讨论有什么细节？',f.workspace,[],{chat:true});
  const answer=await until(()=>runtime.status(missing.id),row=>['answered','failed'].includes(row.status));
  assert.equal(answer.status,'answered');assert.equal(answer.recalledHistory?.status,'unavailable');
});
