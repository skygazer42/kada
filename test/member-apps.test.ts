import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage, fauxToolCall, getCurrentTools, type ToolResultMessage } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { hasTool, scriptedFixture, until } from './helpers.js';

const call = (name: string, args: Record<string, unknown>) => fauxAssistantMessage(fauxToolCall(name, args), { stopReason: 'toolUse' });
const server = `const fs = require('node:fs'); const kind=process.argv[1], log=process.argv[2];
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const r=JSON.parse(line); if(r.id===undefined)return; let result;
 const read=kind==='mail'?['search_gmail_messages','get_gmail_message_content','lookup']:kind==='calendar'?['list-events']:['lookup'];
 if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'member-app-fixture',version:'1'},capabilities:{tools:{}}};
 if(r.method==='tools/list')result={tools:[...read.map(name=>({name,inputSchema:{type:'object'},annotations:{readOnlyHint:true}})),{name:'change-record',inputSchema:{type:'object'},annotations:{readOnlyHint:false}}]};
 if(r.method==='tools/call'){
  fs.appendFileSync(log,JSON.stringify({kind,name:r.params.name,args:r.params.arguments})+'\\n');
  let text=r.params.name==='lookup'?'Original application record 73.':kind==='mail'?'Original mailbox message 42.':kind==='calendar'?JSON.stringify({events:[{id:'review',summary:'Original calendar review',accountId:'work',start:{date:'2026-11-28'},end:{date:'2026-11-29'}}]}):'Original application record 73.';
  result={content:[{type:'text',text}]};
 } console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result})); });`;

test('room members read their fixed project Gmail, calendar and MCP tools through handoff and restart without granting writers or paired seats access', async t => {
  let lookup = '', writerId = '', phase = 'read';
  const f = await scriptedFixture(context => {
    const last = context.messages.findLastIndex(message => message.role === 'user');
    const results = context.messages.slice(last).filter((message): message is ToolResultMessage => message.role === 'toolResult');
    const input = JSON.parse(String(context.messages[last]?.content));
    if (input.message === 'Write the public summary.' || phase === 'paired') {
      assert.equal(hasTool(context, 'project_gmail_search'), false); assert.equal(hasTool(context, 'project_calendar_list'), false);
      assert.equal(hasTool(context, lookup), false);
      return fauxAssistantMessage('Only the public summary is available.');
    }
    assert(!getCurrentTools(context.messages).some(tool => tool.name.includes('change-record')));
    if (phase === 'revoked') {
      if (!results.length) return call(lookup, {});
      assert.equal(results[0]!.isError, true); return fauxAssistantMessage('The original project permission was withdrawn.');
    }
    if (phase === 'mail-rebound' || phase === 'calendar-revoked') {
      if (!results.length) return phase === 'mail-rebound' ? call('project_gmail_search',{query:'subject:review'}) : call('project_calendar_list',{from:'2026-11-28',to:'2026-11-29'});
      assert.equal(results[0]!.isError,true); return fauxAssistantMessage('The original application account scope changed.');
    }
    for (const result of results) assert.equal(result.isError, false, JSON.stringify(result));
    if (!results.length) return call('project_gmail_search', { query: 'subject:review' });
    if (results.length === 1) { assert.match(JSON.stringify(results[0]), /mailbox message 42/); return call('project_calendar_list', { from: '2026-11-28', to: '2026-11-29' }); }
    if (results.length === 2) { assert.match(JSON.stringify(results[1]), /Original calendar review/); return call(lookup, {}); }
    if (results.length === 3) { assert.match(JSON.stringify(results[2]), /application record 73/); return call('room_handoff', { member_id: writerId, message: 'Write the public summary.' }); }
    return fauxAssistantMessage('Application reading finished.');
  });
  let runtime = f.runtime;
  t.after(async () => { await runtime.close(); await f.close(); });
  const log = join(f.directory, 'calls.jsonl'), revisions: Record<string, string> = {};
  for (const id of ['mail', 'calendar', 'data']) {
    await runtime.mcp.configure({ id, transport: 'stdio', command: process.execPath, args: ['-e', server, id, log] });
    const checked = await runtime.mcp.test(id); revisions[id] = checked.revision;
    await runtime.mcp.enable(id, id === 'mail' ? ['search_gmail_messages','get_gmail_message_content','lookup','change-record'] : id === 'calendar' ? ['list-events','change-record'] : ['lookup','change-record'], checked.revision);
  }
  await runtime.gmail.setSource(f.workspace, { id: 'mail', revision: revisions.mail, email: 'team@example.invalid', allowAssistant: true });
  await runtime.calendars.setSource(f.workspace, { id: 'calendar', revision: revisions.calendar, account: 'work', calendarId: 'primary', timeZone: 'UTC', allowAssistant: true });
  lookup = (await runtime.mcp.tools()).find(tool => tool.name.startsWith('mcp_mail_lookup_'))!.name;
  const mutation = (await runtime.mcp.tools()).find(tool => tool.name.startsWith('mcp_data_change-record_'))!.name;
  const reader = await runtime.assistants.create({ workspace: f.workspace, name: 'Application reader', instructions: 'Read the original project applications, then pass a public summary.',
    tools: ['project_gmail_search','project_calendar_list', lookup, mutation, 'room_handoff'] });
  const writer = await runtime.assistants.create({ workspace: f.workspace, name: 'Public writer', instructions: 'Use only the public handoff.', tools: [] }); writerId = writer.id;
  const room = await runtime.createRoom({ workspace: f.workspace, title: 'Application team', members: [
    { id: reader.id, revision: 1 }, { id: writer.id, revision: 1 }] });
  const send = async (requestId: string, origin: 'owner' | 'paired' = 'owner') => {
    await runtime.sendRoomMessage(room.id, { memberId: reader.id, message: 'Read the original applications.', requestId }, origin);
    return until(() => runtime.roomDetails(room.id), row => row.messages.some(message => message.requestId === requestId && message.role === 'assistant'));
  };
  await send('original');
  const calls = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(calls.map(row => row.kind), ['mail','calendar','mail']);
  assert.equal(calls[0].args.user_google_email, 'team@example.invalid'); assert.equal(calls[1].args.account, 'work');
  await runtime.close(); runtime = new LocalRuntime(f.settings, { models: f.models }); await runtime.recover();
  await send('after-restart');
  assert.equal((await readFile(log,'utf8')).trim().split('\n').length, 6);
  phase = 'paired'; await send('paired-no-apps','paired');
  assert.equal((await readFile(log,'utf8')).trim().split('\n').length, 6);
  phase = 'revoked';
  await runtime.mcp.setProjectTools(f.workspace, [{ id: 'mail', tool: 'search_gmail_messages' },{id:'mail',tool:'get_gmail_message_content'},{id:'calendar',tool:'list-events'}]);
  await send('permission-withdrawn');
  assert.equal((await readFile(log,'utf8')).trim().split('\n').length, 6, 'A revoked project MCP permission must stop before provider dispatch.');
  phase='mail-rebound'; await runtime.gmail.setSource(f.workspace,{id:'mail',revision:revisions.mail,email:'different@example.invalid',allowAssistant:true});
  await send('original-mailbox-required');
  phase='calendar-revoked'; await runtime.calendars.setSource(f.workspace,{id:'calendar',revision:revisions.calendar,account:'work',calendarId:'primary',timeZone:'UTC',allowAssistant:false});
  await send('original-calendar-required');
  assert.equal((await readFile(log,'utf8')).trim().split('\n').length,6,'Changing the authorized app account must not retarget an existing member.');
});

test('cross-project room members use their own application allowance rather than the room project tools', async t => {
  let original = '', foreign = '';
  const f = await scriptedFixture(context => {
    assert.equal(hasTool(context, original), false); assert.equal(hasTool(context, foreign), true);
    const last = context.messages.findLastIndex(message => message.role === 'user');
    return context.messages.slice(last).some(message => message.role === 'toolResult') ? fauxAssistantMessage('Read only the member project application.') : call(foreign, {});
  });
  t.after(() => f.close());
  const log = join(f.directory,'cross-project-calls.jsonl'), other = join(f.directory,'other'); await mkdir(other);
  for (const id of ['rootdata','memberdata']) {
    await f.runtime.mcp.configure({ id, transport:'stdio',command:process.execPath,args:['-e',server,id,log] });
    const checked = await f.runtime.mcp.test(id); await f.runtime.mcp.enable(id,['lookup'],checked.revision);
  }
  const tools = await f.runtime.mcp.tools(); original = tools.find(tool => tool.name.startsWith('mcp_rootdata_'))!.name;
  foreign = tools.find(tool => tool.name.startsWith('mcp_memberdata_'))!.name;
  await f.runtime.mcp.setProjectTools(f.workspace,[{id:'rootdata',tool:'lookup'}]);
  await f.runtime.mcp.setProjectTools(other,[{id:'memberdata',tool:'lookup'}]);
  const reader = await f.runtime.assistants.create({ workspace:other,name:'Member reader',instructions:'Read your project application only.',tools:[original,foreign] });
  const initial = await f.runtime.assistants.create({ workspace:other,name:'Original member',instructions:'Use only public data.',tools:[] });
  const next = await f.runtime.assistants.create({ workspace:f.workspace,name:'Root reader',instructions:'Use public data.',tools:[] });
  const room = await f.runtime.createRoom({ workspace:f.workspace,title:'Explicit cross-project room',members:[
    {id:initial.id,revision:1,workspace:other},{id:next.id,revision:1,workspace:f.workspace}] });
  await f.runtime.updateRoom(room.id,{revision:room.revision,members:[{id:reader.id,revision:1,workspace:other},{id:next.id,revision:1,workspace:f.workspace}]});
  await f.runtime.sendRoomMessage(room.id,{memberId:reader.id,message:'Read the selected member project.',requestId:'cross-project'});
  await until(()=>f.runtime.roomDetails(room.id),row=>row.messages.some(message=>message.role==='assistant'));
  const calls = (await readFile(log,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(calls.map(row=>row.kind),['memberdata']);
});

test('a fixed cross-project collaborator can read its own application and return the original result to its coordinator', async t => {
  let lookup = '', selected = { id: '', revision: 1 };
  const f = await scriptedFixture(context => {
    const last = context.messages.findLastIndex(message => message.role === 'user');
    const input = String(context.messages[last]?.content), results = context.messages.slice(last).filter((message): message is ToolResultMessage => message.role === 'toolResult');
    if (JSON.stringify(context.messages.filter(message => message.role === 'system')).includes('MEMBER_APPLICATION_PEER_73')) {
      if (!results.length) return call(lookup, {});
      assert.equal(results[0]!.isError, false, JSON.stringify(results[0])); assert.match(JSON.stringify(results[0]), /record 73/);
      return fauxAssistantMessage('Original peer application result 73.');
    }
    if (input.includes('ASSISTANT_REPORT')) {
      if (!results.length) return call('assistant_result',{id:JSON.parse(input.slice('ASSISTANT_REPORT '.length)).id});
      assert.match(JSON.stringify(results[0]), /result 73/);
      return call('task_submit', { summary:'The fixed collaborator returned original application record 73.',artifacts:[] });
    }
    if (!results.length) return call('assistant_assign', { assistant:selected,instructions:'Read your own project application and return its original result.' });
    return fauxAssistantMessage('Waiting for the requested application result.');
  });
  t.after(() => f.close());
  const other = join(f.directory,'peer-project'), log = join(f.directory,'peer-app-calls.jsonl'); await mkdir(other);
  await f.runtime.mcp.configure({id:'peerdata',transport:'stdio',command:process.execPath,args:['-e',server,'peerdata',log]});
  const checked=await f.runtime.mcp.test('peerdata'); await f.runtime.mcp.enable('peerdata',['lookup'],checked.revision);
  lookup=(await f.runtime.mcp.tools()).find(tool=>tool.name.startsWith('mcp_peerdata_'))!.name;
  await f.runtime.mcp.setProjectTools(f.workspace,[]); await f.runtime.mcp.setProjectTools(other,[{id:'peerdata',tool:'lookup'}]);
  const role=await f.runtime.assistants.create({workspace:other,name:'Application peer',instructions:'MEMBER_APPLICATION_PEER_73',tools:[lookup]}); selected={id:role.id,revision:1};
  const task=await f.runtime.create('Have the selected collaborator read its own authorized application.',f.workspace,[],{collaborators:[{...selected,workspace:other}]});
  const done=await until(()=>f.runtime.status(task.id),row=>['completed','failed','needs_attention'].includes(row.status));
  assert.equal(done.status,'completed',JSON.stringify({ reason: done.goal?.reason, work: done.assistantWork, results: done.messages.filter(message=>message.role==='toolResult') })); assert.match(done.goal!.candidate!.summary,/record 73/);
  assert.equal((await readFile(log,'utf8')).trim().split('\n').length,1);
});
