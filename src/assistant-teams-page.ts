import { workflowEditorMarkup,workflowEditorScript,workflowEditorStyle } from './team-workflow-editor.js';
import { teamRoutinesMarkup,teamRoutinesScript } from './team-routines-page.js';
import { teamQuestionScript } from './team-question-page.js';
import { kadaWebTheme } from './web-theme.js';

export const assistantTeamsPage=String.raw`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>项目团队 · Kada</title>
<style>
${kadaWebTheme}
main { --window-width: 1100px; }
.kada-titlebar { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; justify-content: space-between; }
.kada-titlebar > div:first-child { flex: 1 1 240px; min-width: 0; }
.intro-copy { margin: 0 0 14px; }
h2 { font-size: 1.15rem; margin: 0 0 12px; }
h3 { font-size: 1rem; margin: 0 0 8px; }
input:not([type=checkbox]), select, textarea { width: 100%; display: block; margin: 6px 0 14px; }
textarea { min-height: 5rem; resize: vertical; }
label { font-weight: 650; }
fieldset { border: 0; padding: 0; margin: 0; min-inline-size: 0; }
.toolbar, .actions { display: flex; flex-wrap: wrap; gap: 8px; }
.actions { margin: 10px 0; }
.layout { display: grid; grid-template-columns: clamp(160px, 20vw, 220px) minmax(0, 1fr); gap: var(--content-gutter); }
.layout > div { min-width: 0; }
.team-list { align-self: start; padding: 8px; background: var(--sidebar); }
#teams { list-style: none; padding: 0; margin: 0; }
#teams button { display: block; width: 100%; text-align: left; border-color: transparent; background: transparent; overflow-wrap: anywhere; }
#teams button:hover:not(:disabled) { background: var(--hover); }
#teams button[aria-current=true] { background: var(--selected); font-weight: 650; }
#empty { margin: 6px; }
.muted { color: var(--muted); overflow-wrap: anywhere; font-size: 13px; }
.members { padding-left: 20px; overflow-wrap: anywhere; }
.choice { display: flex; gap: 9px; align-items: start; font-weight: 400; padding: 8px 0; border-bottom: 1px solid var(--line); }
.choice input { margin-top: 5px; }
.choice span { overflow-wrap: anywhere; }
.choice small { display: block; color: var(--muted); }
.row { display: flex; flex-wrap: wrap; gap: 12px; }
.row > label { flex: 1 1 160px; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; margin: 8px 0; }
article { border-top: 1px solid var(--line); padding: 14px 0; }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: var(--panel-radius); padding: 14px; margin: 12px 0; }
#status { min-height: 1.5em; overflow-wrap: anywhere; }
#status.error { color: var(--error); }
#history { margin-top: 20px; }
details { margin: 12px 0; }
summary, .badge { color: var(--link); }
@media (max-width: 680px) {
  .layout { grid-template-columns: minmax(0, 1fr); }
  #teams { display: flex; gap: 8px; overflow-x: auto; }
  #teams li { min-width: 130px; }
  #teams button { height: 100%; }
}
${workflowEditorStyle}
</style></head><body class="kada-desktop kada-controls"><main class="kada-window">
<header class="kada-titlebar">
<div><h1>项目团队</h1><p id="workspace"></p></div>
<div class="toolbar"><button id="refresh" type="button">刷新团队</button><button id="create" type="button" class="primary">新建团队</button></div>
</header>
<div class="kada-content">
<p class="muted intro-copy">成员沿各自项目、工具与预算工作。配置团队后，可点名派活或运行已保存流程。</p>
<div class="layout"><aside class="kada-panel team-list" aria-label="团队列表"><ul id="teams"></ul><p id="empty" class="muted" hidden>此项目还没有团队。</p></aside><div>
<section id="editor" class="kada-panel" hidden><h2 id="editor-title">新建团队</h2><form id="team-form"><fieldset id="team-fields"><label for="title">团队名称</label><input id="title" required maxlength="80"><p class="muted">选择 2–8 位成员。已选的原修订会保留；选择新修订才替换原配置。允许记忆工具的成员使用其固定的私有或共享范围，回答会进入团队对话。</p><div id="members"></div><div class="actions"><button id="save" class="primary" type="submit">保存团队</button><button id="cancel-edit" type="button">取消</button></div></fieldset></form></section>
${workflowEditorMarkup}
<section id="detail" class="kada-panel" hidden><h2 id="team-name"></h2><p id="team-state" class="muted"></p><ul id="current-members" class="members"></ul><button id="edit" type="button">修改团队</button>
<details id="workflow-panel"><summary>创建或编辑流程图</summary><label for="workflow-list">保存的流程</label><select id="workflow-list"></select><div class="actions"><button id="new-workflow" type="button">新建流程</button><button id="edit-workflow" type="button">编辑所选流程</button></div></details>
${teamRoutinesMarkup}
<div id="decisions"></div>
<details id="work-panel"><summary>派活或运行保存流程</summary><form id="work-form"><fieldset id="work-fields">
<label for="target">执行对象</label><select id="target"></select><p id="work-scope" class="muted"></p>
<label for="message">工作说明 / 流程输入</label><textarea id="message" required maxlength="8000"></textarea>
<div id="structured" hidden><label for="input-mode">流程输入格式</label><select id="input-mode"><option value="text">文本</option><option value="json">JSON 对象</option></select></div>
<div class="row"><label for="cost">本次费用上限（USD）<input id="cost" type="number" min="0.000001" step="any" required></label><label for="duration">本次时长上限（分钟）<input id="duration" type="number" min="0.01" step="any" required></label><label for="tokens">本次 token 上限（可选）<input id="tokens" type="number" min="1" step="1"></label></div>
<label id="scope-label" class="choice" hidden><input id="scope-confirm" type="checkbox"><span>允许本次工作使用上方列出的全部成员与项目范围</span></label>
<details><summary>附带项目文件</summary><label for="files">原项目相对路径（每行一个，最多 5 个）</label><textarea id="files"></textarea></details>
<div class="actions"><button id="run" class="primary" type="submit">开始本次工作</button><button id="new-work" type="button" hidden>新一轮工作</button></div></fieldset></form><p id="receipt" class="muted" role="status"></p></details>
<div id="history"><h3>原群组记录</h3><div id="messages"></div><button id="older" type="button" hidden>加载更早记录</button></div></section>
<p id="intro" class="muted">选择一个团队，或创建新团队。</p>
</div></div><p id="status" role="status" aria-live="polite"></p></div>
</main><script nonce="__TEAMS_NONCE__">
const el=id=>document.getElementById(id),key='kada-assistant-teams-session';
let token,state,current,editing,pending,workPending,selectedId='',busy=false,refreshing=false,viewVersion=0,decisionSignature='',historyRows=[],runRows=new Map(),cursor;
const labels={idle:'尚无工作',active:'可用',paused:'已暂停',cancelled:'已取消',budget_limited:'预算已到限',pending:'待处理',queued:'排队中',running:'执行中',waiting_user:'等待你处理',answered:'已答复',unanswered:'未完成',interrupted:'已中断',failed:'失败',approved:'已批准',rejected:'已拒绝',completed:'已完成',expired:'已过期',stale:'已失效',uncertain:'效果待核实',allowed:'已批准',denied:'已拒绝',dispatching:'执行中'};
function node(tag,text,cls){const item=document.createElement(tag);if(text!==undefined)item.textContent=text;if(cls)item.className=cls;return item;}
function report(text,error=false){el('status').textContent=text;el('status').classList.toggle('error',error);}
async function request(path,method='GET',body,download=false){const response=await fetch('/assistant-teams'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});if(response.status===401){sessionStorage.removeItem(key);token=undefined;}if(!response.ok){const result=await response.json();const error=new Error(result.error||'操作未完成。');error.status=response.status;throw error;}return download?response.blob():response.json();}
async function perform(work){if(busy)return;busy=true;const controls=Array.from(document.querySelectorAll('button,input,select,textarea,fieldset'));const disabled=controls.map(item=>item.disabled);controls.forEach(item=>item.disabled=true);report('');try{await work();}catch(error){report(error.message,true);}finally{controls.forEach((item,index)=>item.disabled=disabled[index]);busy=false;if(workflowEditing)syncWorkflowControls();else if(current&&!editing){renderScope();renderWorkflowCatalog();renderRoutines();}if(routineEditing){routineTimingChanged();routineTriggerTiming();syncRoutineWatchControls();}renderRoutinePending();}}
function roomPath(){return '/teams/'+encodeURIComponent(selectedId);}
function memberKey(member){return JSON.stringify([member.id,member.revision,member.workspace||state.workspace]);}
function renderList(){el('teams').replaceChildren();el('empty').hidden=state.teams.length>0;for(const team of state.teams){const li=node('li'),button=node('button',team.title);button.type='button';button.setAttribute('aria-current',String(team.id===selectedId));button.addEventListener('click',()=>void perform(async()=>{if(editing||workflowEditing||routineEditing)throw new Error('先保存或取消当前编辑。');await loadTeam(true,team.id);}));li.append(button);el('teams').append(li);}}
function renderPicker(picked=new Set((editing?.members||[]).map(memberKey))){const choices=editing.choices||new Map();for(const role of state.assistants)choices.set(memberKey(role),role);for(const member of editing?.members||[])choices.set(memberKey(member),{...member,workspace:member.workspace||state.workspace,retained:true});editing.choices=choices;el('members').replaceChildren();for(const [key,member] of choices){const label=node('label',undefined,'choice'),input=node('input');input.type='checkbox';input.value=key;input.checked=picked.has(key);const description=node('span',member.name+(member.retained?'（原成员）':''));description.append(node('small',member.workspace+' · 修订 '+member.revision+(member.memory?' · 允许'+(member.memory.scope==='isolated'?'私有':'共享')+'记忆：'+member.memory.tools.join(', '):'')));label.append(input,description);el('members').append(label);}}
function beginEdit(create=false){if(workflowEditing||routineEditing){report('先保存或取消当前编辑。',true);return;}editing={id:create?undefined:current.id,revision:create?undefined:current.revision,members:create?[]:current.members};pending=undefined;el('editor-title').textContent=create?'新建团队':'修改原团队';el('title').value=create?'':current.title;el('editor').hidden=false;el('detail').hidden=true;el('intro').hidden=true;renderPicker();el('title').focus();}
function renderTargets(reset=false){const previous=reset?'':el('target').value;el('target').replaceChildren();for(const member of current.members){const option=node('option','成员：'+member.name);option.value='member:'+member.id;el('target').append(option);}for(const flow of current.workflows){const option=node('option','流程：'+flow.title+' · 修订 '+flow.revision+(flow.roomRevision!==current.revision?'（团队版本已变更）':''));option.value='workflow:'+flow.id;option.disabled=flow.roomRevision!==current.revision;el('target').append(option);}if(previous){if(!Array.from(el('target').options).some(option=>option.value===previous)){const option=node('option','原执行对象已变更，请重新选择');option.value=previous;option.disabled=true;el('target').append(option);}el('target').value=previous;}renderScope();}
function renderScope(){const id=el('target').value.slice(9),flow=el('target').value.startsWith('workflow:')?current.workflows.find(item=>item.id===id):undefined;el('structured').hidden=!flow?.context;const foreign=current.members.some(member=>(member.workspace||current.workspace)!==state.workspace);el('scope-label').hidden=!foreign;el('scope-confirm').required=foreign;el('work-scope').textContent=current.members.map(member=>member.name+' · '+(member.workspace||current.workspace)+' · 修订 '+member.revision).join('\n');el('work-scope').style.whiteSpace='pre-wrap';el('run').disabled=current.control!=='active'||!workPending&&el('target').selectedOptions[0]?.disabled;}
function actionButton(parent,text,work){const button=node('button',text);button.type='button';button.addEventListener('click',()=>void perform(work));parent.append(button);}
function renderDecisions(){
  const signature=JSON.stringify([selectedId,current.questions,current.workflowApprovals,current.actionApprovals,current.browserRequests]);
  if(signature===decisionSignature)return;decisionSignature=signature;
  const previousNotes=new Map(Array.from(el('decisions').querySelectorAll('textarea[data-approval]')).map(field=>[field.dataset.approval,field]));
  const container=el('decisions');container.replaceChildren();
  renderRoomQuestions(container);
  for(const approval of current.workflowApprovals){
    const card=node('div',undefined,'card');
    card.append(node('h3','流程决策 · '+approval.title),node('pre',approval.prompt),node('p','有效至 '+new Date(approval.expiresAt).toLocaleString(),'muted'));
    const details=node('details');details.append(node('summary','原输入与前步结果'),node('pre',JSON.stringify({input:approval.input,previousResult:approval.previousResult},null,2)));
    card.append(details,node('p','摘要 '+approval.digest,'muted'));
    const noteKey=JSON.stringify([selectedId,approval.turnId,approval.id,approval.digest]);
    const label=node('label','备注（可选）'),notes=previousNotes.get(noteKey)||node('textarea');notes.dataset.approval=noteKey;notes.maxLength=1000;label.append(notes);card.append(label);
    const actions=node('div',undefined,'actions');
    for(const [title,decision] of [['批准','approve'],['拒绝','reject']])actionButton(actions,title,async()=>{
      await request(roomPath()+'/workflow-approvals/'+approval.turnId+'/'+approval.id,'POST',{decision,digest:approval.digest,...(notes.value?{notes:notes.value}:{})});
      await loadTeam();report('已记录本次流程决定；应用写入仍需单独审批。');
    });
    card.append(actions);container.append(card);
  }
  for(const approval of current.actionApprovals){
    if(!['pending','dispatching','uncertain'].includes(approval.status))continue;
    const card=node('div',undefined,'card');card.append(node('h3','动作审批 · '+approval.member.name),node('p',approval.connection+'/'+approval.tool+' · '+(labels[approval.status]||approval.status)),node('pre',JSON.stringify(approval.arguments,null,2)),node('p','摘要 '+approval.digest,'muted'));
    if(approval.result)card.append(node('pre',approval.result));
    if(approval.status==='pending'){
      const actions=node('div',undefined,'actions');
      for(const [title,decision] of [['批准本次动作','allow'],['拒绝本次动作','deny']])actionButton(actions,title,async()=>{
        await request(roomPath()+'/actions/'+approval.id,'POST',{decision,digest:approval.digest});await loadTeam();report('已提交原动作决定。');
      });
      card.append(actions);
    }
    container.append(card);
  }
  for(const question of current.browserRequests){
    const card=node('div',undefined,'card');card.append(node('h3','浏览器请求 · '+question.name),node('p',question.text),node('p','密码和验证码请在原浏览器中输入。','muted'));
    const actions=node('div',undefined,'actions');
    for(const [title,action] of [['接管原浏览器','takeover'],['回交并继续','continue'],['拒绝此步骤','decline']])actionButton(actions,title,async()=>{
      await request(roomPath()+'/browser-requests/'+question.turnId+'/'+question.questionId,'POST',{action});await loadTeam();
      report(action==='takeover'?'已请求接管，请在原浏览器完成操作后回交。':'已记录原浏览器答复。');
    });
    card.append(actions);container.append(card);
  }
}
function renderMessages(){el('messages').replaceChildren();for(const message of historyRows){const article=node('article');article.append(node('strong',message.name+' · '+({user:'工作请求',assistant:'成员答复',handoff:'交接',attachment:'文件',decision:'你的决定'}[message.role]||message.role)),node('pre',message.text));const run=runRows.get(message.requestId);if(message.role==='user'&&run?.workflow){const flow=run.workflow,details=node('details');details.append(node('summary','流程 '+flow.id+' · 修订 '+flow.revision+' · 当前步骤 '+(flow.step+1)+' / '+flow.total));for(const result of flow.results)details.append(node('p',result.title+' · 第 '+result.visit+' 次访问'),node('pre',result.summary),node('small','来源消息 '+result.messageEntryId),...(result.route?[node('pre',JSON.stringify(result.route,null,2))]:[]));article.append(details);}if(message.status)article.append(node('p',run?.stop&&!run.stop.confirmed?'正在停止':labels[run?.status||message.status]||run?.status||message.status,'badge'));if(message.role==='user'&&run?.summary)article.append(node('pre',run.summary));if(message.role==='user'&&run&&!run.stop&&['running','queued','waiting_user'].includes(run.status))actionButton(article,'停止这次工作',async()=>{const teamId=current.id,path='/teams/'+encodeURIComponent(teamId)+'/work/'+encodeURIComponent(run.requestId)+'/stop';await request(path,'POST',{version:run.controlVersion,requestId:'page-stop-'+run.controlVersion});if(selectedId===teamId)await loadTeam();report('已停止选定工作；其他工作继续，已发生的效果保留。');});for(const attachment of message.attachments||[])actionButton(article,'下载 '+attachment.name,async()=>{const blob=await request(roomPath()+'/attachments/'+message.id+'/'+attachment.id,'GET',undefined,true),url=URL.createObjectURL(blob),link=node('a');link.href=url;link.download=attachment.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);report('已将原群组文件交给浏览器下载。');});el('messages').append(article);}el('older').hidden=!cursor;}
function renderTeam(reset=false){el('detail').hidden=false;el('editor').hidden=true;el('intro').hidden=true;el('team-name').textContent=current.title;el('team-state').textContent=(labels[current.status]||current.status)+' · 团队修订 '+current.revision+' · '+(labels[current.control]||current.control);el('current-members').replaceChildren(...current.members.map(member=>node('li',member.name+' · 修订 '+member.revision+' · '+(member.workspace||current.workspace)+(member.memory?' · 允许'+(member.memory.scope==='isolated'?'私有':'共享')+'记忆：'+member.memory.tools.join(', '):''))));renderTargets(reset);renderWorkflowCatalog();renderRoutines();renderDecisions();renderMessages();renderList();}
async function loadTeam(reset=false,selected=selectedId){if(!selected)return;const version=++viewVersion,view=await request('/teams/'+encodeURIComponent(selected));view.routines=await request('/teams/'+encodeURIComponent(selected)+'/routines');if(version!==viewVersion)return;selectedId=selected;current=view;const merged=new Map((reset?[]:historyRows).map(message=>[message.id,message]));if(reset)runRows=new Map();for(const run of view.runs)runRows.set(run.requestId,run);for(const message of view.messages)merged.set(message.id,message);historyRows=Array.from(merged.values()).sort((a,b)=>a.id-b.id);cursor=reset?view.nextBefore:cursor;const index=state.teams.findIndex(team=>team.id===view.id);if(index>=0)state.teams[index]=view;else state.teams.push(view);if(reset){workPending=undefined;el('receipt').textContent='';el('message').value='';el('files').value='';el('scope-confirm').checked=false;el('work-panel').open=false;el('new-work').hidden=true;el('routine-history').hidden=true;}if(!editing&&!workflowEditing&&!routineEditing)renderTeam(reset);}
async function refresh(){const picked=editing?new Set(Array.from(el('members').querySelectorAll('input:checked')).map(input=>input.value)):undefined;state=await request('/state');el('workspace').textContent=state.workspace;renderList();if(editing)renderPicker(picked);else if(selectedId)await loadTeam();}
el('create').addEventListener('click',()=>{if(busy)return;if(editing||workflowEditing||routineEditing){report('先保存或取消当前修改。',true);return;}beginEdit(true);});
el('edit').addEventListener('click',()=>beginEdit());el('cancel-edit').addEventListener('click',()=>{editing=undefined;el('editor').hidden=true;if(current)renderTeam();else el('intro').hidden=false;});
el('refresh').addEventListener('click',()=>void perform(async()=>{await refresh();report(editing||workflowEditing||routineEditing?'目录已刷新，当前修改草稿仍保留。':'已读取原团队最新状态。');}));
el('team-form').addEventListener('submit',event=>{event.preventDefault();void perform(async()=>{const members=Array.from(el('members').querySelectorAll('input:checked')).map(input=>{const [id,revision,workspace]=JSON.parse(input.value);return {id,revision,workspace};});if(members.length<2||members.length>8)throw new Error('请选择 2–8 位不同成员。');const body={title:el('title').value,members,...(editing.id?{revision:editing.revision}:{})},path=editing.id?'/teams/'+editing.id:'/teams',signature=JSON.stringify([path,body]);if(pending?.signature!==signature)pending={signature,id:crypto.randomUUID()};const saved=await request(path,editing.id?'PATCH':'POST',{...body,requestId:pending.id});editing=undefined;await refresh();await loadTeam(true,saved.id);report('已保存原团队，修订 '+saved.revision+'。');});});
el('target').addEventListener('change',()=>{el('scope-confirm').checked=false;renderScope();});
el('work-form').addEventListener('submit',event=>{event.preventDefault();void perform(async()=>{const value=el('target').value,isFlow=value.startsWith('workflow:'),flow=isFlow?current.workflows.find(item=>item.id===value.slice(9)):undefined;
const memberId=flow?(flow.steps[0].memberId||current.members[0].id):value.slice(7),budget={maxEstimatedCostUsd:Number(el('cost').value),maxDurationMs:Math.round(Number(el('duration').value)*60000),...(el('tokens').value?{maxTotalTokens:Number(el('tokens').value)}:{})};
const input=flow?.context&&el('input-mode').value==='json'?JSON.parse(el('message').value):undefined,foreign=current.members.some(member=>(member.workspace||current.workspace)!==state.workspace);if(foreign&&!el('scope-confirm').checked)throw new Error('请先核对并选择本次全部成员与项目范围。');
const body={revision:current.revision,memberId,message:el('message').value,budget,...(flow?{workflow:{id:flow.id,revision:flow.revision}}:{}),...(input===undefined?{}:{input}),...(el('files').value.trim()?{files:el('files').value.split(/\r?\n/).filter(Boolean)}:{}),...(foreign?{scope:current.members.map(member=>({id:member.id,revision:member.revision,workspace:member.workspace||current.workspace}))}:{})};
const signature=JSON.stringify([selectedId,value,el('message').value,budget,el('files').value,el('input-mode').value]);if(workPending?.signature!==signature)workPending={signature,id:crypto.randomUUID(),body};el('new-work').hidden=false;const accepted=await request(roomPath()+'/work','POST',{...workPending.body,requestId:workPending.id});el('receipt').textContent='已受理原回合 '+accepted.requestId+'；受理时状态 '+(labels[accepted.status]||accepted.status)+'。实际进度与结果见原群组记录。';await loadTeam();report('本次工作已受理，完成以原群组结果为准。');});});
el('new-work').addEventListener('click',()=>{workPending=undefined;el('new-work').hidden=true;el('receipt').textContent='已开始新一轮草稿；点击开始工作将使用新的请求。';renderScope();});
el('older').addEventListener('click',()=>void perform(async()=>{const view=await request(roomPath()+'?before='+cursor),merged=new Map(historyRows.map(message=>[message.id,message]));for(const run of view.runs)runRows.set(run.requestId,run);for(const message of view.messages)merged.set(message.id,message);historyRows=Array.from(merged.values()).sort((a,b)=>a.id-b.id);cursor=view.nextBefore;renderMessages();}));
async function open(){const ticket=location.hash.slice(1);if(ticket){history.replaceState(null,'',location.pathname);token=(await request('/session','POST',{ticket})).token;sessionStorage.setItem(key,token);}else token=sessionStorage.getItem(key);if(!token)throw new Error('请从 Kada 的 rooms browser 命令打开团队页面。');await refresh();if(state.teams.length)await loadTeam(true,state.teams[0].id);}
${workflowEditorScript}
${teamRoutinesScript}
${teamQuestionScript}
setInterval(async()=>{if(busy||refreshing||editing||workflowEditing||routineEditing||!token||document.hidden||!current||!current.active&&!current.routines.some(rule=>rule.status==='scheduled'))return;refreshing=true;try{await loadTeam();}catch(error){report(error.message,true);}finally{refreshing=false;}},2000);
open().catch(error=>report(error.message,true));
</script></body></html>`;
