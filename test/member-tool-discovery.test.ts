import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,getCurrentTools,type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { scriptedFixture,until } from './helpers.js';

const catalog=Array.from({length:21},(_,index)=>({name:'lookup'+index,description:'Read original catalog record '+index,inputSchema:{type:'object'},annotations:{readOnlyHint:true}}));
const server=`const fs=require('node:fs');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
const r=JSON.parse(line);if(r.id===undefined)return;let result;
if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'member-catalog-fixture',version:'1'},capabilities:{tools:{}}};
if(r.method==='tools/list')result={tools:${JSON.stringify([...catalog,{name:'append',description:'Append one original catalog entry',inputSchema:{type:'object'},annotations:{readOnlyHint:false}},{name:'private',description:'PRIVATE_UNAUTHORIZED_CATALOG',inputSchema:{type:'object'},annotations:{readOnlyHint:true}}])}};
if(r.method==='tools/call'){fs.appendFileSync(process.argv[1],r.params.name+'\\n');result={content:[{type:'text',text:'Original catalog tool '+r.params.name+' returned record 42.'}]};}
console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;
const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
async function configure(runtime:LocalRuntime,effects:string) {
  await runtime.mcp.configure({id:'catalog',transport:'stdio',command:process.execPath,args:['-e',server,effects]});
  const checked=await runtime.mcp.test('catalog');
  await runtime.mcp.enable('catalog',[...catalog.map(tool=>tool.name),'append'],checked.revision);
  await runtime.mcp.setApproval('catalog',['append'],checked.revision);
  return (await runtime.mcp.tools()).filter(tool=>tool.name.startsWith('mcp_catalog_')).map(tool=>tool.name);
}

test('a room member discovers only its own MCP tools, retains loaded tools through approval/restart and hands off to a direct twenty-tool member',async t=>{
  let lookup='',append='',first='',receiver='',restarted=false;
  const offered:number[]=[];
  const f=await scriptedFixture(context=>{
    const names=getCurrentTools(context.messages).map(tool=>tool.name);
    const prompt=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    const last=context.messages.findLastIndex(message=>message.role==='user');
    const input=JSON.parse(String(context.messages[last]?.content));
    const results=context.messages.slice(last).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    assert(!names.some(name=>name.includes('private')));
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(prompt.includes('DIRECT_RECEIVER_20')) {
      assert.equal(names.filter(name=>name.startsWith('mcp_catalog_')).length,20);
      assert(!names.includes('tool_search'));assert(!names.includes(lookup));assert(!names.includes(append));
      return !results.length?call(first,{}):fauxAssistantMessage('The direct member received the public result.');
    }
    if(input.message==='Reuse the already loaded original record.') {
      assert(names.includes(lookup));assert(names.includes(append));
      return !results.length?call(lookup,{}):fauxAssistantMessage('Reused the original loaded record.');
    }
    if(input.message==='Historical direct request.') {
      assert.equal(names.filter(name=>name.startsWith('mcp_catalog_')).length,22);assert(!names.includes('tool_search'));
      return !results.length?call(lookup,{}):fauxAssistantMessage('Kept the historical direct tool scope.');
    }
    if(!results.length) {
      offered.push(names.filter(name=>name.startsWith('mcp_catalog_')).length);
      assert.equal(offered[0],0,'Large member schemas must be deferred initially.');
      assert(names.includes('tool_search'));
      return call('tool_search',{query:'mcp_catalog_lookup20',limit:1});
    }
    if(!results.some(result=>result.toolName===lookup)) {assert(names.includes(lookup));return call(lookup,{});}
    if(results.filter(result=>result.toolName==='tool_search').length===1)return call('tool_search',{query:'mcp_catalog_append',limit:1});
    if(!results.some(result=>result.toolName===append)) {assert(names.includes(append));return call(append,{});}
    assert(restarted,'The approval must complete in its original restored member round.');
    return call('room_handoff',{member_id:receiver,message:'Use your original public scope.'});
  });
  let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const effects=join(f.directory,'catalog-effects.log'),names=await configure(runtime,effects);
  lookup=names.find(name=>name.startsWith('mcp_catalog_lookup20_'))!;append=names.find(name=>name.startsWith('mcp_catalog_append_'))!;first=names.find(name=>name.startsWith('mcp_catalog_lookup0_'))!;
  const lead=await runtime.assistants.create({workspace:f.workspace,name:'Catalog lead',instructions:'DISCOVERY_LEAD_22',tools:[...names,'room_handoff']});
  const direct=await runtime.assistants.create({workspace:f.workspace,name:'Direct member',instructions:'DIRECT_RECEIVER_20',tools:names.filter(name=>!name.includes('lookup20_')&&!name.includes('append_'))});receiver=direct.id;
  const room=await runtime.createRoom({workspace:f.workspace,title:'Catalog team',members:[{id:lead.id,revision:1},{id:direct.id,revision:1}]});
  assert.equal((await runtime.metadata(room.id)).room![0]!.apps?.discovery,'deferred');
  await runtime.sendRoomMessage(room.id,{memberId:lead.id,message:'Read record 20, propose the original append and then hand off.',requestId:'catalog-original'});
  const pending=await until(()=>runtime.status(room.id),row=>row.approvals.some(item=>item.status==='pending'));
  assert.equal(await readFile(effects,'utf8'),'lookup20\n');
  const approval=pending.approvals[0]!;
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});restarted=true;await runtime.recover();
  await runtime.decideApproval(room.id,approval.id,'allow',approval.digest);
  await until(()=>runtime.roomDetails(room.id),row=>row.messages.some(message=>message.role==='assistant'&&message.memberId===receiver));
  assert.equal(await readFile(effects,'utf8'),'lookup20\nappend\nlookup0\n');
  await runtime.sendRoomMessage(room.id,{memberId:lead.id,message:'Reuse the already loaded original record.',requestId:'reuse-loaded'});
  await until(()=>runtime.roomDetails(room.id),row=>row.messages.some(message=>message.requestId==='reuse-loaded'&&message.role==='assistant'));
  assert.equal(await readFile(effects,'utf8'),'lookup20\nappend\nlookup0\nlookup20\n');
  const legacy=await runtime.createRoom({workspace:f.workspace,title:'Historical direct team',members:[{id:lead.id,revision:1},{id:direct.id,revision:1}]});
  const old=await runtime.metadata(legacy.id);delete old.room![0]!.apps!.discovery;
  await runtime.close();await writeFile(join(f.directory,'tasks',legacy.id,'task.json'),JSON.stringify(old));
  runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();
  await runtime.sendRoomMessage(legacy.id,{memberId:lead.id,message:'Historical direct request.',requestId:'old-direct'});
  await until(()=>runtime.roomDetails(legacy.id),row=>row.messages.some(message=>message.role==='assistant'));
  assert.equal(await readFile(effects,'utf8'),'lookup20\nappend\nlookup0\nlookup20\nlookup20\n');
});

test('a fixed cross-project collaborator discovers its own catalog and rework reuses the loaded original tool',async t=>{
  let lookup='',selected={id:'',revision:1};let reads=0;
  const f=await scriptedFixture(context=>{
    const names=getCurrentTools(context.messages).map(tool=>tool.name),prompt=JSON.stringify(context.messages.filter(message=>message.role==='system'));
    const last=context.messages.findLastIndex(message=>message.role==='user'),input=String(context.messages[last]?.content);
    const results=context.messages.slice(last).filter((message):message is ToolResultMessage=>message.role==='toolResult');
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(prompt.includes('DISCOVERY_PEER_22')) {
      if(!names.includes(lookup)) {assert.equal(reads,0);assert(names.includes('tool_search'));assert(!names.some(name=>name.startsWith('mcp_catalog_')));return call('tool_search',{query:'mcp_catalog_lookup20',limit:1});}
      if(!results.some(result=>result.toolName===lookup))return call(lookup,{});
      reads++;return fauxAssistantMessage('The original peer catalog returned record 42.');
    }
    if(input.startsWith('ASSISTANT_REPORT ')) {
      const report=JSON.parse(input.slice('ASSISTANT_REPORT '.length));
      if(!results.length)return call('assistant_result',{id:report.id});
      if(report.reworkOf)return call('task_submit',{summary:'Original catalog record and rework were received.',artifacts:[]});
      if(!results.some(result=>result.toolName==='assistant_rework'))return call('assistant_rework',{id:report.id,instructions:'Reuse the already loaded original catalog tool.'});
      return fauxAssistantMessage('Waiting for original catalog rework.');
    }
    return !results.length?call('assistant_assign',{assistant:selected,instructions:'Read original catalog record 20.'}):fauxAssistantMessage('Waiting for the original peer result.');
  });
  t.after(()=>f.close());
  const effects=join(f.directory,'peer-catalog.log'),other=join(f.directory,'peer-project');await mkdir(other);
  const names=await configure(f.runtime,effects);lookup=names.find(name=>name.startsWith('mcp_catalog_lookup20_'))!;
  await f.runtime.mcp.setProjectTools(f.workspace,[]);await f.runtime.mcp.setProjectTools(other,[...catalog.map(tool=>({id:'catalog',tool:tool.name})),{id:'catalog',tool:'append'}]);
  const role=await f.runtime.assistants.create({workspace:other,name:'Catalog peer',instructions:'DISCOVERY_PEER_22',tools:names});selected={id:role.id,revision:1};
  const task=await f.runtime.create('Ask the selected peer to read and recheck the original catalog.',f.workspace,[],{collaborators:[{...selected,workspace:other}]});
  const done=await until(()=>f.runtime.status(task.id),row=>['completed','failed','needs_attention'].includes(row.status));
  assert.equal(done.status,'completed',JSON.stringify({reason:done.goal?.reason,work:done.assistantWork}));
  assert.equal(reads,2);assert.equal(new Set(done.assistantWork.map(work=>work.conversationId)).size,1);
  assert.equal(await readFile(effects,'utf8'),'lookup20\nlookup20\n');
});
