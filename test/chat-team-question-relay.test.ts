import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext } from '@earendil-works/pi-ai';
import { LocalRuntime } from '../src/runtime.js';
import { hasTool,scriptedFixture,until } from './helpers.js';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import { saveTeamWorkflow } from '../src/team-workflows.js';
import { ChatSession,type ChatEvent } from '../src/chat.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const resultsOf=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(message=>message.role==='user')).filter((message):message is ToolResultMessage=>message.role==='toolResult');
const value=(message:ToolResultMessage)=>JSON.parse(message.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const budget={maxEstimatedCostUsd:1,maxDurationMs:60000,maxTotalTokens:20000};

test('dispatch input cannot read or answer its later member question before a new owner reply',async t=>{
  let team='',lead='',turn='',questionId='',phase='dispatch';
  const f=await scriptedFixture(async context=>{
    const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(text.startsWith('{'))return JSON.parse(text).type==='room_answer'?fauxAssistantMessage('Owner answer received.'):call('room_ask',{question:'Which record?',options:['42','73']});
    if(!results.length)return phase==='dispatch'?call('team_send',{team_id:team,revision:1,member_id:lead,message:'Process the owner selected record.',budget}):call('team_questions',{team_id:team,request_id:turn});
    if(phase==='dispatch'){
      if(results.length===1){turn=value(results[0]!).requestId;questionId=(await until(()=>f.runtime.roomQuestions(team),rows=>rows.length===1))[0]!.id;return call('team_questions',{team_id:team,request_id:turn});}
      assert.equal(results.at(-1)!.isError,true,'The original dispatch input predates the question.');
      assert.match(JSON.stringify(results.at(-1)),/new owner reply/);
      return results.length===2?call('team_answer',{team_id:team,request_id:turn,question_id:questionId,text:'42'}):fauxAssistantMessage('Wait for a new owner reply.');
    }
    assert.equal(results.at(-1)!.isError,false,JSON.stringify(results.at(-1)));
    return results.length===1?call('team_answer',{team_id:team,request_id:turn,question_id:questionId,text:'42'}):fauxAssistantMessage('Owner information sent.');
  });t.after(()=>f.close());
  const a=await f.runtime.assistants.create({workspace:f.workspace,name:'Member',instructions:'Ask the owner.',tools:[]}),b=await f.runtime.assistants.create({workspace:f.workspace,name:'Other',instructions:'Read.',tools:[]});lead=a.id;
  team=(await f.runtime.createRoom({workspace:f.workspace,title:'New owner reply boundary',members:[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}))})).id;
  f.runtime['queueRoomReports']=async()=>{};
  const source=await f.runtime.create('Ask the original team to process my chosen record.',f.workspace,[],{chat:true});
  await until(()=>f.runtime.status(source.id),row=>row.status==='answered');assert.equal((await f.runtime.roomQuestions(team)).length,1);
  const original=f.runtime['chatTeamQuestions'].bind(f.runtime);
  f.runtime['chatTeamQuestions']=async(...args)=>{const result=await original(...args);if(args[4])assert.deepEqual(await original(...args),result,'The same original answer receipt must still replay.');return result;};
  phase='owner';await f.runtime.followUp(source.id,'Use record 42 to answer the original question.','new-owner');
  await until(()=>f.runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:new-owner');await until(()=>f.runtime.roomDetails(team),row=>row.active===null);
  assert.equal((await f.runtime.roomDetails(team)).messages.filter(message=>message.role==='decision').length,1);
});

test('original chat receives its saved team question once, refuses automatic answering and resumes the original file work from a new owner reply',async t=>{
  let team='',lead='',writer='',turn='',questionId='',phase='send',questions=0,reports=0,readCount=0;
  const f=await scriptedFixture(context=>{const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(text.startsWith('{')){const input=JSON.parse(text);assert(!hasTool(context,'team_answer'));for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
      if(input.type==='room_answer'){assert.equal(input.answer.text,'Record 42');if(input.workflow){assert.equal(input.workflow.input.record,'workflow42');return fauxAssistantMessage('Original selected value 42.');}return results.length?fauxAssistantMessage('Original selected value handed off.'):call('room_handoff',{member_id:writer,message:'Write original selected value 42.'});}
      if(input.from)return results.length?fauxAssistantMessage('Original team result 42 saved.'):call('write',{path:'relayed-question-result.txt',content:'Original selected value 42.'});
      return results.length?fauxAssistantMessage('Wait for the original owner.'):call('room_ask',{question:'Which original record?',options:['Record 42','Record 73'],detail:'Need the record before continuing the same original work.'});
    }
    if(text.includes('TEAM_ROOM_QUESTION')){const notice=JSON.parse(text.split('TEAM_ROOM_QUESTION ')[1]!);questionId=notice.question.id;turn=notice.turnId;if(!results.length)return call('team_answer',{team_id:team,request_id:turn,question_id:questionId,text:'Record 42'});assert.equal(results[0]!.isError,true);assert.match(JSON.stringify(results[0]),/only authorizes a text reply/);questions++;return fauxAssistantMessage('The original team asks which record: Record 42 or Record 73.');}
    if(text.includes('TEAM_ROOM_REPORT')){reports++;return fauxAssistantMessage('Original team result 42 is ready in its original file.');}
    for(const result of results)assert.equal(result.isError,false,JSON.stringify(result));
    if(phase==='send')return results.length?fauxAssistantMessage('Original team accepted.'):call('team_send',{team_id:team,revision:1,member_id:lead,message:'Process the selected original record.',budget});
    if(phase==='workflow')return results.length?fauxAssistantMessage('Original workflow accepted.'):call('team_workflow_run',{team_id:team,id:'relay-flow',revision:1,input:{record:'workflow42'},budget});
    if(!results.length)return call('team_questions',{team_id:team,request_id:turn});if(results.length===1){const q=value(results[0]!).questions[0];assert.equal(q.id,questionId);readCount++;return call('team_answer',{team_id:team,request_id:turn,question_id:q.id,text:'Record 42'});}return fauxAssistantMessage('Your information was sent to the original member.');
  });let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Lead',instructions:'Ask material missing information then hand off.',tools:['room_handoff']}),b=await runtime.assistants.create({workspace:f.workspace,name:'Writer',instructions:'Write the original result.',tools:['write']});lead=a.id;writer=b.id;const room=await runtime.createRoom({workspace:f.workspace,title:'Relay team',members:[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}))});team=room.id;
  runtime['queueRoomReports']=async()=>{};
  const source=await runtime.create('让原团队处理我选择的记录，每次最多 1 美元、60 秒。',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');await until(()=>runtime.roomQuestions(team),rows=>rows.length===1);assert.equal(questions,0);
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();const waiting=await until(()=>runtime.status(source.id),row=>row.status==='answered'&&questions===1);assert.equal(waiting.threadReports.filter(report=>report.kind==='room'&&report.question).length,1);assert.equal((await runtime.roomQuestions(team)).length,1);
  const events:ChatEvent[]=[],terminal=new ChatSession({healthy:async()=>true,request:async<T>(path:string)=>{assert.equal(path,'/v1/tasks/'+source.id);return await runtime.status(source.id) as unknown as T;}},event=>events.push(event),f.workspace);terminal.taskId=source.id;await terminal.poll();await terminal.poll();const rendered=events.filter(event=>event.text.startsWith('团队问题回传'));assert.equal(rendered.length,1);assert.match(rendered[0]!.text,/Which original record/);assert.match(rendered[0]!.text,/Record 42 \/ Record 73/);
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();assert.equal((await runtime.status(source.id)).threadReports.filter(report=>report.kind==='room'&&report.question).length,1);assert.equal(questions,1);
  phase='answer';await runtime.followUp(source.id,'使用 Record 42，答复刚才原团队的问题。','answer-original-question');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&reports===1);assert.equal(readCount,1);assert.equal(await readFile(join(f.workspace,'relayed-question-result.txt'),'utf8'),'Original selected value 42.');const final=await runtime.status(source.id);assert.equal(final.threadReports.filter(report=>report.kind==='room').length,2);assert.equal(final.threadReports.filter(report=>report.kind==='room'&&!report.question).length,1);assert.equal((await runtime.roomDetails(team)).messages.filter(message=>message.role==='user').length,1);
  await terminal.poll();assert.equal(events.filter(event=>event.text.startsWith('团队工作回传')).length,1);
  const members=[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}));await saveTeamWorkflow(runtime['active'].get(team)!.harness,{team_id:team,room_revision:1,id:'relay-flow',revision:0,title:'Original relay flow',context:true,steps:[{memberId:lead,title:'Select',instructions:'Ask original owner about {{input.record}}.'},{memberId:writer,title:'Deliver',instructions:'Write original selected value 42.'}]},1,members,'save-relay-flow',ctx);
  phase='workflow';await runtime.followUp(source.id,'运行保存的原团队流程，仍用原预算。','dispatch-workflow');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&questions===2);phase='answer';await runtime.followUp(source.id,'回答这个流程的问题，使用 Record 42。','answer-workflow-question');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&reports===2);assert.equal(readCount,2);assert.equal((await runtime.roomDetails(team)).messages.filter(message=>message.role==='user').length,2);const complete=await runtime.status(source.id);assert.equal(complete.threadReports.filter(report=>report.kind==='room'&&report.question).length,2);assert.equal(complete.threadReports.filter(report=>report.kind==='room'&&!report.question).length,2);
});

test('team question tools stay bound to the original source chat and historical schemas, and stale queued notices are not delivered',async t=>{
  let team='',lead='',tool='team_send',args:Record<string,unknown>={},seen:ToolResultMessage[]=[],notices=0;
  const f=await scriptedFixture(context=>{const results=resultsOf(context),text=String(context.messages.findLast(message=>message.role==='user')?.content);
    if(text.startsWith('{')){const input=JSON.parse(text);return input.type==='room_answer'?fauxAssistantMessage('Original owner detail received.'):results.length?fauxAssistantMessage('Wait.'):call('room_ask',{question:'Which original detail?',options:['Detail 42','Detail 73']});}
    if(text.includes('TEAM_ROOM_QUESTION')){notices++;return fauxAssistantMessage('Original question notice.');}if(text.includes('TEAM_ROOM_REPORT'))return fauxAssistantMessage('Original completed report.');
    if(!results.length)return call(tool,args);seen=results;return fauxAssistantMessage('Checked original question access.');
  });let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});
  const a=await runtime.assistants.create({workspace:f.workspace,name:'Member',instructions:'Ask needed detail.',tools:[]}),b=await runtime.assistants.create({workspace:f.workspace,name:'Other',instructions:'Read.',tools:[]});lead=a.id;const room=await runtime.createRoom({workspace:f.workspace,title:'Original source team',members:[a,b].map(({id,revision})=>({id,revision,workspace:f.workspace}))});team=room.id;
  const originalQueue=runtime['queueRoomReports'].bind(runtime);runtime['queueRoomReports']=async()=>{};args={team_id:team,revision:1,member_id:lead,message:'Original owner request.',budget};const source=await runtime.create('派活原团队。',f.workspace,[],{chat:true});await until(()=>runtime.status(source.id),row=>row.status==='answered');assert.equal(seen[0]!.isError,false,JSON.stringify(seen));const q=(await until(()=>runtime.roomQuestions(team),rows=>rows.length===1))[0]!;
  tool='team_questions';args={team_id:team,request_id:q.turnId};const other=await runtime.create('Inspect same-project team questions from another chat.',f.workspace,[],{chat:true});await until(()=>runtime.status(other.id),row=>row.status==='answered');assert.equal(seen[0]!.isError,true);tool='team_answer';args={team_id:team,request_id:q.turnId,question_id:q.id,text:'Detail 42'};await runtime.followUp(other.id,'Try the other source question answer.','cross-answer');await until(()=>runtime.status(other.id),row=>row.status==='answered'&&row.submission?.requestId==='user:cross-answer');assert.equal(seen[0]!.isError,true);assert.equal((await runtime.roomQuestions(team)).length,1);
  const deliver=runtime['deliverThreadReport'].bind(runtime);runtime['deliverThreadReport']=async report=>report.kind==='room'&&report.question?false:deliver(report);
  await originalQueue(runtime['active'].get(team)!);const queued=[...runtime['pendingThreadReports'].values()].find(report=>report.kind==='room'&&report.question?.id===q.id)!;assert(queued);
  await runtime.answerRoomQuestion(team,q.turnId,q.id,'local-owner-answer','Detail 42');await until(()=>runtime.roomDetails(team),view=>view.active===null);
  assert.equal(await runtime['changes'].run(()=>deliver(queued)),true,'An already queued question must be revalidated before source admission.');assert.equal(notices,0);assert.equal((await runtime.status(source.id)).threadReports.filter(report=>report.kind==='room'&&report.question).length,0);runtime['deliverThreadReport']=deliver;runtime['queueRoomReports']=originalQueue;
  await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.threadReports.some(report=>report.kind==='room'&&!report.question));assert.equal(notices,0);assert.equal((await runtime.status(source.id)).threadReports.filter(report=>report.kind==='room'&&report.question).length,0);
  const old=await runtime.metadata(source.id);delete old.chatTeamQuestions;await runtime.close();await writeFile(join(f.directory,'tasks',source.id,'task.json'),JSON.stringify(old));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();tool='team_questions';args={team_id:team,request_id:q.turnId};await runtime.followUp(source.id,'Inspect old schema.','legacy');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy');assert.equal(seen[0]!.isError,true);tool='team_answer';args={team_id:team,request_id:q.turnId,question_id:q.id,text:'Detail 42'};await runtime.followUp(source.id,'Inspect old answer schema.','legacy-answer');await until(()=>runtime.status(source.id),row=>row.status==='answered'&&row.submission?.requestId==='user:legacy-answer');assert.equal(seen[0]!.isError,true);
});
