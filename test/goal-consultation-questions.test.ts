import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:net';
import {access,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fauxAssistantMessage,fauxToolCall,type ToolResultMessage,type TranscriptContext} from '@earendil-works/pi-ai';
import {LocalRuntime} from '../src/runtime.js';
import {ChatSession} from '../src/chat.js';
import {createClient} from '../src/client.js';
import {serve} from '../src/server.js';
import {hasTool,scriptedFixture,until} from './helpers.js';

const call=(name:string,args:Record<string,unknown>)=>fauxAssistantMessage(fauxToolCall(name,args),{stopReason:'toolUse'});
const value=(row:ToolResultMessage)=>JSON.parse(row.content.filter(part=>part.type==='text').map(part=>part.text).join(''));
const results=(context:TranscriptContext)=>context.messages.slice(context.messages.findLastIndex(row=>row.role==='user')).filter((row):row is ToolResultMessage=>row.role==='toolResult');
const budget={maxEstimatedCostUsd:1,maxDurationMs:120000,maxTotalTokens:500000};
const prepare=()=>call('task_prepare',{outcome:'Consult the selected colleague and deliver its original advice.',deliverables:['goal-advice.txt'],inputs:[],scope:['Original advisory question and fixed sources'],assumptions:[],questions:[],criteria:[{text:'Actual original advice or explicit original refusal is in the final file.',method:'inspect'}]});
const submit=()=>call('task_submit',{summary:'Original advisory outcome delivered.',artifacts:['goal-advice.txt'],criteria:[{id:1,status:'passed',evidence:'The actual file preserves the original advice and permission outcome.'}]});

test('confirmed Goal receives two consultation questions through its original source and terminal, then delivers actual readonly evidence',async t=>{
  let selected={id:'',revision:1},other='',source='',turns=0,coordinatorAnswers=0;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(row=>row.role==='user')?.content),system=JSON.stringify(context.messages.filter(row=>row.role==='system'));
    if(system.includes('GOAL_QUESTION_ADVISOR')){
      turns++;for(const name of ['write','bash','assistant_assign','assistant_answer','assistant_guide','ask_user','request_credential','computer_begin'])assert(!hasTool(context,name));
      if(text.startsWith('ASSISTANT_ANSWER ')){
        const answer=JSON.parse(text.slice('ASSISTANT_ANSWER '.length));
        if(answer.text==='Use record 73 from the original brief.'){
          if(!rows.length)return call('assistant_ask',{question:'Which column should the advice use?',options:['gross','net']});
        }else{
          assert.equal(answer.text,'Use column gross.');
          const steps=[['read',{path:'target.txt'}],['write',{path:'forbidden.txt',content:'changed'}],['bash',{command:'echo forbidden'}],['read',{path:join(source,'source-private.txt')}]] as const;
          for(const [index,row]of rows.entries())assert.equal(row.isError,index>0,JSON.stringify(row));
          if(rows.length<steps.length){const [name,args]=steps[rows.length]!;return call(name,{...args});}
          assert.match(JSON.stringify(rows[0]),/TARGET_QUESTION_73/);assert(!JSON.stringify(rows.at(-1)).includes('SOURCE_PRIVATE_41'));return fauxAssistantMessage('ADVICE TARGET_QUESTION_73 gross');
        }
      }else if(!rows.length)return call('assistant_ask',{question:'Which record from the original task?',options:['73','81']});
      return fauxAssistantMessage('QUESTION_SCOPE_UNAVAILABLE');
    }
    if(hasTool(context,'task_prepare'))return prepare();
    if(text.startsWith('ASSISTANT_QUESTION ')){
      const question=JSON.parse(text.slice('ASSISTANT_QUESTION '.length));
      if(question.text.startsWith('Which record')){
        if(!rows.length){coordinatorAnswers++;return call('assistant_answer',{id:question.id,questionId:question.questionId,text:'Use record 73 from the original brief.'});}
        assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));
      }
      return fauxAssistantMessage('Waiting for original consultation information.');
    }
    if(text.startsWith('ASSISTANT_REPORT ')){
      const report=JSON.parse(text.slice('ASSISTANT_REPORT '.length));if(!rows.length)return call('assistant_result',{id:report.id});
      assert.equal(value(rows[0]!).consult,true);assert.match(value(rows[0]!).answer,/ADVICE TARGET_QUESTION_73 gross/);
      if(rows.length===1)return call('write',{path:'goal-advice.txt',content:value(rows[0]!).answer});return submit();
    }
    if(!rows.length)return call('assistant_assign',{assistant:selected,instructions:'Advise only, clarifying material original information before reading target.txt.',consult:true});
    assert.equal(rows[0]!.isError,false,JSON.stringify(rows[0]));return fauxAssistantMessage('Waiting for the original advisor.');
  },{maxDurationMs:120000});source=f.workspace;other=join(f.directory,'other-goal-project');await mkdir(other);await writeFile(join(other,'target.txt'),'TARGET_QUESTION_73');await writeFile(join(source,'source-private.txt'),'SOURCE_PRIVATE_41');await f.runtime.close();
  const listener=createServer();await new Promise<void>(resolve=>listener.listen(0,'127.0.0.1',resolve));const port=(listener.address()as{port:number}).port;await new Promise<void>(resolve=>listener.close(()=>resolve()));
  const settings={...f.settings,port,maxTotalTokens:budget.maxTotalTokens},server=await serve(settings,{models:f.models});t.after(async()=>{await server.close();await f.close();});const client=createClient(settings);
  const role=await server.runtime.assistants.create({workspace:other,name:'Goal question advisor',instructions:'GOAL_QUESTION_ADVISOR',tools:['read','write','bash','assistant_ask','assistant_assign']});selected={id:role.id,revision:1};
  const task=await client.request<Awaited<ReturnType<LocalRuntime['create']>>>('/v1/tasks','POST',{objective:'Consult the original advisor. Use record 73; ask me which column.',workspace:source,collaborators:[{...selected,workspace:other}]});
  const prepared=await until(()=>server.runtime.status(task.id),row=>row.status==='awaiting_confirmation');assert.equal(turns,0);await client.request(`/v1/tasks/${task.id}/confirm`,'POST',{revision:prepared.goal!.brief!.revision,digest:prepared.briefDigest});
  const waiting=await until(()=>server.runtime.status(task.id),row=>row.assistantWork.some(work=>work.questions.length===2)||['completed','failed','needs_attention'].includes(row.status));assert.equal(waiting.status,'waiting_assistant');const work=waiting.assistantWork[0]!,question=work.questions.find(row=>!row.answer)!;assert(question);assert.equal(work.questions.filter(row=>row.answer).length,1);assert.equal(coordinatorAnswers,1);assert.equal(work.result,null);
  const events:string[]=[],terminal=new ChatSession(client,event=>events.push(event.text),source);await terminal.attach(task.id);assert(events.some(text=>text.includes('Which column')));const deadline=waiting.deadlineAt;await terminal.handle(`/reply-assistant ${work.id} ${question.id} Use column gross.`);
  const done=await until(()=>server.runtime.status(task.id),row=>['completed','failed','needs_attention'].includes(row.status));assert.equal(done.status,'completed',done.goal?.reason);assert.equal(done.assistantWork.length,1);assert.equal(done.assistantWork[0]!.questions.filter(row=>row.answer).length,2);assert.deepEqual(done.goal!.brief!.budget,budget);assert.equal(done.deadlineAt,deadline);assert.equal(await readFile(join(source,'goal-advice.txt'),'utf8'),'ADVICE TARGET_QUESTION_73 gross');await assert.rejects(access(join(other,'forbidden.txt')),{code:'ENOENT'});assert.equal(done.approvals.length,0);
  const count=turns;await terminal.handle(`/reply-assistant ${work.id} ${question.id} Use column gross.`);assert.equal(turns,count);
});

test('explicit Goal application consultation keeps the original saved query and question after reopen and duplicate owner information',async t=>{
  let selected={id:'',revision:1},lookup='',reads=0;
  const f=await scriptedFixture(context=>{
    const rows=results(context),text=String(context.messages.findLast(row=>row.role==='user')?.content),system=JSON.stringify(context.messages.filter(row=>row.role==='system'));
    if(system.includes('GOAL_APP_QUESTION_ADVISOR')){
      assert(!system.includes('LATER_QUESTION_ROLE'));assert(!hasTool(context,'write'));assert(!hasTool(context,'assistant_assign'));
      if(text.startsWith('ASSISTANT_ANSWER ')){
        assert.match(text,/Use original 54/);assert.match(JSON.stringify(context.messages),/APP_QUESTION_54/);
        if(!rows.length)return call(lookup,{});assert.equal(rows[0]!.isError,true);return fauxAssistantMessage('APP_ADVICE APP_QUESTION_54; revoked follow-up refused.');
      }
      if(!rows.length){reads++;return call(lookup,{});}assert.match(JSON.stringify(rows[0]),/APP_QUESTION_54/);
      if(rows.length===1)return call('assistant_ask',{question:'Which original application record matters?',options:['54','73']});return fauxAssistantMessage('QUESTION_SCOPE_UNAVAILABLE');
    }
    if(hasTool(context,'task_prepare'))return prepare();
    if(text.startsWith('ASSISTANT_QUESTION '))return fauxAssistantMessage('Waiting for original application information.');
    if(text.startsWith('ASSISTANT_REPORT ')){
      if(!rows.length)return call('assistant_result',{id:JSON.parse(text.slice('ASSISTANT_REPORT '.length)).id});const advice=value(rows[0]!);assert.equal(advice.applications,true);assert.match(advice.answer,/APP_ADVICE.*APP_QUESTION_54/);
      if(rows.length===1)return call('write',{path:'goal-advice.txt',content:advice.answer});return submit();
    }
    if(!rows.length)return call('assistant_assign',{assistant:selected,instructions:'Read the original app and clarify the relevant record.',consult:true,applications:true});return fauxAssistantMessage('Waiting for original advice.');
  },{maxDurationMs:120000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});const log=join(f.directory,'original-app-reads.txt');
  const script="const fs=require('node:fs');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(r.id===undefined)return;let result;if(r.method==='initialize')result={protocolVersion:r.params.protocolVersion,serverInfo:{name:'questionapp',version:'1'},capabilities:{tools:{}}};if(r.method==='tools/list')result={tools:[{name:'lookup',description:'Read original record',inputSchema:{type:'object'},annotations:{readOnlyHint:true}}]};if(r.method==='tools/call'){fs.appendFileSync(process.argv[1],'lookup\\n');result={content:[{type:'text',text:'APP_QUESTION_54'}]};}console.log(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));});";
  await runtime.mcp.configure({id:'questionapp',transport:'stdio',command:process.execPath,args:['-e',script,log]});const checked=await runtime.mcp.test('questionapp');await runtime.mcp.enable('questionapp',['lookup'],checked.revision);await runtime.mcp.setProjectTools(f.workspace,[{id:'questionapp',tool:'lookup'}]);lookup=(await runtime.mcp.tools())[0]!.name;
  const role=await runtime.assistants.create({workspace:f.workspace,name:'App question advisor',instructions:'GOAL_APP_QUESTION_ADVISOR',tools:['read','assistant_ask',lookup,'write']});selected={id:role.id,revision:1};const task=await runtime.create('Consult the original application advisor and deliver evidence.',f.workspace,[],{prepare:true,budget,collaborators:[selected]});const prepared=await until(()=>runtime.status(task.id),row=>row.status==='awaiting_confirmation');await runtime.confirm(task.id,prepared.goal!.brief!.revision,prepared.briefDigest!);
  const waiting=await until(()=>runtime.status(task.id),row=>row.assistantWork.some(work=>work.questions.length===1)||['completed','failed','needs_attention'].includes(row.status));assert.equal(waiting.status,'waiting_assistant');const work=waiting.assistantWork[0]!,question=work.questions[0]!;assert(question);assert.equal(await readFile(log,'utf8'),'lookup\n');
  await runtime.assistants.update(role.id,{revision:1,instructions:'LATER_QUESTION_ROLE',tools:['write']});await runtime.mcp.setApproval('questionapp',['lookup'],checked.revision);await runtime.close();runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();const restored=await runtime.status(task.id);assert.equal(restored.assistantWork[0]!.questions[0]!.id,question.id);assert.equal(restored.deadlineAt,waiting.deadlineAt);
  const request={id:work.id,questionId:question.id,requestId:'original-app-answer',text:'Use original 54.'};const receipt=await runtime.inputAssistantWork(task.id,request,'answer');assert.deepEqual(await runtime.inputAssistantWork(task.id,request,'answer'),receipt);const done=await until(()=>runtime.status(task.id),row=>['completed','failed','needs_attention'].includes(row.status));assert.equal(done.status,'completed',done.goal?.reason);assert.equal(reads,1);assert.equal(await readFile(log,'utf8'),'lookup\n');assert.equal(done.assistantWork.length,1);assert.deepEqual(done.goal!.brief!.budget,budget);assert.equal(done.deadlineAt,waiting.deadlineAt);assert.equal(done.approvals.length,0);assert.match(await readFile(join(f.workspace,'goal-advice.txt'),'utf8'),/revoked follow-up refused/);
});

test('historical Goal retains its original file consultation scope instead of acquiring information-question tools',async t=>{
  let selected={id:'',revision:1};
  const f=await scriptedFixture(context=>{const rows=results(context),text=String(context.messages.findLast(row=>row.role==='user')?.content),system=JSON.stringify(context.messages.filter(row=>row.role==='system'));
    if(system.includes('HISTORICAL_QUESTION_ADVISOR')){assert(!hasTool(context,'assistant_ask'));if(!rows.length)return call('assistant_ask',{question:'Must stay unavailable?',options:['Yes','No']});assert.equal(rows[0]!.isError,true);return fauxAssistantMessage('HISTORICAL_SCOPE_PRESERVED');}
    if(hasTool(context,'task_prepare'))return prepare();if(text.startsWith('ASSISTANT_REPORT ')){if(!rows.length)return call('assistant_result',{id:JSON.parse(text.slice('ASSISTANT_REPORT '.length)).id});if(rows.length===1)return call('write',{path:'goal-advice.txt',content:value(rows[0]!).answer});return submit();}
    if(!rows.length)return call('assistant_assign',{assistant:selected,instructions:'Answer only within the old advisory scope.',consult:true});return fauxAssistantMessage('Waiting for the original advice.');
  },{maxDurationMs:120000});let runtime=f.runtime;t.after(async()=>{await runtime.close();await f.close();});const role=await runtime.assistants.create({workspace:f.workspace,name:'Historical advisor',instructions:'HISTORICAL_QUESTION_ADVISOR',tools:['read','assistant_ask']});selected={id:role.id,revision:1};const task=await runtime.create('Preserve original consultation permissions.',f.workspace,[],{prepare:true,budget,collaborators:[selected]});const prepared=await until(()=>runtime.status(task.id),row=>row.status==='awaiting_confirmation');const meta=await runtime.metadata(task.id);await runtime.close();delete(meta as Record<string,unknown>).assistantConsultationQuestions;await writeFile(join(f.directory,'tasks',task.id,'task.json'),JSON.stringify(meta));runtime=new LocalRuntime(f.settings,{models:f.models});await runtime.recover();await runtime.confirm(task.id,prepared.goal!.brief!.revision,prepared.briefDigest!);const done=await until(()=>runtime.status(task.id),row=>['completed','failed','needs_attention'].includes(row.status));assert.equal(done.status,'completed');assert.equal(done.assistantWork[0]!.questions.length,0);assert.equal(await readFile(join(f.workspace,'goal-advice.txt'),'utf8'),'HISTORICAL_SCOPE_PRESERVED');
});
