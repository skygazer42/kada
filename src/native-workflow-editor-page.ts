import { workflowEditorMarkup,workflowEditorScript,workflowEditorStyle } from './team-workflow-editor.js';
import { kadaWebTheme } from './web-theme.js';

// The existing Suparagent-derived editor is shared unchanged by owner web, Android and iOS.
// Native transport carries finite actions and the protected save journal; the page has no pairing credential.
export function nativeWorkflowEditorPage(nonce:string){return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'none'"><title>流程画布 · Kada</title><style>${kadaWebTheme}
main{padding:12px;max-width:1100px;margin:auto}fieldset{border:0;padding:0;min-inline-size:0}label{display:block}input:not([type=checkbox]),textarea,select{display:block;box-sizing:border-box;width:100%;margin:6px 0 14px}textarea{min-height:5rem}.actions,.row{display:flex;gap:8px;flex-wrap:wrap}.actions{margin:10px 0}.row>label{flex:1 1 150px}.choice{display:flex;gap:8px;align-items:start}.muted{color:var(--muted);font-size:13px;overflow-wrap:anywhere}#status{min-height:1.5em;white-space:pre-wrap}.error{color:var(--error)}#pending{padding:12px;border:1px solid var(--line);border-radius:var(--panel-radius);margin:12px 0}${workflowEditorStyle}
</style></head><body class="kada-controls"><main><header><h1 id="room-title">流程画布</h1><p id="room-state" class="muted"></p><button id="refresh" type="button">刷新流程</button></header>
<section id="pending" hidden aria-label="原保存结果待确认"><p id="pending-label"></p><div class="actions"><button id="read-receipt" type="button">读取原保存回执</button><button id="resume-save" type="button">续办原保存</button><button id="dismiss-save" type="button">仅结束本机等待</button></div></section>
<section id="detail"><label for="workflow-list">已保存流程</label><select id="workflow-list"></select><div class="actions"><button id="new-workflow" type="button">新建流程</button><button id="edit-workflow" type="button">编辑所选流程</button></div></section>
${workflowEditorMarkup}<p id="intro" class="muted">正在读取原团队流程…</p><select id="target" hidden aria-hidden="true"></select><details id="work-panel" hidden></details><p id="status" role="status" aria-live="polite"></p></main><script nonce="${nonce}">
const el=id=>document.getElementById(id),secret='__KADA_WORKFLOW_SECRET__',waiting=new Map();let serial=0,current,state,context,busy=false;
function node(tag,text,cls){const value=document.createElement(tag);if(text!==undefined)value.textContent=text;if(cls)value.className=cls;return value;}
function report(text,error=false){el('status').textContent=text;el('status').classList.toggle('error',error);}
function native(action,body={}){return new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{waiting.delete(id);reject(new Error('原请求尚未确认，请保留原保存并读取回执。'));},45000);waiting.set(id,{resolve,reject,timer});const text=JSON.stringify({id,secret,action,body});try{if(window.KadaWorkflow)window.KadaWorkflow.postMessage(text);else if(window.webkit?.messageHandlers?.kadaWorkflow)window.webkit.messageHandlers.kadaWorkflow.postMessage(text);else throw new Error('请从原手机流程入口打开。');}catch(error){clearTimeout(timer);waiting.delete(id);reject(error);}});}
window.kadaWorkflowReply=value=>{const item=waiting.get(value.id);if(!item)return;clearTimeout(item.timer);waiting.delete(value.id);if(value.ok)item.resolve(value.value);else{const error=new Error(value.error||'原流程请求未完成。');error.status=value.status;item.reject(error);}};
function roomPath(){return '/teams/'+context.roomId;}
async function request(path,method='GET',body){
  if(method==='GET'&&path==='/workflow-models')return native('models');
  if(method==='GET'&&path==='/workflow-media')return native('media');
  if(method==='GET'&&path.startsWith(roomPath()+'/workflows/'))return native('definition',{id:decodeURIComponent(path.slice((roomPath()+'/workflows/').length))});
  if(method==='POST'&&path===roomPath()+'/workflows')return native('save',body);
  throw new Error('请选择原流程的已开放操作。');
}
async function pendingState(){const value=await native('pending');el('pending').hidden=!value;el('pending-label').textContent=value?'原保存尚未确认：'+value.body.id+' · 请求 '+value.body.requestId:'';return value;}
function renderScope(){const previous=el('target').value;el('target').replaceChildren();for(const flow of current.workflows){const option=node('option',flow.title);option.value='workflow:'+flow.id;el('target').append(option);}if(previous)el('target').value=previous;}
async function loadTeam(){current=await native('state');state={workspace:current.workspace};el('room-title').textContent=current.title;el('room-state').textContent='团队修订 '+current.revision+' · '+current.members.map(member=>member.name).join('、');renderWorkflowCatalog();renderScope();el('intro').hidden=true;el('detail').hidden=false;}
async function perform(work){if(busy)return;busy=true;const controls=Array.from(document.querySelectorAll('button,input,select,textarea,fieldset')),disabled=controls.map(item=>item.disabled);controls.forEach(item=>item.disabled=true);report('');try{await work();}catch(error){report(error.message,true);}finally{controls.forEach((item,index)=>item.disabled=disabled[index]);busy=false;if(workflowEditing)syncWorkflowControls();else if(current)renderWorkflowCatalog();try{await pendingState();}catch(error){report(error.message,true);}}}
${workflowEditorScript}
el('refresh').addEventListener('click',()=>void perform(async()=>{if(workflowEditing)throw new Error('先保存或取消当前编辑，草稿保持。');await loadTeam();}));
el('read-receipt').addEventListener('click',()=>void perform(async()=>{const value=await native('receipt');if(value.result){report('已找到原保存回执，未再次保存。');if(!workflowEditing)await loadTeam();}else report('尚无原保存回执，保留同一请求。');}));
el('resume-save').addEventListener('click',()=>void perform(async()=>{await native('resume');report('原保存已确认，未替换请求。');if(!workflowEditing)await loadTeam();}));
el('dismiss-save').addEventListener('click',()=>void perform(async()=>{await native('dismiss');report('仅结束本机等待；原保存可能仍会完成，原记录保留。');}));
(async()=>{context=await native('context');await pendingState();await loadTeam();})().catch(error=>report(error.message,true));
</script></body></html>`;}
