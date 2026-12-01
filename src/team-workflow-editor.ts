import { workflowCanvasGeometryScript } from './ports/workflow-canvas.js';
import { workflowConnectionScript } from './ports/workflow-connections.js';

export const workflowEditorStyle=String.raw`
.wf-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(200px, 1fr); gap: 16px; }
.wf-layout > div { min-width: 0; }
#wf-graph { display: block; width: 100%; height: 510px; border: 1px solid var(--line); border-radius: var(--control-radius); background: var(--panel); touch-action: none; user-select: none; cursor: grab; }
#wf-graph:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
#wf-graph[data-dragging] { cursor: grabbing; }
#wf-graph[data-paint] { cursor: crosshair; }
#wf-graph g[role=button] { cursor: pointer; }
#wf-graph g:focus { outline: none; }
#wf-graph g:focus-visible rect { stroke: var(--focus); stroke-width: 3; }
#wf-graph text { font: 13px var(--ui-font); fill: var(--ink); }
#wf-graph .wf-edge { font-size: 11px; fill: var(--muted); }
#wf-graph .wf-port { cursor: crosshair; fill: var(--surface); stroke: var(--muted); stroke-width: 2; }
#wf-graph .wf-port:focus-visible,#wf-graph .wf-wire:focus-visible { outline: none; stroke: var(--focus); stroke-width: 4; }
#wf-graph .wf-wire { cursor: pointer; pointer-events: stroke; }
#wf-graph [data-wf-resize] { cursor: nwse-resize; }
#wf-graph .wf-section { fill: var(--selected); fill-opacity: .35; stroke-dasharray: 8 5; }
#wf-graph .wf-note { fill: var(--surface); }
#wf-graph .wf-annotation-text { font-size: inherit; fill: inherit; font-weight: inherit; }
#wf-annotation-editor { border: 1px solid var(--line); border-radius: var(--control-radius); padding: 14px; }
#wf-node-editor { border: 1px solid var(--line); border-radius: var(--control-radius); padding: 14px; }
#wf-node-editor textarea { min-height: 7rem; }
#wf-routing { margin-top: 14px; }
#wf-node-actions { margin-top: 0; }
@media (max-width: 800px) {
  .wf-layout { grid-template-columns: minmax(0, 1fr); }
  #wf-graph { height: 390px; }
}
`;
export const workflowEditorMarkup=String.raw`
<section id="workflow-editor" class="kada-panel" hidden><h2 id="wf-heading">新建流程</h2><p id="wf-version" class="muted"></p>
<form id="workflow-form"><fieldset id="wf-fields">
<label for="wf-title">流程名称</label><input id="wf-title" required maxlength="80">
<div class="row"><label for="wf-limit">总节点访问上限（可选，1–64）<input id="wf-limit" type="number" min="1" max="64" step="1"></label></div>
<label class="choice"><input id="wf-context" type="checkbox"><span>启用 JSON 字段和变量：例如 {{input.name}}、{{steps.0.json.total}}</span></label>
<p class="muted">点击节点查看和修改。条件、人工决定或显式跳转需要访问上限；删除节点后须修正指向它的连线与变量。布局、文字、形状与画笔随流程一同保存。</p>
<div class="actions"><button id="wf-add-member" type="button">增加成员步骤</button><button id="wf-add-llm" type="button">增加 LLM 节点</button><button id="wf-add-action" type="button">增加动作节点</button><button id="wf-add-image" type="button" hidden>增加图片节点</button><button id="wf-add-video" type="button" hidden>增加视频节点</button><button id="wf-add-condition" type="button">增加条件节点</button><button id="wf-add-approval" type="button">增加人工节点</button><button id="wf-add-trigger" type="button">增加触发节点</button><button id="wf-add-end" type="button">增加结束节点</button></div>
<div class="wf-layout"><div>
<div class="actions" aria-label="画布操作"><button id="wf-zoom-out" type="button" aria-label="缩小画布">−</button><output id="wf-zoom" aria-label="画布缩放">100%</output><button id="wf-zoom-in" type="button" aria-label="放大画布">＋</button><button id="wf-fit" type="button">适应画布</button><button id="wf-add-note" type="button">添加注释</button><button id="wf-add-section" type="button">添加区域框</button><button id="wf-unlink" type="button" disabled>断开所选连线</button><button id="wf-cancel-wire" type="button" disabled>取消接线</button></div>
<div class="actions" aria-label="画布绘制"><button id="wf-add-shape" type="button">添加形状</button><button id="wf-add-text" type="button">添加文字</button><label for="wf-paint-tool">画布工具<select id="wf-paint-tool"><option value="select">选择与移动</option><option value="draw">画笔</option><option value="erase">橡皮擦</option></select></label><label for="wf-paint-color">画笔颜色<select id="wf-paint-color"></select></label><button id="wf-last-stroke" type="button">删除最后一笔</button></div>
<p id="wf-canvas-help" class="muted">从右侧输出拖到左侧输入，或依次点击端口接线；可从输入反向连接。Tab 聚焦端口后按回车选择，Escape 取消，选中连线后 Delete 断开。断开表示此分支结束。拖空白移动画布，Ctrl / ⌘ 加滚轮缩放；节点用方向键移动，Shift 加速。</p>
<svg id="wf-graph" role="group" tabindex="0" aria-label="流程节点与分支画布" aria-describedby="wf-canvas-help"></svg></div><div>
<div class="actions" id="wf-node-actions"><button id="wf-up" type="button">前移节点</button><button id="wf-down" type="button">后移节点</button><button id="wf-duplicate" type="button">复制节点</button><button id="wf-delete" type="button">删除节点</button></div>
<fieldset id="wf-node-editor"></fieldset><fieldset id="wf-annotation-editor" hidden disabled></fieldset></div></div>
<div class="actions"><button id="wf-save" class="primary" type="submit">保存流程</button><button id="wf-cancel" type="button">取消流程编辑</button></div>
</fieldset></form></section>
`;
export const workflowEditorScript=workflowCanvasGeometryScript+workflowConnectionScript+String.raw`
let workflowEditing,workflowPending,wfNode=0,wfAnnotation,wfDrag,wfWire,wfConnecting,wfPaint,wfModels=[],wfMedia={images:null,video:null};
const wfAnnotationLabels={note:'注释',section:'区域框',shape:'形状',text:'文字',draw:'画笔'};
const wfShapeLabels={rectangle:'矩形',circle:'圆形',diamond:'菱形',triangle:'三角形',inverted:'倒三角',oval:'椭圆',star:'星形'};
const wfCanvasColors=[['ink','随主题'],['#ffffff','白色'],['#ff9412','橙色'],['#f0a06a','桃色'],['#fd2f3b','红色'],['#d98ac9','粉色'],['#74b9ff','蓝色'],['#6bc7d9','青色'],['#31cf76','绿色']];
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
const wfMemberStep=step=>!['approval','condition','end','trigger','image','video'].includes(step.type);
const wfTriggerLabels={manual:'手动',schedule:'定时',webhook:'应用事件',message:'会话消息'};
const wfStepText=step=>step.type==='approval'||step.type==='image'||step.type==='video'?'prompt':step.type==='end'?'message':'instructions';
function wfNewStep(type,title){
  if(type==='image'||type==='video')return {type,title,prompt:''};
  if(type==='trigger')return {type,title,triggerType:'manual'};
  if(type==='approval')return {type,title,prompt:'',timeoutMinutes:60,onApprove:null,onReject:null};
  if(type==='condition')return {type,title,target:'input',operator:'is_not_empty',onTrue:null,onFalse:null};
  if(type==='end')return {type,title,status:'completed',message:''};
  return {...(type==='member'?{}:{type}),memberId:current.members[0].id,title,instructions:''};
}
function syncWorkflowControls(){
  if(!workflowEditing)return;
  el('wf-node-editor').disabled=!!wfAnnotation;el('wf-annotation-editor').disabled=!wfAnnotation;
  el('wf-up').disabled=!!wfAnnotation||wfNode===0;el('wf-down').disabled=!!wfAnnotation||wfNode===workflowEditing.steps.length-1;el('wf-delete').disabled=!wfAnnotation&&workflowEditing.steps.length<=1;
  el('wf-duplicate').disabled=!!wfAnnotation||workflowEditing.steps.length>=8||!!wfDrag||!!wfPaint;
  el('wf-delete').textContent=wfAnnotation?'删除画布元素':'删除节点';
  for(const type of ['member','llm','action','image','video','condition','approval','trigger','end'])el('wf-add-'+type).disabled=workflowEditing.steps.length>=8||type==='image'&&!wfMedia.images||type==='video'&&!wfMedia.video;
  el('wf-add-image').hidden=!wfMedia.images;
  el('wf-add-video').hidden=!wfMedia.video;
  for(const type of ['note','section','shape','text'])el('wf-add-'+type).disabled=workflowEditing.canvas.annotations.length>=32;
  el('wf-last-stroke').disabled=!workflowEditing.canvas.annotations.some(item=>item.type==='draw');
  el('wf-unlink').disabled=!wfWire||!workflowPorts(workflowEditing.steps,wfWire.source).some(row=>row.port===wfWire.port&&typeof row.target==='number');
  el('wf-cancel-wire').disabled=!wfConnecting;
}
function wfModelSettings(step,parent){
  if(!['agent','llm'].includes(step.type))return;
  const box=node('details'),summary=node('summary','节点模型设置');box.append(summary);parent.append(box);
  const ref=step.model,selected=ref?JSON.stringify({provider:ref.provider,modelId:ref.modelId}):'';
  box.append(wfSelect('节点模型','wf-node-model',[['','沿用成员模型'],...wfModels.map(model=>[JSON.stringify({provider:model.provider,modelId:model.modelId}),model.provider+' / '+model.name+' · '+model.modelId])],selected,value=>{
    if(value)step.model=JSON.parse(value);else delete step.model;renderWorkflowNode();drawWorkflowGraph();el('wf-node-model')?.focus();
  }));
  if(step.type==='llm'){
    const inherited=current.members.find(member=>member.id===step.memberId)?.model,chosen=step.model??inherited,model=wfModels.find(model=>model.provider===chosen?.provider&&model.modelId===chosen?.modelId);
    box.append(wfSelect('推理强度','wf-node-effort',[['',step.model?'模型默认（off）':'沿用成员推理设置'],...(model?.thinkingLevels??[]).map(level=>[level,level])],step.effort??'',value=>{if(value)step.effort=value;else delete step.effort;}),
      wfText('节点补充系统指令（可选）','wf-node-system',step.systemPrompt,value=>{if(value.trim())step.systemPrompt=value;else delete step.systemPrompt;},{area:true,max:16000}));
  }
  box.append(node('p','只影响此节点配置，保留成员原人设、项目和权限；每次运行仍共用原预算，LLM 节点无可执行工具。','muted'));
  if(step.model||step.effort||step.systemPrompt)box.open=true;
}
function renderWorkflowNode(){
  el('wf-node-editor').hidden=false;el('wf-node-editor').disabled=false;el('wf-annotation-editor').hidden=true;el('wf-annotation-editor').disabled=true;
  const step=workflowEditing.steps[wfNode],container=el('wf-node-editor');container.replaceChildren();
  container.append(node('h3','第 '+(wfNode+1)+' 步'),wfSelect('节点类型','wf-node-type',[['member','成员步骤'],['agent','Agent 节点'],['llm','LLM · 无工具'],['action','动作 · 成员执行'],...(wfMedia.images?[['image','生成图片 · 逐次批准']]:[]),...(wfMedia.video?[['video','生成视频 · 逐次批准']]:[]),['condition','独立条件'],['approval','人工决定'],['trigger','触发节点'],['end','结束']],step.type||'member',value=>{
    wfCancelConnection();wfWire=undefined;
    if(wfMemberStep(step)&&['member','agent','llm','action'].includes(value)){const next={...step};if(value==='member')delete next.type;else next.type=value;if(!['agent','llm'].includes(value))delete next.model;if(value!=='llm'){delete next.effort;delete next.systemPrompt;}workflowEditing.steps[wfNode]=next;}
    else workflowEditing.steps[wfNode]=wfNewStep(value,step.title);
    if(value==='condition'){workflowEditing.context=true;el('wf-context').checked=true;}
    renderWorkflowNode();drawWorkflowGraph();
  }),wfText('节点名称','wf-node-title',step.title,value=>{step.title=value;},{max:80,required:true}));
  if(step.type==='image'||step.type==='video'){
    const media=step.type==='video'?wfMedia.video:wfMedia.images;
    container.append(wfText('生成提示词','wf-node-text',step.prompt,value=>{step.prompt=value;},{area:true,max:4000,required:true}),
      wfSelect('下一步','wf-next',wfTargets(true),wfTargetValue(step.next),value=>{const next=wfTarget(value);if(next===undefined)delete step.next;else step.next=next;drawWorkflowGraph();}),
      node('p',media?'模型 '+media.model+' · 本机配置估算 $'+media.estimatedCostUsd+' / 次。每次访问都须在原流程审批页批准；原始产物保存为本次原团队文件，后续可引用 steps.'+wfNode+'.json。'+(media.provider==='fal'?'任务受理后保存原 job，恢复只查询同一任务，不重发提交。':''):'原宿主尚未配置此媒体服务，保留节点内容；配置后才能受理运行。','muted'));
  }else if(step.type==='trigger'){
    container.append(wfSelect('触发方式','wf-trigger-type',Object.entries(wfTriggerLabels),step.triggerType,value=>{step.triggerType=value;drawWorkflowGraph();}),
      wfSelect('下一步','wf-next',wfTargets(true),wfTargetValue(step.next),value=>{const next=wfTarget(value);if(next===undefined)delete step.next;else step.next=next;drawWorkflowGraph();}),
      node('p','首个触发节点声明本流程的自动来源。保存后，在“日程与自动运行”中选择同一流程版本，核对来源及每次预算后启用；后续触发节点仅记录本次来源，不新增监听。','muted'));
  }else if(step.type==='approval'){
    container.append(wfText('人工提示','wf-node-text',step.prompt,value=>{step.prompt=value;},{area:true,max:2000,required:true}),
      wfText('等待时限（分钟，1–10080）','wf-timeout',step.timeoutMinutes,value=>{step.timeoutMinutes=Number(value);},{type:'number',required:true}),
      wfSelect('批准后','wf-approve',wfTargets(),wfTargetValue(step.onApprove),value=>{step.onApprove=wfTarget(value);drawWorkflowGraph();}),
      wfSelect('拒绝后','wf-reject',wfTargets(),wfTargetValue(step.onReject),value=>{step.onReject=wfTarget(value);drawWorkflowGraph();}));
  }else if(step.type==='condition'){
    container.append(wfText('比较字段路径','wf-target',step.target,value=>{step.target=value;},{max:200,required:true}),
      wfSelect('比较方式','wf-op',wfOperators,step.operator,value=>{step.operator=value;renderWorkflowNode();drawWorkflowGraph();}));
    if(!['is_empty','is_not_empty'].includes(step.operator))container.append(wfText(step.operator==='matches_regex'?'正则表达式（忽略大小写）':'比较值','wf-value',step.value,value=>{step.value=value;},{max:2000}));
    container.append(wfSelect('符合时','wf-true',wfTargets(),wfTargetValue(step.onTrue),value=>{step.onTrue=wfTarget(value);drawWorkflowGraph();}),
      wfSelect('不符时','wf-false',wfTargets(),wfTargetValue(step.onFalse),value=>{step.onFalse=wfTarget(value);drawWorkflowGraph();}),node('p','独立条件读取当前输入或已完成节点的字段，不调用模型。需启用 JSON 字段和变量。','muted'));
  }else if(step.type==='end'){
    container.append(wfSelect('结束状态','wf-end-status',[['completed','完成'],['failed','失败 / 未完成']],step.status,value=>{step.status=value;drawWorkflowGraph();}),
      wfText('结束说明（可选）','wf-node-text',step.message,value=>{step.message=value;},{area:true,max:2000}));
  }else{
    container.append(wfSelect('执行成员','wf-node-member',current.members.map(member=>[member.id,member.name+' · 修订 '+member.revision]),step.memberId,value=>{step.memberId=value;drawWorkflowGraph();}),
      wfText('步骤指令','wf-node-text',step.instructions,value=>{step.instructions=value;},{area:true,required:true}),
      ...(step.type==='llm'?[node('p','使用节点或成员的模型，保留成员原指令；本节点不提供可执行工具。','muted')]:step.type==='action'?[node('p','交给所选成员执行此动作任务，沿用其原工具、应用范围及每次审批。','muted')]:[]),
      wfSelect('后续规则','wf-route-mode',[['next','顺序或明确跳转'],['condition','按输出/字段条件分支']],step.when?'condition':'next',value=>{
        wfCancelConnection();wfWire=undefined;
        if(value==='condition'){delete step.next;step.when={operator:'contains',value:'',onTrue:null,onFalse:null};}else delete step.when;
        renderWorkflowNode();drawWorkflowGraph();
      }));
    wfModelSettings(step,container);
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
  const svg=el('wf-graph'),steps=workflowEditing.steps,canvas=workflowEditing.canvas,ns='http://www.w3.org/2000/svg';svg.replaceChildren();
  svg.removeAttribute('viewBox');el('wf-zoom').textContent=Math.round(canvas.viewport.zoom*100)+'%';
  const shape=(tag,attributes,text)=>{const item=document.createElementNS(ns,tag);for(const [key,value] of Object.entries(attributes))item.setAttribute(key,String(value));if(text!==undefined)item.textContent=text;return item;};
  const defs=shape('defs',{}),marker=shape('marker',{id:'wf-arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto-start-reverse'});marker.append(shape('path',{d:'M0 0 L10 5 L0 10 z',fill:'var(--muted)'}));defs.append(marker);svg.append(defs);
  const world=shape('g',{transform:'translate('+canvas.viewport.x+' '+canvas.viewport.y+') scale('+canvas.viewport.zoom+')'});svg.append(world);
  const annotation=item=>{
    const selected=wfAnnotation===item.id,color=!item.color||item.color==='ink'?'var(--ink)':item.color,size=item.type==='text'?wfFontSizes[item.font_size??'medium']:13;
    const group=shape('g',{'data-wf-annotation':item.id,role:'button',tabindex:0,'aria-label':wfAnnotationLabels[item.type]+'：'+item.text,transform:'translate('+item.x+' '+item.y+')',fill:color,'font-size':size,'font-weight':item.font_size==='h1'?700:item.font_size==='large'?600:400});
    group.append(shape('rect',{width:item.width,height:item.height,rx:8,...(['note','section'].includes(item.type)?{class:item.type==='note'?'wf-note':'wf-section'}:{fill:'transparent'}),stroke:selected?'var(--focus)':['note','section'].includes(item.type)?'var(--control-line)':'transparent','stroke-width':selected?3:1,'pointer-events':'all'}));
    if(item.type==='shape'){
      const surface=shape('svg',{width:item.width,height:item.height,viewBox:'0 0 100 100',preserveAspectRatio:'none',overflow:'visible','pointer-events':'none'}),paint={fill:'var(--surface)','fill-opacity':0.35,stroke:color,'stroke-width':2.5,'stroke-linejoin':'round','vector-effect':'non-scaling-stroke'};
      surface.append(wfShapePolygons[item.shape]?shape('polygon',{points:wfShapePolygons[item.shape],...paint}):['circle','oval'].includes(item.shape)?shape('ellipse',{cx:50,cy:50,rx:50,ry:50,...paint}):shape('rect',{width:100,height:100,rx:4,...paint}));group.append(surface);
    }else if(item.type==='draw'){
      const surface=shape('svg',{width:item.width,height:item.height,viewBox:'0 0 1 1',preserveAspectRatio:'none',overflow:'visible','pointer-events':'none'});
      surface.append(shape('path',{d:wfStrokePath(item.points),fill:'none',stroke:color,'stroke-width':2.5,'stroke-linecap':'round','stroke-linejoin':'round','vector-effect':'non-scaling-stroke'}));group.append(surface);
    }
    const clipId='wf-clip-'+item.id,clip=shape('clipPath',{id:clipId});clip.append(shape('rect',{x:10,y:8,width:Math.max(1,item.width-20),height:item.type==='section'?24:Math.max(1,item.height-22)}));defs.append(clip);
    const text=shape('text',{x:12,y:12+size,'clip-path':'url(#'+clipId+')',class:'wf-annotation-text'}),columns=Math.max(1,Math.floor((item.width-24)/size)),lines=[];
    for(const paragraph of item.text.split('\n')){const chars=Array.from(paragraph);if(!chars.length)lines.push('');for(let i=0;i<chars.length;i+=columns)lines.push(chars.slice(i,i+columns).join(''));}
    lines.slice(0,item.type==='section'?1:Math.max(1,Math.floor((item.height-22)/(size+6)))).forEach((line,index)=>text.append(shape('tspan',{x:12,y:12+size+index*(size+6)},line)));group.append(text);
    group.append(shape('rect',{x:item.width-17,y:item.height-17,width:14,height:14,rx:2,fill:'var(--muted)','data-wf-resize':item.id,'aria-hidden':'true'}));world.append(group);
  };
  canvas.annotations.filter(item=>item.type==='section').forEach(annotation);
  const entry=canvas.positions[0];world.append(shape('text',{x:entry.x,y:entry.y-13},'入口：第 1 步'));
  const wires=shape('g',{}),nodes=shape('g',{});world.append(wires,nodes);
  steps.forEach((step,index)=>{
    const {x,y}=canvas.positions[index],routes=workflowPorts(steps,index);
    routes.forEach(({label,target,port},position)=>{
      const cy=y+(routes.length===1?29:position===0?17:43),selected=wfWire?.source===index&&wfWire.port===port;
      if(typeof target==='number'&&target>=0&&target<steps.length){const destination=canvas.positions[target],path=wfCurvePath(x+260,cy,destination.x,destination.y+29);
        wires.append(shape('path',{d:path,fill:'none',stroke:'transparent','stroke-width':14,class:'wf-wire','data-wf-wire':index,'data-wf-port':port,role:'button',tabindex:0,'aria-label':'第 '+(index+1)+' 步'+label+'到第 '+(target+1)+' 步，Delete 断开','aria-pressed':selected}),shape('path',{d:path,fill:'none',stroke:selected?'var(--focus)':position?'var(--warning)':'var(--muted)','stroke-width':selected?3:1.5,'marker-end':'url(#wf-arrow)','pointer-events':'none'}),shape('text',{x:x+274,y:cy-7,class:'wf-edge','pointer-events':'none'},label+' → '+(target+1)));}
      else wires.append(shape('text',{x:x+274,y:cy-7,class:'wf-edge','pointer-events':'none'},label+'：'+(target===null?'结束':'目标失效')));
    });
    const selected=!wfAnnotation&&index===wfNode,group=shape('g',{'data-wf-step':index,role:'group',tabindex:0,'aria-label':'第 '+(index+1)+' 步 '+step.title});
    group.append(shape('rect',{x,y,width:260,height:58,rx:8,fill:selected?'var(--selected)':'var(--surface)',stroke:selected?'var(--focus)':'var(--control-line)'}),
      shape('text',{x:x+13,y:y+23},(index+1)+'. '+(step.title.length>17?step.title.slice(0,17)+'…':step.title)),
      shape('text',{x:x+13,y:y+45},step.type==='image'?'生成图片 · 逐次批准':step.type==='video'?'生成视频 · 逐次批准':step.type==='trigger'?'触发 · '+wfTriggerLabels[step.triggerType]:step.type==='approval'?'人工决定':step.type==='condition'?'独立条件 · '+step.target:step.type==='end'?(step.status==='failed'?'失败结束':'完成结束'):(step.type==='llm'?'LLM · ':step.type==='action'?'动作 · ':step.when?'条件 · ':'')+(current.members.find(member=>member.id===step.memberId)?.name||'原成员已不可用')));
    group.append(shape('circle',{cx:x,cy:y+29,r:8,class:'wf-port','data-wf-input':index,role:'button',tabindex:0,'aria-label':'连接到第 '+(index+1)+' 步输入'}));
    routes.forEach(({port,label},position)=>group.append(shape('circle',{cx:x+260,cy:y+(routes.length===1?29:position===0?17:43),r:8,class:'wf-port','data-wf-output':index,'data-wf-port':port,role:'button',tabindex:0,'aria-label':'第 '+(index+1)+' 步'+label+'输出','aria-pressed':wfWire?.source===index&&wfWire.port===port})));nodes.append(group);
  });
  canvas.annotations.filter(item=>item.type!=='section').forEach(annotation);
  if(wfPaint&&!wfPaint.erase)world.append(shape('path',{d:wfStrokePath(wfPaint.points),fill:'none',stroke:wfPaint.color==='ink'?'var(--ink)':wfPaint.color,'stroke-width':2.5,'stroke-linecap':'round','stroke-linejoin':'round','pointer-events':'none'}));
  if(wfConnecting){const start=wfConnectionPoint(wfConnecting),end=wfConnecting.point??start,reverse=wfConnecting.direction==='input';world.append(shape('path',{d:reverse?wfCurvePath(end.x,end.y,start.x,start.y):wfCurvePath(start.x,start.y,end.x,end.y),fill:'none',stroke:'var(--focus)','stroke-width':2,'stroke-dasharray':'6 4','pointer-events':'none'}));}
  syncWorkflowControls();
}
function wfBound(value){return Math.max(-100000,Math.min(100000,Math.round(value)));}
// Suparagent WorkflowCanvas.handleDuplicateStep; native sequential routes stay unchanged when a copy is appended.
function wfDuplicateStep(){
  if(!workflowEditing||el('wf-fields').disabled||wfAnnotation||wfDrag||wfPaint||workflowEditing.steps.length>=8)return;
  const limit=Number(el('wf-limit').value);
  if(!Number.isSafeInteger(limit)||limit<1||limit>64){report('先填写 1–64 的总节点访问上限，再复制并连接节点。',true);return;}
  wfCancelConnection();wfWire=undefined;
  const steps=workflowEditing.steps,last=steps[steps.length-1],copy=structuredClone(steps[wfNode]),point=workflowEditing.canvas.positions[wfNode];
  copy.title=copy.title.slice(0,75)+' · 副本';
  if(copy.type==='approval'){copy.onApprove=null;copy.onReject=null;}
  else if(copy.type==='condition'){copy.onTrue=null;copy.onFalse=null;}
  else if(copy.type!=='end'){if(copy.when){copy.when.onTrue=null;copy.when.onFalse=null;}else copy.next=null;}
  if(!['approval','condition','end'].includes(last.type)&&!last.when&&last.next===undefined)last.next=null;
  steps.push(copy);workflowEditing.canvas.positions.push({x:wfBound(point.x+40),y:wfBound(point.y+40)});
  wfNode=steps.length-1;renderWorkflowNode();drawWorkflowGraph();wfFocusCanvasItem();
  report('已复制节点内容，原分支保持。副本需明确接线后才会从原流程进入；保存本身不会执行。');
}
function wfConnectionPoint(connection){
  const point=workflowEditing.canvas.positions[connection.index];
  if(connection.direction==='input')return {x:point.x,y:point.y+29};
  const ports=workflowPorts(workflowEditing.steps,connection.index),index=ports.findIndex(row=>row.port===connection.port);
  return {x:point.x+260,y:point.y+(ports.length===1?29:index===0?17:43)};
}
function wfFocusPort(direction,index,port){
  const selector=direction==='input'?'[data-wf-input="'+index+'"]':'[data-wf-output="'+index+'"][data-wf-port="'+port+'"]';el('wf-graph').querySelector(selector)?.focus();
}
function wfCancelConnection(){
  const id=wfConnecting?.pointerId;wfConnecting=undefined;
  const svg=el('wf-graph');if(id!==undefined&&svg.hasPointerCapture(id))svg.releasePointerCapture(id);
}
function wfCommitConnection(source,port,target){
  try{const result=connectWorkflowPort(workflowEditing.steps,source,port,target,Number(el('wf-limit').value));
    wfCancelConnection();wfWire={source,port};wfNode=source;wfAnnotation=undefined;renderWorkflowNode();drawWorkflowGraph();
    report(result.changed?target===null?'已断开此分支，保存后该分支结束。':result.cycle?'已连接回环，执行仍受原总访问上限与预算限制。':'已修改草稿连线，保存后使用此分支。':'原连线保持。');return true;
  }catch(error){report(error.message,true);return false;}
}
function wfUsePort(target){
  const direction=target.hasAttribute('data-wf-input')?'input':'output',index=Number(target.getAttribute(direction==='input'?'data-wf-input':'data-wf-output')),port=target.getAttribute('data-wf-port');
  if(wfConnecting&&wfConnecting.direction!==direction){const source=direction==='input'?wfConnecting.index:index,output=direction==='input'?wfConnecting.port:port,destination=direction==='input'?index:wfConnecting.index;
    if(wfCommitConnection(source,output,destination))wfFocusPort('output',source,output);return;}
  wfCancelConnection();wfConnecting={direction,index,...(direction==='output'?{port}: {})};wfWire=direction==='output'?{source:index,port}:undefined;
  wfNode=index;wfAnnotation=undefined;renderWorkflowNode();drawWorkflowGraph();wfFocusPort(direction,index,port);
  report(direction==='output'?'已选输出，请选择目标输入端口。':'已选输入，请选择来源输出端口。');
}
function wfDisconnect(){if(wfWire)wfCommitConnection(wfWire.source,wfWire.port,null);}
function wfApplyView(view){workflowEditing.canvas.viewport={x:wfBound(view.x),y:wfBound(view.y),zoom:view.zoom};drawWorkflowGraph();}
function wfFitCanvas(){
  const svg=el('wf-graph'),canvas=workflowEditing.canvas;
  wfApplyView(wfFitView([...canvas.positions.map(point=>({...point,width:360,height:70})),...canvas.annotations],svg.clientWidth,svg.clientHeight));
}
function renderWorkflowAnnotation(){
  const item=workflowEditing.canvas.annotations.find(item=>item.id===wfAnnotation),container=el('wf-annotation-editor');
  el('wf-node-editor').hidden=true;el('wf-node-editor').disabled=true;container.hidden=false;container.disabled=false;container.replaceChildren();
  container.append(node('h3',wfAnnotationLabels[item.type]));
  if(item.type!=='draw')container.append(wfText('文字','wf-annotation-text',item.text,value=>{item.text=value;},{area:true,max:2000}));
  if(['shape','text','draw'].includes(item.type)){
    const colors=[...wfCanvasColors];if(item.color&&!colors.some(([color])=>color===item.color))colors.push([item.color,'当前颜色 '+item.color]);
    container.append(wfSelect('颜色','wf-annotation-color',colors,item.color??'ink',value=>{item.color=value;drawWorkflowGraph();}));
  }
  if(item.type==='shape')container.append(wfSelect('形状','wf-annotation-shape',Object.entries(wfShapeLabels),item.shape,value=>{item.shape=value;Object.assign(item,wfShapeSizes[value]);renderWorkflowAnnotation();drawWorkflowGraph();el('wf-annotation-shape').focus();}));
  if(item.type==='text')container.append(wfSelect('字号','wf-annotation-font',[['small','小'],['medium','常规'],['large','大'],['h1','标题']],item.font_size??'medium',value=>{item.font_size=value;drawWorkflowGraph();}));
  for(const [key,label] of [['width','宽度'],['height','高度']]){
    const field=wfText(label,'wf-annotation-'+key,item[key],value=>{const number=Number(value);if(value&&Number.isFinite(number))Object.assign(item,wfResizeAnnotation(item,key==='width'?number-item.width:0,key==='height'?number-item.height:0));},{type:'number',required:true}),input=field.querySelector('input'),cfg=wfAnnotationSizes[item.type];
    input.min=cfg[key==='width'?'minWidth':'minHeight'];input.max=cfg[key==='width'?'maxWidth':'maxHeight'];input.step='1';container.append(field);
  }
  container.append(node('p',item.type==='section'?'移动区域框会一起移动完全位于框内的节点和画布元素。':item.type==='draw'?'此笔保留 '+item.points.length+' 个采样点，可移动、缩放、改色或删除。':'文字和形状仅用于画布说明。','muted'));syncWorkflowControls();
}
function wfAnnotationControl(){return workflowEditing.canvas.annotations.find(item=>item.id===wfAnnotation)?.type==='draw'?'wf-annotation-color':'wf-annotation-text';}
function wfSelectCanvasItem(target){
  wfCancelConnection();wfWire=undefined;
  if(target.hasAttribute('data-wf-annotation')){wfAnnotation=target.getAttribute('data-wf-annotation');renderWorkflowAnnotation();}
  else{wfAnnotation=undefined;wfNode=Number(target.getAttribute('data-wf-step'));renderWorkflowNode();}
}
function wfFocusCanvasItem(){
  const selector=wfAnnotation?'[data-wf-annotation="'+wfAnnotation+'"]':'[data-wf-step="'+wfNode+'"]';el('wf-graph').querySelector(selector)?.focus();
}
function wfContained(canvas,section){
  const inside=(point,width,height)=>point.x>=section.x&&point.y>=section.y&&point.x+width<=section.x+section.width&&point.y+height<=section.y+section.height;
  return {steps:canvas.positions.flatMap((point,index)=>inside(point,260,58)?[index]:[]),annotations:canvas.annotations.filter(item=>item.id!==section.id&&inside(item,item.width,item.height)).map(item=>item.id)};
}
function wfMoveItem(canvas,snapshot,start,target,dx,dy,contained){
  target.x=wfBound(start.x+dx);target.y=wfBound(start.y+dy);dx=target.x-start.x;dy=target.y-start.y;
  if(!contained)return;
  for(const index of contained.steps){canvas.positions[index].x=wfBound(snapshot.positions[index].x+dx);canvas.positions[index].y=wfBound(snapshot.positions[index].y+dy);}
  for(const id of contained.annotations){const item=canvas.annotations.find(item=>item.id===id),before=snapshot.annotations.find(item=>item.id===id);item.x=wfBound(before.x+dx);item.y=wfBound(before.y+dy);}
}
function wfFinishDrag(cancel=false){
  const drag=wfDrag;if(!drag)return;wfDrag=undefined;delete el('wf-graph').dataset.dragging;
  if(workflowEditing){if(cancel)workflowEditing.canvas=drag.snapshot;if(wfAnnotation)renderWorkflowAnnotation();else renderWorkflowNode();drawWorkflowGraph();}
  const svg=el('wf-graph');if(svg.hasPointerCapture(drag.pointerId))svg.releasePointerCapture(drag.pointerId);
}
function wfPaintPoint(event){const rect=el('wf-graph').getBoundingClientRect(),point=wfWorldPoint(event.clientX-rect.left,event.clientY-rect.top,workflowEditing.canvas.viewport);return {x:wfBound(point.x),y:wfBound(point.y)};}
function wfFinishPaint(cancel=false){
  const paint=wfPaint;if(!paint)return;wfPaint=undefined;
  if(cancel)workflowEditing.canvas=paint.snapshot;
  else if(!paint.erase){const item=wfStrokeAnnotation(paint);workflowEditing.canvas.annotations.push(item);wfAnnotation=item.id;}
  if(wfAnnotation&&!workflowEditing.canvas.annotations.some(item=>item.id===wfAnnotation))wfAnnotation=undefined;
  if(wfAnnotation)renderWorkflowAnnotation();else renderWorkflowNode();drawWorkflowGraph();
  const svg=el('wf-graph');if(svg.hasPointerCapture(paint.pointerId))svg.releasePointerCapture(paint.pointerId);
}
el('wf-graph').addEventListener('pointerdown',event=>{
  if(!workflowEditing||el('wf-fields').disabled||![0,1].includes(event.button)||wfDrag||wfPaint)return;
  const tool=el('wf-paint-tool').value;
  if(event.button===0&&tool!=='select'){
    if(tool==='draw'&&workflowEditing.canvas.annotations.length>=32){report('画布最多保存 32 个元素，请先删除不需要的元素。',true);return;}
    event.preventDefault();wfCancelConnection();wfWire=undefined;
    const point=wfPaintPoint(event);wfPaint={id:crypto.randomUUID(),pointerId:event.pointerId,snapshot:structuredClone(workflowEditing.canvas),points:[point],color:el('wf-paint-color').value,erase:tool==='erase'};
    if(wfPaint.erase)workflowEditing.canvas.annotations=wfEraseDrawings(workflowEditing.canvas.annotations,point);
    el('wf-graph').focus();el('wf-graph').setPointerCapture(event.pointerId);drawWorkflowGraph();return;
  }
  const port=event.button===0?event.target.closest('[data-wf-input],[data-wf-output]'):null;
  if(port){event.preventDefault();wfUsePort(port);if(wfConnecting){wfConnecting.pointerId=event.pointerId;wfConnecting.clientX=event.clientX;wfConnecting.clientY=event.clientY;el('wf-graph').setPointerCapture(event.pointerId);}return;}
  const wire=event.button===0?event.target.closest('[data-wf-wire]'):null;
  if(wire){event.preventDefault();wfCancelConnection();wfWire={source:Number(wire.getAttribute('data-wf-wire')),port:wire.getAttribute('data-wf-port')};wfNode=wfWire.source;wfAnnotation=undefined;renderWorkflowNode();drawWorkflowGraph();el('wf-graph').querySelector('[data-wf-wire="'+wfWire.source+'"][data-wf-port="'+wfWire.port+'"]')?.focus();return;}
  wfCancelConnection();wfWire=undefined;
  const svg=el('wf-graph'),canvas=workflowEditing.canvas,target=event.button===0?event.target.closest('[data-wf-step],[data-wf-annotation]'):null;
  if(target)wfSelectCanvasItem(target);
  const item=target?(wfAnnotation?canvas.annotations.find(item=>item.id===wfAnnotation):canvas.positions[wfNode]):undefined;
  wfDrag={pointerId:event.pointerId,snapshot:structuredClone(canvas),clientX:event.clientX,clientY:event.clientY,
    annotation:wfAnnotation,step:wfNode,item:!!target,resize:!!event.target.closest('[data-wf-resize]'),...(item?.type==='section'?{contained:wfContained(canvas,item)}:{})};
  event.preventDefault();svg.focus();svg.setPointerCapture(event.pointerId);svg.dataset.dragging='true';drawWorkflowGraph();
});
el('wf-graph').addEventListener('pointermove',event=>{
  if(wfPaint?.pointerId===event.pointerId&&workflowEditing){
    const point=wfPaintPoint(event);
    if(wfPaint.erase)workflowEditing.canvas.annotations=wfEraseDrawings(workflowEditing.canvas.annotations,point);
    else{const previous=wfPaint.points.at(-1);if(previous.x!==point.x||previous.y!==point.y)wfPaint.points.push(point);if(wfPaint.points.length>=512){wfFinishPaint();report('此笔已保存到草稿，达到 512 个采样点；可继续绘制下一笔。');return;}}
    drawWorkflowGraph();return;
  }
  if(wfConnecting?.pointerId===event.pointerId&&workflowEditing){const rect=el('wf-graph').getBoundingClientRect();wfConnecting.point=wfWorldPoint(event.clientX-rect.left,event.clientY-rect.top,workflowEditing.canvas.viewport);drawWorkflowGraph();return;}
  const drag=wfDrag;if(!drag||drag.pointerId!==event.pointerId||!workflowEditing)return;
  const canvas=workflowEditing.canvas,view=drag.snapshot.viewport,dx=(event.clientX-drag.clientX)/view.zoom,dy=(event.clientY-drag.clientY)/view.zoom;
  if(!drag.item){wfApplyView({...view,x:view.x+event.clientX-drag.clientX,y:view.y+event.clientY-drag.clientY});return;}
  const target=drag.annotation?canvas.annotations.find(item=>item.id===drag.annotation):canvas.positions[drag.step],start=drag.annotation?drag.snapshot.annotations.find(item=>item.id===drag.annotation):drag.snapshot.positions[drag.step];
  if(drag.resize)Object.assign(target,wfResizeAnnotation(start,dx,dy));else wfMoveItem(canvas,drag.snapshot,start,target,dx,dy,drag.contained);drawWorkflowGraph();
});
el('wf-graph').addEventListener('pointerup',event=>{
  if(wfPaint?.pointerId===event.pointerId){wfFinishPaint();el('wf-graph').focus();return;}
  if(wfConnecting?.pointerId===event.pointerId){const connection=wfConnecting,moved=Math.hypot(event.clientX-connection.clientX,event.clientY-connection.clientY)>5;
    delete connection.pointerId;const target=document.elementFromPoint(event.clientX,event.clientY)?.closest(connection.direction==='output'?'[data-wf-input]':'[data-wf-output]');
    if(target)wfUsePort(target);else if(moved)wfCancelConnection();else delete connection.point;
    const svg=el('wf-graph');if(svg.hasPointerCapture(event.pointerId))svg.releasePointerCapture(event.pointerId);drawWorkflowGraph();if(wfConnecting)wfFocusPort(connection.direction,connection.index,connection.port);return;
  }
  if(wfDrag?.pointerId===event.pointerId){const item=wfDrag.item;wfFinishDrag();if(item)wfFocusCanvasItem();else el('wf-graph').focus();}
});
el('wf-graph').addEventListener('pointercancel',event=>{if(wfPaint?.pointerId===event.pointerId)wfFinishPaint(true);if(wfConnecting?.pointerId===event.pointerId){wfCancelConnection();drawWorkflowGraph();}if(wfDrag?.pointerId===event.pointerId)wfFinishDrag(true);});
el('wf-graph').addEventListener('lostpointercapture',event=>{if(wfPaint?.pointerId===event.pointerId)wfFinishPaint(true);if(wfConnecting?.pointerId===event.pointerId){wfCancelConnection();drawWorkflowGraph();}if(wfDrag?.pointerId===event.pointerId)wfFinishDrag(true);});
el('wf-graph').addEventListener('wheel',event=>{
  if(!workflowEditing||el('wf-fields').disabled||wfDrag||wfPaint||wfConnecting?.pointerId!==undefined)return;event.preventDefault();
  const view=workflowEditing.canvas.viewport,rect=el('wf-graph').getBoundingClientRect();
  wfApplyView(event.ctrlKey||event.metaKey?wfZoomAt(view,event.deltaY<0?0.08:-0.08,event.clientX-rect.left,event.clientY-rect.top):{...view,x:view.x-event.deltaX,y:view.y-event.deltaY});
},{passive:false});
el('wf-graph').addEventListener('keydown',event=>{
  if(event.key==='Escape'&&wfPaint){event.preventDefault();wfFinishPaint(true);report('已取消本次绘制，原画布保留。');return;}
  if(wfPaint)return;
  if(!workflowEditing||el('wf-fields').disabled||wfDrag)return;
  if(event.key==='Escape'&&wfConnecting){event.preventDefault();wfCancelConnection();drawWorkflowGraph();report('已取消接线，原分支保留。');return;}
  const port=event.target.closest('[data-wf-input],[data-wf-output]'),wire=event.target.closest('[data-wf-wire]');
  if(port&&['Enter',' '].includes(event.key)){event.preventDefault();wfUsePort(port);return;}
  if(wire&&['Enter',' '].includes(event.key)){event.preventDefault();wfWire={source:Number(wire.getAttribute('data-wf-wire')),port:wire.getAttribute('data-wf-port')};wfNode=wfWire.source;wfAnnotation=undefined;renderWorkflowNode();drawWorkflowGraph();el('wf-unlink').focus();return;}
  if(['Delete','Backspace'].includes(event.key)&&(wire||wfWire)){event.preventDefault();if(wire)wfWire={source:Number(wire.getAttribute('data-wf-wire')),port:wire.getAttribute('data-wf-port')};wfDisconnect();el('wf-graph').focus();return;}
  const target=event.target.closest('[data-wf-step],[data-wf-annotation]'),delta=event.shiftKey?50:10;
  if(target?.hasAttribute('data-wf-annotation')&&['Delete','Backspace'].includes(event.key)){event.preventDefault();wfSelectCanvasItem(target);el('wf-delete').click();el('wf-graph').focus();return;}
  if(target&&['Enter',' '].includes(event.key)){event.preventDefault();wfSelectCanvasItem(target);drawWorkflowGraph();el(wfAnnotation?wfAnnotationControl():'wf-node-title').focus();return;}
  if(['+','=','-','0','Home'].includes(event.key)){event.preventDefault();if(['0','Home'].includes(event.key))wfFitCanvas();else{const svg=el('wf-graph');wfApplyView(wfZoomAt(workflowEditing.canvas.viewport,event.key==='-'?-0.1:0.1,svg.clientWidth/2,svg.clientHeight/2));}if(target)wfFocusCanvasItem();return;}
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
  event.preventDefault();const dx=event.key==='ArrowLeft'?-delta:event.key==='ArrowRight'?delta:0,dy=event.key==='ArrowUp'?-delta:event.key==='ArrowDown'?delta:0,canvas=workflowEditing.canvas;
  if(!target){wfApplyView({...canvas.viewport,x:canvas.viewport.x+dx,y:canvas.viewport.y+dy});return;}
  wfSelectCanvasItem(target);const item=wfAnnotation?canvas.annotations.find(item=>item.id===wfAnnotation):canvas.positions[wfNode],start={...item};
  if(event.altKey&&wfAnnotation)Object.assign(item,wfResizeAnnotation(start,dx,dy));
  else wfMoveItem(canvas,structuredClone(canvas),start,item,dx,dy,item.type==='section'?wfContained(canvas,item):undefined);
  if(wfAnnotation)renderWorkflowAnnotation();drawWorkflowGraph();wfFocusCanvasItem();
});
for(const [id,delta] of [['wf-zoom-in',0.1],['wf-zoom-out',-0.1]])el(id).addEventListener('click',()=>{const svg=el('wf-graph');wfApplyView(wfZoomAt(workflowEditing.canvas.viewport,delta,svg.clientWidth/2,svg.clientHeight/2));});
el('wf-fit').addEventListener('click',wfFitCanvas);
el('wf-unlink').addEventListener('click',wfDisconnect);
el('wf-cancel-wire').addEventListener('click',()=>{wfCancelConnection();drawWorkflowGraph();report('已取消接线，原分支保留。');});
for(const [id,type] of [['wf-add-note','note'],['wf-add-section','section'],['wf-add-shape','shape'],['wf-add-text','text']])el(id).addEventListener('click',()=>{
  wfFinishPaint();const canvas=workflowEditing.canvas;if(canvas.annotations.length>=32)return;
  wfCancelConnection();wfWire=undefined;el('wf-paint-tool').value='select';el('wf-graph').removeAttribute('data-paint');
  const center=wfWorldPoint(el('wf-graph').clientWidth/2,el('wf-graph').clientHeight/2,canvas.viewport),cfg=wfAnnotationSizes[type];
  const item={id:crypto.randomUUID(),type,text:wfAnnotationLabels[type],x:wfBound(center.x-cfg.defaultWidth/2),y:wfBound(center.y-cfg.defaultHeight/2),width:cfg.defaultWidth,height:cfg.defaultHeight,...(type==='shape'?{shape:'rectangle',color:'ink'}:type==='text'?{font_size:'medium',color:'ink'}:{})};
  canvas.annotations.push(item);wfAnnotation=item.id;renderWorkflowAnnotation();drawWorkflowGraph();el('wf-annotation-text').focus();
});
el('wf-paint-tool').addEventListener('change',()=>{wfFinishPaint();wfCancelConnection();wfWire=undefined;if(el('wf-paint-tool').value==='select')el('wf-graph').removeAttribute('data-paint');else el('wf-graph').dataset.paint=el('wf-paint-tool').value;drawWorkflowGraph();report(el('wf-paint-tool').value==='draw'?'在画布上拖动画笔，每笔最多 512 点，所有画布元素合计最多 32 个。按 Escape 取消本次绘制。':el('wf-paint-tool').value==='erase'?'拖动橡皮擦删除经过的整笔；按 Escape 恢复本次擦除。':'可选择、移动和调整画布元素。');});
el('wf-last-stroke').addEventListener('click',()=>{wfFinishPaint();const items=workflowEditing.canvas.annotations,index=items.findLastIndex(item=>item.type==='draw');if(index<0)return;const [removed]=items.splice(index,1);if(wfAnnotation===removed.id)wfAnnotation=undefined;if(wfAnnotation)renderWorkflowAnnotation();else renderWorkflowNode();drawWorkflowGraph();report('已从草稿删除最后一笔。');});
function remapWorkflowNodes(order){
  wfCancelConnection();wfWire=undefined;
  const positions=new Map(order.map((old,index)=>[old,index])),mapTarget=value=>typeof value==='number'?(positions.has(value)?positions.get(value):'missing'):value;
  const path=value=>value.replace(/^(steps\.)([0-7])(?=\.|$)|^(\/steps\/)([0-7])(?=\/|$)/,(match,dot,index,pointer,other)=>{const old=Number(index??other);return (dot||pointer)+(positions.has(old)?positions.get(old):'deleted');});
  workflowEditing.steps=order.map(old=>{
    const step=structuredClone(workflowEditing.steps[old]);
    if(step.type==='approval'){step.onApprove=mapTarget(step.onApprove);step.onReject=mapTarget(step.onReject);}
    else if(step.type==='condition'){step.onTrue=mapTarget(step.onTrue);step.onFalse=mapTarget(step.onFalse);step.target=path(step.target);}
    else if(step.type==='trigger'||step.type==='image'||step.type==='video'){if(step.next!==undefined)step.next=mapTarget(step.next);}
    else if(wfMemberStep(step)){if(step.next!==undefined)step.next=mapTarget(step.next);if(step.when){step.when.onTrue=mapTarget(step.when.onTrue);step.when.onFalse=mapTarget(step.when.onFalse);if(step.when.target)step.when.target=path(step.when.target);}}
    if(workflowEditing.context&&step.type!=='condition'&&step.type!=='trigger'){const field=wfStepText(step);step[field]=step[field].replace(/{{\s*(.*?)\s*}}/gs,(_match,value)=>'{{'+path(value.trim())+'}}');}
    return step;
  });
  workflowEditing.canvas.positions=order.map(old=>workflowEditing.canvas.positions[old]);
}
async function beginWorkflow(id){
  if(editing||workflowEditing||routineEditing)throw new Error('先保存或取消当前编辑。');
  const [definition,models,media]=await Promise.all([id?request(roomPath()+'/workflows/'+encodeURIComponent(id)):Promise.resolve({id:'flow-'+crypto.randomUUID().slice(0,8),revision:0,title:'',maxVisits:8,steps:[{memberId:current.members[0].id,title:'成员步骤',instructions:''}]}),request('/workflow-models'),request('/workflow-media')]);wfModels=models;wfMedia=media;
  workflowEditing={...structuredClone(definition),roomRevision:current.revision};workflowPending=undefined;wfNode=0;wfAnnotation=undefined;wfDrag=undefined;wfWire=undefined;wfConnecting=undefined;wfPaint=undefined;
  workflowEditing.canvas??={positions:workflowEditing.steps.map((_step,index)=>({x:25,y:index*100+35})),viewport:{x:10,y:10,zoom:1},annotations:[]};
  el('wf-paint-tool').value='select';el('wf-graph').removeAttribute('data-paint');el('wf-paint-color').replaceChildren();for(const [value,label]of wfCanvasColors){const option=node('option',label);option.value=value;el('wf-paint-color').append(option);}
  el('wf-heading').textContent=id?'编辑原流程':'新建流程';el('wf-version').textContent='标识 '+definition.id+' · 流程修订 '+definition.revision+' · 当前团队修订 '+current.revision+(id&&definition.roomRevision!==current.revision?'。团队已变化，请核对全部节点成员。':'');
  el('wf-title').value=definition.title;el('wf-limit').value=definition.maxVisits??'';el('wf-context').checked=definition.context===true;
  el('workflow-editor').hidden=false;el('detail').hidden=true;el('intro').hidden=true;renderWorkflowNode();drawWorkflowGraph();el('wf-title').focus();
}
el('new-workflow').addEventListener('click',()=>void perform(()=>beginWorkflow()));
el('edit-workflow').addEventListener('click',()=>void perform(()=>beginWorkflow(el('workflow-list').value)));
el('wf-title').addEventListener('input',()=>{workflowEditing.title=el('wf-title').value;});
el('wf-context').addEventListener('change',()=>{if(el('wf-context').checked)workflowEditing.context=true;else delete workflowEditing.context;});
for(const [type,title] of [['member','成员步骤'],['llm','LLM 节点'],['action','动作节点'],['image','生成图片'],['video','生成视频'],['condition','条件节点'],['approval','人工决定'],['trigger','触发节点'],['end','结束节点']])el('wf-add-'+type).addEventListener('click',()=>{
  if(workflowEditing.steps.length>=8)return;
  if(type==='image'&&!wfMedia.images)throw new Error('先配置原宿主的图片服务。');
  if(type==='video'&&!wfMedia.video)throw new Error('先配置原宿主的视频服务。');
  workflowEditing.steps.push(wfNewStep(type,title));if(type==='condition'){workflowEditing.context=true;el('wf-context').checked=true;}
  workflowEditing.canvas.positions.push({...workflowEditing.canvas.positions[wfNode],x:wfBound(workflowEditing.canvas.positions[wfNode].x+40),y:wfBound(workflowEditing.canvas.positions[wfNode].y+100)});
  wfNode=workflowEditing.steps.length-1;wfAnnotation=undefined;renderWorkflowNode();drawWorkflowGraph();el(type==='trigger'?'wf-trigger-type':type==='condition'?'wf-target':'wf-node-text').focus();
});
for(const [id,offset] of [['wf-up',-1],['wf-down',1]])el(id).addEventListener('click',()=>{const next=wfNode+offset;if(next<0||next>=workflowEditing.steps.length)return;const order=workflowEditing.steps.map((_step,index)=>index);[order[wfNode],order[next]]=[order[next],order[wfNode]];remapWorkflowNodes(order);wfNode=next;renderWorkflowNode();drawWorkflowGraph();});
el('wf-duplicate').addEventListener('click',wfDuplicateStep);
el('wf-delete').addEventListener('click',()=>{if(wfAnnotation){workflowEditing.canvas.annotations=workflowEditing.canvas.annotations.filter(item=>item.id!==wfAnnotation);wfAnnotation=undefined;renderWorkflowNode();drawWorkflowGraph();return;}if(workflowEditing.steps.length<=1)return;remapWorkflowNodes(workflowEditing.steps.map((_step,index)=>index).filter(index=>index!==wfNode));wfNode=Math.min(wfNode,workflowEditing.steps.length-1);renderWorkflowNode();drawWorkflowGraph();report('已从草稿删除节点。原引用若失效，请重新选择目标或修正变量。');});
el('wf-cancel').addEventListener('click',()=>void perform(async()=>{wfFinishPaint(true);wfCancelConnection();wfWire=undefined;workflowEditing=undefined;workflowPending=undefined;el('workflow-editor').hidden=true;await loadTeam();report('已取消流程编辑，保存的原定义未变。');}));
el('workflow-form').addEventListener('submit',event=>{event.preventDefault();void perform(async()=>{
  wfFinishPaint();
  const invalid=workflowEditing.steps.findIndex(step=>!step.title.trim()||(step.type==='condition'?!step.target.trim():['end','trigger'].includes(step.type)?false:!step[wfStepText(step)].trim()));
  if(invalid>=0){wfNode=invalid;wfAnnotation=undefined;renderWorkflowNode();drawWorkflowGraph();throw new Error('请补全第 '+(invalid+1)+' 步的名称和说明。');}
  const deletedPath=value=>/^steps\.deleted(?:\.|$)|^\/steps\/deleted(?:\/|$)/.test(value);
  const dangling=workflowEditing.steps.findIndex(step=>{
    const targets=step.type==='approval'?[step.onApprove,step.onReject]:step.type==='condition'?[step.onTrue,step.onFalse]:step.when?[step.when.onTrue,step.when.onFalse]:[step.next];
    const text=['condition','trigger'].includes(step.type)?'':step[wfStepText(step)],path=step.type==='condition'?step.target:step.when?.target;
    return targets.includes('missing')||path&&deletedPath(path)||workflowEditing.context&&Array.from(text.matchAll(/{{\s*(.*?)\s*}}/gs)).some(match=>deletedPath(match[1].trim()));
  });
  if(dangling>=0){wfNode=dangling;wfAnnotation=undefined;renderWorkflowNode();drawWorkflowGraph();throw new Error('第 '+(dangling+1)+' 步仍引用已删除节点，请修正连线和变量。');}
  const explicit=workflowEditing.steps.some(step=>!wfMemberStep(step)||step.when||step.next!==undefined);
  if(explicit&&!el('wf-limit').value)throw new Error('人工、条件或显式跳转需要总节点访问上限。');
  const body={id:workflowEditing.id,revision:workflowEditing.revision,room_revision:workflowEditing.roomRevision,title:el('wf-title').value,steps:workflowEditing.steps,canvas:workflowEditing.canvas,
    ...(el('wf-limit').value?{maxVisits:Number(el('wf-limit').value)}:{}),...(workflowEditing.context?{context:true}:{})};
  const signature=JSON.stringify(body);if(workflowPending?.signature!==signature)workflowPending={signature,id:crypto.randomUUID()};
  const saved=await request(roomPath()+'/workflows','POST',{...body,requestId:workflowPending.id});
  workflowEditing=undefined;workflowPending=undefined;el('workflow-editor').hidden=true;await loadTeam();el('workflow-list').value=saved.id;el('target').value='workflow:'+saved.id;renderScope();el('work-panel').open=true;
  report('已保存流程，修订 '+saved.revision+'。本次保存未执行，可填写原输入和预算运行。');
});});
`;
