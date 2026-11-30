import { kadaWebTheme } from './web-theme.js';

export function templateInstallDocument(owner: boolean, nonce: string) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>模板安装 · Kada</title>
<style>${kadaWebTheme}main{max-width:1080px;margin:auto;padding:20px}h1{font-size:1.4rem}h2{font-size:1.15rem}.layout{display:grid;grid-template-columns:minmax(210px,300px) minmax(0,1fr);gap:20px}nav{display:grid;align-content:start;gap:8px}nav button{text-align:left;white-space:normal;overflow-wrap:anywhere}section,form{min-width:0}label{display:grid;gap:6px;margin:10px 0}input:not([type=checkbox]),textarea{width:100%;box-sizing:border-box}textarea{min-height:8rem}fieldset,details{min-width:0;border:1px solid var(--line);border-radius:var(--control-radius);padding:12px;margin:12px 0}legend{padding:0 5px}.actions{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0}.check{display:flex;gap:8px;align-items:start}.muted{color:var(--muted)}pre{white-space:pre-wrap;overflow-wrap:anywhere}.error{color:#a2342d}[hidden]{display:none!important}button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}@media(max-width:720px){main{padding:14px}.layout{grid-template-columns:minmax(0,1fr)}nav{max-height:220px;overflow:auto}input,textarea{font-size:16px}}</style></head>
<body class="kada-desktop"><main class="kada-window"><header class="kada-titlebar"><h1>${owner ? '模板安装与版本' : '共享模板与安装请求'}</h1><p id="project" class="muted"></p></header>
<p id="notice" role="status" aria-live="polite"></p><div class="actions"><button id="reload" type="button">刷新列表</button>${owner ? '' : '<a href="/remote">返回会话</a>'}</div>
<div class="layout"><nav id="catalog" aria-label="模板与安装请求"></nav><section id="detail"><p class="muted">${owner ? '选择请求后，确认当前项目、助手工具和每次任务预算。' : '选择一个共享模板申请安装，或查看原请求结果。'}</p></section></div></main>
<script nonce="${nonce}">const OWNER=${owner};${templateInstallScript}</script></body></html>`;
}

const templateInstallScript = String.raw`
'use strict';
const byId=id=>document.getElementById(id), labels={agents:'助手',skills:'Skills',playbooks:'作业说明',rooms:'团队',routines:'定时任务',connections:'连接槽',presets:'Preset'};
const sessionKey='kada-template-installs', prefix=OWNER?'/template-installs':'/remote/api';
let token=sessionStorage.getItem(OWNER?sessionKey:'kada-device-token')||'', state, identity, openVersion=0, busy=false;
function el(tag,text,parent){const item=document.createElement(tag);if(text!==undefined)item.textContent=text;if(parent)parent.append(item);return item;}
function notice(text,error=false){byId('notice').textContent=text;byId('notice').classList.toggle('error',error);}
function button(parent,text,run){const item=el('button',text,parent);item.type='button';item.addEventListener('click',()=>Promise.resolve().then(run).catch(error=>notice(error.message,true)));return item;}
function input(parent,label,value,type='text'){const wrap=el('label',label,parent),item=el(type==='textarea'?'textarea':'input',undefined,wrap);if(type!=='textarea')item.type=type;item.value=value??'';return item;}
function check(parent,label,checked=false){const wrap=el('label',undefined,parent);wrap.className='check';const item=el('input',undefined,wrap);item.type='checkbox';item.checked=checked;el('span',label,wrap);return item;}
function group(parent,title){const box=el('fieldset',undefined,parent);el('legend',title,box);return box;}
function draft(key){const saved=sessionStorage.getItem(key);return saved?JSON.parse(saved):null;}
function status(row){return ({pending:'等待宿主批准',approved:'已批准，安装未完成',installed:'已安装',declined:'已拒绝',cancelled:'已取消'})[row.status]||row.status;}
async function api(path,body){
  const response=await fetch(prefix+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(35000)});
  const value=await response.json();if(!response.ok){const error=new Error(value.error||'操作未完成');error.status=response.status;throw error;}return value;
}
function showResult(row,parent){
  el('h2',row.name+' · '+row.release,parent);el('p',status(row),parent);el('p','请求 '+row.id,parent).className='muted';
  el('p',Object.entries(row.selection).filter(([,keys])=>keys.length).map(([kind,keys])=>labels[kind]+' '+keys.length).join(' · '),parent);
  if(row.error)el('p',row.error,parent).className='error';
  if(row.result){for(const assistant of row.result.assistants)el('p','已创建助手：'+assistant.name,parent);el('p','团队 '+row.result.rooms.length+' · 任务 '+row.result.routines.length+' · Skills '+row.result.skills.length+' · 连接槽 '+row.result.connections.length,parent);el('p','任务保留暂停，连接首次登记禁用。新实例的使用权限由宿主在原共享入口设置。',parent).className='muted';}
}
async function refresh(){
  if(busy)return;
  if(OWNER){state=await api('/state');byId('project').textContent='安装到当前项目：'+state.workspace;}
  else{identity=await api('/session');if(!identity.templateInstalls)throw new Error('此宿主尚未提供模板安装请求。');const [templates,requests]=await Promise.all([api('/shared-templates'),api('/template-install-requests')]);state={templates,requests};byId('project').textContent=identity.accountId+' / '+identity.deviceId;}
  const nav=byId('catalog');nav.replaceChildren();
  if(!OWNER){el('h2','可申请的模板',nav);for(const row of state.templates)button(nav,row.name+' · '+row.release,()=>openTemplate(row.slug));if(!state.templates.length)el('p','尚未共享模板。',nav);}
  el('h2',OWNER?'安装请求':'我的安装请求',nav);for(const row of state.requests)button(nav,row.name+' · '+status(row),()=>openRequest(row.id));
  if(!state.requests.length)el('p','暂无安装请求。',nav);
  if(OWNER){el('h2','已安装模板版本',nav);for(const row of state.installed??[])if(row.status==='complete')button(nav,row.slug+' · '+row.requestId,()=>openVersions(row.requestId));if(!(state.installed??[]).some(row=>row.status==='complete'))el('p','当前项目暂无已完成的模板安装。',nav);}
}
async function openTemplate(slug){
  if(busy)return;const version=++openVersion,source=await api('/shared-templates/'+encodeURIComponent(slug));if(version!==openVersion)return;
  const panel=byId('detail');panel.replaceChildren();el('h2',source.name+' · '+source.release,panel);el('p',source.summary,panel);
  if(!source.canRequestInstall){el('p','此模板仅授予目录查看权限；申请安装还需当前模板文件权限。',panel);return;}
  const pkg=source.document.package,form=el('form',undefined,panel),fields=el('fieldset',undefined,form),choices={};
  const key='kada-template-request:'+identity.pairingId+':'+slug+':'+source.digest,saved=draft(key);
  for(const [kind,title]of Object.entries(labels)){
    const rows=kind==='skills'?pkg.skills?.entries??[]:pkg[kind]??[];if(!rows.length)continue;
    const box=group(fields,title);choices[kind]=rows.map(row=>{const key=kind==='skills'?row.name:row.key;return{key,input:check(box,row.name||row.label||key,saved?.selection[kind]?.includes(key))};});
  }
  el('p','团队、任务和 Preset 的来源依赖会一起列入请求，由宿主确认项目、工具与预算。',fields).className='muted';
  const submit=el('button',saved?'重试原请求':'申请安装',form);submit.type='submit';
  if(saved)fields.disabled=true;
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(busy)return;
    const selection=Object.fromEntries(Object.keys(labels).map(kind=>[kind,(choices[kind]??[]).filter(row=>row.input.checked).map(row=>row.key)]));
    if(!Object.values(selection).some(rows=>rows.length)){notice('请选择至少一项模板内容。',true);return;}
    const pending=draft(key)??{requestId:crypto.randomUUID(),digest:source.digest,selection};sessionStorage.setItem(key,JSON.stringify(pending));fields.disabled=true;submit.disabled=true;busy=true;
    try{const row=await api('/shared-templates/'+encodeURIComponent(slug)+'/install-requests',pending);sessionStorage.removeItem(key);panel.replaceChildren();showResult(row,panel);notice('安装请求已提交，等待本机宿主批准。');}
    catch(error){notice(error.message,true);if(error.status&&error.status<500){sessionStorage.removeItem(key);fields.disabled=false;submit.textContent='申请安装';}else submit.textContent='重试原请求';}
    finally{busy=false;submit.disabled=false;await refresh().catch(error=>notice(error.message,true));}
  });
}
function skillChoice(parent,nameInput,sourceName){
  const allow=check(parent,'允许更新同名已有 Skill 的当前版本');
  return()=>{const name=nameInput?nameInput.value.trim():sourceName,current=state.skills.find(row=>row.name===name);
    if(current?.currentVersion&&!allow.checked)throw new Error('请明确选择是否更新已有 Skill：'+name);
    return{name,...(current?.currentVersion?{expectedVersion:current.currentVersion}:{})};};
}
function buildOwnerForm(view,parent){
  const row=view.request,pkg=view.source.document.package,form=el('form',undefined,parent),fields=el('fieldset',undefined,form),readers=[];
  const plan={agents:[],skills:[],playbooks:[],rooms:[],routines:[],connections:[],presets:[]};
  el('p','本次仅安装所列来源内容；定时任务保持暂停，连接首次登记禁用。',fields).className='muted';
  for(const kind of ['agents','presets'])for(const key of row.selection[kind]){
    const source=pkg[kind].find(item=>item.key===key),profile=kind==='presets'?source.bot:source,box=group(fields,labels[kind]+'：'+source.name);
    const name=input(box,'新助手名称',profile.name||source.name),tools=input(box,'允许工具（逗号分隔）','read');
    const details=el('details',undefined,box);el('summary','调整本次人设与简介',details);
    const description=input(details,'简介',profile.description??source.description??''),instructions=input(details,'人设说明',kind==='presets'?profile.soul:source.soul,'textarea');
    name.required=true;name.maxLength=80;description.maxLength=1000;instructions.required=true;
    readers.push(()=>{if(!instructions.value.trim())throw new Error('请填写助手人设：'+name.value);
      const body={key,name:name.value.trim(),tools:tools.value.split(',').map(value=>value.trim()).filter(Boolean),skills:source.skills??[],playbooks:source.playbooks??[]};
      if(description.value!==(profile.description??source.description??''))body.description=description.value;
      if(instructions.value!==(profile.soul??''))body.instructions=instructions.value;
      plan[kind].push(body);});
  }
  for(const name of row.selection.skills){const box=group(fields,'Skill：'+name),read=skillChoice(box,null,name);readers.push(()=>plan.skills.push(read()));}
  for(const key of row.selection.playbooks){const source=pkg.playbooks.find(row=>row.key===key),box=group(fields,'作业说明：'+source.name);
    const name=input(box,'安装为 Skill 名称',key.replace(/_+/g,'-').replace(/-+/g,'-').replace(/-$/,'')),read=skillChoice(box,name);name.required=true;
    readers.push(()=>plan.playbooks.push({key,...read()}));}
  for(const key of row.selection.rooms){const source=pkg.rooms.find(row=>row.key===key),box=group(fields,'来源团队：'+source.name),title=input(box,'团队名称',source.name);title.required=true;readers.push(()=>plan.rooms.push({key,title:title.value.trim()}));}
  for(const key of row.selection.connections){const source=pkg.connections.find(row=>row.key===key),box=group(fields,'禁用连接槽：'+source.label),id=input(box,'本机连接名称',key.replaceAll('_','-'));
    el('p',source.mcp.transport+' · '+source.mcp.url,box);const refs=source.mcp.valueNames.map(name=>({name,input:input(box,name+' 对应的环境变量名','')}));
    id.required=true;refs.forEach(row=>row.input.required=true);readers.push(()=>plan.connections.push({key,id:id.value.trim(),headers:Object.fromEntries(refs.map(row=>[row.name,row.input.value.trim()]))}));}
  for(const key of row.selection.routines){const source=pkg.routines.find(row=>row.key===key),box=group(fields,'暂停任务：'+source.name);
    el('p','安排：'+JSON.stringify(source.schedule)+'；安装到此电脑并保持暂停。',box);
    const zone=input(box,'IANA 时区',source.schedule.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone),cost=input(box,'每次预算（美元）','0.5','number'),minutes=input(box,'每次时长（分钟）',source.durationMinutes,'number');
    cost.min='0.001';cost.step='0.001';cost.required=true;minutes.min='1';minutes.step='1';minutes.required=true;
    readers.push(()=>plan.routines.push({key,runOn:'local',timeZone:zone.value.trim(),overlapPolicy:'skip',budget:{maxEstimatedCostUsd:Number(cost.value),maxDurationMs:Number(minutes.value)*60000}}));}
  const approve=el('button','批准一次并安装到当前项目',form);approve.type='submit';
  form.addEventListener('submit',async event=>{event.preventDefault();if(busy)return;
    try{for(const kind of Object.keys(plan))plan[kind]=[];readers.forEach(read=>read());await decide(view,{revision:row.revision,requestId:crypto.randomUUID(),action:'approve',plan},fields,approve);}
    catch(error){notice(error.message,true);}});
}
async function decide(view,body,fields,control){
  if(busy)return;
  const key='kada-template-decision:'+state.workspace+':'+view.request.id,prior=draft(key);
  if(prior){const {requestId:oldId,...originalIntent}=prior,{requestId:newId,...nextIntent}=body;if(JSON.stringify(originalIntent)!==JSON.stringify(nextIntent))throw new Error('原决定结果尚未确认，请先重试原决定。');}
  const original=prior??body;
  sessionStorage.setItem(key,JSON.stringify(original));if(fields)fields.disabled=true;control.disabled=true;busy=true;notice('正在处理原安装请求…');
  try{const result=await api('/requests/'+view.request.id+'/decision',original);sessionStorage.removeItem(key);byId('detail').replaceChildren();showResult(result,byId('detail'));notice(result.status==='installed'?'安装已记录，任务和连接保留原授权状态。':'决定已保存。');}
  catch(error){notice(error.message,true);try{const current=await api('/requests/'+view.request.id);
      if(current.request.decision||current.request.status!=='pending'){sessionStorage.removeItem(key);busy=false;await openRequest(view.request.id);}
      else if(error.status&&error.status<500){sessionStorage.removeItem(key);if(fields)fields.disabled=false;}
    }catch(readError){notice('结果尚未确认，请按原请求重试。'+readError.message,true);}
    control.textContent='重试原决定';}
  finally{busy=false;control.disabled=false;await refresh().catch(error=>notice(error.message,true));}
}
async function openRequest(id){
  if(busy)return;const version=++openVersion,view=await api(OWNER?'/requests/'+id:'/template-install-requests/'+id);if(version!==openVersion)return;
  const row=OWNER?view.request:view,panel=byId('detail');panel.replaceChildren();showResult(row,panel);
  if(!OWNER){if(row.status==='pending'){let pending;button(panel,'取消此待批准请求',async()=>{if(busy)return;pending??={revision:row.revision,requestId:crypto.randomUUID()};busy=true;
      try{const result=await api('/template-install-requests/'+id+'/cancel',pending);panel.replaceChildren();showResult(result,panel);notice('请求已取消。');}finally{busy=false;await refresh();}});}return;}
  el('p','申请人：'+row.peer.accountId+' / '+row.peer.deviceId,panel);
  const key='kada-template-decision:'+state.workspace+':'+id,pending=draft(key);
  if(row.status==='approved'){
    el('p','沿已批准的项目、工具与预算继续；已经创建或后来修改的配置保留。',panel);
    if(!view.sourceChanged){const {workspace,requestId,digest,...plan}=row.approvedPlan;
      const control=button(panel,'继续原安装',()=>decide(view,{revision:row.decision.revision,requestId:row.decision.requestId,action:'approve',plan},null,control));}
    else el('p','来源版本已变化或撤回；原请求保留，当前不能继续安装。',panel);return;
  }
  if(row.status!=='pending')return;
  if(pending){el('p','上一笔决定结果尚未确认，先按原内容重试。',panel);const control=button(panel,'重试原决定',()=>decide(view,pending,null,control));return;}
  const decline=button(panel,'拒绝请求',()=>decide(view,{revision:row.revision,requestId:crypto.randomUUID(),action:'decline'},null,decline));
  if(view.sourceChanged){el('p','原模板版本已变化或撤回，请拒绝旧请求并重新申请。',panel);return;}
  buildOwnerForm(view,panel);
}
function versionKey(installation){return 'kada-template-version:'+state.workspace+':'+installation;}
async function applyVersion(installation,body){
  if(busy)return;const key=versionKey(installation),saved=draft(key);
  if(saved&&JSON.stringify(saved)!==JSON.stringify(body))throw new Error('请先处理原版本操作的未知结果。');
  sessionStorage.setItem(key,JSON.stringify(body));busy=true;notice('正在按原版本计划写入…');
  try{const result=await api('/versions/'+encodeURIComponent(installation)+'/apply',body);sessionStorage.removeItem(key);notice('版本操作已记录：'+result.status);}
  catch(error){notice(error.message,true);try{const history=await api('/versions/'+encodeURIComponent(installation)),known=history.operations.find(row=>row.requestId===body.requestId);
      if(known&&known.status!=='pending'||!known&&error.status&&error.status<500)sessionStorage.removeItem(key);
    }catch(readError){notice('原操作结果尚未确认，保留原计划。'+readError.message,true);}}
  finally{busy=false;await openVersions(installation).catch(error=>notice(error.message,true));}
}
function renderVersionChanges(preview,parent,force,onChange){
  el('h3','本次写入',parent);if(!preview.changes.length)el('p','没有需要改写的原生字段。',parent);
  for(const step of preview.changes){const box=el('details',undefined,parent);el('summary',step.item+' · '+({connection:'连接配置',role:'助手字段',skill:'Skill 版本',room:'团队',workflow:'流程版本引用',routine:'日程'})[step.kind],box);
    if(step.kind==='connection'){el('p','原连接 '+step.id+' · 修订 '+step.before.revision,box);el('pre','原配置：\n'+JSON.stringify(step.before.definition,null,2)+'\n目标配置：\n'+JSON.stringify(step.definition,null,2),box);el('p','保持停用，工具须在原 MCP 管理页重新审阅；现有逐动作审批要求保留。此处仅映射环境变量名称，不读取凭据值。',box);}
    else if(step.kind==='skill')el('pre',(step.added?'新增依赖：'+step.name:'原版本 '+step.beforeVersion)+'\n目标版本 '+step.version+'\n'+(step.added?'按所列助手绑定导入；原同名 Skill 不覆盖':'禁用状态保留'),box);
    else if(step.kind==='role'){for(const [field,value]of Object.entries(step.patch)){el('h4',field,box);el('pre','原值：\n'+(typeof step.before[field]==='string'?step.before[field]:JSON.stringify(step.before[field]))+'\n目标值：\n'+(typeof value==='string'?value:JSON.stringify(value)),box);}}
    else if(step.kind==='room'){if(step.title!==undefined)el('p',step.before.title+' → '+step.title,box);if(step.members)el('pre','成员修订：'+JSON.stringify(step.members.map(({roleItem,...member})=>member),null,2),box);el('p','原成员名单及工具、模型、浏览器和应用访问范围保留；已有权限只能收窄。',box);}
    else if(step.kind==='workflow'){el('p',step.before.title+' · 原流程版本 '+step.before.revision+' · 原团队版本 '+step.before.roomRevision,box);el('p','保留 '+step.before.stepCount+' 个节点的流程正文，仅同步团队版本引用。',box);el('p','依赖团队：'+step.roomItem,box);el('pre','正文摘要：'+step.before.contentHash,box);}
    else{if(step.linkOnly)el('p','此任务只同步流程与团队引用，不纳入模板管理。',box);if(step.workflowItem)el('p','采用本次迁移后的流程版本；原输入与执行预算保留。',box);el('p',step.beforeStatus==='paused'?'此任务保持暂停。':'此任务保持已安排状态，按原预算执行。',box);el('pre',JSON.stringify(step.patch,null,2),box);if(step.targetAccess){el('p','目标助手：'+step.targetAccess.name+' · '+(step.targetAccess.model?step.targetAccess.model.provider+'/'+step.targetAccess.model.modelId:'项目默认模型'),box);el('p','当前工具：'+step.targetAccess.tools.join(', '),box);if(step.targetAccess.browserProfile)el('p','浏览器配置：'+step.targetAccess.browserProfile,box);}}
  }
  el('h3','保留与未采用',parent);if(!preview.kept.length)el('p','没有额外保留项。',parent);
  const offered=new Set();for(const row of preview.kept){el('p',row.item+' · '+row.reason,parent);
    if(/^(?:(?:agent|preset):[a-z0-9_-]+:(?:name|description|instructions|skills)|room:[a-z0-9_-]+:title|team:title|routine:[a-z0-9_-]+:(?:objective|schedule)|connection:[a-z][a-z0-9_-]{0,27}:definition)$/.test(row.item)&&!offered.has(row.item)){
      offered.add(row.item);const control=check(parent,'明确采用来源值：'+row.item+'（仍受原生限制）',force.has(row.item));control.addEventListener('change',()=>{if(control.checked)force.add(row.item);else force.delete(row.item);onChange();});}
  }
}
async function openVersions(installation){
  if(!OWNER||busy)return;const version=++openVersion,history=await api('/versions/'+encodeURIComponent(installation));if(version!==openVersion)return;
  const panel=byId('detail');panel.replaceChildren();el('h2','已安装模板版本',panel);el('p',history.source.slug+' · '+history.source.release,panel);el('p','原安装：'+installation,panel).className='muted';
  const key=versionKey(installation),saved=draft(key),known=saved?history.operations.find(row=>row.requestId===saved.requestId):null;
  if(known&&known.status!=='pending')sessionStorage.removeItem(key);
  const log=el('details',undefined,panel);el('summary','版次历史（'+history.operations.length+'）',log);for(const operation of [...history.operations].reverse()){
    el('p',operation.direction+' · '+operation.status+' · '+operation.source.release+' · 已写入 '+operation.changed.length+' 项',log);if(operation.error)el('p',operation.error,log).className='error';
    if(operation.unknown.length)el('p','未知结果保留：'+operation.unknown.join(', '),log);
  }
  if(history.pending){const operation=await api('/versions/'+encodeURIComponent(installation)+'/operations/'+history.pending);if(version!==openVersion)return;
    el('h3','继续原操作',panel);el('p','原计划、修订和请求 ID 保留，重试不会另起操作。',panel);if(operation.error)el('p',operation.error,panel).className='error';
    button(panel,'继续原版本操作',()=>applyVersion(installation,operation.input));
    button(panel,'停止继续，保留已写入部分',async()=>{if(busy)return;busy=true;try{await api('/versions/'+encodeURIComponent(installation)+'/cancel',{operationId:history.pending,revision:history.revision});sessionStorage.removeItem(key);notice('待续操作已停止，已写入和未知结果保留。');}finally{busy=false;await openVersions(installation);}});return;
  }
  if(saved&&!known){el('p','上一次请求结果未知，先按原计划重试。',panel);button(panel,'重试原版本计划',()=>applyVersion(installation,saved));return;}
  const form=el('form',undefined,panel),fields=el('fieldset',undefined,form),direction=el('select',undefined,el('label','操作',fields));
  for(const [value,label]of [['upgrade','采用模板来源版本'],['rollback','回滚当前版次操作']]){const option=el('option',label,direction);option.value=value;}
  const candidates=(state.catalog??[]).filter(row=>row.id===history.source.packageId),source=el('select',undefined,el('label','同一模板包的来源版本',fields));
  for(const row of candidates){const option=el('option',row.name+' · '+row.release+' · '+row.slug,source);option.value=row.slug;}
  const refresh=check(fields,'同步此前已失配的已安装目标：任务采用当前助手设置，团队保留原访问范围');
  const migrateWorkflows=check(fields,'同步所改团队的已保存流程与任务版本引用（保留流程正文；运行中或排队的团队需先结束工作）');
  const dependencies=el('details',undefined,fields);el('summary','选择新增 Skill / playbook 依赖',dependencies);const dependencyChoices=el('div',undefined,dependencies);let selectedDependencies=[];
  const connections=el('details',undefined,fields);el('summary','选择已安装连接的来源配置',connections);const connectionChoices=el('div',undefined,connections);let selectedConnections=[];
  const zone=input(fields,'来源未标注时区的任务统一使用（留空沿用原任务）','');zone.placeholder=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const previewButton=el('button','预览具体变更',fields);previewButton.type='submit';const changes=el('section',undefined,form),apply=el('button','采用此计划',form);apply.type='button';apply.disabled=true;
  const force=new Set();let accepted=null,sequence=0;
  function invalidate(){accepted=null;apply.disabled=true;sequence++;}
  function renderDependencyChoices(){
    dependencyChoices.replaceChildren();selectedDependencies=[];dependencies.hidden=direction.value==='rollback';if(dependencies.hidden)return;
    const selected=candidates.find(row=>row.slug===source.value),managed=history.managedDependencies??[];
    el('p','只增加明确选中的依赖。预览会列出实际助手绑定；同名本机内容、被移除或禁用的原依赖保留。',dependencyChoices);
    for(const skill of selected?.skills??[]){if(managed.some(row=>row.kind==='skill'&&row.key===skill.name))continue;
      const choice=check(dependencyChoices,'新增 Skill：'+skill.name);choice.addEventListener('change',invalidate);selectedDependencies.push({choice,value:()=>({kind:'skill',key:skill.name})});}
    for(const playbook of selected?.playbooks??[]){if(managed.some(row=>row.kind==='playbook'&&row.key===playbook.key))continue;
      const box=el('div',undefined,dependencyChoices),choice=check(box,'新增 playbook：'+playbook.name),name=input(box,'本机 Skill 名称','playbook-'+playbook.key.replaceAll('_','-'));name.maxLength=64;name.pattern='[a-z0-9]+(?:-[a-z0-9]+)*';name.disabled=true;
      choice.addEventListener('change',()=>{name.disabled=!choice.checked;name.required=choice.checked;invalidate();});name.addEventListener('input',invalidate);selectedDependencies.push({choice,value:()=>({kind:'playbook',key:playbook.key,name:name.value.trim()})});}
    if(!selectedDependencies.length)el('p','此来源没有尚未纳入的 Skill / playbook。',dependencyChoices);
  }
  function renderConnectionChoices(){
    connectionChoices.replaceChildren();selectedConnections=[];connections.hidden=direction.value==='rollback';if(connections.hidden)return;
    const selected=candidates.find(row=>row.slug===source.value),managed=history.connections??[];
    el('p','只迁移原安装的已停用连接。启用中的连接需先在原 MCP 管理页停用，再重新打开此页面。',connectionChoices);
    for(const connection of selected?.connections??[]){const original=managed.find(row=>row.key===connection.key);if(!original)continue;
      const box=el('div',undefined,connectionChoices),choice=check(box,connection.label+' · '+original.id+(original.enabled?'（已启用）':original.current?'（已停用）':'（原配置已被替换或移除）'));
      choice.disabled=original.enabled!==false||!original.current;el('p',connection.transport+' · '+connection.url,box);const headers=[];
      for(const header of connection.valueNames){const ref=Object.entries(original.current?.headers??{}).find(([name])=>name.toLowerCase()===header.toLowerCase())?.[1]??'',field=input(box,header+' 对应的环境变量名',ref);field.pattern='[A-Za-z_][A-Za-z0-9_]*';field.disabled=true;field.addEventListener('input',invalidate);headers.push([header,field]);}
      choice.addEventListener('change',()=>{for(const [,field]of headers){field.disabled=!choice.checked;field.required=choice.checked;}invalidate();});selectedConnections.push({choice,value:()=>({key:connection.key,headers:Object.fromEntries(headers.map(([name,field])=>[name,field.value.trim()]))})});}
    if(!selectedConnections.length)el('p','此来源没有原安装已登记的连接。',connectionChoices);
  }
  for(const control of [direction,source,refresh,migrateWorkflows,zone])control.addEventListener('change',()=>{invalidate();source.disabled=direction.value==='rollback';zone.disabled=direction.value==='rollback';if(control===direction||control===source){renderDependencyChoices();renderConnectionChoices();}});
  renderDependencyChoices();renderConnectionChoices();
  form.addEventListener('submit',async event=>{event.preventDefault();if(busy)return;const requestVersion=++sequence;
    const target={direction:direction.value,force:[...force],...(refresh.checked?{refreshTargets:true}:{}),...(migrateWorkflows.checked?{migrateWorkflows:true}:{})};
    if(target.direction==='upgrade'){const selected=candidates.find(row=>row.slug===source.value);if(!selected){notice('先在原模板库保存同一包的来源版本。',true);return;}target.slug=selected.slug;target.digest=selected.digest;
      const added=selectedDependencies.filter(row=>row.choice.checked).map(row=>row.value());if(added.length)target.dependencies=added;
      const migrated=selectedConnections.filter(row=>row.choice.checked).map(row=>row.value());if(migrated.length)target.connections=migrated;
      if(zone.value.trim())target.timeZones=Object.fromEntries((selected.routines??[]).filter(row=>['daily','interval'].includes(row.schedule.type)).map(row=>[row.key,zone.value.trim()]));}
    previewButton.disabled=true;apply.disabled=true;try{const preview=await api('/versions/'+encodeURIComponent(installation)+'/preview',target);if(version!==openVersion||requestVersion!==sequence)return;
      accepted=preview;changes.replaceChildren();renderVersionChanges(preview,changes,force,invalidate);apply.disabled=false;notice('已列出具体写入和保留项，尚未应用。');
    }catch(error){notice(error.message,true);}finally{previewButton.disabled=false;}});
  apply.addEventListener('click',async()=>{if(!accepted||busy)return;const preview=accepted;fields.disabled=true;apply.disabled=true;
    try{await applyVersion(installation,{...preview.target,requestId:crypto.randomUUID(),revision:preview.revision,previewDigest:preview.previewDigest});}
    catch(error){notice(error.message,true);fields.disabled=false;apply.disabled=false;}});
}
byId('reload').addEventListener('click',()=>refresh().then(()=>notice('列表已刷新。')).catch(error=>notice(error.message,true)));
(async()=>{
  if(OWNER&&location.hash){const response=await fetch(prefix+'/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:location.hash.slice(1)})}),value=await response.json();if(!response.ok)throw new Error(value.error);token=value.token;sessionStorage.setItem(sessionKey,token);history.replaceState(null,'',location.pathname);}
  if(!token)throw new Error(OWNER?'请从当前项目工作台打开模板安装。':'请先返回会话连接此设备。');await refresh();
})().catch(error=>notice(error.message,true));
`;
