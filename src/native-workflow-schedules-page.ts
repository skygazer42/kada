import { kadaWebTheme } from './web-theme.js';

// Original team-routines form and trigger logic hosted by the existing restricted native workflow bridge.
// Fixed references: third_party/Suparagent/NATIVE-WORKFLOW-CONTINUITY-SOURCES.json.
export function nativeWorkflowSchedulesPage(nonce:string){return String.raw`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'">
<title>流程自动运行 · Kada</title><style>${kadaWebTheme}
main{max-width:850px;margin:auto;padding:12px}fieldset{border:0;padding:0;min-inline-size:0}label{display:block;margin-top:10px}
input:not([type=checkbox]),textarea,select{box-sizing:border-box;display:block;width:100%;margin:6px 0 12px}textarea{min-height:5rem}
.actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.muted{color:var(--muted);font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}
article,#pending{border:1px solid var(--line);border-radius:var(--panel-radius);padding:12px;margin:12px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere}
#status{min-height:1.5em;white-space:pre-wrap}.error{color:var(--error)}
</style></head><body class="kada-controls"><main>
<h1 id="heading">流程自动运行</h1><p id="team" class="muted"></p>
<div class="actions"><button id="refresh" type="button">刷新规则</button><button id="create" type="button">新建触发规则</button></div>
<section id="pending" hidden><p id="pending-label"></p><div class="actions"><button id="receipt" type="button">读取原操作回执</button><button id="resume" type="button">续办原操作</button><button id="dismiss" type="button">仅结束本机等待</button></div></section>
<section id="rules"></section><section id="history" hidden><h2>原发生记录</h2><div id="history-rows"></div></section>
<form id="form" hidden><fieldset id="fields"><h2 id="form-title">新建触发规则</h2>
<label>工作说明<textarea id="objective" required maxlength="8000"></textarea></label><label>原保存流程<select id="workflow" required></select></label><p id="scope" class="muted"></p>
<label>何时运行<select id="kind"><option value="daily">每日</option><option value="weekly">每周</option><option value="once">单次</option><option value="interval">固定间隔</option><option value="cron">Cron</option><option value="webhook">已签名应用事件</option><option value="message">新用户消息</option></select></label>
<label id="time-field">时间<input id="time" type="time"></label><label id="weekday-field">星期<select id="weekday"><option value="1">周一</option><option value="2">周二</option><option value="3">周三</option><option value="4">周四</option><option value="5">周五</option><option value="6">周六</option><option value="0">周日</option></select></label>
<label id="once-field">首次时间（手机当前时区）<input id="at" type="datetime-local"></label><label id="interval-field">间隔（5–1440分钟）<input id="every" type="number" min="5" max="1440" step="1"></label>
<label id="cron-field">Cron 五段表达式<input id="cron" maxlength="256" placeholder="0 9 * * 1-5"></label><label id="zone-field">IANA 时区<input id="zone" maxlength="128"></label>
<div id="webhook-fields" hidden><label>原应用事件类型<input id="event-type" maxlength="120"></label><label>精确过滤字段（JSON对象，至少一项）<textarea id="event-equals"></textarea></label><p class="muted">保存原事件过滤规则后，须在原宿主订阅页或签名 Webhook 中绑定此规则；这里不会配置账号或发送事件。</p></div>
<div id="message-fields" hidden><label>明确分享的原会话<select id="source"></select></label><label>消息包含关键词<input id="keyword" maxlength="200"></label><p class="muted">仅监听绑定后的新用户消息，不回放旧消息，不监听模型报告或受保护输入。</p></div>
<label><input id="json" type="checkbox"> 使用 JSON 对象作为流程输入</label><label id="input-field" hidden>固定流程输入<textarea id="input"></textarea></label>
<label><input id="continuity" type="checkbox"> 参考同一目标上次完成报告</label><label>每次费用上限 USD<input id="cost" type="number" min="0.000001" step="any" required></label>
<label>每次时长上限（分钟）<input id="minutes" type="number" min="0.001" step="any" required></label><label>每次 token 上限（可选）<input id="tokens" type="number" min="1" step="1"></label>
<label>错过执行<select id="missed"><option value="run_once">恢复后补一次</option><option value="skip">跳过错过时间</option></select></label><label>预算不足<select id="budget-policy"><option value="pause">暂停规则</option><option value="skip">跳过本次</option></select></label>
<label><input id="confirm" type="checkbox" required> 按列出的原成员、项目和每次预算启用此规则</label>
<div class="actions"><button type="submit">保存原规则</button><button id="cancel" type="button">返回，保留已保存规则</button></div></fieldset></form>
<p id="status" role="status" aria-live="polite"></p></main><script nonce="${nonce}">
const el=id=>document.getElementById(id),secret='__KADA_WORKFLOW_SECRET__',waiting=new Map();let serial=0,state,editing,busy=false,pendingBody;
const requestId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),value=>value.toString(16).padStart(2,'0')).join('');
function node(tag,text){const value=document.createElement(tag);if(text!==undefined)value.textContent=text;return value;}
function report(text,error=false){el('status').textContent=text;el('status').classList.toggle('error',error);}
function native(action,body={}){return new Promise((resolve,reject)=>{
  const id=++serial,timer=setTimeout(()=>{waiting.delete(id);reject(new Error('原操作结果未知，保留请求并读取原回执。'));},45000);waiting.set(id,{resolve,reject,timer});
  try{const text=JSON.stringify({id,secret,action,body});if(window.KadaWorkflow)window.KadaWorkflow.postMessage(text);else if(window.webkit?.messageHandlers?.kadaWorkflow)window.webkit.messageHandlers.kadaWorkflow.postMessage(text);else throw new Error('请从原手机规则入口打开。');}
  catch(error){clearTimeout(timer);waiting.delete(id);reject(error);}
});}
window.kadaWorkflowReply=value=>{const item=waiting.get(value.id);if(!item)return;clearTimeout(item.timer);waiting.delete(value.id);if(value.ok)item.resolve(value.value);else{const error=new Error(value.error||'原操作未确认。');error.status=value.status;item.reject(error);}};
async function pending(){const value=await native('pending');pendingBody=value?.body;el('pending').hidden=!value;el('pending-label').textContent=value?'原操作待确认：'+value.body.id+' / '+value.body.operation+' · '+value.body.requestId:'';el('fields').disabled=!!value;return value;}
async function perform(work){if(busy)return;busy=true;const controls=Array.from(document.querySelectorAll('button,input,select,textarea,fieldset')),disabled=controls.map(value=>value.disabled);controls.forEach(value=>value.disabled=true);report('');
  try{await work();}catch(error){report(error.message,true);}finally{controls.forEach((value,index)=>value.disabled=disabled[index]);busy=false;try{await pending();}catch(error){report(error.message,true);}}
}
function action(parent,title,work){const button=node('button',title);button.type='button';button.addEventListener('click',()=>void perform(work));parent.append(button);}
function scheduleText(schedule){return schedule.kind==='event'?'原应用事件 / 新用户消息':schedule.kind==='once'?schedule.at:schedule.kind==='cron'?schedule.expression+' · '+schedule.timeZone:schedule.kind==='interval'?'每 '+schedule.everyMinutes+' 分钟，自 '+schedule.anchorAt:schedule.kind==='weekly'?'每周 '+schedule.weekday+' · '+schedule.time+' · '+schedule.timeZone:schedule.time+' · '+schedule.timeZone;}
async function load(){state=await native('state');el('heading').textContent=state.title+' · 自动运行';el('team').textContent='团队修订 '+state.revision+'\n'+state.members.map(value=>value.name+' · '+value.workspace+' · 修订 '+value.revision).join('\n');el('rules').replaceChildren();
  for(const rule of state.rules){const card=node('article');card.append(node('h2',rule.objective),node('p',rule.status+' · '+scheduleText(rule.schedule)),node('p','流程 '+rule.workflow.id+' · 修订 '+rule.workflow.revision));
    const actions=node('div');actions.className='actions';if(rule.status!=='cancelled')action(actions,'修改',()=>begin(rule));
    if(rule.status==='scheduled'){if(rule.schedule.kind!=='once')action(actions,'暂停',()=>control(rule,'pause'));action(actions,'现在运行',()=>control(rule,'run'));}
    if(rule.status==='paused')action(actions,'恢复',()=>control(rule,'resume'));if(rule.status!=='cancelled')action(actions,'取消规则',()=>control(rule,'cancel'));action(actions,'发生记录',()=>history(rule));card.append(actions);el('rules').append(card);
  }if(!state.rules.length)el('rules').append(node('p','此授权范围还没有触发规则。'));
}
function timing(){const kind=el('kind').value,recurring=['daily','weekly','cron'].includes(kind);
  for(const [name,shown]of [['time-field',['daily','weekly'].includes(kind)],['weekday-field',kind==='weekly'],['once-field',['once','interval'].includes(kind)],['interval-field',kind==='interval'],['cron-field',kind==='cron'],['zone-field',recurring],['webhook-fields',kind==='webhook'],['message-fields',kind==='message']])el(name).hidden=!shown;
  for(const [name,required]of [['time',['daily','weekly'].includes(kind)],['at',['once','interval'].includes(kind)],['every',kind==='interval'],['cron',kind==='cron'],['zone',recurring],['event-type',kind==='webhook'],['event-equals',kind==='webhook'],['source',kind==='message'],['keyword',kind==='message']])el(name).required=required;
  el('input-field').hidden=!el('json').checked;
}
function localTime(value){if(!value)return '';const date=new Date(value);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);}
function begin(rule){if(pendingBody)throw new Error('先处理原待续操作，不替换规则。');
  if(rule&&!state.workflows.some(value=>value.id===rule.workflow.id&&value.revision===rule.workflow.revision&&value.roomRevision===rule.room.revision&&rule.room.revision===state.revision))throw new Error('原团队或流程已变更，请在原电脑重新采用版本。');
  editing=rule||{id:'rule-'+requestId(),revision:0};el('form').reset();el('workflow').replaceChildren();
  for(const flow of state.workflows){const option=node('option',flow.title+' · 修订 '+flow.revision);option.value=flow.id;option.disabled=flow.roomRevision!==state.revision;el('workflow').append(option);}if(rule)el('workflow').value=rule.workflow.id;
  const schedule=rule?.schedule;el('objective').value=rule?.objective||'';el('kind').value=rule?.message?'message':rule?.event?'webhook':schedule?.kind||'daily';el('time').value=schedule?.time||'09:00';el('weekday').value=schedule?.weekday??1;
  el('at').value=localTime(schedule?.at||schedule?.anchorAt);el('every').value=schedule?.everyMinutes??60;el('cron').value=schedule?.expression||'0 9 * * 1-5';el('zone').value=schedule?.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone;
  el('event-type').value=rule?.event?.type||'';el('event-equals').value=JSON.stringify(rule?.event?.equals||{},null,2);el('source').replaceChildren();
  for(const source of state.sources){const option=node('option',source.title);option.value=source.id;el('source').append(option);}if(rule?.message)el('source').value=rule.message.taskId;el('keyword').value=rule?.message?.keyword||'';
  el('json').checked=!!rule?.workflow?.input;el('input').value=rule?.workflow?.input?JSON.stringify(rule.workflow.input,null,2):'';el('continuity').checked=rule?.continuity===true;
  el('cost').value=rule?.budget?.maxEstimatedCostUsd??'';el('minutes').value=rule?.budget?rule.budget.maxDurationMs/60000:'';el('tokens').value=rule?.budget?.maxTotalTokens??'';
  el('missed').value=rule?.missedPolicy||'run_once';el('budget-policy').value=rule?.budgetPolicy||'pause';el('scope').textContent=state.members.map(value=>value.name+' · '+value.workspace+' · 修订 '+value.revision).join('\n');
  el('form-title').textContent=rule?'修改原规则':'新建触发规则';el('form').hidden=false;timing();el('objective').focus();
}
async function save(body){const result=await native('save',body);editing=undefined;el('form').hidden=true;await load();report('原规则操作已登记；实际发生项以原运行记录为准。');return result;}
async function control(rule,operation){if(pendingBody)throw new Error('先处理原待续操作。');if(operation==='cancel'&&!confirm('取消这条原规则的未来触发？已经受理的工作保留。'))return;await save({id:rule.id,revision:rule.revision,room_revision:state.revision,operation,requestId:requestId()});}
async function history(rule){const detail=await native('detail',{id:rule.id});el('history-rows').replaceChildren();for(const row of detail.history){const item=node('article');item.append(node('p',row.scheduledAt+' · '+row.status+(row.roomStatus?' / '+row.roomStatus:'')),node('pre',row.roomSummary||row.detail||row.id));el('history-rows').append(item);}el('history').hidden=false;}
el('kind').addEventListener('change',timing);el('json').addEventListener('change',timing);el('workflow').addEventListener('change',()=>el('confirm').checked=false);
el('create').addEventListener('click',()=>void perform(()=>begin()));el('refresh').addEventListener('click',()=>void perform(async()=>{if(editing)throw new Error('先保存或返回当前编辑，输入保持。');await load();}));el('cancel').addEventListener('click',()=>{editing=undefined;el('form').hidden=true;});
el('form').addEventListener('submit',event=>{event.preventDefault();void perform(async()=>{
  if(pendingBody)throw new Error('先处理原待续请求。');const flow=state.workflows.find(value=>value.id===el('workflow').value&&value.roomRevision===state.revision);if(!flow||!el('confirm').checked)throw new Error('明确选择原流程、成员范围和每次预算。');
  const kind=el('kind').value,timeZone=el('zone').value,time=el('time').value;
  const schedule=['webhook','message'].includes(kind)?{kind:'event'}:kind==='once'?{kind,at:new Date(el('at').value).toISOString()}:kind==='interval'?{kind,anchorAt:new Date(el('at').value).toISOString(),everyMinutes:Number(el('every').value)}:kind==='cron'?{kind,expression:el('cron').value,timeZone}:{kind,time,timeZone,...(kind==='weekly'?{weekday:Number(el('weekday').value)}:{})};
  const body={id:editing.id,revision:editing.revision,room_revision:state.revision,operation:editing.revision?'update':'create',requestId:requestId(),objective:el('objective').value,
    workflow:{id:flow.id,revision:flow.revision},memberId:flow.steps[0].memberId||state.members[0].id,scope:state.members.map(value=>({id:value.id,revision:value.revision,workspace:value.workspace})),schedule,
    budget:{maxEstimatedCostUsd:Number(el('cost').value),maxDurationMs:Math.round(Number(el('minutes').value)*60000),...(el('tokens').value?{maxTotalTokens:Number(el('tokens').value)}:{})},continuity:el('continuity').checked,missedPolicy:el('missed').value,budgetPolicy:el('budget-policy').value,
    ...(el('json').checked?{input:JSON.parse(el('input').value)}:{}),...(kind==='webhook'?{event:{source:'webhook',type:el('event-type').value,equals:JSON.parse(el('event-equals').value)}}:{}),...(kind==='message'?{message:{taskId:el('source').value,keyword:el('keyword').value}}:{})};
  if(kind==='message'&&!state.sources.some(source=>source.id===body.message.taskId))throw new Error('请选择当前明确分享的会话。');await save(body);
});});
el('receipt').addEventListener('click',()=>void perform(async()=>{const result=await native('receipt');if(result.result){editing=undefined;el('form').hidden=true;await load();report('找到原操作回执，未再次登记或触发。');}else report('尚无原回执，保留同一操作。');}));
el('resume').addEventListener('click',()=>void perform(async()=>{await native('resume');editing=undefined;el('form').hidden=true;await load();report('原操作已确认。');}));
el('dismiss').addEventListener('click',()=>void perform(async()=>{await native('dismiss');report('仅结束本机等待；原规则可能已经登记，需停止时请暂停或取消原规则。');}));
(async()=>{await native('context');await pending();await load();})().catch(error=>report(error.message,true));
</script></body></html>`;}
