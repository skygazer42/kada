import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const value=(result:ToolResultMessage)=>JSON.parse(result.content.filter(block=>block.type==='text').map(block=>block.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:20_000,maxTotalTokens:5000};

test('owner chat discovers registered assistants and runs a scoped cross-project team in each original workspace',async t=>{
  let first='',second='',workspaceA='',workspaceB='',team='',scope:{id:string;revision:number;workspace:string}[]=[],reports=0;
  const f=await scriptedFixture(context=>{
    const last=context.messages.findLastIndex(message=>message.role==='user'),input=String(context.messages[last]?.content);
    const results=context.messages.slice(last).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    if(input.includes('TEAM_ROOM_REPORT')) {
      if(!results.length)return call('team_directory',{});
      assert.equal(results[0]!.isError,true);reports++;assert.match(input,/cross-project result 42/);return fauxAssistantMessage('The cross-project team returned its original result.');
    }
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(input.startsWith('{')) {
      assert(!hasTool(context,'team_directory'));
      if(hasTool(context,'room_handoff')) {
        if(!results.length)return call('read',{path:'source.txt'});
        assert.match(JSON.stringify(results[0]),/ORIGINAL_PROJECT_A_42/);
        return call('room_handoff',{member_id:second,message:'Write the requested cross-project result 42 in your original project.'});
      }
      if(!results.length)return call('write',{path:'result.txt',content:'cross-project result 42\n'});
      return fauxAssistantMessage('cross-project result 42 saved in the original writer project.');
    }
    if(!results.length)return call('team_directory',{});
    if(results.length===1) {
      const directory=value(results[0]!);assert(directory.projects.some((project:{workspace:string})=>project.workspace===workspaceA));assert(directory.projects.some((project:{workspace:string})=>project.workspace===workspaceB));
      assert.doesNotMatch(JSON.stringify(directory),/PRIVATE_ROLE_INSTRUCTIONS|PRIVATE_MEMORY_MARKER|ARCHIVED_PROJECT_ROLE/);
      return call('team_create',{title:'Cross-project review',members:scope});
    }
    if(results.length===2) {team=value(results[1]!).id;return call('teams_list',{});}
    if(results.length===3) {assert(value(results[2]!).teams.find((item:{id:string})=>item.id===team).requiresScope);return call('team_send',{team_id:team,revision:1,member_id:first,message:'Read your original source and pass a concrete writing task.',budget,scope});}
    return fauxAssistantMessage('The explicitly scoped team is working.');
  });
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  workspaceA=join(f.directory,'project-a');workspaceB=join(f.directory,'project-b');await mkdir(workspaceA);await mkdir(workspaceB);
  await writeFile(join(workspaceA,'source.txt'),'ORIGINAL_PROJECT_A_42');
  const lead=await runtime.assistants.create({workspace:workspaceA,name:'Project A reader',instructions:'PRIVATE_ROLE_INSTRUCTIONS_A Read only your original project source.',tools:['read','room_handoff'],memoryScope:'isolated'});
  const writer=await runtime.assistants.create({workspace:workspaceB,name:'Project B writer',instructions:'PRIVATE_ROLE_INSTRUCTIONS_B Write the requested original project result.',tools:['write'],memoryScope:'isolated'});
  first=lead.id;second=writer.id;scope=[{id:first,revision:1,workspace:workspaceA},{id:second,revision:1,workspace:workspaceB}];
  const archived=await runtime.assistants.create({workspace:workspaceA,name:'ARCHIVED_PROJECT_ROLE',instructions:'Private archived definition.',tools:[]});
  await runtime.assistants.update(archived.id,{revision:1,archived:true});
  const send=runtime['sendChatTeam'].bind(runtime);
  runtime['sendChatTeam']=async(...args)=>{
    const original=await send(...args);
    await until(()=>runtime.roomDetails(args[1].team_id),row=>row.messages.some(message=>message.role==='assistant'));
    await runtime.updateRoom(args[1].team_id,{revision:1,title:'Renamed after original accepted work'});
    const replay=await send(...args);
    assert.equal(replay.requestId,original.requestId);assert.equal(replay.messageEntryId,original.messageEntryId);
    assert.equal((await runtime.roomDetails(args[1].team_id)).messages.filter(message=>message.role==='user').length,1);
    return original;
  };
  const chat=await runtime.create('Create a team from Project A reader and Project B writer, use their original projects and run the described job with the supplied per-job limits.',f.workspace,[],{chat:true});
  const done=await until(()=>runtime.status(chat.id),row=>['answered','failed'].includes(row.status)&&(row.status==='failed'||reports===1));
  assert.equal(done.status,'answered');assert.equal(await readFile(join(workspaceB,'result.txt'),'utf8'),'cross-project result 42\n');
  await assert.rejects(readFile(join(f.workspace,'result.txt')),{code:'ENOENT'});
  assert.deepEqual((await runtime.metadata(team)).room!.map(member=>member.workspace),[workspaceA,workspaceB]);
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  assert.equal((await runtime.status(chat.id)).threadReports.length,1);assert.equal(reports,1);
});

test('mixed team execution requires an exact declared scope while historical chats keep their old tool surface',async t=>{
  let team='',memberId='',mode='missing',scope:{id:string;revision:number;workspace:string}[]=[],calls=0,legacy=false;
  const f=await scriptedFixture(context=>{
    const input=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(input.includes('TEAM_ROOM_REPORT'))return fauxAssistantMessage('Original scoped team result received.');
    if(input.startsWith('{')) {calls++;return fauxAssistantMessage('Original scoped member reply.');}
    assert.equal(hasTool(context,'team_directory'),!legacy);
    const last=context.messages.findLastIndex(message=>message.role==='user'),results=context.messages.slice(last).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    if(!results.length)return mode==='list'?call('teams_list',{}):call('team_send',{team_id:team,revision:1,member_id:memberId,message:'Work only within the explicitly selected original projects.',budget,
      ...(mode==='missing'||legacy&&mode!=='legacy-scope'?{}:{scope:mode==='wrong'?scope.map((item,index)=>index?item:{...item,workspace:f.workspace}):scope})});
    if(mode==='list')assert(!value(results[0]!).teams.some((item:{id:string})=>item.id===team));
    else assert.equal(results[0]!.isError,mode!=='allowed');
    return fauxAssistantMessage('Checked the original team scope.');
  });
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const other=join(f.directory,'other');await mkdir(other);
  const lead=await runtime.assistants.create({workspace:other,name:'External member',instructions:'Read public request.',tools:[]});
  const next=await runtime.assistants.create({workspace:f.workspace,name:'Local member',instructions:'Read public request.',tools:[]});
  memberId=lead.id;scope=[{id:lead.id,revision:1,workspace:other},{id:next.id,revision:1,workspace:f.workspace}];
  const room=await runtime.createRoom({workspace:f.workspace,title:'Existing cross-project team',members:scope});team=room.id;
  for(mode of ['missing','wrong','allowed']) {
    const chat=await runtime.create('Do the requested team work only in its selected project scope.',f.workspace,[],{chat:true});
    const answer=await until(()=>runtime.status(chat.id),row=>['answered','failed'].includes(row.status));assert.equal(answer.status,'answered');
    if(mode!=='allowed')assert.equal(calls,0);
  }
  await until(async()=>calls===1,Boolean);
  await runtime.updateRoom(team,{revision:1,title:'Edited group'});
  mode='stale';
  const stale=await runtime.create('Do the next job using the prior displayed revision.',f.workspace,[],{chat:true});
  const rejected=await until(()=>runtime.status(stale.id),row=>row.status==='answered');
  assert(rejected.messages.some(message=>message.role==='toolResult'&&message.isError));assert.equal(calls,1);
  mode='missing';const old=await runtime.create('Check team scope.',f.workspace,[],{chat:true});await until(()=>runtime.status(old.id),row=>row.status==='answered');
  const meta=await runtime.metadata(old.id);meta.chatTeams=true;
  await runtime.close();await writeFile(join(f.directory,'tasks',old.id,'task.json'),JSON.stringify(meta));
  legacy=true;mode='list';runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await runtime.followUp(old.id,'List the old local teams.','legacy');
  await until(()=>runtime.status(old.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy');
  mode='legacy-scope';await runtime.followUp(old.id,'Try the new scoped parameters in the original old chat.','old-schema');
  const oldSchema=await until(()=>runtime.status(old.id),row=>row.status==='answered'&&row.submission?.requestId==='user:old-schema');
  assert(oldSchema.messages.some(message=>message.role==='toolResult'&&message.isError));assert.equal(calls,1);
});
