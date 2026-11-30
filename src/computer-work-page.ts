import { kadaWebTheme } from './web-theme.js';

export function computerWorkDocument(nonce:string){return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>跨电脑派工 · Kada</title>
<style>${kadaWebTheme}main{max-width:1080px;margin:auto;padding:20px}h1{font-size:1.4rem}.layout{display:grid;grid-template-columns:minmax(200px,300px) minmax(0,1fr);gap:20px}nav{display:grid;align-content:start;gap:8px}nav button{text-align:left;white-space:normal;overflow-wrap:anywhere}section,form,fieldset{min-width:0}fieldset{border:1px solid var(--line);border-radius:var(--control-radius);padding:14px}label{display:grid;gap:7px;margin:12px 0}input,select,textarea{width:100%;box-sizing:border-box}textarea{min-height:9rem}pre{white-space:pre-wrap;overflow-wrap:anywhere}.actions{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0}.muted{color:var(--muted)}.error{color:#a2342d}[hidden]{display:none!important}@media(max-width:720px){main{padding:14px}.layout{grid-template-columns:minmax(0,1fr)}nav{max-height:230px;overflow:auto}input,select,textarea{font-size:16px}}</style></head>
<body class="kada-desktop"><main class="kada-window"><header class="kada-titlebar"><h1>跨电脑派工</h1><p id="project" class="muted"></p></header><p id="notice" role="status" aria-live="polite"></p>
<div class="actions"><button id="reload" type="button">刷新任务</button><button id="compose" type="button">新建派工</button><button id="connections" type="button">电脑连接</button><button id="cloud" type="button" hidden>云电脑</button></div><div class="layout"><nav id="jobs" aria-label="原派工记录"></nav><section id="detail"><p>选择原任务查看投递、执行结果或文件。</p></section></div></main><script nonce="${nonce}">${computerWorkScript}</script></body></html>`;}

const computerWorkScript=String.raw`
'use strict';
const field=id=>document.getElementById(id),prefix='/computer-work',sessionKey='kada-computer-work';
let token=sessionStorage.getItem(sessionKey)||'',state,busy=false,version=0;
function el(tag,text,parent){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(parent)parent.append(node);return node;}
function notice(text,error=false){field('notice').textContent=text;field('notice').classList.toggle('error',error);}
function button(parent,text,run){const node=el('button',text,parent);node.type='button';node.addEventListener('click',()=>Promise.resolve().then(run).catch(error=>notice(error.message,true)));return node;}
function input(parent,label,value,type='text'){const wrap=el('label',label,parent),node=el(type==='textarea'?'textarea':'input',undefined,wrap);if(type!=='textarea')node.type=type;node.value=value??'';return node;}
async function api(path,body){const response=await fetch(prefix+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(45000)});const value=await response.json();if(!response.ok){const error=new Error(value.error||'操作未完成');error.status=response.status;throw error;}return value;}
function label(job){if(job.delivery&&!job.delivery.enabled&&!job.delivery.acknowledged)return '补投已停止 / 待处理';return ({queued:'等待连接或目标空闲',blocked:'原绑定或来源需处理',unknown:'原结果未知',submitted:'目标已接收',settled:'原执行已结束',interrupted:'原提交中断',pending:'等待投递'})[job.state]||job.state;}
function pendingKey(){return 'kada-computer-send:'+state.workspace;}
async function refresh(){if(busy)return;state=await api('/state');field('project').textContent=state.workspace;field('cloud').hidden=!state.cloud;const list=field('jobs');list.replaceChildren();for(const job of [...state.jobs].reverse())button(list,job.computer+' · '+label(job),()=>openJob(job.id));if(!state.jobs.length)el('p','当前项目暂无跨电脑派工。',list);}
async function compose(){
  if(busy)return;version++;const panel=field('detail');panel.replaceChildren();el('h2','选择电脑和原助手',panel);
  const computers=state.computers.filter(row=>row.dispatch),form=el('form',undefined,panel),fields=el('fieldset',undefined,form),select=el('select',undefined,el('label','执行电脑',fields));
  for(const row of computers){const option=el('option',row.name+' · '+row.origin,select);option.value=row.id;}
  const text=input(fields,'任务内容','','textarea');text.required=true;text.maxLength=8000;el('p','离线或繁忙时按原 ID 排队最多 24 小时。目标保留原模型、工具、预算和审批；排队不等于完成。',fields).className='muted';
  const target=el('p','',fields);target.className='muted';function showTarget(){const row=computers.find(row=>row.id===select.value);target.textContent=row?'目标原助手会话：'+row.taskId:'';}select.addEventListener('change',showTarget);showTarget();
  const submit=el('button','保存并投递原任务',form);submit.type='submit';let pending;const raw=sessionStorage.getItem(pendingKey());if(raw){pending=JSON.parse(raw);select.value=pending.computerId;text.value=pending.message;fields.disabled=true;submit.textContent='重试原提交';showTarget();}
  if(!computers.length&&!pending){el('p','先通过原配置和配对入口设置明确的电脑与具名助手。',panel);submit.disabled=true;}
  form.addEventListener('submit',async event=>{event.preventDefault();if(busy)return;const computer=computers.find(row=>row.id===select.value);if(!computer&&!pending){notice('请选择已配置的原电脑与助手。',true);return;}
    pending??={computerId:computer.id,bindingHash:computer.bindingHash,requestId:crypto.randomUUID(),message:text.value.trim()};sessionStorage.setItem(pendingKey(),JSON.stringify(pending));busy=true;fields.disabled=true;submit.disabled=true;
    try{const job=await api('/send',pending);sessionStorage.removeItem(pendingKey());notice('原派工已记录：'+label(job));busy=false;await refresh();await openJob(job.id);}
    catch(error){notice(error.message,true);submit.textContent='重试原提交';try{const fresh=await api('/state'),saved=fresh.jobs.find(row=>!row.sourceTaskId&&row.requestId===pending.requestId);
        if(saved){sessionStorage.removeItem(pendingKey());busy=false;state=fresh;await openJob(saved.id);notice('已找到原请求记录，请按原记录继续。');}
        else if(error.status&&error.status<500){sessionStorage.removeItem(pendingKey());pending=undefined;fields.disabled=false;submit.textContent='保存并投递原任务';}
      }catch(readError){notice('原提交结果尚未确认，请保留原请求重试。'+readError.message,true);}}
    finally{busy=false;submit.disabled=false;}});
}
async function openJob(id,readRemote=false){
  if(busy)return;const opened=++version,job=readRemote?await api('/jobs/'+id):state.jobs.find(job=>job.id===id);if(opened!==version)return;if(!job)throw new Error('请刷新原任务列表。');const panel=field('detail');panel.replaceChildren();el('h2',job.computer,panel);el('p',label(job),panel);el('p','原请求 '+job.requestId,panel).className='muted';el('pre',job.message,panel);
  el('p','目标会话：'+job.targetTaskId+' · 上次记录：'+new Date(job.updatedAt).toLocaleString(),panel).className='muted';
  if(job.problem)el('p',job.problem,panel).className='error';if(job.delivery){el('p','已投递尝试 '+job.delivery.sends+' 次 · 原投递保留期至 '+new Date(job.delivery.expiresAt).toLocaleString(),panel).className='muted';if(job.delivery.waitingFor)el('p','目标原状态：'+job.delivery.waitingFor,panel);}
  const native=state.computers.find(row=>row.id===job.computerId)?.native,portal=native?.verifiedOrigin||job.origin;
  const link=el('a','打开已知的原电脑门户',panel);link.href=portal+'/remote';link.target='_blank';link.rel='noopener noreferrer';
  if(native?.lastRoute==='relay')el('p','最近通过原中继连接；原电脑或已有原生客户端仍负责目标确认与审批。',panel).className='muted';
  const controls=el('div',undefined,panel);controls.className='actions';button(controls,'读取原电脑结果',()=>openJob(id,true));
  if(!job.delivery?.acknowledged&&!['submitted','settled','interrupted'].includes(job.state))button(controls,'继续原请求的投递',()=>delivery(id,'resume'));
  if(job.delivery?.enabled)button(controls,'停止后续补投',()=>delivery(id,'stop'));
  el('p','停止补投不等于取消已发送的远端执行；远端执行控制仍在原电脑的授权入口。',panel).className='muted';
  if(job.result){el('h3','原执行状态：'+job.result.status,panel);el('pre',job.result.summary||'原任务尚无结果正文。',panel);
    if(job.result.status==='completed'&&job.result.current)for(const artifact of job.result.artifacts.filter(row=>row.kind==='file')){
      const form=el('form',undefined,panel),destination=input(form,'收回 '+artifact.name+' 到当前项目相对路径',artifact.name);destination.required=true;const submit=el('button','收回原文件',form);submit.type='submit';
      form.addEventListener('submit',async event=>{event.preventDefault();if(busy)return;busy=true;submit.disabled=true;
        try{const file=await api('/jobs/'+id+'/collect',{artifact:artifact.artifact,destination:destination.value});notice('已记录原文件：'+file.path);}catch(error){notice(error.message,true);}finally{busy=false;submit.disabled=false;}});
    }
  }
  if(job.files.length){el('h3','已收回的文件',panel);job.files.forEach(file=>el('p',file.path,panel));}
}
async function delivery(id,action){if(busy)return;busy=true;try{const job=await api('/jobs/'+id+'/delivery',{action});notice(action==='stop'?'后续补投已停止，已发送结果保留。':'原请求可继续投递。');busy=false;await refresh();await openJob(job.id);}finally{busy=false;}}
async function connections(){
  if(busy)return;version++;const panel=field('detail');panel.replaceChildren();el('h2','原电脑身份与连接',panel);el('p','首次登记使用原 HTTPS 配对；新地址在电脑身份验证通过后才接收加密凭据。登记不增加助手或应用权限。',panel).className='muted';
  for(const computer of state.computers.filter(row=>row.dispatch)){
    const box=el('fieldset',undefined,panel);el('legend',computer.name,box);el('p','原入口：'+computer.origin,box);el('p','原助手：'+computer.taskId,box);
    const native=computer.native;if(native){el('p','固定身份：'+native.identity+' · '+native.status,box);if(native.verifiedOrigin)el('p','已认证直连入口：'+native.verifiedOrigin,box);if(native.advertisedOrigin)el('p','原电脑公布的入口：'+native.advertisedOrigin,box);if(native.relay)el('p','原私有中继：'+native.relay,box);if(native.lastSeenAt)el('p','最近原生响应：'+new Date(native.lastSeenAt).toLocaleString(),box);}
    const actions=el('div',undefined,box);actions.className='actions';
    button(actions,native?.status==='enabled'?'读取原连接':'登记当前配对的加密连接',async()=>{if(busy)return;busy=true;try{
      if(native?.status==='enabled')await api('/computers/'+computer.id);else await api('/computers/'+computer.id+'/enroll',{bindingHash:computer.bindingHash});
      notice('原电脑连接信息已记录。');busy=false;await refresh();await connections();}finally{busy=false;}});
  }
  if(!(state.links??[]).length)return;
  el('h3','已保存的原生配对记录',panel);
  for(const record of state.links){const box=el('fieldset',undefined,panel);el('legend',record.name+' · '+record.identity,box);el('p',record.status+' · 原入口 '+record.origin,box);
    button(box,record.status==='disabled'?'明确启用此原记录':'本机停用此连接',async()=>{if(busy)return;busy=true;try{await api('/links/'+record.id+'/control',{revision:record.revision,action:record.status==='disabled'?'enable':'disable'});notice('本机连接状态已保存；已有远端执行未撤销。');busy=false;await refresh();await connections();}finally{busy=false;}});
    const form=el('form',undefined,box),hint=input(form,'候选 HTTPS 入口（只作提示，仍核对固定身份）','');hint.type='url';hint.required=true;const submit=el('button','保存地址提示',form);submit.type='submit';
    form.addEventListener('submit',async event=>{event.preventDefault();if(busy)return;busy=true;submit.disabled=true;try{await api('/links/'+record.id+'/control',{revision:record.revision,action:'hint',origin:hint.value.trim()});notice('地址提示已记录，尚不等于认证成功。');busy=false;await refresh();await connections();}catch(error){notice(error.message,true);}finally{busy=false;submit.disabled=false;}});
  }
}
field('connections').addEventListener('click',()=>connections().catch(error=>notice(error.message,true)));
field('cloud').addEventListener('click',()=>api('/cloud-link',{}).then(value=>{location.href=value.url;}).catch(error=>notice(error.message,true)));
field('compose').addEventListener('click',()=>compose().catch(error=>notice(error.message,true)));field('reload').addEventListener('click',()=>refresh().then(()=>notice('任务列表已读取。')).catch(error=>notice(error.message,true)));
(async()=>{if(location.hash){const response=await fetch(prefix+'/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:location.hash.slice(1)})}),value=await response.json();if(!response.ok)throw new Error(value.error);token=value.token;sessionStorage.setItem(sessionKey,token);history.replaceState(null,'',location.pathname);}if(!token)throw new Error('请从原项目工作台打开跨电脑派工。');await refresh();})().catch(error=>notice(error.message,true));
`;
