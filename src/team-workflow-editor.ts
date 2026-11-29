export const workflowEditorStyle=String.raw`
.wf-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(200px, 1fr); gap: 16px; }
.wf-layout > div { min-width: 0; }
#wf-graph { width: 100%; max-height: 650px; border: 1px solid var(--line); border-radius: var(--control-radius); background: var(--panel); }
#wf-graph g[role=button] { cursor: pointer; }
#wf-graph g:focus { outline: none; }
#wf-graph g:focus-visible rect { stroke: var(--focus); stroke-width: 3; }
#wf-graph text { font: 13px var(--ui-font); fill: var(--ink); }
#wf-graph .wf-edge { font-size: 11px; fill: var(--muted); }
#wf-node-editor { border: 1px solid var(--line); border-radius: var(--control-radius); padding: 14px; }
#wf-node-editor textarea { min-height: 7rem; }
#wf-routing { margin-top: 14px; }
#wf-node-actions { margin-top: 0; }
@media (max-width: 800px) {
  .wf-layout { grid-template-columns: minmax(0, 1fr); }
  #wf-graph { max-height: 430px; }
}
`;
export const workflowEditorMarkup=String.raw`
<section id="workflow-editor" class="kada-panel" hidden><h2 id="wf-heading">新建流程</h2><p id="wf-version" class="muted"></p>
<form id="workflow-form"><fieldset id="wf-fields">
<label for="wf-title">流程名称</label><input id="wf-title" required maxlength="80">
<div class="row"><label for="wf-limit">总节点访问上限（可选，1–64）<input id="wf-limit" type="number" min="1" max="64" step="1"></label></div>
<label class="choice"><input id="wf-context" type="checkbox"><span>启用 JSON 字段和变量：例如 {{input.name}}、{{steps.0.json.total}}</span></label>
<p class="muted">点击节点查看和修改。条件、人工决定或显式跳转需要访问上限；删除节点后须修正指向它的连线与变量。</p>
<div class="actions"><button id="wf-add-member" type="button">增加成员步骤</button><button id="wf-add-approval" type="button">增加人工节点</button></div>
<div class="wf-layout"><div><svg id="wf-graph" role="group" aria-label="流程节点与分支图"></svg></div><div>
<div class="actions" id="wf-node-actions"><button id="wf-up" type="button">前移节点</button><button id="wf-down" type="button">后移节点</button><button id="wf-delete" type="button">删除节点</button></div>
<div id="wf-node-editor"></div></div></div>
<div class="actions"><button id="wf-save" class="primary" type="submit">保存流程</button><button id="wf-cancel" type="button">取消流程编辑</button></div>
</fieldset></form></section>
`;
export const workflowEditorScript=String.raw`
let workflowEditing,workflowPending,wfNode=0;
const wfOperators=[['contains','包含'],['not_contains','不包含'],['equals','相等'],['not_equals','不等'],['is_empty','为空'],['is_not_empty','非空'],['matches_regex','正则匹配（忽略大小写）']];
function renderWorkflowCatalog(){
  const selected=el('workflow-list').value;el('workflow-list').replaceChildren();
  for(const flow of current.workflows){const option=node('option',flow.title+' · 修订 '+flow.revision);option.value=flow.id;el('workflow-list').append(option);}
  if(current.workflows.some(flow=>flow.id===selected))el('workflow-list').value=selected;
  el('edit-workflow').disabled=current.workflows.length===0;
}
function wfSelect(label,id,options,value,change){
  const holder=node('label',label),select=node('select');select.id=id;
  for(const [key,text,disabled] of options){const option=node('option',text);option.value=String(key);option.disabled=!!disabled;select.append(option);}
  if(value!==undefined&&!options.some(option=>String(option[0])===String(value))){const option=node('option','原引用已不可用，请重新选择');option.value=String(value);option.disabled=true;select.append(option);}
  select.value=String(value??'');select.addEventListener('change',()=>change(select.value));holder.htmlFor=id;holder.append(select);return holder;
}
function wfText(label,id,value,change,{area=false,max=4000,required=false,type='text'}={}){
  const holder=node('label',label),input=node(area?'textarea':'input');input.id=id;holder.htmlFor=id;input.value=value??'';input.required=required;if(area||type==='text')input.maxLength=max;else input.type=type;
  input.addEventListener('input',()=>{change(input.value);drawWorkflowGraph();});holder.append(input);return holder;
}
function wfTargets(implicit=false){return [...(implicit?[['sequential','按步骤顺序']]:[]),['end','结束'],...workflowEditing.steps.map((step,index)=>[String(index),'第 '+(index+1)+' 步 · '+step.title])];}
const wfTarget=value=>value==='end'?null:value==='sequential'?undefined:value==='missing'?'missing':Number(value);
const wfTargetValue=value=>value===undefined?'sequential':value===null?'end':String(value);
function syncWorkflowControls(){
  if(!workflowEditing)return;
  el('wf-up').disabled=wfNode===0;el('wf-down').disabled=wfNode===workflowEditing.steps.length-1;el('wf-delete').disabled=workflowEditing.steps.length<=1;
  el('wf-add-member').disabled=workflowEditing.steps.length>=8;el('wf-add-approval').disabled=workflowEditing.steps.length>=8;
}
function renderWorkflowNode(){
  const step=workflowEditing.steps[wfNode],container=el('wf-node-editor');container.replaceChildren();
  container.append(node('h3','第 '+(wfNode+1)+' 步'),wfSelect('节点类型','wf-node-type',[['member','成员步骤'],['approval','人工决定']],step.type==='approval'?'approval':'member',value=>{
    workflowEditing.steps[wfNode]=value==='approval'?{type:'approval',title:step.title,prompt:'',timeoutMinutes:60,onApprove:null,onReject:null}:{memberId:current.members[0].id,title:step.title,instructions:''};
    renderWorkflowNode();drawWorkflowGraph();
  }),wfText('节点名称','wf-node-title',step.title,value=>{step.title=value;},{max:80,required:true}));
  if(step.type==='approval'){
    container.append(wfText('人工提示','wf-node-text',step.prompt,value=>{step.prompt=value;},{area:true,max:2000,required:true}),
      wfText('等待时限（分钟，1–10080）','wf-timeout',step.timeoutMinutes,value=>{step.timeoutMinutes=Number(value);},{type:'number',required:true}),
      wfSelect('批准后','wf-approve',wfTargets(),wfTargetValue(step.onApprove),value=>{step.onApprove=wfTarget(value);drawWorkflowGraph();}),
      wfSelect('拒绝后','wf-reject',wfTargets(),wfTargetValue(step.onReject),value=>{step.onReject=wfTarget(value);drawWorkflowGraph();}));
  }else{
    container.append(wfSelect('执行成员','wf-node-member',current.members.map(member=>[member.id,member.name+' · 修订 '+member.revision]),step.memberId,value=>{step.memberId=value;drawWorkflowGraph();}),
      wfText('步骤指令','wf-node-text',step.instructions,value=>{step.instructions=value;},{area:true,required:true}),
      wfSelect('后续规则','wf-route-mode',[['next','顺序或明确跳转'],['condition','按输出/字段条件分支']],step.when?'condition':'next',value=>{
        if(value==='condition'){delete step.next;step.when={operator:'contains',value:'',onTrue:null,onFalse:null};}else delete step.when;
        renderWorkflowNode();drawWorkflowGraph();
      }));
    if(step.when){const condition=step.when;container.append(
      wfSelect('比较方式','wf-op',wfOperators,condition.operator,value=>{condition.operator=value;renderWorkflowNode();drawWorkflowGraph();}),
      wfText('字段路径（留空用当前完整输出）','wf-target',condition.target,value=>{if(value)condition.target=value;else delete condition.target;},{max:200}));
      if(!['is_empty','is_not_empty'].includes(condition.operator))container.append(wfText(condition.operator==='matches_regex'?'正则表达式（忽略大小写）':'比较值','wf-value',condition.value,value=>{condition.value=value;},{max:2000}));
      container.append(wfSelect('符合时','wf-true',wfTargets(),wfTargetValue(condition.onTrue),value=>{condition.onTrue=wfTarget(value);drawWorkflowGraph();}),
        wfSelect('不符时','wf-false',wfTargets(),wfTargetValue(condition.onFalse),value=>{condition.onFalse=wfTarget(value);drawWorkflowGraph();}));
    }else container.append(wfSelect('下一步','wf-next',wfTargets(true),wfTargetValue(step.next),value=>{const target=wfTarget(value);if(target===undefined)delete step.next;else step.next=target;drawWorkflowGraph();}));
  }
  syncWorkflowControls();
}
function drawWorkflowGraph(){
  if(!workflowEditing)return;
  const svg=el('wf-graph'),steps=workflowEditing.steps,ns='http://www.w3.org/2000/svg';svg.replaceChildren();svg.setAttribute('viewBox','0 0 440 '+(steps.length*100+65));
  const shape=(tag,attributes,text)=>{const item=document.createElementNS(ns,tag);for(const [key,value] of Object.entries(attributes))item.setAttribute(key,String(value));if(text!==undefined)item.textContent=text;return item;};
  const defs=shape('defs',{}),marker=shape('marker',{id:'wf-arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto-start-reverse'});marker.append(shape('path',{d:'M0 0 L10 5 L0 10 z',fill:'var(--muted)'}));defs.append(marker);svg.append(defs);
  svg.append(shape('text',{x:25,y:19},'入口：第 1 步'));
  steps.forEach((step,index)=>{
    const y=index*100+35,center=y+28;
    const routes=step.type==='approval'?[['批准',step.onApprove],['拒绝',step.onReject]]:step.when?[['符合',step.when.onTrue],['不符',step.when.onFalse]]:[['继续',step.next===undefined?(index+1<steps.length?index+1:null):step.next]];
    routes.forEach(([label,target],port)=>{
      if(typeof target==='number'&&target>=0&&target<steps.length){const destination=target*100+63,side=330+port*55;svg.append(shape('path',{d:'M285 '+(center+port*7)+' C'+side+' '+(center+port*7)+','+side+' '+destination+',285 '+destination,fill:'none',stroke:port?'var(--warning)':'var(--muted)','stroke-width':1.5,'marker-end':'url(#wf-arrow)'}),shape('text',{x:294+port*48,y:center-8+port*20,class:'wf-edge'},label+' → '+(target+1)));}
      else svg.append(shape('text',{x:293,y:center-7+port*19,class:'wf-edge'},label+'：'+(target===null?'结束':'目标失效')));
    });
    const group=shape('g',{role:'button',tabindex:0,'aria-label':'第 '+(index+1)+' 步 '+step.title});
    group.append(shape('rect',{x:25,y,width:260,height:58,rx:8,fill:index===wfNode?'var(--selected)':'var(--surface)',stroke:index===wfNode?'var(--focus)':'var(--control-line)'}),
      shape('text',{x:38,y:y+23},(index+1)+'. '+(step.title.length>17?step.title.slice(0,17)+'…':step.title)),
      shape('text',{x:38,y:y+45},step.type==='approval'?'人工决定':(step.when?'条件 · ':'')+(current.members.find(member=>member.id===step.memberId)?.name||'原成员已不可用')));
    const select=()=>{wfNode=index;renderWorkflowNode();drawWorkflowGraph();el('wf-node-title').focus();};group.addEventListener('click',select);group.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();select();}});svg.append(group);
  });
}
function remapWorkflowNodes(order){
  const positions=new Map(order.map((old,index)=>[old,index])),mapTarget=value=>typeof value==='number'?(positions.has(value)?positions.get(value):'missing'):value;
  const path=value=>value.replace(/^(steps\.)([0-7])(?=\.|$)|^(\/steps\/)([0-7])(?=\/|$)/,(match,dot,index,pointer,other)=>{const old=Number(index??other);return (dot||pointer)+(positions.has(old)?positions.get(old):'deleted');});
  workflowEditing.steps=order.map(old=>{
    const step=structuredClone(workflowEditing.steps[old]);
    if(step.type==='approval'){step.onApprove=mapTarget(step.onApprove);step.onReject=mapTarget(step.onReject);}
    else{if(step.next!==undefined)step.next=mapTarget(step.next);if(step.when){step.when.onTrue=mapTarget(step.when.onTrue);step.when.onFalse=mapTarget(step.when.onFalse);if(step.when.target)step.when.target=path(step.when.target);}}
    if(workflowEditing.context){const field=step.type==='approval'?'prompt':'instructions';step[field]=step[field].replace(/{{\s*(.*?)\s*}}/gs,(_match,value)=>'{{'+path(value.trim())+'}}');}
    return step;
  });
}
async function beginWorkflow(id){
  if(editing||workflowEditing||routineEditing)throw new Error('先保存或取消当前编辑。');
  const definition=id?await request(roomPath()+'/workflows/'+encodeURIComponent(id)):{id:'flow-'+crypto.randomUUID().slice(0,8),revision:0,title:'',maxVisits:8,steps:[{memberId:current.members[0].id,title:'成员步骤',instructions:''}]};
  workflowEditing={...structuredClone(definition),roomRevision:current.revision};workflowPending=undefined;wfNode=0;
  el('wf-heading').textContent=id?'编辑原流程':'新建流程';el('wf-version').textContent='标识 '+definition.id+' · 流程修订 '+definition.revision+' · 当前团队修订 '+current.revision+(id&&definition.roomRevision!==current.revision?'。团队已变化，请核对全部节点成员。':'');
  el('wf-title').value=definition.title;el('wf-limit').value=definition.maxVisits??'';el('wf-context').checked=definition.context===true;
  el('workflow-editor').hidden=false;el('detail').hidden=true;el('intro').hidden=true;renderWorkflowNode();drawWorkflowGraph();el('wf-title').focus();
}
el('new-workflow').addEventListener('click',()=>void perform(()=>beginWorkflow()));
el('edit-workflow').addEventListener('click',()=>void perform(()=>beginWorkflow(el('workflow-list').value)));
el('wf-title').addEventListener('input',()=>{workflowEditing.title=el('wf-title').value;});
el('wf-context').addEventListener('change',()=>{if(el('wf-context').checked)workflowEditing.context=true;else delete workflowEditing.context;});
for(const [id,type] of [['wf-add-member','member'],['wf-add-approval','approval']])el(id).addEventListener('click',()=>{
  if(workflowEditing.steps.length>=8)return;
  workflowEditing.steps.push(type==='approval'?{type:'approval',title:'人工决定',prompt:'',timeoutMinutes:60,onApprove:null,onReject:null}:{memberId:current.members[0].id,title:'成员步骤',instructions:''});
  wfNode=workflowEditing.steps.length-1;renderWorkflowNode();drawWorkflowGraph();el('wf-node-text').focus();
});
for(const [id,offset] of [['wf-up',-1],['wf-down',1]])el(id).addEventListener('click',()=>{const next=wfNode+offset;if(next<0||next>=workflowEditing.steps.length)return;const order=workflowEditing.steps.map((_step,index)=>index);[order[wfNode],order[next]]=[order[next],order[wfNode]];remapWorkflowNodes(order);wfNode=next;renderWorkflowNode();drawWorkflowGraph();});
el('wf-delete').addEventListener('click',()=>{if(workflowEditing.steps.length<=1)return;remapWorkflowNodes(workflowEditing.steps.map((_step,index)=>index).filter(index=>index!==wfNode));wfNode=Math.min(wfNode,workflowEditing.steps.length-1);renderWorkflowNode();drawWorkflowGraph();report('已从草稿删除节点。原引用若失效，请重新选择目标或修正变量。');});
el('wf-cancel').addEventListener('click',()=>void perform(async()=>{workflowEditing=undefined;workflowPending=undefined;el('workflow-editor').hidden=true;await loadTeam();report('已取消流程编辑，保存的原定义未变。');}));
el('workflow-form').addEventListener('submit',event=>{event.preventDefault();void perform(async()=>{
  const invalid=workflowEditing.steps.findIndex(step=>!step.title.trim()||!(step.type==='approval'?step.prompt:step.instructions).trim());
  if(invalid>=0){wfNode=invalid;renderWorkflowNode();drawWorkflowGraph();throw new Error('请补全第 '+(invalid+1)+' 步的名称和说明。');}
  const deletedPath=value=>/^steps\.deleted(?:\.|$)|^\/steps\/deleted(?:\/|$)/.test(value);
  const dangling=workflowEditing.steps.findIndex(step=>{
    const targets=step.type==='approval'?[step.onApprove,step.onReject]:step.when?[step.when.onTrue,step.when.onFalse]:[step.next];
    const text=step.type==='approval'?step.prompt:step.instructions;
    return targets.includes('missing')||step.when?.target&&deletedPath(step.when.target)||workflowEditing.context&&Array.from(text.matchAll(/{{\s*(.*?)\s*}}/gs)).some(match=>deletedPath(match[1].trim()));
  });
  if(dangling>=0){wfNode=dangling;renderWorkflowNode();drawWorkflowGraph();throw new Error('第 '+(dangling+1)+' 步仍引用已删除节点，请修正连线和变量。');}
  const explicit=workflowEditing.steps.some(step=>step.type==='approval'||step.when||step.next!==undefined);
  if(explicit&&!el('wf-limit').value)throw new Error('人工、条件或显式跳转需要总节点访问上限。');
  const body={id:workflowEditing.id,revision:workflowEditing.revision,room_revision:workflowEditing.roomRevision,title:el('wf-title').value,steps:workflowEditing.steps,
    ...(el('wf-limit').value?{maxVisits:Number(el('wf-limit').value)}:{}),...(workflowEditing.context?{context:true}:{})};
  const signature=JSON.stringify(body);if(workflowPending?.signature!==signature)workflowPending={signature,id:crypto.randomUUID()};
  const saved=await request(roomPath()+'/workflows','POST',{...body,requestId:workflowPending.id});
  workflowEditing=undefined;workflowPending=undefined;el('workflow-editor').hidden=true;await loadTeam();el('workflow-list').value=saved.id;el('target').value='workflow:'+saved.id;renderScope();el('work-panel').open=true;
  report('已保存流程，修订 '+saved.revision+'。本次保存未执行，可填写原输入和预算运行。');
});});
`;
