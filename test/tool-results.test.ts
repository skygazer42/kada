import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { defineExtension,defineTool } from '@earendil-works/pi-durable';
import { Type } from '@earendil-works/pi-ai';
import { ToolResults } from '../src/tool-results.js';
import { LocalRuntime } from '../src/runtime.js';
import { hasTool,scriptedFixture,until } from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const results=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>{const first=message.content.find(part=>part.type==='text');assert(first);return JSON.parse(first.text);};
const owner={taskId:'original',conversationId:1};

test('original tool text pages preserve Unicode, redact before slicing and distinguish retention loss, expiry and ownership',()=>{
  let now=100;const cache=new ToolResults(()=>now),text='a'.repeat(15999)+'🌱'+'b'.repeat(18000)+'\nAuthorization: Bearer synthetic-private-value\nTAIL_42';
  const saved=cache.save(owner,'mcp_original_lookup',text);let offset=0,reconstructed='';
  for(;;){const page=cache.read(owner,saved.id,offset);assert(page.text.length<=16000);assert.equal(Buffer.from(page.text).toString(),page.text);reconstructed+=page.text;if(page.nextOffset===null)break;assert(page.nextOffset>offset);offset=page.nextOffset;}
  assert.equal(reconstructed,text.replace('Authorization: Bearer synthetic-private-value','[凭据内容已省略]'));assert.equal(cache.read(owner,saved.id,16000).offset,15999);
  for(const wrong of [{...owner,taskId:'other'},{...owner,conversationId:2}])assert.throws(()=>cache.read(wrong,saved.id,0),/unavailable/);
  for(const invalid of [-1,.5,Infinity,saved.length+1])assert.throws(()=>cache.read(owner,saved.id,invalid),/offset/);
  assert.equal(cache.read(owner,saved.id,saved.length).nextOffset,null);const capped=cache.save(owner,'mcp_original_lookup','界'.repeat(131072)+'more');assert.equal(capped.truncated,true);
  assert.equal(cache.save(owner,'mcp_original_lookup','Already incomplete upstream.',false,true).truncated,true);
  const unpaired=cache.save(owner,'mcp_original_lookup','\udc00original text');assert.equal(cache.read(owner,unpaired.id,0).offset,0);assert.equal(cache.read(owner,unpaired.id,0).nextOffset,null);
  now+=3600000;assert.throws(()=>cache.read(owner,saved.id,0),/unavailable/);const fresh=cache.save(owner,'mcp_original_lookup','fresh');cache.clear();assert.throws(()=>cache.read(owner,fresh.id,0),/unavailable/);
});

test('tool text cache evicts original owner entries first and bounds UTF-8 bytes and global entries',()=>{
  const cache=new ToolResults(),neighbour={taskId:'neighbour',conversationId:1},safe=cache.save(neighbour,'mcp_original_lookup','neighbour'),first=cache.save(owner,'mcp_original_lookup','first');
  for(let i=0;i<16;i++)cache.save(owner,'mcp_original_lookup',String(i));assert.throws(()=>cache.read(owner,first.id,0),/unavailable/);assert.equal(cache.read(neighbour,safe.id,0).text,'neighbour');
  const bytes=cache.save(owner,'mcp_original_lookup','界'.repeat(131072));for(let i=0;i<6;i++)cache.save(owner,'mcp_original_lookup','界'.repeat(131072));assert.throws(()=>cache.read(owner,bytes.id,0),/unavailable/);
  for(let i=0;i<128;i++)cache.save({taskId:String(i),conversationId:1},'mcp_original_lookup','small');assert.throws(()=>cache.read(neighbour,safe.id,0),/unavailable/);
  const total=new ToolResults(),global=total.save(owner,'mcp_original_lookup','界'.repeat(131072));for(let i=0;i<44;i++)total.save({taskId:'bytes-'+i,conversationId:1},'mcp_original_lookup','界'.repeat(131072));assert.throws(()=>total.read(owner,global.id,0),/unavailable/);
});

const mcpServer=`const fs=require('node:fs');const path=process.argv[1];require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(r.id===undefined)return;let result;if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'long-result-fixture',version:'1'},capabilities:{tools:{}}};if(r.method==='tools/list')result={tools:[{name:'lookup',description:'Read the long original record.',inputSchema:{type:'object'},annotations:{readOnlyHint:true}}]};if(r.method==='tools/call'){fs.appendFileSync(path,'lookup\\n');result={content:[{type:'text',text:'Original report\\n'+'a'.repeat(65000)+'🌱TAIL_RECORD_42'}]};}console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});`;
async function connect(runtime:LocalRuntime,path:string){await runtime.mcp.configure({id:'large',transport:'stdio',command:process.execPath,args:['-e',mcpServer,path]});const checked=await runtime.mcp.test('large');await runtime.mcp.enable('large',['lookup'],checked.revision);return (await runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_large_'))!.name;}

test('original MCP execution reads its saved missing tail and delivers a real file with one source call, while restart never reruns it',async t=>{
  let source='',savedId='',reading=false;
  const f=await scriptedFixture(context=>{
    const rows=results(context);assert(hasTool(context,'tool_result_read'));
    if(reading){if(!rows.length)return call('tool_result_read',{id:savedId,offset:6000});assert.equal(rows[0]!.isError,true);return call('task_submit',{summary:'Original temporary result is unavailable after restart; the delivered file remains.',artifacts:['long-result.txt']});}
    if(!rows.length)return call(source,{});
    const origin=rows.find(row=>row.toolName===source)!;assert.equal(origin.isError,false,JSON.stringify(origin));const saved=value(origin).savedResult;savedId=saved.id;
    const pages=rows.filter(row=>row.toolName==='tool_result_read');const page=pages.length?value(pages.at(-1)!):undefined;
    if(!page?.text.includes('TAIL_RECORD_42'))return call('tool_result_read',{id:saved.id,offset:page?.nextOffset??saved.nextOffset});
    if(!rows.some(row=>row.toolName==='write'))return call('write',{path:'long-result.txt',content:page.text.slice(-40)});
    return call('task_submit',{summary:'Read original tail 42.',artifacts:['long-result.txt']});
  },{maxDurationMs:60000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});const log=join(f.directory,'calls.log');source=await connect(runtime,log);
  const task=await runtime.create('Read the original long record and save its tail.',f.workspace);await until(()=>runtime.status(task.id),row=>row.status==='completed');assert.match(await readFile(join(f.workspace,'long-result.txt'),'utf8'),/🌱TAIL_RECORD_42/);assert.equal(await readFile(log,'utf8'),'lookup\n');
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();reading=true;await runtime.followUp(task.id,'Read only that saved original overflow, and state if it is unavailable.','read-old-result');await until(()=>runtime.status(task.id),row=>row.status==='completed'&&row.goal!.revision>1);assert.equal(await readFile(log,'utf8'),'lookup\n');
});

test('original room members page only their own application result and deliver the missing tail without leaking another member snapshot',async t=>{
  let source='',receiver='',stolen='',own='',denied=0;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(message=>message.role==='user')?.content),input=JSON.parse(text);
    assert(hasTool(context,'tool_result_read'));
    if(input.message==='Read then hand off.'){
      if(!rows.length)return call(source,{});
      if(rows.length===1){const saved=value(rows[0]!).savedResult;stolen=saved.id;return call('tool_result_read',{id:stolen,offset:saved.length-40});}
      assert.match(JSON.stringify(rows[1]),/TAIL_RECORD_42/);return call('room_handoff',{member_id:receiver,message:'Read your own original application and deliver its tail.'});
    }
    if(!rows.length)return call('tool_result_read',{id:stolen,offset:6000});
    if(rows.length===1){assert.equal(rows[0]!.isError,true);denied++;return call(source,{});}
    if(rows.length===2){const saved=value(rows[1]!).savedResult;own=saved.id;return call('tool_result_read',{id:own,offset:saved.length-40});}
    assert.notEqual(own,stolen);assert.equal(rows[2]!.isError,false,JSON.stringify(rows[2]));
    if(rows.length===3)return call('write',{path:'member-tail.txt',content:value(rows[2]!).text});
    assert.equal(rows[3]!.isError,false);return fauxAssistantMessage('Original member tail 42 delivered.');
  },{maxDurationMs:60000});t.after(()=>f.close());const log=join(f.directory,'member-calls.log');source=await connect(f.runtime,log);
  const a=await f.runtime.assistants.create({workspace:f.workspace,name:'Reader',instructions:'Read then pass original work.',tools:[source,'room_handoff']}),b=await f.runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Read your own result and write it.',tools:[source,'write']});receiver=b.id;
  const room=await f.runtime.createRoom({workspace:f.workspace,title:'Long member results',members:[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}))});await f.runtime.sendRoomMessage(room.id,{memberId:a.id,message:'Read then hand off.',requestId:'long-members'});await until(()=>f.runtime.roomDetails(room.id),row=>row.messages.some(message=>message.role==='assistant'&&message.text.includes('tail 42')));
  assert.equal(denied,1);assert.match(await readFile(join(f.workspace,'member-tail.txt'),'utf8'),/🌱TAIL_RECORD_42/);assert.equal(await readFile(log,'utf8'),'lookup\nlookup\n');
});

test('a fixed cross-project peer returns original paged application evidence while its coordinator cannot read the private overflow',async t=>{
  let source='',selected={id:'',revision:1},peerPath='',savedId='',denied=false;
  const f=await scriptedFixture(context=>{
    const rows=results(context),last=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(JSON.stringify(context.messages.filter(message=>message.role==='system')).includes('LONG_APPLICATION_PEER_42')){
      assert(hasTool(context,'tool_result_read'));if(!rows.length)return call(source,{});
      if(rows.length===1){const saved=value(rows[0]!).savedResult;savedId=saved.id;return call('tool_result_read',{id:savedId,offset:saved.length-40});}
      assert.equal(rows[1]!.isError,false,JSON.stringify(rows[1]));if(rows.length===2)return call('write',{path:'peer-tail.txt',content:value(rows[1]!).text});
      return fauxAssistantMessage('Original peer evidence: TAIL_RECORD_42.');
    }
    if(last.startsWith('ASSISTANT_REPORT ')){
      if(!rows.length)return call('tool_result_read',{id:savedId,offset:6000});
      assert.equal(rows[0]!.isError,true);denied=true;
      if(rows.length===1)return call('assistant_result',{id:JSON.parse(last.slice('ASSISTANT_REPORT '.length)).id});
      assert.match(value(rows[1]!).answer,/TAIL_RECORD_42/);if(rows.length===2)return call('write',{path:'peer-summary.txt',content:value(rows[1]!).answer});
      return call('task_submit',{summary:'Original peer result verified.',artifacts:['peer-summary.txt']});
    }
    if(!rows.length)return call('assistant_assign',{assistant:selected,instructions:'Read your own original long application record and return its tail.'});assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));return fauxAssistantMessage('Waiting for the original peer evidence.');
  },{maxDurationMs:60000});t.after(()=>f.close());const log=join(f.directory,'peer-calls.log');source=await connect(f.runtime,log);peerPath=join(f.directory,'peer-workspace');await mkdir(peerPath);
  const role=await f.runtime.assistants.create({workspace:peerPath,name:'Application peer',instructions:'LONG_APPLICATION_PEER_42',tools:[source,'write']});selected={id:role.id,revision:1};const task=await f.runtime.create('Ask the selected collaborator to read its original application result and return evidence.',f.workspace,[],{collaborators:[{...selected,workspace:peerPath}]});
  await until(()=>f.runtime.status(task.id),row=>row.status==='completed');assert(denied);assert.match(await readFile(join(peerPath,'peer-tail.txt'),'utf8'),/TAIL_RECORD_42/);assert.match(await readFile(join(f.workspace,'peer-summary.txt'),'utf8'),/TAIL_RECORD_42/);assert.equal(await readFile(log,'utf8'),'lookup\n');
});

test('original error and program output contracts survive paging while removed source tools cannot read cached data',async t=>{
  const body='Original data\n'+'x'.repeat(22000)+'ERROR_RECORD_73';let saved='',phase='run',nested=0;
  const source=defineTool({name:'mcp_contract_original',description:'Synthetic original result.',parameters:Type.Object({}),replay:'safe',outputLimits:{maxBytes:100000,maxLines:1000},structuredOutputSchema:Type.Object({tag:Type.String()}),
    execute:async()=>({output:[{type:'text',text:body}],structuredOutput:{tag:'ORIGINAL_PROGRAM_VALUE'},isError:true,diagnostics:[{severity:'warn',code:'truncated',message:'The original source already omitted text.'}]})});
  const program=defineTool({name:'check_original_program',description:'Check original program contract.',parameters:Type.Object({}),replay:'safe',execute:async(_args,api,context)=>{const result=await api.executeTool(source.name,{},context);assert.deepEqual(result.structuredOutput,{tag:'ORIGINAL_PROGRAM_VALUE'});assert.equal(result.isError,true);nested++;return {output:[{type:'text',text:'Original program output preserved.'}]};}});
  const f=await scriptedFixture(context=>{
    const rows=results(context);
    if(phase==='initial')return fauxAssistantMessage('Original contract probe ready.');
    if(phase==='denied'){if(!rows.length)return call('tool_result_read',{id:saved,offset:6000});assert.equal(rows[0]!.isError,true);assert.match(JSON.stringify(rows[0]),/enabled scope/);return fauxAssistantMessage('Original source scope is unavailable.');}
    if(!rows.length)return call(program.name,{});
    if(rows.length===1)return call(source.name,{});
    const original=rows[1]!;assert.equal(original.isError,true);assert.equal(value(original).savedResult.truncated,true);saved=value(original).savedResult.id;
    if(rows.length===2)return call('tool_result_read',{id:saved,offset:22000});
    assert.equal(rows[2]!.isError,false);assert.equal(value(rows[2]!).sourceIsError,true);assert.equal(value(rows[2]!).truncated,true);assert.match(value(rows[2]!).text,/ERROR_RECORD_73/);return fauxAssistantMessage('Original error data inspected, no success inferred.');
  },{},()=>[defineExtension({name:'result_contract_probe',tools:[source,program]})]);t.after(()=>f.close());
  phase='initial';const chat=await f.runtime.create('Inspect the original data contract.',f.workspace,[],{chat:true});await until(()=>f.runtime.status(chat.id),row=>row.status==='answered');
  const active=f.runtime['active'].get(chat.id)!;await active.root.configure({extensions:{add:[defineExtension({name:'result_contract_probe',tools:[source,program]})]}},ctx);
  phase='run';const initial=await (await active.root.submit({type:'input',content:'Inspect the original tool contract.',requestId:'contract-probe'},ctx)).wait(ctx);assert.equal(initial.status,'done',JSON.stringify(initial));assert.equal(nested,1);
  phase='denied';await active.root.configure({tools:{remove:[source]}},ctx);const denied=await (await active.root.submit({type:'input',content:'Read that original cached source only.',requestId:'removed-source'},ctx)).wait(ctx);assert.equal(denied.status,'done',JSON.stringify(denied));
});

test('historical local tasks keep the original truncation behavior and do not acquire a result-reader tool',async t=>{
  let source='';const f=await scriptedFixture(context=>{const rows=results(context);if(hasTool(context,'task_prepare'))return call('task_prepare',{outcome:'Inspect original long result',deliverables:['Text assessment'],inputs:[],scope:['Read original application'],assumptions:[],questions:[],criteria:[{text:'State whether original tail is available',method:'inspect'}]});
    assert(!hasTool(context,'tool_result_read'));if(!rows.length)return call(source,{});assert(!JSON.stringify(rows[0]).includes('savedResult'));assert.match(JSON.stringify(rows[0]),/truncated/);assert(!JSON.stringify(rows[0]).includes('TAIL_RECORD_42'));return call('task_submit',{summary:'The original output is incomplete.',artifacts:[],criteria:[{id:1,status:'passed',evidence:'Original tool result contains a truncation diagnostic.'}]});
  },{maxDurationMs:60000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});source=await connect(runtime,join(f.directory,'old-calls.log'));
  const task=await runtime.create('Inspect the original long result.',f.workspace,[],{prepare:true}),prepared=await until(()=>runtime.status(task.id),row=>row.status==='awaiting_confirmation');
  const old=await runtime.metadata(task.id);delete old.toolResultPaging;await runtime.close();await writeFile(join(f.directory,'tasks',task.id,'task.json'),JSON.stringify(old));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();assert.equal((await runtime.metadata(task.id)).toolResultPaging,undefined);
  await runtime.confirm(task.id,prepared.goal!.brief!.revision,prepared.briefDigest!);const done=await until(()=>runtime.status(task.id),row=>['completed','failed','needs_attention'].includes(row.status));assert.equal(done.status,'completed',done.goal?.reason??'');
});

test('the original member reader refuses its retained result after the owner stops that work',async t=>{
  let source='',saved='',stopped=false,denied=false;
  const f=await scriptedFixture(context=>{const rows=results(context);
    if(stopped){if(!rows.length)return call('tool_result_read',{id:saved,offset:6000});assert.equal(rows[0]!.isError,true);assert.match(JSON.stringify(rows[0]),/no longer active/);denied=true;return fauxAssistantMessage('Original work is stopped; no retained data returned.');}
    if(!rows.length)return call(source,{});if(rows.length===1){saved=value(rows[0]!).savedResult.id;return call('room_ask',{question:'Which original record?',options:['42','73']});}return fauxAssistantMessage('Waiting for original owner.');
  },{maxDurationMs:60000});t.after(()=>f.close());const log=join(f.directory,'stopped-calls.log');source=await connect(f.runtime,log);
  const a=await f.runtime.assistants.create({workspace:f.workspace,name:'Reader',instructions:'Read original long data.',tools:[source]}),b=await f.runtime.assistants.create({workspace:f.workspace,name:'Other',instructions:'Reply.',tools:[]});const room=await f.runtime.createRoom({workspace:f.workspace,title:'Stopped reader',members:[a,b].map(({id,revision})=>({id,revision}))});
  await f.runtime.sendRoomMessage(room.id,{memberId:a.id,message:'Read original data then wait.',requestId:'stopped-pager'});await until(()=>f.runtime.roomQuestions(room.id),rows=>rows.length===1);
  const active=f.runtime['active'].get(room.id)!,views=await f.runtime['conversations'](active),peer=await active.harness.conversation(views.find(view=>view.owner)!.id,ctx);assert(peer);
  const view=(await f.runtime.roomWorkResults(room.id,['stopped-pager']))[0]!;await f.runtime.stopRoomWork(room.id,'stopped-pager',{version:view.controlVersion,requestId:'stop-pager'});stopped=true;
  const attempt=await (await peer.submit({type:'input',content:'Attempt old original read after stop.',requestId:'late-retained-read'},ctx)).wait(ctx);assert.equal(attempt.status,'done',JSON.stringify(attempt));assert(denied);assert.equal(await readFile(log,'utf8'),'lookup\n');
});
