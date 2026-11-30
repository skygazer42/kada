import { routineWatchMarkup,routineWatchScript } from './team-routine-watch-editor.js';

export const teamRoutinesMarkup=String.raw`
<details id="routine-panel"><summary>日程与自动运行</summary><p class="muted">结果和待确认事项返回原团队。取消日程只停止未来触发，已受理工作可继续。</p>
<div class="actions"><button id="new-routine" type="button">安排日程</button></div><div id="routine-list"></div>
<div id="routine-pending" hidden><p id="r-pending-summary" class="muted"></p><div class="actions"><button id="r-retry" type="button">重试原保存</button><button id="r-read-request" type="button">读取原请求结果</button><button id="r-retire-request" type="button">停止继续原请求，保留已受理规则</button></div></div>
<form id="routine-form" hidden><fieldset id="routine-fields"><h3 id="routine-heading"></h3><p id="routine-version" class="muted"></p>
<label for="r-target">执行对象</label><select id="r-target"></select><p id="r-scope" class="muted"></p>
<label for="r-objective">工作说明</label><textarea id="r-objective" required maxlength="8000"></textarea>
<label class="choice"><input id="r-continuity" type="checkbox"><span>参考上次完成报告（仅同一执行对象，最多 2000 字符；不增加动作权限）</span></label>
<div id="r-input-group" hidden><label for="r-input-mode">流程输入</label><select id="r-input-mode"><option value="text">使用工作说明文本</option><option value="json">JSON 对象</option></select><label for="r-input" id="r-input-label" hidden>每次运行的 JSON 对象<textarea id="r-input"></textarea></label></div>
<label for="r-kind">何时运行</label><select id="r-kind"><option value="daily">每日</option><option value="weekly">每周</option><option value="once">单次</option><option value="interval">固定间隔</option><option value="cron">Cron</option><option value="webhook">应用事件 / Webhook</option><option value="message">新会话消息</option><option value="keep">保留原触发设置</option></select>
<div id="r-webhook-group" hidden><label for="r-event-type">已选应用事件类型<input id="r-event-type" maxlength="120"></label><label for="r-event-equals">需要精确匹配的交付字段（JSON 对象，至少一项）<textarea id="r-event-equals" placeholder='{"objectId":"所选对象"}'></textarea></label><p class="muted">保存原规则不会连接账号；随后在应用事件订阅页选择此规则，或配置原签名 Webhook。</p></div>
<div id="r-message-group" hidden><label for="r-message-source">监听原会话<select id="r-message-source"></select></label><label for="r-message-keyword">消息包含的关键词<input id="r-message-keyword" maxlength="200"></label><p class="muted">仅监听绑定之后的新用户消息，不回放旧消息，不监听模型回复、自动报告或受保护登录/凭据答复。</p></div>
<p id="r-trigger-declaration" class="muted"></p>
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
function routineIntentKey(teamId){return 'kada-team-routine-intent:'+state.workspace+':'+teamId;}
function renderRoutinePending(){el('routine-pending').hidden=!routinePending;el('r-pending-summary').textContent=routinePending?'原设置结果尚未确认：'+routinePending.body.objective+'。保留原项目、来源、预算和请求 ID。':'';el('routine-fields').disabled=busy||!!routinePending;}
function clearRoutineIntent(){if(routinePending)sessionStorage.removeItem(routineIntentKey(routinePending.teamId));routinePending=undefined;renderRoutinePending();}
async function finishRoutineIntent(saved){clearRoutineIntent();routineEditing=undefined;el('routine-form').hidden=true;await loadTeam();report('已记录原规则，当前修订 '+saved.revision+'；实际触发见发生记录。');}
async function submitRoutineIntent(){const pending=routinePending;if(!pending)throw new Error('没有待确认的原设置。');
  try{const saved=await request(pending.path,pending.method,{...pending.body,requestId:pending.id});await finishRoutineIntent(saved);}
  catch(error){if(!pending.unknown&&error.status&&error.status<500)clearRoutineIntent();else{pending.unknown=true;sessionStorage.setItem(routineIntentKey(pending.teamId),JSON.stringify(pending));renderRoutinePending();}throw error;}
}
function routinePath(id,teamId=current.id){return '/teams/'+encodeURIComponent(teamId)+'/routines'+(id?'/'+encodeURIComponent(id):'');}
function routineScheduleText(schedule){switch(schedule.kind){case 'once':return '单次 · '+new Date(schedule.at).toLocaleString();case 'daily':return '每日 '+schedule.time+' · '+schedule.timeZone;case 'weekly':return ['周日','周一','周二','周三','周四','周五','周六'][schedule.weekday]+' '+schedule.time+' · '+schedule.timeZone;case 'interval':return '每 '+schedule.everyMinutes+' 分钟 · '+new Date(schedule.anchorAt).toLocaleString();case 'cron':return schedule.expression+' · '+schedule.timeZone;case 'event':return '原事件触发';}}
function renderRoutines(){
  const list=el('routine-list');list.replaceChildren();el('new-routine').disabled=!!routineEditing||current.control!=='active';
  if(!current.routines.length){list.append(node('p','此团队尚未安排日程。','muted'));return;}
  const rules=[...current.routines].sort((a,b)=>(Date.parse(a.nextRunAt)||Infinity)-(Date.parse(b.nextRunAt)||Infinity));
  for(const rule of rules){const card=node('article');card.append(node('h3',rule.objective),node('p',(labels[rule.status]||(rule.status==='scheduled'?'已安排':rule.status))+' · '+routineScheduleText(rule.schedule),'muted'));
    const target=rule.workflow?'流程 '+rule.workflow.id+' · 修订 '+rule.workflow.revision:'成员 '+(current.members.find(member=>member.id===rule.room.memberId)?.name||rule.room.memberId);
    card.append(node('p',target+' · 团队修订 '+rule.room.revision+(rule.room.revision!==current.revision?'（团队已变更）':''),'muted'),node('p',routineWatchText(rule.precheck),'muted'));
    if(rule.message)card.append(node('p','会话消息：'+rule.message.taskId+' · 包含“'+rule.message.keyword+'”','muted'));else if(rule.event)card.append(node('p','事件：'+rule.event.source+' / '+rule.event.type,'muted'));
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
function routineTargetChanged(){const value=el('r-target').value,flow=value.startsWith('workflow:')?routineEditing.team.workflows.find(item=>item.id===value.slice(9)):undefined;el('r-input-group').hidden=!flow?.context;el('r-input-label').hidden=!flow?.context||el('r-input-mode').value!=='json';el('r-trigger-declaration').textContent=flow?.steps[0]?.type==='trigger'?'本流程首节点声明：'+({manual:'手动',schedule:'定时',webhook:'应用事件',message:'会话消息'})[flow.steps[0].triggerType]+'。保存自动设置时须与它一致；手动执行仍在原运行入口。':'';}
function routineTimingChanged(){const kind=el('r-kind').value;for(const [wrapper,visible] of [['r-time-label',['daily','weekly'].includes(kind)],['r-weekday-label',kind==='weekly'],['r-once-label',kind==='once'],['r-interval-group',kind==='interval'],['r-cron-label',kind==='cron'],['r-zone-label',['daily','weekly','cron'].includes(kind)],['r-original',kind==='keep']])el(wrapper).hidden=!visible;for(const [id,required] of [['r-time',['daily','weekly'].includes(kind)],['r-at',kind==='once'],['r-every',kind==='interval'],['r-anchor',kind==='interval'],['r-cron',kind==='cron'],['r-zone',['daily','weekly','cron'].includes(kind)]]){el(id).required=required;el(id).disabled=busy||!required;}el('r-weekday').disabled=busy||kind!=='weekly';}
function routineTriggerTiming(){const kind=el('r-kind').value;el('r-webhook-group').hidden=kind!=='webhook';el('r-message-group').hidden=kind!=='message';
  for(const [id,needed]of [['r-event-type',kind==='webhook'],['r-event-equals',kind==='webhook'],['r-message-source',kind==='message'],['r-message-keyword',kind==='message']]){el(id).required=needed;el(id).disabled=busy||!needed;}
}
async function beginRoutine(rule){
  if(editing||workflowEditing||routineEditing)throw new Error('先保存或取消当前编辑。');
  const team=structuredClone(current),[sources,detail,messageSources]=await Promise.all([request('/routine-sources'),rule?request(routinePath(rule.id,team.id)):Promise.resolve(undefined),request('/message-sources')]);if(detail?.watchSource&&detail.watchSource.revision!==detail.routine.revision)throw new Error('原规则在读取期间变更，请刷新后重试。');rule=detail?.routine;
  routineEditing={rule,team,sources,watchSource:detail?.watchSource};const stored=sessionStorage.getItem(routineIntentKey(team.id));routinePending=stored?JSON.parse(stored):undefined;el('routine-form').reset();el('routine-form').hidden=false;el('routine-panel').open=true;el('routine-heading').textContent=rule?'修改原日程':'安排新日程';el('routine-version').textContent='团队修订 '+current.revision+(rule?' · 日程修订 '+rule.revision:'');
  const select=el('r-target');select.replaceChildren();for(const member of current.members){const option=node('option','成员：'+member.name);option.value='member:'+member.id;select.append(option);}for(const flow of current.workflows){const option=node('option','流程：'+flow.title+' · 修订 '+flow.revision);option.value='workflow:'+flow.id;option.disabled=flow.roomRevision!==current.revision;select.append(option);}
  if(rule){let original=rule.workflow?'workflow:'+rule.workflow.id:'member:'+rule.room.memberId;const flow=rule.workflow&&current.workflows.find(item=>item.id===rule.workflow.id);if(rule.room.revision!==current.revision||rule.workflow&&flow?.revision!==rule.workflow.revision||!Array.from(select.options).some(option=>option.value===original)){const option=node('option',rule.workflow?'原流程 '+rule.workflow.id+' · 修订 '+rule.workflow.revision+' / 团队修订 '+rule.room.revision+'（已变更，请重新选择）':'原成员 / 团队修订 '+rule.room.revision+' 已变更，请重新选择');option.value=original='stale:'+original;option.disabled=true;select.append(option);}select.value=original;}
  el('r-objective').value=rule?.objective||'';el('r-input-mode').value=rule?.workflow?.input?'json':'text';el('r-input').value=rule?.workflow?.input?JSON.stringify(rule.workflow.input,null,2):'';
  el('r-continuity').checked=rule?.continuity===true;
  el('r-message-source').replaceChildren();const chooseSource=node('option','选择监听会话');chooseSource.value='';el('r-message-source').append(chooseSource);for(const source of messageSources){const option=node('option',source.title);option.value=source.id;el('r-message-source').append(option);}if(rule?.message&&!messageSources.some(source=>source.id===rule.message.taskId)){const option=node('option','原会话已不可用，请重新选择');option.value=rule.message.taskId;option.disabled=true;el('r-message-source').append(option);}if(rule?.message)el('r-message-source').value=rule.message.taskId;
  el('r-message-keyword').value=rule?.message?.keyword??'';el('r-event-type').value=rule?.event?.source==='webhook'?rule.event.type:'';el('r-event-equals').value=rule?.event?.source==='webhook'?JSON.stringify(rule.event.equals,null,2):'';
  el('r-kind').querySelector('[value=keep]').disabled=!rule;el('r-kind').value=rule?'keep':'daily';el('r-original').textContent=rule?'保留：'+routineScheduleText(rule.schedule):'';el('r-time').value='09:00';el('r-zone').value=Intl.DateTimeFormat().resolvedOptions().timeZone;el('r-local-zone').textContent='浏览器本地时区：'+Intl.DateTimeFormat().resolvedOptions().timeZone;
  el('r-cost').value=rule?.budget.maxEstimatedCostUsd??'';el('r-duration').value=rule?rule.budget.maxDurationMs/60000:'';el('r-tokens').value=rule?.budget.maxTotalTokens??'';
  const foreign=current.members.some(member=>(member.workspace||current.workspace)!==state.workspace);el('r-scope-label').hidden=!foreign;el('r-scope-confirm').required=foreign;el('r-scope').textContent=current.members.map(member=>member.name+' · 修订 '+member.revision+' · '+(member.workspace||current.workspace)).join('；');routineTargetChanged();routineTimingChanged();routineTriggerTiming();beginRoutineWatch();renderRoutines();renderRoutinePending();if(detail?.messageSource?.problem)report('最近消息来源问题：'+detail.messageSource.problem,true);el('r-objective').focus();
}
el('new-routine').addEventListener('click',()=>void perform(()=>beginRoutine()));
el('r-retry').addEventListener('click',()=>void perform(submitRoutineIntent));
el('r-read-request').addEventListener('click',()=>void perform(async()=>{const pending=routinePending;if(!pending)return;
  const value=await request(pending.method==='POST'?'/teams/'+pending.teamId+'/routine-requests/'+pending.id:pending.path+'/operations/'+pending.id),saved=value.routine??value.operation?.result;
  if(saved)await finishRoutineIntent(saved);else report('尚未找到已记录的原结果，继续保留并可重试原请求；这不代表它未受理。');
}));
el('r-retire-request').addEventListener('click',()=>void perform(async()=>{const pending=routinePending;if(!pending)return;
  const result=await request(pending.method==='POST'?'/teams/'+pending.teamId+'/routine-requests/'+pending.id+'/retire':pending.path+'/operations/'+pending.id+'/retire','POST',{});
  clearRoutineIntent();routineEditing=undefined;el('routine-form').hidden=true;await loadTeam();report(result.routine?'已停止继续此请求。已有规则保留其当前状态，需停止未来触发时请在列表暂停或取消；已受理工作保留。':'已阻止此原请求之后登记规则；没有删除原历史或任务。');
}));
el('r-target').addEventListener('change',routineTargetChanged);el('r-input-mode').addEventListener('change',routineTargetChanged);el('r-kind').addEventListener('change',()=>{routineTimingChanged();routineTriggerTiming();});
el('cancel-routine-edit').addEventListener('click',()=>void perform(async()=>{routineEditing=undefined;routinePending=undefined;el('routine-form').hidden=true;await loadTeam();report('已取消日程编辑。');}));
el('routine-form').addEventListener('submit',event=>{event.preventDefault();void perform(async()=>{
  if(routinePending)return submitRoutineIntent();
  const {rule,team}=routineEditing,value=el('r-target').value,isFlow=value.startsWith('workflow:'),flow=isFlow?team.workflows.find(item=>item.id===value.slice(9)):undefined;
  if(el('r-target').selectedOptions[0]?.disabled||isFlow&&!flow)throw new Error('请重新选择当前成员或流程。');
  const kind=el('r-kind').value,timeZone=el('r-zone').value,time=el('r-time').value;
  const schedule=kind==='keep'?undefined:['webhook','message'].includes(kind)?{kind:'event'}:kind==='once'?{kind,at:new Date(el('r-at').value).toISOString()}:kind==='interval'?{kind,anchorAt:new Date(el('r-anchor').value).toISOString(),everyMinutes:Number(el('r-every').value)}:kind==='cron'?{kind,expression:el('r-cron').value,timeZone}:{kind,time,timeZone,...(kind==='weekly'?{weekday:Number(el('r-weekday').value)}:{})};
  const trigger=kind==='message'?{message:{taskId:el('r-message-source').value,keyword:el('r-message-keyword').value},event:null}:kind==='webhook'?{message:null,event:{source:'webhook',type:el('r-event-type').value,equals:JSON.parse(el('r-event-equals').value)}}:kind!=='keep'&&rule?.message?{message:null,event:null}:{};
  if(kind==='message'&&(!flow||el('r-message-source').selectedOptions[0]?.disabled))throw new Error('请选择原工作流及当前可用的监听会话。');
  const foreign=team.members.some(member=>(member.workspace||team.workspace)!==state.workspace);if(foreign&&!el('r-scope-confirm').checked)throw new Error('请先核对日程使用的全部成员和项目。');
  const body={roomRevision:team.revision,memberId:flow?(flow.steps[0].memberId||team.members[0].id):value.slice(7),objective:el('r-objective').value,workflow:flow?{id:flow.id,revision:flow.revision}:null,
    continuity:el('r-continuity').checked,
    ...(flow?.context&&el('r-input-mode').value==='json'?{input:JSON.parse(el('r-input').value)}:{}),...(schedule?{schedule}:{}),...(rule?{revision:rule.revision}:{}),...(['webhook','message'].includes(kind)?{precheck:null}:routineWatchInput()),...trigger,
    budget:{maxEstimatedCostUsd:Number(el('r-cost').value),maxDurationMs:Math.round(Number(el('r-duration').value)*60000),...(el('r-tokens').value?{maxTotalTokens:Number(el('r-tokens').value)}:{})},
    ...(foreign?{scope:team.members.map(member=>({id:member.id,revision:member.revision,workspace:member.workspace||team.workspace}))}:{})};
  const path=routinePath(rule?.id,team.id),signature=JSON.stringify([path,body]);routinePending={signature,id:crypto.randomUUID(),body,path,method:rule?'PATCH':'POST',teamId:team.id,unknown:false};sessionStorage.setItem(routineIntentKey(team.id),JSON.stringify(routinePending));renderRoutinePending();await submitRoutineIntent();
});});
${routineWatchScript}
`;
