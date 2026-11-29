import { routineWatchMarkup,routineWatchScript } from './team-routine-watch-editor.js';

export const teamRoutinesMarkup=String.raw`
<details id="routine-panel"><summary>日程与自动运行</summary><p class="muted">结果和待确认事项返回原团队。取消日程只停止未来触发，已受理工作可继续。</p>
<div class="actions"><button id="new-routine" type="button">安排日程</button></div><div id="routine-list"></div>
<form id="routine-form" hidden><fieldset id="routine-fields"><h3 id="routine-heading"></h3><p id="routine-version" class="muted"></p>
<label for="r-target">执行对象</label><select id="r-target"></select><p id="r-scope" class="muted"></p>
<label for="r-objective">工作说明</label><textarea id="r-objective" required maxlength="8000"></textarea>
<label class="choice"><input id="r-continuity" type="checkbox"><span>参考上次完成报告（仅同一执行对象，最多 2000 字符；不增加动作权限）</span></label>
<div id="r-input-group" hidden><label for="r-input-mode">流程输入</label><select id="r-input-mode"><option value="text">使用工作说明文本</option><option value="json">JSON 对象</option></select><label for="r-input" id="r-input-label" hidden>每次运行的 JSON 对象<textarea id="r-input"></textarea></label></div>
<label for="r-kind">何时运行</label><select id="r-kind"><option value="daily">每日</option><option value="weekly">每周</option><option value="once">单次</option><option value="interval">固定间隔</option><option value="cron">Cron</option><option value="keep">保留原触发设置</option></select>
<p id="r-original" class="muted" hidden></p><div class="row"><label for="r-time" id="r-time-label">时间<input id="r-time" type="time"></label><label for="r-weekday" id="r-weekday-label" hidden>星期<select id="r-weekday"><option value="1">周一</option><option value="2">周二</option><option value="3">周三</option><option value="4">周四</option><option value="5">周五</option><option value="6">周六</option><option value="0">周日</option></select></label></div>
<label for="r-at" id="r-once-label" hidden>运行时间（浏览器本地时区）<input id="r-at" type="datetime-local"></label>
<div id="r-interval-group" hidden><label for="r-every">间隔（分钟）<input id="r-every" type="number" min="1" step="1"></label><label for="r-anchor">首次时间（浏览器本地时区）<input id="r-anchor" type="datetime-local"></label></div>
<label for="r-cron" id="r-cron-label" hidden>Cron 表达式<input id="r-cron" placeholder="0 9 * * 1-5"></label><label for="r-zone" id="r-zone-label">IANA 时区<input id="r-zone"></label><p id="r-local-zone" class="muted"></p>
${routineWatchMarkup}
<div class="row"><label for="r-cost">每次费用上限（USD）<input id="r-cost" type="number" min="0.000001" step="any" required></label><label for="r-duration">每次时长上限（分钟）<input id="r-duration" type="number" min="0.01" step="any" required></label><label for="r-tokens">每次 token 上限（可选）<input id="r-tokens" type="number" min="1" step="1"></label></div>
<label id="r-scope-label" class="choice" hidden><input id="r-scope-confirm" type="checkbox"><span>允许此日程按所列原成员与项目范围重复运行；应用写入仍须逐次批准</span></label>
<p class="muted">已有事件、预检和活动门槛将保留。修改团队或流程后，请在此显式选择新版本并保存。</p>
<div class="actions"><button type="submit" class="primary">保存日程</button><button id="cancel-routine-edit" type="button">取消编辑</button></div></fieldset></form>
<div id="routine-history" hidden><h3 id="routine-history-title">最近发生项</h3><div id="routine-history-rows"></div></div></details>`;

export const teamRoutinesScript=String.raw`
let routineEditing,routinePending,routineCommands=new Map();
function routinePath(id,teamId=current.id){return '/teams/'+encodeURIComponent(teamId)+'/routines'+(id?'/'+encodeURIComponent(id):'');}
function routineScheduleText(schedule){switch(schedule.kind){case 'once':return '单次 · '+new Date(schedule.at).toLocaleString();case 'daily':return '每日 '+schedule.time+' · '+schedule.timeZone;case 'weekly':return ['周日','周一','周二','周三','周四','周五','周六'][schedule.weekday]+' '+schedule.time+' · '+schedule.timeZone;case 'interval':return '每 '+schedule.everyMinutes+' 分钟 · '+new Date(schedule.anchorAt).toLocaleString();case 'cron':return schedule.expression+' · '+schedule.timeZone;case 'event':return '原事件触发';}}
function renderRoutines(){
  const list=el('routine-list');list.replaceChildren();el('new-routine').disabled=!!routineEditing||current.control!=='active';
  if(!current.routines.length){list.append(node('p','此团队尚未安排日程。','muted'));return;}
  const rules=[...current.routines].sort((a,b)=>(Date.parse(a.nextRunAt)||Infinity)-(Date.parse(b.nextRunAt)||Infinity));
  for(const rule of rules){const card=node('article');card.append(node('h3',rule.objective),node('p',(labels[rule.status]||(rule.status==='scheduled'?'已安排':rule.status))+' · '+routineScheduleText(rule.schedule),'muted'));
    const target=rule.workflow?'流程 '+rule.workflow.id+' · 修订 '+rule.workflow.revision:'成员 '+(current.members.find(member=>member.id===rule.room.memberId)?.name||rule.room.memberId);
    card.append(node('p',target+' · 团队修订 '+rule.room.revision+(rule.room.revision!==current.revision?'（团队已变更）':''),'muted'),node('p',routineWatchText(rule.precheck),'muted'));
    if(rule.nextRunAt)card.append(node('p','下次运行（'+Intl.DateTimeFormat().resolvedOptions().timeZone+'）：'+new Date(rule.nextRunAt).toLocaleString(),'muted'));
    const actions=node('div',undefined,'actions');
    if(rule.status!=='cancelled')actionButton(actions,'修改',()=>beginRoutine(rule));
    if(rule.status==='scheduled'){actionButton(actions,'现在执行',()=>routineAction(rule,'run'));if(rule.schedule.kind!=='once')actionButton(actions,'暂停',()=>routineAction(rule,'pause'));}
    if(rule.status==='paused'&&rule.schedule.kind!=='once')actionButton(actions,'恢复',()=>routineAction(rule,'resume'));
    if(rule.status!=='cancelled')actionButton(actions,'取消日程',()=>routineAction(rule,'cancel'));
    actionButton(actions,'发生记录',async()=>{const view=await request(routinePath(rule.id));const records=[...new Map(view.history.map(row=>[row.id,row])).values()].reverse().slice(0,30);el('routine-history-title').textContent=rule.objective+' · 最近发生项';el('routine-history-rows').replaceChildren();for(const row of records){const item=node('article');item.append(node('p',new Date(row.scheduledAt).toLocaleString()+' · '+routineWatchHistoryStatus(row)),node('p','规则修订 '+row.revision+' · '+row.id,'muted'));renderRoutineWatchHistory(item,row);if(row.roomSummary||row.detail)item.append(node('pre',row.roomSummary||row.detail));el('routine-history-rows').append(item);}if(!records.length)el('routine-history-rows').append(node('p','尚无发生项。','muted'));el('routine-history').hidden=false;});
    for(const button of actions.querySelectorAll('button'))button.disabled=!!routineEditing;
    card.append(actions);list.append(card);
  }
}
async function routineAction(rule,action){const signature=JSON.stringify([rule.room.id,rule.id,rule.revision,action]);if(!routineCommands.has(signature))routineCommands.set(signature,crypto.randomUUID());const receipt=await request(routinePath(rule.id,rule.room.id)+'/'+action,'POST',{revision:rule.revision,requestId:routineCommands.get(signature)});const notice=action==='run'?'已受理发生项 '+receipt.id+'；实际结果见原团队记录。':'日程已'+({pause:'暂停',resume:'恢复',cancel:'取消'}[action])+'。';report(notice);try{await loadTeam();}catch(error){throw new Error(notice+' 状态刷新失败，可重试原请求：'+error.message);}routineCommands.delete(signature);report(notice);}
function routineTargetChanged(){const value=el('r-target').value,flow=value.startsWith('workflow:')?routineEditing.team.workflows.find(item=>item.id===value.slice(9)):undefined;el('r-input-group').hidden=!flow?.context;el('r-input-label').hidden=!flow?.context||el('r-input-mode').value!=='json';}
function routineTimingChanged(){const kind=el('r-kind').value;for(const [wrapper,visible] of [['r-time-label',['daily','weekly'].includes(kind)],['r-weekday-label',kind==='weekly'],['r-once-label',kind==='once'],['r-interval-group',kind==='interval'],['r-cron-label',kind==='cron'],['r-zone-label',['daily','weekly','cron'].includes(kind)],['r-original',kind==='keep']])el(wrapper).hidden=!visible;for(const [id,required] of [['r-time',['daily','weekly'].includes(kind)],['r-at',kind==='once'],['r-every',kind==='interval'],['r-anchor',kind==='interval'],['r-cron',kind==='cron'],['r-zone',['daily','weekly','cron'].includes(kind)]]){el(id).required=required;el(id).disabled=busy||!required;}el('r-weekday').disabled=busy||kind!=='weekly';}
async function beginRoutine(rule){
  if(editing||workflowEditing||routineEditing)throw new Error('先保存或取消当前编辑。');
  const team=structuredClone(current),[sources,detail]=await Promise.all([request('/routine-sources'),rule?request(routinePath(rule.id,team.id)):Promise.resolve(undefined)]);if(detail?.watchSource&&detail.watchSource.revision!==detail.routine.revision)throw new Error('原规则在读取期间变更，请刷新后重试。');rule=detail?.routine;
  routineEditing={rule,team,sources,watchSource:detail?.watchSource};routinePending=undefined;el('routine-form').reset();el('routine-form').hidden=false;el('routine-panel').open=true;el('routine-heading').textContent=rule?'修改原日程':'安排新日程';el('routine-version').textContent='团队修订 '+current.revision+(rule?' · 日程修订 '+rule.revision:'');
  const select=el('r-target');select.replaceChildren();for(const member of current.members){const option=node('option','成员：'+member.name);option.value='member:'+member.id;select.append(option);}for(const flow of current.workflows){const option=node('option','流程：'+flow.title+' · 修订 '+flow.revision);option.value='workflow:'+flow.id;option.disabled=flow.roomRevision!==current.revision;select.append(option);}
  if(rule){let original=rule.workflow?'workflow:'+rule.workflow.id:'member:'+rule.room.memberId;const flow=rule.workflow&&current.workflows.find(item=>item.id===rule.workflow.id);if(rule.room.revision!==current.revision||rule.workflow&&flow?.revision!==rule.workflow.revision||!Array.from(select.options).some(option=>option.value===original)){const option=node('option',rule.workflow?'原流程 '+rule.workflow.id+' · 修订 '+rule.workflow.revision+' / 团队修订 '+rule.room.revision+'（已变更，请重新选择）':'原成员 / 团队修订 '+rule.room.revision+' 已变更，请重新选择');option.value=original='stale:'+original;option.disabled=true;select.append(option);}select.value=original;}
  el('r-objective').value=rule?.objective||'';el('r-input-mode').value=rule?.workflow?.input?'json':'text';el('r-input').value=rule?.workflow?.input?JSON.stringify(rule.workflow.input,null,2):'';
  el('r-continuity').checked=rule?.continuity===true;
  el('r-kind').querySelector('[value=keep]').disabled=!rule;el('r-kind').value=rule?'keep':'daily';el('r-original').textContent=rule?'保留：'+routineScheduleText(rule.schedule):'';el('r-time').value='09:00';el('r-zone').value=Intl.DateTimeFormat().resolvedOptions().timeZone;el('r-local-zone').textContent='浏览器本地时区：'+Intl.DateTimeFormat().resolvedOptions().timeZone;
  el('r-cost').value=rule?.budget.maxEstimatedCostUsd??'';el('r-duration').value=rule?rule.budget.maxDurationMs/60000:'';el('r-tokens').value=rule?.budget.maxTotalTokens??'';
  const foreign=current.members.some(member=>(member.workspace||current.workspace)!==state.workspace);el('r-scope-label').hidden=!foreign;el('r-scope-confirm').required=foreign;el('r-scope').textContent=current.members.map(member=>member.name+' · 修订 '+member.revision+' · '+(member.workspace||current.workspace)).join('；');routineTargetChanged();routineTimingChanged();beginRoutineWatch();renderRoutines();el('r-objective').focus();
}
el('new-routine').addEventListener('click',()=>void perform(()=>beginRoutine()));
el('r-target').addEventListener('change',routineTargetChanged);el('r-input-mode').addEventListener('change',routineTargetChanged);el('r-kind').addEventListener('change',routineTimingChanged);
el('cancel-routine-edit').addEventListener('click',()=>void perform(async()=>{routineEditing=undefined;routinePending=undefined;el('routine-form').hidden=true;await loadTeam();report('已取消日程编辑。');}));
el('routine-form').addEventListener('submit',event=>{event.preventDefault();void perform(async()=>{
  const {rule,team}=routineEditing,value=el('r-target').value,isFlow=value.startsWith('workflow:'),flow=isFlow?team.workflows.find(item=>item.id===value.slice(9)):undefined;
  if(el('r-target').selectedOptions[0]?.disabled||isFlow&&!flow)throw new Error('请重新选择当前成员或流程。');
  const kind=el('r-kind').value,timeZone=el('r-zone').value,time=el('r-time').value;
  const schedule=kind==='keep'?undefined:kind==='once'?{kind,at:new Date(el('r-at').value).toISOString()}:kind==='interval'?{kind,anchorAt:new Date(el('r-anchor').value).toISOString(),everyMinutes:Number(el('r-every').value)}:kind==='cron'?{kind,expression:el('r-cron').value,timeZone}:{kind,time,timeZone,...(kind==='weekly'?{weekday:Number(el('r-weekday').value)}:{})};
  const foreign=team.members.some(member=>(member.workspace||team.workspace)!==state.workspace);if(foreign&&!el('r-scope-confirm').checked)throw new Error('请先核对日程使用的全部成员和项目。');
  const body={roomRevision:team.revision,memberId:flow?(flow.steps[0].memberId||team.members[0].id):value.slice(7),objective:el('r-objective').value,workflow:flow?{id:flow.id,revision:flow.revision}:null,
    continuity:el('r-continuity').checked,
    ...(flow?.context&&el('r-input-mode').value==='json'?{input:JSON.parse(el('r-input').value)}:{}),...(schedule?{schedule}:{}),...(rule?{revision:rule.revision}:{}),...routineWatchInput(),
    budget:{maxEstimatedCostUsd:Number(el('r-cost').value),maxDurationMs:Math.round(Number(el('r-duration').value)*60000),...(el('r-tokens').value?{maxTotalTokens:Number(el('r-tokens').value)}:{})},
    ...(foreign?{scope:team.members.map(member=>({id:member.id,revision:member.revision,workspace:member.workspace||team.workspace}))}:{})};
  const path=routinePath(rule?.id,team.id),signature=JSON.stringify([path,body]);if(routinePending?.signature!==signature)routinePending={signature,id:crypto.randomUUID(),body};
  const saved=await request(path,rule?'PATCH':'POST',{...routinePending.body,requestId:routinePending.id});routineEditing=undefined;routinePending=undefined;el('routine-form').hidden=true;await loadTeam();report('已保存原日程，修订 '+saved.revision+'；结果返回原团队。');
});});
${routineWatchScript}
`;
