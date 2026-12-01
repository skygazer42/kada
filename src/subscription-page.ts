import { kadaWebTheme } from './web-theme.js';

// App/event/account/config editor and explicit lifecycle actions adapted from fixed OpenMausBot sources.
// Provenance: third_party/OpenMausBot/SUBSCRIPTION-SOURCES.json; execution remains native LocalRoutines.
export function subscriptionDocument(nonce: string) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>应用事件订阅 · Kada</title>
<style>${kadaWebTheme}main{max-width:1120px;margin:auto;padding:20px}h1{font-size:1.4rem}h2{font-size:1.15rem}.layout{display:grid;grid-template-columns:minmax(190px,270px) minmax(0,1fr);gap:20px}nav{display:grid;align-content:start;gap:8px}nav button{text-align:left;white-space:normal}section,form{min-width:0}label{display:grid;gap:6px;margin:10px 0}input:not([type=checkbox]),select,textarea{width:100%;box-sizing:border-box}textarea{min-height:6rem}fieldset,details{min-width:0;border:1px solid var(--line);border-radius:var(--control-radius);padding:12px;margin:12px 0}legend{padding:0 5px}.actions,.pair{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.pair label{flex:1;min-width:140px}.check{display:flex;align-items:start;gap:8px}.muted{color:var(--muted)}.error{color:#a2342d}pre,p,button{overflow-wrap:anywhere}pre{white-space:pre-wrap}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}[hidden]{display:none!important}@media(max-width:720px){main{padding:14px}.layout{grid-template-columns:minmax(0,1fr)}nav{max-height:230px;overflow:auto}input,select,textarea{font-size:16px}}</style></head>
<body class="kada-desktop"><main class="kada-window"><header class="kada-titlebar"><h1>应用事件订阅</h1><p id="project" class="muted"></p></header><p id="provider" class="muted"></p><p id="notice" role="status" aria-live="polite"></p>
<section id="pending" aria-label="原请求结果" hidden></section><div class="actions"><button id="reload" type="button">刷新本机状态</button><button id="new" type="button">新增订阅</button><button id="rule" type="button">创建事件任务</button><button id="inventory" type="button">读取远端清单</button></div>
<details><summary>同步本机全部订阅</summary><form id="sync"><label class="check"><input id="sync-confirm" type="checkbox" required><span>使用当前已配置的服务与账户，维护订阅并向已批准的任务投递事件</span></label><button type="submit">确认同步</button></form></details>
<div class="layout"><nav id="subscriptions" aria-label="订阅目录"></nav><section id="detail"><p>选择订阅，或先创建一个事件任务。</p></section></div></main>
<script nonce="${nonce}">${subscriptionScript}</script></body></html>`;
}

const subscriptionScript = String.raw`
'use strict';
const byId=id=>document.getElementById(id),prefix='/app-subscriptions',statuses={pending:'等待维护',active:'接收中',paused:'已暂停',unknown:'登记结果未知',outdated:'任务修订已变化',reconnect:'需要重新连接账户',removed:'已撤销',error:'需要处理'};
let token=sessionStorage.getItem('kada-subscriptions')||'',state,storageKey,currentId=null,sequence=0,busy=false;
function el(tag,text,parent){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(parent)parent.append(node);return node;}
function notice(message,error=false){byId('notice').textContent=message;byId('notice').classList.toggle('error',error);}
function button(parent,title,run){const control=el('button',title,parent);control.type='button';control.addEventListener('click',()=>Promise.resolve().then(run).catch(error=>notice(error.message,true)));return control;}
function input(parent,title,value='',textarea=false){const wrap=el('label',title,parent),control=el(textarea?'textarea':'input',undefined,wrap);control.value=value;return control;}
function check(parent,title,checked=false){const wrap=el('label',undefined,parent);wrap.className='check';const control=el('input',undefined,wrap);control.type='checkbox';control.checked=checked;el('span',title,wrap);return control;}
function select(parent,title,rows,value){const control=el('select',undefined,el('label',title,parent));for(const row of rows){const option=el('option',row.label,control);option.value=row.id;}if(value!==undefined)control.value=value;return control;}
function details(parent,title){const box=el('details',undefined,parent);el('summary',title,box);return box;}
function pending(){const raw=storageKey&&sessionStorage.getItem(storageKey);return raw?JSON.parse(raw):null;}
function lock(){for(const fields of document.querySelectorAll('[data-mutation]'))fields.disabled=busy||!!pending();for(const id of ['new','rule','inventory'])byId(id).disabled=busy||!!pending();byId('sync').querySelector('button').disabled=busy||!!pending();}
function form(parent,title,submitTitle,run){const form=el('form',undefined,parent),fields=el('fieldset',undefined,form);fields.dataset.mutation='';el('legend',title,fields);const content=el('div',undefined,fields),submit=el('button',submitTitle,fields);submit.type='submit';form.addEventListener('submit',event=>{event.preventDefault();if(busy||pending())return;Promise.resolve().then(run).catch(error=>notice(error.message,true));});return {form,fields,content,submit};}
async function api(path,body){const response=await fetch(prefix+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(35000)});const result=await response.json();if(!response.ok){const error=new Error(result.error||'操作未完成');error.status=response.status;throw error;}return result;}
function showPending(){const panel=byId('pending'),intent=pending();panel.hidden=!intent;panel.replaceChildren();if(intent){el('h2','原请求结果尚未确认',panel);el('p',intent.title,panel);button(panel,'重试原内容',()=>send(intent,true));button(panel,'读取原回执',()=>settle(intent));}lock();}
async function receipt(intent){if(intent.kind==='rule'){const current=await api('/state');return {result:current.rules.find(row=>row.id==='app-event-'+intent.body.requestId)??null};}return api('/operations/'+encodeURIComponent(intent.body.requestId));}
async function finish(intent,result){sessionStorage.removeItem(storageKey);busy=false;currentId=intent.kind==='rule'?null:result.id;showPending();await refresh(true);if(intent.kind==='rule')editSubscription(undefined,result.id);notice(intent.title+'：已保存到本机。');}
async function settle(intent){if(busy)return;busy=true;lock();try{const row=await receipt(intent);if(row.result)await finish(intent,row.result);else notice('尚无已记录结果，请按原内容重试。');}finally{busy=false;showPending();}}
async function send(intent,retry=false){if(busy)return;if(pending()&&!retry)throw new Error('先处理原请求结果。');sessionStorage.setItem(storageKey,JSON.stringify(intent));busy=true;showPending();notice('正在保存：'+intent.title);
  try{await finish(intent,await api(intent.path,intent.body));}
  catch(error){notice(error.message,true);if(error.status&&error.status<500){try{const row=await receipt(intent);if(row.result){await finish(intent,row.result);return;}sessionStorage.removeItem(storageKey);if(error.status===409)notice(error.message+'。请刷新状态后重新选择当前修订；原输入保留。',true);}catch(readError){notice('原结果未确认：'+readError.message,true);}}}
  finally{busy=false;showPending();}}
function mutate(path,body,title){return send({kind:'subscription',path,body:{requestId:crypto.randomUUID(),...body},title});}
function pairs(parent,title,initial,max,kind){
  const box=details(parent,title),list=el('div',undefined,box),rows=[];
  function add(key='',value=''){if(rows.length>=max)throw new Error('最多 '+max+' 项。');const row=el('div',undefined,list);row.className='pair';const name=input(row,kind==='fields'?'交付字段名':'事件字段路径',key),content=input(row,kind==='fields'?'事件字段路径':'精确匹配值',value);name.maxLength=kind==='fields'?80:200;content.maxLength=200;
    if(kind==='fields'){name.placeholder='messageId';content.placeholder='data.id';}else name.placeholder='data.label';const item={row,name,content};rows.push(item);button(row,'移除',()=>{rows.splice(rows.indexOf(item),1);row.remove();});}
  for(const [key,value]of Object.entries(initial??{}))add(key,value);if(!rows.length)add();button(box,'添加字段',()=>add());
  el('p',kind==='fields'?'仅选择任务需要的标量字段；对象与完整消息不直接交给模型。':'各字段使用精确匹配，忽略字母大小写。未填写的行不参与过滤。',box).className='muted';
  return()=>{const entries=rows.filter(row=>row.name.value.trim()||row.content.value.trim()).map(row=>{const key=row.name.value.trim(),value=row.content.value.trim();if(!key||!value)throw new Error('每行都需填写名称或路径及其值。');return [key,value];});if(new Set(entries.map(([key])=>key)).size!==entries.length)throw new Error('字段名称不能重复。');return Object.fromEntries(entries);};
}
function buildSettings(parent,type){
  const controls=type.configFields.map(field=>{
    const complex=['object','array'].includes(field.type),value=field.default===undefined?'':complex?JSON.stringify(field.default,null,2):String(field.default);
    const control=field.type==='boolean'?select(parent,field.name,[{id:'',label:'使用服务默认值'},{id:'true',label:'是'},{id:'false',label:'否'}],value):input(parent,field.name,value,complex);
    control.required=field.required;if(['integer','number'].includes(field.type)){control.type='number';control.step=field.type==='integer'?'1':'any';}
    if(field.description)el('p',field.description,parent).className='muted';return {field,control};
  });
  return()=>Object.fromEntries(controls.filter(row=>row.control.value!=='').map(({field,control})=>[field.name,field.type==='boolean'?control.value==='true':['integer','number'].includes(field.type)?Number(control.value):['array','object'].includes(field.type)?JSON.parse(control.value):control.value]));
}
function ruleSummary(rule,parent){parent.replaceChildren();if(!rule){el('p','选择当前项目的已安排事件任务。',parent);return;}el('p',rule.objective,parent);el('p','修订 '+rule.revision+' · '+rule.status+' · '+rule.action,parent).className='muted';if(rule.budget)el('p','每次预算 $'+rule.budget.maxEstimatedCostUsd+' · '+Math.round(rule.budget.maxDurationMs/60000)+' 分钟',parent);if(rule.assistant){const assistant=state.assistants.find(row=>row.id===rule.assistant.id);el('p','助手：'+(assistant?.name??rule.assistant.id)+' · 固定修订 '+rule.assistant.revision,parent);}}
function editSubscription(row,initialRule){
  if(busy||pending())return;sequence++;currentId=row?.id??null;const panel=byId('detail');panel.replaceChildren();let name,enabled,rule,toolkit,account,event,chosen,readConfig,readFields,readFilter;
  const f=form(panel,row?'编辑原订阅':'新增应用事件订阅','保存订阅',()=>{
    const target=state.rules.find(item=>item.id===rule.value);if(!target||target.status!=='scheduled')throw new Error('选择当前已安排的 webhook 事件任务。');
    if(!row&&!chosen)throw new Error('先读取应用目录并选择事件。');
    const spec={routineId:target.id,routineRevision:target.revision,toolkit:row?.spec.toolkit??toolkit.value.trim(),slug:row?.spec.slug??chosen.event,connectedAccountId:row?.spec.connectedAccountId??account.value.trim(),config:row?.spec.config??readConfig(),fields:readFields()};
    const filter=readFilter();if(Object.keys(filter).length)spec.payloadFilter=filter;
    return mutate('/subscriptions',{...(row?{id:row.id,revision:row.revision}:{}),name:name.value.trim(),enabled:enabled.checked,spec},'保存订阅');
  });
  name=input(f.content,'订阅名称',row?.name??'');name.required=true;name.maxLength=80;enabled=check(f.content,'启用：保存后自动维护订阅并接收事件',!!row?.enabled);
  rule=select(f.content,'原生事件任务',[{id:'',label:'选择任务'},...state.rules.filter(item=>item.status==='scheduled').map(item=>({id:item.id,label:item.objective.slice(0,80)+' · 修订 '+item.revision}))],row?.spec.routineId??initialRule??'');rule.required=true;
  const summary=el('div',undefined,f.content);ruleSummary(state.rules.find(item=>item.id===rule.value),summary);rule.addEventListener('change',()=>ruleSummary(state.rules.find(item=>item.id===rule.value),summary));
  if(row){el('p','固定来源：'+row.spec.toolkit+' / '+row.spec.slug+' / '+row.spec.connectedAccountId,f.content);el('pre',JSON.stringify(row.spec.config,null,2),details(f.content,'原服务设置'));el('p','更换应用、账号或服务设置时，新建替代订阅并明确撤销旧绑定。',f.content).className='muted';}
  else{
    toolkit=input(f.content,'应用名');toolkit.placeholder='gmail / slack / googlecalendar / github';toolkit.required=true;toolkit.pattern='[a-z][a-z0-9_-]{0,63}';
    account=select(f.content,'已连接账户',[{id:'',label:'先读取应用目录'}]);account.required=true;
    const catalog=el('div',undefined,f.content);let catalogVersion=0;
    button(f.content,'读取应用事件目录',async()=>{const app=toolkit.value.trim();if(!/^[a-z][a-z0-9_-]{0,63}$/.test(app))throw new Error('填写一个应用名。');const version=++catalogVersion,result=await api('/catalog?apps='+encodeURIComponent(app));if(version!==catalogVersion||toolkit.value.trim()!==app)return;
      catalog.replaceChildren();const connection=result[app]?.connection,accounts=connection?.accounts.filter(row=>/^active$/i.test(row.status))??[];account.replaceChildren();for(const row of [{id:'',alias:'选择已连接账户'},...accounts]){const option=el('option',row.alias?row.alias+(row.id?' · '+row.id:''):row.id,account);option.value=row.id;}if(accounts.length===1)account.value=accounts[0].id;el('p','账户状态：'+(connection?.status||'尚未取得'),catalog).className='muted';if(!accounts.length)el('p','此应用没有可用的已连接账户。先在原应用服务完成连接，再读取目录。',catalog).className='error';
      const types=result[app]?.types??[];if(result[app]?.error)el('p',result[app].error,catalog).className='error';if(!types.length){chosen=undefined;el('p','此应用暂无可用事件。',catalog);return;}
      event=select(catalog,'发生的事件',types.map(type=>({id:type.event,label:type.name})));const description=el('div',undefined,catalog),settings=el('div',undefined,catalog);
      function choose(){chosen=types.find(type=>type.event===event.value);description.replaceChildren();settings.replaceChildren();el('p',chosen.description,description);el('p',chosen.delivery==='poll'?'由已连接服务轮询接收。':'由已连接服务推送接收。',description).className='muted';readConfig=buildSettings(settings,chosen);if(chosen.filterFields.length)el('p','事件字段参考：'+chosen.filterFields.join('、'),description).className='muted';}
      event.addEventListener('change',choose);choose();
    });
    toolkit.addEventListener('input',()=>{chosen=undefined;catalogVersion++;catalog.replaceChildren();account.replaceChildren();const option=el('option','先读取此应用目录',account);option.value='';});
    el('p','账号连接和凭据继续使用已配置的应用服务；此处只填写事件设置。',f.content).className='muted';
  }
  readFields=pairs(f.content,'交给任务的字段',row?.spec.fields,32,'fields');readFilter=pairs(f.content,'接收过滤条件',row?.spec.payloadFilter,10,'filters');lock();
}
function createRule(){
  if(busy||pending())return;sequence++;currentId=null;const panel=byId('detail');panel.replaceChildren();let action,assistant,objective,cost,minutes,equals;
  const f=form(panel,'创建原生事件任务','保存事件任务',()=>{const body={requestId:crypto.randomUUID(),action:action.value,objective:objective.value.trim(),equals:JSON.parse(equals.value)};if(body.action==='task'){body.budget={maxEstimatedCostUsd:Number(cost.value),maxDurationMs:Number(minutes.value)*60000};if(assistant.value){const row=state.assistants.find(row=>row.id===assistant.value);body.assistant={id:row.id,revision:row.revision};}}return send({kind:'rule',path:'/rules',body,title:'创建事件任务'});});
  action=select(f.content,'事件到达后',[{id:'task',label:'交给助手完成任务'},{id:'notify',label:'只发通知'}]);objective=input(f.content,'任务要求或通知内容','',true);objective.required=true;objective.maxLength=16000;
  equals=input(f.content,'精确匹配的交付字段（JSON 对象，至少一项）','',true);equals.required=true;equals.placeholder='{"objectId":"所选对象"}';el('p','随后在订阅的“交给任务的字段”中映射这些名称。只接收来源与这些字段都匹配的事件。',f.content).className='muted';
  const settings=el('div',undefined,f.content);assistant=select(settings,'当前项目助手',[{id:'',label:'项目默认助手'},...state.assistants.map(row=>({id:row.id,label:row.name+' · 修订 '+row.revision}))]);
  cost=input(settings,'每次预算（美元）','0.5');cost.type='number';cost.min='0.001';cost.max='1000';cost.step='0.001';minutes=input(settings,'每次最长运行（分钟）','10');minutes.type='number';minutes.min='1';minutes.max='1440';minutes.step='1';
  function mode(){settings.hidden=action.value!=='task';cost.required=minutes.required=action.value==='task';}action.addEventListener('change',mode);mode();
  el('p','创建时不执行任务；启用并绑定订阅后，事件沿原生例行任务和逐次动作审批受理。',f.content).className='muted';lock();
}
async function inspectInventory(row,parent){
  if(busy||pending())return;const version=sequence;busy=true;lock();try{const inventory=await api('/inventory');if(version!==sequence)return;parent.replaceChildren();
    if(inventory.remoteError)el('p',inventory.remoteError,parent).className='error';el('p',inventory.usage.eventsToday===null||inventory.limits.eventsPerDay===null?'此直连服务未提供独立事件配额计数。':'服务用量：'+inventory.usage.eventsToday+' / '+inventory.limits.eventsPerDay+' 次事件',parent);
    const candidates=row?inventory.triggers.filter(item=>item.slug===row.spec.slug&&item.toolkit===row.spec.toolkit&&item.connectedAccountId===row.spec.connectedAccountId):inventory.triggers;
    if(!candidates.length)el('p','没有对应的已登记远端身份；未知创建结果继续保留，不自动重复创建。',parent);
    for(const binding of candidates){const box=details(parent,binding.toolkit+' / '+binding.slug+' / '+binding.triggerId);el('p','账号 '+binding.connectedAccountId+' · '+(binding.remote?.state??'远端状态未确认'),box);el('pre',JSON.stringify(binding.remote?.config??{},null,2),box);
      if(row&&!row.remoteId&&binding.remote&&binding.remote.state!=='missing'){
        let confirmed;const f=form(box,'接回原远端订阅','确认采用此绑定',()=>{if(!confirmed.checked)return;return mutate('/subscriptions/'+row.id+'/adopt',{revision:row.revision,remoteId:binding.triggerId,bindingHash:binding.bindingHash},'采用原订阅身份');});
        confirmed=check(f.content,'已核对原应用、账户和设置');confirmed.required=true;
      }
    }
    if(!row&&inventory.unbound?.length)el('p','另有 '+inventory.unbound.length+' 项未绑定远端身份；此处不自动接管。',parent).className='muted';
  }finally{busy=false;lock();}}
async function openSubscription(id){
  if(busy)return;const version=++sequence;currentId=id;const row=await api('/subscriptions/'+id);if(version!==sequence)return;
  const panel=byId('detail');panel.replaceChildren();el('h2',row.name,panel);el('p',statuses[row.state]+' · 修订 '+row.revision,panel);el('p','接收 '+row.received+' · 过滤 '+row.filtered+(row.lastEventAt?' · 最近事件 '+new Date(row.lastEventAt).toLocaleString():''),panel).className='muted';
  el('p','本地任务 '+row.spec.routineId+' · 固定修订 '+row.spec.routineRevision,panel);el('p',row.spec.toolkit+' / '+row.spec.slug+' / '+row.spec.connectedAccountId,panel);if(row.problem)el('p',row.problem,panel).className='error';
  const rule=state.rules.find(item=>item.id===row.spec.routineId);if(rule){ruleSummary(rule,el('div',undefined,panel));if(rule.lastOccurrence)el('pre',JSON.stringify(rule.lastOccurrence,null,2),details(panel,'原生任务最近记录'));}
  if(!row.currentBroker){el('p','此订阅属于原服务配置。恢复原连接后再管理，不向另一服务发送旧身份。',panel);return;}
  if(!row.remoteId&&(row.creating||row.state==='unknown')){const inventory=details(panel,'核对登记结果并接回原身份'),content=el('div',undefined,inventory);button(inventory,'读取对应远端清单',()=>inspectInventory(row,content));}
  if(row.deleted){el('p','本机绑定已撤销；远端删除由原维护流程确认。未知身份先核对接回，再撤销远端，历史回执保留。',panel);lock();return;}
  const actions=el('div',undefined,panel);actions.className='actions';
  if(rule?.status==='scheduled')button(actions,'编辑并选择当前任务修订',()=>editSubscription(row));
  button(actions,row.enabled?'暂停接收':'恢复接收',()=>{if(!row.enabled&&(!rule||rule.status!=='scheduled'||rule.revision!==row.spec.routineRevision))throw new Error('先编辑订阅并选择当前已安排任务的修订。');return mutate('/subscriptions/'+row.id+'/enabled',{revision:row.revision,enabled:!row.enabled},row.enabled?'暂停订阅':'恢复订阅');});
  const removal=details(panel,'撤销订阅');let acknowledged;const remove=form(removal,'撤销当前绑定','确认撤销',()=>{if(!acknowledged.checked)return;return mutate('/subscriptions/'+row.id+'/remove',{revision:row.revision},'撤销订阅');});acknowledged=check(remove.content,'停止后续接收并撤销此绑定，保留任务和历史');acknowledged.required=true;
  lock();
}
async function refresh(reopen=false){if(busy)return;const version=++sequence,next=await api('/state');if(version!==sequence)return;state=next;storageKey='kada-subscription-intent:'+state.workspace;byId('project').textContent='本机事件管理 · 任务选择项目：'+state.workspace+(state.configured?'':' · 尚未配置应用事件服务');byId('provider').textContent=state.source==='composio-direct'?'Composio 直连 · 项目回调地址：'+state.callbackUrl+'。需在自己的 Composio 项目中配置此地址和对应签名密钥。':state.source==='broker'?'使用已配置的应用事件服务。':'';if(state.problem)notice(state.problem,true);showPending();
  const nav=byId('subscriptions');nav.replaceChildren();for(const row of state.subscriptions)button(nav,row.name+' · '+(statuses[row.state]??row.state),()=>openSubscription(row.id));if(!state.subscriptions.length)el('p','暂无订阅。',nav);if(reopen&&currentId)await openSubscription(currentId);}
byId('reload').addEventListener('click',()=>refresh(true).catch(error=>notice(error.message,true)));byId('new').addEventListener('click',()=>editSubscription());byId('rule').addEventListener('click',createRule);
byId('inventory').addEventListener('click',()=>{if(busy||pending())return;sequence++;currentId=null;const panel=byId('detail');panel.replaceChildren();el('h2','当前服务远端清单',panel);inspectInventory(undefined,panel).catch(error=>notice(error.message,true));});
byId('sync').addEventListener('submit',async event=>{event.preventDefault();if(busy||pending()||!byId('sync-confirm').checked)return;busy=true;lock();notice('正在维护当前服务订阅并接收事件…');try{await api('/sync',{});notice('本轮同步已返回；各订阅状态以原维护记录为准。');}catch(error){notice(error.message,true);}finally{busy=false;byId('sync-confirm').checked=false;await refresh(true).catch(error=>notice(error.message,true));lock();}});
(async()=>{if(location.hash){const ticket=location.hash.slice(1);history.replaceState(null,'',location.pathname);const session=await api('/session',{ticket});token=session.token;sessionStorage.setItem('kada-subscriptions',token);}if(!token)throw new Error('请从原工作台重新打开应用事件订阅。');await refresh();})().catch(error=>notice(error.message,true));
`;
