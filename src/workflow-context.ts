import type { JsonObject } from '@earendil-works/pi-durable';
import type { EventIdentity,RoutinePreviousRun } from './routines.js';

export type WorkflowInput=string|JsonObject;
export type WorkflowContext={input:WorkflowInput;event?:EventIdentity;previous?:RoutinePreviousRun;steps:Record<string,{output:string;status:'completed'|'approved'|'rejected';visit:number;decision?:'approve'|'reject';notes?:string}>};
export class WorkflowContextError extends Error {}

export function workflowObjectInput(value:unknown):JsonObject {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new WorkflowContextError('A structured workflow input must be a JSON object.');
  let text:string;
  try {
    text=JSON.stringify(value,(_key,item:unknown)=>{
      if(item===undefined||['function','symbol','bigint'].includes(typeof item)||typeof item==='number'&&!Number.isFinite(item))throw new WorkflowContextError('Workflow input requires strict JSON and finite numbers.');
      return item;
    });
  } catch(error) {if(error instanceof WorkflowContextError)throw error;throw new WorkflowContextError('Workflow input requires a serializable JSON object.');}
  if(!text.startsWith('{')||Buffer.byteLength(text)>8000)throw new WorkflowContextError('Workflow object input must fit in 8000 UTF-8 bytes.');
  return JSON.parse(text) as JsonObject;
}

export function workflowPath(path:string,stepCount=8) {
  if(typeof path!=='string'||!path||path.length>200)throw new WorkflowContextError('Choose a workflow input/steps/event path of up to 200 characters.');
  let parts:string[];
  if(path.startsWith('/')) {
    if(/~(?:[^01]|$)/.test(path))throw new WorkflowContextError('Workflow JSON Pointer escapes must be ~0 or ~1.');
    parts=path.slice(1).split('/').map(part=>part.replace(/~1/g,'/').replace(/~0/g,'~'));
  } else {
    if(!/^(?:input|steps|event|previous)(?:\.[\p{L}\p{N}_-]+)*$/u.test(path))throw new WorkflowContextError('Use a workflow input/steps/event/previous dot path or JSON Pointer, without expressions.');
    parts=path.split('.');
  }
  if(parts.length>64||!['input','steps','event','previous'].includes(parts[0]!)||parts[0]==='steps'&&parts.length>1&&
    (!/^[0-7]$/.test(parts[1]!)||Number(parts[1])>=stepCount||parts.length>2&&!['output','json','status','visit','decision','notes'].includes(parts[2]!))) {
    throw new WorkflowContextError('Choose only original input/event or existing workflow step output/json/status/visit/decision/notes.');
  }
  return parts;
}

export function workflowValue(context:WorkflowContext,path:string):{found:boolean;value:unknown} {
  const parts=workflowPath(path);let value:unknown=context;
  for(let index=0;index<parts.length;index++) {
    const part=parts[index]!;
    if(index===2&&parts[0]==='steps'&&part==='json') {
      const source=context.steps[parts[1]!];if(!source)return {found:false,value:undefined};
      try {
        value=JSON.parse(source.output,(_key,item:unknown)=>{
          if(typeof item==='number'&&!Number.isFinite(item))throw new Error('Non-finite JSON number.');
          return item;
        });
      } catch {throw new WorkflowContextError(`Workflow path ${path} requires a valid JSON step output.`);}
    } else {
      if(!value||typeof value!=='object'||!Object.hasOwn(value,part))return {found:false,value:undefined};
      value=(value as Record<string,unknown>)[part];
    }
  }
  return {found:true,value};
}

const variables=/{{\s*(.*?)\s*}}/gs;
export function validateWorkflowTemplate(template:string,stepCount:number) {
  for(const match of template.matchAll(variables))workflowPath(match[1]!.trim(),stepCount);
}

export function workflowValueText(value:unknown):string {return value===undefined||value===null?'':typeof value==='string'?value:JSON.stringify(value)!;}

export function renderWorkflowTemplate(template:string,context:WorkflowContext) {
  const rendered=template.replace(variables,(_match,path:string)=>{
    const selected=workflowValue(context,path.trim());
    if(!selected.found)throw new WorkflowContextError(`Workflow template value ${path.trim()} is unavailable in this original run.`);
    return selected.value===null?'':JSON.stringify(selected.value)!;
  });
  if(rendered.length>32000)throw new WorkflowContextError('The rendered workflow instruction exceeds 32000 characters.');
  return rendered;
}
